import { useState } from 'react';
import {
  Binary,
  Boxes,
  ChevronLeft,
  Code2,
  FileText,
  FolderKanban,
  Globe,
  GraduationCap,
  History,
  MessageSquare,
  MonitorSmartphone,
  NotebookPen,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { PROVIDER_MAP, WORKSPACES } from '../../shared/constants';
import type { WorkspaceId } from '../../shared/types';
import { useApp, providerLabel } from '../stores/app';
import { cx } from '../lib/format';
import { Logo } from './Logo';

const ICONS: Record<WorkspaceId, typeof MessageSquare> = {
  chat: MessageSquare,
  coding: Code2,
  dsa: Binary,
  study: GraduationCap,
  notes: NotebookPen,
  documents: FileText,
  browser: Globe,
  screen: MonitorSmartphone,
  models: Boxes,
  projects: FolderKanban,
  history: History,
  privacy: ShieldCheck,
  settings: Settings2,
};

const GROUPS: Array<{ key: 'core' | 'learn' | 'system'; label: string }> = [
  { key: 'core', label: 'Workspace' },
  { key: 'learn', label: 'Learn' },
  { key: 'system', label: 'System' },
];

export function Sidebar() {
  const workspace = useApp((s) => s.workspace);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const appInfo = useApp((s) => s.appInfo);
  const provider = useApp((s) => s.provider);
  const model = useApp((s) => s.model);
  const providerState = useApp((s) => s.providers.find((p) => p.id === s.provider));
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('lumen.sidebar') === 'collapsed');

  const providerDef = PROVIDER_MAP[provider];
  const needsKey = Boolean(providerDef?.requiresKey) && !providerState?.hasKey;
  const disabled = providerState ? !providerState.enabled : false;
  const ready = Boolean(model) && !needsKey && !disabled;
  const statusLabel = disabled
    ? 'Provider disabled'
    : needsKey
      ? 'API key needed'
      : model
        ? 'Model ready'
        : 'No model selected';

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem('lumen.sidebar', next ? 'collapsed' : 'expanded');
  };

  return (
    <nav
      className={cx(
        'flex h-full shrink-0 flex-col border-r bg-surface/60 transition-[width] duration-200',
        collapsed ? 'w-[64px]' : 'w-[228px]',
      )}
      aria-label="Workspaces"
    >
      <div className="flex h-11 items-center gap-2 px-3">
        <div className="flex items-center gap-2 overflow-hidden">
          <Logo size={22} />
          {!collapsed ? <span className="text-[13px] font-semibold tracking-tight text-ink">Lumen</span> : null}
        </div>
        {!collapsed ? (
          <button
            onClick={toggle}
            className="focus-ring ml-auto rounded-md p-1 text-muted hover:bg-elevated hover:text-ink"
            aria-label="Collapse sidebar"
          >
            <ChevronLeft size={15} />
          </button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {GROUPS.map((group) => (
          <div key={group.key} className="mt-3 first:mt-1">
            {!collapsed ? (
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted/70">{group.label}</p>
            ) : (
              <div className="mx-2 mb-1 border-t" />
            )}
            <div className="space-y-0.5">
              {WORKSPACES.filter((w) => w.group === group.key).map((item) => {
                const Icon = ICONS[item.id];
                const active = workspace === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setWorkspace(item.id)}
                    title={collapsed ? item.label : item.hint}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'focus-ring group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition',
                      active
                        ? 'bg-brand/12 font-medium text-ink shadow-[inset_0_0_0_1px_rgb(var(--brand)/0.28)]'
                        : 'text-muted hover:bg-elevated/70 hover:text-ink',
                      collapsed && 'justify-center px-0',
                    )}
                  >
                    <Icon size={16} className={cx('shrink-0', active ? 'text-brand' : 'text-muted group-hover:text-ink')} />
                    {!collapsed ? <span className="truncate">{item.label}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t px-2 py-2">
        {collapsed ? (
          <button
            onClick={toggle}
            className="focus-ring mx-auto flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-elevated hover:text-ink"
            aria-label="Expand sidebar"
          >
            <ChevronLeft size={15} className="rotate-180" />
          </button>
        ) : (
          <div className="rounded-lg border bg-base/50 px-2.5 py-2">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <span className={cx('h-1.5 w-1.5 rounded-full', ready ? 'bg-success' : 'bg-amber-500')} />
              {statusLabel}
            </p>
            <p className="mt-0.5 truncate text-[10.5px] text-muted">
              {providerLabel(provider)} · v{appInfo?.version ?? '0.0.0'}
            </p>
          </div>
        )}
      </div>
    </nav>
  );
}
