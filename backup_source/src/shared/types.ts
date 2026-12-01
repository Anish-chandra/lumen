/**
 * Shared domain types. Imported by the main process, the preload bridge and the
 * renderer. Nothing in here may import Node or DOM APIs.
 */

export type ThemeMode = 'dark' | 'light' | 'system';

export type ProviderKind =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'groq'
  | 'deepseek'
  | 'openrouter'
  | 'ollama'
  | 'lmstudio'
  | 'custom';

export interface ProviderDefinition {
  id: ProviderKind;
  label: string;
  /** Cloud providers send prompts off-device. */
  locality: 'cloud' | 'local';
  /** True when the endpoint is user supplied. */
  editableBaseUrl: boolean;
  defaultBaseUrl: string;
  docsUrl: string;
  requiresKey: boolean;
  /** How model discovery is performed. */
  discovery: 'models-endpoint' | 'ollama-tags' | 'manual';
  blurb: string;
}

export interface ProviderState {
  id: ProviderKind;
  enabled: boolean;
  baseUrl: string;
  hasKey: boolean;
  /** Last successful connection test, epoch ms. */
  lastOkAt: number | null;
  lastError: string | null;
}

export type Capability = 'vision' | 'tools' | 'reasoning';

export interface ModelInfo {
  id: string;
  label: string;
  provider: ProviderKind;
  /** Only set when the provider reports it. Never guessed. */
  capabilities: Capability[];
  contextLength: number | null;
  /** 'reported' when the provider metadata declared it, 'unknown' otherwise. */
  capabilitySource: 'reported' | 'unknown';
}

export interface ProviderTestResult {
  ok: boolean;
  latencyMs: number;
  detail: string;
  models?: ModelInfo[];
}

export type Role = 'system' | 'user' | 'assistant';

export interface Attachment {
  id: string;
  kind: 'image' | 'document' | 'text';
  name: string;
  mime: string;
  /** Data URL for images; omitted for documents that are stored server-side. */
  dataUrl?: string;
  documentId?: string;
  size: number;
  textPreview?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: Role;
  content: string;
  attachments: Attachment[];
  provider: string | null;
  model: string | null;
  createdAt: number;
  /** Set when generation failed; keeps the row visible with an error affordance. */
  error: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
}

export interface Conversation {
  id: string;
  title: string;
  pinned: boolean;
  provider: string | null;
  model: string | null;
  workspace: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  preview: string;
}

export interface ChatSendInput {
  conversationId: string;
  content: string;
  attachments: Attachment[];
  provider: ProviderKind;
  model: string;
  temperature: number;
  system: string | null;
  /** Extra context blocks injected by workspaces (documents, page text, OCR). */
  context: string | null;
}

export interface ChatDeltaEvent {
  requestId: string;
  conversationId: string;
  delta: string;
}

export interface ChatDoneEvent {
  requestId: string;
  conversationId: string;
  message: ChatMessage;
  usage: { in: number | null; out: number | null };
}

export interface ChatErrorEvent {
  requestId: string;
  conversationId: string;
  message: string;
  /** True when the user pressed stop rather than the provider failing. */
  aborted: boolean;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  folder: string;
  tags: string[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectItem {
  id: string;
  projectId: string;
  kind: 'conversation' | 'note' | 'document';
  refId: string;
  title: string;
  createdAt: number;
}

export interface StoredDocument {
  id: string;
  name: string;
  mime: string;
  size: number;
  pages: number;
  projectId: string | null;
  createdAt: number;
  textLength: number;
  preview: string;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  page: number;
  ordinal: number;
  text: string;
}

export interface RetrievedChunk {
  chunk: DocumentChunk;
  score: number;
}

export interface Bookmark {
  id: string;
  url: string;
  title: string;
  createdAt: number;
}

export interface Subject {
  id: string;
  name: string;
  color: string;
  createdAt: number;
}

export interface Flashcard {
  id: string;
  subjectId: string | null;
  question: string;
  answer: string;
  /** Leitner box, 1..5. */
  box: number;
  dueAt: number;
  createdAt: number;
  source: string;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

export interface Quiz {
  id: string;
  subjectId: string | null;
  title: string;
  questions: QuizQuestion[];
  createdAt: number;
}

export interface QuizAttempt {
  id: string;
  quizId: string;
  score: number;
  total: number;
  createdAt: number;
}

export interface StudyGoal {
  id: string;
  subjectId: string | null;
  title: string;
  target: number;
  progress: number;
  dueAt: number | null;
  createdAt: number;
}

export interface RevisionItem {
  id: string;
  subjectId: string | null;
  title: string;
  note: string;
  done: boolean;
  createdAt: number;
}

export interface Screenshot {
  id: string;
  name: string;
  createdAt: number;
  /** Absolute path inside userData/captures. */
  file: string;
  width: number;
  height: number;
}

export interface ShortcutBinding {
  action: ShortcutAction;
  accelerator: string;
}

export type ShortcutAction =
  | 'newChat'
  | 'toggleWindow'
  | 'focusInput'
  | 'openNotes'
  | 'openSettings'
  | 'captureScreen'
  | 'cycleWorkspace'
  | 'stopGeneration';

export interface Settings {
  theme: ThemeMode;
  accent: string;
  language: string;
  launchAtLogin: boolean;
  startMinimized: boolean;
  minimizeToTray: boolean;
  notifications: boolean;
  defaultProvider: ProviderKind;
  defaultModel: string;
  temperature: number;
  streaming: boolean;
  ollamaUrl: string;
  lmstudioUrl: string;
  captureIncludeCursor: boolean;
  captureRetentionDays: number;
  redactionBlur: number;
  conversationRetentionDays: number;
  diagnostics: boolean;
  browserHome: string;
  browserSearch: 'duckduckgo' | 'google' | 'bing' | 'brave';
  browserBlockTrackers: boolean;
  confirmExternalLinks: boolean;
  shortcuts: ShortcutBinding[];
}

export interface StorageStats {
  databaseBytes: number;
  capturesBytes: number;
  conversations: number;
  messages: number;
  notes: number;
  documents: number;
  screenshots: number;
  bookmarks: number;
}

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
  userData: string;
  packaged: boolean;
}

export interface BrowserTabState {
  id: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
}

export interface CaptureSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  thumbnail: string;
}

export interface OcrResult {
  text: string;
  confidence: number;
  words: number;
  durationMs: number;
}

export interface Result<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export type WorkspaceId =
  | 'chat'
  | 'coding'
  | 'dsa'
  | 'study'
  | 'notes'
  | 'documents'
  | 'browser'
  | 'screen'
  | 'models'
  | 'projects'
  | 'history'
  | 'privacy'
  | 'settings';
