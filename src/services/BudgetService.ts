import { settingsRepository } from '../repositories/SettingsRepository';
import { currencyService } from './CurrencyService';

const MONTHLY_BUDGET_CONFIG_KEY = 'monthly_budget_config_v1';

export interface BudgetAmount {
  amount: number;
  currency: string;
}

export type MonthlyBudgetSource = 'month_override' | 'default' | 'categories' | 'none';

export interface MonthlyBudgetConfig {
  defaultLimit: BudgetAmount | null;
  monthOverrides: Record<string, BudgetAmount>;
}

export interface ResolvedMonthlyBudget {
  amount: number | null;
  source: MonthlyBudgetSource;
  rawOverride: BudgetAmount | null;
  rawDefault: BudgetAmount | null;
}

function normalizeBudgetAmount(raw: unknown): BudgetAmount | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as { amount?: unknown; currency?: unknown };
  const amount = Number(candidate.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const currency =
    typeof candidate.currency === 'string' && candidate.currency.trim().length > 0
      ? candidate.currency.trim().toUpperCase()
      : 'UAH';
  return {
    amount: Number(amount.toFixed(2)),
    currency,
  };
}

function normalizeConfig(raw: unknown): MonthlyBudgetConfig {
  if (!raw || typeof raw !== 'object') {
    return { defaultLimit: null, monthOverrides: {} };
  }
  const obj = raw as { defaultLimit?: unknown; monthOverrides?: unknown };
  const defaultLimit = normalizeBudgetAmount(obj.defaultLimit);
  const monthOverrides: Record<string, BudgetAmount> = {};

  if (obj.monthOverrides && typeof obj.monthOverrides === 'object') {
    for (const [monthKey, val] of Object.entries(obj.monthOverrides as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}$/.test(monthKey)) continue;
      const normalized = normalizeBudgetAmount(val);
      if (normalized) {
        monthOverrides[monthKey] = normalized;
      }
    }
  }

  return { defaultLimit, monthOverrides };
}

class BudgetService {
  async getConfig(): Promise<MonthlyBudgetConfig> {
    const raw = await settingsRepository.get(MONTHLY_BUDGET_CONFIG_KEY);
    if (!raw) {
      return { defaultLimit: null, monthOverrides: {} };
    }
    try {
      return normalizeConfig(JSON.parse(raw));
    } catch {
      return { defaultLimit: null, monthOverrides: {} };
    }
  }

  async saveConfig(config: MonthlyBudgetConfig): Promise<void> {
    const normalized = normalizeConfig(config);
    await settingsRepository.set(MONTHLY_BUDGET_CONFIG_KEY, JSON.stringify(normalized));
  }

  resolveEffectiveLimit(
    config: MonthlyBudgetConfig,
    month: string,
    targetCurrency: string,
    categorySumUah: number
  ): ResolvedMonthlyBudget {
    const rawOverride = config.monthOverrides[month] ?? null;
    const rawDefault = config.defaultLimit ?? null;

    if (rawOverride && rawOverride.amount > 0) {
      return {
        amount: currencyService.convert(rawOverride.amount, rawOverride.currency, targetCurrency),
        source: 'month_override',
        rawOverride,
        rawDefault,
      };
    }

    if (rawDefault && rawDefault.amount > 0) {
      return {
        amount: currencyService.convert(rawDefault.amount, rawDefault.currency, targetCurrency),
        source: 'default',
        rawOverride,
        rawDefault,
      };
    }

    if (Number.isFinite(categorySumUah) && categorySumUah > 0) {
      return {
        amount: currencyService.convert(categorySumUah, 'UAH', targetCurrency),
        source: 'categories',
        rawOverride,
        rawDefault,
      };
    }

    return {
      amount: null,
      source: 'none',
      rawOverride,
      rawDefault,
    };
  }

  async setOverallLimit(
    scope: 'default' | 'month',
    month: string,
    amount: number | null,
    currency: string
  ): Promise<MonthlyBudgetConfig> {
    const current = await this.getConfig();
    const cleanCurrency = currency.trim().toUpperCase() || 'UAH';
    const validAmount =
      amount !== null && Number.isFinite(amount) && amount > 0 ? Number(amount.toFixed(2)) : null;

    const next: MonthlyBudgetConfig = {
      defaultLimit: current.defaultLimit,
      monthOverrides: { ...current.monthOverrides },
    };

    if (scope === 'month') {
      if (validAmount !== null) {
        next.monthOverrides[month] = { amount: validAmount, currency: cleanCurrency };
      } else {
        delete next.monthOverrides[month];
      }
    } else {
      next.defaultLimit = validAmount !== null ? { amount: validAmount, currency: cleanCurrency } : null;
    }

    await this.saveConfig(next);
    return next;
  }
}

export const budgetService = new BudgetService();
