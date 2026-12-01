import { globalShortcut } from 'electron';
import type { ShortcutAction, ShortcutBinding } from '../shared/types';

/** Actions that must work while the app is in the background. */
export const GLOBAL_ACTIONS: ShortcutAction[] = ['toggleWindow', 'captureScreen'];

export interface ShortcutRegistration {
  registered: string[];
  errors: string[];
}

/**
 * Register OS-level shortcuts. Everything else is handled in the renderer so it
 * only fires while Lumen has focus, which avoids stealing keys from other apps.
 */
export function registerGlobalShortcuts(
  bindings: ShortcutBinding[],
  onAction: (action: ShortcutAction) => void,
): ShortcutRegistration {
  globalShortcut.unregisterAll();
  const registered: string[] = [];
  const errors: string[] = [];
  for (const binding of bindings) {
    if (!GLOBAL_ACTIONS.includes(binding.action)) continue;
    if (!binding.accelerator.trim()) continue;
    try {
      const ok = globalShortcut.register(binding.accelerator, () => onAction(binding.action));
      if (ok) registered.push(binding.accelerator);
      else errors.push(`${binding.accelerator} is already taken by another application.`);
    } catch {
      errors.push(`${binding.accelerator} is not a valid accelerator.`);
    }
  }
  return { registered, errors };
}

export function unregisterAll(): void {
  globalShortcut.unregisterAll();
}
