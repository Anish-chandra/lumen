import { app, clipboard, dialog, ipcMain, nativeTheme, Notification, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CH } from '../shared/channels';
import { PROVIDER_MAP } from '../shared/constants';
import type {
  AppInfo,
  CaptureSource,
  ProviderKind,
  Result,
  ShortcutBinding,
  StorageStats,
} from '../shared/types';
import type { ChatService } from './chat';
import type { Db } from './db';
import type { DocumentService } from './documents';
import type { BrowserService } from './browser';
import type { ProviderService } from './providers';
import type { ChatTurn } from './providers/types';
import type { SecretStore } from './secrets';
import type { SettingsStore } from './settings';

export interface IpcContext {
  db: Db;
  settings: SettingsStore;
  secrets: SecretStore;
  providers: ProviderService;
  chat: ChatService;
  documents: DocumentService;
  browser: BrowserService;
  getWindow: () => Electron.BrowserWindow | null;
  applyShortcuts: () => void;
  capturesDir: string;
}

const ProviderId = z.enum([
  'openai',
  'anthropic',
  'gemini',
  'groq',
  'deepseek',
  'openrouter',
  'ollama',
  'lmstudio',
  'custom',
]);

const Id = z.string().min(1).max(200);

const AttachmentSchema = z.object({
  id: z.string().max(200),
  kind: z.enum(['image', 'document', 'text']),
  name: z.string().max(400),
  mime: z.string().max(200),
  dataUrl: z.string().max(20_000_000).optional(),
  documentId: z.string().max(200).optional(),
  size: z.number().nonnegative(),
  textPreview: z.string().max(20_000).optional(),
});

function messageOf(error: unknown): string {
  if (error instanceof z.ZodError) {
    return `Invalid input: ${error.issues.map((i) => `${i.path.join('.') || 'value'} ${i.message}`).join('; ')}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function handle<TIn, TOut>(channel: string, fn: (input: TIn) => TOut | Promise<TOut>): void {
  ipcMain.handle(channel, async (_event, input: TIn): Promise<Result<TOut>> => {
    try {
      return { ok: true, data: await fn(input) };
    } catch (error) {
      const message = messageOf(error);
      console.error(`[ipc] ${channel}:`, message);
      return { ok: false, error: message };
    }
  });
}

export function registerIpc(ctx: IpcContext): void {
  const { db, settings, secrets, providers, chat, documents, browser } = ctx;

  // ---------------------------------------------------------------- app
  handle<void, AppInfo>(CH.appInfo, () => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    userData: app.getPath('userData'),
    packaged: app.isPackaged,
  }));

  handle<{ url: string }, boolean>(CH.appOpenExternal, async ({ url }) => {
    const parsed = new URL(url);
    if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
      throw new Error('Only http, https and mailto links can be opened externally.');
    }
    await shell.openExternal(parsed.toString());
    return true;
  });

  handle<void, boolean>(CH.appRevealData, async () => {
    await shell.openPath(app.getPath('userData'));
    return true;
  });

  // ----------------------------------------------------------- settings
  handle<void, ReturnType<SettingsStore['get']>>(CH.settingsGet, () => settings.get());

  handle<Record<string, unknown>, ReturnType<SettingsStore['get']>>(CH.settingsUpdate, (patch) => {
    const next = settings.update(patch as never);
    if (typeof patch.launchAtLogin === 'boolean') {
      app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin, args: ['--hidden'] });
    }
    nativeTheme.themeSource = next.theme === 'system' ? 'system' : next.theme;
    ctx.applyShortcuts();
    browser.setTrackerBlocking(next.browserBlockTrackers);
    return next;
  });

  handle<void, ReturnType<SettingsStore['get']>>(CH.settingsReset, () => {
    const next = settings.reset();
    nativeTheme.themeSource = next.theme;
    ctx.applyShortcuts();
    return next;
  });

  // ---------------------------------------------------------- providers
  handle<void, ReturnType<ProviderService['states']>>(CH.providersList, () => providers.states());

  handle<{ id: ProviderKind; key: string }, boolean>(CH.providersSaveKey, ({ id, key }) => {
    ProviderId.parse(id);
    if (typeof key !== 'string' || key.trim().length < 8) throw new Error('That API key looks too short.');
    providers.setKey(id, key);
    return true;
  });

  handle<{ id: ProviderKind }, boolean>(CH.providersClearKey, ({ id }) => {
    ProviderId.parse(id);
    providers.clearKey(id);
    return true;
  });

  handle<{ id: ProviderKind; enabled: boolean }, boolean>(CH.providersSetEnabled, ({ id, enabled }) => {
    ProviderId.parse(id);
    settings.setProviderConfig(id, { enabled: Boolean(enabled) });
    return true;
  });

  handle<{ id: ProviderKind; baseUrl: string }, boolean>(CH.providersSetBaseUrl, ({ id, baseUrl }) => {
    ProviderId.parse(id);
    const url = new URL(baseUrl);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Endpoint must use http or https.');
    settings.setProviderConfig(id, { baseUrl: baseUrl.replace(/\/+$/, '') });
    if (id === 'ollama') settings.update({ ollamaUrl: baseUrl.replace(/\/+$/, '') });
    if (id === 'lmstudio') settings.update({ lmstudioUrl: baseUrl.replace(/\/+$/, '') });
    return true;
  });

  handle<{ id: ProviderKind }, Awaited<ReturnType<ProviderService['test']>>>(CH.providersTest, ({ id }) => {
    ProviderId.parse(id);
    return providers.test(id);
  });

  handle<{ id: ProviderKind; refresh?: boolean }, Awaited<ReturnType<ProviderService['models']>>>(
    CH.providersModels,
    ({ id, refresh }) => {
      ProviderId.parse(id);
      return providers.models(id, Boolean(refresh));
    },
  );

  // --------------------------------------------------------------- chat
  handle<{ query?: string; workspace?: string }, ReturnType<ChatService['list']>>(CH.chatList, (input) =>
    chat.list(input?.query?.trim() || null, input?.workspace || null),
  );

  handle<{ id: string }, ReturnType<ChatService['get']>>(CH.chatGet, ({ id }) => chat.get(Id.parse(id)));

  handle<{ workspace?: string; provider?: string; model?: string }, ReturnType<ChatService['create']>>(
    CH.chatCreate,
    (input) => chat.create(input ?? {}),
  );

  handle<{ id: string; title: string }, boolean>(CH.chatRename, ({ id, title }) => {
    chat.rename(Id.parse(id), title);
    return true;
  });

  handle<{ id: string; pinned: boolean }, boolean>(CH.chatPin, ({ id, pinned }) => {
    chat.pin(Id.parse(id), Boolean(pinned));
    return true;
  });

  handle<{ id: string }, boolean>(CH.chatDelete, ({ id }) => {
    chat.delete(Id.parse(id));
    return true;
  });

  handle<{ id: string; format: 'md' | 'json' }, string | null>(CH.chatExport, async ({ id, format }) => {
    const content = format === 'json' ? chat.exportJson(id) : chat.exportMarkdown(id);
    const win = ctx.getWindow();
    const { conversation } = chat.get(id);
    const safeName = conversation.title.replace(/[^\w\-. ]+/g, '_').slice(0, 60) || 'conversation';
    const options = {
      title: 'Export conversation',
      defaultPath: path.join(app.getPath('documents'), `${safeName}.${format}`),
      filters: [{ name: format === 'json' ? 'JSON' : 'Markdown', extensions: [format] }],
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return null;
    fs.writeFileSync(result.filePath, content, 'utf8');
    return result.filePath;
  });

  const SendSchema = z.object({
    conversationId: Id,
    content: z.string().max(200_000),
    attachments: z.array(AttachmentSchema).max(12),
    provider: ProviderId,
    model: z.string().min(1).max(200),
    temperature: z.number().min(0).max(2),
    system: z.string().max(20_000).nullable(),
    context: z.string().max(200_000).nullable(),
  });

  handle<z.infer<typeof SendSchema>, { requestId: string }>(CH.chatSend, (input) => {
    const parsed = SendSchema.parse(input);
    if (!parsed.content.trim() && parsed.attachments.length === 0) {
      throw new Error('Write a message or attach something first.');
    }
    const def = PROVIDER_MAP[parsed.provider];
    if (!def) throw new Error('Unknown provider.');
    if (!settings.providerConfig(parsed.provider).enabled) {
      throw new Error(`${def.label} is disabled. Enable it in Models.`);
    }
    return chat.send(parsed, (event) => {
      const win = ctx.getWindow();
      if (!win || win.isDestroyed()) return;
      win.webContents.send(CH.chatEvent, event);
      if ('message' in event && !('aborted' in event) && settings.get().notifications && !win.isFocused()) {
        const body = event.message.content.replace(/\s+/g, ' ').slice(0, 160);
        if (Notification.isSupported()) {
          new Notification({ title: 'Lumen finished replying', body: body || 'Open Lumen to see the response.' }).show();
        }
      }
    });
  });

  handle<{ requestId: string }, boolean>(CH.chatAbort, ({ requestId }) => {
    chat.abort(Id.parse(requestId));
    return true;
  });

  handle<{ conversationId: string; messageId: string }, { requestId: string }>(CH.chatRegenerate, (input) =>
    chat.regenerate(Id.parse(input.conversationId), Id.parse(input.messageId), (event) => {
      ctx.getWindow()?.webContents.send(CH.chatEvent, event);
    }),
  );

  handle<{ conversationId: string; messageId: string; content: string }, { requestId: string }>(
    CH.chatEdit,
    (input) =>
      chat.editAndResend(Id.parse(input.conversationId), Id.parse(input.messageId), input.content, (event) => {
        ctx.getWindow()?.webContents.send(CH.chatEvent, event);
      }),
  );

  handle<{ id: string }, boolean>(CH.chatDeleteMessage, ({ id }) => {
    chat.deleteMessage(Id.parse(id));
    return true;
  });

  // One-shot completion used by the workspace tools (explain, summarise,
  // flashcards, OCR interpretation...). Nothing is persisted automatically.
  const CompleteSchema = z.object({
    provider: ProviderId,
    model: z.string().min(1).max(200),
    system: z.string().max(20_000).nullable().optional(),
    prompt: z.string().min(1).max(200_000),
    images: z
      .array(z.object({ mime: z.string().max(120), base64: z.string().max(20_000_000) }))
      .max(8)
      .optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().min(16).max(32_000).optional(),
  });

  handle<
    z.infer<typeof CompleteSchema>,
    { text: string; usage: { in: number | null; out: number | null } }
  >(CH.aiComplete, async (input) => {
    const parsed = CompleteSchema.parse(input);
    const def = PROVIDER_MAP[parsed.provider];
    if (!def) throw new Error('Unknown provider.');
    if (!settings.providerConfig(parsed.provider).enabled) {
      throw new Error(`${def.label} is disabled. Enable it in Models.`);
    }
    const adapter = providers.adapter(parsed.provider);
    const controller = new AbortController();
    let text = '';
    const baseTurns: ChatTurn[] = [
      { role: 'system', content: parsed.system?.trim() || '' },
      {
        role: 'user',
        content: parsed.prompt,
        images: parsed.images?.map((image) => ({ mime: image.mime, base64: image.base64 })),
      },
    ];
    const turns = baseTurns.filter((turn) => turn.content.length > 0 || turn.images?.length);
    const outcome = await adapter.stream(
      {
        model: parsed.model,
        turns,
        temperature: parsed.temperature ?? settings.get().temperature,
        maxTokens: parsed.maxTokens,
      },
      (delta) => {
        text += delta;
      },
      controller.signal,
    );
    if (!text.trim()) throw new Error('The provider returned an empty response.');
    return { text: text.trim(), usage: outcome.usage };
  });

  // -------------------------------------------------------------- notes
  interface NoteRow {
    id: string;
    title: string;
    content: string;
    folder: string;
    tags: string;
    pinned: number;
    created_at: number;
    updated_at: number;
  }
  const noteOut = (row: NoteRow) => ({
    id: row.id,
    title: row.title,
    content: row.content,
    folder: row.folder,
    tags: JSON.parse(row.tags) as string[],
    pinned: row.pinned === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });

  handle<{ query?: string } | undefined, ReturnType<typeof noteOut>[]>(CH.notesList, (input) => {
    const query = input?.query?.trim();
    const rows = query
      ? db.all<NoteRow>('SELECT * FROM notes WHERE title LIKE ? OR content LIKE ? OR tags LIKE ? ORDER BY pinned DESC, updated_at DESC', [
          `%${query}%`,
          `%${query}%`,
          `%${query}%`,
        ])
      : db.all<NoteRow>('SELECT * FROM notes ORDER BY pinned DESC, updated_at DESC');
    return rows.map(noteOut);
  });

  handle<{ id?: string; title: string; content: string; folder?: string; tags?: string[]; pinned?: boolean }, ReturnType<typeof noteOut>>(
    CH.notesSave,
    (input) => {
      const title = String(input.title ?? '').slice(0, 300) || 'Untitled note';
      const content = String(input.content ?? '').slice(0, 2_000_000);
      const folder = String(input.folder ?? 'Inbox').slice(0, 120) || 'Inbox';
      const tags = Array.isArray(input.tags) ? input.tags.slice(0, 20).map((t) => String(t).slice(0, 40)) : [];
      const now = Date.now();
      if (input.id) {
        const existing = db.get<NoteRow>('SELECT * FROM notes WHERE id = ?', [input.id]);
        if (!existing) throw new Error('Note not found.');
        db.run('UPDATE notes SET title = ?, content = ?, folder = ?, tags = ?, pinned = ?, updated_at = ? WHERE id = ?', [
          title,
          content,
          folder,
          JSON.stringify(tags),
          input.pinned ?? existing.pinned,
          now,
          input.id,
        ]);
        return noteOut(db.get<NoteRow>('SELECT * FROM notes WHERE id = ?', [input.id])!);
      }
      const id = randomUUID();
      db.run('INSERT INTO notes (id, title, content, folder, tags, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
        id,
        title,
        content,
        folder,
        JSON.stringify(tags),
        input.pinned ? 1 : 0,
        now,
        now,
      ]);
      return noteOut(db.get<NoteRow>('SELECT * FROM notes WHERE id = ?', [id])!);
    },
  );

  handle<{ id: string }, boolean>(CH.notesDelete, ({ id }) => {
    db.run('DELETE FROM notes WHERE id = ?', [Id.parse(id)]);
    return true;
  });

  handle<void, Array<{ folder: string; count: number }>>(CH.notesFolders, () =>
    db.all<{ folder: string; count: number }>('SELECT folder, COUNT(*) as count FROM notes GROUP BY folder ORDER BY folder'),
  );

  // ---------------------------------------------------------- documents
  handle<void, ReturnType<DocumentService['list']>>(CH.docsList, () => documents.list());

  handle<
    { name: string; mime: string; size: number; pages: string[]; projectId?: string | null },
    ReturnType<DocumentService['import']>
  >(CH.docsImport, (input) => documents.import(input));

  handle<{ id: string }, boolean>(CH.docsDelete, ({ id }) => {
    documents.delete(Id.parse(id));
    return true;
  });

  handle<{ id: string }, ReturnType<DocumentService['get']>>(CH.docsGet, ({ id }) => documents.get(Id.parse(id)));

  handle<{ query: string; documentIds?: string[]; limit?: number }, ReturnType<DocumentService['retrieve']>>(
    CH.docsRetrieve,
    ({ query, documentIds, limit }) => documents.retrieve(String(query ?? ''), { documentIds, limit }),
  );

  handle<{ id: string; projectId: string | null }, boolean>(CH.docsAssignProject, ({ id, projectId }) => {
    documents.assignProject(Id.parse(id), projectId);
    return true;
  });

  // -------------------------------------------------------------- study
  interface SubjectRow {
    id: string;
    name: string;
    color: string;
    created_at: number;
  }
  handle<void, ReturnType<typeof subjectOut>[]>(CH.studySubjects, () =>
    db.all<SubjectRow>('SELECT * FROM subjects ORDER BY name').map(subjectOut),
  );

  function subjectOut(row: SubjectRow) {
    return { id: row.id, name: row.name, color: row.color, createdAt: row.created_at };
  }

  handle<{ name: string; color?: string }, ReturnType<typeof subjectOut>>(CH.studyCreateSubject, ({ name, color }) => {
    const clean = String(name ?? '').trim().slice(0, 80);
    if (!clean) throw new Error('Subject name cannot be empty.');
    const id = randomUUID();
    db.run('INSERT INTO subjects (id, name, color, created_at) VALUES (?, ?, ?, ?)', [
      id,
      clean,
      String(color ?? 'indigo').slice(0, 30),
      Date.now(),
    ]);
    return subjectOut(db.get<SubjectRow>('SELECT * FROM subjects WHERE id = ?', [id])!);
  });

  handle<{ id: string }, boolean>(CH.studyDeleteSubject, ({ id }) => {
    db.run('DELETE FROM subjects WHERE id = ?', [Id.parse(id)]);
    db.run('UPDATE flashcards SET subject_id = NULL WHERE subject_id = ?', [id]);
    return true;
  });

  interface CardRow {
    id: string;
    subject_id: string | null;
    question: string;
    answer: string;
    box: number;
    due_at: number;
    source: string;
    created_at: number;
  }
  const cardOut = (row: CardRow) => ({
    id: row.id,
    subjectId: row.subject_id,
    question: row.question,
    answer: row.answer,
    box: row.box,
    dueAt: row.due_at,
    source: row.source,
    createdAt: row.created_at,
  });

  handle<{ subjectId?: string | null; dueOnly?: boolean }, ReturnType<typeof cardOut>[]>(CH.studyCards, (input) => {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (input?.subjectId) {
      clauses.push('subject_id = ?');
      params.push(input.subjectId);
    }
    if (input?.dueOnly) {
      clauses.push('due_at <= ?');
      params.push(Date.now());
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return db
      .all<CardRow>(`SELECT * FROM flashcards ${where} ORDER BY due_at ASC LIMIT 500`, params)
      .map(cardOut);
  });

  handle<{ id?: string; subjectId?: string | null; question: string; answer: string; source?: string }, ReturnType<typeof cardOut>>(
    CH.studySaveCard,
    (input) => {
      const question = String(input.question ?? '').trim().slice(0, 2000);
      const answer = String(input.answer ?? '').trim().slice(0, 8000);
      if (!question || !answer) throw new Error('A flashcard needs both a question and an answer.');
      const now = Date.now();
      if (input.id) {
        db.run('UPDATE flashcards SET question = ?, answer = ?, subject_id = ? WHERE id = ?', [
          question,
          answer,
          input.subjectId ?? null,
          input.id,
        ]);
        return cardOut(db.get<CardRow>('SELECT * FROM flashcards WHERE id = ?', [input.id])!);
      }
      const id = randomUUID();
      db.run(
        'INSERT INTO flashcards (id, subject_id, question, answer, box, due_at, source, created_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
        [id, input.subjectId ?? null, question, answer, now, String(input.source ?? 'manual').slice(0, 60), now],
      );
      return cardOut(db.get<CardRow>('SELECT * FROM flashcards WHERE id = ?', [id])!);
    },
  );

  handle<{ id: string; correct: boolean }, ReturnType<typeof cardOut>>(CH.studyGradeCard, ({ id, correct }) => {
    const row = db.get<CardRow>('SELECT * FROM flashcards WHERE id = ?', [Id.parse(id)]);
    if (!row) throw new Error('Flashcard not found.');
    const intervals = [0, 10 * 60_000, 24 * 60 * 60_000, 3 * 24 * 60 * 60_000, 7 * 24 * 60 * 60_000, 21 * 24 * 60 * 60_000];
    const box = correct ? Math.min(5, row.box + 1) : 1;
    db.run('UPDATE flashcards SET box = ?, due_at = ? WHERE id = ?', [box, Date.now() + intervals[box]!, id]);
    return cardOut(db.get<CardRow>('SELECT * FROM flashcards WHERE id = ?', [id])!);
  });

  handle<{ id: string }, boolean>(CH.studyDeleteCard, ({ id }) => {
    db.run('DELETE FROM flashcards WHERE id = ?', [Id.parse(id)]);
    return true;
  });

  interface QuizRow {
    id: string;
    subject_id: string | null;
    title: string;
    questions: string;
    created_at: number;
  }
  const quizOut = (row: QuizRow) => ({
    id: row.id,
    subjectId: row.subject_id,
    title: row.title,
    questions: JSON.parse(row.questions) as unknown[],
    createdAt: row.created_at,
  });

  handle<{ subjectId?: string | null }, ReturnType<typeof quizOut>[]>(CH.studyQuizzes, (input) => {
    const rows = input?.subjectId
      ? db.all<QuizRow>('SELECT * FROM quizzes WHERE subject_id = ? ORDER BY created_at DESC', [input.subjectId])
      : db.all<QuizRow>('SELECT * FROM quizzes ORDER BY created_at DESC LIMIT 200');
    return rows.map(quizOut);
  });

  handle<{ id?: string; subjectId?: string | null; title: string; questions: unknown[] }, ReturnType<typeof quizOut>>(
    CH.studySaveQuiz,
    (input) => {
      const title = String(input.title ?? '').slice(0, 200) || 'Practice quiz';
      if (!Array.isArray(input.questions) || input.questions.length === 0) throw new Error('A quiz needs at least one question.');
      const id = input.id ?? randomUUID();
      db.run('INSERT INTO quizzes (id, subject_id, title, questions, created_at) VALUES (?, ?, ?, ?, ?)', [
        id,
        input.subjectId ?? null,
        title,
        JSON.stringify(input.questions).slice(0, 500_000),
        Date.now(),
      ]);
      return quizOut(db.get<QuizRow>('SELECT * FROM quizzes WHERE id = ?', [id])!);
    },
  );

  handle<{ id: string }, boolean>(CH.studyDeleteQuiz, ({ id }) => {
    db.run('DELETE FROM quiz_attempts WHERE quiz_id = ?', [Id.parse(id)]);
    db.run('DELETE FROM quizzes WHERE id = ?', [id]);
    return true;
  });

  handle<{ quizId: string; score: number; total: number }, boolean>(CH.studyRecordAttempt, ({ quizId, score, total }) => {
    db.run('INSERT INTO quiz_attempts (id, quiz_id, score, total, created_at) VALUES (?, ?, ?, ?, ?)', [
      randomUUID(),
      Id.parse(quizId),
      Math.max(0, Math.round(score)),
      Math.max(1, Math.round(total)),
      Date.now(),
    ]);
    return true;
  });

  interface GoalRow {
    id: string;
    subject_id: string | null;
    title: string;
    target: number;
    progress: number;
    due_at: number | null;
    created_at: number;
  }
  const goalOut = (row: GoalRow) => ({
    id: row.id,
    subjectId: row.subject_id,
    title: row.title,
    target: row.target,
    progress: row.progress,
    dueAt: row.due_at,
    createdAt: row.created_at,
  });

  handle<void, ReturnType<typeof goalOut>[]>(CH.studyGoals, () =>
    db.all<GoalRow>('SELECT * FROM study_goals ORDER BY created_at DESC').map(goalOut),
  );

  handle<{ id: string }, boolean>(CH.studyDeleteGoal, ({ id }) => {
    db.run('DELETE FROM study_goals WHERE id = ?', [Id.parse(id)]);
    return true;
  });

  handle<{ id?: string; subjectId?: string | null; title: string; target?: number; progress?: number; dueAt?: number | null }, ReturnType<typeof goalOut>>(
    CH.studySaveGoal,
    (input) => {
      const title = String(input.title ?? '').trim().slice(0, 200);
      if (!title) throw new Error('Goal needs a title.');
      if (input.id) {
        db.run('UPDATE study_goals SET title = ?, target = ?, progress = ?, due_at = ? WHERE id = ?', [
          title,
          Math.max(1, Math.round(input.target ?? 10)),
          Math.max(0, Math.round(input.progress ?? 0)),
          input.dueAt ?? null,
          input.id,
        ]);
        return goalOut(db.get<GoalRow>('SELECT * FROM study_goals WHERE id = ?', [input.id])!);
      }
      const id = randomUUID();
      db.run('INSERT INTO study_goals (id, subject_id, title, target, progress, due_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        id,
        input.subjectId ?? null,
        title,
        Math.max(1, Math.round(input.target ?? 10)),
        Math.max(0, Math.round(input.progress ?? 0)),
        input.dueAt ?? null,
        Date.now(),
      ]);
      return goalOut(db.get<GoalRow>('SELECT * FROM study_goals WHERE id = ?', [id])!);
    },
  );

  interface RevisionRow {
    id: string;
    subject_id: string | null;
    title: string;
    note: string;
    done: number;
    created_at: number;
  }
  const revisionOut = (row: RevisionRow) => ({
    id: row.id,
    subjectId: row.subject_id,
    title: row.title,
    note: row.note,
    done: row.done === 1,
    createdAt: row.created_at,
  });

  handle<void, ReturnType<typeof revisionOut>[]>(CH.studyRevision, () =>
    db.all<RevisionRow>('SELECT * FROM revision_items ORDER BY done ASC, created_at DESC').map(revisionOut),
  );

  handle<{ id: string }, boolean>(CH.studyDeleteRevision, ({ id }) => {
    db.run('DELETE FROM revision_items WHERE id = ?', [Id.parse(id)]);
    return true;
  });

  handle<{ id?: string; subjectId?: string | null; title?: string; note?: string; done?: boolean }, ReturnType<typeof revisionOut>>(
    CH.studySaveRevision,
    (input) => {
      if (input.id) {
        const row = db.get<RevisionRow>('SELECT * FROM revision_items WHERE id = ?', [input.id]);
        if (!row) throw new Error('Revision item not found.');
        db.run('UPDATE revision_items SET title = ?, note = ?, done = ? WHERE id = ?', [
          String(input.title ?? row.title).slice(0, 300),
          String(input.note ?? row.note).slice(0, 4000),
          input.done === undefined ? row.done : input.done ? 1 : 0,
          input.id,
        ]);
        return revisionOut(db.get<RevisionRow>('SELECT * FROM revision_items WHERE id = ?', [input.id])!);
      }
      const title = String(input.title ?? '').trim().slice(0, 300);
      if (!title) throw new Error('Add a topic to revise.');
      const id = randomUUID();
      db.run('INSERT INTO revision_items (id, subject_id, title, note, done, created_at) VALUES (?, ?, ?, ?, 0, ?)', [
        id,
        input.subjectId ?? null,
        title,
        String(input.note ?? '').slice(0, 4000),
        Date.now(),
      ]);
      return revisionOut(db.get<RevisionRow>('SELECT * FROM revision_items WHERE id = ?', [id])!);
    },
  );

  // ----------------------------------------------------------- projects
  interface ProjectRow {
    id: string;
    name: string;
    description: string;
    color: string;
    created_at: number;
    updated_at: number;
  }
  const projectOut = (row: ProjectRow) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    color: row.color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });

  handle<void, ReturnType<typeof projectOut>[]>(CH.projectsList, () =>
    db.all<ProjectRow>('SELECT * FROM projects ORDER BY updated_at DESC').map(projectOut),
  );

  handle<{ id?: string; name: string; description?: string; color?: string }, ReturnType<typeof projectOut>>(
    CH.projectsSave,
    (input) => {
      const name = String(input.name ?? '').trim().slice(0, 120);
      if (!name) throw new Error('Project needs a name.');
      const now = Date.now();
      if (input.id) {
        db.run('UPDATE projects SET name = ?, description = ?, color = ?, updated_at = ? WHERE id = ?', [
          name,
          String(input.description ?? '').slice(0, 2000),
          String(input.color ?? 'indigo').slice(0, 30),
          now,
          input.id,
        ]);
        return projectOut(db.get<ProjectRow>('SELECT * FROM projects WHERE id = ?', [input.id])!);
      }
      const id = randomUUID();
      db.run('INSERT INTO projects (id, name, description, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
        id,
        name,
        String(input.description ?? '').slice(0, 2000),
        String(input.color ?? 'indigo').slice(0, 30),
        now,
        now,
      ]);
      return projectOut(db.get<ProjectRow>('SELECT * FROM projects WHERE id = ?', [id])!);
    },
  );

  handle<{ id: string }, boolean>(CH.projectsDelete, ({ id }) => {
    db.run('DELETE FROM project_items WHERE project_id = ?', [Id.parse(id)]);
    db.run('DELETE FROM projects WHERE id = ?', [id]);
    return true;
  });

  handle<{ projectId: string }, Array<{ id: string; kind: string; refId: string; title: string; createdAt: number }>>(
    CH.projectsItems,
    ({ projectId }) =>
      db
        .all<{ id: string; kind: string; ref_id: string; title: string; created_at: number }>(
          'SELECT * FROM project_items WHERE project_id = ? ORDER BY created_at DESC',
          [Id.parse(projectId)],
        )
        .map((row) => ({ id: row.id, kind: row.kind, refId: row.ref_id, title: row.title, createdAt: row.created_at })),
  );

  handle<{ projectId: string; kind: 'conversation' | 'note' | 'document'; refId: string; title: string }, boolean>(
    CH.projectsAddItem,
    ({ projectId, kind, refId, title }) => {
      const exists = db.get('SELECT id FROM project_items WHERE project_id = ? AND kind = ? AND ref_id = ?', [
        projectId,
        kind,
        refId,
      ]);
      if (exists) return true;
      db.run('INSERT INTO project_items (id, project_id, kind, ref_id, title, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        randomUUID(),
        Id.parse(projectId),
        kind,
        Id.parse(refId),
        String(title).slice(0, 300),
        Date.now(),
      ]);
      return true;
    },
  );

  handle<{ id: string }, boolean>(CH.projectsRemoveItem, ({ id }) => {
    db.run('DELETE FROM project_items WHERE id = ?', [Id.parse(id)]);
    return true;
  });

  // ------------------------------------------------------------ browser
  handle<{ url: string; search: keyof typeof import('../shared/constants').SEARCH_ENGINES }, unknown>(
    CH.browserOpen,
    ({ url, search }) => browser.open(url, search),
  );
  handle<{ id: string; url: string; search: keyof typeof import('../shared/constants').SEARCH_ENGINES }, boolean>(
    CH.browserNavigate,
    ({ id, url, search }) => {
      browser.navigate(id, url, search);
      return true;
    },
  );
  handle<{ id: string }, boolean>(CH.browserActivate, ({ id }) => {
    browser.activate(Id.parse(id));
    return true;
  });
  handle<{ id: string }, boolean>(CH.browserBack, ({ id }) => {    browser.back(id);
    return true;
  });
  handle<{ id: string }, boolean>(CH.browserForward, ({ id }) => {
    browser.forward(id);
    return true;
  });
  handle<{ id: string }, boolean>(CH.browserReload, ({ id }) => {
    browser.reload(id);
    return true;
  });
  handle<{ id: string }, boolean>(CH.browserStop, ({ id }) => {
    browser.stop(id);
    return true;
  });
  handle<{ id: string }, boolean>(CH.browserClose, ({ id }) => {
    browser.close(id);
    return true;
  });
  handle<{ x: number; y: number; width: number; height: number }, boolean>(CH.browserSetBounds, (bounds) => {
    browser.setBounds(bounds);
    return true;
  });
  handle<{ visible: boolean }, boolean>(CH.browserSetVisible, ({ visible }) => {
    browser.setVisible(Boolean(visible));
    return true;
  });
  handle<{ id: string }, ReturnType<BrowserService['extract']>>(CH.browserExtract, ({ id }) => browser.extract(id));
  handle<void, ReturnType<BrowserService['list']>>(CH.browserState, () => browser.list());

  interface BookmarkRow {
    id: string;
    url: string;
    title: string;
    created_at: number;
  }
  handle<void, Array<{ id: string; url: string; title: string; createdAt: number }>>(CH.browserBookmarks, () =>
    db.all<BookmarkRow>('SELECT * FROM bookmarks ORDER BY created_at DESC').map((r) => ({
      id: r.id,
      url: r.url,
      title: r.title,
      createdAt: r.created_at,
    })),
  );
  handle<{ url: string; title: string }, boolean>(CH.browserSaveBookmark, ({ url, title }) => {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only http(s) pages can be bookmarked.');
    db.run('INSERT INTO bookmarks (id, url, title, created_at) VALUES (?, ?, ?, ?)', [
      randomUUID(),
      parsed.toString().slice(0, 2000),
      String(title ?? url).slice(0, 300),
      Date.now(),
    ]);
    return true;
  });
  handle<{ id: string }, boolean>(CH.browserDeleteBookmark, ({ id }) => {
    db.run('DELETE FROM bookmarks WHERE id = ?', [Id.parse(id)]);
    return true;
  });

  // ------------------------------------------------------------ capture
  handle<{ types: Array<'screen' | 'window'> }, CaptureSource[]>(CH.captureSources, async ({ types }) => {
    const { desktopCapturer } = await import('electron');
    const sources = await desktopCapturer.getSources({
      types: types.length ? types : ['screen', 'window'],
      thumbnailSize: { width: 360, height: 220 },
      fetchWindowIcons: false,
    });
    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      kind: source.id.startsWith('screen') ? 'screen' : 'window',
      thumbnail: source.thumbnail.isEmpty() ? '' : source.thumbnail.toDataURL(),
    }));
  });

  handle<{ dataUrl: string; name: string; width: number; height: number }, { id: string; file: string }>(
    CH.captureSave,
    ({ dataUrl, name, width, height }) => {
      if (!/^data:image\/png;base64,/.test(dataUrl)) throw new Error('Only PNG captures can be stored.');
      const base64 = dataUrl.slice('data:image/png;base64,'.length);
      if (base64.length > 40_000_000) throw new Error('Capture is too large to store.');
      fs.mkdirSync(ctx.capturesDir, { recursive: true });
      const id = randomUUID();
      const file = path.join(ctx.capturesDir, `${id}.png`);
      fs.writeFileSync(file, Buffer.from(base64, 'base64'));
      db.run('INSERT INTO captures (id, name, file, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        id,
        String(name ?? 'Capture').slice(0, 200),
        file,
        Math.round(width),
        Math.round(height),
        Date.now(),
      ]);
      return { id, file };
    },
  );

  handle<void, Array<{ id: string; name: string; file: string; width: number; height: number; createdAt: number }>>(
    CH.captureList,
    () => {
      const rows = db.all<{ id: string; name: string; file: string; width: number; height: number; created_at: number }>(
        'SELECT * FROM captures ORDER BY created_at DESC',
      );
      return rows
        .filter((row) => fs.existsSync(row.file))
        .map((row) => ({
          id: row.id,
          name: row.name,
          file: row.file,
          width: row.width,
          height: row.height,
          createdAt: row.created_at,
        }));
    },
  );

  handle<{ id: string }, { dataUrl: string; width: number; height: number }>(CH.captureRead, ({ id }) => {
    const row = db.get<{ file: string; width: number; height: number }>(
      'SELECT file, width, height FROM captures WHERE id = ?',
      [Id.parse(id)],
    );
    if (!row) throw new Error('Capture not found.');
    if (!fs.existsSync(row.file)) throw new Error('The capture file is missing from disk.');
    const bytes = fs.readFileSync(row.file);
    if (bytes.length > 40_000_000) throw new Error('Capture is too large to open.');
    return { dataUrl: `data:image/png;base64,${bytes.toString('base64')}`, width: row.width, height: row.height };
  });

  handle<{ id: string }, boolean>(CH.captureDelete, ({ id }) => {    const row = db.get<{ file: string }>('SELECT file FROM captures WHERE id = ?', [Id.parse(id)]);
    if (row) {
      try {
        fs.rmSync(row.file, { force: true });
      } catch {
        /* file already gone */
      }
    }
    db.run('DELETE FROM captures WHERE id = ?', [id]);
    return true;
  });

  // ------------------------------------------------------------ privacy
  handle<void, StorageStats>(CH.privacyStats, () => {
    const count = (table: string) => db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)?.n ?? 0;
    const capturesBytes = fs.existsSync(ctx.capturesDir)
      ? fs.readdirSync(ctx.capturesDir).reduce((sum, file) => {
          try {
            return sum + fs.statSync(path.join(ctx.capturesDir, file)).size;
          } catch {
            return sum;
          }
        }, 0)
      : 0;
    return {
      databaseBytes: db.sizeBytes(),
      capturesBytes,
      conversations: count('conversations'),
      messages: count('messages'),
      notes: count('notes'),
      documents: count('documents'),
      screenshots: count('captures'),
      bookmarks: count('bookmarks'),
    };
  });

  handle<{ target: 'conversations' | 'captures' | 'documents' | 'notes' | 'bookmarks' | 'all' }, boolean>(
    CH.privacyClear,
    ({ target }) => {
      const wipe = () => {
        if (target === 'conversations' || target === 'all') {
          db.run('DELETE FROM messages');
          db.run('DELETE FROM conversations');
        }
        if (target === 'documents' || target === 'all') {
          db.run('DELETE FROM document_chunks');
          db.run('DELETE FROM documents');
        }
        if (target === 'notes' || target === 'all') db.run('DELETE FROM notes');
        if (target === 'bookmarks' || target === 'all') db.run('DELETE FROM bookmarks');
        if (target === 'captures' || target === 'all') {
          if (fs.existsSync(ctx.capturesDir)) {
            for (const file of fs.readdirSync(ctx.capturesDir)) {
              fs.rmSync(path.join(ctx.capturesDir, file), { force: true });
            }
          }
          db.run('DELETE FROM captures');
        }
        if (target === 'all') {
          db.run('DELETE FROM project_items');
          db.run('DELETE FROM projects');
          db.run('DELETE FROM flashcards');
          db.run('DELETE FROM quizzes');
          db.run('DELETE FROM quiz_attempts');
          db.run('DELETE FROM study_goals');
          db.run('DELETE FROM revision_items');
        }
      };
      wipe();
      return true;
    },
  );

  handle<void, string | null>(CH.privacyExport, async () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: app.getVersion(),
      settings: settings.get(),
      conversations: db.all('SELECT * FROM conversations'),
      messages: db.all('SELECT * FROM messages'),
      notes: db.all('SELECT * FROM notes'),
      documents: db.all('SELECT id, name, mime, size, pages, created_at FROM documents'),
      bookmarks: db.all('SELECT * FROM bookmarks'),
      subjects: db.all('SELECT * FROM subjects'),
      flashcards: db.all('SELECT * FROM flashcards'),
      quizzes: db.all('SELECT * FROM quizzes'),
      projects: db.all('SELECT * FROM projects'),
      // API keys are intentionally excluded: they are not user content and
      // never leave the OS keyring.
    };
    const win = ctx.getWindow();
    const options = {
      title: 'Export your data',
      defaultPath: path.join(app.getPath('documents'), `lumen-export-${Date.now()}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return null;
    fs.writeFileSync(result.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return result.filePath;
  });

  // --------------------------------------------------------- shortcuts
  handle<{ shortcuts: ShortcutBinding[] }, { conflicts: string[] }>(CH.shortcutsValidate, ({ shortcuts }) => {
    const seen = new Map<string, string>();
    const conflicts: string[] = [];
    for (const binding of shortcuts ?? []) {
      const key = binding.accelerator.toLowerCase();
      if (!binding.accelerator.trim()) continue;
      if (seen.has(key)) conflicts.push(`${binding.accelerator} is used by ${seen.get(key)} and ${binding.action}`);
      else seen.set(key, binding.action);
    }
    return { conflicts };
  });

  // ------------------------------------------------------------ misc
  ipcMain.handle(CH.clipboardWrite, (_e, text: string) => {
    clipboard.writeText(String(text ?? '').slice(0, 1_000_000));
    return true;
  });
}
