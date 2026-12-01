import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: class {},
  WebContentsView: class {},
  session: {},
  shell: {},
}));

import { normalizeUrl } from '../src/main/browser';

describe('normalizeUrl', () => {
  it('keeps http and https URLs', () => {
    expect(normalizeUrl('https://example.com/docs?q=1', 'duckduckgo')).toBe('https://example.com/docs?q=1');
    expect(normalizeUrl('http://localhost:3000', 'duckduckgo')).toBe('http://localhost:3000/');
  });

  it('promotes bare hosts to https', () => {
    expect(normalizeUrl('example.com/path', 'duckduckgo')).toBe('https://example.com/path');
    expect(normalizeUrl('news.ycombinator.com', 'duckduckgo')).toBe('https://news.ycombinator.com/');
  });

  it('turns other input into a search query', () => {
    expect(normalizeUrl('postgres btree index', 'google')).toBe(
      'https://www.google.com/search?q=postgres%20btree%20index',
    );
    expect(normalizeUrl('what is a mutex', 'duckduckgo')).toBe(
      'https://duckduckgo.com/?q=what%20is%20a%20mutex',
    );
  });

  it('rejects dangerous schemes', () => {
    expect(normalizeUrl('javascript:alert(1)', 'duckduckgo')).toBeNull();
    expect(normalizeUrl('data:text/html,<h1>x</h1>', 'duckduckgo')).toBeNull();
    expect(normalizeUrl('file:///C:/Windows/System32/drivers/etc/hosts', 'duckduckgo')).toBeNull();
    expect(normalizeUrl('chrome://settings', 'duckduckgo')).toBeNull();
  });

  it('returns null for empty input and malformed explicit URLs', () => {
    expect(normalizeUrl('   ', 'duckduckgo')).toBeNull();
    expect(normalizeUrl('https://', 'duckduckgo')).toBeNull();
  });
});
