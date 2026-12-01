import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../src/main/db';

let dir: string;
let db: Db | null = null;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-db-test-'));
});

afterEach(() => {
  try {
    db?.close();
  } catch {
    /* already closed */
  }
  db = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('Db', () => {
  it('creates the schema and round-trips rows', async () => {
    db = await openDatabase(dir);
    const now = Date.now();
    db.run('INSERT INTO notes (id, title, content, folder, tags, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      'note-1',
      'Indexes',
      'A B-tree keeps keys ordered.',
      'Study',
      '["db"]',
      0,
      now,
      now,
    ]);
    const row = db.get<{ title: string; tags: string }>('SELECT title, tags FROM notes WHERE id = ?', ['note-1']);
    expect(row?.title).toBe('Indexes');
    expect(JSON.parse(row!.tags)).toEqual(['db']);
  });

  it('persists committed rows across reopen', async () => {
    db = await openDatabase(dir);
    db.run('INSERT INTO bookmarks (id, url, title, created_at) VALUES (?, ?, ?, ?)', [
      'b1',
      'https://example.com',
      'Example',
      Date.now(),
    ]);
    db.flushNow();
    db.close();
    db = null;

    db = await openDatabase(dir);
    const row = db.get<{ url: string }>('SELECT url FROM bookmarks WHERE id = ?', ['b1']);
    expect(row?.url).toBe('https://example.com');
    expect(db.sizeBytes()).toBeGreaterThan(0);
  });

  it('cascades conversation deletes to messages', async () => {
    db = await openDatabase(dir);
    const now = Date.now();
    db.run('INSERT INTO conversations (id, title, pinned, provider, model, workspace, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?, ?)', [
      'c1',
      'Test',
      'openai',
      'gpt-4o-mini',
      'chat',
      now,
      now,
    ]);
    db.run('INSERT INTO messages (id, conversation_id, role, content, attachments, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      'm1',
      'c1',
      'user',
      'hello',
      '[]',
      now,
    ]);
    expect(db.all('SELECT id FROM messages WHERE conversation_id = ?', ['c1'])).toHaveLength(1);
    db.run('DELETE FROM conversations WHERE id = ?', ['c1']);
    expect(db.all('SELECT id FROM messages WHERE conversation_id = ?', ['c1'])).toHaveLength(0);
  });

  it('rolls back a failed transaction', async () => {
    db = await openDatabase(dir);
    expect(() =>
      db!.transaction(() => {
        db!.run('INSERT INTO bookmarks (id, url, title, created_at) VALUES (?, ?, ?, ?)', [
          'b2',
          'https://rollback.example',
          'Rollback',
          Date.now(),
        ]);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(db.get('SELECT id FROM bookmarks WHERE id = ?', ['b2'])).toBeUndefined();
  });
});
