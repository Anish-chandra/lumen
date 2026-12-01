import { create } from 'zustand';
import type {
  AppInfo,
  ModelInfo,
  ProviderKind,
  ProviderState,
  Settings,
  WorkspaceId,
} from '../../shared/types';
import { DEFAULT_SETTINGS, PROVIDERS, PROVIDER_MAP } from '../../shared/constants';
import { api } from '../lib/api';

export type ToastKind = 'info' | 'success' | 'error';

export interface Toast {
  id: string;
  kind: ToastKind;
  text: string;
}

interface AppState {
  ready: boolean;
  bootError: string | null;
  settings: Settings;
  appInfo: AppInfo | null;
  providers: ProviderState[];
  models: Partial<Record<ProviderKind, ModelInfo[]>>;
  loadingModels: ProviderKind | null;
  workspace: WorkspaceId;
  provider: ProviderKind;
  model: string;
  toasts: Toast[];

  init: () => Promise<void>;
  setWorkspace: (workspace: WorkspaceId) => void;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  resetSettings: () => Promise<void>;
  refreshProviders: () => Promise<void>;
  loadModels: (provider: ProviderKind, refresh?: boolean) => Promise<ModelInfo[]>;
  setProvider: (provider: ProviderKind) => void;
  setModel: (model: string) => void;
  toast: (kind: ToastKind, text: string) => void;
  dismissToast: (id: string) => void;
}

const WORKSPACE_KEY = 'lumen.workspace';
const MODEL_KEY = 'lumen.model';

function readStoredModel(provider: ProviderKind): string | null {
  try {
    const raw = localStorage.getItem(MODEL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed[provider] ?? null;
  } catch {
    return null;
  }
}

function writeStoredModel(provider: ProviderKind, model: string): void {
  try {
    const raw = localStorage.getItem(MODEL_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    parsed[provider] = model;
    localStorage.setItem(MODEL_KEY, JSON.stringify(parsed));
  } catch {
    /* storage unavailable */
  }
}

const storedWorkspace = (): WorkspaceId => {
  try {
    const value = localStorage.getItem(WORKSPACE_KEY) as WorkspaceId | null;
    if (value) return value;
  } catch {
    /* ignore */
  }
  return 'chat';
};

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  bootError: null,
  settings: DEFAULT_SETTINGS,
  appInfo: null,
  providers: [],
  models: {},
  loadingModels: null,
  workspace: storedWorkspace(),
  provider: DEFAULT_SETTINGS.defaultProvider,
  model: DEFAULT_SETTINGS.defaultModel,
  toasts: [],

  init: async () => {
    try {
      const [settings, appInfo, providers] = await Promise.all([
        api.settings.get(),
        api.app.info(),
        api.providers.list(),
      ]);
      const provider = settings.defaultProvider;
      const model = readStoredModel(provider) ?? settings.defaultModel;
      set({ settings, appInfo, providers, provider, model, ready: true, bootError: null });
      document.documentElement.dataset.theme = resolveTheme(settings.theme);
    } catch (error) {
      set({
        bootError: error instanceof Error ? error.message : 'Could not load application state.',
        ready: true,
      });
    }
  },

  setWorkspace: (workspace) => {
    try {
      localStorage.setItem(WORKSPACE_KEY, workspace);
    } catch {
      /* ignore */
    }
    set({ workspace });
  },

  updateSettings: async (patch) => {
    const previous = get().settings;
    const optimistic = { ...previous, ...patch };
    set({ settings: optimistic });
    try {
      const saved = await api.settings.update(patch);
      set({ settings: saved });
      document.documentElement.dataset.theme = resolveTheme(saved.theme);
      if (patch.defaultProvider) {
        const model = readStoredModel(saved.defaultProvider) ?? saved.defaultModel;
        set({ provider: saved.defaultProvider, model });
      }
    } catch (error) {
      set({ settings: previous });
      get().toast('error', error instanceof Error ? error.message : 'Could not save settings.');
    }
  },

  resetSettings: async () => {
    try {
      const saved = await api.settings.reset();
      set({ settings: saved, provider: saved.defaultProvider, model: saved.defaultModel });
      document.documentElement.dataset.theme = resolveTheme(saved.theme);
      get().toast('success', 'Settings restored to defaults.');
    } catch (error) {
      get().toast('error', error instanceof Error ? error.message : 'Could not reset settings.');
    }
  },

  refreshProviders: async () => {
    try {
      const providers = await api.providers.list();
      set({ providers });
    } catch (error) {
      get().toast('error', error instanceof Error ? error.message : 'Could not load providers.');
    }
  },

  loadModels: async (provider, refresh = false) => {
    set({ loadingModels: provider });
    try {
      const models = await api.providers.models(provider, refresh);
      set((state) => ({ models: { ...state.models, [provider]: models }, loadingModels: null }));
      return models;
    } catch (error) {
      set({ loadingModels: null });
      const message = error instanceof Error ? error.message : 'Could not list models.';
      set((state) => ({ models: { ...state.models, [provider]: [] } }));
      get().toast('error', message);
      return [];
    }
  },

  setProvider: (provider) => {
    const model = readStoredModel(provider) ?? get().settings.defaultModel;
    set({ provider, model });
  },

  setModel: (model) => {
    writeStoredModel(get().provider, model);
    set({ model });
  },

  toast: (kind, text) => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    set((state) => ({ toasts: [...state.toasts, { id, kind, text }] }));
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4200);
  },

  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

export function resolveTheme(theme: Settings['theme']): 'dark' | 'light' {
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return theme;
}

export function applyAccent(accent: string): void {
  const map: Record<string, string> = {
    indigo: '99 102 241',
    teal: '20 184 166',
    amber: '245 158 11',
    rose: '244 63 94',
    violet: '139 92 246',
    lime: '132 204 22',
  };
  const value = map[accent];
  if (value) document.documentElement.style.setProperty('--brand', value);
}

export function providerLabel(id: ProviderKind): string {
  return PROVIDER_MAP[id]?.label ?? id;
}

export function isLocalProvider(id: ProviderKind): boolean {
  return PROVIDER_MAP[id]?.locality === 'local';
}

export function enabledProviders(states: ProviderState[]): ProviderState[] {
  return states.filter((state) => state.enabled && PROVIDER_MAP[state.id]);
}

export const ALL_PROVIDERS = PROVIDERS;
