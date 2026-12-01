import type { Capability, ModelInfo, ProviderKind, ProviderTestResult } from '../../shared/types';

export interface ImagePart {
  mime: string;
  /** Raw base64 (no data: prefix). */
  base64: string;
}

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: ImagePart[];
}

export interface StreamRequest {
  model: string;
  turns: ChatTurn[];
  temperature: number;
  maxTokens?: number;
}

export interface StreamOutcome {
  usage: { in: number | null; out: number | null };
}

export interface AdapterConfig {
  baseUrl: string;
  apiKey: string | null;
  /** Extra headers, e.g. OpenRouter attribution. */
  headers?: Record<string, string>;
}

export interface RetryConfig {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitter?: boolean;
}

export interface ProviderAdapter {
  readonly id: ProviderKind;
  readonly locality: 'cloud' | 'local';
  listModels(): Promise<ModelInfo[]>;
  stream(req: StreamRequest, onDelta: (text: string) => void, signal: AbortSignal): Promise<StreamOutcome>;
  test(): Promise<ProviderTestResult>;
  /** Retry a potentially-retryable error with exponential backoff + jitter. */
  retry<T>(fn: () => Promise<T>, config?: RetryConfig): Promise<T>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export function normalizeBase(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ProviderError(`"${url}" is not a valid URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ProviderError('Only http and https endpoints are supported.');
  }
  return url.replace(/\/+$/, '');
}

export function modelInfo(
  provider: ProviderKind,
  id: string,
  opts: { label?: string; contextLength?: number | null; capabilities?: Capability[]; reported?: boolean } = {},
): ModelInfo {
  return {
    id,
    label: opts.label ?? id,
    provider,
    capabilities: opts.capabilities ?? [],
    contextLength: opts.contextLength ?? null,
    capabilitySource: opts.reported ? 'reported' : 'unknown',
  };
}

/** Fetch with a hard timeout and uniform error normalisation. */
export async function request(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  timeoutMs = 30_000,
): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = AbortSignal.any([signal, timeout]);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: combined });
  } catch (error) {
    if (signal.aborted) throw new ProviderError('Request cancelled.', null, false);
    const err = error as Error;
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw new ProviderError(`The endpoint did not respond within ${Math.round(timeoutMs / 1000)}s.`, null, true);
    }
    throw new ProviderError(
      `Could not reach ${new URL(url).host}. Check the endpoint URL, that the service is running, and your network.`,
      null,
      true,
    );
  }
  if (!res.ok) {
    const body = await safeBody(res);
    throw new ProviderError(describeHttp(res.status, body), res.status, res.status === 429 || res.status >= 500);
  }
  return res;
}

async function safeBody(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 1200);
  } catch {
    return '';
  }
}

function describeHttp(status: number, body: string): string {
  let detail = body.trim();
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === 'string') detail = parsed.error;
    else if (parsed.error?.message) detail = parsed.error.message;
    else if (parsed.message) detail = parsed.message;
  } catch {
    /* body was not JSON */
  }
  const suffix = detail ? ` — ${detail.slice(0, 400)}` : '';
  switch (status) {
    case 401:
    case 403:
      return `Authentication failed (HTTP ${status}). Check the API key for this provider.${suffix}`;
    case 404:
      return `Endpoint or model not found (HTTP 404).${suffix}`;
    case 429:
      return `Rate limited (HTTP 429). Wait a moment or switch provider.${suffix}`;
    default:
      return `Provider returned HTTP ${status}.${suffix}`;
  }
}

/** Retry a potentially-retryable error with exponential backoff + jitter. */
export async function withBackoff<T>(fn: () => Promise<T>, config: RetryConfig = {}): Promise<T> {
  const { maxAttempts = 4, baseDelayMs = 1_000, maxDelayMs = 30_000, jitter = true } = config;
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;
      const status = (error as { status?: number })?.status;
      // Do not retry permanent errors (401, 403, 404) unless explicitly configured
      if (status && [401, 403, 404].includes(status)) {
        throw error;
      }
      const delayMs = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
      const jitterMs = jitter ? Math.random() * delayMs * 0.1 : 0;
      const sleepMs = delayMs + jitterMs;
      await new Promise<void>((resolve) => setTimeout(resolve, sleepMs));
    }
  }
  throw lastError ?? new Error('Request failed after max attempts.');
}

/** Split a streaming body into SSE `data:` payloads. */
export async function* readSse(res: Response, signal: AbortSignal): AsyncGenerator<string> {
  const reader = res.body?.getReader();
  if (!reader) throw new ProviderError('The provider returned an empty stream.');
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      if (signal.aborted) throw new ProviderError('Request cancelled.');
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (payload) yield payload;
        }
        index = buffer.indexOf('\n');
      }
    }
    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      const payload = tail.slice(5).trim();
      if (payload) yield payload;
    }
  } finally {
    reader.releaseLock();
    try {
      await reader.cancel();
    } catch {
      /* stream already closed */
    }
  }
}

export async function* readLines(res: Response, signal: AbortSignal): AsyncGenerator<string> {
  const reader = res.body?.getReader();
  if (!reader) throw new ProviderError('The provider returned an empty stream.');
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      if (signal.aborted) throw new ProviderError('Request cancelled.');
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (line) yield line;
        index = buffer.indexOf('\n');
      }
    }
    if (buffer.trim()) yield buffer.trim();
  } finally {
    reader.releaseLock();
    try {
      await reader.cancel();
    } catch {
      /* already closed */
    }
  }
}
