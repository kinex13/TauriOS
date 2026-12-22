import React, { memo, useCallback } from 'react';
import { motion } from 'framer-motion';
import { usePreferences } from '../../../app/LifeOSContext';
import { getIntlLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { MonthlySummary } from '../../../types/analytics';

interface CategoryBreakdownCardProps {
  summary: MonthlySummary | null;
  budgetUsedPct: number | null;
  budgetStatus: 'ok' | 'warning' | 'exceeded' | 'none';
  onOpenBudget: () => void;
  /** Click on a category row (null = uncategorized) — used to filter the feed. */
  onSelectCategory?: (categoryId: string | null) => void;
}

/** Month spending structure as a readable list: dot · full name · amount · share (no truncated chart labels). */
export const CategoryBreakdownCard: React.FC<CategoryBreakdownCardProps> = memo(
  ({ summary, budgetUsedPct, budgetStatus, onOpenBudget, onSelectCategory }) => {
    const { locale, displayCurrency } = usePreferences();
    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );
    const intlLoc = getIntlLocale(locale);
    const items = summary?.byCategory ?? [];
    const maxShare = Math.max(1, ...items.map((c) => c.percentage));

    const budgetLabel =
      budgetUsedPct === null
        ? t('Set budget', 'Задать лимит', 'Задати ліміт')
        : budgetUsedPct >= 100
          ? t('Over budget', 'Бюджет превышен', 'Бюджет перевищено')
          : budgetUsedPct >= 80
            ? t('Near limit', 'Почти лимит', 'Майже ліміт')
            : t('On track', 'В норме', 'У нормі');

    return (
      <BentoCard className="p-5 flex-1 min-h-0 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-ink">
              {t('Spending by category', 'Расходы по категориям', 'Витрати за категоріями')}
            </h3>
            <p className="text-[11px] text-muted mt-0.5">
              {t('This month', 'За месяц', 'За місяць')} · {displayCurrency}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenBudget}
            className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
              budgetStatus === 'exceeded'
                ? 'bg-danger/10 text-danger border-danger/40 hover:bg-danger/15'
                : budgetStatus === 'warning'
                  ? 'bg-warn/15 text-warn border-warn/40 hover:bg-warn/20'
                  : 'bg-accent/20 text-accent-ink border-accent/60 hover:bg-accent/30'
            }`}
          >
            {budgetLabel}
            {budgetUsedPct !== null ? ` · ${budgetUsedPct}%` : ''}
          </button>
        </div>

        {items.length === 0 ? (
          <div className="flex-1 min-h-[120px] flex items-center justify-center text-xs text-muted">
            {t('No expenses this month', 'Нет расходов в этом месяце', 'Немає витрат цього місяця')}
          </div>
        ) : (
          <ul className="flex-1 min-h-0 overflow-y-auto scroll-fade-y pb-5 -mr-1 pr-1 space-y-1">
            {items.map((c, i) => {
              const uncategorized = c.categoryId === null;
              const Row = onSelectCategory ? 'button' : 'div';
              return (
                <li key={c.categoryId ?? 'none'}>
                  <Row
                    {...(onSelectCategory
                      ? { type: 'button' as const, onClick: () => onSelectCategory(c.categoryId) }
                      : {})}
                    className="bento-row w-full text-left px-2 py-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1.5"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: uncategorized ? 'rgb(var(--faint))' : c.color }}
                    />
                    <span className="text-[13px] text-ink truncate">{c.categoryName}</span>
                    <span className="text-[12.5px] tabular-nums text-ink">
                      {c.amount.toLocaleString(intlLoc, { maximumFractionDigits: 0 })}{' '}
                      <span className="text-muted">· {Math.round(c.percentage)}%</span>
                    </span>
                    <span className="col-span-3 h-1.5 rounded-full bg-inset overflow-hidden">
                      <motion.span
                        className="block h-full rounded-full"
                        style={{ backgroundColor: uncategorized ? 'rgb(var(--faint))' : c.color }}
                        initial={{ width: 0 }}
                        animate={{ width: `${(c.percentage / maxShare) * 100}%` }}
                        transition={{ duration: 0.45, delay: i * 0.03, ease: [0.22, 1, 0.36, 1] }}
                      />
                    </span>
                  </Row>
                </li>
              );
            })}
          </ul>
        )}
      </BentoCard>
    );
  }
);
CategoryBreakdownCard.displayName = 'CategoryBreakdownCard';
