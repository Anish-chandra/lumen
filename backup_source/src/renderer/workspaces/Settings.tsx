import { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, Keyboard, RotateCcw, Server, ShieldCheck, Zap } from 'lucide-react';
import type { ProviderKind, ShortcutAction, ShortcutBinding } from '../../shared/types';
import { ACCENTS, DEFAULT_SHORTCUTS, PROVIDERS } from '../../shared/constants';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { Badge, Button, Input, Section, Select, Switch } from '../components/ui';
import { cx } from '../lib/format';
import { formatAccelerator, isGlobalAction } from '../lib/shortcuts';

const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  newChat: 'New chat',
  toggleWindow: 'Show / hide window',
  focusInput: 'Focus chat input',
  openNotes: 'Open notes',
  openSettings: 'Open settings',
  captureScreen: 'Capture screen',
  cycleWorkspace: 'Next workspace',
  stopGeneration: 'Stop generation',
};

const THEMES = [
  ['dark', 'Dark'],
  ['light', 'Light'],
  ['system', 'System'],
] as const;

const LANGUAGES = [
  ['en', 'English'],
  ['hi', 'Hindi'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['pt', 'Portuguese'],
  ['ru', 'Russian'],
  ['ar', 'Arabic'],
  ['zh', 'Chinese'],
  ['ja', 'Japanese'],
] as const;

function keyName(event: KeyboardEvent): string {
  if (event.key === ' ') return 'Space';
  if (event.key === 'Escape') return 'Escape';
  if (event.key.length === 1) return event.key.toUpperCase();
  return event.key;
}

function ShortcutRow({
  binding,
  onChange,
  conflict,
}: {
  binding: ShortcutBinding;
  onChange: (accelerator: string) => void;
  conflict: boolean;
}) {
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return;
    const handler = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setRecording(false);
        return;
      }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return;
      const parts: string[] = [];
      if (event.ctrlKey || event.metaKey) parts.push('CommandOrControl');
      if (event.altKey) parts.push('Alt');
      if (event.shiftKey) parts.push('Shift');
      if (parts.length === 0) {
        // Single-key shortcuts are allowed only for Escape-like keys.
        if (!['Tab', 'Escape'].includes(event.key)) return;
      }
      parts.push(keyName(event));
      onChange(parts.join('+'));
      setRecording(false);
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [recording, onChange]);

  return (
    <div className="flex items-center justify-between gap-3 border-b py-2 last:border-b-0">
      <div>
        <p className="text-[12px] text-ink">{SHORTCUT_LABELS[binding.action]}</p>
        <p className="text-[10px] text-muted">
          {isGlobalAction(binding.action) ? 'Works while Lumen is in the background' : 'Works while Lumen has focus'}
        </p>
      </div>
      <button
        onClick={() => setRecording((r) => !r)}
        className={cx(
          'focus-ring min-w-[130px] rounded-lg border px-2.5 py-1.5 text-center font-mono text-[11px] transition',
          recording ? 'border-brand bg-brand/10 text-brand' : 'text-ink hover:bg-elevated',
          conflict && 'border-danger/60 text-danger',
        )}
      >
        {recording ? 'Press keys…' : formatAccelerator(binding.accelerator)}
      </button>
    </div>
  );
}

export function SettingsWorkspace() {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  const reset = useApp((s) => s.resetSettings);
  const appInfo = useApp((s) => s.appInfo);
  const toast = useApp((s) => s.toast);
  const models = useApp((s) => s.models);
  const loadModels = useApp((s) => s.loadModels);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [ollama, setOllama] = useState(settings.ollamaUrl);
  const [lmstudio, setLmstudio] = useState(settings.lmstudioUrl);
  const [testing, setTesting] = useState<ProviderKind | null>(null);
  const [home, setHome] = useState(settings.browserHome);

  useEffect(() => {
    setOllama(settings.ollamaUrl);
    setLmstudio(settings.lmstudioUrl);
    setHome(settings.browserHome);
  }, [settings.ollamaUrl, settings.lmstudioUrl, settings.browserHome]);

  const conflictKeys = useMemo(() => new Set(conflicts.map((c) => c.split(' ')[0]?.toLowerCase())), [conflicts]);

  const setShortcut = async (action: ShortcutAction, accelerator: string) => {
    const next = settings.shortcuts.map((binding) => (binding.action === action ? { ...binding, accelerator } : binding));
    const result = await api.shortcuts.validate(next);
    setConflicts(result.conflicts);
    await update({ shortcuts: next });
  };

  const testLocal = async (id: ProviderKind) => {
    setTesting(id);
    try {
      const result = await api.providers.test(id);
      if (result.ok) toast('success', result.detail);
      else toast('error', result.detail);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Connection failed.');
    } finally {
      setTesting(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-4 px-6 py-6">
        <header className="flex items-end justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
            <p className="mt-1 text-xs text-muted">Changes save immediately. Nothing here leaves the device.</p>
          </div>
          <Button variant="ghost" onClick={() => void reset()}>
            <RotateCcw size={13} /> Reset all
          </Button>
        </header>

        <Section title="Appearance" description="Theme, accent and language.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Theme</label>
              <div className="flex gap-1.5">
                {THEMES.map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => void update({ theme: value })}
                    className={cx(
                      'flex-1 rounded-lg border px-2 py-1.5 text-[11.5px] transition',
                      settings.theme === value ? 'border-brand/60 bg-brand/10 text-ink' : 'text-muted hover:bg-elevated',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="label">Accent</label>
              <div className="flex gap-2 pt-1">
                {Object.entries(ACCENTS).map(([key, accent]) => (
                  <button
                    key={key}
                    onClick={() => void update({ accent: key })}
                    className={cx(
                      'h-6 w-6 rounded-full border-2 transition',
                      settings.accent === key ? 'border-ink' : 'border-transparent hover:border-line',
                    )}
                    style={{ background: `rgb(${accent.brand})` }}
                    aria-label={accent.label}
                    title={accent.label}
                  />
                ))}
              </div>
            </div>
            <div>
              <label className="label">Language (OCR and AI replies)</label>
              <Select value={settings.language} onChange={(e) => void update({ language: e.target.value })}>
                {LANGUAGES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
              <p className="mt-1 text-[10px] text-muted">The interface itself is English in this build.</p>
            </div>
          </div>
        </Section>

        <Section title="General" description="Startup and window behaviour.">
          <Switch
            checked={settings.launchAtLogin}
            onChange={(value) => void update({ launchAtLogin: value })}
            label="Launch Lumen at login"
            description="Starts minimised in the tray if that option is enabled below."
          />
          <Switch
            checked={settings.startMinimized}
            onChange={(value) => void update({ startMinimized: value })}
            label="Start minimised"
            description="The window opens hidden; use the tray icon or the show/hide shortcut."
          />
          <Switch
            checked={settings.minimizeToTray}
            onChange={(value) => void update({ minimizeToTray: value })}
            label="Keep running when the window is closed"
            description="Closing hides the window instead of quitting. Requires a restart to take effect."
          />
          <Switch
            checked={settings.notifications}
            onChange={(value) => void update({ notifications: value })}
            label="Notify when a reply finishes in the background"
            description="Uses native OS notifications with a short preview of the reply."
          />
        </Section>

        <Section title="AI defaults" description="Used for new conversations and workspace tools.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Default provider</label>
              <Select
                value={settings.defaultProvider}
                onChange={(e) => void update({ defaultProvider: e.target.value as ProviderKind })}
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
                <Input value={settings.defaultModel} onChange={(e) => void update({ defaultModel: e.target.value })} />
                <Button variant="secondary" onClick={() => void loadModels(settings.defaultProvider, true)}>
                  Load
                </Button>
              </div>
              {(models[settings.defaultProvider] ?? []).length > 0 ? (
                <p className="mt-1 text-[10px] text-muted">
                  {(models[settings.defaultProvider] ?? []).length} models available from this provider.
                </p>
              ) : null}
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
              onChange={(e) => void update({ temperature: Number(e.target.value) })}
              className="w-full accent-[rgb(var(--brand))]"
            />
          </div>
          <Switch
            checked={settings.streaming}
            onChange={(value) => void update({ streaming: value })}
            label="Stream responses"
            description="When off, the reply appears in one piece after the provider finishes."
          />
        </Section>

        <Section title="Local AI" description="Endpoints on this machine or your network.">
          <div className="space-y-3">
            <div>
              <label className="label">
                <Server size={10} className="mr-1 inline" /> Ollama endpoint
              </label>
              <div className="flex gap-2">
                <Input value={ollama} onChange={(e) => setOllama(e.target.value)} spellCheck={false} className="font-mono text-[11.5px]" />
                <Button
                  variant="secondary"
                  onClick={async () => {
                    await update({ ollamaUrl: ollama });
                    await api.providers.setBaseUrl('ollama', ollama);
                    await testLocal('ollama');
                  }}
                  loading={testing === 'ollama'}
                >
                  Save & test
                </Button>
              </div>
              <p className="mt-1 text-[10px] text-muted">Default http://127.0.0.1:11434 · run `ollama serve` first.</p>
            </div>
            <div>
              <label className="label">
                <Server size={10} className="mr-1 inline" /> LM Studio endpoint
              </label>
              <div className="flex gap-2">
                <Input value={lmstudio} onChange={(e) => setLmstudio(e.target.value)} spellCheck={false} className="font-mono text-[11.5px]" />
                <Button
                  variant="secondary"
                  onClick={async () => {
                    await update({ lmstudioUrl: lmstudio });
                    await api.providers.setBaseUrl('lmstudio', lmstudio);
                    await testLocal('lmstudio');
                  }}
                  loading={testing === 'lmstudio'}
                >
                  Save & test
                </Button>
              </div>
              <p className="mt-1 text-[10px] text-muted">Default http://127.0.0.1:1234/v1 · start the local server in LM Studio.</p>
            </div>
          </div>
        </Section>

        <Section title="Screen context" description="Captures are always explicit and never automatic.">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-5 text-amber-500">
            Lumen has no hidden capture, no background recording and no monitoring. A screenshot only exists after you pick a
            source in the Screen workspace.
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Keep screenshots for (days)</label>
              <Input
                type="number"
                min={0}
                max={3650}
                value={settings.captureRetentionDays}
                onChange={(e) => void update({ captureRetentionDays: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="label">Redaction style</label>
              <div className="flex h-9 items-center gap-2 rounded-lg border bg-base/40 px-3 text-[11px] text-muted">
                <ShieldCheck size={12} /> Solid black rectangle (irreversible)
              </div>
            </div>
          </div>
          <p className="mt-2 text-[10.5px] text-muted">
            Cursor inclusion is decided by the operating system capture API; Lumen does not alter it.
          </p>
        </Section>

        <Section title="Privacy" description="Diagnostics are off by default.">
          <Switch
            checked={settings.diagnostics}
            onChange={(value) => void update({ diagnostics: value })}
            label="Local diagnostic logs"
            description="Writes provider errors to the log file on this device only."
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => useApp.getState().setWorkspace('privacy')}>
              Open privacy centre
            </Button>
            <Button variant="ghost" onClick={() => void api.app.revealData()}>
              Open data folder
            </Button>
          </div>
        </Section>

        <Section
          title="Keyboard"
          description="Click a binding, then press the new combination. Conflicts are highlighted."
          actions={
            <Button size="sm" variant="ghost" onClick={() => void update({ shortcuts: DEFAULT_SHORTCUTS })}>
              <RotateCcw size={12} /> Defaults
            </Button>
          }
        >
          <div className="mb-2 flex items-center gap-2 text-[10.5px] text-muted">
            <Keyboard size={12} />
            Global shortcuts are registered with the OS; in-window shortcuts only fire while Lumen is focused.
          </div>
          {settings.shortcuts.map((binding) => (
            <ShortcutRow
              key={binding.action}
              binding={binding}
              conflict={conflictKeys.has(binding.accelerator.split('+').pop()?.toLowerCase() ?? '')}
              onChange={(accelerator) => void setShortcut(binding.action, accelerator)}
            />
          ))}
          {conflicts.length > 0 ? (
            <div className="mt-2 rounded-lg border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">
              {conflicts.map((conflict) => (
                <p key={conflict}>{conflict}</p>
              ))}
            </div>
          ) : null}
        </Section>

        <Section title="Browser" description="Search, home page and tracking protection.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Search engine</label>
              <Select
                value={settings.browserSearch}
                onChange={(e) => void update({ browserSearch: e.target.value as typeof settings.browserSearch })}
              >
                <option value="duckduckgo">DuckDuckGo</option>
                <option value="google">Google</option>
                <option value="bing">Bing</option>
                <option value="brave">Brave Search</option>
              </Select>
            </div>
            <div>
              <label className="label">Home page</label>
              <Input value={home} onChange={(e) => setHome(e.target.value)} onBlur={() => void update({ browserHome: home })} spellCheck={false} />
            </div>
          </div>
          <Switch
            checked={settings.browserBlockTrackers}
            onChange={(value) => void update({ browserBlockTrackers: value })}
            label="Block known trackers"
            description="Blocks a short, auditable list of analytics and ad domains in the browser workspace."
          />
          <Switch
            checked={settings.confirmExternalLinks}
            onChange={(value) => void update({ confirmExternalLinks: value })}
            label="Open external links in the default browser"
            description="Links inside AI replies open outside Lumen rather than inside the app."
          />
        </Section>

        <Section title="About" description="Version and build information.">
          <div className="grid gap-2 text-[11.5px] sm:grid-cols-2">
            {[
              ['Product', 'Lumen'],
              ['Version', appInfo?.version ?? '—'],
              ['Electron', appInfo?.electron ?? '—'],
              ['Chromium', appInfo?.chrome ?? '—'],
              ['Node', appInfo?.node ?? '—'],
              ['Platform', `${appInfo?.platform ?? ''} ${appInfo?.arch ?? ''}`],
              ['Licence', 'MIT'],
              ['Build', appInfo?.packaged ? 'Packaged' : 'Development'],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between rounded-lg border bg-base/40 px-3 py-2">
                <span className="text-muted">{label}</span>
                <span className="font-mono text-[10.5px] text-ink">{value}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-2 text-[11px] leading-5 text-muted">
            <p className="flex items-start gap-1.5">
              <Zap size={12} className="mt-1 shrink-0" /> Built with Electron, React, TypeScript, Vite, Tailwind CSS, Zustand and
              SQLite. All model traffic is handled in the main process.
            </p>
            <p className="flex items-start gap-1.5">
              <Check size={12} className="mt-1 shrink-0" /> Changelog: 0.1.0 — first functional build: providers, streaming chat,
              notes, documents with citations, screen capture with OCR, sandboxed browser, study tools.
            </p>
            <button
              onClick={() => void api.app.openExternal('https://www.electronjs.org/docs/latest/')}
              className="inline-flex items-center gap-1 text-accent hover:underline"
            >
              <ExternalLink size={11} /> Electron documentation
            </button>
          </div>
          <div className="mt-3">
            <Badge tone="success">Keys protected by the OS keyring</Badge>
          </div>
        </Section>
      </div>
    </div>
  );
}
