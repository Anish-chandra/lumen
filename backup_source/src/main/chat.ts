import { randomUUID } from 'node:crypto';
import type {
  Attachment,
  ChatDeltaEvent,
  ChatDoneEvent,
  ChatErrorEvent,
  ChatMessage,
  ChatSendInput,
  Conversation,
  Role,
} from '../shared/types';
import { BASE_SYSTEM, withContext } from '../shared/prompts';
import type { Db } from './db';
import type { ProviderService } from './providers';
import type { ChatTurn } from './providers/types';
import { ProviderError } from './providers/types';
import type { SettingsStore } from './settings';

export type ChatEmitter = (event: ChatDeltaEvent | ChatDoneEvent | ChatErrorEvent) => void;

interface ConversationRow {
  id: string;
  title: string;
  pinned: number;
  provider: string | null;
  model: string | null;
  workspace: string;
  created_at: number;
  updated_at: number;
  message_count?: number;
  preview?: string | null;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: string;
  content: string;
  attachments: string;
  provider: string | null;
  model: string | null;
  error: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  created_at: number;
}

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    title: row.title,
    pinned: row.pinned === 1,
    provider: row.provider,
    model: row.model,
    workspace: row.workspace,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: row.message_count ?? 0,
    preview: row.preview ?? '',
  };
}

function parseAttachments(raw: string): Attachment[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Attachment[]) : [];
  } catch {
    return [];
  }
}

function toMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role as Role,
    content: row.content,
    attachments: parseAttachments(row.attachments),
    provider: row.provider,
    model: row.model,
    createdAt: row.created_at,
    error: row.error,
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
  };
}

/** Trim history to a character budget, always keeping the newest turns. */
export function trimHistory(messages: ChatMessage[], budget = 90_000): ChatMessage[] {
  const kept: ChatMessage[] = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    const cost = message.content.length + 200;
    if (used + cost > budget && kept.length > 0) break;
    used += cost;
    kept.unshift(message);
  }
  return kept;
}

export function deriveTitle(text: string): string {
  const firstLine = text.replace(/\s+/g, ' ').trim();
  if (!firstLine) return 'New conversation';
  return firstLine.length > 58 ? `${firstLine.slice(0, 58)}…` : firstLine;
}

export class ChatService {
  private readonly controllers = new Map<string, { controller: AbortController; conversationId: string }>();

  constructor(
    private readonly db: Db,
    private readonly providers: ProviderService,
    private readonly settings: SettingsStore,
  ) {}

  list(query: string | null, workspace: string | null): Conversation[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (workspace) {
      where.push('c.workspace = ?');
      params.push(workspace);
    }
    if (query) {
      where.push(
        `(c.title LIKE ? OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.content LIKE ?))`,
      );
      params.push(`%${query}%`, `%${query}%`);
    }
    const sql = `
      SELECT c.*, 
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
        (SELECT m.content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS preview
      FROM conversations c
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY c.pinned DESC, c.updated_at DESC
      LIMIT 300`;
    return this.db.all<ConversationRow>(sql, params).map(toConversation);
  }

  get(id: string): { conversation: Conversation; messages: ChatMessage[] } {
    const row = this.db.get<ConversationRow>(
      `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
       FROM conversations c WHERE c.id = ?`,
      [id],
    );
    if (!row) throw new Error('Conversation not found.');
    const messages = this.db
      .all<MessageRow>('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC', [id])
      .map(toMessage);
    return { conversation: toConversation(row), messages };
  }

  create(input: { workspace?: string; provider?: string | null; model?: string | null; title?: string }): Conversation {
    const now = Date.now();
    const id = randomUUID();
    const workspace = input.workspace ?? 'chat';
    const title = (input.title ?? 'New conversation').slice(0, 120);
    this.db.run(
      `INSERT INTO conversations (id, title, pinned, provider, model, workspace, created_at, updated_at)
       VALUES (?, ?, 0, ?, ?, ?, ?, ?)`,
      [id, title, input.provider ?? null, input.model ?? null, workspace, now, now],
    );
    return this.get(id).conversation;
  }

  rename(id: string, title: string): void {
    const clean = title.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!clean) throw new Error('Title cannot be empty.');
    this.db.run('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?', [clean, Date.now(), id]);
  }

  pin(id: string, pinned: boolean): void {
    this.db.run('UPDATE conversations SET pinned = ? WHERE id = ?', [pinned ? 1 : 0, id]);
  }

  delete(id: string): void {
    this.abortByConversation(id);
    this.db.run('DELETE FROM messages WHERE conversation_id = ?', [id]);
    this.db.run('DELETE FROM conversations WHERE id = ?', [id]);
  }

  deleteMessage(id: string): void {
    const row = this.db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', [id]);
    if (!row) return;
    this.db.run('DELETE FROM messages WHERE id = ?', [id]);
    this.db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [Date.now(), row.conversation_id]);
  }

  private insertMessage(input: {
    conversationId: string;
    role: Role;
    content: string;
    attachments?: Attachment[];
    provider?: string | null;
    model?: string | null;
    error?: string | null;
  }): ChatMessage {
    const id = randomUUID();
    const now = Date.now();
    this.db.run(
      `INSERT INTO messages (id, conversation_id, role, content, attachments, provider, model, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.conversationId,
        input.role,
        input.content,
        JSON.stringify(input.attachments ?? []),
        input.provider ?? null,
        input.model ?? null,
        input.error ?? null,
        now,
      ],
    );
    this.db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [now, input.conversationId]);
    return {
      id,
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      attachments: input.attachments ?? [],
      provider: input.provider ?? null,
      model: input.model ?? null,
      createdAt: now,
      error: input.error ?? null,
      tokensIn: null,
      tokensOut: null,
    };
  }

  private updateAssistant(
    id: string,
    content: string,
    extra: { tokensIn?: number | null; tokensOut?: number | null; error?: string | null },
  ): void {
    this.db.run('UPDATE messages SET content = ?, tokens_in = ?, tokens_out = ?, error = ? WHERE id = ?', [
      content,
      extra.tokensIn ?? null,
      extra.tokensOut ?? null,
      extra.error ?? null,
      id,
    ]);
  }

  private toTurns(messages: ChatMessage[], system: string): ChatTurn[] {
    const turns: ChatTurn[] = [{ role: 'system', content: system }];
    for (const message of trimHistory(messages)) {
      if (message.role === 'system') continue;
      if (message.error) continue;
      const images = message.attachments
        .filter((a) => a.kind === 'image' && typeof a.dataUrl === 'string' && a.dataUrl.startsWith('data:'))
        .map((a) => {
          const [meta, base64] = a.dataUrl!.split(',', 2);
          const mime = meta?.slice(5).split(';')[0] ?? 'image/png';
          return { mime, base64: base64 ?? '' };
        })
        .filter((i) => i.base64.length > 0);
      turns.push({ role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content, images });
    }
    return turns;
  }

  /** Start a streaming completion. Returns the request id used for abort. */
  async send(input: ChatSendInput, emit: ChatEmitter): Promise<{ requestId: string }> {
    const { conversation } = this.get(input.conversationId);
    const settings = this.settings.get();
    const system = withContext(input.system?.trim() || BASE_SYSTEM, input.context);

    const userMessage = this.insertMessage({
      conversationId: conversation.id,
      role: 'user',
      content: input.content,
      attachments: input.attachments,
    });

    if (conversation.title === 'New conversation' || conversation.messageCount === 0) {
      this.rename(conversation.id, deriveTitle(input.content));
    }
    this.db.run('UPDATE conversations SET provider = ?, model = ?, updated_at = ? WHERE id = ?', [
      input.provider,
      input.model,
      Date.now(),
      conversation.id,
    ]);

    return this.runCompletion({
      conversationId: conversation.id,
      history: [...this.history(conversation.id)],
      system,
      provider: input.provider,
      model: input.model,
      temperature: input.temperature ?? settings.temperature,
      emit,
      userMessage,
    });
  }

  private history(conversationId: string): ChatMessage[] {
    return this.db
      .all<MessageRow>('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC', [conversationId])
      .map(toMessage);
  }

  private async runCompletion(args: {
    conversationId: string;
    history: ChatMessage[];
    system: string;
    provider: ChatSendInput['provider'];
    model: string;
    temperature: number;
    emit: ChatEmitter;
    userMessage: ChatMessage | null;
  }): Promise<{ requestId: string }> {
    const requestId = randomUUID();
    const controller = new AbortController();
    this.controllers.set(requestId, { controller, conversationId: args.conversationId });

    const assistant = this.insertMessage({
      conversationId: args.conversationId,
      role: 'assistant',
      content: '',
      provider: args.provider,
      model: args.model,
    });

    const turns = this.toTurns(args.history, args.system);
    const streaming = this.settings.get().streaming;
    let buffer = '';
    let lastFlush = 0;
    const pending: string[] = [];

    const flushPending = () => {
      if (pending.length === 0) return;
      const text = pending.join('');
      pending.length = 0;
      args.emit({ requestId, conversationId: args.conversationId, delta: text });
    };

    const emitDelta = (text: string) => {
      buffer += text;
      if (!streaming) return;
      const now = Date.now();
      // Coalesce deltas so the renderer is not flooded during long generations.
      if (now - lastFlush > 40) {
        lastFlush = now;
        flushPending();
        args.emit({ requestId, conversationId: args.conversationId, delta: text });
      } else {
        pending.push(text);
      }
    };

    void (async () => {
      try {
        const adapter = this.providers.adapter(args.provider);
        const outcome = await adapter.stream(
          { model: args.model, turns, temperature: args.temperature },
          emitDelta,
          controller.signal,
        );
        flushPending();
        const content = buffer.trim();
        if (!content) {
          throw new ProviderError('The provider returned an empty response.');
        }
        if (!streaming) {
          args.emit({ requestId, conversationId: args.conversationId, delta: content });
        }
        this.updateAssistant(assistant.id, content, {
          tokensIn: outcome.usage.in,
          tokensOut: outcome.usage.out,
          error: null,
        });
        this.db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [Date.now(), args.conversationId]);
        args.emit({
          requestId,
          conversationId: args.conversationId,
          message: { ...assistant, content, tokensIn: outcome.usage.in, tokensOut: outcome.usage.out },
          usage: outcome.usage,
        });
      } catch (error) {
        flushPending();
        const aborted = controller.signal.aborted;
        const message = aborted
          ? 'Generation stopped.'
          : error instanceof Error
            ? error.message
            : 'The provider failed without a message.';
        if (buffer.trim()) {
          this.updateAssistant(assistant.id, buffer.trim(), { error: message });
        } else {
          this.updateAssistant(assistant.id, '', { error: message });
        }
        args.emit({ requestId, conversationId: args.conversationId, message, aborted });
        if (error instanceof Error && !aborted) console.error('[chat] provider error', error.message);
      } finally {
        this.controllers.delete(requestId);
        void args.userMessage;
      }
    })();

    return { requestId };
  }

  async regenerate(conversationId: string, messageId: string, emit: ChatEmitter): Promise<{ requestId: string }> {
    const target = this.db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', [messageId]);
    if (!target || target.conversation_id !== conversationId) throw new Error('Message not found.');
    if (target.role !== 'assistant') throw new Error('Only assistant messages can be regenerated.');
    // Remove the target and anything after it, then re-run from the remaining history.
    this.db.run('DELETE FROM messages WHERE conversation_id = ? AND created_at >= ?', [conversationId, target.created_at]);
    const { conversation } = this.get(conversationId);
    const settings = this.settings.get();
    const provider = (conversation.provider ?? settings.defaultProvider) as ChatSendInput['provider'];
    const model = conversation.model ?? settings.defaultModel;
    return this.runCompletion({
      conversationId,
      history: this.history(conversationId),
      system: BASE_SYSTEM,
      provider,
      model,
      temperature: settings.temperature,
      emit,
      userMessage: null,
    });
  }

  async editAndResend(
    conversationId: string,
    messageId: string,
    content: string,
    emit: ChatEmitter,
  ): Promise<{ requestId: string }> {
    const target = this.db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', [messageId]);
    if (!target || target.conversation_id !== conversationId) throw new Error('Message not found.');
    if (target.role !== 'user') throw new Error('Only user messages can be edited.');
    const clean = content.trim();
    if (!clean) throw new Error('Message cannot be empty.');
    this.db.run('UPDATE messages SET content = ? WHERE id = ?', [clean, messageId]);
    this.db.run('DELETE FROM messages WHERE conversation_id = ? AND created_at > ?', [conversationId, target.created_at]);
    const { conversation } = this.get(conversationId);
    const settings = this.settings.get();
    return this.runCompletion({
      conversationId,
      history: this.history(conversationId),
      system: BASE_SYSTEM,
      provider: (conversation.provider ?? settings.defaultProvider) as ChatSendInput['provider'],
      model: conversation.model ?? settings.defaultModel,
      temperature: settings.temperature,
      emit,
      userMessage: null,
    });
  }

  abort(requestId: string): void {
    this.controllers.get(requestId)?.controller.abort();
  }

  abortByConversation(conversationId: string): void {
    for (const [id, entry] of this.controllers) {
      if (entry.conversationId !== conversationId) continue;
      entry.controller.abort();
      this.controllers.delete(id);
    }
  }

  abortAll(): void {
    for (const entry of this.controllers.values()) entry.controller.abort();
    this.controllers.clear();
  }

  exportMarkdown(conversationId: string): string {
    const { conversation, messages } = this.get(conversationId);
    const lines = [
      `# ${conversation.title}`,
      '',
      `- Exported: ${new Date().toISOString()}`,
      `- Provider: ${conversation.provider ?? 'n/a'}`,
      `- Model: ${conversation.model ?? 'n/a'}`,
      '',
    ];
    for (const message of messages) {
      lines.push(`## ${message.role === 'user' ? 'You' : 'Lumen'} — ${new Date(message.createdAt).toLocaleString()}`);
      lines.push('');
      lines.push(message.content || (message.error ? `_${message.error}_` : ''));
      for (const attachment of message.attachments) {
        lines.push('', `> Attachment: ${attachment.name} (${attachment.mime})`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  exportJson(conversationId: string): string {
    const { conversation, messages } = this.get(conversationId);
    return JSON.stringify({ conversation, messages }, null, 2);
  }
}
