const MODIFIERS = /^(commandorcontrol|cmdorctrl|command|cmd|control|ctrl|super|meta|shift|alt|option)$/i;

export function isMac(): boolean {
  return navigator.platform.toLowerCase().includes('mac');
}

function normaliseKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower === ' ' || lower === 'space') return 'space';
  if (lower === 'esc') return 'escape';
  return lower;
}

/** Match a KeyboardEvent against an Electron-style accelerator string. */
export function matchesAccelerator(event: KeyboardEvent, accelerator: string): boolean {
  if (!accelerator) return false;
  const parts = accelerator.split('+').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return false;
  const key = normaliseKey(parts[parts.length - 1]!);
  const modifiers = parts.slice(0, -1);

  const wantsCtrl = modifiers.some((m) => /^(control|ctrl)$/i.test(m));
  const wantsCmdOrCtrl = modifiers.some((m) => /^(commandorcontrol|cmdorctrl)$/i.test(m));
  const wantsCmd = modifiers.some((m) => /^(command|cmd|super|meta)$/i.test(m));
  const wantsShift = modifiers.some((m) => /^shift$/i.test(m));
  const wantsAlt = modifiers.some((m) => /^(alt|option)$/i.test(m));

  const ctrl = event.ctrlKey;
  const meta = event.metaKey;
  const mac = isMac();

  const ctrlOk = wantsCmdOrCtrl ? (mac ? meta : ctrl) : wantsCtrl ? ctrl : wantsCmd ? meta : true;
  if (!ctrlOk) return false;
  if (wantsShift !== event.shiftKey) return false;
  if (wantsAlt !== event.altKey) return false;
  if (!wantsCtrl && !wantsCmdOrCtrl && !wantsCmd && (ctrl || meta)) return false;

  const eventKey = normaliseKey(event.key);
  if (eventKey === key) return true;
  // Shift changes punctuation keys ("+" becomes "="), so fall back to the code.
  if (key.length === 1 && event.code.toLowerCase() === `key${key}`) return true;
  if (key === 'plus' && (eventKey === '+' || event.code === 'Equal')) return true;
  return false;
}

export function formatAccelerator(accelerator: string): string {
  if (!accelerator) return 'Unassigned';
  return accelerator
    .replace(/CommandOrControl|CmdOrCtrl/gi, isMac() ? '⌘' : 'Ctrl')
    .replace(/\bShift\b/gi, isMac() ? '⇧' : 'Shift')
    .replace(/\bAlt\b/gi, isMac() ? '⌥' : 'Alt')
    .replace(/\bCtrl\b/gi, 'Ctrl')
    .replace(/\+/g, ' + ');
}

export function isGlobalAction(action: string): boolean {
  return action === 'toggleWindow' || action === 'captureScreen' || action === 'captureRegion';
}
