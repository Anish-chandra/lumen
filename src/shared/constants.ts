import type { ProviderDefinition, ProviderKind, Settings, ShortcutBinding, WorkspaceId } from './types';

export const APP_NAME = 'Lumen';
export const APP_TAGLINE = 'Your private AI workspace';

export const PROVIDERS: ProviderDefinition[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    locality: 'cloud',
    editableBaseUrl: true,
    defaultBaseUrl: 'https://api.openai.com/v1',
    docsUrl: 'https://platform.openai.com/api-keys',
    requiresKey: true,
    discovery: 'models-endpoint',
    blurb: 'GPT models through the OpenAI platform API.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    locality: 'cloud',
    editableBaseUrl: true,
    defaultBaseUrl: 'https://api.anthropic.com',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    requiresKey: true,
    discovery: 'models-endpoint',
    blurb: 'Claude models through the Anthropic Messages API.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    locality: 'cloud',
    editableBaseUrl: false,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    docsUrl: 'https://aistudio.google.com/app/apikey',
    requiresKey: true,
    discovery: 'models-endpoint',
    blurb: 'Gemini models through the Google Generative Language API.',
  },
  {
    id: 'groq',
    label: 'Groq',
    locality: 'cloud',
    editableBaseUrl: true,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    docsUrl: 'https://console.groq.com/keys',
    requiresKey: true,
    discovery: 'models-endpoint',
    blurb: 'Low-latency inference on Groq hardware.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    locality: 'cloud',
    editableBaseUrl: true,
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    requiresKey: true,
    discovery: 'models-endpoint',
    blurb: 'DeepSeek chat and reasoning models.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    locality: 'cloud',
    editableBaseUrl: true,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    docsUrl: 'https://openrouter.ai/keys',
    requiresKey: true,
    discovery: 'models-endpoint',
    blurb: 'One key, many upstream model vendors.',
  },
  {
    id: 'ollama',
    label: 'Ollama',
    locality: 'local',
    editableBaseUrl: true,
    defaultBaseUrl: 'http://127.0.0.1:11434',
    docsUrl: 'https://ollama.com/download',
    requiresKey: false,
    discovery: 'ollama-tags',
    blurb: 'Models running on this machine. Nothing leaves your computer.',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    locality: 'local',
    editableBaseUrl: true,
    defaultBaseUrl: 'http://127.0.0.1:1234/v1',
    docsUrl: 'https://lmstudio.ai/docs/local-server',
    requiresKey: false,
    discovery: 'models-endpoint',
    blurb: 'LM Studio local server (OpenAI-compatible). Stays on-device.',
  },
  {
    id: 'custom',
    label: 'OpenAI-compatible',
    locality: 'local',
    editableBaseUrl: true,
    defaultBaseUrl: 'http://127.0.0.1:8000/v1',
    docsUrl: 'https://platform.openai.com/docs/api-reference',
    requiresKey: false,
    discovery: 'models-endpoint',
    blurb: 'vLLM, llama.cpp server, LocalAI, or any OpenAI-compatible endpoint.',
  },
];

export const PROVIDER_MAP: Record<ProviderKind, ProviderDefinition> = Object.fromEntries(
  PROVIDERS.map((p) => [p.id, p]),
) as Record<ProviderKind, ProviderDefinition>;

export const DEFAULT_SHORTCUTS: ShortcutBinding[] = [
  { action: 'newChat', accelerator: 'CommandOrControl+N' },
  { action: 'toggleWindow', accelerator: 'CommandOrControl+Shift+Space' },
  { action: 'focusInput', accelerator: 'CommandOrControl+L' },
  { action: 'openNotes', accelerator: 'CommandOrControl+Shift+N' },
  { action: 'openSettings', accelerator: 'CommandOrControl+,' },
  { action: 'captureScreen', accelerator: 'CommandOrControl+Shift+1' },
  { action: 'cycleWorkspace', accelerator: 'CommandOrControl+Tab' },
  { action: 'stopGeneration', accelerator: 'Escape' },
];

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  accent: 'indigo',
  language: 'en',
  launchAtLogin: false,
  startMinimized: false,
  minimizeToTray: false,
  notifications: true,
  defaultProvider: 'openai',
  defaultModel: 'gpt-4o-mini',
  temperature: 0.7,
  streaming: true,
  ollamaUrl: 'http://127.0.0.1:11434',
  lmstudioUrl: 'http://127.0.0.1:1234/v1',
  captureIncludeCursor: false,
  captureRetentionDays: 7,
  redactionBlur: 14,
  conversationRetentionDays: 0,
  diagnostics: false,
  browserHome: 'https://duckduckgo.com',
  browserSearch: 'duckduckgo',
  browserBlockTrackers: true,
  confirmExternalLinks: true,
  shortcuts: DEFAULT_SHORTCUTS,
};

export const ACCENTS: Record<string, { brand: string; accent: string; label: string }> = {
  indigo: { brand: '99 102 241', accent: '56 189 248', label: 'Indigo' },
  teal: { brand: '20 184 166', accent: '125 211 252', label: 'Teal' },
  amber: { brand: '245 158 11', accent: '251 191 36', label: 'Amber' },
  rose: { brand: '244 63 94', accent: '251 113 133', label: 'Rose' },
  violet: { brand: '139 92 246', accent: '192 132 252', label: 'Violet' },
  lime: { brand: '132 204 22', accent: '163 230 53', label: 'Lime' },
};

export interface WorkspaceMeta {
  id: WorkspaceId;
  label: string;
  hint: string;
  group: 'core' | 'learn' | 'system';
}

export const WORKSPACES: WorkspaceMeta[] = [
  { id: 'chat', label: 'AI Chat', hint: 'Conversations with any configured model', group: 'core' },
  { id: 'coding', label: 'Coding', hint: 'Explain, review, refactor, generate tests', group: 'core' },
  { id: 'dsa', label: 'DSA Lab', hint: 'Problems, hints, complexity, practice', group: 'learn' },
  { id: 'study', label: 'Study', hint: 'Subjects, flashcards, quizzes, goals', group: 'learn' },
  { id: 'notes', label: 'Notes', hint: 'Local markdown notes with AI actions', group: 'learn' },
  { id: 'documents', label: 'Documents', hint: 'Parse, cite and question your files', group: 'learn' },
  { id: 'browser', label: 'Browser', hint: 'Sandboxed browsing with research tools', group: 'core' },
  { id: 'screen', label: 'Screen Context', hint: 'Explicit capture, OCR and vision', group: 'core' },
  { id: 'models', label: 'Models', hint: 'Providers, keys and local runtimes', group: 'system' },
  { id: 'projects', label: 'Projects', hint: 'Group chats, notes and documents', group: 'core' },
  { id: 'history', label: 'History', hint: 'Search, pin and export conversations', group: 'core' },
  { id: 'privacy', label: 'Privacy', hint: 'Retention, storage and data export', group: 'system' },
  { id: 'settings', label: 'Settings', hint: 'Appearance, shortcuts and behaviour', group: 'system' },
];

export const SEARCH_ENGINES: Record<Settings['browserSearch'], string> = {
  duckduckgo: 'https://duckduckgo.com/?q=',
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  brave: 'https://search.brave.com/search?q=',
};
