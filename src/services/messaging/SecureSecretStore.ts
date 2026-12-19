import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../../db/client';

/**
 * Ephemeral in-memory fallback when running outside Tauri desktop (browser preview / tests).
 * Secrets are NEVER written to localStorage, SQLite, or JSON exports.
 */
const memoryVault = new Map<string, string>();

export const SECRET_KEYS = {
  gmailOauth: 'messenger:gmail:oauth',
  gmailClientSecret: 'messenger:gmail:client_secret',
  telegramSession: 'messenger:telegram:session',
  whatsappSession: 'messenger:whatsapp:session',
  signalSession: 'messenger:signal:session',
  monobankToken: 'bank:monobank:token',
  privatbankToken: 'bank:privatbank:token',
} as const;

export function customBankSecretKey(id: string): string {
  return `bank:custom:${id}:token`;
}

class SecureSecretStore {
  private isOfflineFallbackError(err: unknown): boolean {
    return Boolean(
      err && typeof err === 'object' && (err as { message?: unknown }).message === 'offline'
    );
  }

  async set(key: string, value: string): Promise<void> {
    if (!key.trim()) return;
    if (!isTauriRuntime()) {
      if (!value) memoryVault.delete(key);
      else memoryVault.set(key, value);
      return;
    }
    try {
      await invoke('secret_set', { key, value });
    } catch (err) {
      if (this.isOfflineFallbackError(err)) {
        if (!value) memoryVault.delete(key);
        else memoryVault.set(key, value);
        return;
      }
      throw err;
    }
  }

  async get(key: string): Promise<string | null> {
    if (!key.trim()) return null;
    if (!isTauriRuntime()) {
      return memoryVault.get(key) ?? null;
    }
    try {
      return await invoke<string | null>('secret_get', { key });
    } catch (err) {
      if (this.isOfflineFallbackError(err)) {
        return memoryVault.get(key) ?? null;
      }
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    if (!key.trim()) return;
    if (!isTauriRuntime()) {
      memoryVault.delete(key);
      return;
    }
    try {
      await invoke('secret_delete', { key });
    } catch (err) {
      if (this.isOfflineFallbackError(err)) {
        memoryVault.delete(key);
        return;
      }
      throw err;
    }
  }

  async status(keys: string[]): Promise<Record<string, boolean>> {
    if (!isTauriRuntime()) {
      return Object.fromEntries(keys.map((k) => [k, Boolean(memoryVault.get(k)?.trim())]));
    }
    try {
      return await invoke<Record<string, boolean>>('secrets_status', { keys });
    } catch (err) {
      if (this.isOfflineFallbackError(err)) {
        return Object.fromEntries(keys.map((k) => [k, Boolean(memoryVault.get(k)?.trim())]));
      }
      throw err;
    }
  }
}

export const secureSecretStore = new SecureSecretStore();
