import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Cpu, ExternalLink, Globe2, KeyRound, Loader2, RefreshCw, Save, Server, Trash2, XCircle } from 'lucide-react';
import { PROVIDERS, PROVIDER_MAP } from '../../shared/constants';
import type { ModelInfo, ProviderKind, ProviderTestResult } from '../../shared/types';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { Badge, Button, Input, Select, Switch } from '../components/ui';
import { cx, truncate } from '../lib/format';

export function ModelsWorkspace() {
  const toast = useApp((s) => s.toast);
  const providers = useApp((s) => s.providers);
  const refreshProviders = useApp((s) => s.refreshProviders);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const models = useApp((s) => s.models);
  const loadModels = useApp((s) => s.loadModels);
  const loadingModels = useApp((s) => s.loadingModels);

  const [keys, setKeys] = useState<Record<string, string>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState<ProviderKind | null>(null);
  const [results, setResults] = useState<Partial<Record<ProviderKind, ProviderTestResult>>>({});
  const [expanded, setExpanded] = useState<ProviderKind | null>(null);
  const [savingKey, setSavingKey] = useState<ProviderKind | null>(null);

  useEffect(() => {
    void refreshProviders();
  }, [refreshProviders]);

  const stateOf = (id: ProviderKind) => providers.find((p) => p.id === id);

  const test = async (id: ProviderKind) => {
    setTesting(id);
    try {
      const result = await api.providers.test(id);
      setResults((prev) => ({ ...prev, [id]: result }));
      if (result.ok) {
        toast('success', `${PROVIDER_MAP[id].label}: ${result.detail}`);
        await loadModels(id, true);
        setExpanded(id);
      } else {
        toast('error', `${PROVIDER_MAP[id].label}: ${result.detail}`);
      }
      await refreshProviders();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Connection test failed.');
    } finally {
      setTesting(null);
    }
  };

  const saveKey = async (id: ProviderKind) => {
    const key = (keys[id] ?? '').trim();
    if (!key) {
      toast('info', 'Paste the API key first.');
      return;
    }
    setSavingKey(id);
    try {
      await api.providers.saveKey(id, key);
      setKeys((prev) => ({ ...prev, [id]: '' }));
      await refreshProviders();
      toast('success', `${PROVIDER_MAP[id].label} key stored in the OS keyring.`);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not store the key.');
    } finally {
      setSavingKey(null);
    }
  };

  const clearKey = async (id: ProviderKind) => {
    try {
      await api.providers.clearKey(id);
      await refreshProviders();
      setResults((prev) => ({ ...prev, [id]: undefined }));
      toast('success', 'Key removed.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not remove the key.');
    }
  };

  const saveUrl = async (id: ProviderKind) => {
    const value = (urls[id] ?? stateOf(id)?.baseUrl ?? '').trim();
    try {
      await api.providers.setBaseUrl(id, value);
      await refreshProviders();
      toast('success', 'Endpoint saved.');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'That endpoint is not valid.');
    }
  };

  const enabledModels = useMemo(() => {
    const list: ModelInfo[] = [];
    for (const provider of providers) {
      if (!provider.enabled) continue;
      for (const model of models[provider.id] ?? []) list.push(model);
    }
    return list;
  }, [providers, models]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-5 px-6 py-6">
        <header>
          <h1 className="text-lg font-semibold tracking-tight">Models and providers</h1>
          <p className="mt-1 text-xs leading-5 text-muted">
            Keys are encrypted with the operating system keyring (DPAPI on Windows, Keychain on macOS) and never reach the
            renderer or the database. Model lists come from each provider's own API.
          </p>
        </header>

        <section className="panel p-4">
          <h2 className="text-sm font-semibold">Defaults</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Default provider</label>
              <Select
                value={settings.defaultProvider}
                onChange={(e) => void updateSettings({ defaultProvider: e.target.value as ProviderKind })}
              >
                {PROVIDERS.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="label">Default model</label>
              <div className="flex gap-2">
                <Input
                  value={settings.defaultModel}
                  onChange={(e) => void updateSettings({ defaultModel: e.target.value })}
                  placeholder="e.g. gpt-4o-mini"
                />
                <Button
                  variant="secondary"
                  onClick={() => void loadModels(settings.defaultProvider, true)}
                  loading={loadingModels === settings.defaultProvider}
                  title="Load model list"
                >
                  <RefreshCw size={13} />
                </Button>
              </div>
            </div>
          </div>
          <div className="mt-3">
            <label className="label">Temperature ({settings.temperature.toFixed(2)})</label>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={settings.temperature}
              onChange={(e) => void updateSettings({ temperature: Number(e.target.value) })}
              className="w-full accent-[rgb(var(--brand))]"
            />
            <p className="mt-1 text-[10.5px] text-muted">Lower is more deterministic. Applies to new requests only.</p>
          </div>
          {enabledModels.length > 0 ? (
            <p className="mt-2 text-[10.5px] text-muted">
              {enabledModels.length} models discovered across enabled providers.
            </p>
          ) : null}
        </section>

        <div className="space-y-3">
          {PROVIDERS.map((def) => {
            const state = stateOf(def.id);
            const result = results[def.id];
            const list = models[def.id] ?? [];
            const open = expanded === def.id;
            return (
              <section key={def.id} className="panel overflow-hidden">
                <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className={cx('rounded-lg border p-1.5', def.locality === 'local' ? 'text-success' : 'text-accent')}>
                    {def.locality === 'local' ? <Cpu size={15} /> : <Globe2 size={15} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-[13px] font-semibold">{def.label}</h3>
                      <Badge tone={def.locality === 'local' ? 'success' : 'neutral'}>{def.locality === 'local' ? 'on-device' : 'cloud'}</Badge>
                      {state?.hasKey ? <Badge tone="brand">key stored</Badge> : null}
                      {def.requiresKey && !state?.hasKey ? <Badge tone="warn">needs key</Badge> : null}
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted">{def.blurb}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void test(def.id)}
                      loading={testing === def.id}
                      disabled={state?.enabled === false}
                    >
                      {result?.ok === true ? <CheckCircle2 size={12} className="text-success" /> : null}
                      {result?.ok === false ? <XCircle size={12} className="text-danger" /> : null}
                      Test
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setExpanded(open ? null : def.id)}>
                      {open ? 'Hide' : 'Configure'}
                    </Button>
                    <button
                      onClick={async () => {
                        await api.providers.setEnabled(def.id, !(state?.enabled ?? true));
                        await refreshProviders();
                      }}
                      className="text-[11px] text-muted hover:text-ink"
                    >
                      {state?.enabled === false ? 'Enable' : 'Disable'}
                    </button>
                  </div>
                </div>

                {result ? (
                  <div
                    className={cx(
                      'mx-4 mb-2 rounded-lg border px-2.5 py-1.5 text-[11px]',
                      result.ok ? 'border-success/30 bg-success/10 text-success' : 'border-danger/30 bg-danger/10 text-danger',
                    )}
                  >
                    {result.detail} <span className="text-muted">({result.latencyMs} ms)</span>
                  </div>
                ) : null}

                {open ? (
                  <div className="space-y-3 border-t px-4 py-3">
                    <div>
                      <label className="label">
                        <Server size={10} className="mr-1 inline" /> Endpoint
                      </label>
                      <div className="flex gap-2">
                        <Input
                          value={urls[def.id] ?? state?.baseUrl ?? def.defaultBaseUrl}
                          onChange={(e) => setUrls((prev) => ({ ...prev, [def.id]: e.target.value }))}
                          disabled={!def.editableBaseUrl}
                          spellCheck={false}
                          className="font-mono text-[11.5px]"
                        />
                        <Button variant="secondary" onClick={() => void saveUrl(def.id)} disabled={!def.editableBaseUrl}>
                          <Save size={12} /> Save
                        </Button>
                      </div>
                      <p className="mt-1 text-[10.5px] text-muted">
                        {def.locality === 'local'
                          ? 'Only http(s) endpoints are accepted. Requests stay on your network.'
                          : 'Requests go to this host over HTTPS. Use the default unless you proxy the API.'}
                      </p>
                    </div>

                    <div>
                      <label className="label">
                        <KeyRound size={10} className="mr-1 inline" /> API key
                      </label>
                      <div className="flex gap-2">
                        <Input
                          type="password"
                          value={keys[def.id] ?? ''}
                          onChange={(e) => setKeys((prev) => ({ ...prev, [def.id]: e.target.value }))}
                          placeholder={state?.hasKey ? '•••••••• stored — paste a new key to replace' : def.requiresKey ? 'Paste key' : 'Optional'}
                          autoComplete="off"
                          spellCheck={false}
                        />
                        <Button variant="secondary" onClick={() => void saveKey(def.id)} loading={savingKey === def.id}>
                          Save
                        </Button>
                        {state?.hasKey ? (
                          <Button variant="ghost" onClick={() => void clearKey(def.id)} aria-label="Remove key">
                            <Trash2 size={13} />
                          </Button>
                        ) : null}
                      </div>
                      <a
                        href={def.docsUrl}
                        onClick={(e) => {
                          e.preventDefault();
                          void api.app.openExternal(def.docsUrl);
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[10.5px] text-accent hover:underline"
                      >
                        <ExternalLink size={10} /> Where to get a key
                      </a>
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <label className="label mb-0">Available models</label>
                        <Button size="sm" variant="ghost" onClick={() => void loadModels(def.id, true)} loading={loadingModels === def.id}>
                          <RefreshCw size={11} /> Refresh
                        </Button>
                      </div>
                      {list.length === 0 ? (
                        <p className="mt-1 rounded-lg border border-dashed px-2.5 py-2 text-[11px] text-muted">
                          {loadingModels === def.id ? (
                            <span className="flex items-center gap-1.5">
                              <Loader2 size={11} className="animate-spin" /> Asking {def.label}…
                            </span>
                          ) : (
                            'No models loaded yet. Test the connection or press Refresh.'
                          )}
                        </p>
                      ) : (
                        <div className="mt-1 grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
                          {list.map((model) => (
                            <button
                              key={model.id}
                              onClick={() => void updateSettings({ defaultProvider: def.id, defaultModel: model.id })}
                              className="flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left transition hover:border-brand/40"
                              title={`Use ${model.id} by default`}
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-[11px] text-ink">{truncate(model.label, 34)}</span>
                                <span className="block truncate text-[9.5px] text-muted">{model.id}</span>
                              </span>
                              {model.capabilities.includes('vision') ? <Badge tone="brand">vision</Badge> : null}
                              {model.capabilities.includes('tools') ? <Badge tone="brand">tools</Badge> : null}
                              {model.capabilities.includes('reasoning') ? <Badge tone="brand">reasoning</Badge> : null}
                              {model.contextLength != null ? (
                                <span className="text-[9px] text-muted">
                                  ctx:{model.contextLength}
                                </span>
                              ) : null}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <Switch
                      checked={state?.enabled ?? true}
                      onChange={async (value) => {
                        await api.providers.setEnabled(def.id, value);
                        await refreshProviders();
                      }}
                      label="Show this provider in the model picker"
                      description="Disabled providers are hidden and their requests are rejected."
                    />
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
