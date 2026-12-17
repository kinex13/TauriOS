import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../db/client';

const FX_STORAGE_KEY = 'lifeos_fx_rates_v1';
const FX_TTL_MS = 6 * 60 * 60 * 1000;

export const SUPPORTED_DISPLAY_CURRENCIES = ['UAH', 'USD', 'EUR'] as const;
export type DisplayCurrency = (typeof SUPPORTED_DISPLAY_CURRENCIES)[number] | string;

export interface FxRatesSnapshot {
  ratesToUah: Record<string, number>;
  updatedAt: string | null;
  source: 'default' | 'NBU' | 'PrivatBank';
}

const DEFAULT_RATES_TO_UAH: Record<string, number> = {
  UAH: 1,
  USD: 41.5,
  EUR: 44.8,
  PLN: 10.3,
  GBP: 52.4,
};

interface RawNbuItem {
  cc?: string;
  rate?: number;
}

interface RawPrivatRateItem {
  ccy?: string;
  base_ccy?: string;
  buy?: string;
  sale?: string;
}

function readCachedRates(): FxRatesSnapshot {
  try {
    const raw = localStorage.getItem(FX_STORAGE_KEY);
    if (!raw) {
      return { ratesToUah: { ...DEFAULT_RATES_TO_UAH }, updatedAt: null, source: 'default' };
    }
    const parsed = JSON.parse(raw) as Partial<FxRatesSnapshot>;
    const rates = { ...DEFAULT_RATES_TO_UAH, ...(parsed.ratesToUah ?? {}), UAH: 1 };
    const src = parsed.source === 'NBU' || parsed.source === 'PrivatBank' ? parsed.source : 'default';
    return {
      ratesToUah: rates,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      source: src,
    };
  } catch {
    return { ratesToUah: { ...DEFAULT_RATES_TO_UAH }, updatedAt: null, source: 'default' };
  }
}

function saveCachedRates(snapshot: FxRatesSnapshot): void {
  try {
    localStorage.setItem(FX_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage failures
  }
}

class CurrencyService {
  private snapshot: FxRatesSnapshot = readCachedRates();

  getRatesSnapshot(): FxRatesSnapshot {
    return this.snapshot;
  }

  isStale(): boolean {
    if (!this.snapshot.updatedAt) return true;
    const ts = new Date(this.snapshot.updatedAt).getTime();
    if (!Number.isFinite(ts)) return true;
    return Date.now() - ts > FX_TTL_MS;
  }

  async refreshRates(): Promise<FxRatesSnapshot> {
    if (!isTauriRuntime()) {
      return this.snapshot;
    }

    const raw = await invoke<string>('fetch_exchange_rates');
    const parsed = JSON.parse(raw) as { source?: string; data?: unknown[] };
    const nextRates: Record<string, number> = { ...this.snapshot.ratesToUah, UAH: 1 };

    if (parsed.source === 'NBU' && Array.isArray(parsed.data)) {
      for (const item of parsed.data as RawNbuItem[]) {
        const code = item.cc?.trim().toUpperCase();
        if (code && typeof item.rate === 'number' && Number.isFinite(item.rate) && item.rate > 0) {
          nextRates[code] = Number(item.rate.toFixed(4));
        }
      }
    } else if (Array.isArray(parsed.data)) {
      for (const item of parsed.data as RawPrivatRateItem[]) {
        const code = item.ccy?.trim().toUpperCase();
        const base = item.base_ccy?.trim().toUpperCase();
        const buy = Number(item.buy);
        const sale = Number(item.sale);
        if (code && base === 'UAH' && Number.isFinite(buy) && Number.isFinite(sale) && buy > 0 && sale > 0) {
          nextRates[code] = Number(((buy + sale) / 2).toFixed(4));
        }
      }
    }

    const updated: FxRatesSnapshot = {
      ratesToUah: nextRates,
      updatedAt: new Date().toISOString(),
      source: parsed.source === 'NBU' ? 'NBU' : 'PrivatBank',
    };
    this.snapshot = updated;
    saveCachedRates(updated);
    return updated;
  }

  getRateToUah(currency: string): number {
    const code = currency.trim().toUpperCase();
    return this.snapshot.ratesToUah[code] ?? 1;
  }

  getRate(fromCurrency: string, toCurrency: string): number {
    const from = fromCurrency.trim().toUpperCase();
    const to = toCurrency.trim().toUpperCase();
    if (from === to) return 1;
    const rateFrom = this.getRateToUah(from);
    const rateTo = this.getRateToUah(to);
    if (!rateTo) return 1;
    return rateFrom / rateTo;
  }

  convert(amount: number, fromCurrency: string, toCurrency: string): number {
    if (!Number.isFinite(amount)) return 0;
    const from = fromCurrency.trim().toUpperCase();
    const to = toCurrency.trim().toUpperCase();
    if (from === to) return amount;
    return amount * this.getRate(from, to);
  }
}

export const currencyService = new CurrencyService();
