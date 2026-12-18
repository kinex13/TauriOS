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
} as const;

class SecureSecretStore {
  async set(key: string, value: string): Promise<void> {
    if (!key.trim()) return;
    if (!isTauriRuntime()) {
      if (!value) memoryVault.delete(key);
      else memoryVault.set(key, value);
      return;
    }
    await invoke('secret_set', { key, value });
  }

  async get(key: string): Promise<string | null> {
    if (!key.trim()) return null;
    if (!isTauriRuntime()) {
      return memoryVault.get(key) ?? null;
    }
    return invoke<string | null>('secret_get', { key });
  }

  async delete(key: string): Promise<void> {
    if (!key.trim()) return;
    if (!isTauriRuntime()) {
      memoryVault.delete(key);
      return;
    }
    await invoke('secret_delete', { key });
  }

  async status(keys: string[]): Promise<Record<string, boolean>> {
    if (!isTauriRuntime()) {
      return Object.fromEntries(keys.map((k) => [k, Boolean(memoryVault.get(k)?.trim())]));
    }
    return invoke<Record<string, boolean>>('secrets_status', { keys });
  }
}

export const secureSecretStore = new SecureSecretStore();
