import React, { memo, useCallback } from 'react';
import { X } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { SpendingCategoryWidget } from '../../../components/SpendingCategoryWidget';
import { BentoCard } from '../../../components/bento/BentoCard';
import { CategoryIcon } from '../../../components/finance/CategoryIcon';
import { MonthlySummary } from '../../../types/analytics';
import { Category } from '../../../types/finance';

interface CategoryBreakdownCardProps {
  summary: MonthlySummary | null;
  budgetUsedPct: number | null;
  budgetStatus: 'ok' | 'warning' | 'exceeded' | 'none';
  selectedCategory?: Category | null;
  uncategorizedOnly?: boolean;
  onClearCategoryFilter?: () => void;
  onOpenBudget: () => void;
  onOpenAddExpense?: () => void;
  /** Click on a category row (null = uncategorized) — used to filter the feed. */
  onSelectCategory?: (categoryId: string | null) => void;
}

export const CategoryBreakdownCard: React.FC<CategoryBreakdownCardProps> = memo(
  ({
    summary,
    budgetUsedPct,
    budgetStatus,
    selectedCategory,
    uncategorizedOnly = false,
    onClearCategoryFilter,
    onOpenBudget,
    onOpenAddExpense,
    onSelectCategory,
  }) => {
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
      <BentoCard tone="analytics" className="p-5 flex-1 min-h-0 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-ink">
              {t('Spending by category', 'Расходы по категориям', 'Витрати за категоріями')}
            </h3>
            <p className="text-[11px] text-muted mt-0.5">
              {t('This month', 'За месяц', 'За місяць')} ({displayCurrency})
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
            {budgetUsedPct !== null ? ` (${budgetUsedPct}%)` : ''}
          </button>
        </div>

        {(selectedCategory || uncategorizedOnly) && onClearCategoryFilter && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-inset border border-accent-ink/35 px-2.5 py-1.5 text-[11px] shrink-0">
            <span className="inline-flex items-center gap-1.5 min-w-0 text-ink font-medium">
              {selectedCategory ? (
                <>
                  <CategoryIcon
                    icon={selectedCategory.icon}
                    color={selectedCategory.color}
                    variant="badge"
                    size="xs"
                  />
                  <span className="truncate">
                    {t('Filtered:', 'Фильтр:', 'Фільтр:')} {selectedCategory.name}
                  </span>
                </>
              ) : (
                <span className="truncate">
                  {t('Filtered: Uncategorized', 'Фильтр: Без категории', 'Фільтр: Без категорії')}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={onClearCategoryFilter}
              aria-label={t('Clear category filter', 'Сбросить фильтр категории', 'Скинути фільтр категорії')}
              className="p-0.5 rounded text-muted hover:text-ink shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <SpendingCategoryWidget
          items={items}
          currency={summary?.currency ?? displayCurrency}
          locale={locale}
          onSelectCategory={onSelectCategory}
          onEmptyAction={onOpenAddExpense}
        />
      </BentoCard>
    );
  }
);
CategoryBreakdownCard.displayName = 'CategoryBreakdownCard';
