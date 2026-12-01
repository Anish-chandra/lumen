// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formatAccelerator, isGlobalAction, matchesAccelerator } from '../src/renderer/lib/shortcuts';

function press(key: string, modifiers: Partial<KeyboardEventInit> = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', { key, ...modifiers });
}

describe('matchesAccelerator', () => {
  it('matches CommandOrControl against Ctrl on Windows/Linux', () => {
    expect(matchesAccelerator(press('n', { ctrlKey: true }), 'CommandOrControl+N')).toBe(true);
    expect(matchesAccelerator(press('n'), 'CommandOrControl+N')).toBe(false);
  });

  it('requires the exact modifier set', () => {
    expect(matchesAccelerator(press(' ', { ctrlKey: true, shiftKey: true }), 'CommandOrControl+Shift+Space')).toBe(true);
    expect(matchesAccelerator(press(' ', { ctrlKey: true }), 'CommandOrControl+Shift+Space')).toBe(false);
    expect(matchesAccelerator(press(' ', { ctrlKey: true, shiftKey: true, altKey: true }), 'CommandOrControl+Shift+Space')).toBe(false);
  });

  it('matches punctuation accelerators through the physical key code', () => {
    expect(matchesAccelerator(press(',', { ctrlKey: true }), 'CommandOrControl+,')).toBe(true);
  });

  it('matches Escape as a single key', () => {
    expect(matchesAccelerator(press('Escape'), 'Escape')).toBe(true);
  });

  it('does not match an empty accelerator', () => {
    expect(matchesAccelerator(press('n', { ctrlKey: true }), '')).toBe(false);
  });
});

describe('formatAccelerator', () => {
  it('renders readable key names', () => {
    expect(formatAccelerator('CommandOrControl+Shift+Space')).toContain('Ctrl');
    expect(formatAccelerator('')).toBe('Unassigned');
  });
});

describe('isGlobalAction', () => {
  it('only marks actions registered with the OS as global', () => {
    expect(isGlobalAction('toggleWindow')).toBe(true);
    expect(isGlobalAction('captureScreen')).toBe(true);
    expect(isGlobalAction('newChat')).toBe(false);
  });
});
