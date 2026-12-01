import { PROVIDER_MAP } from '../../shared/constants';
import { useApp } from '../stores/app';

export interface CompletionOptions {
  system?: string;
  prompt: string;
  images?: Array<{ mime: string; base64: string }>;
  maxTokens?: number;
  temperature?: number;
}

/**
 * True when a provider and model are selected *and* the provider can actually
 * be called: enabled, plus an API key when the provider requires one. Local
 * providers (Ollama, LM Studio) never require a key.
 */
export function modelReady(): boolean {
  const { provider, model, providers } = useApp.getState();
  const state = providers.find((p) => p.id === provider);
  const def = PROVIDER_MAP[provider];
  if (!model || !def) return false;
  if (state && !state.enabled) return false;
  if (def.requiresKey && !state?.hasKey) return false;
  return true;
}

/** Human-readable reason the current target is not usable, or null if ready. */
export function notReadyReason(): string | null {
  const { provider, model, providers } = useApp.getState();
  const state = providers.find((p) => p.id === provider);
  const def = PROVIDER_MAP[provider];
  if (!def) return 'Choose a provider in Models.';
  if (state && !state.enabled) return `${def.label} is disabled in Models.`;
  if (def.requiresKey && !state?.hasKey) return `Add an API key for ${def.label} in Models.`;
  if (!model) return 'Choose a model in the model picker.';
  return null;
}

export function currentTarget(): { provider: ReturnType<typeof useApp.getState>['provider']; model: string } {
  const { provider, model } = useApp.getState();
  return { provider, model };
}

/**
 * One-shot completion for workspace tools. Errors bubble up so callers can show
 * the provider's actual message instead of a generic failure.
 */
export async function complete(options: CompletionOptions): Promise<string> {
  const { provider, model } = currentTarget();
  if (!model) throw new Error('Choose a model in the model picker first.');
  const result = await window.lumen.ai.complete({
    provider,
    model,
    system: options.system ?? null,
    prompt: options.prompt,
    images: options.images,
    maxTokens: options.maxTokens,
    temperature: options.temperature,
  });
  return result.text;
}

export function dataUrlToBase64(dataUrl: string): { mime: string; base64: string } {
  const [meta, base64] = dataUrl.split(',', 2);
  const mime = /data:([^;]+)/.exec(meta ?? '')?.[1] ?? 'image/png';
  return { mime, base64: base64 ?? '' };
}

export const TOOL_SYSTEM =
  'You are Lumen, an AI assistant inside a desktop app. Be precise, structured and concise. ' +
  'Use Markdown. Never invent facts about the user or their files.';
