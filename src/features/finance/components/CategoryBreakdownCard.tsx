import { SpendingCategoryWidget } from '../../../components/SpendingCategoryWidget';
import React, { memo, useCallback } from 'react';
import { usePreferences } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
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

export const CategoryBreakdownCard: React.FC<CategoryBreakdownCardProps> = memo(
  ({ summary, budgetUsedPct, budgetStatus, onOpenBudget, onSelectCategory }) => {
    const { locale, displayCurrency } = usePreferences();
    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );
    const items = summary?.byCategory ?? [];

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

        <SpendingCategoryWidget
          items={items}
          currency={summary?.currency ?? displayCurrency}
          locale={locale}
          onSelectCategory={onSelectCategory}
        />
      </BentoCard>
    );
  }
);
CategoryBreakdownCard.displayName = 'CategoryBreakdownCard';
