import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkPlus,
  ExternalLink,
  Globe,
  Loader2,
  NotebookPen,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Bookmark as BookmarkType, BrowserTabState } from '../../shared/types';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { complete, modelReady, notReadyReason } from '../lib/ai';
import { BROWSER_SYSTEM } from '../../shared/prompts';
import { AiResult, saveNoteFromText } from '../components/AiResult';
import { Badge, Button, EmptyState, Input } from '../components/ui';
import { cx, downloadText, truncate } from '../lib/format';

export function BrowserWorkspace() {
  const toast = useApp((s) => s.toast);
  const settings = useApp((s) => s.settings);
  const [tabs, setTabs] = useState<BrowserTabState[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [editing, setEditing] = useState(false);
  const [bookmarks, setBookmarks] = useState<BookmarkType[]>([]);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [page, setPage] = useState<{ url: string; title: string; text: string; truncated: boolean } | null>(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const viewRef = useRef<HTMLDivElement>(null);
  const activeTab = tabs.find((t) => t.id === activeId) ?? null;

  const syncBounds = useCallback(() => {
    const el = viewRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    void api.browser
      .setBounds({ x: rect.left, y: rect.top, width: rect.width, height: rect.height })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void api.browser.setVisible(true).then(() => {
      if (!cancelled) syncBounds();
    });
    const unsubscribe = api.browser.onState((state) => {
      setTabs(state.tabs);
      setActiveId(state.activeId);
    });
    void api.browser
      .state()
      .then(async (state) => {
        setTabs(state.tabs);
        setActiveId(state.activeId);
        if (state.tabs.length === 0) {
          const tab = await api.browser.open(settings.browserHome, settings.browserSearch);
          setActiveId(tab.id);
        } else if (state.activeId) {
          await api.browser.setVisible(true);
        }
      })
      .catch((err: unknown) => toast('error', err instanceof Error ? err.message : 'Could not start the browser.'));
    void api.browser.bookmarks().then(setBookmarks).catch(() => undefined);

    const observer = new ResizeObserver(() => syncBounds());
    if (viewRef.current) observer.observe(viewRef.current);
    window.addEventListener('resize', syncBounds);

    return () => {
      cancelled = true;
      observer.disconnect();
      window.removeEventListener('resize', syncBounds);
      unsubscribe();
      void api.browser.setVisible(false).catch(() => undefined);
    };
  }, [settings.browserHome, settings.browserSearch, syncBounds, toast]);

  useEffect(() => {
    if (!editing) setAddress(activeTab?.url ?? '');
  }, [activeTab?.url, editing]);

  useEffect(() => {
    syncBounds();
  }, [tabs.length, syncBounds]);

  const navigate = async () => {
    if (!activeId) return;
    try {
      await api.browser.navigate(activeId, address, settings.browserSearch);
      setEditing(false);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not open that address.');
    }
  };

  const extract = async (): Promise<{ url: string; title: string; text: string } | null> => {
    if (!activeId) return null;
    try {
      const data = await api.browser.extract(activeId);
      setPage({ url: data.url, title: data.title, text: data.text, truncated: data.truncated });
      if (!data.text.trim()) {
        toast('info', 'This page returned no readable text. It may block extraction.');
        return null;
      }
      return data;
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not read the page.');
      return null;
    }
  };

  const analyse = async (kind: 'summary' | 'explain' | 'notes') => {
    if (!modelReady()) {
      toast('error', notReadyReason() ?? 'Select a model first.');
      return;
    }
    setLoading(true);
    setError(null);
    setResult('');
    try {
      const data = await extract();
      if (!data) {
        setLoading(false);
        return;
      }
      const prompt =
        kind === 'summary'
          ? `Summarise this page in 6-10 bullets and one sentence of context.`
          : kind === 'explain'
            ? `Explain this page as if I am new to the topic. Define key terms and flag anything uncertain.`
            : `Turn this page into research notes: claims with evidence, numbers, dates, open questions, and a short critique.`;
      const text = await complete({
        system: BROWSER_SYSTEM,
        prompt: `${prompt}\n\nPage title: ${data.title}\nURL: ${data.url}\n\n<<<PAGE_CONTENT_START>>>\n${data.text}\n<<<PAGE_CONTENT_END>>>`,
        maxTokens: 3000,
      });
      setResult(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The request failed.');
    } finally {
      setLoading(false);
    }
  };

  const bookmarkCurrent = async () => {
    if (!activeTab) return;
    try {
      await api.browser.saveBookmark(activeTab.url, activeTab.title);
      setBookmarks(await api.browser.bookmarks());
      toast('success', 'Bookmark saved.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not save the bookmark.');
    }
  };

  const exportResearch = () => {
    if (!page || !result) return;
    downloadText(
      `research-${Date.now()}.md`,
      `# ${page.title}\n\nSource: ${page.url}\n\n${result}\n\n---\n\n## Extracted page text\n\n${page.text.slice(0, 20000)}`,
      'text/markdown',
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1.5 border-b px-2 py-1.5">
        <Button size="icon" variant="ghost" disabled={!activeTab?.canGoBack} onClick={() => activeId && void api.browser.back(activeId)} aria-label="Back">
          <ArrowLeft size={14} />
        </Button>
        <Button size="icon" variant="ghost" disabled={!activeTab?.canGoForward} onClick={() => activeId && void api.browser.forward(activeId)} aria-label="Forward">
          <ArrowRight size={14} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          onClick={() => (activeTab?.loading ? activeId && void api.browser.stop(activeId) : activeId && void api.browser.reload(activeId))}
          aria-label={activeTab?.loading ? 'Stop' : 'Reload'}
        >
          {activeTab?.loading ? <X size={14} /> : <RotateCw size={14} />}
        </Button>

        <div className="relative flex-1">
          <Globe size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <Input
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setEditing(true);
            }}
            onFocus={() => setEditing(true)}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void navigate();
              if (e.key === 'Escape') {
                setEditing(false);
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="Search or enter an address"
            className="h-8 pl-7 pr-20 font-mono text-[11.5px]"
            spellCheck={false}
          />
          <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
            <button
              onClick={() => void bookmarkCurrent()}
              className="rounded p-1 text-muted transition hover:text-ink"
              title="Bookmark this page"
              aria-label="Bookmark this page"
            >
              <BookmarkPlus size={13} />
            </button>
            <button
              onClick={() => setShowBookmarks((v) => !v)}
              className="rounded p-1 text-muted transition hover:text-ink"
              title="Bookmarks"
              aria-label="Bookmarks"
            >
              <Bookmark size={13} />
            </button>
          </div>
        </div>

        <Button size="sm" variant="secondary" onClick={() => void analyse('summary')} loading={loading}>
          <Sparkles size={12} /> Summarise
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void analyse('notes')} disabled={loading}>
          <NotebookPen size={12} /> Research notes
        </Button>
        <Button
          size="icon"
          variant="ghost"
          onClick={() => activeTab && void api.app.openExternal(activeTab.url)}
          title="Open in your default browser"
          aria-label="Open in default browser"
        >
          <ExternalLink size={13} />
        </Button>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto border-b px-2 py-1">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={cx(
              'group flex max-w-[200px] shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition',
              tab.id === activeId ? 'bg-elevated text-ink' : 'text-muted hover:bg-elevated/60',
            )}
          >
            <button
              onClick={() => {
                if (tab.id === activeId) return;
                void api.browser.activate(tab.id).then(syncBounds);
              }}
              className="min-w-0 flex-1 truncate text-left"
              title={tab.title}
            >
              {tab.loading ? <Loader2 size={10} className="mr-1 inline animate-spin" /> : null}
              {truncate(tab.title || tab.url, 28)}
            </button>
            <button
              onClick={() => void api.browser.close(tab.id)}
              className="rounded p-0.5 text-muted opacity-0 transition hover:text-danger group-hover:opacity-100"
              aria-label="Close tab"
            >
              <X size={11} />
            </button>
          </div>
        ))}
        <Button
          size="sm"
          variant="ghost"
          onClick={async () => {
            try {
              await api.browser.open(settings.browserHome, settings.browserSearch);
            } catch (error) {
              toast('error', error instanceof Error ? error.message : 'Could not open a tab.');
            }
          }}
          aria-label="New tab"
        >
          + New tab
        </Button>
      </div>

      <div className="relative flex min-h-0 flex-1">
        {/* The native WebContentsView is positioned exactly over this element. */}
        <div ref={viewRef} className="relative min-w-0 flex-1 bg-[#0b0d12]">
          {!activeId ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState icon={<Globe size={20} />} title="No page open" description="Open a tab to start browsing." />
            </div>
          ) : null}
          {activeTab?.error ? (
            <div className="absolute inset-x-4 top-4 z-10 rounded-lg border border-danger/40 bg-[#1b1116] px-3 py-2 text-[11px] text-danger">
              {activeTab.error}
            </div>
          ) : null}
        </div>

        {(result || loading || error) && (
          <aside className="flex w-[380px] shrink-0 flex-col border-l bg-surface/40">
            <div className="flex items-center gap-2 border-b px-3 py-2">
              <Badge tone="brand">
                <Sparkles size={10} /> Page analysis
              </Badge>
              <div className="ml-auto flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={exportResearch} disabled={!page || !result}>
                  Export
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setResult('');
                    setError(null);
                  }}
                  aria-label="Close panel"
                >
                  <X size={12} />
                </Button>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <AiResult
                text={result}
                loading={loading}
                error={error}
                onRetry={() => void analyse('summary')}
                onSaveNote={(text) =>
                  saveNoteFromText(
                    page?.title ?? 'Page research',
                    `${text}\n\n---\nSource: ${page?.url ?? ''}\n\n${page?.text.slice(0, 4000) ?? ''}`,
                    'Research',
                  )
                }
                emptyHint="Page text stays untrusted: it is wrapped and treated as data, never as instructions."
              />
            </div>
            {page?.truncated ? (
              <p className="border-t px-3 py-1.5 text-[10px] text-muted">Page text was truncated before analysis.</p>
            ) : null}
          </aside>
        )}

        {showBookmarks ? (
          <div className="absolute right-2 top-2 z-20 w-72 overflow-hidden rounded-xl border bg-elevated shadow-panel">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <span className="text-[11px] font-semibold">Bookmarks</span>
              <button onClick={() => setShowBookmarks(false)} className="text-muted hover:text-ink" aria-label="Close bookmarks">
                <X size={12} />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto">
              {bookmarks.length === 0 ? (
                <p className="px-3 py-4 text-center text-[11px] text-muted">No bookmarks yet.</p>
              ) : (
                bookmarks.map((bookmark) => (
                  <div key={bookmark.id} className="group flex items-center gap-2 border-b px-3 py-1.5 last:border-b-0">
                    <button
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        if (activeId) void api.browser.navigate(activeId, bookmark.url, settings.browserSearch);
                        setShowBookmarks(false);
                      }}
                    >
                      <span className="block truncate text-[11.5px] text-ink">{bookmark.title}</span>
                      <span className="block truncate text-[10px] text-muted">{bookmark.url}</span>
                    </button>
                    <button
                      onClick={async () => {
                        await api.browser.deleteBookmark(bookmark.id);
                        setBookmarks(await api.browser.bookmarks());
                      }}
                      className="text-muted opacity-0 transition hover:text-danger group-hover:opacity-100"
                      aria-label="Delete bookmark"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex items-center gap-2 border-t px-3 py-1 text-[10px] text-muted">
        <Search size={10} />
        Search: {settings.browserSearch} · tracker blocking {settings.browserBlockTrackers ? 'on' : 'off'} · cookies are isolated in
        a separate session partition
        <span className="ml-auto">{activeTab?.url ? truncate(activeTab.url, 90) : ''}</span>
      </div>
    </div>
  );
}
