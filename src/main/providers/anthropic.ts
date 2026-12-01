import type { ModelInfo, ProviderTestResult } from '../../shared/types';
import {
  modelInfo,
  normalizeBase,
  readSse,
  request,
  type AdapterConfig,
  type ProviderAdapter,
  type RetryConfig,
  type StreamOutcome,
  type StreamRequest,
  type ProviderError,
  withBackoff,
} from './types';

const API_VERSION = '2023-06-01';

export class AnthropicAdapter implements ProviderAdapter {
  readonly id = 'anthropic' as const;
  readonly locality = 'cloud' as const;
  private readonly baseUrl: string;

  constructor(private readonly config: AdapterConfig) {
    this.baseUrl = normalizeBase(config.baseUrl);
  }

  async retry<T>(fn: () => Promise<T>, config: RetryConfig = {}): Promise<T> {
    return withBackoff(fn, config);
  }

  private headers(): Record<string, string> {
    if (!this.config.apiKey) throw new Error('Anthropic requires an API key.');
    return {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'x-api-key': this.config.apiKey,
      'anthropic-version': API_VERSION,
    };
  }

  async stream(req: StreamRequest, onDelta: (text: string) => void, signal: AbortSignal): Promise<StreamOutcome> {
    const system = req.turns
      .filter((t) => t.role === 'system')
      .map((t) => t.content)
      .join('\n\n');
    const messages = req.turns
      .filter((t) => t.role !== 'system')
      .map((turn) => {
        const content: Array<Record<string, unknown>> = [];
        if (turn.content) content.push({ type: 'text', text: turn.content });
        for (const image of turn.images ?? []) {
          content.push({
            type: 'image',
            source: { type: 'base64', media_type: image.mime, data: image.base64 },
          });
        }
        return { role: turn.role === 'assistant' ? 'assistant' : 'user', content };
      });

    const res = await withBackoff(
      () => request(
        `${this.baseUrl}/v1/messages`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({
            model: req.model,
            max_tokens: req.maxTokens ?? 4096,
            temperature: req.temperature,
            system: system || undefined,
            messages,
            stream: true,
          }),
        },
        signal,
        120_000,
      ),
      { maxAttempts: 3, baseDelayMs: 2_000, maxDelayMs: 30_000, jitter: true },
    );

    const usage = { in: null as number | null, out: null as number | null };
    for await (const payload of readSse(res, signal)) {
      let event: {
        type?: string;
        delta?: { type?: string; text?: string };
        message?: { usage?: { input_tokens?: number; output_tokens?: number } };
        usage?: { input_tokens?: number; output_tokens?: number };
        error?: { message?: string };
      };
      try {
        event = JSON.parse(payload);
      } catch {
        continue;
      }
      if (event.type === 'error') throw new Error(event.error?.message ?? 'Anthropic returned an error.');
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) {
        onDelta(event.delta.text);
      }
      const u = event.usage ?? event.message?.usage;
      if (u) {
        usage.in = u.input_tokens ?? usage.in;
        usage.out = u.output_tokens ?? usage.out;
      }
    }
    return { usage };
  }

  async listModels(): Promise<ModelInfo[]> {
    const controller = new AbortController();
    const res = await request(
      `${this.baseUrl}/v1/models?limit=100`,
      { headers: this.headers() },
      controller.signal,
      15_000,
    );
    const json = (await res.json()) as {
      data?: Array<{ id?: string; display_name?: string }>;
    };
    return (json.data ?? [])
      .filter((m): m is { id: string; display_name?: string } => typeof m.id === 'string')
      .map((m) => modelInfo('anthropic', m.id, { label: m.display_name ?? m.id }));
  }

  async test(): Promise<ProviderTestResult> {
    const started = Date.now();
    try {
      const models = await this.listModels();
      return {
        ok: true,
        latencyMs: Date.now() - started,
        detail: `Connected. ${models.length} model${models.length === 1 ? '' : 's'} available.`,
        models,
      };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        detail: error instanceof Error ? error.message : 'Connection failed.',
      };
    }
  }
}
