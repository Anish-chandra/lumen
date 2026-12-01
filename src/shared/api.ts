import type {
  AppInfo,
  Attachment,
  Bookmark,
  BrowserTabState,
  CaptureSource,
  ChatDeltaEvent,
  ChatDoneEvent,
  ChatErrorEvent,
  ChatMessage,
  ChatSendInput,
  Conversation,
  DocumentChunk,
  Flashcard,
  ModelInfo,
  Note,
  Project,
  ProjectItem,
  ProviderKind,
  ProviderState,
  ProviderTestResult,
  Quiz,
  QuizQuestion,
  RetrievedChunk,
  RevisionItem,
  Settings,
  ShortcutBinding,
  StorageStats,
  StoredDocument,
  StudyGoal,
  Subject,
} from './types';

export interface ShortcutRegistration {
  registered: string[];
  errors: string[];
}

export type ChatEvent = ChatDeltaEvent | ChatDoneEvent | ChatErrorEvent;

export function isChatDelta(event: ChatEvent): event is ChatDeltaEvent {
  return typeof (event as ChatDeltaEvent).delta === 'string';
}

export function isChatError(event: ChatEvent): event is ChatErrorEvent {
  return typeof (event as ChatErrorEvent).message === 'string';
}

export function isChatDone(event: ChatEvent): event is ChatDoneEvent {
  return Boolean((event as ChatDoneEvent).message);
}

export interface LumenApi {
  app: {
    info(): Promise<AppInfo>;
    openExternal(url: string): Promise<boolean>;
    revealData(): Promise<boolean>;
  };
  settings: {
    get(): Promise<Settings>;
    update(patch: Partial<Settings>): Promise<Settings>;
    reset(): Promise<Settings>;
  };
  providers: {
    list(): Promise<ProviderState[]>;
    saveKey(id: ProviderKind, key: string): Promise<boolean>;
    clearKey(id: ProviderKind): Promise<boolean>;
    setEnabled(id: ProviderKind, enabled: boolean): Promise<boolean>;
    setBaseUrl(id: ProviderKind, baseUrl: string): Promise<boolean>;
    test(id: ProviderKind): Promise<ProviderTestResult>;
    models(id: ProviderKind, refresh?: boolean): Promise<ModelInfo[]>;
  };
  chat: {
    list(query?: string, workspace?: string): Promise<Conversation[]>;
    get(id: string): Promise<{ conversation: Conversation; messages: ChatMessage[] }>;
    create(input?: { workspace?: string; provider?: string; model?: string }): Promise<Conversation>;
    rename(id: string, title: string): Promise<boolean>;
    pin(id: string, pinned: boolean): Promise<boolean>;
    remove(id: string): Promise<boolean>;
    export(id: string, format: 'md' | 'json'): Promise<string | null>;
    send(input: ChatSendInput): Promise<{ requestId: string }>;
    abort(requestId: string): Promise<boolean>;
    regenerate(conversationId: string, messageId: string): Promise<{ requestId: string }>;
    edit(conversationId: string, messageId: string, content: string): Promise<{ requestId: string }>;
    removeMessage(id: string): Promise<boolean>;
    onEvent(listener: (event: ChatEvent) => void): () => void;
  };
  ai: {
    complete(input: {
      provider: ProviderKind;
      model: string;
      system?: string | null;
      prompt: string;
      images?: Array<{ mime: string; base64: string }>;
      temperature?: number;
      maxTokens?: number;
    }): Promise<{ text: string; usage: { in: number | null; out: number | null } }>;
  };
  notes: {
    list(query?: string): Promise<Note[]>;
    save(input: {
      id?: string;
      title: string;
      content: string;
      folder?: string;
      tags?: string[];
      pinned?: boolean;
    }): Promise<Note>;
    remove(id: string): Promise<boolean>;
    folders(): Promise<Array<{ folder: string; count: number }>>;
  };
  documents: {
    list(): Promise<StoredDocument[]>;
    import(input: {
      name: string;
      mime: string;
      size: number;
      pages: string[];
      projectId?: string | null;
    }): Promise<StoredDocument>;
    remove(id: string): Promise<boolean>;
    get(id: string): Promise<{ document: StoredDocument; chunks: DocumentChunk[] }>;
    retrieve(query: string, documentIds?: string[], limit?: number): Promise<RetrievedChunk[]>;
    assignProject(id: string, projectId: string | null): Promise<boolean>;
  };
  study: {
    subjects(): Promise<Subject[]>;
    createSubject(name: string, color?: string): Promise<Subject>;
    deleteSubject(id: string): Promise<boolean>;
    cards(input?: { subjectId?: string | null; dueOnly?: boolean }): Promise<Flashcard[]>;
    saveCard(input: {
      id?: string;
      subjectId?: string | null;
      question: string;
      answer: string;
      source?: string;
    }): Promise<Flashcard>;
    gradeCard(id: string, correct: boolean): Promise<Flashcard>;
    deleteCard(id: string): Promise<boolean>;
    quizzes(subjectId?: string | null): Promise<Quiz[]>;
    saveQuiz(input: { id?: string; subjectId?: string | null; title: string; questions: QuizQuestion[] }): Promise<Quiz>;
    deleteQuiz(id: string): Promise<boolean>;
    recordAttempt(quizId: string, score: number, total: number): Promise<boolean>;
    goals(): Promise<StudyGoal[]>;
    saveGoal(input: {
      id?: string;
      subjectId?: string | null;
      title: string;
      target?: number;
      progress?: number;
      dueAt?: number | null;
    }): Promise<StudyGoal>;
    deleteGoal(id: string): Promise<boolean>;
    revision(): Promise<RevisionItem[]>;
    saveRevision(input: {
      id?: string;
      subjectId?: string | null;
      title?: string;
      note?: string;
      done?: boolean;
    }): Promise<RevisionItem>;
    deleteRevision(id: string): Promise<boolean>;
  };
  projects: {
    list(): Promise<Project[]>;
    save(input: { id?: string; name: string; description?: string; color?: string }): Promise<Project>;
    remove(id: string): Promise<boolean>;
    items(projectId: string): Promise<ProjectItem[]>;
    addItem(input: {
      projectId: string;
      kind: 'conversation' | 'note' | 'document';
      refId: string;
      title: string;
    }): Promise<boolean>;
    removeItem(id: string): Promise<boolean>;
  };
  browser: {
    open(url: string, search: Settings['browserSearch']): Promise<BrowserTabState>;
    activate(id: string): Promise<boolean>;
    navigate(id: string, url: string, search: Settings['browserSearch']): Promise<boolean>;
    back(id: string): Promise<boolean>;
    forward(id: string): Promise<boolean>;
    reload(id: string): Promise<boolean>;
    stop(id: string): Promise<boolean>;
    close(id: string): Promise<boolean>;
    setBounds(bounds: { x: number; y: number; width: number; height: number }): Promise<boolean>;
    setVisible(visible: boolean): Promise<boolean>;
    extract(id: string): Promise<{ url: string; title: string; text: string; selection: string; truncated: boolean }>;
    state(): Promise<{ tabs: BrowserTabState[]; activeId: string | null }>;
    bookmarks(): Promise<Bookmark[]>;
    saveBookmark(url: string, title: string): Promise<boolean>;
    deleteBookmark(id: string): Promise<boolean>;
    onState(listener: (state: { tabs: BrowserTabState[]; activeId: string | null }) => void): () => void;
  };
  capture: {
    sources(types: Array<'screen' | 'window'>): Promise<CaptureSource[]>;
    selectSource(id: string | null): Promise<boolean>;
    save(input: { dataUrl: string; name: string; width: number; height: number }): Promise<{ id: string; file: string }>;
    list(): Promise<Array<{ id: string; name: string; file: string; width: number; height: number; createdAt: number }>>;
    read(id: string): Promise<{ dataUrl: string; width: number; height: number }>;
    remove(id: string): Promise<boolean>;
  };
  privacy: {
    stats(): Promise<StorageStats>;
    clear(target: 'conversations' | 'captures' | 'documents' | 'notes' | 'bookmarks' | 'all'): Promise<boolean>;
    export(): Promise<string | null>;
  };
  shortcuts: {
    validate(shortcuts: ShortcutBinding[]): Promise<{ conflicts: string[] }>;
    onAction(listener: (payload: { action: string }) => void): () => void;
    onRegistered(listener: (payload: ShortcutRegistration) => void): () => void;
  };
  clipboard: {
    write(text: string): Promise<boolean>;
  };
}
