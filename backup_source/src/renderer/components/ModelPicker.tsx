import { useEffect, useMemo, useState } from 'react';
import { Check, Cpu, Globe2, RefreshCw, Search, Sparkles } from 'lucide-react';
import { PROVIDERS, PROVIDER_MAP } from '../../shared/constants';
import type { ModelInfo, ProviderKind } from '../../shared/types';
import { useApp, isLocalProvider } from '../stores/app';
import { Badge, Button, Input, Modal } from './ui';
import { cx, truncate } from '../lib/format';

export function ModelPicker({ compact = false }: { compact?: boolean }) {
  const provider = useApp((s) => s.provider);
  const model = useApp((s) => s.model);
  const models = useApp((s) => s.models);
  const loadingModels = useApp((s) => s.loadingModels);
  const providers = useApp((s) => s.providers);
  const setProvider = useApp((s) => s.setProvider);
  const setModel = useApp((s) => s.setModel);
  const loadModels = useApp((s) => s.loadModels);
  const setWorkspace = useApp((s) => s.setWorkspace);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const state = providers.find((p) => p.id === provider);
  const list = models[provider] ?? [];
  const filtered = useMemo(
    () => list.filter((m) => `${m.id} ${m.label}`.toLowerCase().includes(query.toLowerCase())),
    [list, query],
  );

  useEffect(() => {
    if (!open) return;
    if ((models[provider] ?? []).length === 0) void loadModels(provider);
  }, [open, provider, models, loadModels]);

  const pick = (id: ProviderKind) => {
    setProvider(id);
    const cached = useApp.getState().models[id] ?? [];
    if (cached.length === 0) void loadModels(id);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          'no-drag focus-ring flex items-center gap-2 rounded-lg border bg-elevated/60 px-2.5 py-1.5 text-left transition hover:bg-elevated',
          compact ? 'max-w-[220px]' : 'max-w-[300px]',
        )}
        aria-label="Choose model"
      >
        <span className={cx('shrink-0 rounded-md p-1', isLocalProvider(provider) ? 'text-success' : 'text-accent')}>
          {isLocalProvider(provider) ? <Cpu size={13} /> : <Globe2 size={13} />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[12px] font-semibold leading-4 text-ink">{truncate(model || 'No model selected', 30)}</span>
          <span className="block truncate text-[10px] leading-3 text-muted">
            {PROVIDER_MAP[provider]?.label ?? provider}
            {isLocalProvider(provider) ? ' · on-device' : ' · cloud'}
          </span>
        </span>
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Choose a model" description="Models are listed from the provider itself. Nothing is guessed." width="max-w-3xl">
        <div className="grid grid-cols-[200px_1fr] gap-4">
          <div className="space-y-1">
            {PROVIDERS.map((def) => {
              const pstate = providers.find((p) => p.id === def.id);
              const disabled = pstate?.enabled === false;
              return (
                <button
                  key={def.id}
                  onClick={() => pick(def.id)}
                  className={cx(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition',
                    provider === def.id ? 'bg-brand/15 text-ink' : 'text-muted hover:bg-elevated hover:text-ink',
                    disabled && 'opacity-50',
                  )}
                >
                  <span className="flex items-center gap-2">
                    {def.locality === 'local' ? <Cpu size={13} /> : <Globe2 size={13} />}
                    {def.label}
                  </span>
                  {provider === def.id ? <Check size={13} className="text-brand" /> : null}
                </button>
              );
            })}
          </div>

          <div className="min-w-0">
            <div className="mb-2 flex items-center gap-2">
              <div className="relative flex-1">
                <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search models"
                  className="h-8 pl-7 text-xs"
                />
              </div>
              <Button size="sm" variant="secondary" onClick={() => void loadModels(provider, true)} loading={loadingModels === provider}>
                <RefreshCw size={13} />
                Refresh
              </Button>
            </div>

            {!state?.enabled ? (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
                This provider is disabled. Enable it in Models.
              </p>
            ) : null}

            <div className="max-h-[320px] space-y-1 overflow-y-auto pr-1">
              {loadingModels === provider && filtered.length === 0 ? (
                <div className="space-y-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="shimmer h-9 rounded-lg" />
                  ))}
                </div>
              ) : filtered.length === 0 ? (
                <div className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted">
                  {list.length === 0 ? (
                    <>
                      No models were returned by {PROVIDER_MAP[provider]?.label}. Check the API key or endpoint in{' '}
                      <button className="text-accent underline" onClick={() => setWorkspace('models')}>
                        Models
                      </button>
                      .
                    </>
                  ) : (
                    'No model matches that search.'
                  )}
                </div>
              ) : (
                filtered.map((m: ModelInfo) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      setModel(m.id);
                      setOpen(false);
                    }}
                    className={cx(
                      'flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition',
                      model === m.id ? 'border-brand/50 bg-brand/10' : 'border-transparent hover:bg-elevated',
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-ink">{m.label}</span>
                      <span className="block truncate text-[10.5px] text-muted">{m.id}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {m.capabilities.includes('vision') ? <Badge tone="brand">vision</Badge> : null}
                      {m.contextLength ? <span className="text-[10px] text-muted">{Math.round(m.contextLength / 1000)}k</span> : null}
                    </span>
                  </button>
                ))
              )}
            </div>

            {provider === 'openai' && !list.length ? (
              <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-5 text-muted">
                <Sparkles size={12} className="mt-0.5 shrink-0" />
                Model lists require a valid API key. You can still type a model name in Models → default model.
              </p>
            ) : null}
          </div>
        </div>
      </Modal>
    </>
  );
}
