import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { AlertTriangle, LoaderCircle, SlidersHorizontal, X } from 'lucide-react';
import { getDateFnsLocale, getIntlLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { SoftModal } from '../../components/ui/SoftModal';
import { SoftSelect } from '../../components/ui/SoftSelect';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { analyticsService } from '../../services/AnalyticsService';
import { budgetService, MonthlyBudgetConfig } from '../../services/BudgetService';
import { currencyService, SUPPORTED_DISPLAY_CURRENCIES } from '../../services/CurrencyService';
import { MonthlySummary } from '../../types/analytics';
import { Category } from '../../types/finance';

interface MonthlyBudgetModalProps {
  open: boolean;
  month: string; // YYYY-MM
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

type BudgetScope = 'default' | 'month';

export const MonthlyBudgetModal: React.FC<MonthlyBudgetModalProps> = ({ open, month, onClose, onSaved }) => {
  const { locale, displayCurrency } = usePreferences();
  const { bumpRevision } = useWorkspace();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);
  const dfLocale = getDateFnsLocale(locale);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [config, setConfig] = useState<MonthlyBudgetConfig>({
    defaultLimit: null,
    monthOverrides: {},
  });
  const [scope, setScope] = useState<BudgetScope>('default');
  const [overallInput, setOverallInput] = useState('');
  const [overallCurrency, setOverallCurrency] = useState<string>(displayCurrency);

  const [expenseCategories, setExpenseCategories] = useState<Category[]>([]);
  const [catInputs, setCatInputs] = useState<Record<string, string>>({});
  const [dirtyCategoryIds, setDirtyCategoryIds] = useState<Set<string>>(new Set());
  const [summary, setSummary] = useState<MonthlySummary | null>(null);

  const loadToken = useRef(0);

  const monthTitle = useMemo(() => {
    try {
      return format(parseISO(`${month}-01`), 'LLLL yyyy', { locale: dfLocale });
    } catch {
      return month;
    }
  }, [month, dfLocale]);

  const applyScopeValues = useCallback(
    (nextScope: BudgetScope, cfg: MonthlyBudgetConfig) => {
      const target = nextScope === 'month' ? (cfg.monthOverrides[month] ?? null) : cfg.defaultLimit;
      if (target && target.amount > 0) {
        setOverallInput(String(target.amount));
        setOverallCurrency(target.currency);
      } else {
        setOverallInput('');
        setOverallCurrency(displayCurrency);
      }
    },
    [month, displayCurrency]
  );

  useEffect(() => {
    if (!open) return;
    const token = ++loadToken.current;
    setLoading(true);
    setError(null);
    setDirtyCategoryIds(new Set());

    Promise.all([
      budgetService.getConfig(),
      categoryRepository.findAllActive('name ASC'),
      analyticsService.getMonthlySummary(month, displayCurrency, locale),
    ])
      .then(([cfg, cats, monthly]) => {
        if (token !== loadToken.current) return;
        const expCats = cats.filter((c) => c.type === 'expense');
        const initialScope: BudgetScope = cfg.monthOverrides[month] ? 'month' : 'default';

        setConfig(cfg);
        setScope(initialScope);
        applyScopeValues(initialScope, cfg);
        setExpenseCategories(expCats);
        setSummary(monthly);

        const inputs: Record<string, string> = {};
        for (const cat of expCats) {
          if (cat.monthly_limit !== null && cat.monthly_limit > 0) {
            const converted = currencyService.convert(cat.monthly_limit, 'UAH', displayCurrency);
            inputs[cat.id] = String(Number(converted.toFixed(displayCurrency === 'UAH' ? 0 : 2)));
          } else {
            inputs[cat.id] = '';
          }
        }
        setCatInputs(inputs);
      })
      .catch((cause) => {
        if (token !== loadToken.current) return;
        setError(
          cause instanceof Error
            ? cause.message
            : t(
                'Could not load budget settings.',
                'Не удалось загрузить настройки бюджета.',
                'Не вдалося завантажити налаштування бюджету.'
              )
        );
      })
      .finally(() => {
        if (token === loadToken.current) setLoading(false);
      });
  }, [open, month, displayCurrency, locale, applyScopeValues, t]);

  const handleScopeChange = (nextScope: BudgetScope) => {
    setScope(nextScope);
    applyScopeValues(nextScope, config);
  };

  const handleCategoryInputChange = (catId: string, val: string) => {
    setCatInputs((prev) => ({ ...prev, [catId]: val }));
    setDirtyCategoryIds((prev) => {
      const next = new Set(prev);
      next.add(catId);
      return next;
    });
  };

  const categorySpentMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of summary?.byCategory ?? []) {
      if (item.categoryId) map.set(item.categoryId, item.amount);
    }
    return map;
  }, [summary]);

  // Live sum of category inputs in displayCurrency
  const liveCategorySumInDisplay = useMemo(() => {
    let total = 0;
    for (const cat of expenseCategories) {
      const val = Number(catInputs[cat.id]);
      if (Number.isFinite(val) && val > 0) {
        total += val;
      }
    }
    return Number(total.toFixed(2));
  }, [expenseCategories, catInputs]);

  // Preview effective budget in displayCurrency
  const previewBudgetInfo = useMemo(() => {
    const parsedInput = Number(overallInput);
    const hasExplicitInput =
      overallInput.trim().length > 0 && Number.isFinite(parsedInput) && parsedInput > 0;

    let effectiveInDisplay: number | null = null;
    if (hasExplicitInput) {
      effectiveInDisplay = currencyService.convert(parsedInput, overallCurrency, displayCurrency);
    } else if (scope === 'month' && config.defaultLimit && config.defaultLimit.amount > 0) {
      effectiveInDisplay = currencyService.convert(
        config.defaultLimit.amount,
        config.defaultLimit.currency,
        displayCurrency
      );
    } else if (liveCategorySumInDisplay > 0) {
      effectiveInDisplay = liveCategorySumInDisplay;
    }

    const spent = summary?.totalExpense ?? 0;
    const pct =
      effectiveInDisplay && effectiveInDisplay > 0 ? Math.round((spent / effectiveInDisplay) * 100) : null;

    const categoryExceedsOverall =
      hasExplicitInput && effectiveInDisplay !== null && liveCategorySumInDisplay > effectiveInDisplay + 0.01;

    return {
      effectiveInDisplay,
      spent,
      pct,
      categoryExceedsOverall,
    };
  }, [
    overallInput,
    overallCurrency,
    displayCurrency,
    scope,
    config.defaultLimit,
    liveCategorySumInDisplay,
    summary,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || loading) return;
    setError(null);

    const trimmedOverall = overallInput.trim();
    const parsedOverall = trimmedOverall.length > 0 ? Number(trimmedOverall) : null;
    if (trimmedOverall.length > 0 && (!Number.isFinite(parsedOverall) || (parsedOverall ?? 0) <= 0)) {
      setError(
        t(
          'Enter a monthly budget amount greater than zero or leave it blank for auto.',
          'Введите сумму бюджета больше нуля или оставьте поле пустым для авторасчёта.',
          'Введіть суму бюджету більшу за нуль або залиште поле порожнім для авторозрахунку.'
        )
      );
      return;
    }

    setSaving(true);
    try {
      await budgetService.setOverallLimit(scope, month, parsedOverall, overallCurrency);

      if (dirtyCategoryIds.size > 0) {
        const updates: Promise<void>[] = [];
        for (const catId of dirtyCategoryIds) {
          const raw = (catInputs[catId] ?? '').trim();
          if (!raw) {
            updates.push(categoryRepository.update(catId, { monthly_limit: null }));
            continue;
          }
          const num = Number(raw);
          if (!Number.isFinite(num) || num <= 0) {
            updates.push(categoryRepository.update(catId, { monthly_limit: null }));
          } else {
            const limitUah =
              displayCurrency === 'UAH'
                ? Number(num.toFixed(2))
                : Number(currencyService.convert(num, displayCurrency, 'UAH').toFixed(2));
            updates.push(categoryRepository.update(catId, { monthly_limit: limitUah }));
          }
        }
        await Promise.all(updates);
      }

      bumpRevision();
      await onSaved();
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t(
              'Could not save budget limits.',
              'Не удалось сохранить лимиты бюджета.',
              'Не вдалося зберегти ліміти бюджету.'
            )
      );
    } finally {
      setSaving(false);
    }
  };

  const currencyOptions = useMemo(
    () =>
      Array.from(new Set([...SUPPORTED_DISPLAY_CURRENCIES, overallCurrency])).map((code) => ({
        value: code,
        label: code,
      })),
    [overallCurrency]
  );

  const hasMonthOverride = Boolean(config.monthOverrides[month]);
  const barColor =
    previewBudgetInfo.pct === null
      ? 'bg-accent'
      : previewBudgetInfo.pct >= 100
        ? 'bg-danger'
        : previewBudgetInfo.pct >= 80
          ? 'bg-warn'
          : 'bg-accent';

  return (
    <SoftModal
      open={open}
      onClose={() => !saving && onClose()}
      title={
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-accent-ink" />
          <span>{t('Monthly Budget Limits', 'Лимиты бюджета на месяц', 'Ліміти бюджету на місяць')}</span>
        </span>
      }
      subtitle={
        <span className="capitalize">
          {monthTitle} · {displayCurrency}
        </span>
      }
      maxWidthClass="max-w-lg"
    >
      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-muted">
          <LoaderCircle className="w-4 h-4 animate-spin" />
          {t('Loading budget settings…', 'Загрузка настроек бюджета…', 'Завантаження налаштувань бюджету…')}
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {error && (
            <p
              role="alert"
              className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2"
            >
              {error}
            </p>
          )}

          {/* Scope selector: Default vs Selected Month */}
          <div className="flex items-center gap-1 rounded-full bg-inset border border-line p-1 text-xs">
            <button
              type="button"
              onClick={() => handleScopeChange('default')}
              className={`flex-1 py-1.5 px-3 rounded-full font-medium transition-colors truncate ${
                scope === 'default' ? 'bg-ink text-canvas shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              {t('Every month (default)', 'Каждый месяц (по умолчанию)', 'Щомісяця (за замовч.)')}
            </button>
            <button
              type="button"
              onClick={() => handleScopeChange('month')}
              className={`flex-1 py-1.5 px-3 rounded-full font-medium transition-colors inline-flex items-center justify-center gap-1.5 truncate capitalize ${
                scope === 'month' ? 'bg-ink text-canvas shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              <span className="truncate">
                {t(`Only ${monthTitle}`, `Только ${monthTitle}`, `Лише ${monthTitle}`)}
              </span>
              {hasMonthOverride && (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    scope === 'month' ? 'bg-accent' : 'bg-accent-ink'
                  }`}
                />
              )}
            </button>
          </div>

          {/* Overall Monthly Budget Card */}
          <div className="bento-inner p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">
                {t('Overall monthly limit', 'Общий лимит на месяц', 'Загальний ліміт на місяць')}
              </span>
              <span className="text-[11px] text-muted">
                {scope === 'month'
                  ? t(
                      'Overrides default for this month',
                      'Переопределяет базовый для этого месяца',
                      'Перевизначає базовий для цього місяця'
                    )
                  : t(
                      'Used when no month override is set',
                      'Действует, если не задан лимит на конкретный месяц',
                      'Діє, якщо не задано ліміт на конкретний місяць'
                    )}
              </span>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-2 items-center">
              <input
                type="number"
                min="0"
                step="any"
                value={overallInput}
                onChange={(e) => setOverallInput(e.target.value)}
                placeholder={
                  liveCategorySumInDisplay > 0
                    ? `${t('Auto', 'Авто', 'Авто')}: ${liveCategorySumInDisplay.toLocaleString(intlLoc, { maximumFractionDigits: 0 })} ${displayCurrency}`
                    : t('Enter monthly budget…', 'Введите бюджет месяца…', 'Введіть бюджет місяця…')
                }
                className="w-full h-10 rounded-xl bg-card border border-line px-3.5 text-sm text-ink outline-none focus:border-accent-ink/60 tabular-nums"
                data-modal-autofocus
              />
              <SoftSelect
                value={overallCurrency}
                onChange={(val) => setOverallCurrency(val)}
                ariaLabel={t('Budget currency', 'Валюта бюджета', 'Валюта бюджету')}
                options={currencyOptions}
                menuMinWidth={96}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {liveCategorySumInDisplay > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOverallInput(
                      String(Number(liveCategorySumInDisplay.toFixed(displayCurrency === 'UAH' ? 0 : 2)))
                    );
                    setOverallCurrency(displayCurrency);
                  }}
                  className="px-2.5 py-1 rounded-full bg-card border border-line text-[11px] text-ink hover:border-accent/60 transition-colors tabular-nums"
                >
                  = {t('Sum of categories', 'Сумма категорий', 'Сума категорій')} (
                  {liveCategorySumInDisplay.toLocaleString(intlLoc, { maximumFractionDigits: 0 })}{' '}
                  {displayCurrency})
                </button>
              )}
              {overallInput.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setOverallInput('')}
                  className="px-2.5 py-1 rounded-full bg-card border border-line text-[11px] text-muted hover:text-ink transition-colors"
                >
                  {t('Auto (clear limit)', 'Авто (сбросить)', 'Авто (скинути)')}
                </button>
              )}
            </div>

            {/* Live progress preview */}
            {previewBudgetInfo.effectiveInDisplay !== null && (
              <div className="pt-1 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-muted tabular-nums">
                  <span>
                    {t('Spent this month:', 'Потрачено за месяц:', 'Витрачено за місяць:')}{' '}
                    <strong className="text-ink font-medium">
                      {previewBudgetInfo.spent.toLocaleString(intlLoc, { maximumFractionDigits: 0 })}
                    </strong>{' '}
                    /{' '}
                    {previewBudgetInfo.effectiveInDisplay.toLocaleString(intlLoc, {
                      maximumFractionDigits: 0,
                    })}{' '}
                    {displayCurrency}
                  </span>
                  <span
                    className={`font-semibold ${
                      (previewBudgetInfo.pct ?? 0) >= 100
                        ? 'text-danger'
                        : (previewBudgetInfo.pct ?? 0) >= 80
                          ? 'text-warn'
                          : 'text-accent-ink'
                    }`}
                  >
                    {previewBudgetInfo.pct ?? 0}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-card overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    style={{ width: `${Math.min(100, previewBudgetInfo.pct ?? 0)}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Per-Category Limits */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-ink">
                {t('Category limits', 'Лимиты по категориям', 'Ліміти за категоріями')}
              </span>
              <span className="text-[11px] text-muted tabular-nums">
                {t('Total:', 'Сумма:', 'Сума:')}{' '}
                {liveCategorySumInDisplay.toLocaleString(intlLoc, { maximumFractionDigits: 0 })}{' '}
                {displayCurrency}
              </span>
            </div>

            {previewBudgetInfo.categoryExceedsOverall && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-warn/10 border border-warn/30 text-[11px] text-warn">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t(
                    'Sum of category limits exceeds the overall monthly budget.',
                    'Сумма лимитов по категориям превышает общий бюджет на месяц.',
                    'Сума лімітів за категоріями перевищує загальний бюджет на місяць.'
                  )}
                </span>
              </div>
            )}

            <div className="bento-inner divide-y divide-line max-h-[220px] overflow-y-auto px-2">
              {expenseCategories.length === 0 ? (
                <div className="py-6 text-center text-xs text-muted">
                  {t('No expense categories yet.', 'Нет категорий расходов.', 'Немає категорій витрат.')}
                </div>
              ) : (
                expenseCategories.map((cat) => {
                  const spent = categorySpentMap.get(cat.id) ?? 0;
                  const val = catInputs[cat.id] ?? '';
                  return (
                    <div key={cat.id} className="py-2 px-1 flex items-center justify-between gap-2.5 text-xs">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color }}
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-ink truncate">{cat.name}</div>
                          <div className="text-[10.5px] text-muted tabular-nums truncate">
                            {t('Spent:', 'Потрачено:', 'Витрачено:')}{' '}
                            {spent.toLocaleString(intlLoc, { maximumFractionDigits: 0 })} {displayCurrency}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          aria-label={`${cat.name} ${t('limit', 'лимит', 'ліміт')}`}
                          placeholder="—"
                          value={val}
                          onChange={(e) => handleCategoryInputChange(cat.id, e.target.value)}
                          className="w-24 h-8 rounded-lg bg-card border border-line px-2.5 text-right text-xs text-ink outline-none focus:border-accent-ink/60 tabular-nums"
                        />
                        <span className="text-[10.5px] text-muted w-7">{displayCurrency}</span>
                        <button
                          type="button"
                          onClick={() => handleCategoryInputChange(cat.id, '')}
                          disabled={!val}
                          aria-label={t('Clear limit', 'Очистить лимит', 'Очистити ліміт')}
                          className="p-1 text-muted hover:text-ink disabled:opacity-25 transition-opacity"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {saving
                ? t('Saving…', 'Сохранение…', 'Збереження…')
                : t('Save Limits', 'Сохранить лимиты', 'Зберегти ліміти')}
            </button>
          </div>
        </form>
      )}
    </SoftModal>
  );
};
