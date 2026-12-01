import { CircleDot, Plus, ShieldCheck } from 'lucide-react';
import { WORKSPACES } from '../../shared/constants';
import { useApp, isLocalProvider } from '../stores/app';
import { ModelPicker } from './ModelPicker';
import { cx } from '../lib/format';
import { Button } from './ui';

export function TitleBar() {
  const workspace = useApp((s) => s.workspace);
  const provider = useApp((s) => s.provider);
  const platform = useApp((s) => s.appInfo?.platform);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const meta = WORKSPACES.find((w) => w.id === workspace);
  const local = isLocalProvider(provider);

  return (
    <header
      className={cx(
        'drag flex h-11 shrink-0 items-center gap-3 border-b bg-surface/40 px-3',
        platform === 'darwin' ? 'pl-[86px]' : 'pr-[148px]',
      )}
    >
      <div className="no-drag flex min-w-0 items-center gap-2">
        <span className="truncate text-[12.5px] font-semibold text-ink">{meta?.label ?? 'Lumen'}</span>
        <span className="hidden truncate text-[11px] text-muted xl:block">{meta?.hint}</span>
      </div>

      <div className="no-drag ml-auto flex items-center gap-2">
        <span
          className={cx(
            'hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium sm:flex',
            local ? 'border-success/30 bg-success/10 text-success' : 'border-accent/25 bg-accent/10 text-accent',
          )}
          title={local ? 'Requests go to a model running on this machine' : 'Requests are sent to the provider you configured'}
        >
          {local ? <ShieldCheck size={11} /> : <CircleDot size={11} />}
          {local ? 'Local only' : 'Cloud'}
        </span>
        <ModelPicker compact />
        <Button
          size="sm"
          variant="primary"
          className="no-drag"
          onClick={() => {
            setWorkspace('chat');
            window.dispatchEvent(new CustomEvent('lumen:new-chat'));
          }}
          title="New chat"
        >
          <Plus size={14} />
          <span className="hidden md:inline">New chat</span>
        </Button>
      </div>
    </header>
  );
}
