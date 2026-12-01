import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { WORKSPACES } from '../shared/constants';
import { useApp, applyAccent, resolveTheme } from './stores/app';
import { api } from './lib/api';
import { isGlobalAction, matchesAccelerator } from './lib/shortcuts';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { Button, Spinner, Toasts } from './components/ui';
import { ChatWorkspace } from './workspaces/Chat';
import { CodingWorkspace } from './workspaces/Coding';
import { DsaWorkspace } from './workspaces/Dsa';
import { StudyWorkspace } from './workspaces/Study';
import { NotesWorkspace } from './workspaces/Notes';
import { DocumentsWorkspace } from './workspaces/Documents';
import { BrowserWorkspace } from './workspaces/Browser';
import { ScreenWorkspace } from './workspaces/Screen';
import { ModelsWorkspace } from './workspaces/Models';
import { ProjectsWorkspace } from './workspaces/Projects';
import { HistoryWorkspace } from './workspaces/History';
import { PrivacyWorkspace } from './workspaces/Privacy';
import { SettingsWorkspace } from './workspaces/Settings';

function WorkspaceRouter() {
  const workspace = useApp((s) => s.workspace);
  switch (workspace) {
    case 'chat':
      return <ChatWorkspace />;
    case 'coding':
      return <CodingWorkspace />;
    case 'dsa':
      return <DsaWorkspace />;
    case 'study':
      return <StudyWorkspace />;
    case 'notes':
      return <NotesWorkspace />;
    case 'documents':
      return <DocumentsWorkspace />;
    case 'browser':
      return <BrowserWorkspace />;
    case 'screen':
      return <ScreenWorkspace />;
    case 'models':
      return <ModelsWorkspace />;
    case 'projects':
      return <ProjectsWorkspace />;
    case 'history':
      return <HistoryWorkspace />;
    case 'privacy':
      return <PrivacyWorkspace />;
    case 'settings':
      return <SettingsWorkspace />;
    default:
      return <ChatWorkspace />;
  }
}

export default function App() {
  const ready = useApp((s) => s.ready);
  const bootError = useApp((s) => s.bootError);
  const settings = useApp((s) => s.settings);
  const init = useApp((s) => s.init);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const toast = useApp((s) => s.toast);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    applyAccent(settings.accent);
  }, [settings.accent]);

  useEffect(() => {
    document.documentElement.dataset.theme = resolveTheme(settings.theme);
    if (settings.theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const handler = () => {
      document.documentElement.dataset.theme = media.matches ? 'light' : 'dark';
    };
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, [settings.theme]);

  // In-window shortcuts. Global ones are registered by the main process.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const typing = target && /^(input|textarea|select)$/i.test(target.tagName);
      for (const binding of settings.shortcuts) {
        if (isGlobalAction(binding.action)) continue;
        if (!matchesAccelerator(event, binding.accelerator)) continue;
        // Escape must not steal keystrokes from a dialog or a text field unless
        // something is generating.
        if (binding.action === 'stopGeneration') {
          event.preventDefault();
          window.dispatchEvent(new CustomEvent('lumen:stop'));
          return;
        }
        if (typing && binding.action !== 'newChat') return;
        event.preventDefault();
        if (binding.action === 'newChat') {
          setWorkspace('chat');
          window.dispatchEvent(new CustomEvent('lumen:new-chat'));
        } else if (binding.action === 'focusInput') {
          window.dispatchEvent(new CustomEvent('lumen:focus-input'));
        } else if (binding.action === 'openNotes') {
          setWorkspace('notes');
        } else if (binding.action === 'openSettings') {
          setWorkspace('settings');
        } else if (binding.action === 'cycleWorkspace') {
          const index = WORKSPACES.findIndex((w) => w.id === useApp.getState().workspace);
          const next = WORKSPACES[(index + 1) % WORKSPACES.length];
          if (next) setWorkspace(next.id);
        }
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.shortcuts, setWorkspace]);

  useEffect(() => {
    const unsubscribeAction = api.shortcuts.onAction(({ action }) => {
      if (action === 'captureScreen') {
        setWorkspace('screen');
        window.dispatchEvent(new CustomEvent('lumen:capture'));
      }
    });
    const unsubscribeRegistered = api.shortcuts.onRegistered((payload) => {
      for (const error of payload.errors) toast('error', `Shortcut: ${error}`);
    });
    return () => {
      unsubscribeAction();
      unsubscribeRegistered();
    };
  }, [setWorkspace, toast]);

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Starting Lumen…" />
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-10 text-center">
        <AlertTriangle className="text-danger" size={26} />
        <h1 className="text-sm font-semibold">Lumen could not start</h1>
        <p className="max-w-md text-xs leading-5 text-muted">{bootError}</p>
        <Button variant="secondary" onClick={() => void init()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-base text-ink">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1">
          <WorkspaceRouter />
        </main>
      </div>
      <Toasts />
    </div>
  );
}
