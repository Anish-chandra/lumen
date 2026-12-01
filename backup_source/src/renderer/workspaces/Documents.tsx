import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileText,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  Quote,
  ScrollText,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { RetrievedChunk, StoredDocument } from '../../shared/types';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { complete, modelReady, notReadyReason } from '../lib/ai';
import { DOCUMENT_SYSTEM } from '../../shared/prompts';
import { extractDocument, isSupportedDocument } from '../lib/extract';
import { runOcr } from '../lib/ocr';
import { AiResult, saveNoteFromText } from '../components/AiResult';
import { Badge, Button, EmptyState, Input, Modal, Select, Textarea } from '../components/ui';
import { Markdown } from '../lib/markdown';
import { cx, formatBytes, relativeTime } from '../lib/format';
import { parseFlashcards, parseQuiz } from '../lib/parse';

type Tab = 'preview' | 'ask';

export function DocumentsWorkspace() {
  const toast = useApp((s) => s.toast);
  const settings = useApp((s) => s.settings);
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ document: StoredDocument; chunks: Array<{ page: number; text: string }> } | null>(null);
  const [tab, setTab] = useState<Tab>('preview');
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState('');
  const [citations, setCitations] = useState<RetrievedChunk[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quizOpen, setQuizOpen] = useState(false);
  const [quiz, setQuiz] = useState<ReturnType<typeof parseQuiz>>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setDocuments(await api.documents.list());
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not load documents.');
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = async (id: string) => {
    setActiveId(id);
    setTab('preview');
    setAnswer('');
    setCitations([]);
    setError(null);
    try {
      const data = await api.documents.get(id);
      setDetail({ document: data.document, chunks: data.chunks });
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not open the document.');
    }
  };

  const importFiles = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      if (!isSupportedDocument(file.name) && !file.type.startsWith('image/')) {
        toast('error', `${file.name}: unsupported file type.`);
        continue;
      }
      setImporting(file.name);
      try {
        const extracted = await extractDocument(file, async (imageFile) => {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Could not read the image.'));
            reader.readAsDataURL(imageFile);
          });
          const result = await runOcr(dataUrl, { language: settings.language });
          return result.text;
        });
        const stored = await api.documents.import({
          name: extracted.name,
          mime: extracted.mime,
          size: extracted.size,
          pages: extracted.pages,
        });
        await load();
        await open(stored.id);
        toast('success', `${stored.name} imported (${stored.pages} section${stored.pages === 1 ? '' : 's'}).`);
      } catch (err) {
        toast('error', `${file.name}: ${err instanceof Error ? err.message : 'import failed'}`);
      } finally {
        setImporting(null);
      }
    }
  };

  const remove = async (doc: StoredDocument) => {
    try {
      await api.documents.remove(doc.id);
      if (activeId === doc.id) {
        setActiveId(null);
        setDetail(null);
      }
      await load();
      toast('success', 'Document deleted.');
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not delete the document.');
    }
  };

  const ask = async () => {
    if (!detail || !query.trim()) return;
    if (!modelReady()) {
      toast('error', notReadyReason() ?? 'Select a model first.');
      return;
    }
    setLoading(true);
    setError(null);
    setAnswer('');
    try {
      const chunks = await api.documents.retrieve(query, [detail.document.id], 8);
      if (chunks.length === 0) {
        setError('No passage in this document matches that question. Try different wording or a different document.');
        setLoading(false);
        return;
      }
      setCitations(chunks);
      const context = chunks.map((c) => `[p.${c.chunk.page}] ${c.chunk.text}`).join('\n\n---\n\n');
      const text = await complete({
        system: DOCUMENT_SYSTEM,
        prompt: `Question: ${query}\n\nExcerpts:\n${context}`,
        maxTokens: 2000,
      });
      setAnswer(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The request failed.');
    } finally {
      setLoading(false);
    }
  };

  const fullText = (limit = 40_000) => {
    if (!detail) return '';
    return detail.chunks
      .map((c) => `[p.${c.page}] ${c.text}`)
      .join('\n\n')
      .slice(0, limit);
  };

  const runAction = async (kind: 'summarise' | 'points' | 'notes' | 'cards' | 'quiz') => {
    if (!detail) return;
    if (!modelReady()) {
      toast('error', notReadyReason() ?? 'Select a model first.');
      return;
    }
    setActionBusy(kind);
    setError(null);
    try {
      const source = fullText();
      if (kind === 'summarise' || kind === 'points' || kind === 'notes') {
        const prompt =
          kind === 'summarise'
            ? `Summarise this document in 8-12 bullets, then a 3-sentence abstract. Cite pages as [p.N].\n\n${source}`
            : kind === 'points'
              ? `Extract the 10 most important points from this document, ordered by importance. Cite the page for each as [p.N].\n\n${source}`
              : `Turn this document into exam-ready study notes: headings, definitions, formulas, and 5 recall questions. Cite pages as [p.N].\n\n${source}`;
        const text = await complete({ system: DOCUMENT_SYSTEM, prompt, maxTokens: 4000 });
        setTab('ask');
        setAnswer(text);
        setCitations([]);
      } else if (kind === 'cards') {
        const text = await complete({
          system: DOCUMENT_SYSTEM,
          prompt: `Create flashcards from this document. Return ONLY a JSON array of {"question","answer"} objects, 10-20 cards, no prose.\n\n${source}`,
          maxTokens: 4000,
        });
        const cards = parseFlashcards(text);
        if (!cards.length) throw new Error('The model did not return usable flashcards.');
        for (const card of cards) {
          await api.study.saveCard({ question: card.question, answer: card.answer, source: `doc:${detail.document.id}` });
        }
        toast('success', `${cards.length} flashcards saved to Study.`);
      } else {
        const text = await complete({
          system: DOCUMENT_SYSTEM,
          prompt: `Create a multiple-choice quiz from this document. Return ONLY JSON {"title": string, "questions":[{"question":string,"options":[4 strings],"answerIndex":number,"explanation":string}]} with 6 questions.\n\n${source}`,
          maxTokens: 4000,
        });
        const parsed = parseQuiz(text);
        if (!parsed) throw new Error('The model did not return a usable quiz.');
        setQuiz(parsed);
        setQuizOpen(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The request failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const saveQuiz = async () => {
    if (!quiz) return;
    try {
      await api.study.saveQuiz({ title: quiz.title, questions: quiz.questions });
      toast('success', 'Quiz saved to Study.');
      setQuizOpen(false);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not save the quiz.');
    }
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[300px] shrink-0 flex-col border-r bg-surface/30">
        <div className="space-y-2 border-b p-2.5">
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            accept=".pdf,.txt,.md,.csv,.docx,.json,.log,.html,.png,.jpg,.jpeg,.webp"
            onChange={(e) => {
              if (e.target.files?.length) void importFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <Button variant="primary" className="w-full justify-center" onClick={() => fileRef.current?.click()} loading={Boolean(importing)}>
            <Upload size={14} /> Import documents
          </Button>
          <p className="px-1 text-[10px] leading-4 text-muted">
            PDF, DOCX, TXT, MD, CSV, JSON and images (OCR). Text is extracted on this device and stored in SQLite.
          </p>
        </div>

        <div
          className="min-h-0 flex-1 overflow-y-auto p-1.5"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files.length) void importFiles(e.dataTransfer.files);
          }}
        >
          {documents.length === 0 ? (
            <p className="px-2 py-6 text-center text-[11px] leading-5 text-muted">No documents yet. Import one or drop a file here.</p>
          ) : (
            documents.map((doc) => (
              <div
                key={doc.id}
                className={cx(
                  'group flex items-start gap-2 rounded-lg px-2 py-2 transition',
                  activeId === doc.id ? 'bg-brand/12' : 'hover:bg-elevated/70',
                )}
              >
                <button onClick={() => void open(doc.id)} className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-1.5">
                    <FileText size={12} className="shrink-0 text-muted" />
                    <span className="truncate text-[12px] font-medium text-ink">{doc.name}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[10.5px] text-muted">
                    {doc.pages} sections · {formatBytes(doc.size)} · {relativeTime(doc.createdAt)}
                  </span>
                </button>
                <button
                  onClick={() => void remove(doc)}
                  className="rounded p-1 text-muted opacity-0 transition hover:text-danger group-hover:opacity-100"
                  aria-label="Delete document"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {!detail ? (
          <EmptyState
            icon={<FileText size={20} />}
            title="Document analysis with citations"
            description="Imports are parsed locally. Questions use BM25 retrieval over the extracted sections, so answers can cite the page they came from."
            action={
              <Button variant="primary" onClick={() => fileRef.current?.click()}>
                <Plus size={14} /> Import a document
              </Button>
            }
          />
        ) : (
          <>
            <header className="flex items-center gap-2 border-b px-4 py-2">
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-semibold text-ink">{detail.document.name}</p>
                <p className="text-[10.5px] text-muted">
                  {detail.document.pages} sections · {formatBytes(detail.document.size)} · {detail.document.textLength.toLocaleString()} characters
                </p>
              </div>
              <div className="ml-auto flex items-center gap-1.5">
                <Button size="sm" variant={tab === 'preview' ? 'secondary' : 'ghost'} onClick={() => setTab('preview')}>
                  <ScrollText size={12} /> Preview
                </Button>
                <Button size="sm" variant={tab === 'ask' ? 'secondary' : 'ghost'} onClick={() => setTab('ask')}>
                  <MessageSquare size={12} /> Ask
                </Button>
              </div>
            </header>

            <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-1.5">
              <Badge tone="brand">
                <Sparkles size={10} /> Analyse
              </Badge>
              {(
                [
                  ['summarise', 'Summarise'],
                  ['points', 'Key points'],
                  ['notes', 'Study notes'],
                  ['cards', 'Flashcards'],
                  ['quiz', 'Quiz'],
                ] as const
              ).map(([kind, label]) => (
                <Button key={kind} size="sm" variant="ghost" onClick={() => void runAction(kind)} loading={actionBusy === kind}>
                  {kind === 'cards' ? <Layers size={11} /> : null}
                  {label}
                </Button>
              ))}
            </div>

            {tab === 'preview' ? (
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                {detail.chunks.length === 0 ? (
                  <p className="text-xs text-muted">No text was extracted.</p>
                ) : (
                  <div className="mx-auto max-w-3xl space-y-4">
                    {detail.chunks.slice(0, 60).map((chunk, index) => (
                      <article key={index} className="rounded-xl border bg-surface/60 p-3">
                        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">p.{chunk.page}</p>
                        <p className="whitespace-pre-wrap text-[12.5px] leading-6 text-ink/90">{chunk.text}</p>
                      </article>
                    ))}
                    {detail.chunks.length > 60 ? (
                      <p className="text-center text-[11px] text-muted">Showing the first 60 sections of {detail.chunks.length}.</p>
                    ) : null}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="border-b px-4 py-2">
                  <div className="flex gap-2">
                    <Input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void ask();
                      }}
                      placeholder="Ask a question about this document…"
                      className="h-9 text-xs"
                    />
                    <Button variant="primary" onClick={() => void ask()} loading={loading}>
                      <Search size={13} /> Ask
                    </Button>
                  </div>
                  {citations.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <span className="flex items-center gap-1 text-[10px] text-muted">
                        <Quote size={10} /> Sources:
                      </span>
                      {Array.from(new Set(citations.map((c) => c.chunk.page))).map((page) => (
                        <span key={page} className="chip">
                          p.{page}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="min-h-0 flex-1">
                  <AiResult
                    text={answer}
                    loading={loading}
                    error={error}
                    onRetry={() => void ask()}
                    onSaveNote={(text) =>
                      saveNoteFromText(`Q&A · ${detail.document.name}`, `${text}\n\n---\nSource: ${detail.document.name}`, 'Documents')
                    }
                    emptyHint="Ask a question and the answer will cite the page numbers used from this document."
                  />
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <Modal
        open={quizOpen}
        onClose={() => setQuizOpen(false)}
        title={quiz?.title ?? 'Generated quiz'}
        description={`${quiz?.questions.length ?? 0} questions`}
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
          {quiz?.questions.map((q, index) => (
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
