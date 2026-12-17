import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../../db/client';
import {
  BankConnectionConfig,
  BankConnector,
  ExternalBankAccount,
  ExternalBankTransaction,
} from './BankConnector';

interface RawMonobankAccount {
  id: string;
  sendId?: string;
  currencyCode: number;
  cashbackType?: string;
  balance: number;
  creditLimit?: number;
  maskedPan?: string[];
  type?: string;
  iban?: string;
}

interface RawMonobankClientInfo {
  clientId?: string;
  name?: string;
  webHookUrl?: string;
  accounts: RawMonobankAccount[];
}

interface RawMonobankStatementItem {
  id: string;
  time: number;
  description: string;
  mcc?: number;
  originalMcc?: number;
  hold?: boolean;
  amount: number;
  operationAmount?: number;
  currencyCode: number;
  commissionRate?: number;
  cashbackAmount?: number;
  balance?: number;
  comment?: string;
}

export function iso4217ToCurrency(code: number): string {
  switch (code) {
    case 980:
      return 'UAH';
    case 840:
      return 'USD';
    case 978:
      return 'EUR';
    case 985:
      return 'PLN';
    case 826:
      return 'GBP';
    default:
      return 'UAH';
  }
}

export function formatCardName(acc: RawMonobankAccount): string {
  const typeLabel: Record<string, string> = {
    black: 'Monobank Black',
    white: 'Monobank White',
    platinum: 'Monobank Platinum',
    iron: 'Monobank Iron',
    fop: 'Monobank FOP',
    eAid: 'Monobank єПідтримка',
    yellow: 'Monobank Yellow',
  };
  const base = typeLabel[acc.type ?? ''] ?? 'Monobank';
  const masked = acc.maskedPan?.[0] ?? '';
  const digits = masked.replace(/\D/g, '').slice(-4);
  return digits ? `${base} ••${digits}` : base;
}

async function monobankGet<T>(path: string, token: string): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('Monobank API calls are available only in the Tauri desktop app.');
  }
  const raw = await invoke<string>('monobank_get', { path, token });
  return JSON.parse(raw) as T;
}

export class MonobankConnector implements BankConnector {
  readonly providerId = 'monobank';
  readonly displayName = 'Monobank Personal API';
  readonly supportsRealtimeWebhooks = true;

  async testConnection(config: BankConnectionConfig): Promise<boolean> {
    if (!config.apiToken?.trim()) return false;
    await this.fetchClientInfo(config.apiToken.trim());
    return true;
  }

  async fetchClientInfo(token: string): Promise<{
    clientName: string;
    accounts: ExternalBankAccount[];
  }> {
    const info = await monobankGet<RawMonobankClientInfo>('/personal/client-info', token.trim());
    const accounts: ExternalBankAccount[] = (info.accounts ?? []).map((acc) => ({
      externalId: acc.id,
      name: formatCardName(acc),
      currency: iso4217ToCurrency(acc.currencyCode),
      // Monobank reports balance in minor currency units (kopiyky / cents); subtract creditLimit for own funds if needed?
      // Note: Monobank `balance` includes creditLimit when creditLimit > 0? Actually Monobank API `balance` already includes creditLimit on credit cards, wait: balance is available balance, or minor units / 100. Dividing by 100 gives exact card balance shown in Monobank.
      balance: Number((acc.balance / 100).toFixed(2)),
      iban: acc.iban,
      maskedPan: acc.maskedPan?.[0],
    }));

    return {
      clientName: info.name?.trim() || 'Monobank Client',
      accounts,
    };
  }

  async fetchAccounts(config: BankConnectionConfig): Promise<ExternalBankAccount[]> {
    const token = config.apiToken?.trim();
    if (!token) throw new Error('AUTH_ERROR:401');
    const info = await this.fetchClientInfo(token);
    return info.accounts;
  }

  async fetchTransactions(
    config: BankConnectionConfig,
    accountExternalId: string,
    fromIso: string,
    toIso: string,
    accountCurrency = 'UAH'
  ): Promise<ExternalBankTransaction[]> {
    const token = config.apiToken?.trim();
    if (!token) throw new Error('AUTH_ERROR:401');

    const fromUnix = Math.floor(new Date(fromIso).getTime() / 1000);
    const toUnix = Math.floor(new Date(toIso).getTime() / 1000);
    const path = `/personal/statement/${encodeURIComponent(accountExternalId)}/${fromUnix}/${toUnix}`;

    const rows = await monobankGet<RawMonobankStatementItem[]>(path, token);
    return (rows ?? []).map((item) => {
      const minor = item.amount ?? 0;
      const desc = [item.description?.trim(), item.comment?.trim()].filter(Boolean).join(' — ');
      return {
        externalId: item.id,
        accountExternalId,
        occurredAt: new Date(item.time * 1000).toISOString(),
        amount: Number((Math.abs(minor) / 100).toFixed(2)),
        type: minor >= 0 ? 'income' : 'expense',
        currency: accountCurrency,
        description: desc || 'Monobank',
        mcc: item.mcc,
      };
    });
  }
}

export const monobankConnector = new MonobankConnector();
