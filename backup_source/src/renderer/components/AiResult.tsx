import type { ReactNode } from 'react';
import { AlertTriangle, Check, Copy, Loader2, MessageSquarePlus, NotebookPen, RefreshCw } from 'lucide-react';
import { Button } from './ui';
import { Markdown } from '../lib/markdown';
import { copyText } from '../lib/format';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { useState } from 'react';

export function AiResult({
  text,
  loading,
  error,
  onRetry,
  onSaveNote,
  emptyHint,
  actions,
}: {
  text: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onSaveNote?: (text: string) => Promise<void> | void;
  emptyHint?: string;
  actions?: ReactNode;
}) {
  const toast = useApp((s) => s.toast);
  const [copied, setCopied] = useState(false);

  const insertIntoChat = () => {
    if (!text) return;
    useApp.getState().setWorkspace('chat');
    window.dispatchEvent(new CustomEvent('lumen:ask', { detail: { text } }));
  };

  if (loading) {
    return (
      <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 text-muted">
        <Loader2 size={20} className="animate-spin" />
        <p className="text-xs">Waiting for the model…</p>
        <div className="w-full max-w-md space-y-2 px-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="shimmer h-3 rounded" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-3 px-8 text-center">
        <AlertTriangle size={20} className="text-danger" />
        <p className="max-w-md text-xs leading-5 text-muted">{error}</p>
        {onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw size={12} /> Try again
          </Button>
        ) : null}
      </div>
    );
  }

  if (!text) {
    return (
      <div className="flex h-full min-h-[200px] items-center justify-center px-8 text-center">
        <p className="max-w-sm text-xs leading-5 text-muted">{emptyHint ?? 'The result will appear here.'}</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1.5 border-b px-3 py-1.5">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            void copyText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
              toast('success', 'Copied to clipboard.');
            });
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button size="sm" variant="ghost" onClick={insertIntoChat}>
          <MessageSquarePlus size={12} /> Open in chat
        </Button>
        {onSaveNote ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void Promise.resolve(onSaveNote(text))
                .then(() => toast('success', 'Saved to Notes.'))
                .catch((error: unknown) =>
                  toast('error', error instanceof Error ? error.message : 'Could not save the note.'),
                );
            }}
          >
            <NotebookPen size={12} /> Save to Notes
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-1.5">{actions}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <Markdown content={text} />
      </div>
    </div>
  );
}

export async function saveNoteFromText(title: string, content: string, folder = 'AI'): Promise<void> {
  await api.notes.save({ title: title.slice(0, 120) || 'AI note', content, folder, tags: ['ai'] });
}
