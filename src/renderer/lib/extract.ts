import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth/mammoth.browser';
import { fileExtension } from './format';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface ExtractedDocument {
  name: string;
  mime: string;
  size: number;
  pages: string[];
}

const MAX_PDF_PAGES = 400;

export class UnsupportedFileError extends Error {}

export function isSupportedDocument(name: string): boolean {
  return ['pdf', 'txt', 'md', 'markdown', 'csv', 'docx', 'json', 'log', 'html', 'htm'].includes(fileExtension(name));
}

export function isImage(name: string, mime: string): boolean {
  return mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(fileExtension(name));
}

async function extractPdf(file: File): Promise<string[]> {
  const buffer = await file.arrayBuffer();
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const doc = await task.promise;
  const pages: string[] = [];
  const total = Math.min(doc.numPages, MAX_PDF_PAGES);
  for (let index = 1; index <= total; index += 1) {
    const page = await doc.getPage(index);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items) {
      if ('str' in item) {
        text += item.str;
        if (item.hasEOL) text += '\n';
        else if (!item.str.endsWith(' ')) text += ' ';
      }
    }
    pages.push(text.replace(/[ \t]+\n/g, '\n').trim());
    page.cleanup();
  }
  const totalPages = doc.numPages;
  await task.destroy();
  if (totalPages > MAX_PDF_PAGES) {
    pages.push(`\n[Only the first ${MAX_PDF_PAGES} of ${totalPages} pages were extracted.]`);
  }
  return pages;
}

async function extractDocx(file: File): Promise<string[]> {
  const buffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer: buffer });
  const text = result.value.trim();
  if (!text) throw new UnsupportedFileError('This DOCX contains no extractable text (it may be scanned images).');
  // Split into ~4k character sections so citations point at a meaningful part.
  const sections: string[] = [];
  const paragraphs = text.split(/\n{2,}/);
  let current = '';
  for (const paragraph of paragraphs) {
    if ((current + paragraph).length > 4000 && current) {
      sections.push(current.trim());
      current = '';
    }
    current += `${paragraph}\n\n`;
  }
  if (current.trim()) sections.push(current.trim());
  return sections.length ? sections : [text];
}

function extractCsv(text: string): string[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const header = lines[0] ?? '';
  const columns = header.split(',').length;
  const rowsPerPage = 120;
  const pages: string[] = [];
  for (let i = 0; i < lines.length; i += rowsPerPage) {
    const slice = lines.slice(i, i + rowsPerPage);
    pages.push(`Columns: ${columns}\n\n${slice.join('\n')}`);
  }
  return pages;
}

export async function extractDocument(file: File, ocr?: (file: File) => Promise<string>): Promise<ExtractedDocument> {
  const ext = fileExtension(file.name);
  const base = { name: file.name, mime: file.type || `application/${ext}`, size: file.size };

  if (ext === 'pdf' || file.type === 'application/pdf') {
    return { ...base, pages: await extractPdf(file) };
  }
  if (ext === 'docx') {
    return { ...base, pages: await extractDocx(file) };
  }
  if (isImage(file.name, file.type)) {
    if (!ocr) throw new UnsupportedFileError('Image import needs OCR, which is not available right now.');
    const text = await ocr(file);
    if (!text.trim()) throw new UnsupportedFileError('No text was recognised in this image.');
    return { ...base, pages: [text] };
  }
  if (ext === 'doc') {
    throw new UnsupportedFileError('Legacy .doc files are not supported. Save as .docx or PDF first.');
  }
  if (!isSupportedDocument(file.name)) {
    throw new UnsupportedFileError(`.${ext || 'file'} is not a supported document type.`);
  }
  const text = await file.text();
  if (!text.trim()) throw new UnsupportedFileError('This file is empty.');
  if (ext === 'csv') return { ...base, pages: extractCsv(text) };
  if (ext === 'html' || ext === 'htm') {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    doc.querySelectorAll('script,style,noscript').forEach((node) => node.remove());
    return { ...base, pages: [(doc.body?.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()] };
  }
  // Plain text-ish formats: split on very long files so retrieval stays useful.
  if (text.length > 12_000) {
    const pages: string[] = [];
    for (let i = 0; i < text.length; i += 10_000) pages.push(text.slice(i, i + 10_000));
    return { ...base, pages };
  }
  return { ...base, pages: [text] };
}

export function readImage(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read this image.'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const image = new Image();
      image.onload = () => resolve({ dataUrl, width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error('This image could not be decoded.'));
      image.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
