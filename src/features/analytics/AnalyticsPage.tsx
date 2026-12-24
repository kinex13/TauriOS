import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addMonths, format, parseISO, subMonths } from 'date-fns';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { getDateFnsLocale, getIntlLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { WidgetErrorBoundary } from '../../app/ScreenErrorBoundary';
import { SpendingCategoryWidget } from '../../components/SpendingCategoryWidget';
import { BentoCard } from '../../components/bento/BentoCard';
import { CrispAreaChart, CrispAreaPoint } from '../../components/charts/CrispAreaChart';
import { CategoryIcon } from '../../components/finance/CategoryIcon';
import { SoftSelect } from '../../components/ui/SoftSelect';
import { analyticsService } from '../../services/AnalyticsService';
import { currencyService, SUPPORTED_DISPLAY_CURRENCIES } from '../../services/CurrencyService';
import { MonthlySummary } from '../../types/analytics';
import { MonthlyBudgetModal } from '../finance/MonthlyBudgetModal';

const UNCAT_KEY = '__uncategorized__';

export const AnalyticsPage: React.FC = () => {
  const { locale, displayCurrency, setDisplayCurrency, fxRates, fxLoading, refreshFxRates } =
    usePreferences();
  const { revision } = useWorkspace();
  const [month, setMonth] = useState(() => format(new Date(), 'yyyy-MM'));
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<string | null>(null);
  const loadVersion = useRef(0);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);
  const dateLocale = getDateFnsLocale(locale);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setError(null);
    try {
      const data = await analyticsService.getMonthlySummary(month, displayCurrency, locale);
      if (version !== loadVersion.current) return;
      setSummary(data);
    } catch (cause) {
      if (version === loadVersion.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : t(
                'Could not load analytics.',
                'Не удалось загрузить аналитику.',
                'Не вдалося завантажити аналітику.'
              )
        );
      }
    }
  }, [month, displayCurrency, locale, t]);

  useEffect(() => {
    void load();
  }, [load, revision, fxRates]);

  useEffect(() => {
    setSelectedCategoryKey(null);
  }, [month]);

  const monthTitle = format(parseISO(`${month}-01`), 'LLLL yyyy', { locale: dateLocale });

  const formatMoney = useCallback(
    (val: number) =>
      `${val.toLocaleString(intlLoc, {
        maximumFractionDigits: 0,
      })} ${displayCurrency}`,
    [intlLoc, displayCurrency]
  );

  const currencyChoices = Array.from(
    new Set([...SUPPORTED_DISPLAY_CURRENCIES, ...(summary?.availableCurrencies ?? [])])
  );

  const dailyChartPoints = useMemo<CrispAreaPoint[]>(() => {
    if (!summary) return [];
    const todayIso = format(new Date(), 'yyyy-MM-dd');
    return summary.dailySeries
      .filter((point) => point.date <= todayIso)
      .map((point) => {
        const dt = parseISO(point.date);
        return {
          label: String(point.day),
          tooltipLabel: format(dt, 'd MMM yyyy', { locale: dateLocale }),
          value: point.expense,
        };
      });
  }, [summary, dateLocale]);

  const selectedCategoryItem = useMemo(() => {
    if (!summary || !selectedCategoryKey) return null;
    if (selectedCategoryKey === UNCAT_KEY) {
      return summary.byCategory.find((item) => item.categoryId === null) ?? null;
    }
    return summary.byCategory.find((item) => item.categoryId === selectedCategoryKey) ?? null;
  }, [summary, selectedCategoryKey]);

  const handleSelectCategory = useCallback((catId: string | null) => {
    const key = catId ?? UNCAT_KEY;
    setSelectedCategoryKey((prev) => (prev === key ? null : key));
  }, []);

  return (
    <div className="space-y-5">
      {/* Compact Month Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-sm font-semibold capitalize text-ink">
            {t(`Monthly report — ${monthTitle}`, `Отчёт за ${monthTitle}`, `Звіт за ${monthTitle}`)}
          </h1>
          {displayCurrency !== 'UAH' && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-inset border border-line text-[11px] text-muted tabular-nums">
              <span>
                1 {displayCurrency} = {currencyService.getRate(displayCurrency, 'UAH').toFixed(2)} UAH
              </span>
              <span className="text-faint">({fxRates.source})</span>
              <button
                type="button"
                disabled={fxLoading}
                onClick={() => void refreshFxRates()}
                title={t('Update exchange rates', 'Обновить курсы валют', 'Оновити курси валют')}
                className="text-accent-ink hover:opacity-80"
              >
                <RefreshCw className={`w-3 h-3 ${fxLoading ? 'animate-spin' : ''}`} />
              </button>
            </span>
          )}
        </div>

        <div className="inline-flex items-center gap-1 rounded-full bg-card border border-line p-1">
          <SoftSelect
            variant="pill"
            ariaLabel={t('Report currency', 'Валюта отчёта', 'Валюта звіту')}
            value={displayCurrency}
            onChange={(val) => setDisplayCurrency(val)}
            menuMinWidth={110}
            className="border-0 bg-inset rounded-full h-7"
            options={currencyChoices.map((value) => ({ value, label: value }))}
          />
          <button
            type="button"
            onClick={() => setMonth(format(subMonths(parseISO(`${month}-01`), 1), 'yyyy-MM'))}
            aria-label={t('Previous month', 'Предыдущий месяц', 'Попередній місяць')}
            className="p-1.5 rounded-full hover:bg-inset text-muted hover:text-ink transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-3 text-xs font-medium capitalize text-ink">{monthTitle}</span>
          <button
            type="button"
            onClick={() => setMonth(format(addMonths(parseISO(`${month}-01`), 1), 'yyyy-MM'))}
            aria-label={t('Next month', 'Следующий месяц', 'Наступний місяць')}
            className="p-1.5 rounded-full hover:bg-inset text-muted hover:text-ink transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {!summary && (
        <BentoCard tone="analytics" className="p-5 text-sm text-muted">
          <p role={error ? 'alert' : 'status'}>
            {error ?? t('Loading analytics…', 'Загрузка аналитики…', 'Завантаження аналітики…')}
          </p>
          {error && (
            <button type="button" onClick={() => void load()} className="mt-3 text-info">
              {t('Retry', 'Повторить', 'Повторити')}
            </button>
          )}
        </BentoCard>
      )}

      {summary && (
        <>
          {/* 3-Column KPI Bento Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <BentoCard tone="income" className="p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('Total Income', 'Общий доход', 'Загальний дохід')}</span>
                <TrendingUp className="w-4 h-4 text-accent-ink" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-2 text-accent-ink">
                +{formatMoney(summary.totalIncome)}
              </div>
              <div className="text-[11px] text-muted mt-1.5 tabular-nums">
                {summary.incomeChangePercent !== null
                  ? `${summary.incomeChangePercent >= 0 ? '+' : ''}${summary.incomeChangePercent}% ${t('vs previous month', 'к прошлому месяцу', 'до минулого місяця')}`
                  : `${t('Previous month:', 'Прошлый месяц:', 'Минулий місяць:')} ${formatMoney(summary.prevTotalIncome)}`}
              </div>
            </BentoCard>

            <BentoCard tone="expense" className="p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('Total Expense', 'Общий расход', 'Загальні витрати')}</span>
                <TrendingDown className="w-4 h-4 text-danger" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-2 text-ink">
                −{formatMoney(summary.totalExpense)}
              </div>
              <div className="text-[11px] text-muted mt-1.5 tabular-nums">
                {summary.expenseChangePercent !== null
                  ? `${summary.expenseChangePercent >= 0 ? '+' : ''}${summary.expenseChangePercent}% ${t('vs previous month', 'к прошлому месяцу', 'до минулого місяця')}`
                  : `${t('Previous month:', 'Прошлый месяц:', 'Минулий місяць:')} ${formatMoney(summary.prevTotalExpense)}`}
              </div>
            </BentoCard>

            <BentoCard tone="balance" className="p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('Net Balance', 'Чистый остаток', 'Чистий залишок')}</span>
                <Wallet className="w-4 h-4 text-info" />
              </div>
              <div
                className={`text-2xl font-semibold tabular-nums mt-2 ${
                  summary.netBalance >= 0 ? 'text-info' : 'text-danger'
                }`}
              >
                {summary.netBalance >= 0 ? '+' : ''}
                {formatMoney(summary.netBalance)}
              </div>
              <div className="text-[11px] text-muted mt-1.5 tabular-nums">
                {t('Change vs previous:', 'Изменение к прошлому:', 'Зміна до минулого:')}{' '}
                {summary.netChangeDelta >= 0 ? '+' : ''}
                {formatMoney(summary.netChangeDelta)}
              </div>
            </BentoCard>
          </div>

          {/* 3-Column Charts & Budget Limits Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
            {/* Wheel-on-Top Spending by Category */}
            <BentoCard tone="analytics" className="xl:col-span-4 p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-ink">
                  {t('Spending by Category', 'Траты по категориям', 'Витрати за категоріями')}
                </h2>
                {selectedCategoryItem && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryKey(null)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-inset border border-line text-[10.5px] text-muted hover:text-ink transition-colors"
                  >
                    <span>{t('Reset', 'Сбросить', 'Скинути')}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {selectedCategoryItem && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-inset border border-accent-ink/35 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-2 min-w-0 font-medium text-ink">
                    <CategoryIcon
                      icon={selectedCategoryItem.icon}
                      color={selectedCategoryItem.color}
                      variant="badge"
                      size="sm"
                    />
                    <span className="truncate">{selectedCategoryItem.categoryName}</span>
                  </span>
                  <span className="tabular-nums text-[11px] text-muted shrink-0">
                    {formatMoney(selectedCategoryItem.amount)} ({selectedCategoryItem.percentage}%)
                  </span>
                </div>
              )}

              <WidgetErrorBoundary>
                <SpendingCategoryWidget
                  key={summary.month}
                  items={summary.byCategory}
                  currency={summary.currency}
                  locale={locale}
                  selectedCategoryId={selectedCategoryItem?.categoryId}
                  onSelectCategory={handleSelectCategory}
                />
              </WidgetErrorBoundary>
            </BentoCard>

            {/* Daily Spend CrispAreaChart */}
            <BentoCard tone="analytics" className="xl:col-span-4 p-5 flex flex-col justify-between gap-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-medium text-ink">
                  {t('Daily Expense Trend', 'Траты по дням месяца', 'Витрати по днях місяця')}
                </h2>
                <span className="text-[11px] text-muted tabular-nums">{summary.currency}</span>
              </div>
              <div className="h-64">
                <WidgetErrorBoundary>
                  <CrispAreaChart
                    data={dailyChartPoints}
                    height="100%"
                    tone="accent"
                    currency={summary.currency}
                    locale={locale}
                    seriesLabel={t('Expense', 'Расход', 'Витрата')}
                    showXAxis
                    showYAxis
                    showGrid
                    emptyLabel={t(
                      'No expenses recorded for this month',
                      'Нет расходов за выбранный месяц',
                      'Немає витрат за обраний місяць'
                    )}
                    ariaLabel={t(
                      'Daily expense trend chart',
                      'График расходов по дням месяца',
                      'Графік витрат по днях місяця'
                    )}
                  />
                </WidgetErrorBoundary>
              </div>
            </BentoCard>

            {/* Budget Limits Progress (cross-highlighted with selected category) */}
            <BentoCard tone="analytics" className="xl:col-span-4 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-medium text-ink">
                    {t('Budget Limits', 'Лимиты бюджета', 'Ліміти бюджету')}
                  </h2>
                  <span className="text-[11px] text-muted">
                    {t('80% / 100% alerts', 'пороги 80% / 100%', 'пороги 80% / 100%')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBudgetModal(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-inset border border-line text-[11px] font-medium text-ink hover:border-accent/60 transition-colors"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  {t('Configure', 'Настроить', 'Налаштувати')}
                </button>
              </div>

              {summary.overallBudgetLimit !== null && (
                <div className="bento-inner p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-medium text-ink truncate">
                        {t('Overall Monthly Budget', 'Общий бюджет месяца', 'Загальний бюджет місяця')}
                      </span>
                      {(summary.overallBudgetStatus === 'exceeded' ||
                        summary.overallBudgetStatus === 'warning') && (
                        <AlertTriangle
                          className={`w-3.5 h-3.5 shrink-0 ${
                            summary.overallBudgetStatus === 'exceeded' ? 'text-danger' : 'text-warn'
                          }`}
                        />
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-card border border-line text-[10px] text-muted shrink-0">
                      {summary.overallBudgetSource === 'month_override'
                        ? t('For this month', 'На этот месяц', 'На цей місяць')
                        : summary.overallBudgetSource === 'default'
                          ? t('Monthly default', 'По умолчанию', 'За замовч.')
                          : t('Sum of categories', 'Сумма категорий', 'Сума категорій')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] tabular-nums">
                    <span className="text-muted">
                      {formatMoney(summary.totalExpense)} / {formatMoney(summary.overallBudgetLimit)}
                    </span>
                    <span
                      className={`font-semibold ${
                        summary.overallBudgetStatus === 'exceeded'
                          ? 'text-danger'
                          : summary.overallBudgetStatus === 'warning'
                            ? 'text-warn'
                            : 'text-accent-ink'
                      }`}
                    >
                      {summary.overallBudgetUsagePercent ?? 0}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-card overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        summary.overallBudgetStatus === 'exceeded'
                          ? 'bg-danger'
                          : summary.overallBudgetStatus === 'warning'
                            ? 'bg-warn'
                            : 'bg-accent'
                      }`}
                      style={{ width: `${Math.min(100, summary.overallBudgetUsagePercent ?? 0)}%` }}
                    />
                  </div>
                </div>
              )}

              {summary.budgetProgress.length === 0 ? (
                <div className="text-xs text-muted py-6 text-center space-y-2.5">
                  <p>
                    {t(
                      'No category monthly limits configured yet.',
                      'Лимиты по категориям ещё не заданы.',
                      'Ліміти за категоріями ще не задано.'
                    )}
                  </p>
                  {summary.overallBudgetLimit === null && (
                    <button
                      type="button"
                      onClick={() => setShowBudgetModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ink text-canvas text-xs font-medium hover:opacity-90"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      {t('Set monthly budget', 'Задать бюджет месяца', 'Задати бюджет місяця')}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {summary.budgetProgress.map((item) => {
                    const pct = Math.min(100, item.limitUsagePercent ?? 0);
                    const barColor =
                      item.limitStatus === 'exceeded'
                        ? 'bg-danger'
                        : item.limitStatus === 'warning'
                          ? 'bg-warn'
                          : 'bg-accent';
                    const isHighlighted =
                      selectedCategoryKey !== null && item.categoryId === selectedCategoryKey;
                    const isDimmed = selectedCategoryKey !== null && !isHighlighted;

                    return (
                      <div
                        key={item.categoryId}
                        onClick={() => handleSelectCategory(item.categoryId)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectCategory(item.categoryId);
                          }
                        }}
                        className={`space-y-1.5 rounded-xl px-2.5 py-2 -mx-2.5 cursor-pointer border transition-all ${
                          isHighlighted
                            ? 'bg-inset border-accent-ink/45'
                            : 'border-transparent hover:bg-inset/60'
                        } ${isDimmed ? 'opacity-55' : ''}`}
                      >
                        <div className="flex items-center justify-between text-xs gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <CategoryIcon icon={item.icon} color={item.color} variant="badge" size="xs" />
                            <span className="truncate font-medium text-ink">{item.categoryName}</span>
                            {item.limitStatus === 'exceeded' && (
                              <AlertTriangle className="w-3.5 h-3.5 text-danger shrink-0" />
                            )}
                            {item.limitStatus === 'warning' && (
                              <AlertTriangle className="w-3.5 h-3.5 text-warn shrink-0" />
                            )}
                          </div>
                          <span className="tabular-nums text-[11px] text-muted shrink-0">
                            {formatMoney(item.amount)} / {formatMoney(item.monthlyLimit ?? 0)}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-inset overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </BentoCard>
          </div>
        </>
      )}
      <MonthlyBudgetModal
        open={showBudgetModal}
        month={month}
        onClose={() => setShowBudgetModal(false)}
        onSaved={load}
      />
    </div>
  );
};
