import type { ModelInfo, ProviderKind, ProviderState, ProviderTestResult } from '../../shared/types';
import { PROVIDERS, PROVIDER_MAP } from '../../shared/constants';
import type { SecretStore } from '../secrets';
import type { SettingsStore } from '../settings';
import { AnthropicAdapter } from './anthropic';
import { GeminiAdapter } from './gemini';
import { OllamaAdapter } from './ollama';
import { OpenAiCompatibleAdapter } from './openai-compatible';
import { ProviderError, type AdapterConfig, type ProviderAdapter, withBackoff, RetryConfig } from './types';

const CLOUD_IDS: ProviderKind[] = ['openai', 'anthropic', 'gemini', 'groq', 'deepseek', 'openrouter'];

export function createAdapter(kind: ProviderKind, config: AdapterConfig): ProviderAdapter {
  switch (kind) {
    case 'anthropic':
      return new AnthropicAdapter(config);
    case 'gemini':
      return new GeminiAdapter(config);
    case 'ollama':
      return new OllamaAdapter(config);
    case 'openai':
    case 'groq':
    case 'deepseek':
    case 'openrouter':
    case 'lmstudio':
    case 'custom': {
      const locality = CLOUD_IDS.includes(kind) ? 'cloud' : 'local';
      const headers =
        kind === 'openrouter'
          ? { 'HTTP-Referer': 'https://lumen.local', 'X-Title': 'Lumen Desktop' }
          : undefined;
      return new OpenAiCompatibleAdapter(kind, { ...config, headers }, locality);
    }
    default:
      throw new ProviderError(`Unknown provider "${kind as string}".`);
  }
}

/** Thin service that resolves credentials + endpoints and caches model lists. */
export class ProviderService {
  private readonly modelCache = new Map<ProviderKind, { at: number; models: ModelInfo[] }>();

  constructor(
    private readonly secrets: SecretStore,
    private readonly settings: SettingsStore,
  ) {}

  adapter(kind: ProviderKind): ProviderAdapter {
    const def = PROVIDER_MAP[kind];
    if (!def) throw new ProviderError(`Unknown provider "${kind as string}".`);
    const config = this.settings.providerConfig(kind);
    const apiKey = def.requiresKey || this.secrets.has(kind) ? this.secrets.get(kind) : null;
    if (def.requiresKey && !apiKey) {
      throw new ProviderError(`${def.label} needs an API key. Add one in Models → ${def.label}.`);
    }
    return createAdapter(kind, { baseUrl: config.baseUrl, apiKey });
  }

  states(): ProviderState[] {
    return PROVIDERS.map((def) => {
      const config = this.settings.providerConfig(def.id);
      return {
        id: def.id,
        enabled: config.enabled,
        baseUrl: config.baseUrl,
        hasKey: this.secrets.has(def.id),
        lastOkAt: null,
        lastError: null,
      };
    });
  }

  setKey(kind: ProviderKind, key: string): void {
    if (!PROVIDER_MAP[kind]) throw new ProviderError('Unknown provider.');
    this.secrets.set(kind, key);
    this.modelCache.delete(kind);
  }

  clearKey(kind: ProviderKind): void {
    this.secrets.delete(kind);
    this.modelCache.delete(kind);
  }

  async models(kind: ProviderKind, refresh = false): Promise<ModelInfo[]> {
    const cached = this.modelCache.get(kind);
    if (!refresh && cached && Date.now() - cached.at < 5 * 60_000) return cached.models;
    const models = await withBackoff(
      () => this.adapter(kind).listModels(),
      { maxAttempts: 3, baseDelayMs: 2_000, maxDelayMs: 30_000, jitter: true },
    );
    this.modelCache.set(kind, { at: Date.now(), models });
    return models;
  }

  async test(kind: ProviderKind): Promise<ProviderTestResult> {
    const result = await withBackoff(
      () => this.adapter(kind).test(),
      { maxAttempts: 2, baseDelayMs: 1_000, maxDelayMs: 15_000, jitter: true },
    );
    if (result.ok && result.models) {
      this.modelCache.set(kind, { at: Date.now(), models: result.models });
    }
    return result;
  }
}
