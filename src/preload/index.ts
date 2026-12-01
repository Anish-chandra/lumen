import { contextBridge, ipcRenderer } from 'electron';
import { CH } from '../shared/channels';
import type { ChatEvent, LumenApi, ShortcutRegistration } from '../shared/api';
import type { BrowserTabState, Result } from '../shared/types';

/**
 * The only bridge between the renderer and the main process.
 *
 * - No `ipcRenderer` is exposed.
 * - Every call goes through a fixed channel from CH and is validated in main.
 * - Errors are converted into thrown Errors with the message from main.
 */
async function call<T>(channel: string, input?: unknown): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, input)) as Result<T> | undefined;
  if (!result) throw new Error('The main process did not answer.');
  if (!result.ok) throw new Error(result.error ?? 'Unknown error.');
  return result.data as T;
}

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: Electron.IpcRendererEvent, payload: T) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

const api: LumenApi = {
  app: {
    info: () => call(CH.appInfo),
    openExternal: (url) => call(CH.appOpenExternal, { url }),
    revealData: () => call(CH.appRevealData),
  },
  settings: {
    get: () => call(CH.settingsGet),
    update: (patch) => call(CH.settingsUpdate, patch),
    reset: () => call(CH.settingsReset),
  },
  providers: {
    list: () => call(CH.providersList),
    saveKey: (id, key) => call(CH.providersSaveKey, { id, key }),
    clearKey: (id) => call(CH.providersClearKey, { id }),
    setEnabled: (id, enabled) => call(CH.providersSetEnabled, { id, enabled }),
    setBaseUrl: (id, baseUrl) => call(CH.providersSetBaseUrl, { id, baseUrl }),
    test: (id) => call(CH.providersTest, { id }),
    models: (id, refresh) => call(CH.providersModels, { id, refresh: Boolean(refresh) }),
  },
  chat: {
    list: (query, workspace) => call(CH.chatList, { query, workspace }),
    get: (id) => call(CH.chatGet, { id }),
    create: (input) => call(CH.chatCreate, input ?? {}),
    rename: (id, title) => call(CH.chatRename, { id, title }),
    pin: (id, pinned) => call(CH.chatPin, { id, pinned }),
    remove: (id) => call(CH.chatDelete, { id }),
    export: (id, format) => call(CH.chatExport, { id, format }),
    send: (input) => call(CH.chatSend, input),
    abort: (requestId) => call(CH.chatAbort, { requestId }),
    regenerate: (conversationId, messageId) => call(CH.chatRegenerate, { conversationId, messageId }),
    edit: (conversationId, messageId, content) => call(CH.chatEdit, { conversationId, messageId, content }),
    removeMessage: (id) => call(CH.chatDeleteMessage, { id }),
    onEvent: (listener) => subscribe<ChatEvent>(CH.chatEvent, listener),
  },
  ai: {
    complete: (input) => call(CH.aiComplete, input),
  },
  notes: {
    list: (query) => call(CH.notesList, { query }),
    save: (input) => call(CH.notesSave, input),
    remove: (id) => call(CH.notesDelete, { id }),
    folders: () => call(CH.notesFolders),
  },
  documents: {
    list: () => call(CH.docsList),
    import: (input) => call(CH.docsImport, input),
    remove: (id) => call(CH.docsDelete, { id }),
    get: (id) => call(CH.docsGet, { id }),
    retrieve: (query, documentIds, limit) => call(CH.docsRetrieve, { query, documentIds, limit }),
    assignProject: (id, projectId) => call(CH.docsAssignProject, { id, projectId }),
  },
  study: {
    subjects: () => call(CH.studySubjects),
    createSubject: (name, color) => call(CH.studyCreateSubject, { name, color }),
    deleteSubject: (id) => call(CH.studyDeleteSubject, { id }),
    cards: (input) => call(CH.studyCards, input ?? {}),
    saveCard: (input) => call(CH.studySaveCard, input),
    gradeCard: (id, correct) => call(CH.studyGradeCard, { id, correct }),
    deleteCard: (id) => call(CH.studyDeleteCard, { id }),
    quizzes: (subjectId) => call(CH.studyQuizzes, { subjectId }),
    saveQuiz: (input) => call(CH.studySaveQuiz, input),
    deleteQuiz: (id) => call(CH.studyDeleteQuiz, { id }),
    recordAttempt: (quizId, score, total) => call(CH.studyRecordAttempt, { quizId, score, total }),
    goals: () => call(CH.studyGoals),
    saveGoal: (input) => call(CH.studySaveGoal, input),
    deleteGoal: (id) => call(CH.studyDeleteGoal, { id }),
    revision: () => call(CH.studyRevision),
    saveRevision: (input) => call(CH.studySaveRevision, input),
    deleteRevision: (id) => call(CH.studyDeleteRevision, { id }),
  },
  projects: {
    list: () => call(CH.projectsList),
    save: (input) => call(CH.projectsSave, input),
    remove: (id) => call(CH.projectsDelete, { id }),
    items: (projectId) => call(CH.projectsItems, { projectId }),
    addItem: (input) => call(CH.projectsAddItem, input),
    removeItem: (id) => call(CH.projectsRemoveItem, { id }),
  },
  browser: {
    open: (url, search) => call(CH.browserOpen, { url, search }),
    activate: (id) => call(CH.browserActivate, { id }),
    navigate: (id, url, search) => call(CH.browserNavigate, { id, url, search }),
    back: (id) => call(CH.browserBack, { id }),
    forward: (id) => call(CH.browserForward, { id }),
    reload: (id) => call(CH.browserReload, { id }),
    stop: (id) => call(CH.browserStop, { id }),
    close: (id) => call(CH.browserClose, { id }),
    setBounds: (bounds) => call(CH.browserSetBounds, bounds),
    setVisible: (visible) => call(CH.browserSetVisible, { visible }),
    extract: (id) => call(CH.browserExtract, { id }),
    state: () => call(CH.browserState),
    bookmarks: () => call(CH.browserBookmarks),
    saveBookmark: (url, title) => call(CH.browserSaveBookmark, { url, title }),
    deleteBookmark: (id) => call(CH.browserDeleteBookmark, { id }),
    onState: (listener) => subscribe<{ tabs: BrowserTabState[]; activeId: string | null }>(CH.browserState, listener),
  },
  capture: {
    sources: (types) => call(CH.captureSources, { types }),
    selectSource: (id) => call(CH.captureSelectSource, { id }),
    save: (input) => call(CH.captureSave, input),
    list: () => call(CH.captureList),
    read: (id) => call(CH.captureRead, { id }),
    remove: (id) => call(CH.captureDelete, { id }),
  },
  privacy: {
    stats: () => call(CH.privacyStats),
    clear: (target) => call(CH.privacyClear, { target }),
    export: () => call(CH.privacyExport),
  },
  shortcuts: {
    validate: (shortcuts) => call(CH.shortcutsValidate, { shortcuts }),
    onAction: (listener) => subscribe<{ action: string }>('shortcut:action', listener),
    onRegistered: (listener) => subscribe<ShortcutRegistration>('shortcuts:registered', listener),
  },
  clipboard: {
    write: (text) => call(CH.clipboardWrite, text),
  },
};

contextBridge.exposeInMainWorld('lumen', api);
