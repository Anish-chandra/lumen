import { randomUUID } from 'node:crypto';
import type { DocumentChunk, RetrievedChunk, StoredDocument } from '../shared/types';
import type { Db } from './db';

const MAX_TEXT_BYTES = 12 * 1024 * 1024;
const MAX_PAGES = 5000;
const CHUNK_SIZE = 1200;
const CHUNK_OVERLAP = 180;
const CONTEXT_MAX_LENGTH = 8_000; // tokens approx; keep context concise for the model

const STOPWORDS = new Set(
  'a an and are as at be but by for from has have how i if in into is it its of on or that the their then there these this to was were what when where which who why will with you your'.split(
    ' ',
  ),
);

/** Simple n-gram overlap boost for BM25 when exact tokens are sparse. */
function ngramBoost(queryTokens: string[], chunkTokens: string[], n: number = 2): number {
  if (n <= 1) return 0;
  let boost = 0;
  for (let i = 0; i <= chunkTokens.length - n; i += 1) {
    const ngram = chunkTokens.slice(i, i + n).join(' ');
    if (queryTokens.includes(ngram)) boost += 0.1;
  }
  return boost;
}

export interface ImportDocumentInput {
  name: string;
  mime: string;
  size: number;
  /** Extracted text per page/section. Page numbers are 1-based. */
  pages: string[];
  projectId?: string | null;
}

interface DocumentRow {
  id: string;
  name: string;
  mime: string;
  size: number;
  pages: number;
  text: string;
  project_id: string | null;
  created_at: number;
}

interface ChunkRow {
  id: string;
  document_id: string;
  page: number;
  ordinal: number;
  text: string;
}

export function chunkPages(pages: string[]): Array<{ page: number; text: string }> {
  const chunks: Array<{ page: number; text: string }> = [];
  pages.forEach((pageText, index) => {
    const clean = pageText.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
    if (!clean) return;
    if (clean.length <= CHUNK_SIZE) {
      chunks.push({ page: index + 1, text: clean });
      return;
    }
    let cursor = 0;
    while (cursor < clean.length) {
      let end = Math.min(clean.length, cursor + CHUNK_SIZE);
      if (end < clean.length) {
        // Prefer a paragraph or sentence boundary near the end of the window.
        const window = clean.slice(cursor, end);
        const boundary = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. '), window.lastIndexOf('\n'));
        if (boundary > CHUNK_SIZE * 0.55) end = cursor + boundary + 1;
      }
      const slice = clean.slice(cursor, end).trim();
      if (slice.length > 40) chunks.push({ page: index + 1, text: slice });
      if (end >= clean.length) break;
      cursor = Math.max(end - CHUNK_OVERLAP, cursor + 1);
    }
  });
  return chunks;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_+#.]+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/** BM25 ranking over stored chunks. Deterministic, no network, no embeddings. */
export function rankChunks(query: string, chunks: ChunkRow[], limit: number): RetrievedChunk[] {
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0 || chunks.length === 0) return [];
  const docTokens = chunks.map((chunk) => tokenize(chunk.text));
  const lengths = docTokens.map((tokens) => tokens.length);
  const avg = lengths.reduce((sum, n) => sum + n, 0) / Math.max(1, lengths.length);
  const k1 = 1.5;
  const b = 0.75;

  const scores = chunks.map((chunk, index) => {
    const tokens = docTokens[index]!;
    const counts = new Map<string, number>();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    let score = 0;
    for (const term of terms) {
      const tf = counts.get(term);
      if (!tf) continue;
      const df = docTokens.reduce((n, list) => n + (list.includes(term) ? 1 : 0), 0);
      const idf = Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * lengths[index]!) / Math.max(1, avg))));
    }
    // Add n-gram overlap boost for better precision on technical terms
    score += ngramBoost(terms, docTokens[index]!, 2);
    return { chunk: { id: chunk.id, documentId: chunk.document_id, page: chunk.page, ordinal: chunk.ordinal, text: chunk.text }, score };
  });

  return scores
    .filter((s) => s.score > 0)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, limit);
}

function toDocument(row: DocumentRow): StoredDocument {
  return {
    id: row.id,
    name: row.name,
    mime: row.mime,
    size: row.size,
    pages: row.pages,
    projectId: row.project_id,
    createdAt: row.created_at,
    textLength: row.text.length,
    preview: row.text.slice(0, 240).replace(/\s+/g, ' '),
  };
}

export class DocumentService {
  constructor(private readonly db: Db) {}

  list(): StoredDocument[] {
    return this.db.all<DocumentRow>('SELECT * FROM documents ORDER BY created_at DESC').map(toDocument);
  }

  get(id: string): { document: StoredDocument; chunks: DocumentChunk[] } {
    const row = this.db.get<DocumentRow>('SELECT * FROM documents WHERE id = ?', [id]);
    if (!row) throw new Error('Document not found.');
    const chunks = this.db
      .all<ChunkRow>('SELECT * FROM document_chunks WHERE document_id = ? ORDER BY page, ordinal', [id])
      .map((c) => ({ id: c.id, documentId: c.document_id, page: c.page, ordinal: c.ordinal, text: c.text }));
    return { document: toDocument(row), chunks };
  }

  import(input: ImportDocumentInput): StoredDocument {
    const name = String(input.name ?? '').slice(0, 260);
    if (!name) throw new Error('Document needs a name.');
    if (!Array.isArray(input.pages) || input.pages.length === 0) {
      throw new Error('No extractable text was found in this file.');
    }
    if (input.pages.length > MAX_PAGES) throw new Error('This document has too many pages.');
    const pages = input.pages.map((p) => (typeof p === 'string' ? p : ''));
    const fullText = pages.join('\n\n');
    if (Buffer.byteLength(fullText, 'utf8') > MAX_TEXT_BYTES) {
      throw new Error('Extracted text is larger than 12 MB. Split the document first.');
    }
    const chunks = chunkPages(pages);
    if (chunks.length === 0) throw new Error('No extractable text was found in this file.');

    const id = randomUUID();
    const now = Date.now();
    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO documents (id, name, mime, size, pages, text, project_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          name,
          String(input.mime ?? 'text/plain').slice(0, 120),
          Math.max(0, Math.min(Number(input.size) || 0, 2_000_000_000)),
          pages.length,
          fullText,
          input.projectId ?? null,
          now,
        ],
      );
      chunks.forEach((chunk, ordinal) => {
        this.db.run(
          'INSERT INTO document_chunks (id, document_id, page, ordinal, text) VALUES (?, ?, ?, ?, ?)',
          [randomUUID(), id, chunk.page, ordinal, chunk.text],
        );
      });
    });
    return this.get(id).document;
  }

  delete(id: string): void {
    this.db.run('DELETE FROM document_chunks WHERE document_id = ?', [id]);
    this.db.run('DELETE FROM documents WHERE id = ?', [id]);
  }

  assignProject(id: string, projectId: string | null): void {
    this.db.run('UPDATE documents SET project_id = ? WHERE id = ?', [projectId, id]);
  }

  retrieve(query: string, opts: { documentIds?: string[]; limit?: number } = {}): RetrievedChunk[] {
    const limit = Math.min(Math.max(opts.limit ?? 6, 1), 20);
    const ids = opts.documentIds?.filter((id) => typeof id === 'string' && id.length > 0) ?? [];
    const rows = ids.length
      ? this.db.all<ChunkRow>(
          `SELECT * FROM document_chunks WHERE document_id IN (${ids.map(() => '?').join(',')}) LIMIT 8000`,
          ids,
        )
      : this.db.all<ChunkRow>('SELECT * FROM document_chunks LIMIT 8000');
    return rankChunks(query, rows, limit);
  }

  /** Build a citation-ready context block for the model. */
  buildContext(results: RetrievedChunk[]): string {
    return results
      .map((r) => {
        const name = this.db.get<{ name: string }>('SELECT name FROM documents WHERE id = ?', [r.chunk.documentId])?.name;
        return `[p.${r.chunk.page}] (${name ?? 'document'})\n${r.chunk.text}`;
      })
      .join('\n\n---\n\n');
  }
}
