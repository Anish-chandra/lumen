import { createWorker, type Worker } from 'tesseract.js';
import type { OcrResult } from '../../shared/types';

const LANGUAGE_MAP: Record<string, string> = {
  en: 'eng',
  hi: 'hin',
  es: 'spa',
  fr: 'fra',
  de: 'deu',
  pt: 'por',
  it: 'ita',
  ru: 'rus',
  ar: 'ara',
  zh: 'chi_sim',
  ja: 'jpn',
  ko: 'kor',
};

export function tesseractLanguage(language: string): string {
  return LANGUAGE_MAP[language] ?? 'eng';
}

/**
 * Local OCR. The recognition runs in a Web Worker on this machine; only the
 * language model file is fetched once from the CDN if it is not cached yet.
 */
export async function runOcr(
  image: string,
  options: { language?: string; onProgress?: (progress: number, status: string) => void } = {},
): Promise<OcrResult> {
  const started = performance.now();
  let worker: Worker | null = null;
  try {
    worker = await createWorker(tesseractLanguage(options.language ?? 'en'), 1, {
      logger: (message: { progress?: number; status?: string }) => {
        options.onProgress?.(Math.round((message.progress ?? 0) * 100), message.status ?? 'working');
      },
    });
    const { data } = await worker.recognize(image);
    return {
      text: data.text.trim(),
      confidence: Math.round(data.confidence ?? 0),
      words: data.text.trim() ? data.text.trim().split(/\s+/).filter(Boolean).length : 0,
      durationMs: Math.round(performance.now() - started),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/fetch|network|Failed to load|ENOTFOUND/i.test(message)) {
      throw new Error(
        'OCR could not download its language model. Connect to the internet once to cache it, then OCR works offline.',
      );
    }
    throw new Error(`OCR failed: ${message}`);
  } finally {
    await worker?.terminate().catch(() => undefined);
  }
}
