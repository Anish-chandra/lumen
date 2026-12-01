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
  withBackoff,
} from './types';

interface GeminiModels {
  models?: Array<{
    name?: string;
    displayName?: string;
    inputTokenLimit?: number;
    supportedGenerationMethods?: string[];
  }>;
}

export class GeminiAdapter implements ProviderAdapter {
  readonly id = 'gemini' as const;
  readonly locality = 'cloud' as const;
  private readonly baseUrl: string;

  constructor(private readonly config: AdapterConfig) {
    this.baseUrl = normalizeBase(config.baseUrl);
  }

  async retry<T>(fn: () => Promise<T>, config: RetryConfig = {}): Promise<T> {
    return withBackoff(fn, config);
  }

  private key(): string {
    if (!this.config.apiKey) throw new Error('Gemini requires an API key.');
    return this.config.apiKey;
  }

  async stream(req: StreamRequest, onDelta: (text: string) => void, signal: AbortSignal): Promise<StreamOutcome> {
    const system = req.turns
      .filter((t) => t.role === 'system')
      .map((t) => t.content)
      .join('\n\n');
    const contents = req.turns
      .filter((t) => t.role !== 'system')
      .map((turn) => {
        const parts: Array<Record<string, unknown>> = [];
        if (turn.content) parts.push({ text: turn.content });
        for (const image of turn.images ?? []) {
          parts.push({ inlineData: { mimeType: image.mime, data: image.base64 } });
        }
        return { role: turn.role === 'assistant' ? 'model' : 'user', parts };
      });

    const model = req.model.replace(/^models\//, '');
    const res = await withBackoff(
      () => request(
        `${this.baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.key(),
          },
          body: JSON.stringify({
            contents,
            systemInstruction: system ? { parts: [{ text: system }] } : undefined,
            generationConfig: { temperature: req.temperature, maxOutputTokens: req.maxTokens },
          }),
        },
        signal,
        120_000,
      ),
      { maxAttempts: 3, baseDelayMs: 2_000, maxDelayMs: 30_000, jitter: true },
    );

    const usage = { in: null as number | null, out: null as number | null };
    for await (const payload of readSse(res, signal)) {
      let chunk: {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        error?: { message?: string };
      };
      try {
        chunk = JSON.parse(payload);
      } catch {
        continue;
      }
      if (chunk.error?.message) throw new Error(chunk.error.message);
      for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
        if (part.text) onDelta(part.text);
      }
      if (chunk.usageMetadata) {
        usage.in = chunk.usageMetadata.promptTokenCount ?? usage.in;
        usage.out = chunk.usageMetadata.candidatesTokenCount ?? usage.out;
      }
    }
    return { usage };
  }

  async listModels(): Promise<ModelInfo[]> {
    const controller = new AbortController();
    const res = await request(
      `${this.baseUrl}/models?pageSize=200`,
      { headers: { 'x-goog-api-key': this.key() } },
      controller.signal,
      15_000,
    );
    const json = (await res.json()) as GeminiModels;
    return (json.models ?? [])
      .filter((m) => typeof m.name === 'string')
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => {
        const id = m.name!.replace(/^models\//, '');
        return modelInfo('gemini', id, {
          label: m.displayName ?? id,
          contextLength: m.inputTokenLimit ?? null,
        });
      });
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
