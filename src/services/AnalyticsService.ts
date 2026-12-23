import {
  addDays,
  endOfDay,
  endOfMonth,
  format,
  getDaysInMonth,
  startOfDay,
  startOfMonth,
  subDays,
  subMonths,
} from 'date-fns';
import { getDateFnsLocale, tr } from '../app/i18n';
import { Locale } from '../app/navigation';
import { categoryRepository } from '../repositories/CategoryRepository';
import { transactionRepository } from '../repositories/TransactionRepository';
import { CategorySpendItem, DailySpendPoint, MonthlySummary } from '../types/analytics';
import { TransactionWithMeta } from '../types/finance';
import { budgetService } from './BudgetService';
import { currencyService } from './CurrencyService';

export const FX_TRANSFER_HASH_PREFIX = 'fx_transfer:';

const LEGACY_FX_OUT_RE = /→\s+.+\(\d+(?:[.,]\d+)?\s+[A-Z]{3}\)\s*$/;
const LEGACY_FX_IN_RE = /←\s+.+\(\d+(?:[.,]\d+)?\s+[A-Z]{3}\)\s*$/;

export function isCrossCurrencyTransferHash(importHash?: string | null): boolean {
  return typeof importHash === 'string' && importHash.startsWith(FX_TRANSFER_HASH_PREFIX);
}

/**
 * Excludes cross-currency transfer legs from income/expense analytics so moving money
 * between accounts in different currencies never inflates totalIncome or totalExpense.
 * Handles both explicitly tagged `fx_transfer:` rows and legacy paired manual rows.
 */
export function filterAnalyticsTransactions<
  T extends Pick<
    TransactionWithMeta,
    'id' | 'type' | 'currency' | 'occurred_at' | 'description' | 'category_id' | 'source' | 'import_hash'
  >,
>(transactions: T[]): T[] {
  const excludedIds = new Set<string>();
  const legacyByTimestamp = new Map<string, T[]>();

  for (const tx of transactions) {
    if (isCrossCurrencyTransferHash(tx.import_hash)) {
      excludedIds.add(tx.id);
      continue;
    }
    if (
      (tx.source ?? 'manual') === 'manual' &&
      tx.category_id === null &&
      (tx.type === 'expense' || tx.type === 'income') &&
      (LEGACY_FX_OUT_RE.test(tx.description ?? '') || LEGACY_FX_IN_RE.test(tx.description ?? ''))
    ) {
      const bucket = legacyByTimestamp.get(tx.occurred_at);
      if (bucket) bucket.push(tx);
      else legacyByTimestamp.set(tx.occurred_at, [tx]);
    }
  }

  for (const group of legacyByTimestamp.values()) {
    if (group.length < 2) continue;
    const outs = group.filter((tx) => tx.type === 'expense' && LEGACY_FX_OUT_RE.test(tx.description ?? ''));
    const ins = group.filter((tx) => tx.type === 'income' && LEGACY_FX_IN_RE.test(tx.description ?? ''));
    for (const outTx of outs) {
      const match = ins.find((inTx) => !excludedIds.has(inTx.id) && inTx.currency !== outTx.currency);
      if (match) {
        excludedIds.add(outTx.id);
        excludedIds.add(match.id);
      }
    }
  }

  if (excludedIds.size === 0) return transactions;
  return transactions.filter((tx) => !excludedIds.has(tx.id));
}

export type SpendingTrendRange = 'day' | 'week' | 'two_week' | 'month' | 'year';

export interface SpendingTrendResult {
  range: SpendingTrendRange;
  currency: string;
  totalExpense: number;
  totalIncome: number;
  points: { label: string; value: number }[];
}

function prevMonthStr(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return format(subMonths(d, 1), 'yyyy-MM');
}

function pctChange(curr: number, prev: number): number | null {
  if (prev === 0) return curr === 0 ? 0 : null;
  return Number((((curr - prev) / prev) * 100).toFixed(1));
}

class AnalyticsService {
  async getMonthlySummary(
    month: string,
    targetCurrency = 'UAH',
    locale: Locale = 'en'
  ): Promise<MonthlySummary> {
    const prevMonth = prevMonthStr(month);
    const [currentTransactionsRaw, previousTransactionsRaw, categories, budgetConfig] = await Promise.all([
      transactionRepository.findFiltered({ month, limit: null }),
      transactionRepository.findFiltered({ month: prevMonth, limit: null }),
      categoryRepository.findAllActive('name ASC'),
      budgetService.getConfig(),
    ]);
    const currentTransactions = filterAnalyticsTransactions(currentTransactionsRaw);
    const previousTransactions = filterAnalyticsTransactions(previousTransactionsRaw);
    const availableCurrencies = Array.from(
      new Set([
        'UAH',
        'USD',
        'EUR',
        targetCurrency,
        ...currentTransactions.map((tx) => tx.currency),
        ...previousTransactions.map((tx) => tx.currency),
      ])
    ).sort();

    let totalIncome = 0;
    let totalExpense = 0;
    const categoryTotals = new Map<string, number>();

    const [y, m] = month.split('-').map(Number);
    const daysCount = getDaysInMonth(new Date(y, m - 1, 1));
    const dailyMap = new Map<number, DailySpendPoint>();
    for (let day = 1; day <= daysCount; day++) {
      const dd = String(day).padStart(2, '0');
      dailyMap.set(day, { day, date: `${month}-${dd}`, expense: 0, income: 0 });
    }

    for (const tx of currentTransactions) {
      const converted = currencyService.convert(tx.amount, tx.currency, targetCurrency);
      const dayNum = Number(tx.occurred_at.slice(8, 10));
      const dayPoint = dailyMap.get(dayNum);

      if (tx.type === 'income') {
        totalIncome += converted;
        if (dayPoint) dayPoint.income += converted;
      } else if (tx.type === 'expense') {
        totalExpense += converted;
        if (dayPoint) dayPoint.expense += converted;
        const catKey = tx.category_id ?? '__uncategorized__';
        categoryTotals.set(catKey, (categoryTotals.get(catKey) ?? 0) + converted);
      }
    }

    let prevTotalIncome = 0;
    let prevTotalExpense = 0;
    for (const tx of previousTransactions) {
      const converted = currencyService.convert(tx.amount, tx.currency, targetCurrency);
      if (tx.type === 'income') prevTotalIncome += converted;
      else if (tx.type === 'expense') prevTotalExpense += converted;
    }

    const catById = new Map(categories.map((c) => [c.id, c]));
    const byCategory: CategorySpendItem[] = [];
    const uncatLabel = tr(locale, 'Uncategorized', 'Без категории', 'Без категорії');

    for (const [catKey, amount] of categoryTotals.entries()) {
      const cat = catKey === '__uncategorized__' ? null : (catById.get(catKey) ?? null);
      const limit =
        cat?.monthly_limit !== null && cat?.monthly_limit !== undefined
          ? Number(currencyService.convert(cat.monthly_limit, 'UAH', targetCurrency).toFixed(2))
          : null;
      const limitUsagePercent = limit && limit > 0 ? Number(((amount / limit) * 100).toFixed(1)) : null;
      let limitStatus: CategorySpendItem['limitStatus'] = 'none';
      if (limitUsagePercent !== null) {
        if (limitUsagePercent >= 100) limitStatus = 'exceeded';
        else if (limitUsagePercent >= 80) limitStatus = 'warning';
        else limitStatus = 'ok';
      }

      byCategory.push({
        categoryId: cat?.id ?? null,
        categoryName: cat?.name ?? uncatLabel,
        color: cat?.color ?? '#94a3b8',
        icon: cat?.icon ?? 'tag',
        amount: Number(amount.toFixed(2)),
        percentage: totalExpense > 0 ? Number(((amount / totalExpense) * 100).toFixed(1)) : 0,
        monthlyLimit: limit,
        limitUsagePercent,
        limitStatus,
      });
    }

    byCategory.sort((a, b) => b.amount - a.amount);

    const budgetProgress: CategorySpendItem[] = categories
      .filter((c) => c.type === 'expense' && c.monthly_limit !== null && c.monthly_limit > 0)
      .map((cat) => {
        const amount = categoryTotals.get(cat.id) ?? 0;
        const limit = Number(currencyService.convert(cat.monthly_limit!, 'UAH', targetCurrency).toFixed(2));
        const limitUsagePercent = limit > 0 ? Number(((amount / limit) * 100).toFixed(1)) : 0;
        const limitStatus: CategorySpendItem['limitStatus'] =
          limitUsagePercent >= 100 ? 'exceeded' : limitUsagePercent >= 80 ? 'warning' : 'ok';
        return {
          categoryId: cat.id,
          categoryName: cat.name,
          color: cat.color,
          icon: cat.icon,
          amount: Number(amount.toFixed(2)),
          percentage: totalExpense > 0 ? Number(((amount / totalExpense) * 100).toFixed(1)) : 0,
          monthlyLimit: limit,
          limitUsagePercent,
          limitStatus,
        };
      })
      .sort((a, b) => (b.limitUsagePercent ?? 0) - (a.limitUsagePercent ?? 0));

    const categorySumUah = categories
      .filter((c) => c.type === 'expense' && (c.monthly_limit ?? 0) > 0)
      .reduce((sum, c) => sum + (c.monthly_limit ?? 0), 0);

    const overallResolved = budgetService.resolveEffectiveLimit(
      budgetConfig,
      month,
      targetCurrency,
      categorySumUah
    );
    const overallBudgetLimit =
      overallResolved.amount !== null ? Number(overallResolved.amount.toFixed(2)) : null;
    const overallBudgetUsagePercent =
      overallBudgetLimit && overallBudgetLimit > 0
        ? Number(((totalExpense / overallBudgetLimit) * 100).toFixed(1))
        : null;
    const overallBudgetStatus: MonthlySummary['overallBudgetStatus'] =
      overallBudgetUsagePercent === null
        ? 'none'
        : overallBudgetUsagePercent >= 100
          ? 'exceeded'
          : overallBudgetUsagePercent >= 80
            ? 'warning'
            : 'ok';

    const netBalance = totalIncome - totalExpense;
    const prevNetBalance = prevTotalIncome - prevTotalExpense;

    return {
      month,
      currency: targetCurrency,
      availableCurrencies,
      totalIncome: Number(totalIncome.toFixed(2)),
      totalExpense: Number(totalExpense.toFixed(2)),
      netBalance: Number(netBalance.toFixed(2)),
      prevTotalIncome: Number(prevTotalIncome.toFixed(2)),
      prevTotalExpense: Number(prevTotalExpense.toFixed(2)),
      prevNetBalance: Number(prevNetBalance.toFixed(2)),
      incomeChangePercent: pctChange(totalIncome, prevTotalIncome),
      expenseChangePercent: pctChange(totalExpense, prevTotalExpense),
      netChangeDelta: Number((netBalance - prevNetBalance).toFixed(2)),
      byCategory,
      dailySeries: Array.from(dailyMap.values()).map((pt) => ({
        ...pt,
        expense: Number(pt.expense.toFixed(2)),
        income: Number(pt.income.toFixed(2)),
      })),
      budgetProgress,
      overallBudgetLimit,
      overallBudgetSource: overallResolved.source,
      overallBudgetUsagePercent,
      overallBudgetStatus,
    };
  }

  async getSpendingTrend(
    range: SpendingTrendRange,
    targetCurrency = 'UAH',
    locale: Locale = 'en'
  ): Promise<SpendingTrendResult> {
    const now = new Date();
    const dfLocale = getDateFnsLocale(locale);
    let fromDate: Date;
    let toDate: Date;

    if (range === 'day') {
      fromDate = startOfDay(now);
      toDate = endOfDay(now);
    } else if (range === 'week') {
      fromDate = subDays(startOfDay(now), 6);
      toDate = endOfDay(now);
    } else if (range === 'two_week') {
      fromDate = subDays(startOfDay(now), 13);
      toDate = endOfDay(now);
    } else if (range === 'month') {
      fromDate = subDays(startOfDay(now), 29);
      toDate = endOfDay(now);
    } else {
      fromDate = startOfMonth(subMonths(now, 11));
      toDate = endOfMonth(now);
    }

    const txsRaw = await transactionRepository.findFiltered({
      fromIso: fromDate.toISOString(),
      toIso: toDate.toISOString(),
      limit: null,
    });
    const txs = filterAnalyticsTransactions(txsRaw);

    let totalExpense = 0;
    let totalIncome = 0;

    if (range === 'day') {
      const buckets = Array.from({ length: 8 }, (_, idx) => ({
        label: `${String(idx * 3).padStart(2, '0')}:00 · ${targetCurrency}`,
        value: 0,
      }));
      for (const tx of txs) {
        const converted = currencyService.convert(tx.amount, tx.currency, targetCurrency);
        if (tx.type === 'income') {
          totalIncome += converted;
        } else if (tx.type === 'expense') {
          totalExpense += converted;
          const hour = new Date(tx.occurred_at).getHours();
          const bucketIdx = Math.min(7, Math.max(0, Math.floor(hour / 3)));
          buckets[bucketIdx].value += converted;
        }
      }
      return {
        range,
        currency: targetCurrency,
        totalExpense: Number(totalExpense.toFixed(2)),
        totalIncome: Number(totalIncome.toFixed(2)),
        points: buckets.map((b) => ({ ...b, value: Number(b.value.toFixed(2)) })),
      };
    }

    if (range === 'year') {
      const buckets: { key: string; label: string; value: number }[] = [];
      const bucketMap = new Map<string, number>();
      for (let i = 11; i >= 0; i--) {
        const d = startOfMonth(subMonths(now, i));
        const key = format(d, 'yyyy-MM');
        bucketMap.set(key, buckets.length);
        buckets.push({
          key,
          label: `${format(d, 'MMM yy', { locale: dfLocale })} · ${targetCurrency}`,
          value: 0,
        });
      }
      for (const tx of txs) {
        const converted = currencyService.convert(tx.amount, tx.currency, targetCurrency);
        if (tx.type === 'income') {
          totalIncome += converted;
        } else if (tx.type === 'expense') {
          totalExpense += converted;
          const key = format(new Date(tx.occurred_at), 'yyyy-MM');
          const idx = bucketMap.get(key);
          if (idx !== undefined) buckets[idx].value += converted;
        }
      }
      return {
        range,
        currency: targetCurrency,
        totalExpense: Number(totalExpense.toFixed(2)),
        totalIncome: Number(totalIncome.toFixed(2)),
        points: buckets.map(({ label, value }) => ({
          label,
          value: Number(value.toFixed(2)),
        })),
      };
    }

    const totalDays = range === 'week' ? 7 : range === 'two_week' ? 14 : 30;
    const buckets: { key: string; label: string; value: number }[] = [];
    const bucketMap = new Map<string, number>();
    for (let i = 0; i < totalDays; i++) {
      const d = addDays(fromDate, i);
      const key = format(d, 'yyyy-MM-dd');
      const dateStr =
        locale === 'ru' || locale === 'uk' ? format(d, 'dd.MM') : format(d, 'dd MMM', { locale: dfLocale });
      bucketMap.set(key, buckets.length);
      buckets.push({
        key,
        label: `${dateStr} · ${targetCurrency}`,
        value: 0,
      });
    }

    for (const tx of txs) {
      const converted = currencyService.convert(tx.amount, tx.currency, targetCurrency);
      if (tx.type === 'income') {
        totalIncome += converted;
      } else if (tx.type === 'expense') {
        totalExpense += converted;
        const key = format(new Date(tx.occurred_at), 'yyyy-MM-dd');
        const idx = bucketMap.get(key);
        if (idx !== undefined) buckets[idx].value += converted;
      }
    }

    return {
      range,
      currency: targetCurrency,
      totalExpense: Number(totalExpense.toFixed(2)),
      totalIncome: Number(totalIncome.toFixed(2)),
      points: buckets.map(({ label, value }) => ({
        label,
        value: Number(value.toFixed(2)),
      })),
    };
  }
}

export const analyticsService = new AnalyticsService();
