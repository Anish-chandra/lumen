import { DEFAULT_SETTINGS, DEFAULT_SHORTCUTS, ACCENTS } from '../shared/constants';
import type { ProviderKind, Settings, ShortcutAction, ShortcutBinding, ThemeMode } from '../shared/types';
import type { Db } from './db';
import { PROVIDERS } from '../shared/constants';

const SETTINGS_KEY = 'app.settings';
const THEMES: ThemeMode[] = ['dark', 'light', 'system'];
const ACTIONS: ShortcutAction[] = DEFAULT_SHORTCUTS.map((s) => s.action);
const SEARCH = ['duckduckgo', 'google', 'bing', 'brave'];

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function sanitizeString(value: unknown, max: number, fallback: string): string {
  return typeof value === 'string' && value.length <= max ? value : fallback;
}

/** Coerce untrusted input into a valid Settings object. */
export function sanitizeSettings(input: Partial<Settings> | null | undefined, base: Settings): Settings {
  const raw = input ?? {};
  const next: Settings = { ...base };

  if (THEMES.includes(raw.theme as ThemeMode)) next.theme = raw.theme as ThemeMode;
  if (typeof raw.accent === 'string' && ACCENTS[raw.accent]) next.accent = raw.accent;
  next.language = sanitizeString(raw.language, 12, base.language);
  if (typeof raw.launchAtLogin === 'boolean') next.launchAtLogin = raw.launchAtLogin;
  if (typeof raw.startMinimized === 'boolean') next.startMinimized = raw.startMinimized;
  if (typeof raw.minimizeToTray === 'boolean') next.minimizeToTray = raw.minimizeToTray;
  if (typeof raw.notifications === 'boolean') next.notifications = raw.notifications;

  if (PROVIDERS.some((p) => p.id === raw.defaultProvider)) next.defaultProvider = raw.defaultProvider as ProviderKind;
  next.defaultModel = sanitizeString(raw.defaultModel, 200, base.defaultModel);
  if (typeof raw.temperature === 'number' && Number.isFinite(raw.temperature)) {
    next.temperature = clamp(raw.temperature, 0, 2);
  }
  if (typeof raw.streaming === 'boolean') next.streaming = raw.streaming;

  next.ollamaUrl = sanitizeString(raw.ollamaUrl, 300, base.ollamaUrl);
  next.lmstudioUrl = sanitizeString(raw.lmstudioUrl, 300, base.lmstudioUrl);

  if (typeof raw.captureIncludeCursor === 'boolean') next.captureIncludeCursor = raw.captureIncludeCursor;
  if (typeof raw.captureRetentionDays === 'number') {
    next.captureRetentionDays = clamp(Math.round(raw.captureRetentionDays), 0, 3650);
  }
  if (typeof raw.redactionBlur === 'number') next.redactionBlur = clamp(Math.round(raw.redactionBlur), 2, 60);
  if (typeof raw.conversationRetentionDays === 'number') {
    next.conversationRetentionDays = clamp(Math.round(raw.conversationRetentionDays), 0, 3650);
  }
  if (typeof raw.diagnostics === 'boolean') next.diagnostics = raw.diagnostics;

  next.browserHome = sanitizeString(raw.browserHome, 2000, base.browserHome);
  if (SEARCH.includes(raw.browserSearch as string)) next.browserSearch = raw.browserSearch as Settings['browserSearch'];
  if (typeof raw.browserBlockTrackers === 'boolean') next.browserBlockTrackers = raw.browserBlockTrackers;
  if (typeof raw.confirmExternalLinks === 'boolean') next.confirmExternalLinks = raw.confirmExternalLinks;

  if (Array.isArray(raw.shortcuts)) {
    const seen = new Set<string>();
    const valid: ShortcutBinding[] = [];
    for (const item of raw.shortcuts) {
      if (!item || typeof item.accelerator !== 'string') continue;
      if (!ACTIONS.includes(item.action)) continue;
      if (seen.has(item.action)) continue;
      if (item.accelerator.length > 60) continue;
      seen.add(item.action);
      valid.push({ action: item.action, accelerator: item.accelerator });
    }
    // Keep every action bound, falling back to the default for missing entries.
    for (const def of DEFAULT_SHORTCUTS) {
      if (!seen.has(def.action)) valid.push(def);
    }
    next.shortcuts = valid;
  }
  return next;
}

export class SettingsStore {
  private cache: Settings;

  constructor(private readonly db: Db) {
    const stored = db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [SETTINGS_KEY]);
    let parsed: Partial<Settings> = {};
    if (stored) {
      try {
        parsed = JSON.parse(stored.value) as Partial<Settings>;
      } catch {
        parsed = {};
      }
    }
    this.cache = sanitizeSettings(parsed, DEFAULT_SETTINGS);
  }

  get(): Settings {
    return { ...this.cache, shortcuts: this.cache.shortcuts.map((s) => ({ ...s })) };
  }

  update(patch: Partial<Settings>): Settings {
    this.cache = sanitizeSettings(patch, this.cache);
    this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
      SETTINGS_KEY,
      JSON.stringify(this.cache),
    ]);
    return this.get();
  }

  reset(): Settings {
    this.cache = sanitizeSettings({}, DEFAULT_SETTINGS);
    this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
      SETTINGS_KEY,
      JSON.stringify(this.cache),
    ]);
    return this.get();
  }

  /** Provider transport settings (base URL / enabled) live here, never keys. */
  providerConfig(id: ProviderKind): { baseUrl: string; enabled: boolean } {
    const def = PROVIDERS.find((p) => p.id === id);
    const fallback = id === 'ollama' ? this.cache.ollamaUrl : id === 'lmstudio' ? this.cache.lmstudioUrl : def?.defaultBaseUrl ?? '';
    const row = this.db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [`provider.${id}`]);
    let parsed: { baseUrl?: string; enabled?: boolean } = {};
    if (row) {
      try {
        parsed = JSON.parse(row.value);
      } catch {
        parsed = {};
      }
    }
    return {
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl ? parsed.baseUrl : fallback,
      enabled: parsed.enabled !== false,
    };
  }

  setProviderConfig(id: ProviderKind, patch: { baseUrl?: string; enabled?: boolean }): void {
    const current = this.providerConfig(id);
    const next = {
      baseUrl: typeof patch.baseUrl === 'string' && patch.baseUrl.length <= 300 ? patch.baseUrl : current.baseUrl,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    };
    this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
      `provider.${id}`,
      JSON.stringify(next),
    ]);
  }
}
