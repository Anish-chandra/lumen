import type { LumenApi } from '../../shared/api';

function bridge(): LumenApi {
  if (typeof window === 'undefined' || !window.lumen) {
    throw new Error('The Lumen bridge is unavailable. Start the app through Electron.');
  }
  return window.lumen;
}

/** Typed accessor for the preload bridge. Throws outside Electron. */
export const api: LumenApi = new Proxy({} as LumenApi, {
  get(_target, key: string) {
    const value = (bridge() as unknown as Record<string, unknown>)[key];
    return value;
  },
});

export function isElectron(): boolean {
  return typeof window !== 'undefined' && Boolean(window.lumen);
}
