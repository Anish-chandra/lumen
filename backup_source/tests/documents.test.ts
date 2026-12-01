import { describe, expect, it } from 'vitest';
import { chunkPages, rankChunks, tokenize } from '../src/main/documents';

function row(id: string, page: number, text: string, ordinal = 0) {
  return { id, document_id: 'doc-1', page, ordinal, text };
}

describe('chunkPages', () => {
  it('keeps short pages intact and numbers them from one', () => {
    const chunks = chunkPages(['First page text.', 'Second page text.']);
    expect(chunks).toEqual([
      { page: 1, text: 'First page text.' },
      { page: 2, text: 'Second page text.' },
    ]);
  });

  it('skips empty pages and splits long text into bounded chunks', () => {
    const long = `${'Sentence about databases. '.repeat(400)}`;
    const chunks = chunkPages(['', long]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.page === 2)).toBe(true);
    expect(chunks.every((chunk) => chunk.text.length <= 1200)).toBe(true);
    expect(chunks.every((chunk) => chunk.text.length > 40)).toBe(true);
  });

  it('normalises line endings and trims surrounding whitespace', () => {
    const chunks = chunkPages(['  line one\r\nline two  ']);
    expect(chunks[0]?.text).toBe('line one\nline two');
  });
});

describe('tokenize', () => {
  it('lowercases, drops stopwords and single characters', () => {
    expect(tokenize('The B-tree index is a data structure')).toEqual([
      'tree',
      'index',
      'data',
      'structure',
    ]);
  });
});

describe('rankChunks', () => {
  const chunks = [
    row('a', 1, 'A B-tree index speeds up range queries in PostgreSQL.'),
    row('b', 2, 'Transactions use MVCC so readers never block writers.'),
    row('c', 3, 'A hash index is useful for equality comparisons only.'),
  ];

  it('ranks the chunk containing the query terms first', () => {
    const results = rankChunks('btree index range', chunks, 2);
    expect(results).toHaveLength(2);
    expect(results[0]?.chunk.page).toBe(1);
    expect(results[0]?.score).toBeGreaterThan(results[1]?.score ?? 0);
  });

  it('returns chunk objects with the camelCase document id', () => {
    const [first] = rankChunks('MVCC', chunks, 1);
    expect(first?.chunk.documentId).toBe('doc-1');
    expect(first?.chunk.id).toBe('b');
  });

  it('returns nothing for a query with no matching or meaningful terms', () => {
    expect(rankChunks('zebra', chunks, 5)).toEqual([]);
    expect(rankChunks('the and of', chunks, 5)).toEqual([]);
  });

  it('honours the limit', () => {
    expect(rankChunks('index', chunks, 1)).toHaveLength(1);
  });
});
