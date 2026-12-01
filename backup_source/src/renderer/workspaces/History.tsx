import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, History, MessageSquare, Pin, PinOff, Search, Trash2 } from 'lucide-react';
import type { Conversation } from '../../shared/types';
import { WORKSPACES } from '../../shared/constants';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { Button, EmptyState, Input, Select } from '../components/ui';
import { cx, formatDate, truncate } from '../lib/format';

export function HistoryWorkspace() {
  const toast = useApp((s) => s.toast);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [query, setQuery] = useState('');
  const [workspaceFilter, setWorkspaceFilter] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setConversations(await api.chat.list(query || undefined, workspaceFilter || undefined));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load history.');
    } finally {
      setLoading(false);
    }
  }, [query, workspaceFilter, toast]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [load]);

  const remove = async (conversation: Conversation) => {
    try {
      await api.chat.remove(conversation.id);
      await load();
      toast('success', 'Conversation deleted.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the conversation.');
    }
  };

  const exportConversation = async (conversation: Conversation, format: 'md' | 'json') => {
    try {
      const path = await api.chat.export(conversation.id, format);
      if (path) toast('success', `Exported to ${path}`);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Export failed.');
    }
  };

  const total = useMemo(() => conversations.reduce((sum, c) => sum + c.messageCount, 0), [conversations]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-6">
        <header className="mb-4 flex flex-wrap items-end gap-3">
          <div className="flex-1">
            <h1 className="text-lg font-semibold tracking-tight">Conversation history</h1>
            <p className="mt-1 text-xs text-muted">
              {conversations.length} conversations · {total} messages · stored locally
            </p>
          </div>
          <div className="relative w-64">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles and messages"
              className="h-8 pl-7 text-xs"
            />
          </div>
          <Select value={workspaceFilter} onChange={(e) => setWorkspaceFilter(e.target.value)} className="h-8 w-40 text-xs">
            <option value="">All workspaces</option>
            {WORKSPACES.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </Select>
        </header>

        {conversations.length === 0 && !loading ? (
          <EmptyState
            icon={<History size={20} />}
            title="No conversations yet"
            description="Chats you start in the AI Chat workspace appear here with full-text search."
            action={
              <Button variant="primary" onClick={() => setWorkspace('chat')}>
                <MessageSquare size={14} /> Start a chat
              </Button>
            }
          />
        ) : (
          <div className="space-y-1.5">
            {conversations.map((conversation) => (
              <article key={conversation.id} className="group flex items-start gap-3 rounded-xl border bg-surface/60 px-3.5 py-2.5">
                <button
                  onClick={() => {
                    setWorkspace('chat');
                    window.dispatchEvent(new CustomEvent('lumen:open-conversation', { detail: { id: conversation.id } }));
                  }}
                  className="min-w-0 flex-1 text-left"
                  title="Open in Chat"
                >
                  <span className="flex items-center gap-1.5">
                    {conversation.pinned ? <Pin size={11} className="text-brand" /> : null}
                    <span className="truncate text-[12.5px] font-medium text-ink">{conversation.title}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-muted">
                    {truncate(conversation.preview || 'No messages yet', 140)}
                  </span>
                  <span className="mt-1 block text-[10px] text-muted">
                    {conversation.workspace} · {conversation.messageCount} messages · {formatDate(conversation.updatedAt)}
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                  <button
                    onClick={async () => {
                      await api.chat.pin(conversation.id, !conversation.pinned);
                      await load();
                    }}
                    className={cx('rounded p-1.5 text-muted hover:bg-elevated hover:text-ink')}
                    title={conversation.pinned ? 'Unpin' : 'Pin'}
                  >
                    {conversation.pinned ? <PinOff size={13} /> : <Pin size={13} />}
                  </button>
                  <button
                    onClick={() => void exportConversation(conversation, 'md')}
                    className="rounded p-1.5 text-muted hover:bg-elevated hover:text-ink"
                    title="Export Markdown"
                  >
                    <Download size={13} />
                  </button>
                  <button
                    onClick={() => void remove(conversation)}
                    className="rounded p-1.5 text-muted hover:bg-elevated hover:text-danger"
                    title="Delete"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
