import React, { memo, useCallback } from 'react';
import { format, getDaysInMonth } from 'date-fns';
import { LoaderCircle, Plus, SlidersHorizontal, Wallet } from 'lucide-react';
import { getIntlLocale, tr } from '../../../app/i18n';
import { ActionTile } from '../../../components/bento/ActionTile';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SoftSelect } from '../../../components/ui/SoftSelect';
import { currencyService, SUPPORTED_DISPLAY_CURRENCIES } from '../../../services/CurrencyService';
import { useFinanceStore, useUIStore } from '../../../stores';
import { MonthlySummary } from '../../../types/analytics';
import { AccountWithBalance } from '../../../types/finance';

interface AccountsLimitsCardProps {
  accounts: AccountWithBalance[];
  activeAccount: AccountWithBalance | null;
  convertedTotalBalance: number;
  summary: MonthlySummary | null;
  onSelectAccountId: (accountId: string) => void;
  onOpenNewAccount: () => void;
  onOpenAddExpense: () => void;
  onOpenBudgetModal: () => void;
}

export const AccountsLimitsCard: React.FC<AccountsLimitsCardProps> = memo(
  ({
    accounts,
    activeAccount,
    convertedTotalBalance,
    summary,
    onSelectAccountId,
    onOpenNewAccount,
    onOpenAddExpense,
    onOpenBudgetModal,
  }) => {
    const locale = useUIStore((s) => s.locale);
    const displayCurrency = useUIStore((s) => s.displayCurrency);
    const setDisplayCurrency = useUIStore((s) => s.setDisplayCurrency);
    const openBanksSettings = useUIStore((s) => s.openBanksSettings);

    const monobank = useFinanceStore((s) => s.monobank);
    const cancelMonobankSync = useFinanceStore((s) => s.cancelMonobankSync);
    const privatbank = useFinanceStore((s) => s.privatbank);
    const cancelPrivatBankSync = useFinanceStore((s) => s.cancelPrivatBankSync);
    const bankSyncStatus = useFinanceStore((s) => s.bankSyncStatus);
    const bankLastSyncAt = useFinanceStore((s) => s.bankLastSyncAt);
    const bankSyncError = useFinanceStore((s) => s.bankSyncError);

    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );
    const intlLoc = getIntlLocale(locale);

    const anyBankConnected = monobank.connected || privatbank.connected;
    const anyBankSyncing = monobank.syncing || privatbank.syncing;
    const statusTooltip = anyBankSyncing
      ? t('Background sync in progress…', 'Идёт фоновая синхронизация…', 'Триває фонова синхронізація…')
      : bankSyncStatus === 'error' && bankSyncError
        ? `${t('Sync note (click to open Settings):', 'Статус синхронизации:', 'Статус синхронізації:')} ${bankSyncError}`
        : bankLastSyncAt
          ? `${t('Auto-synced:', 'Автосинхронизация:', 'Автосинхронізація:')} ${format(new Date(bankLastSyncAt), 'dd.MM HH:mm')}`
          : t(
              'Auto-sync on startup enabled',
              'Автосинхронизация при запуске включена',
              'Автосинхронізація при запуску увімкнена'
            );

    const effectiveMonthlyLimit = summary?.overallBudgetLimit ?? 0;
    const daysLeftInMonth = Math.max(0, getDaysInMonth(new Date()) - new Date().getDate());
    const budgetUsedPct =
      summary?.overallBudgetUsagePercent !== null && summary?.overallBudgetUsagePercent !== undefined
        ? Math.round(summary.overallBudgetUsagePercent)
        : null;
    const budgetStatus = summary?.overallBudgetStatus ?? 'none';

    return (
      <BentoCard tone="balance" className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-accent-ink">
            {t('Connected Accounts & Limits', 'Счета и лимиты', 'Рахунки та ліміти')}
          </h2>
          <div className="flex items-center gap-1.5">
            {anyBankConnected ? (
              <button
                type="button"
                onClick={openBanksSettings}
                title={statusTooltip}
                aria-label={statusTooltip}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-inset/80 border border-line text-[11px] text-muted hover:text-ink hover:border-accent-ink/40 transition-colors"
              >
                {anyBankSyncing ? (
                  <LoaderCircle className="w-3 h-3 text-accent-ink animate-spin" />
                ) : (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      bankSyncStatus === 'error' ? 'bg-warn' : 'bg-accent-ink'
                    }`}
                  />
                )}
                <span>
                  {anyBankSyncing
                    ? t('Updating…', 'Обновление…', 'Оновлення…')
                    : bankSyncStatus === 'error'
                      ? t('Offline', 'Офлайн', 'Офлайн')
                      : t('Auto-sync', 'Авто', 'Авто')}
                </span>
              </button>
            ) : (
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

        {monobank.progress && (
          <div className="rounded-xl bg-inset border border-accent/50 px-3 py-2.5 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-ink truncate">
                Mono · {monobank.progress.accountName} · {monobank.progress.currentChunk}/
                {monobank.progress.totalChunks}
              </span>
              <button
                type="button"
                onClick={cancelMonobankSync}
                className="text-danger hover:underline shrink-0 font-medium"
              >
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
                PrivatBank · {privatbank.progress.accountName} · {privatbank.progress.currentChunk}/
                {privatbank.progress.totalChunks}
              </span>
              <button
                type="button"
                onClick={cancelPrivatBankSync}
                className="text-danger hover:underline shrink-0 font-medium"
              >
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
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,168px),1fr))] gap-3">
            {/* Total Balance with live currency conversion switcher */}
            <div className="flex-1 min-w-0 bento-inner p-3.5 flex flex-col justify-between">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-muted">
                <span className="font-medium leading-tight">
                  {t('Total balance', 'Общий баланс', 'Загальний баланс')}
                </span>
                <div className="inline-flex rounded-full bg-inset/80 border border-line p-0.5 text-[10px] shrink-0">
                  {SUPPORTED_DISPLAY_CURRENCIES.map((curr) => (
                    <button
                      key={curr}
                      type="button"
                      onClick={() => setDisplayCurrency(curr)}
                      className={`px-1.5 py-0.5 rounded-full font-medium transition-colors ${
                        displayCurrency === curr ? 'glass-pill-active' : 'text-muted hover:text-ink'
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

            {accounts.length === 0 ? (
              <button
                type="button"
                onClick={onOpenNewAccount}
                className="flex-1 min-w-0 bento-inner p-3.5 text-left flex flex-col justify-between hover:border-accent/60 transition-colors"
              >
                <div className="flex items-center justify-between text-xs text-muted">
                  <span className="truncate font-medium">
                    {t('Create your first account', 'Создайте счёт', 'Створіть рахунок')}
                  </span>
                  <Wallet className="w-3.5 h-3.5 text-muted shrink-0" />
                </div>
                <div className="mt-2 text-xs text-accent-ink font-medium inline-flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" />
                  {t('Add account', 'Добавить счёт', 'Додати рахунок')}
                </div>
              </button>
            ) : (
              <div className="flex-1 min-w-0 bento-inner p-3.5 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <SoftSelect
                    variant="compact"
                    fullWidth
                    value={activeAccount?.id ?? ''}
                    onChange={onSelectAccountId}
                    ariaLabel={t('Active account', 'Активный счёт', 'Активний рахунок')}
                    menuMinWidth={190}
                    className="bg-card/80 border border-line/80 rounded-lg h-7 px-2 text-[11.5px]"
                    options={accounts.map((acc) => ({
                      value: acc.id,
                      label: acc.name,
                      hint: acc.currency,
                      dotColor: acc.color,
                    }))}
                  />
                </div>
                <div className="flex items-end justify-between min-w-0">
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
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: activeAccount?.color ?? 'rgb(var(--accent))' }}
                  />
                </div>
              </div>
            )}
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
              title={t(
                'Configure monthly budget limits',
                'Настроить лимиты бюджета на месяц',
                'Налаштувати ліміти бюджету на місяць'
              )}
              className="flex-1 min-w-0 bento-inner p-3.5 flex flex-col justify-between gap-1.5 hover:border-accent/60 transition-colors text-left"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                  <span>{t('Monthly Budget', 'Бюджет месяца', 'Бюджет місяця')}</span>
                  <SlidersHorizontal className="w-3 h-3 opacity-75" />
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-card border border-line text-ink shrink-0">
                  {daysLeftInMonth}
                  {t('d left', 'д ост.', 'д зал.')}
                </span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 w-full">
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
                    {effectiveMonthlyLimit.toLocaleString(intlLoc, { maximumFractionDigits: 0 })}{' '}
                    {displayCurrency}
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
  }
);
AccountsLimitsCard.displayName = 'AccountsLimitsCard';
