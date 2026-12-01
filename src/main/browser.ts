import { randomUUID } from 'node:crypto';
import { BrowserWindow, WebContentsView, session, shell } from 'electron';
import type { BrowserTabState } from '../shared/types';
import { SEARCH_ENGINES } from '../shared/constants';

/** Domains blocked when "basic tracker blocking" is enabled. Deliberately small and auditable. */
const TRACKER_HOSTS = [
  'doubleclick.net',
  'googlesyndication.com',
  'google-analytics.com',
  'googletagmanager.com',
  'facebook.net',
  'connect.facebook.net',
  'scorecardresearch.com',
  'adnxs.com',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
  'hotjar.com',
  'segment.io',
  'mixpanel.com',
];

const PARTITION = 'persist:lumen-browser';

interface Tab {
  id: string;
  view: WebContentsView;
  state: BrowserTabState;
}

export function normalizeUrl(input: string, search: keyof typeof SEARCH_ENGINES): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/^(https?):\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      return url.toString();
    } catch {
      return null;
    }
  }
  // Reject every other explicit scheme (file:, javascript:, data:, chrome:, ...).
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[\w-]+(\.[\w-]+)+/.test(raw)) return null;
  const looksLikeHost = /^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(raw) && !raw.includes(' ');
  if (looksLikeHost) {
    try {
      return new URL(`https://${raw}`).toString();
    } catch {
      return null;
    }
  }
  return `${SEARCH_ENGINES[search]}${encodeURIComponent(raw)}`;
}

export class BrowserService {
  private readonly tabs = new Map<string, Tab>();
  private activeId: string | null = null;
  private window: BrowserWindow | null = null;
  private bounds = { x: 0, y: 0, width: 0, height: 0 };
  private visible = false;
  private trackers = true;

  constructor(private readonly notify: (tabs: BrowserTabState[], activeId: string | null) => void) {}

  attach(window: BrowserWindow): void {
    this.window = window;
    const ses = session.fromPartition(PARTITION);
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    ses.webRequest.onBeforeRequest((details, callback) => {
      if (!this.trackers) return callback({ cancel: false });
      try {
        const host = new URL(details.url).hostname;
        const blocked = TRACKER_HOSTS.some((t) => host === t || host.endsWith(`.${t}`));
        return callback({ cancel: blocked });
      } catch {
        return callback({ cancel: false });
      }
    });
  }

  setTrackerBlocking(enabled: boolean): void {
    this.trackers = enabled;
  }

  private emit(): void {
    this.notify(
      [...this.tabs.values()].map((t) => t.state),
      this.activeId,
    );
  }

  private syncState(tab: Tab): void {
    const wc = tab.view.webContents;
    tab.state = {
      ...tab.state,
      url: wc.getURL() || tab.state.url,
      title: wc.getTitle() || tab.state.title,
      loading: wc.isLoading(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
    };
  }

  private wire(tab: Tab): void {
    const wc = tab.view.webContents;
    const update = () => {
      this.syncState(tab);
      this.emit();
    };
    wc.on('did-start-loading', update);
    wc.on('did-stop-loading', update);
    wc.on('did-navigate', update);
    wc.on('did-navigate-in-page', update);
    wc.on('page-title-updated', update);
    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3 = user aborted
      tab.state.error = `${description} (${code})${url ? ` — ${url}` : ''}`;
      tab.state.loading = false;
      this.emit();
    });
    wc.on('render-process-gone', () => {
      tab.state.error = 'The page process stopped unexpectedly. Reload the tab.';
      this.emit();
    });
    wc.setWindowOpenHandler(({ url }) => {
      const safe = normalizeUrl(url, 'duckduckgo');
      if (safe) void wc.loadURL(safe);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => {
      if (!/^https?:/i.test(url)) {
        event.preventDefault();
        if (/^mailto:/i.test(url)) void shell.openExternal(url);
      }
    });
    wc.on('context-menu', () => {
      /* suppress default menu in the embedded view */
    });
  }

  private ensureWindow(): BrowserWindow {
    if (!this.window) throw new Error('Browser is not attached to a window.');
    return this.window;
  }

  open(url: string, search: keyof typeof SEARCH_ENGINES): BrowserTabState {
    const win = this.ensureWindow();
    const target = normalizeUrl(url, search);
    if (!target) throw new Error('That address is not a valid http(s) URL.');
    const id = randomUUID();
    const view = new WebContentsView({
      webPreferences: {
        partition: PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: false,
      },
    });
    view.setBackgroundColor('#0b0d12');
    const tab: Tab = {
      id,
      view,
      state: { id, url: target, title: 'New tab', loading: true, canGoBack: false, canGoForward: false, error: null },
    };
    this.tabs.set(id, tab);
    this.wire(tab);
    win.contentView.addChildView(view);
    this.activeId = id;
    this.applyBounds();
    void view.webContents.loadURL(target).catch((error: Error) => {
      tab.state.error = error.message;
      tab.state.loading = false;
      this.emit();
    });
    this.emit();
    return tab.state;
  }

  private get(id: string): Tab {
    const tab = this.tabs.get(id);
    if (!tab) throw new Error('Browser tab not found.');
    return tab;
  }

  navigate(id: string, url: string, search: keyof typeof SEARCH_ENGINES): void {
    const tab = this.get(id);
    const target = normalizeUrl(url, search);
    if (!target) throw new Error('That address is not a valid http(s) URL.');
    tab.state.error = null;
    tab.state.loading = true;
    this.activate(id);
    void tab.view.webContents.loadURL(target).catch((error: Error) => {
      tab.state.error = error.message;
      tab.state.loading = false;
      this.emit();
    });
    this.emit();
  }

  back(id: string): void {
    const wc = this.get(id).view.webContents;
    if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  }

  forward(id: string): void {
    const wc = this.get(id).view.webContents;
    if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  }

  reload(id: string): void {
    const tab = this.get(id);
    tab.state.error = null;
    tab.view.webContents.reload();
  }

  stop(id: string): void {
    this.get(id).view.webContents.stop();
  }

  activate(id: string): void {
    const tab = this.get(id);
    for (const other of this.tabs.values()) other.view.setVisible(other.id === id);
    this.activeId = id;
    this.applyBounds();
    this.emit();
  }

  close(id: string): void {
    const tab = this.tabs.get(id);
    if (!tab) return;
    this.window?.contentView.removeChildView(tab.view);
    tab.view.webContents.close();
    this.tabs.delete(id);
    if (this.activeId === id) {
      this.activeId = this.tabs.keys().next().value ?? null;
      if (this.activeId) this.activate(this.activeId);
    }
    this.emit();
  }

  setBounds(bounds: { x: number; y: number; width: number; height: number }): void {
    this.bounds = {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height)),
    };
    this.applyBounds();
  }

  private applyBounds(): void {
    if (!this.visible) return;
    for (const tab of this.tabs.values()) {
      tab.view.setBounds(this.bounds);
    }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    for (const tab of this.tabs.values()) {
      tab.view.setVisible(visible && tab.id === this.activeId);
    }
    if (visible) this.applyBounds();
  }

  list(): { tabs: BrowserTabState[]; activeId: string | null } {
    return {
      tabs: [...this.tabs.values()].map((t) => t.state),
      activeId: this.activeId,
    };
  }

  /** Extract readable text. Page content is untrusted and must stay that way. */
  async extract(id: string): Promise<{ url: string; title: string; text: string; selection: string; truncated: boolean }> {
    const tab = this.get(id);
    const wc = tab.view.webContents;
    const script = `(() => {
      const clone = document.body ? document.body.cloneNode(true) : null;
      if (clone) {
        clone.querySelectorAll('script,style,noscript,svg,canvas,iframe').forEach((n) => n.remove());
      }
      const text = (clone ? clone.innerText : '').replace(/\\n{3,}/g, '\\n\\n').trim();
      return {
        title: document.title || location.href,
        url: location.href,
        text: text.slice(0, 60000),
        selection: String(window.getSelection ? window.getSelection().toString() : '').slice(0, 8000),
        fullLength: text.length,
      };
    })()`;
    const result = (await wc.executeJavaScript(script, true)) as {
      title: string;
      url: string;
      text: string;
      selection: string;
      fullLength: number;
    };
    return {
      url: result.url,
      title: result.title,
      text: result.text,
      selection: result.selection,
      truncated: result.fullLength > result.text.length,
    };
  }

  destroy(): void {
    for (const tab of this.tabs.values()) {
      try {
        this.window?.contentView.removeChildView(tab.view);
        tab.view.webContents.close();
      } catch {
        /* window already gone */
      }
    }
    this.tabs.clear();
    this.activeId = null;
  }
}
