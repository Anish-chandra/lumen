import { BrowserWindow, desktopCapturer, session, shell } from 'electron';
import path from 'node:path';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;

export function contentSecurityPolicy(dev: boolean): string {
  const script = dev ? "'self' 'unsafe-inline'" : "'self'";
  const connect = dev
    ? "'self' ws://localhost:5273 http://localhost:5273 https://cdn.jsdelivr.net https://unpkg.com https://tessdata.projectnaptha.com"
    : "'self' https://cdn.jsdelivr.net https://unpkg.com https://tessdata.projectnaptha.com";
  return [
    "default-src 'self'",
    `script-src ${script}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect}`,
    "worker-src 'self' blob: https://cdn.jsdelivr.net https://unpkg.com",
    "media-src 'self' blob:",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

export function applySecurityPolicies(): void {
  const dev = Boolean(DEV_URL);
  const ses = session.defaultSession;

  ses.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [contentSecurityPolicy(dev)],
        'X-Content-Type-Options': ['nosniff'],
      },
    });
  });

  // The renderer has no business asking for devices, geolocation or notifications.
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'clipboard-sanitized-write');

  // Screen capture is opt-in and goes through an explicit picker in the renderer.
  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    const sourceId = pendingCaptureSourceId;
    pendingCaptureSourceId = null;
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 0, height: 0 },
      });
      const source = sources.find((s) => s.id === sourceId);
      if (source) {
        callback({ video: source });
        return;
      }
    } catch {
      /* fall through to denial */
    }
    // No source chosen: deny rather than silently capturing a default display.
    callback({});
    void request;
  });
}

let pendingCaptureSourceId: string | null = null;

export function setPendingCaptureSource(id: string | null): void {
  pendingCaptureSourceId = id;
}

export function createMainWindow(preload: string, show: boolean): BrowserWindow {
  const win = new BrowserWindow({
    width: 1380,
    height: 900,
    minWidth: 1040,
    minHeight: 680,
    show: false,
    backgroundColor: '#0b0d12',
    title: 'Lumen',
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 14, y: 16 } }
      : {
          titleBarOverlay: { color: '#0b0d12', symbolColor: '#c8cede', height: 44 },
        }),
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: true,
      devTools: !process.env.LUMEN_DISABLE_DEVTOOLS,
    },
  });

  win.setMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const target = DEV_URL ?? 'file://';
    if (!url.startsWith(target) && !url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:/i.test(url)) void shell.openExternal(url);
    }
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());

  if (DEV_URL) {
    void win.loadURL(DEV_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  win.once('ready-to-show', () => {
    if (show) win.show();
  });
  return win;
}
