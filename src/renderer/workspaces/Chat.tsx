import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { Attachment, ChatMessage, Conversation } from '../../shared/types';
import { BASE_SYSTEM } from '../../shared/prompts';
import { useApp, providerLabel } from '../stores/app';
import { api } from '../lib/api';
import { isChatDelta, isChatDone, isChatError } from '../../shared/api';
import { Markdown } from '../lib/markdown';
import { Button, EmptyState, Input, Textarea } from '../components/ui';
import { copyText, cx, formatBytes, relativeTime, truncate } from '../lib/format';
import { extractDocument, isImage, readImage } from '../lib/extract';
import { runOcr } from '../lib/ocr';

interface DraftAttachment extends Attachment {
  uploading?: boolean;
  error?: string;
}

const SUGGESTIONS = [
  'Explain the difference between a process and a thread with an example.',
  'Review this SQL query for missing indexes and explain the plan.',
  'Summarise the key ideas of gradient descent in 6 bullets.',
  'Write a study plan for DBMS normalisation in 5 days.',
];

export function ChatWorkspace() {
  const provider = useApp((s) => s.provider);
  const model = useApp((s) => s.model);
  const settings = useApp((s) => s.settings);
  const providers = useApp((s) => s.providers);
  const toast = useApp((s) => s.toast);
  const setWorkspace = useApp((s) => s.setWorkspace);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [editing, setEditing] = useState<{ id: string; content: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const activeIdRef = useRef<string | null>(null);
  const stickToBottom = useRef(true);

  activeIdRef.current = activeId;

  const refreshConversations = useCallback(async () => {
    try {
      const list = await api.chat.list(undefined, 'chat');
      setConversations(list);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not load conversations.');
    }
  }, [toast]);

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations]);

  const openConversation = useCallback(
    async (id: string) => {
      if (id === activeIdRef.current) return;
      setLoadingThread(true);
      try {
        const data = await api.chat.get(id);
        setActiveId(id);
        setMessages(data.messages);
        setEditing(null);
        stickToBottom.current = true;
        requestAnimationFrame(() => {
          const el = scrollRef.current;
          if (el) el.scrollTop = el.scrollHeight;
        });
      } catch (error) {
        toast('error', error instanceof Error ? error.message : 'Could not open that conversation.');
      } finally {
        setLoadingThread(false);
      }
    },
    [toast],
  );

  const startNewChat = useCallback(() => {
    setActiveId(null);
    setMessages([]);
    setDraft('');
    setAttachments([]);
    setEditing(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  // Main-process stream events.
  useEffect(() => {
    const unsubscribe = api.chat.onEvent((event) => {
      if (event.conversationId !== activeIdRef.current) {
        if (isChatDone(event)) void refreshConversations();
        return;
      }
      if (isChatDelta(event)) {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (!last || last.role !== 'assistant' || last.error) return prev;
          return [...prev.slice(0, -1), { ...last, content: last.content + event.delta }];
        });
      } else if (isChatDone(event)) {
        setMessages((prev) => {
          const index = prev.findIndex((m) => m.id === event.message.id);
          if (index >= 0) {
            const next = [...prev];
            next[index] = event.message;
            return next;
          }
          // The optimistic placeholder has a client-side id; swap the last
          // assistant message in place with the authoritative row.
          for (let i = prev.length - 1; i >= 0; i -= 1) {
            if (prev[i]!.role === 'assistant') {
              const next = [...prev];
              next[i] = event.message;
              return next;
            }
          }
          return prev;
        });
        setRequestId(null);
        void refreshConversations();
      } else if (isChatError(event)) {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (!last || last.role !== 'assistant') return prev;
          return [...prev.slice(0, -1), { ...last, error: event.message }];
        });
        setRequestId(null);
        if (!event.aborted) toast('error', event.message);
      }
    });
    return unsubscribe;
  }, [refreshConversations, toast]);

  useEffect(() => {
    const onNew = () => startNewChat();
    const onFocus = () => inputRef.current?.focus();
    const onStop = () => {
      if (requestId) void api.chat.abort(requestId);
    };
    const onAsk = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string; autoSend?: boolean }>).detail;
      if (detail?.text) {
        setDraft((prev) => (prev ? `${prev}\n\n${detail.text}` : detail.text!));
        requestAnimationFrame(() => inputRef.current?.focus());
        if (detail.autoSend) setTimeout(() => void send(), 50);
      }
    };
    const onAttach = (event: Event) => {      const detail = (event as CustomEvent<{ name?: string; dataUrl?: string; size?: number }>).detail;
      if (!detail?.dataUrl) return;
      setAttachments((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          kind: 'image',
          name: detail.name ?? 'screenshot.png',
          mime: 'image/png',
          size: detail.size ?? 0,
          dataUrl: detail.dataUrl,
        },
      ]);
      requestAnimationFrame(() => inputRef.current?.focus());
    };
    const onOpenConversation = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string }>).detail;
      if (detail?.id) void openConversation(detail.id);
    };
    window.addEventListener('lumen:new-chat', onNew);
    window.addEventListener('lumen:focus-input', onFocus);
    window.addEventListener('lumen:stop', onStop);
    window.addEventListener('lumen:ask', onAsk as EventListener);
    window.addEventListener('lumen:attach-image', onAttach as EventListener);
    window.addEventListener('lumen:open-conversation', onOpenConversation as EventListener);
    return () => {
      window.removeEventListener('lumen:new-chat', onNew);
      window.removeEventListener('lumen:focus-input', onFocus);
      window.removeEventListener('lumen:stop', onStop);
      window.removeEventListener('lumen:ask', onAsk as EventListener);
      window.removeEventListener('lumen:attach-image', onAttach as EventListener);
      window.removeEventListener('lumen:open-conversation', onOpenConversation as EventListener);
    };
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !stickToBottom.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, 8);
    for (const file of list) {
      const tempId = `${Date.now()}-${file.name}`;
      const isDoc = !isImage(file.name, file.type);
      const base: DraftAttachment = {
        id: tempId,
        kind: isDoc ? 'document' : 'image',
        name: file.name,
        mime: file.type || 'application/octet-stream',
        size: file.size,
        uploading: true,
      };
      setAttachments((prev) => [...prev, base]);
      try {
        if (isDoc) {
          const extracted = await extractDocument(file, async (imageFile) => {
            const { dataUrl } = await readImage(imageFile);
            const result = await runOcr(dataUrl, { language: settings.language });
            return result.text;
          });
          const stored = await api.documents.import({
            name: extracted.name,
            mime: extracted.mime,
            size: extracted.size,
            pages: extracted.pages,
          });
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === tempId
                ? {
                    ...a,
                    uploading: false,
                    documentId: stored.id,
                    textPreview: stored.preview,
                  }
                : a,
            ),
          );
        } else {
          const { dataUrl } = await readImage(file);
          if (dataUrl.length > 12_000_000) throw new Error('Image is larger than 9 MB after encoding.');
          setAttachments((prev) => prev.map((a) => (a.id === tempId ? { ...a, uploading: false, dataUrl } : a)));
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not attach this file.';
        setAttachments((prev) => prev.map((a) => (a.id === tempId ? { ...a, uploading: false, error: message } : a)));
        toast('error', `${file.name}: ${message}`);
      }
    }
  };

  const send = async () => {
    if (busy || requestId) return;
    const content = draft.trim();
    if (!content && attachments.length === 0) return;
    const ready = attachments.filter((a) => !a.uploading && !a.error);
    if (ready.length !== attachments.length) {
      toast('info', 'Wait for the attachments to finish processing.');
      return;
    }
    if (!model) {
      toast('error', 'Choose a model from the picker in the title bar first.');
      return;
    }
    const state = providers.find((p) => p.id === provider);
    if (state && !state.enabled) {
      toast('error', `${providerLabel(provider)} is disabled. Enable it in Models.`);
      return;
    }

    setBusy(true);
    let conversationId = activeId;
    try {
      if (!conversationId) {
        const created = await api.chat.create({ workspace: 'chat', provider, model });
        conversationId = created.id;
        setActiveId(created.id);
      }

      // Build retrieval context from attached documents.
      let context: string | null = null;
      const docIds = ready.filter((a) => a.documentId).map((a) => a.documentId!);
      if (docIds.length > 0) {
        const chunks = await api.documents.retrieve(content || 'document summary', docIds, 6);
        if (chunks.length > 0) {
          context = chunks
            .map((c) => `[p.${c.chunk.page}] ${c.chunk.text}`)
            .join('\n\n---\n\n');
        }
      }

      const userMessage: ChatMessage = {
        id: `local-${Date.now()}`,
        conversationId,
        role: 'user',
        content,
        attachments: ready.map(({ uploading, error, ...rest }) => rest),
        provider,
        model,
        createdAt: Date.now(),
        error: null,
        tokensIn: null,
        tokensOut: null,
      };
      const placeholder: ChatMessage = {
        ...userMessage,
        id: `pending-${Date.now()}`,
        role: 'assistant',
        content: '',
      };
      setMessages((prev) => [...prev, userMessage, placeholder]);
      setDraft('');
      setAttachments([]);
      stickToBottom.current = true;

      const { requestId: id } = await api.chat.send({
        conversationId,
        content,
        attachments: userMessage.attachments,
        provider,
        model,
        temperature: settings.temperature,
        system: BASE_SYSTEM,
        context,
      });
      setRequestId(id);
      void refreshConversations();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not send the message.');
      setMessages((prev) => prev.filter((m) => !m.id.startsWith('pending-')));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    if (!requestId) return;
    await api.chat.abort(requestId);
  };

  const regenerate = async (message: ChatMessage) => {
    if (!activeId || requestId) return;
    const index = messages.findIndex((m) => m.id === message.id);
    if (index === -1) return;
    const placeholder: ChatMessage = {
      ...message,
      id: `pending-${Date.now()}`,
      content: '',
      error: null,
    };
    // Show the placeholder before the first delta arrives.
    setMessages([...messages.slice(0, index), placeholder]);
    try {
      const { requestId: id } = await api.chat.regenerate(activeId, message.id);
      setRequestId(id);
    } catch (error) {
      setMessages(messages);
      toast('error', error instanceof Error ? error.message : 'Could not regenerate.');
    }
  };

  const saveEdit = async () => {
    if (!editing || !activeId || requestId) return;
    const index = messages.findIndex((m) => m.id === editing.id);
    if (index === -1) return;
    const edited = messages.map((m) => (m.id === editing.id ? { ...m, content: editing.content } : m));
    const placeholder: ChatMessage = {
      id: `pending-${Date.now()}`,
      conversationId: activeId,
      role: 'assistant',
      content: '',
      attachments: [],
      provider,
      model,
      createdAt: Date.now(),
      error: null,
      tokensIn: null,
      tokensOut: null,
    };
    setMessages([...edited.slice(0, index + 1), placeholder]);
    try {
      const { requestId: id } = await api.chat.edit(activeId, editing.id, editing.content);
      setEditing(null);
      setRequestId(id);
    } catch (error) {
      setMessages(messages);
      toast('error', error instanceof Error ? error.message : 'Could not edit the message.');
    }
  };

  const removeMessage = async (message: ChatMessage) => {
    try {
      if (!message.id.startsWith('local-') && !message.id.startsWith('pending-')) {
        await api.chat.removeMessage(message.id);
      }
      setMessages((prev) => prev.filter((m) => m.id !== message.id));
      void refreshConversations();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the message.');
    }
  };

  const removeConversation = async (id: string) => {
    try {
      await api.chat.remove(id);
      setMenuFor(null);
      if (activeId === id) startNewChat();
      void refreshConversations();
      toast('success', 'Conversation deleted.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the conversation.');
    }
  };

  const exportConversation = async (id: string, format: 'md' | 'json') => {
    try {
      const path = await api.chat.export(id, format);
      if (path) toast('success', `Exported to ${path}`);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Export failed.');
    }
    setMenuFor(null);
  };

  const filtered = useMemo(() => {
    if (!query.trim()) return conversations;
    const q = query.toLowerCase();
    return conversations.filter((c) => `${c.title} ${c.preview}`.toLowerCase().includes(q));
  }, [conversations, query]);

  const streaming = Boolean(requestId);
  const canSend = (draft.trim().length > 0 || attachments.length > 0) && !streaming;

  return (
    <div className="flex h-full min-h-0">
      {/* Conversation rail */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r bg-surface/30">
        <div className="space-y-2 border-b p-2.5">
          <Button variant="primary" className="w-full justify-center" onClick={startNewChat}>
            <MessageSquarePlus size={14} />
            New chat
          </Button>
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search conversations"
              className="h-8 pl-7 text-xs"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-2 py-6 text-center text-[11px] leading-5 text-muted">
              {conversations.length === 0 ? 'No conversations yet. Ask anything to start one.' : 'Nothing matches that search.'}
            </p>
          ) : (
            filtered.map((conversation) => (
              <div key={conversation.id} className="group relative">
                <button
                  onClick={() => void openConversation(conversation.id)}
                  className={cx(
                    'w-full rounded-lg px-2.5 py-2 pr-8 text-left transition',
                    activeId === conversation.id ? 'bg-brand/12 text-ink' : 'text-muted hover:bg-elevated/70 hover:text-ink',
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    {conversation.pinned ? <Pin size={10} className="shrink-0 text-brand" /> : null}
                    <span className="truncate text-[12px] font-medium">{conversation.title}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[10.5px] text-muted">
                    {relativeTime(conversation.updatedAt)} · {conversation.messageCount} messages
                  </span>
                </button>
                <button
                  onClick={() => setMenuFor(menuFor === conversation.id ? null : conversation.id)}
                  className="absolute right-1 top-1.5 rounded p-1 text-muted opacity-0 transition hover:bg-elevated hover:text-ink group-hover:opacity-100"
                  aria-label="Conversation actions"
                >
                  <MoreHorizontal size={13} />
                </button>
                {menuFor === conversation.id ? (
                  <div className="absolute right-1 top-8 z-20 w-44 overflow-hidden rounded-lg border bg-elevated py-1 shadow-panel">
                    <MenuItem icon={<Pin size={12} />} onClick={() => void api.chat.pin(conversation.id, !conversation.pinned).then(refreshConversations).then(() => setMenuFor(null))}>
                      {conversation.pinned ? 'Unpin' : 'Pin'}
                    </MenuItem>
                    <MenuItem icon={<Pencil size={12} />} onClick={() => { setRenaming(conversation.id); setMenuFor(null); }}>
                      Rename
                    </MenuItem>
                    <MenuItem icon={<FileText size={12} />} onClick={() => void exportConversation(conversation.id, 'md')}>
                      Export Markdown
                    </MenuItem>
                    <MenuItem icon={<FileText size={12} />} onClick={() => void exportConversation(conversation.id, 'json')}>
                      Export JSON
                    </MenuItem>
                    <MenuItem danger icon={<Trash2 size={12} />} onClick={() => void removeConversation(conversation.id)}>
                      Delete
                    </MenuItem>
                  </div>
                ) : null}
                {renaming === conversation.id ? (
                  <div className="absolute inset-x-1 top-1 z-30 rounded-lg border bg-elevated p-1.5 shadow-panel">
                    <Input
                      autoFocus
                      defaultValue={conversation.title}
                      className="h-7 text-xs"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const value = (e.target as HTMLInputElement).value;
                          void api.chat.rename(conversation.id, value).then(refreshConversations).then(() => setRenaming(null));
                        }
                        if (e.key === 'Escape') setRenaming(null);
                      }}
                      onBlur={() => setRenaming(null)}
                    />
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Thread */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
          {loadingThread ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="animate-spin text-muted" size={18} />
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center px-8 text-center">
              <div className="mb-4 rounded-2xl border bg-elevated/50 p-3">
                <MessageSquarePlus size={22} className="text-brand" />
              </div>
              <h1 className="text-lg font-semibold tracking-tight">What are we working on?</h1>
              <p className="mt-1 max-w-md text-xs leading-5 text-muted">
                {providerLabel(provider)} · {truncate(model || 'no model selected', 40)}. Messages are stored locally in
                SQLite; only your prompts and the attached context go to the provider.
              </p>
              <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    onClick={() => {
                      setDraft(suggestion);
                      inputRef.current?.focus();
                    }}
                    className="rounded-xl border bg-surface/60 px-3 py-2.5 text-left text-[11.5px] leading-5 text-muted transition hover:border-brand/40 hover:text-ink"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-3xl px-6 py-6">
              {messages.map((message, index) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  isLast={index === messages.length - 1}
                  streaming={streaming && index === messages.length - 1 && message.role === 'assistant'}
                  editing={editing?.id === message.id}
                  onEditChange={(content) => setEditing({ id: message.id, content })}
                  onStartEdit={() => setEditing({ id: message.id, content: message.content })}
                  onCancelEdit={() => setEditing(null)}
                  onSaveEdit={() => void saveEdit()}
                  onRegenerate={() => void regenerate(message)}
                  onDelete={() => void removeMessage(message)}
                  onCopy={() => void copyText(message.content).then(() => toast('success', 'Copied.'))}
                  onRetry={() => void regenerate(message)}
                />
              ))}
              {streaming ? (
                <button
                  onClick={() => void stop()}
                  className="mx-auto mt-3 flex items-center gap-1.5 rounded-full border bg-surface px-3 py-1 text-[11px] text-muted transition hover:text-ink"
                >
                  <Square size={10} /> Stop generating
                </button>
              ) : null}
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="border-t bg-surface/40 px-6 py-3">
          <div className="mx-auto max-w-3xl">
            {attachments.length > 0 ? (
              <div className="mb-2 flex flex-wrap gap-2">
                {attachments.map((attachment) => (
                  <div
                    key={attachment.id}
                    className={cx(
                      'flex items-center gap-2 rounded-lg border bg-elevated/60 px-2 py-1.5 text-[11px]',
                      attachment.error && 'border-danger/40',
                    )}
                  >
                    {attachment.kind === 'image' ? (
                      attachment.dataUrl ? (
                        <img src={attachment.dataUrl} alt="" className="h-8 w-8 rounded object-cover" />
                      ) : (
                        <ImageIcon size={13} />
                      )
                    ) : (
                      <FileText size={13} />
                    )}
                    <span className="max-w-[160px] truncate">{attachment.name}</span>
                    <span className="text-muted">{formatBytes(attachment.size)}</span>
                    {attachment.uploading ? <Loader2 size={11} className="animate-spin" /> : null}
                    {attachment.error ? <span className="text-danger">failed</span> : null}
                    <button
                      onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== attachment.id))}
                      className="text-muted hover:text-danger"
                      aria-label={`Remove ${attachment.name}`}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}

            <div
              className="rounded-xl border bg-base/50 p-2 transition focus-within:border-brand/50"
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
              }}
            >
              <Textarea
                ref={inputRef}
                value={draft}
                rows={Math.min(8, Math.max(1, draft.split('\n').length))}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder={`Message ${providerLabel(provider)}…  (Enter to send, Shift+Enter for a new line)`}
                className="max-h-[220px] min-h-[40px] border-0 bg-transparent px-2 py-1.5 focus:ring-0"
                disabled={streaming}
              />
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  className="hidden"
                  accept=".pdf,.txt,.md,.csv,.docx,.json,.log,.html,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => {
                    if (e.target.files?.length) void addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <Button variant="ghost" size="icon" onClick={() => fileRef.current?.click()} aria-label="Attach file" title="Attach image or document">
                  <Paperclip size={15} />
                </Button>
                <span className="text-[10.5px] text-muted">
                  {streaming ? 'Generating…' : model ? `${providerLabel(provider)} · ${truncate(model, 34)}` : 'Select a model'}
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  {streaming ? (
                    <Button variant="secondary" size="sm" onClick={() => void stop()}>
                      <Square size={11} /> Stop
                    </Button>
                  ) : (
                    <Button variant="primary" size="sm" onClick={() => void send()} disabled={!canSend || busy} loading={busy}>
                      <Send size={13} /> Send
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <p className="mt-1.5 px-1 text-[10px] leading-4 text-muted">
              Model output can be wrong. Verify anything important. Keys stay in the OS keyring; chats stay on this device.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function MenuItem({
  children,
  icon,
  onClick,
  danger,
}: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cx(
        'flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11.5px] transition hover:bg-base',
        danger ? 'text-danger' : 'text-muted hover:text-ink',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function MessageBubble({
  message,
  isLast,
  streaming,
  editing,
  onEditChange,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onRegenerate,
  onDelete,
  onCopy,
  onRetry,
}: {
  message: ChatMessage;
  isLast: boolean;
  streaming: boolean;
  editing: boolean;
  onEditChange: (content: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onRegenerate: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onRetry: () => void;
}) {
  const isUser = message.role === 'user';
  const [copied, setCopied] = useState(false);

  return (
    <article className={cx('group mb-5 flex gap-3', isUser ? 'flex-row-reverse' : '')}>
      <div
        className={cx(
          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-[10px] font-bold',
          isUser ? 'border-brand/30 bg-brand/15 text-brand' : 'border bg-elevated text-muted',
        )}
      >
        {isUser ? 'You' : 'AI'}
      </div>
      <div className={cx('min-w-0 flex-1', isUser && 'flex flex-col items-end')}>
        <div className="mb-1 flex items-center gap-2 text-[10.5px] text-muted">
          <span className="font-medium text-ink/70">{isUser ? 'You' : message.model ?? 'Assistant'}</span>
          <span>{relativeTime(message.createdAt)}</span>
          {message.tokensOut ? <span>{message.tokensOut} tokens</span> : null}
        </div>

        {message.attachments.length > 0 ? (
          <div className={cx('mb-2 flex flex-wrap gap-1.5', isUser && 'justify-end')}>
            {message.attachments.map((attachment) =>
              attachment.kind === 'image' && attachment.dataUrl ? (
                <img
                  key={attachment.id}
                  src={attachment.dataUrl}
                  alt={attachment.name}
                  className="max-h-40 rounded-lg border object-contain"
                />
              ) : (
                <span key={attachment.id} className="chip">
                  <FileText size={10} /> {attachment.name}
                </span>
              ),
            )}
          </div>
        ) : null}

        {editing ? (
          <div className="w-full rounded-xl border bg-surface p-2">
            <Textarea
              autoFocus
              value={message.content}
              rows={Math.min(10, Math.max(2, message.content.split('\n').length))}
              onChange={(e) => onEditChange(e.target.value)}
              className="border-0 bg-transparent"
            />
            <div className="flex justify-end gap-1.5 pt-1">
              <Button size="sm" variant="ghost" onClick={onCancelEdit}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={onSaveEdit}>
                Save & resend
              </Button>
            </div>
          </div>
        ) : (
          <div
            className={cx(
              'max-w-full rounded-2xl border px-3.5 py-2.5',
              isUser ? 'border-brand/25 bg-brand/10' : 'border bg-surface',
            )}
          >
            {message.content ? (
              isUser ? (
                <p className="whitespace-pre-wrap text-[14px] leading-6 text-ink">{message.content}</p>
              ) : (
                <Markdown content={message.content} />
              )
            ) : message.error ? null : (
              <span className="inline-flex items-center gap-2 text-xs text-muted">
                <Loader2 size={12} className="animate-spin" /> thinking…
              </span>
            )}
            {message.error ? (
              <div className="mt-1 flex flex-wrap items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-2 py-1.5 text-[11px] text-danger">
                <span>{message.error}</span>
                <Button size="sm" variant="ghost" onClick={onRetry}>
                  <RefreshCw size={11} /> Retry
                </Button>
              </div>
            ) : null}
          </div>
        )}

        {!streaming && !editing ? (
          <div className={cx('mt-1 flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100', isUser && 'justify-end')}>
            <IconAction label="Copy" onClick={onCopy} icon={copied ? <Check size={12} /> : <Copy size={12} />} />
            {!isUser ? <IconAction label="Regenerate" onClick={onRegenerate} icon={<RefreshCw size={12} />} /> : null}
            {isUser ? <IconAction label="Edit" onClick={onStartEdit} icon={<Pencil size={12} />} /> : null}
            <IconAction label="Delete" onClick={onDelete} icon={<Trash2 size={12} />} />
            {isLast ? null : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

function IconAction({ label, onClick, icon }: { label: string; onClick: () => void; icon: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className="rounded p-1 text-muted transition hover:bg-elevated hover:text-ink"
    >
      {icon}
    </button>
  );
}
