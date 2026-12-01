import type { ModelInfo, ProviderKind, ProviderTestResult } from '../../shared/types';
import {
  modelInfo,
  normalizeBase,
  ProviderError,
  readSse,
  request,
  type AdapterConfig,
  type ProviderAdapter,
  type RetryConfig,
  type StreamOutcome,
  type StreamRequest,
  withBackoff,
} from './types';

type WireContent =
  | string
  | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;

interface WireMessage {
  role: 'system' | 'user' | 'assistant';
  content: WireContent;
}

interface ModelsResponse {
  data?: Array<{
    id?: string;
    name?: string;
    context_length?: number;
    architecture?: { input_modalities?: string[]; modality?: string };
  }>;
}

/**
 * Works with OpenAI, Groq, DeepSeek, OpenRouter, LM Studio, vLLM, llama.cpp
 * server and any other endpoint that implements /chat/completions.
 */
export class OpenAiCompatibleAdapter implements ProviderAdapter {
  readonly locality: 'cloud' | 'local';
  private readonly baseUrl: string;

  constructor(
    readonly id: ProviderKind,
    private readonly config: AdapterConfig,
    locality: 'cloud' | 'local',
  ) {
    this.baseUrl = normalizeBase(config.baseUrl);
    this.locality = locality;
  }

  async retry<T>(fn: () => Promise<T>, config: RetryConfig = {}): Promise<T> {
    return withBackoff(fn, config);
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(this.config.headers ?? {}),
    };
    if (this.config.apiKey) headers.Authorization = `Bearer ${this.config.apiKey}`;
    return headers;
  }

  private buildMessages(req: StreamRequest): WireMessage[] {
    return req.turns.map((turn) => {
      if (turn.role === 'user' && turn.images && turn.images.length > 0) {
        const parts: Exclude<WireContent, string> = [{ type: 'text', text: turn.content }];
        for (const image of turn.images) {
          parts.push({ type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } });
        }
        return { role: turn.role, content: parts };
      }
      return { role: turn.role, content: turn.content };
    });
  }

  async stream(req: StreamRequest, onDelta: (text: string) => void, signal: AbortSignal): Promise<StreamOutcome> {
    const res = await withBackoff(
      () => request(
        `${this.baseUrl}/chat/completions`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({
            model: req.model,
            messages: this.buildMessages(req),
            temperature: req.temperature,
            max_tokens: req.maxTokens ?? undefined,
            stream: true,
            stream_options: { include_usage: true },
          }),
        },
        signal,
        120_000,
      ),
      { maxAttempts: 3, baseDelayMs: 2_000, maxDelayMs: 30_000, jitter: true },
    );

    const usage = { in: null as number | null, out: null as number | null };
    for await (const payload of readSse(res, signal)) {
      if (payload === '[DONE]') break;
      let chunk: {
        choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
        error?: { message?: string };
      };
      try {
        chunk = JSON.parse(payload);
      } catch {
        continue;
      }
      if (chunk.error?.message) throw new ProviderError(chunk.error.message);
      const text = chunk.choices?.[0]?.delta?.content;
      if (text) onDelta(text);
      if (chunk.usage) {
        usage.in = chunk.usage.prompt_tokens ?? usage.in;
        usage.out = chunk.usage.completion_tokens ?? usage.out;
      }
    }
    return { usage };
  }

  async listModels(): Promise<ModelInfo[]> {
    const controller = new AbortController();
    const res = await request(`${this.baseUrl}/models`, { headers: this.headers() }, controller.signal, 15_000);
    const json = (await res.json()) as ModelsResponse;
    const rows = Array.isArray(json.data) ? json.data : [];
    return rows
      .map((row) => {
        const id = row.id ?? row.name;
        if (!id) return null;
        const modalities = row.architecture?.input_modalities;
        const reported = Array.isArray(modalities);
        const capabilities = reported && modalities!.includes('image') ? (['vision'] as const) : [];
        return modelInfo(this.id, id, {
          label: id,
          contextLength: row.context_length ?? null,
          capabilities: [...capabilities],
          reported,
        });
      })
      .filter((m): m is ModelInfo => m !== null)
      .sort((a, b) => a.id.localeCompare(b.id));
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
