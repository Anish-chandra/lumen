import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/shared/constants';
import { sanitizeSettings } from '../src/main/settings';

describe('sanitizeSettings', () => {
  it('keeps valid values and ignores unknown enum values', () => {
    const result = sanitizeSettings(
      {
        theme: 'light',
        accent: 'teal',
        defaultProvider: 'groq',
        browserSearch: 'brave',
      },
      DEFAULT_SETTINGS,
    );
    expect(result.theme).toBe('light');
    expect(result.accent).toBe('teal');
    expect(result.defaultProvider).toBe('groq');
    expect(result.browserSearch).toBe('brave');
  });

  it('rejects unknown themes, accents, providers and search engines', () => {
    const result = sanitizeSettings(
      {
        theme: 'neon' as never,
        accent: 'chartreuse',
        defaultProvider: 'skynet' as never,
        browserSearch: 'askjeeves' as never,
      },
      DEFAULT_SETTINGS,
    );
    expect(result.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(result.accent).toBe(DEFAULT_SETTINGS.accent);
    expect(result.defaultProvider).toBe(DEFAULT_SETTINGS.defaultProvider);
    expect(result.browserSearch).toBe(DEFAULT_SETTINGS.browserSearch);
  });

  it('clamps numeric settings into their supported ranges', () => {
    const result = sanitizeSettings(
      {
        temperature: 9,
        captureRetentionDays: -4,
        conversationRetentionDays: 99_999,
        redactionBlur: 1,
      },
      DEFAULT_SETTINGS,
    );
    expect(result.temperature).toBe(2);
    expect(result.captureRetentionDays).toBe(0);
    expect(result.conversationRetentionDays).toBe(3650);
    expect(result.redactionBlur).toBe(2);
  });

  it('drops malformed shortcuts and restores every missing action', () => {
    const result = sanitizeSettings(
      {
        shortcuts: [
          { action: 'newChat', accelerator: 'CommandOrControl+J' },
          { action: 'newChat', accelerator: 'CommandOrControl+K' },
          { action: 'notAnAction' as never, accelerator: 'CommandOrControl+M' },
          { action: 'openNotes', accelerator: 42 as never },
        ],
      },
      DEFAULT_SETTINGS,
    );
    const actions = result.shortcuts.map((binding) => binding.action);
    expect(new Set(actions).size).toBe(actions.length);
    expect(result.shortcuts.find((binding) => binding.action === 'newChat')?.accelerator).toBe('CommandOrControl+J');
    for (const def of DEFAULT_SETTINGS.shortcuts) {
      expect(actions).toContain(def.action);
    }
  });

  it('does not accept a long language tag or oversized text fields', () => {
    const result = sanitizeSettings(
      {
        language: 'x'.repeat(40),
        defaultModel: 'm'.repeat(400),
        browserHome: 'https://example.com/' + 'a'.repeat(4000),
      },
      DEFAULT_SETTINGS,
    );
    expect(result.language).toBe(DEFAULT_SETTINGS.language);
    expect(result.defaultModel).toBe(DEFAULT_SETTINGS.defaultModel);
    expect(result.browserHome).toBe(DEFAULT_SETTINGS.browserHome);
  });
});
