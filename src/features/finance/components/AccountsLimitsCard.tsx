import React, { memo, useCallback, useEffect, useState } from 'react';
import { getDaysInMonth } from 'date-fns';
import { Plus, RefreshCw, SlidersHorizontal, Wifi, X } from 'lucide-react';
import { useIntegrations, usePreferences, useWorkspace } from '../../../app/LifeOSContext';
import { getIntlLocale, tr } from '../../../app/i18n';
import { ActionTile } from '../../../components/bento/ActionTile';
import { BentoCard } from '../../../components/bento/BentoCard';
import { currencyService, SUPPORTED_DISPLAY_CURRENCIES } from '../../../services/CurrencyService';
import { MonthlySummary } from '../../../types/analytics';
import { AccountWithBalance } from '../../../types/finance';

interface AccountsLimitsCardProps {
  accounts: AccountWithBalance[];
  activeAccount: AccountWithBalance | null;
  convertedTotalBalance: number;
  summary: MonthlySummary | null;
  onCycleAccount: () => void;
  onOpenNewAccount: () => void;
  onOpenAddExpense: () => void;
  onOpenBudgetModal: () => void;
}

export const AccountsLimitsCard: React.FC<AccountsLimitsCardProps> = memo(({
  accounts,
  activeAccount,
  convertedTotalBalance,
  summary,
  onCycleAccount,
  onOpenNewAccount,
  onOpenAddExpense,
  onOpenBudgetModal,
}) => {
  const { locale, displayCurrency, setDisplayCurrency } = usePreferences();
  const {
    monobank,
    cancelMonobankSync,
    triggerMonobankSync,
    privatbank,
    cancelPrivatBankSync,
    triggerPrivatBankSync,
  } = useIntegrations();
  const { openBanksSettings } = useWorkspace();

  const [bankNotice, setBankNotice] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);

  const cooldownSec = Math.max(0, Math.ceil((monobank.cooldownUntil - nowTick) / 1000));

  useEffect(() => {
    if (!monobank.connected || monobank.cooldownUntil <= Date.now()) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= monobank.cooldownUntil) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [monobank.connected, monobank.cooldownUntil]);

  const handleMonoSyncClick = async () => {
    setBankNotice(null);
    try {
      const res = await triggerMonobankSync();
      if (res) setBankNotice(res.message);
    } catch (cause) {
      setBankNotice(cause instanceof Error ? cause.message : 'Monobank sync error');
    }
  };

  const handlePrivatSyncClick = async () => {
    setBankNotice(null);
    try {
      const res = await triggerPrivatBankSync();
      if (res) setBankNotice(res.message);
    } catch (cause) {
      setBankNotice(cause instanceof Error ? cause.message : 'PrivatBank sync error');
    }
  };

  const effectiveMonthlyLimit = summary?.overallBudgetLimit ?? 0;
  const daysLeftInMonth = Math.max(0, getDaysInMonth(new Date()) - new Date().getDate());
  const budgetUsedPct =
    summary?.overallBudgetUsagePercent !== null && summary?.overallBudgetUsagePercent !== undefined
      ? Math.round(summary.overallBudgetUsagePercent)
      : null;
  const budgetStatus = summary?.overallBudgetStatus ?? 'none';

  return (
    <BentoCard accent="emerald" className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-accent-ink">
          {t('Connected Accounts & Limits', 'Счета и лимиты', 'Рахунки та ліміти')}
        </h2>
        <div className="flex items-center gap-1.5">
          {monobank.connected && (
            <button
              type="button"
              disabled={monobank.syncing || cooldownSec > 0}
              onClick={() => void handleMonoSyncClick()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent/20 text-accent-ink border border-accent/60 text-[11px] font-medium hover:bg-accent/30 transition-colors"
            >
              <RefreshCw className={`w-3 h-3 ${monobank.syncing ? 'animate-spin' : ''}`} />
              {monobank.syncing
                ? t('Syncing…', 'Синхр…', 'Синхр…')
                : cooldownSec > 0
                ? `${cooldownSec}s`
                : 'Mono'}
            </button>
          )}
          {privatbank.connected && (
            <button
              type="button"
              disabled={privatbank.syncing}
              onClick={() => void handlePrivatSyncClick()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent/20 text-accent-ink border border-accent/60 text-[11px] font-medium hover:bg-accent/30 transition-colors"
            >
              <RefreshCw className={`w-3 h-3 ${privatbank.syncing ? 'animate-spin' : ''}`} />
              {privatbank.syncing ? t('Syncing…', 'Синхр…', 'Синхр…') : 'Privat'}
            </button>
          )}
          {!monobank.connected && !privatbank.connected && (
            <button
              type="button"
              onClick={openBanksSettings}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-inset border border-line text-[11px] font-medium text-ink hover:border-accent-ink/50 transition-colors"
            >
              {t('Connect bank', 'Подключить банк', 'Підключити банк')}
            </button>
          )}
        </div>
      </div>

      {bankNotice && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-inset border border-line text-[11px] text-ink">
          <span className="truncate">{bankNotice}</span>
          <button type="button" onClick={() => setBankNotice(null)} className="shrink-0 text-muted hover:text-ink">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {monobank.progress && (
        <div className="rounded-xl bg-inset border border-accent/50 px-3 py-2.5 space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-ink truncate">
              Mono · {monobank.progress.accountName} · {monobank.progress.currentChunk}/{monobank.progress.totalChunks}
            </span>
            <button type="button" onClick={cancelMonobankSync} className="text-danger hover:underline shrink-0 font-medium">
              {t('Stop', 'Стоп', 'Стоп')}
            </button>
          </div>
          <div className="flex items-center justify-between text-muted tabular-nums">
            <span>{monobank.progress.currentRangeLabel}</span>
            <span>+{monobank.progress.importedCount}</span>
          </div>
          <div className="h-1 rounded-full bg-card overflow-hidden">
            <div
              className="h-full rounded-full bg-accent-ink transition-all"
              style={{
                width: `${Math.max(6, Math.round((monobank.progress.currentChunk / Math.max(1, monobank.progress.totalChunks)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {privatbank.progress && (
        <div className="rounded-xl bg-inset border border-accent/50 px-3 py-2.5 space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-ink truncate">
              PrivatBank · {privatbank.progress.accountName} · {privatbank.progress.currentChunk}/{privatbank.progress.totalChunks}
            </span>
            <button type="button" onClick={cancelPrivatBankSync} className="text-danger hover:underline shrink-0 font-medium">
              {t('Stop', 'Стоп', 'Стоп')}
            </button>
          </div>
          <div className="flex items-center justify-between text-muted tabular-nums">
            <span>{privatbank.progress.currentRangeLabel}</span>
            <span>+{privatbank.progress.importedCount}</span>
          </div>
          <div className="h-1 rounded-full bg-card overflow-hidden">
            <div
              className="h-full rounded-full bg-accent-ink transition-all"
              style={{
                width: `${Math.max(6, Math.round((privatbank.progress.currentChunk / Math.max(1, privatbank.progress.totalChunks)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      <div className="min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Total Balance with live currency conversion switcher */}
          <div className="flex-1 min-w-0 bento-inner p-3.5 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-muted">
              <span className="font-medium leading-tight">
                {t('Total balance', 'Общий баланс', 'Загальний баланс')}
              </span>
              <div className="inline-flex rounded-full bg-card border border-line p-0.5 text-[10px] shrink-0">
                {SUPPORTED_DISPLAY_CURRENCIES.map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => setDisplayCurrency(curr)}
                    className={`px-1.5 py-0.5 rounded-full font-medium transition-colors ${
                      displayCurrency === curr ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {curr}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-2 min-w-0">
              <div className="text-base font-semibold text-ink tabular-nums truncate">
                {convertedTotalBalance.toLocaleString(intlLoc, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                <span className="text-[11px] font-normal text-muted">{displayCurrency}</span>
              </div>
              <div className="text-[10.5px] text-muted mt-0.5 truncate tabular-nums">
                {displayCurrency !== 'UAH'
                  ? `1 ${displayCurrency} = ${currencyService.getRate(displayCurrency, 'UAH').toFixed(2)} UAH`
                  : `${accounts.length} ${t('accounts', 'сч.', 'рах.')}`}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (accounts.length === 0) onOpenNewAccount();
              else if (accounts.length > 1) onCycleAccount();
            }}
            title={
              accounts.length === 0
                ? t('Create your first account', 'Создайте первый счёт', 'Створіть перший рахунок')
                : t('Click to switch account', 'Нажмите для переключения счёта', 'Натисніть для перемикання рахунку')
            }
            className="flex-1 min-w-0 bento-inner p-3.5 text-left flex flex-col justify-between hover:border-accent/60 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="truncate font-medium">
                {activeAccount?.name ?? t('Create your first account', 'Создайте счёт', 'Створіть рахунок')}
              </span>
              <Wifi className="w-3.5 h-3.5 text-muted rotate-90 shrink-0" />
            </div>
            <div className="flex items-end justify-between mt-2">
              <div className="min-w-0">
                <div className="text-base font-semibold text-ink tabular-nums truncate">
                  {(activeAccount?.current_balance ?? 0).toLocaleString(intlLoc, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  <span className="text-[11px] font-normal text-muted">
                    {activeAccount?.currency ?? 'UAH'}
                  </span>
                </div>
                <div className="text-[10.5px] text-muted mt-0.5">
                  {t('Selected account', 'Выбранный счёт', 'Обраний рахунок')}
                </div>
              </div>
              <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
            </div>
          </button>
        </div>

        <div className="bento-divider my-3" />

        <div className="flex items-stretch gap-3">
          <ActionTile
            variant="crimson"
            icon={<Plus className="w-4 h-4" />}
            label={t('Add expense', 'Расход', 'Витрата')}
            onClick={onOpenAddExpense}
          />
          <button
            type="button"
            onClick={onOpenBudgetModal}
            title={t('Configure monthly budget limits', 'Настроить лимиты бюджета на месяц', 'Налаштувати ліміти бюджету на місяць')}
            className="flex-1 min-w-0 bento-inner p-3.5 flex flex-col justify-between gap-1.5 hover:border-accent/60 transition-colors text-left"
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                <span>{t('Monthly Budget', 'Бюджет месяца', 'Бюджет місяця')}</span>
                <SlidersHorizontal className="w-3 h-3 opacity-75" />
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-card border border-line text-ink shrink-0">
                {daysLeftInMonth}
                {t('d left', 'д ост.', 'д зал.')}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 w-full">
              <div className="text-base font-semibold text-ink tabular-nums truncate">
                {effectiveMonthlyLimit > 0
                  ? effectiveMonthlyLimit.toLocaleString(intlLoc, { maximumFractionDigits: 0 })
                  : t('Set limit', 'Задать лимит', 'Задати ліміт')}{' '}
                <span className="text-[11px] font-normal text-muted">
                  {effectiveMonthlyLimit > 0 ? displayCurrency : ''}
                </span>
              </div>
              {budgetUsedPct !== null && (
                <span
                  className={`text-[11px] font-semibold tabular-nums shrink-0 ${
                    budgetStatus === 'exceeded'
                      ? 'text-danger'
                      : budgetStatus === 'warning'
                      ? 'text-warn'
                      : 'text-accent-ink'
                  }`}
                >
                  {budgetUsedPct}%
                </span>
              )}
            </div>
            {effectiveMonthlyLimit > 0 && summary ? (
              <div className="space-y-1 w-full">
                <div className="h-1.5 rounded-full bg-card overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      budgetStatus === 'exceeded'
                        ? 'bg-danger'
                        : budgetStatus === 'warning'
                        ? 'bg-warn'
                        : 'bg-accent'
                    }`}
                    style={{ width: `${Math.min(100, budgetUsedPct ?? 0)}%` }}
                  />
                </div>
                <div className="text-[10.5px] text-muted tabular-nums truncate">
                  {summary.totalExpense.toLocaleString(intlLoc, { maximumFractionDigits: 0 })} /{' '}
                  {effectiveMonthlyLimit.toLocaleString(intlLoc, { maximumFractionDigits: 0 })} {displayCurrency}
                </div>
              </div>
            ) : (
              <div className="text-[10.5px] text-muted truncate">
                {t('Click to configure', 'Нажмите для настройки', 'Натисніть для налаштування')}
              </div>
            )}
          </button>
        </div>
      </div>
    </BentoCard>
  );
});
AccountsLimitsCard.displayName = 'AccountsLimitsCard';
