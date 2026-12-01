import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/**
 * API keys never touch the renderer and never touch SQLite.
 *
 * Storage: userData/secrets.bin holds a JSON map of providerId -> base64
 * ciphertext produced by Electron's safeStorage (DPAPI on Windows, Keychain on
 * macOS). If the OS keyring is unavailable we refuse to persist rather than
 * falling back to plaintext.
 */
export class SecretStore {
  private readonly file: string;
  private cache: Record<string, string> = {};
  private loaded = false;

  constructor(dir = app.getPath('userData')) {
    this.file = path.join(dir, 'secrets.bin');
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (fs.existsSync(this.file)) {
        const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Record<string, string>;
        this.cache = raw ?? {};
      }
    } catch (error) {
      console.error('[secrets] unreadable secret store; starting empty', error);
      this.cache = {};
    }
  }

  private persist(): void {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error(
        'The operating system keyring is unavailable, so credentials cannot be stored securely on this machine.',
      );
    }
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.cache), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  isAvailable(): boolean {
    return safeStorage.isEncryptionAvailable();
  }

  set(providerId: string, key: string): void {
    this.load();
    const trimmed = key.trim();
    if (!trimmed) throw new Error('Empty API key.');
    if (trimmed.length > 8192) throw new Error('API key is unreasonably long.');
    this.cache[providerId] = safeStorage.encryptString(trimmed).toString('base64');
    this.persist();
  }

  get(providerId: string): string | null {
    this.load();
    const cipher = this.cache[providerId];
    if (!cipher) return null;
    try {
      return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
    } catch (error) {
      console.error('[secrets] decryption failed for', providerId, error);
      return null;
    }
  }

  has(providerId: string): boolean {
    this.load();
    return Boolean(this.cache[providerId]);
  }

  delete(providerId: string): void {
    this.load();
    delete this.cache[providerId];
    this.persist();
  }

  clearAll(): void {
    this.cache = {};
    this.loaded = true;
    try {
      if (fs.existsSync(this.file)) fs.rmSync(this.file);
    } catch (error) {
      console.error('[secrets] could not remove store', error);
    }
  }
}
