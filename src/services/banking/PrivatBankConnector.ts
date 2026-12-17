import { invoke } from '@tauri-apps/api/core';
import { format, subDays } from 'date-fns';
import { isTauriRuntime } from '../../db/client';
import {
  BankConnectionConfig,
  BankConnector,
  ExternalBankAccount,
  ExternalBankTransaction,
} from './BankConnector';

interface RawPrivatBalanceItem {
  acc?: string;
  currency?: string;
  balanceOut?: string | number;
  balanceIn?: string | number;
  nameACC?: string;
  dpd?: string;
  state?: string;
}

interface RawPrivatBalanceResponse {
  status?: string;
  type?: string;
  exist_next_page?: boolean;
  next_page_id?: string;
  balances?: RawPrivatBalanceItem[];
  message?: string;
}

interface RawPrivatTxItem {
  ID?: string;
  NUM_DOC?: string;
  TRANTYPE?: string;
  SUM?: string | number;
  SUM_E?: string | number;
  CCY?: string;
  OSND?: string;
  AUT_CNTR_NAM?: string;
  DATE_TIME_DAT_OD_TIM_P?: string;
  DAT_OD?: string;
  TIM_P?: string;
  REF?: string;
  REFN?: string;
}

interface RawPrivatTxResponse {
  status?: string;
  exist_next_page?: boolean;
  next_page_id?: string;
  transactions?: RawPrivatTxItem[];
  message?: string;
}

async function privatbankGet<T>(path: string, token: string): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('PrivatBank API calls are available only in the Tauri desktop app.');
  }
  const raw = await invoke<string>('privatbank_get', { path, token });
  const parsed = JSON.parse(raw) as T & { status?: string; message?: string };
  if (parsed.status && parsed.status.toUpperCase() === 'ERROR') {
    const msg = parsed.message || 'PrivatBank API error';
    if (msg.toLowerCase().includes('token') || msg.toLowerCase().includes('auth')) {
      throw new Error(`AUTH_ERROR: ${msg}`);
    }
    throw new Error(msg);
  }
  return parsed;
}

function toPrivatDate(date: Date): string {
  return format(date, 'dd-MM-yyyy');
}

function parsePrivatDateTime(dateTimeStr?: string, dateOnlyStr?: string, timeOnlyStr?: string): string {
  const combined = (dateTimeStr || [dateOnlyStr, timeOnlyStr].filter(Boolean).join(' ')).trim();
  const match = combined.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (match) {
    const [, dd, mm, yyyy, hh = '12', min = '00', ss = '00'] = match;
    const d = new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}`);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const isoCandidate = new Date(combined);
  if (!Number.isNaN(isoCandidate.getTime())) return isoCandidate.toISOString();
  return new Date().toISOString();
}

export class PrivatBankConnector implements BankConnector {
  readonly providerId = 'privatbank';
  readonly displayName = 'PrivatBank Personal API';
  readonly supportsRealtimeWebhooks = false;

  async testConnection(config: BankConnectionConfig): Promise<boolean> {
    if (!config.apiToken?.trim()) return false;
    await this.fetchAccounts(config);
    return true;
  }

  async fetchClientAccounts(
    token: string,
    optionalIban?: string
  ): Promise<{ clientName: string; accounts: ExternalBankAccount[] }> {
    const startDate = toPrivatDate(subDays(new Date(), 3));
    const ibanParam = optionalIban?.trim() ? `&acc=${encodeURIComponent(optionalIban.trim())}` : '';
    const byAcc = new Map<string, RawPrivatBalanceItem>();

    let nextId: string | undefined;
    for (let page = 0; page < 5; page++) {
      const followParam = nextId ? `&followId=${encodeURIComponent(nextId)}` : '';
      const path = `/api/statements/balance?startDate=${startDate}${ibanParam}${followParam}`;
      const res = await privatbankGet<RawPrivatBalanceResponse>(path, token.trim());
      for (const item of res.balances ?? []) {
        const acc = item.acc?.trim();
        if (!acc) continue;
        byAcc.set(acc, item);
      }
      if (!res.exist_next_page || !res.next_page_id) break;
      nextId = res.next_page_id;
    }

    const accounts: ExternalBankAccount[] = [];
    let detectedName = '';

    for (const [acc, item] of byAcc.entries()) {
      const rawBal = Number(item.balanceOut ?? item.balanceIn ?? 0);
      const balance = Number.isFinite(rawBal) ? Number(rawBal.toFixed(2)) : 0;
      const currency = (item.currency || 'UAH').trim().toUpperCase();
      const holder = item.nameACC?.trim() || '';
      if (!detectedName && holder) detectedName = holder;
      const suffix = acc.slice(-4);
      accounts.push({
        externalId: acc,
        name: `PrivatBank ${currency} ••${suffix}`,
        currency,
        balance,
        iban: acc,
      });
    }

    return {
      clientName: detectedName || 'PrivatBank Client',
      accounts,
    };
  }

  async fetchAccounts(config: BankConnectionConfig): Promise<ExternalBankAccount[]> {
    const token = config.apiToken?.trim();
    if (!token) throw new Error('AUTH_ERROR:401');
    const info = await this.fetchClientAccounts(token);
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

    const startDate = toPrivatDate(new Date(fromIso));
    const endDate = toPrivatDate(new Date(toIso));
    const items: ExternalBankTransaction[] = [];

    let followId: string | undefined;
    for (let page = 0; page < 10; page++) {
      const followParam = followId ? `&followId=${encodeURIComponent(followId)}` : '';
      const path = `/api/statements/transactions?startDate=${startDate}&endDate=${endDate}&acc=${encodeURIComponent(
        accountExternalId
      )}&limit=100${followParam}`;

      const res = await privatbankGet<RawPrivatTxResponse>(path, token);
      for (const tx of res.transactions ?? []) {
        const rawAmt = Number(tx.SUM ?? tx.SUM_E ?? 0);
        const amount = Number.isFinite(rawAmt) ? Number(Math.abs(rawAmt).toFixed(2)) : 0;
        if (amount <= 0) continue;

        const isIncome = (tx.TRANTYPE || '').toUpperCase() === 'C';
        const desc = [tx.AUT_CNTR_NAM?.trim(), tx.OSND?.trim()].filter(Boolean).join(' — ');
        const extId = (tx.ID || tx.REF || tx.REFN || `${tx.NUM_DOC ?? 'pb'}-${tx.DAT_OD ?? ''}-${amount}`).trim();

        items.push({
          externalId: extId,
          accountExternalId,
          occurredAt: parsePrivatDateTime(tx.DATE_TIME_DAT_OD_TIM_P, tx.DAT_OD, tx.TIM_P),
          amount,
          type: isIncome ? 'income' : 'expense',
          currency: (tx.CCY || accountCurrency).trim().toUpperCase(),
          description: desc || 'PrivatBank',
        });
      }

      if (!res.exist_next_page || !res.next_page_id) break;
      followId = res.next_page_id;
    }

    return items;
  }
}

export const privatBankConnector = new PrivatBankConnector();
