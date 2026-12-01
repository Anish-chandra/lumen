import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { CH } from '../shared/channels';
import { BrowserService } from './browser';
import { ChatService } from './chat';
import { openDatabase } from './db';
import { DocumentService } from './documents';
import { registerIpc } from './ipc';
import { ProviderService } from './providers';
import { SecretStore } from './secrets';
import { SettingsStore } from './settings';
import { registerGlobalShortcuts, unregisterAll } from './shortcuts';
import { applySecurityPolicies, createMainWindow, setPendingCaptureSource } from './window';

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let services: {
  db: Awaited<ReturnType<typeof openDatabase>>;
  settings: SettingsStore;
  secrets: SecretStore;
  providers: ProviderService;
  chat: ChatService;
  documents: DocumentService;
  browser: BrowserService;
} | null = null;

const preloadPath = path.join(__dirname, '../preload/index.cjs');

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function showWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isVisible() && mainWindow.isFocused()) mainWindow.hide();
  else showWindow();
}

function buildTray(): void {
  if (tray) return;
  const iconPath = path.join(__dirname, '../../resources/icon.png');
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  if (icon.isEmpty()) return;
  tray = new Tray(icon.resize({ width: 18, height: 18 }));
  tray.setToolTip('Lumen');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Lumen', click: showWindow },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showWindow);
}

function pruneRetention(): void {
  if (!services) return;
  const { settings, db } = services;
  const config = settings.get();
  const capturesDir = path.join(app.getPath('userData'), 'captures');
  if (config.captureRetentionDays > 0 && fs.existsSync(capturesDir)) {
    const cutoff = Date.now() - config.captureRetentionDays * 86_400_000;
    for (const row of db.all<{ id: string; file: string; created_at: number }>('SELECT id, file, created_at FROM captures')) {
      if (row.created_at < cutoff) {
        try {
          fs.rmSync(row.file, { force: true });
        } catch {
          /* ignore */
        }
        db.run('DELETE FROM captures WHERE id = ?', [row.id]);
      }
    }
  }
  if (config.conversationRetentionDays > 0) {
    const cutoff = Date.now() - config.conversationRetentionDays * 86_400_000;
    const stale = db.all<{ id: string }>('SELECT id FROM conversations WHERE updated_at < ? AND pinned = 0', [cutoff]);
    for (const row of stale) {
      db.run('DELETE FROM messages WHERE conversation_id = ?', [row.id]);
      db.run('DELETE FROM conversations WHERE id = ?', [row.id]);
    }
  }
}

async function bootstrap(): Promise<void> {
  const userData = app.getPath('userData');
  const db = await openDatabase(userData);
  const settings = new SettingsStore(db);
  const secrets = new SecretStore(userData);
  const providers = new ProviderService(secrets, settings);
  const chat = new ChatService(db, providers, settings);
  const documents = new DocumentService(db);
  const browser = new BrowserService((tabs, activeId) => sendToRenderer(CH.browserState, { tabs, activeId }));

  services = { db, settings, secrets, providers, chat, documents, browser };

  const config = settings.get();
  nativeTheme.themeSource = config.theme === 'system' ? 'system' : config.theme;

  applySecurityPolicies();

  const hidden = process.argv.includes('--hidden') || config.startMinimized;
  mainWindow = createMainWindow(preloadPath, !hidden);
  mainWindow.setBackgroundColor(config.theme === 'light' ? '#f6f7fb' : '#0b0d12');
  browser.attach(mainWindow);
  browser.setTrackerBlocking(config.browserBlockTrackers);

  if (config.minimizeToTray) buildTray();

  mainWindow.on('close', (event) => {
    if (quitting) return;
    if (services?.settings.get().minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  registerIpc({
    db,
    settings,
    secrets,
    providers,
    chat,
    documents,
    browser,
    getWindow: () => mainWindow,
    applyShortcuts: () => applyShortcuts(),
    capturesDir: path.join(userData, 'captures'),
  });

  // Screen capture picker handshake: the renderer announces the chosen source,
  // then asks for display media. Nothing is captured without both steps.
  ipcMain.handle(CH.captureSelectSource, (_e, id: string | null) => {
    setPendingCaptureSource(typeof id === 'string' ? id : null);
    return true;
  });

  applyShortcuts();
  pruneRetention();

  app.on('second-instance', () => showWindow());
  app.on('activate', () => {
    if (!mainWindow) {
      mainWindow = createMainWindow(preloadPath, true);
      browser.attach(mainWindow);
    }
    showWindow();
  });
}

function applyShortcuts(): void {
  if (!services) return;
  const config = services.settings.get();
  const result = registerGlobalShortcuts(config.shortcuts, (action) => {
    if (action === 'toggleWindow') return toggleWindow();
    if (action === 'captureScreen') {
      showWindow();
      sendToRenderer('shortcut:action', { action: 'captureScreen' });
      return;
    }
  });
  for (const error of result.errors) console.warn('[shortcuts]', error);
  sendToRenderer('shortcuts:registered', result);
}

if (gotLock) {
  app.setAppUserModelId('com.lumen.desktop');
  app.whenReady().then(bootstrap).catch((error: Error) => {
    dialog.showErrorBox('Lumen could not start', error.stack ?? error.message);
    app.quit();
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  quitting = true;
  unregisterAll();
  services?.chat.abortAll();
  services?.browser.destroy();
  services?.db.close();
});

app.on('will-quit', () => {
  unregisterAll();
});
