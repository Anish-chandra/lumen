import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';

/**
 * SQLite persistence layer.
 *
 * We use the SQLite engine compiled to WebAssembly (sql.js) instead of a native
 * addon: it removes per-OS rebuild requirements, works identically in dev and in
 * the packaged app, and keeps the installer small. The database is a real SQLite
 * file written atomically to disk, so any SQLite tool can inspect it.
 *
 * Durability model: mutations mark the database dirty; a debounced flush writes
 * `lumen.db.tmp` and renames it over `lumen.db` (atomic on both NTFS and APFS).
 * `flushNow()` is called on quit so no committed change is lost.
 */

export const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  provider TEXT,
  model TEXT,
  workspace TEXT NOT NULL DEFAULT 'chat',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  attachments TEXT NOT NULL DEFAULT '[]',
  provider TEXT,
  model TEXT,
  error TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  folder TEXT NOT NULL DEFAULT 'Inbox',
  tags TEXT NOT NULL DEFAULT '[]',
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'indigo',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS project_items (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_items ON project_items(project_id);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  pages INTEGER NOT NULL DEFAULT 1,
  text TEXT NOT NULL,
  project_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS document_chunks (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  ordinal INTEGER NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chunks_document ON document_chunks(document_id);

CREATE TABLE IF NOT EXISTS bookmarks (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS subjects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'indigo',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS flashcards (
  id TEXT PRIMARY KEY,
  subject_id TEXT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  box INTEGER NOT NULL DEFAULT 1,
  due_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quizzes (
  id TEXT PRIMARY KEY,
  subject_id TEXT,
  title TEXT NOT NULL,
  questions TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS study_goals (
  id TEXT PRIMARY KEY,
  subject_id TEXT,
  title TEXT NOT NULL,
  target INTEGER NOT NULL DEFAULT 10,
  progress INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS revision_items (
  id TEXT PRIMARY KEY,
  subject_id TEXT,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS captures (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  file TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS shortcuts (
  action TEXT PRIMARY KEY,
  accelerator TEXT NOT NULL
);
`;

export class Db {
  private db: Database;
  private readonly file: string;
  private dirty = false;
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(db: Database, file: string) {
    this.db = db;
    this.file = file;
  }

  /** Positional-parameter query returning objects. */
  all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params as never);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as unknown as T);
      return rows;
    } finally {
      stmt.free();
    }
  }

  get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | undefined {
    return this.all<T>(sql, params)[0];
  }

  run(sql: string, params: unknown[] = []): void {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params as never);
      stmt.step();
    } finally {
      stmt.free();
    }
    this.touch();
  }

  exec(sql: string): void {
    this.db.exec(sql);
    this.touch();
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const value = fn();
      this.db.exec('COMMIT');
      this.touch();
      return value;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* rollback failure is not recoverable here */
      }
      throw error;
    }
  }

  private touch(): void {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flushNow();
    }, 250);
  }

  flushNow(): void {
    if (!this.dirty || this.closed) return;
    try {
      const bytes = this.db.export();
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, Buffer.from(bytes));
      fs.renameSync(tmp, this.file);
      this.dirty = false;
    } catch (error) {
      console.error('[db] flush failed', error);
    }
  }

  sizeBytes(): number {
    try {
      return fs.statSync(this.file).size;
    } catch {
      return 0;
    }
  }

  close(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.flushNow();
    this.closed = true;
    this.db.close();
  }
}

let sqlModule: SqlJsStatic | null = null;

function resolveWasm(): string {
  // Works in dev (node_modules), inside an asar archive (Electron patches fs)
  // and under Vitest's ESM loader where CommonJS `require` is not a global.
  const req =
    typeof require === 'function'
      ? require
      : createRequire(pathToFileURL(path.join(process.cwd(), 'package.json')));
  const entry = req.resolve('sql.js');
  return path.join(path.dirname(entry), 'sql-wasm.wasm');
}

export async function openDatabase(dir: string): Promise<Db> {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'lumen.db');
  if (!sqlModule) {
    sqlModule = await initSqlJs({ locateFile: () => resolveWasm() });
  }
  const bytes = fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file)) : undefined;
  const db = bytes && bytes.length > 0 ? new sqlModule.Database(bytes) : new sqlModule.Database();
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  const wrapper = new Db(db, file);
  const version = Number(wrapper.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0);
  if (version < SCHEMA_VERSION) {
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    wrapper.flushNow();
  }
  return wrapper;
}
