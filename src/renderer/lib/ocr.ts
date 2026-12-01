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

/** Maximum width/height for OCR; larger images are downscaled to avoid renderer freeze. */
const MAX_OCR_DIMENSION = 2048;

/** Downsample a data URL to a maximum dimension while preserving aspect ratio. */
async function resizeDataUrl(dataUrl: string, maxDim: number = MAX_OCR_DIMENSION): Promise<string> {
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > height) {
        if (width > maxDim) {
          height = (height * maxDim) / width;
          width = maxDim;
        }
      } else {
        if (height > maxDim) {
          width = (width * maxDim) / height;
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(dataUrl); // fallback to original
    img.src = dataUrl;
  });
}

/**
 * Local OCR. The recognition runs in a Web Worker on this machine; only the
 * language model file is fetched once from the CDN if it is not cached yet.
 */
export async function runOcr(
  image: string,
  options: {
    language?: string;
    onProgress?: (progress: number, status: string, phase?: 'resize' | 'recognize') => void;
    maxDimension?: number;
  } = {},
): Promise<OcrResult> {
  const started = performance.now();
  const maxDim = options.maxDimension ?? MAX_OCR_DIMENSION;
  let worker: Worker | null = null;
  try {
    // If the image is a data URL from a potentially large source, downscale first.
    const processedImage = image.startsWith('data:') && maxDim < MAX_OCR_DIMENSION ? await resizeDataUrl(image, maxDim) : image;
    worker = await createWorker(tesseractLanguage(options.language ?? 'en'), 1, {
      logger: (message: { progress?: number; status?: string }) => {
        options.onProgress?.(Math.round((message.progress ?? 0) * 100), message.status ?? 'working', 'recognize');
      },
    });
    const { data } = await worker.recognize(processedImage);
    const durationMs = Math.round(performance.now() - started);
    return {
      text: data.text.trim(),
      confidence: Math.round(data.confidence ?? 0),
      words: data.text.trim() ? data.text.trim().split(/\s+/).filter(Boolean).length : 0,
      durationMs,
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
