import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../../db/client';
import { customBankSecretKey, secureSecretStore } from '../messaging/SecureSecretStore';

const CUSTOM_BANKS_KEY = 'lifeos_custom_banks_v1';

export type CustomBankMode = 'manual' | 'rest_api';

export interface CustomBankEntry {
  id: string;
  name: string;
  mode: CustomBankMode;
  currency: string;
  apiUrl?: string;
  authHeader?: string;
  /** Transient input only; never persisted to localStorage (stored in Windows DPAPI vault). */
  apiToken?: string;
  hasToken?: boolean;
  notes?: string;
  createdAt: string;
  lastCheckedAt?: string;
  lastStatus?: string;
}

export interface BankQuickTemplate {
  id: string;
  name: string;
  currency: string;
  mode: CustomBankMode;
  providerKind?: 'custom' | 'privatbank';
  apiUrl?: string;
  authHeader?: string;
}

export const BANK_QUICK_TEMPLATES: BankQuickTemplate[] = [
  { id: 'privatbank', name: 'PrivatBank', currency: 'UAH', mode: 'rest_api', providerKind: 'privatbank' },
  { id: 'pumb', name: 'ПУМБ', currency: 'UAH', mode: 'manual' },
  { id: 'sense', name: 'Sense Bank', currency: 'UAH', mode: 'manual' },
  { id: 'raiffeisen', name: 'Raiffeisen Bank', currency: 'UAH', mode: 'manual' },
  { id: 'revolut', name: 'Revolut', currency: 'EUR', mode: 'rest_api', authHeader: 'Authorization' },
  {
    id: 'wise',
    name: 'Wise',
    currency: 'USD',
    mode: 'rest_api',
    apiUrl: 'https://api.wise.com/v1/profiles',
    authHeader: 'Authorization',
  },
];

function readList(): CustomBankEntry[] {
  try {
    const raw = localStorage.getItem(CUSTOM_BANKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomBankEntry[]) : [];
  } catch {
    return [];
  }
}

function stripTokenForStorage(item: CustomBankEntry): CustomBankEntry {
  const { apiToken, ...rest } = item;
  return {
    ...rest,
    hasToken: Boolean(rest.hasToken || (apiToken && apiToken.trim())),
  };
}

function writeList(items: CustomBankEntry[]): void {
  try {
    const sanitized = items.map(stripTokenForStorage);
    localStorage.setItem(CUSTOM_BANKS_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage errors
  }
}

class CustomBanksService {
  list(): CustomBankEntry[] {
    return readList();
  }

  async migrateLegacyTokens(): Promise<void> {
    try {
      const items = readList();
      let changed = false;
      const next: CustomBankEntry[] = [];
      for (const item of items) {
        if (item.apiToken && item.apiToken.trim()) {
          await secureSecretStore.set(customBankSecretKey(item.id), item.apiToken.trim());
          next.push(stripTokenForStorage(item));
          changed = true;
        } else {
          next.push(item);
        }
      }
      if (changed) {
        writeList(next);
      }
    } catch {
      // ignore migration errors
    }
  }

  async add(input: Omit<CustomBankEntry, 'id' | 'createdAt'>): Promise<CustomBankEntry> {
    const items = readList();
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `bank-${Date.now()}`;
    const rawToken = input.apiToken?.trim() ?? '';
    if (rawToken) {
      await secureSecretStore.set(customBankSecretKey(id), rawToken);
    }
    const created: CustomBankEntry = {
      ...input,
      id,
      name: input.name.trim(),
      currency: input.currency.trim().toUpperCase() || 'UAH',
      apiToken: undefined,
      hasToken: Boolean(rawToken || input.hasToken),
      createdAt: new Date().toISOString(),
    };
    writeList([created, ...items]);
    return created;
  }

  async update(id: string, patch: Partial<CustomBankEntry>): Promise<CustomBankEntry[]> {
    if (patch.apiToken !== undefined) {
      const trimmed = patch.apiToken.trim();
      if (trimmed) {
        await secureSecretStore.set(customBankSecretKey(id), trimmed);
      } else {
        await secureSecretStore.delete(customBankSecretKey(id));
      }
    }
    const next = readList().map((b) =>
      b.id === id
        ? stripTokenForStorage({
            ...b,
            ...patch,
            hasToken: patch.apiToken !== undefined ? Boolean(patch.apiToken.trim()) : b.hasToken,
          })
        : b
    );
    writeList(next);
    return next;
  }

  remove(id: string): CustomBankEntry[] {
    void secureSecretStore.delete(customBankSecretKey(id)).catch(() => {});
    const next = readList().filter((b) => b.id !== id);
    writeList(next);
    return next;
  }

  async testApiConnection(entry: CustomBankEntry): Promise<{ ok: boolean; status: string }> {
    const url = entry.apiUrl?.trim() ?? '';
    if (!url.startsWith('https://')) {
      throw new Error('URL должен начинаться с https://');
    }
    if (!isTauriRuntime()) {
      throw new Error('Проверка API доступна в десктопном приложении Tauri.');
    }
    const status = await invoke<string>('custom_bank_ping', {
      url,
      headerName: entry.authHeader?.trim() || 'Authorization',
      token: entry.apiToken?.trim() || null,
      secretKey: customBankSecretKey(entry.id),
    });
    this.update(entry.id, {
      lastCheckedAt: new Date().toISOString(),
      lastStatus: status,
    });
    const code = Number(status.replace(/\D/g, ''));
    return { ok: code >= 200 && code < 400, status };
  }
}

export const customBanksService = new CustomBanksService();
