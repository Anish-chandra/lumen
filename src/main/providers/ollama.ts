import type { ModelInfo, ProviderTestResult } from '../../shared/types';
import {
  modelInfo,
  normalizeBase,
  readLines,
  request,
  type AdapterConfig,
  type ProviderAdapter,
  type RetryConfig,
  type StreamOutcome,
  type StreamRequest,
  withBackoff,
} from './types';

interface TagsResponse {
  models?: Array<{ name?: string; model?: string; details?: { parameter_size?: string; family?: string } }>;
}

export class OllamaAdapter implements ProviderAdapter {
  readonly id = 'ollama' as const;
  readonly locality = 'local' as const;
  private readonly baseUrl: string;

  constructor(private readonly config: AdapterConfig) {
    this.baseUrl = normalizeBase(config.baseUrl);
  }

  async retry<T>(fn: () => Promise<T>, config: RetryConfig = {}): Promise<T> {
    return withBackoff(fn, config);
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    // Ollama ignores the key, but some reverse proxies require one.
    if (this.config.apiKey) headers.Authorization = `Bearer ${this.config.apiKey}`;
    return headers;
  }

  async stream(req: StreamRequest, onDelta: (text: string) => void, signal: AbortSignal): Promise<StreamOutcome> {
    const res = await withBackoff(
      () => request(
        `${this.baseUrl}/api/chat`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({
            model: req.model,
            messages: req.turns.map((turn) => ({
              role: turn.role,
              content: turn.content,
              images: turn.images?.map((i) => i.base64),
            })),
            stream: true,
            options: { temperature: req.temperature },
          }),
        },
        signal,
        300_000,
      ),
      { maxAttempts: 3, baseDelayMs: 2_000, maxDelayMs: 60_000, jitter: true },
    );

    const usage = { in: null as number | null, out: null as number | null };
    for await (const line of readLines(res, signal)) {
      let chunk: {
        message?: { content?: string };
        done?: boolean;
        prompt_eval_count?: number;
        eval_count?: number;
        error?: string;
      };
      try {
        chunk = JSON.parse(line);
      } catch {
        continue;
      }
      if (chunk.error) throw new Error(chunk.error);
      if (chunk.message?.content) onDelta(chunk.message.content);
      if (chunk.done) {
        usage.in = chunk.prompt_eval_count ?? usage.in;
        usage.out = chunk.eval_count ?? usage.out;
      }
    }
    return { usage };
  }

  async listModels(): Promise<ModelInfo[]> {
    const controller = new AbortController();
    const res = await request(`${this.baseUrl}/api/tags`, { headers: this.headers() }, controller.signal, 8_000);
    const json = (await res.json()) as TagsResponse;
    return (json.models ?? [])
      .map((m) => {
        const id = m.name ?? m.model;
        if (!id) return null;
        // Ollama does not declare vision support per model in /api/tags; leave it unknown.
        return modelInfo('ollama', id, { label: id });
      })
      .filter((m): m is ModelInfo => m !== null);
  }

  async test(): Promise<ProviderTestResult> {
    const started = Date.now();
    try {
      const models = await this.listModels();
      return {
        ok: true,
        latencyMs: Date.now() - started,
        detail:
          models.length > 0
            ? `Connected to Ollama. ${models.length} local model${models.length === 1 ? '' : 's'} installed.`
            : 'Connected to Ollama, but no models are installed yet. Run `ollama pull <model>`.',
        models,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connection failed.';
      return {
        ok: false,
        latencyMs: Date.now() - started,
        detail: message.includes('Could not reach')
          ? `Ollama is not answering at ${this.baseUrl}. Start it with \`ollama serve\`, then test again.`
          : message,
      };
    }
  }
}
