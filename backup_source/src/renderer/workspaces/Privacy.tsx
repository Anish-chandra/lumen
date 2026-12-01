import { useCallback, useEffect, useState } from 'react';
import { Database, Download, FolderOpen, HardDrive, ShieldCheck, Trash2 } from 'lucide-react';
import type { StorageStats } from '../../shared/types';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { Button, Modal, Section, Stat, Switch } from '../components/ui';
import { formatBytes } from '../lib/format';

type Target = 'conversations' | 'captures' | 'documents' | 'notes' | 'bookmarks' | 'all';

const LABELS: Record<Target, string> = {
  conversations: 'conversations and messages',
  captures: 'screenshots',
  documents: 'documents and extracted text',
  notes: 'notes',
  bookmarks: 'bookmarks',
  all: 'everything (conversations, notes, documents, screenshots, study data, bookmarks)',
};

export function PrivacyWorkspace() {
  const toast = useApp((s) => s.toast);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const providers = useApp((s) => s.providers);
  const appInfo = useApp((s) => s.appInfo);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [pending, setPending] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setStats(await api.privacy.stats());
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not read storage stats.');
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const clear = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await api.privacy.clear(pending);
      await load();
      toast('success', `Deleted ${LABELS[pending]}.`);
      setPending(null);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not delete the data.');
    } finally {
      setBusy(false);
    }
  };

  const exportData = async () => {
    try {
      const path = await api.privacy.export();
      if (path) toast('success', `Exported to ${path}`);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Export failed.');
    }
  };

  const cloudProviders = providers.filter((p) => p.enabled && p.id !== 'ollama' && p.id !== 'lmstudio' && p.id !== 'custom');

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-4 px-6 py-6">
        <header>
          <h1 className="text-lg font-semibold tracking-tight">Privacy centre</h1>
          <p className="mt-1 text-xs leading-5 text-muted">
            Lumen keeps conversations, notes, documents and screenshots on this device. Nothing is uploaded unless you send a
            message to a cloud provider or explicitly export data.
          </p>
        </header>

        <div className="grid gap-2 sm:grid-cols-3">
          <Stat label="Database" value={stats ? formatBytes(stats.databaseBytes) : '—'} hint="SQLite file in your user data folder" />
          <Stat label="Screenshots" value={stats ? formatBytes(stats.capturesBytes) : '—'} hint={`${stats?.screenshots ?? 0} saved captures`} />
          <Stat
            label="Content"
            value={stats ? stats.messages : '—'}
            hint={stats ? `${stats.conversations} chats · ${stats.notes} notes · ${stats.documents} documents` : ''}
          />
        </div>

        <Section title="Cloud processing disclosure" description="These providers receive the prompts you send while selected.">
          <div className="space-y-2">
            {cloudProviders.length === 0 ? (
              <p className="text-xs text-muted">No cloud providers are enabled. Only local endpoints are available.</p>
            ) : (
              cloudProviders.map((provider) => (
                <div key={provider.id} className="flex items-center justify-between rounded-lg border bg-base/40 px-3 py-2">
                  <span className="text-xs text-ink">{provider.id}</span>
                  <span className="font-mono text-[10.5px] text-muted">{provider.baseUrl}</span>
                </div>
              ))
            )}
            <p className="text-[10.5px] leading-4 text-muted">
              When a cloud provider is selected, the prompt, the recent conversation history and any attachments you add are sent
              to that provider. Their retention policy applies from that point. Local providers (Ollama, LM Studio, custom
              endpoints) keep the request on your machine or network.
            </p>
          </div>
        </Section>

        <Section title="Retention" description="Zero means keep forever. Cleanup runs at startup.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Keep conversations for (days)</label>
              <input
                type="number"
                min={0}
                max={3650}
                value={settings.conversationRetentionDays}
                onChange={(e) => void updateSettings({ conversationRetentionDays: Number(e.target.value) })}
                className="field h-9"
              />
            </div>
            <div>
              <label className="label">Keep screenshots for (days)</label>
              <input
                type="number"
                min={0}
                max={3650}
                value={settings.captureRetentionDays}
                onChange={(e) => void updateSettings({ captureRetentionDays: Number(e.target.value) })}
                className="field h-9"
              />
            </div>
          </div>
          <p className="mt-2 text-[10.5px] text-muted">Pinned conversations are never removed by retention.</p>
        </Section>

        <Section title="Diagnostics" description="Off by default. Lumen never sends telemetry anywhere in this build.">
          <Switch
            checked={settings.diagnostics}
            onChange={(value) => void updateSettings({ diagnostics: value })}
            label="Allow local diagnostic logs"
            description="When enabled, provider errors are written to the app log file on this device. Nothing is uploaded."
          />
        </Section>

        <Section title="Export or delete" description="Deleting is immediate and cannot be undone.">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void exportData()}>
              <Download size={13} /> Export all data (JSON)
            </Button>
            <Button variant="secondary" onClick={() => void api.app.revealData()}>
              <FolderOpen size={13} /> Open data folder
            </Button>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {(['conversations', 'captures', 'documents', 'notes', 'bookmarks', 'all'] as Target[]).map((target) => (
              <div key={target} className="flex items-center justify-between rounded-lg border bg-base/40 px-3 py-2">
                <div>
                  <p className="text-[11.5px] font-medium text-ink">Delete {LABELS[target]}</p>
                  <p className="text-[10px] text-muted">
                    {target === 'all' ? 'Full reset of local content' : 'Removes rows from the local database'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={target === 'all' ? 'danger' : 'ghost'}
                  onClick={() => setPending(target)}
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            ))}
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-[10.5px] leading-4 text-muted">
            <ShieldCheck size={12} className="mt-0.5 shrink-0" />
            API keys are not part of the export and are not deleted by these actions. Remove them individually in Models.
          </p>
        </Section>

        <Section title="Where things live" description="Paths on this device.">
          <div className="space-y-2 text-[11px]">
            <div className="flex items-center gap-2">
              <Database size={12} className="text-muted" />
              <span className="text-muted">Database</span>
              <span className="ml-auto font-mono text-[10.5px] text-ink">{appInfo?.userData}\lumen.db</span>
            </div>
            <div className="flex items-center gap-2">
              <HardDrive size={12} className="text-muted" />
              <span className="text-muted">Captures</span>
              <span className="ml-auto font-mono text-[10.5px] text-ink">{appInfo?.userData}\captures</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck size={12} className="text-muted" />
              <span className="text-muted">Credentials</span>
              <span className="ml-auto font-mono text-[10.5px] text-ink">{appInfo?.userData}\secrets.bin (OS-encrypted)</span>
            </div>
          </div>
        </Section>
      </div>

      <Modal
        open={pending !== null}
        onClose={() => setPending(null)}
        title="Delete local data?"
        description={pending ? `This permanently deletes ${LABELS[pending]}.` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void clear()} loading={busy}>
              Delete
            </Button>
          </>
        }
      >
        <p className="text-xs leading-5 text-muted">
          The SQLite database file stays in place; matching rows and files are removed. This cannot be undone.
        </p>
      </Modal>
    </div>
  );
}
