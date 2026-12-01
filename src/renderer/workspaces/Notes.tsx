import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Folder,
  Layers,
  Loader2,
  NotebookPen,
  Pin,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Note } from '../../shared/types';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { complete, modelReady, notReadyReason } from '../lib/ai';
import { NOTES_SYSTEM } from '../../shared/prompts';
import { Badge, Button, EmptyState, Input, Modal, Textarea } from '../components/ui';
import { Markdown } from '../lib/markdown';
import { cx, downloadText, relativeTime } from '../lib/format';
import { parseFlashcards, parseQuiz } from '../lib/parse';

export function NotesWorkspace() {
  const toast = useApp((s) => s.toast);
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<Array<{ folder: string; count: number }>>([]);
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [active, setActive] = useState<Note | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [quizOpen, setQuizOpen] = useState(false);
  const [generatedQuiz, setGeneratedQuiz] = useState<ReturnType<typeof parseQuiz>>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  const load = useCallback(async () => {
    try {
      const [list, folderList] = await Promise.all([api.notes.list(query || undefined), api.notes.folders()]);
      setNotes(list);
      setFolders(folderList);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load notes.');
    }
  }, [query, toast]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [load]);

  const select = (note: Note) => {
    void flush();
    setActive(note);
    setTitle(note.title);
    setContent(note.content);
    setTags(note.tags.join(', '));
    setSavedAt(note.updatedAt);
    dirty.current = false;
  };

  const flush = useCallback(async () => {
    if (!active || !dirty.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaving(true);
    try {
      const saved = await api.notes.save({
        id: active.id,
        title: title || 'Untitled note',
        content,
        folder: active.folder,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        pinned: active.pinned,
      });
      dirty.current = false;
      setSavedAt(saved.updatedAt);
      setActive(saved);
      setNotes((prev) => prev.map((n) => (n.id === saved.id ? saved : n)));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save the note.');
    } finally {
      setSaving(false);
    }
  }, [active, title, content, tags, toast]);

  const scheduleSave = () => {
    dirty.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flush(), 900);
  };

  useEffect(() => {
    const handler = () => void flush();
    window.addEventListener('beforeunload', handler);
    return () => {
      window.removeEventListener('beforeunload', handler);
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [flush]);

  const createNote = async () => {
    try {
      const note = await api.notes.save({ title: 'Untitled note', content: '', folder: folder ?? 'Inbox', tags: [] });
      await load();
      select(note);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not create a note.');
    }
  };

  const remove = async (note: Note) => {
    try {
      await api.notes.remove(note.id);
      if (active?.id === note.id) {
        setActive(null);
        setTitle('');
        setContent('');
      }
      await load();
      toast('success', 'Note deleted.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the note.');
    }
  };

  const togglePin = async () => {
    if (!active) return;
    try {
      const saved = await api.notes.save({
        id: active.id,
        title: title || 'Untitled note',
        content,
        folder: active.folder,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        pinned: !active.pinned,
      });
      setActive(saved);
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not update the note.');
    }
  };

  const ai = async (kind: 'summarise' | 'explain' | 'cards' | 'quiz') => {
    if (!active) return;
    if (!modelReady()) {
      toast('error', notReadyReason() ?? 'Select a model first.');
      return;
    }
    if (!content.trim()) {
      toast('info', 'Write something first.');
      return;
    }
    setAiBusy(kind);
    try {
      if (kind === 'summarise') {
        const text = await complete({
          system: NOTES_SYSTEM,
          prompt: `Summarise these notes as 5-8 bullets, then one "so what" line.\n\n${content}`,
          maxTokens: 1200,
        });
        setContent((prev) => `${prev}\n\n## Summary\n\n${text}`);
        scheduleSave();
      } else if (kind === 'explain') {
        const text = await complete({
          system: NOTES_SYSTEM,
          prompt: `Explain the hardest idea in these notes in simpler terms with one concrete example.\n\n${content}`,
          maxTokens: 1200,
        });
        setContent((prev) => `${prev}\n\n## Explained\n\n${text}`);
        scheduleSave();
      } else if (kind === 'cards') {
        const text = await complete({
          system: NOTES_SYSTEM,
          prompt: `Create flashcards from these notes. Return ONLY a JSON array of objects with "question" and "answer" strings, 8-15 cards, no prose.\n\n${content}`,
          maxTokens: 3000,
        });
        const cards = parseFlashcards(text);
        if (cards.length === 0) throw new Error('The model did not return usable flashcards. Try again.');
        for (const card of cards) {
          await api.study.saveCard({ question: card.question, answer: card.answer, source: `note:${active.id}` });
        }
        toast('success', `${cards.length} flashcards added to Study.`);
      } else {
        const text = await complete({
          system: NOTES_SYSTEM,
          prompt: `Create a multiple-choice quiz from these notes. Return ONLY JSON: {"title": string, "questions": [{"question": string, "options": [4 strings], "answerIndex": number, "explanation": string}]} with 5 questions, no prose.\n\n${content}`,
          maxTokens: 3000,
        });
        const quiz = parseQuiz(text);
        if (!quiz) throw new Error('The model did not return a usable quiz. Try again.');
        setGeneratedQuiz(quiz);
        setQuizOpen(true);
      }
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The AI request failed.');
    } finally {
      setAiBusy(null);
    }
  };

  const saveQuiz = async () => {
    if (!generatedQuiz) return;
    try {
      await api.study.saveQuiz({ title: generatedQuiz.title, questions: generatedQuiz.questions });
      toast('success', 'Quiz saved to Study.');
      setQuizOpen(false);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save the quiz.');
    }
  };

  const visible = useMemo(
    () => (folder ? notes.filter((n) => n.folder === folder) : notes),
    [notes, folder],
  );

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[280px] shrink-0 flex-col border-r bg-surface/30">
        <div className="space-y-2 border-b p-2.5">
          <Button variant="primary" className="w-full justify-center" onClick={() => void createNote()}>
            <Plus size={14} /> New note
          </Button>
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" className="h-8 pl-7 text-xs" />
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              onClick={() => setFolder(null)}
              className={cx('chip transition', !folder && 'border-brand/40 text-brand')}
            >
              All {notes.length}
            </button>
            {folders.map((f) => (
              <button
                key={f.folder}
                onClick={() => setFolder(f.folder)}
                className={cx('chip transition', folder === f.folder && 'border-brand/40 text-brand')}
              >
                {f.folder} {f.count}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {visible.length === 0 ? (
            <p className="px-2 py-6 text-center text-[11px] leading-5 text-muted">
              {notes.length === 0 ? 'No notes yet. Create one to start writing.' : 'No notes match this filter.'}
            </p>
          ) : (
            visible.map((note) => (
              <button
                key={note.id}
                onClick={() => select(note)}
                className={cx(
                  'w-full rounded-lg px-2.5 py-2 text-left transition',
                  active?.id === note.id ? 'bg-brand/12' : 'hover:bg-elevated/70',
                )}
              >
                <span className="flex items-center gap-1.5">
                  {note.pinned ? <Pin size={10} className="shrink-0 text-brand" /> : null}
                  <span className="truncate text-[12px] font-medium text-ink">{note.title}</span>
                </span>
                <span className="mt-0.5 block truncate text-[10.5px] text-muted">
                  {note.folder} · {relativeTime(note.updatedAt)}
                </span>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {!active ? (
          <EmptyState
            icon={<NotebookPen size={20} />}
            title="Your local notebook"
            description="Notes are stored in SQLite on this device. Markdown, tags, folders, autosave, and AI actions that write back into the note."
            action={
              <Button variant="primary" onClick={() => void createNote()}>
                <Plus size={14} /> Create the first note
              </Button>
            }
          />
        ) : (
          <>
            <div className="flex items-center gap-2 border-b px-4 py-2">
              <Input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  scheduleSave();
                }}
                className="h-8 flex-1 border-0 bg-transparent px-1 text-sm font-semibold focus:ring-0"
                placeholder="Note title"
              />
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => setPreview((p) => !p)}>
                  {preview ? 'Edit' : 'Preview'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void togglePin()}>
                  <Pin size={12} className={active.pinned ? 'text-brand' : ''} />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => downloadText(`${title || 'note'}.md`, content, 'text/markdown')}
                >
                  <Download size={12} />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void remove(active)}>
                  <Trash2 size={12} />
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b px-4 py-1.5">
              <span className="flex items-center gap-1 text-[11px] text-muted">
                <Folder size={11} />
                <select
                  value={active.folder}
                  onChange={(e) => {
                    const next = e.target.value;
                    setActive({ ...active, folder: next });
                    dirty.current = true;
                    void api.notes
                      .save({ id: active.id, title, content, folder: next, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) })
                      .then(load)
                      .catch(() => toast('error', 'Could not move the note.'));
                  }}
                  className="rounded border-0 bg-transparent text-[11px] text-ink outline-none"
                >
                  {Array.from(new Set([active.folder, 'Inbox', 'Study', 'DSA', 'AI', ...folders.map((f) => f.folder)])).map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </span>
              <Input
                value={tags}
                onChange={(e) => {
                  setTags(e.target.value);
                  scheduleSave();
                }}
                placeholder="tags, comma separated"
                className="h-6 max-w-[240px] border-0 bg-transparent px-1 text-[11px] focus:ring-0"
              />
              <span className="ml-auto flex items-center gap-1 text-[10.5px] text-muted">
                {saving ? <Loader2 size={11} className="animate-spin" /> : <Save size={11} />}
                {saving ? 'Saving…' : savedAt ? `Saved ${relativeTime(savedAt)}` : 'Unsaved'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-1.5">
              <Badge tone="brand">
                <Sparkles size={10} /> AI
              </Badge>
              {(
                [
                  ['summarise', 'Summarise'],
                  ['explain', 'Explain'],
                  ['cards', 'Flashcards'],
                  ['quiz', 'Quiz'],
                ] as const
              ).map(([kind, label]) => (
                <Button key={kind} size="sm" variant="ghost" onClick={() => void ai(kind)} loading={aiBusy === kind}>
                  {kind === 'cards' ? <Layers size={11} /> : null}
                  {label}
                </Button>
              ))}
              <span className="ml-auto text-[10px] text-muted">AI output is appended to the note — review before keeping.</span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {preview ? (
                <div className="mx-auto max-w-3xl px-6 py-4">
                  <Markdown content={content || '_Nothing written yet._'} />
                </div>
              ) : (
                <Textarea
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    scheduleSave();
                  }}
                  onBlur={() => void flush()}
                  placeholder="Write in Markdown. Autosaves as you type."
                  className="h-full min-h-full resize-none rounded-none border-0 bg-transparent px-6 py-4 font-mono text-[12.5px] leading-6 focus:ring-0"
                />
              )}
            </div>
          </>
        )}
      </section>

      <Modal
        open={quizOpen}
        onClose={() => setQuizOpen(false)}
        title={generatedQuiz?.title ?? 'Generated quiz'}
        description={`${generatedQuiz?.questions.length ?? 0} questions. Review before saving.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setQuizOpen(false)}>
              Discard
            </Button>
            <Button variant="primary" onClick={() => void saveQuiz()}>
              Save to Study
            </Button>
          </>
        }
      >
        <ol className="space-y-3">
          {generatedQuiz?.questions.map((q, index) => (
            <li key={index} className="rounded-lg border bg-base/40 p-3">
              <p className="text-xs font-medium text-ink">
                {index + 1}. {q.question}
              </p>
              <ul className="mt-1.5 space-y-0.5">
                {q.options.map((option, i) => (
                  <li key={i} className={cx('text-[11.5px]', i === q.answerIndex ? 'text-success' : 'text-muted')}>
                    {String.fromCharCode(65 + i)}. {option}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </Modal>
    </div>
  );
}
