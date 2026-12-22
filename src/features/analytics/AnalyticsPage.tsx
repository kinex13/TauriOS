import React, { useCallback, useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getDateFnsLocale, getIntlLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { WidgetErrorBoundary } from '../../app/ScreenErrorBoundary';
import { BentoCard } from '../../components/bento/BentoCard';
import { SoftSelect } from '../../components/ui/SoftSelect';
import { MonthlyBudgetModal } from '../finance/MonthlyBudgetModal';
import { analyticsService } from '../../services/AnalyticsService';
import { currencyService, SUPPORTED_DISPLAY_CURRENCIES } from '../../services/CurrencyService';
import { MonthlySummary } from '../../types/analytics';

export const AnalyticsPage: React.FC = () => {
  const { locale, displayCurrency, setDisplayCurrency, fxRates, fxLoading, refreshFxRates } =
    usePreferences();
  const { revision } = useWorkspace();
  const [month, setMonth] = useState(() => format(new Date(), 'yyyy-MM'));
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showBudgetModal, setShowBudgetModal] = useState(false);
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

  const monthTitle = format(parseISO(`${month}-01`), 'LLLL yyyy', { locale: dateLocale });

  const formatMoney = (val: number) =>
    `${val.toLocaleString(intlLoc, {
      maximumFractionDigits: 0,
    })} ${displayCurrency}`;

  const currencyChoices = Array.from(
    new Set([...SUPPORTED_DISPLAY_CURRENCIES, ...(summary?.availableCurrencies ?? [])])
  );

  return (
    <div className="space-y-5">
      {/* Compact Month Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="text-sm font-medium capitalize text-ink">
            {t(`Report · ${monthTitle}`, `Отчёт за ${monthTitle}`, `Звіт за ${monthTitle}`)}
          </div>
          {displayCurrency !== 'UAH' && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-inset border border-line text-[11px] text-muted tabular-nums">
              1 {displayCurrency} = {currencyService.getRate(displayCurrency, 'UAH').toFixed(2)} UAH ·{' '}
              {fxRates.source}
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
        <BentoCard className="p-5 text-sm text-muted">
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
            <BentoCard accent="emerald" className="p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('Total Income', 'Общий доход', 'Загальний дохід')}</span>
                <TrendingUp className="w-4 h-4 text-accent-ink" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-2 text-accent-ink">
                +{formatMoney(summary.totalIncome)}
              </div>
              <div className="text-[11px] text-muted mt-1.5">
                {summary.incomeChangePercent !== null
                  ? `${summary.incomeChangePercent >= 0 ? '+' : ''}${summary.incomeChangePercent}% ${t('vs prev month', 'к прошлому мес.', 'до мин. міс.')}`
                  : `${t('Prev:', 'Прошлый:', 'Мин.:')} ${formatMoney(summary.prevTotalIncome)}`}
              </div>
            </BentoCard>

            <BentoCard className="p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('Total Expense', 'Общий расход', 'Загальні витрати')}</span>
                <TrendingDown className="w-4 h-4 text-danger" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-2">
                -{formatMoney(summary.totalExpense)}
              </div>
              <div className="text-[11px] text-muted mt-1.5">
                {summary.expenseChangePercent !== null
                  ? `${summary.expenseChangePercent >= 0 ? '+' : ''}${summary.expenseChangePercent}% ${t('vs prev month', 'к прошлому мес.', 'до мин. міс.')}`
                  : `${t('Prev:', 'Прошлый:', 'Мин.:')} ${formatMoney(summary.prevTotalExpense)}`}
              </div>
            </BentoCard>

            <BentoCard className="p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{t('Net Delta', 'Чистый остаток', 'Чистий залишок')}</span>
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
              <div className="text-[11px] text-muted mt-1.5">
                {t('Delta vs prev: ', 'К прошлому мес.: ', 'До мин. міс.: ')}
                {summary.netChangeDelta >= 0 ? '+' : ''}
                {formatMoney(summary.netChangeDelta)}
              </div>
            </BentoCard>
          </div>

          {/* 3-Column Charts & Budget Limits Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
            {/* Donut Chart by Category */}
            <BentoCard className="xl:col-span-4 p-5 flex flex-col justify-between gap-4">
              <h2 className="text-sm font-medium text-ink">
                {t('Spending by Category', 'Траты по категориям', 'Витрати за категоріями')}
              </h2>
              {summary.byCategory.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-xs text-muted">
                  {t(
                    'No expenses this month',
                    'Нет расходов за выбранный месяц',
                    'Немає витрат за обраний місяць'
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="h-44">
                    <WidgetErrorBoundary>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={summary.byCategory}
                            dataKey="amount"
                            nameKey="categoryName"
                            innerRadius={48}
                            outerRadius={74}
                            paddingAngle={2}
                            stroke="none"
                            animationDuration={350}
                          >
                            {summary.byCategory.map((entry, idx) => (
                              <Cell key={idx} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(value: number) => formatMoney(Number(value))}
                            contentStyle={{
                              backgroundColor: 'rgb(var(--card))',
                              border: '1px solid rgb(var(--line))',
                              borderRadius: '10px',
                              fontSize: '11px',
                              color: 'rgb(var(--ink))',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </WidgetErrorBoundary>
                  </div>

                  <div className="divide-y divide-line max-h-40 overflow-y-auto pr-1">
                    {summary.byCategory.map((item) => (
                      <div
                        key={item.categoryName}
                        className="py-1.5 flex items-center justify-between text-xs gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="truncate text-ink">{item.categoryName}</span>
                        </div>
                        <div className="tabular-nums shrink-0 text-muted">
                          {formatMoney(item.amount)} ({item.percentage}%)
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </BentoCard>

            {/* Daily Spend Line Chart */}
            <BentoCard className="xl:col-span-4 p-5 flex flex-col justify-between gap-4">
              <h2 className="text-sm font-medium text-ink">
                {t('Daily Expense Trend', 'Траты по дням месяца', 'Витрати по днях місяця')}
              </h2>
              <div className="h-64">
                <WidgetErrorBoundary>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={summary.dailySeries.filter(
                        (point) => point.date <= format(new Date(), 'yyyy-MM-dd')
                      )}
                    >
                      <CartesianGrid stroke="rgb(var(--line))" vertical={false} />
                      <XAxis
                        dataKey="day"
                        tick={{ fontSize: 10, fill: 'rgb(var(--muted))' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 10, fill: 'rgb(var(--muted))' }}
                        width={46}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(value: number) => [
                          formatMoney(Number(value)),
                          t('Expense', 'Расход', 'Витрата'),
                        ]}
                        labelFormatter={(day) => `${t('Day', 'День', 'День')} ${day}`}
                        contentStyle={{
                          backgroundColor: 'rgb(var(--card))',
                          border: '1px solid rgb(var(--line))',
                          borderRadius: '10px',
                          fontSize: '11px',
                          color: 'rgb(var(--ink))',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="expense"
                        stroke="rgb(var(--accent))"
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                        activeDot={{
                          r: 4,
                          fill: 'rgb(var(--accent))',
                          stroke: 'rgb(var(--card))',
                          strokeWidth: 2,
                        }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </WidgetErrorBoundary>
              </div>
            </BentoCard>

            {/* Budget Limits Progress (converted cleanly into displayCurrency) */}
            <BentoCard className="xl:col-span-4 p-5 space-y-4">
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
                <div className="space-y-4">
                  {summary.budgetProgress.map((item) => {
                    const pct = Math.min(100, item.limitUsagePercent ?? 0);
                    const barColor =
                      item.limitStatus === 'exceeded'
                        ? 'bg-danger'
                        : item.limitStatus === 'warning'
                          ? 'bg-warn'
                          : 'bg-accent';

                    return (
                      <div key={item.categoryId} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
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
