import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, getDaysInMonth } from 'date-fns';
import {
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { getIntlLocale, tr } from '../../app/i18n';
import { useLifeOS } from '../../app/LifeOSContext';
import { ActionTile } from '../../components/bento/ActionTile';
import { BentoCard } from '../../components/bento/BentoCard';
import { HatchedBarChart, HatchedBarItem } from '../../components/bento/HatchedBarChart';
import { TrendAreaChart } from '../../components/bento/TrendAreaChart';
import { SoftModal } from '../../components/ui/SoftModal';
import { SoftSelect } from '../../components/ui/SoftSelect';
import { MonthlyBudgetModal } from './MonthlyBudgetModal';
import { accountRepository } from '../../repositories/AccountRepository';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { transactionRepository } from '../../repositories/TransactionRepository';
import {
  analyticsService,
  SpendingTrendRange,
  SpendingTrendResult,
} from '../../services/AnalyticsService';
import { categorizationService } from '../../services/CategorizationService';
import { currencyService, SUPPORTED_DISPLAY_CURRENCIES } from '../../services/CurrencyService';
import { MonthlySummary } from '../../types/analytics';
import {
  AccountType,
  AccountWithBalance,
  Category,
  TransactionType,
  TransactionWithMeta,
} from '../../types/finance';

const StatementImportModal = lazy(() =>
  import('./StatementImportModal').then((m) => ({ default: m.StatementImportModal }))
);

export const BankingBentoPage: React.FC = () => {
  const {
    locale,
    displayCurrency,
    setDisplayCurrency,
    fxRates,
    bumpRevision,
    revision,
    openOrCreateTransactionNote,
    pendingIntent,
    consumeIntent,
    monobank,
    cancelMonobankSync,
    triggerMonobankSync,
    privatbank,
    cancelPrivatBankSync,
    triggerPrivatBankSync,
    openBanksSettings,
  } = useLifeOS();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);

  const [bankNotice, setBankNotice] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [activeAccountIdx, setActiveAccountIdx] = useState(0);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<TransactionWithMeta[]>([]);
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [trend, setTrend] = useState<SpendingTrendResult | null>(null);
  const [range, setRange] = useState<SpendingTrendRange>('month');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | TransactionType>('all');
  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const loadVersion = useRef(0);

  // Modals
  const [showImport, setShowImport] = useState(false);
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [showTxModal, setShowTxModal] = useState(false);
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [txAmount, setTxAmount] = useState('');
  const [txDesc, setTxDesc] = useState('');
  const [txCategoryId, setTxCategoryId] = useState('');
  const [txToAccountId, setTxToAccountId] = useState('');
  const [txDate, setTxDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));

  // New Account modal
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('card');
  const [accCurrency, setAccCurrency] = useState('UAH');
  const [accInitial, setAccInitial] = useState('0');
  const [deleteAccountTarget, setDeleteAccountTarget] = useState<{
    account: AccountWithBalance;
    txCount: number;
  } | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const currentMonth = format(new Date(), 'yyyy-MM');

  const loadAll = useCallback(async () => {
    const version = ++loadVersion.current;
    setError(null);
    try {
      const [accs, cats, txs, monthly, trendData] = await Promise.all([
        accountRepository.findAllWithBalances(),
        categoryRepository.findAllActive('name ASC'),
        transactionRepository.findFiltered({ search: search || undefined, limit: 60 }),
        analyticsService.getMonthlySummary(currentMonth, displayCurrency, locale),
        analyticsService.getSpendingTrend(range, displayCurrency, locale),
      ]);
      if (version !== loadVersion.current) return;
      setAccounts(accs);
      setAccountsLoaded(true);
      setCategories(cats);
      setTransactions(txs);
      setSummary(monthly);
      setTrend(trendData);
    } catch (cause) {
      if (version === loadVersion.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : t('Could not load banking data.', 'Не удалось загрузить финансовые данные.', 'Не вдалося завантажити фінансові дані.')
        );
      }
    }
  }, [currentMonth, search, displayCurrency, range, locale, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, revision, fxRates]);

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

  const handleConfirmDeleteAccount = async () => {
    if (!deleteAccountTarget || deletingAccount) return;
    setDeletingAccount(true);
    setError(null);
    try {
      await accountRepository.softDeleteWithTransactions(deleteAccountTarget.account.id);
      setDeleteAccountTarget(null);
      setActiveAccountIdx(0);
      await loadAll();
      bumpRevision();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t('Could not delete account.', 'Не удалось удалить счёт.', 'Не вдалося видалити рахунок.')
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  const activeAccount = accounts[activeAccountIdx % Math.max(1, accounts.length)] ?? null;
  const activeAccCurrency = activeAccount?.currency ?? 'UAH';
  const transferTargets = accounts.filter(
    (a) => a.id !== activeAccount?.id && a.currency === activeAccCurrency
  );

  // Total Balance converted cleanly into displayCurrency
  const convertedTotalBalance = useMemo(
    () =>
      accounts.reduce(
        (sum, acc) => sum + currencyService.convert(acc.current_balance, acc.currency, displayCurrency),
        0
      ),
    [accounts, displayCurrency, fxRates]
  );

  useEffect(() => {
    if (pendingIntent !== 'add-expense' || !accountsLoaded) return;
    consumeIntent();
    setTxType('expense');
    setTxCategoryId('');
    setTxToAccountId('');
    setFormError(null);
    if (accounts.length > 0) setShowTxModal(true);
    else setShowAccountModal(true);
  }, [pendingIntent, accountsLoaded, accounts.length, consumeIntent]);

  const filteredTransactions = useMemo(
    () => (txTypeFilter === 'all' ? transactions : transactions.filter((tx) => tx.type === txTypeFilter)),
    [transactions, txTypeFilter]
  );

  const effectiveMonthlyLimit = summary?.overallBudgetLimit ?? 0;

  const daysLeftInMonth = Math.max(0, getDaysInMonth(new Date()) - new Date().getDate());

  const budgetUsedPct =
    summary?.overallBudgetUsagePercent !== null && summary?.overallBudgetUsagePercent !== undefined
      ? Math.round(summary.overallBudgetUsagePercent)
      : null;

  const budgetStatus = summary?.overallBudgetStatus ?? 'none';

  const overLimitCount =
    summary?.budgetProgress.filter((b) => b.limitStatus === 'exceeded').length ?? 0;

  const hatchedCategories: HatchedBarItem[] = useMemo(() => {
    const items = summary?.byCategory ?? [];
    const top7 = items.slice(0, 7);
    const maxAmt = Math.max(...top7.map((c) => c.amount), 1);
    return top7.map((c) => ({
      label: c.categoryName.slice(0, 8),
      percent: c.percentage,
      highlight: c.amount === maxAmt,
      tooltip: `${c.categoryName}: ${c.amount.toFixed(2)} ${summary?.currency} · ${c.percentage}%`,
    }));
  }, [summary]);

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const num = Number(txAmount);
    if (!activeAccount || !Number.isFinite(num) || num <= 0) {
      setFormError(
        t(
          'Choose an account and enter an amount greater than zero.',
          'Выберите счёт и укажите сумму больше нуля.',
          'Оберіть рахунок та вкажіть суму більшу за нуль.'
        )
      );
      return;
    }
    if (txType === 'transfer' && !transferTargets.some((a) => a.id === txToAccountId)) {
      setFormError(
        t(
          'Choose a different destination account in the same currency.',
          'Выберите другой счёт в той же валюте.',
          'Оберіть інший рахунок у тій же валюті.'
        )
      );
      return;
    }
    setSaving(true);
    try {
      await transactionRepository.create({
        account_id: activeAccount.id,
        to_account_id: txType === 'transfer' ? txToAccountId : null,
        category_id: txType === 'transfer' ? null : txCategoryId || null,
        type: txType,
        amount: num,
        currency: activeAccount.currency,
        occurred_at: new Date(`${txDate}T12:00:00.000Z`).toISOString(),
        description:
          txDesc.trim() ||
          (txType === 'transfer'
            ? t('Account transfer', 'Перевод между счетами', 'Переказ між рахунками')
            : t('Manual entry', 'Ручная операция', 'Ручна операція')),
      });
      setTxAmount('');
      setTxDesc('');
      setShowTxModal(false);
      await loadAll();
      bumpRevision();
    } catch (cause) {
      setFormError(
        cause instanceof Error
          ? cause.message
          : t('Could not save the transaction.', 'Не удалось сохранить операцию.', 'Не вдалося зберегти операцію.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim() || saving) return;
    setFormError(null);
    if (!Number.isFinite(Number(accInitial))) {
      setFormError(t('Enter a valid initial balance.', 'Введите корректный баланс.', 'Введіть коректний баланс.'));
      return;
    }
    setSaving(true);
    try {
      await accountRepository.create({
        name: accName.trim(),
        type: accType,
        currency: accCurrency,
        initial_balance: Number(accInitial),
      });
      setAccName('');
      setAccInitial('0');
      setShowAccountModal(false);
      await loadAll();
      bumpRevision();
    } catch (cause) {
      setFormError(
        cause instanceof Error
          ? cause.message
          : t('Could not create the account.', 'Не удалось создать счёт.', 'Не вдалося створити рахунок.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDescAutoCategorize = async (val: string) => {
    setTxDesc(val);
    if (val.trim().length >= 2) {
      try {
        const match = await categorizationService.suggestCategoryId(val);
        if (match && categories.some((c) => c.id === match && c.type === txType)) setTxCategoryId(match);
      } catch {
        /* ignore suggestion error */
      }
    }
  };

  const accountTypeLabel = (type: AccountType) => {
    if (type === 'card') return t('Card', 'Карта', 'Картка');
    if (type === 'cash') return t('Cash', 'Наличные', 'Готівка');
    return t('Bank account', 'Банковский счёт', 'Банківський рахунок');
  };

  const txTypeLabel = (type: 'all' | TransactionType) => {
    if (type === 'all') return t('All', 'Все', 'Всі');
    if (type === 'expense') return t('Expense', 'Расход', 'Витрата');
    if (type === 'income') return t('Income', 'Доход', 'Дохід');
    return t('Transfer', 'Перевод', 'Переказ');
  };

  if (error && !summary) {
    return (
      <BentoCard className="p-5 text-sm text-muted">
        <p role="alert" className="text-danger">{error}</p>
        <button type="button" onClick={() => void loadAll()} className="mt-3 text-info">
          {t('Retry', 'Повторить', 'Повторити')}
        </button>
      </BentoCard>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch">
      {error && <p role="alert" className="md:col-span-2 lg:col-span-12 text-sm text-danger">{error}</p>}

      {/* LEFT COLUMN: Connected Accounts & Limits + Spending Trend */}
      <div className="lg:col-span-4 flex flex-col gap-4">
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
                  if (accounts.length === 0) {
                    setFormError(null);
                    setShowAccountModal(true);
                  } else if (accounts.length > 1) {
                    setActiveAccountIdx((i) => (i + 1) % accounts.length);
                  }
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
                onClick={() => {
                  setTxType('expense');
                  setTxCategoryId('');
                  setTxToAccountId('');
                  setFormError(null);
                  activeAccount ? setShowTxModal(true) : setShowAccountModal(true);
                }}
              />
              <button
                type="button"
                onClick={() => setShowBudgetModal(true)}
                title={t('Configure monthly budget limits', 'Настроить лимиты бюджета на месяц', 'Налаштувати ліміти бюджету на місяць')}
                className="flex-1 min-w-0 bento-inner p-3.5 flex flex-col justify-between gap-1.5 hover:border-accent/60 transition-colors text-left"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                    <span>{t('Monthly Budget', 'Бюджет месяца', 'Бюджет місяця')}</span>
                    <SlidersHorizontal className="w-3 h-3 opacity-75" />
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-card border border-line text-ink shrink-0">
                    {daysLeftInMonth}{t('d left', 'д ост.', 'д зал.')}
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

        {/* Spending vs Budget Trend */}
        <BentoCard className="p-4 flex-1 space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-ink">
              {t(`Spending · ${displayCurrency}`, `Расходы · ${displayCurrency}`, `Витрати · ${displayCurrency}`)}{' '}
              <span className={`text-xs ml-1.5 ${(summary?.expenseChangePercent ?? 0) > 0 ? 'text-danger' : 'text-accent-ink'}`}>
                {summary?.expenseChangePercent !== null && summary?.expenseChangePercent !== undefined
                  ? `${summary.expenseChangePercent > 0 ? '+' : ''}${summary.expenseChangePercent}%`
                  : t('No prior-month comparison', 'Нет сравнения с прошлым мес.', 'Немає порівняння з мин. міс.')}
              </span>
            </h3>
          </div>

          <div className="flex items-center gap-1 rounded-full bg-inset/80 border border-line/60 p-1 text-[11.5px]">
            {(
              [
                ['day', t('Day', 'День', 'День')],
                ['week', t('Week', 'Неделя', 'Тиждень')],
                ['two_week', t('2 Wks', '2 нед.', '2 тижні')],
                ['month', t('Month', 'Месяц', 'Місяць')],
                ['year', t('Year', 'Год', 'Рік')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRange(id)}
                className={`flex-1 py-1 px-1.5 rounded-full text-center whitespace-nowrap transition-colors ${
                  range === id
                    ? 'bg-card text-ink font-medium shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-accent/20 text-accent-ink border border-accent/60">
                {t('Income', 'Доход', 'Дохід')} +{(trend?.totalIncome ?? summary?.totalIncome ?? 0).toLocaleString(intlLoc, { maximumFractionDigits: 0 })} {displayCurrency}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-danger/10 text-danger border border-danger/40">
                {t('Over limit', 'Лимит превышен', 'Ліміт перевищено')}: {overLimitCount}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSearch((s) => !s)}
                aria-label={t('Search transactions', 'Поиск операций', 'Пошук операцій')}
                aria-pressed={showSearch}
                className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors ${
                  showSearch
                    ? 'bg-ink text-canvas border-ink'
                    : 'bg-inset border-line text-muted hover:text-ink'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => { setFormError(null); accounts.length ? setShowImport(true) : setShowAccountModal(true); }}
                aria-label={t('Import CSV/XLSX Statement', 'Импорт выписки CSV/XLSX', 'Імпорт виписки CSV/XLSX')}
                title={t('Import CSV/XLSX Statement', 'Импорт выписки CSV/XLSX', 'Імпорт виписки CSV/XLSX')}
                className="w-7 h-7 rounded-full bg-inset border border-line flex items-center justify-center text-muted hover:text-accent-ink"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {(trend?.totalExpense ?? 0) > 0 && trend ? (
            <TrendAreaChart data={trend.points} height={138} />
          ) : (
            <div className="h-[138px] flex items-center justify-center text-xs text-muted">
              {t(
                `No expenses in ${displayCurrency} for selected period`,
                `Нет расходов за выбранный период (${displayCurrency})`,
                `Немає витрат за обраний період (${displayCurrency})`
              )}
            </div>
          )}
        </BentoCard>
      </div>

      {/* CENTER COLUMN: Live Transactions & Notes */}
      <BentoCard className="lg:col-span-4 p-5 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-ink">
            {t('Recent Transactions & Notes', 'Последние операции и заметки', 'Останні операції та нотатки')}
          </h3>
          <div className="flex items-center gap-1 rounded-full bg-inset border border-line p-0.5 text-[11px]">
            {(['all', 'expense', 'income'] as const).map((typeId) => (
              <button
                key={typeId}
                type="button"
                onClick={() => setTxTypeFilter(typeId)}
                className={`px-2 py-0.5 rounded-full transition-colors ${
                  txTypeFilter === typeId ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {txTypeLabel(typeId)}
              </button>
            ))}
          </div>
        </div>

        {showSearch && (
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search transactions...', 'Поиск операций...', 'Пошук операцій...')}
            className="w-full bg-inset border border-line rounded-xl px-3 py-2 text-xs text-ink outline-none focus:border-accent-ink/60"
          />
        )}

        <div className="divide-y divide-line max-h-[500px] overflow-y-auto pr-0.5 flex-1">
          {filteredTransactions.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted">
              {search || txTypeFilter !== 'all'
                ? t('No transactions match your filter.', 'Нет операций по фильтру.', 'Немає операцій за фільтром.')
                : t(
                    'No transactions yet. Import a CSV/XLSX statement or add an expense.',
                    'Операций пока нет. Импортируйте выписку или добавьте расход.',
                    'Операцій ще немає. Імпортуйте виписку або додайте витрату.'
                  )}
            </div>
          ) : (
            filteredTransactions.map((tx) => (
              <div
                key={tx.id}
                className="group bento-row px-2.5 py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      tx.type === 'income'
                        ? 'bg-accent/20 text-accent-ink'
                        : 'bg-inset text-ink'
                    }`}
                  >
                    {tx.type === 'income' ? (
                      <ArrowDownLeft className="w-4 h-4" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4" />
                    )}
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="text-[13px] font-medium text-ink truncate">
                      {tx.description || tx.category_name || t('Transaction', 'Операция', 'Операція')}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-muted">
                      <span>{tx.occurred_at.slice(0, 10)}</span>
                      {tx.type === 'transfer' && <span>{tx.account_name} → {tx.to_account_name}</span>}
                      {tx.category_name && (
                        <span className="px-2 py-0.5 rounded-md bg-inset border border-line text-ink">
                          {tx.category_name}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void openOrCreateTransactionNote(tx).catch((cause) =>
                            setError(cause instanceof Error ? cause.message : t('Could not open the note.', 'Не удалось открыть заметку.', 'Не вдалося відкрити нотатку.'))
                          )
                        }
                        className="inline-flex items-center gap-1 text-info hover:underline"
                      >
                        <FileText className="w-3 h-3" />
                        {t('Note', 'Заметка', 'Нотатка')} &gt;
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        tx.type === 'income' ? 'text-accent-ink' : 'text-ink'
                      }`}
                    >
                      {tx.type === 'transfer' ? '↔ ' : tx.type === 'income' ? '+' : '-'}
                      {tx.amount.toLocaleString(intlLoc, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      <span className="text-[10px] font-normal text-muted">{tx.currency}</span>
                    </span>
                    {tx.currency !== displayCurrency && (
                      <div className="text-[10px] text-muted tabular-nums">
                        ≈ {currencyService.convert(tx.amount, tx.currency, displayCurrency).toLocaleString(intlLoc, {
                          maximumFractionDigits: 2,
                        })}{' '}
                        {displayCurrency}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await transactionRepository.softDelete(tx.id);
                        await loadAll();
                        bumpRevision();
                      } catch (cause) {
                        setError(cause instanceof Error ? cause.message : t('Could not delete transaction.', 'Не удалось удалить операцию.', 'Не вдалося видалити операцію.'));
                      }
                    }}
                    className="p-1 text-faint hover:text-danger opacity-45 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                    title={t('Delete transaction', 'Удалить операцию', 'Видалити операцію')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </BentoCard>

      {/* RIGHT COLUMN: Category Spending Breakdown + Accounts Overview */}
      <div className="md:col-span-2 lg:col-span-4 flex flex-col gap-4">
        <BentoCard className="p-5 space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-sm font-medium text-ink">
                {t('Category Spending Breakdown', 'Расходы по категориям', 'Витрати за категоріями')}
              </h3>
              <div className="text-3xl font-semibold text-ink tracking-tight tabular-nums mt-1">
                {budgetUsedPct === null ? '—' : `${budgetUsedPct}%`}
              </div>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] bg-inset border border-line text-muted">
                {t('Monthly', 'Месяц', 'Місяць')} · {displayCurrency}
              </span>
              <button
                type="button"
                onClick={() => setShowBudgetModal(true)}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                  budgetStatus === 'exceeded'
                    ? 'bg-danger/10 text-danger border-danger/40 hover:bg-danger/15'
                    : budgetStatus === 'warning'
                    ? 'bg-warn/15 text-warn border-warn/40 hover:bg-warn/20'
                    : 'bg-accent/20 text-accent-ink border-accent/60 hover:bg-accent/30'
                }`}
              >
                {budgetUsedPct === null
                  ? t('Set budget', 'Задать лимит', 'Задати ліміт')
                  : budgetUsedPct >= 100
                  ? t('Over budget', 'Превышен', 'Перевищено')
                  : budgetUsedPct >= 80
                  ? t('Near limit', 'Почти лимит', 'Майже ліміт')
                  : t('On track', 'В норме', 'У нормі')}
              </button>
            </div>
          </div>

          <div className="text-[11px] text-muted">
            {budgetUsedPct === null
              ? t('Category shares of monthly spending', 'Доли категорий за месяц', 'Частки категорій за місяць')
              : t('Budget used · bars show category share', 'Использование бюджета по категориям', 'Використання бюджету за категоріями')}
          </div>
          {hatchedCategories.length > 0 ? (
            <HatchedBarChart items={hatchedCategories} />
          ) : (
            <div className="h-[148px] flex items-center justify-center text-xs text-muted">
              {t('No expenses this month', 'Нет расходов в этом месяце', 'Немає витрат цього місяця')}
            </div>
          )}
        </BentoCard>

        <BentoCard className="p-5 flex-1 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-ink">
              {t('Accounts & Wallets', 'Счета и кошельки', 'Рахунки та гаманці')}
            </h3>
            <button
              type="button"
              onClick={() => { setFormError(null); setShowAccountModal(true); }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-inset border border-line text-[11px] text-ink hover:border-accent/60 hover:text-ink transition-colors"
            >
              <Plus className="w-3 h-3" />
              {t('New', 'Новый', 'Новий')}
            </button>
          </div>
          <div className="divide-y divide-line">
            {accounts.map((acc, idx) => (
              <div
                key={acc.id}
                className={`group bento-row px-2.5 py-2 flex items-center justify-between gap-2 ${
                  activeAccount?.id === acc.id ? 'bg-inset' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveAccountIdx(idx)}
                  className="flex-1 min-w-0 text-left flex items-center justify-between gap-2 py-0.5"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-ink truncate">{acc.name}</div>
                    <div className="text-[10.5px] text-muted">{accountTypeLabel(acc.type)}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-semibold text-ink tabular-nums">
                      {acc.current_balance.toLocaleString(intlLoc, { maximumFractionDigits: 2 })}{' '}
                      <span className="text-[10px] text-muted">{acc.currency}</span>
                    </div>
                    {acc.currency !== displayCurrency && (
                      <div className="text-[10px] text-muted tabular-nums">
                        ≈ {currencyService.convert(acc.current_balance, acc.currency, displayCurrency).toLocaleString(intlLoc, {
                          maximumFractionDigits: 2,
                        })}{' '}
                        {displayCurrency}
                      </div>
                    )}
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`${t('Delete account', 'Удалить счёт', 'Видалити рахунок')} ${acc.name}`}
                  title={t('Delete account', 'Удалить счёт', 'Видалити рахунок')}
                  onClick={async () => {
                    const txCount = await accountRepository.countTransactions(acc.id).catch(() => 0);
                    setDeleteAccountTarget({ account: acc, txCount });
                  }}
                  className="p-1.5 rounded-lg text-faint hover:text-danger opacity-50 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </BentoCard>
      </div>

      {/* CSV/XLSX Bank Statement Import Modal */}
      {showImport && (
        <Suspense
          fallback={
            <SoftModal open onClose={() => setShowImport(false)} maxWidthClass="max-w-sm">
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted">
                <LoaderCircle className="w-4 h-4 animate-spin" />
                {t('Loading statement importer…', 'Загрузка импорта…', 'Завантаження імпорту…')}
              </div>
            </SoftModal>
          }
        >
          <StatementImportModal
            accounts={accounts}
            categories={categories}
            onClose={() => setShowImport(false)}
            onImported={async () => {
              await loadAll();
              bumpRevision();
            }}
          />
        </Suspense>
      )}

      {/* Quick Transaction Modal */}
      <SoftModal
        open={showTxModal}
        onClose={() => setShowTxModal(false)}
        title={t('Add Transaction', 'Добавить операцию', 'Додати операцію')}
        subtitle={`${t('Account:', 'Счёт:', 'Рахунок:')} ${activeAccount?.name ?? ''} · ${activeAccCurrency}`}
        headerRight={
          <div className="flex rounded-full bg-inset border border-line p-0.5 text-xs">
            {(['expense', 'income', 'transfer'] as const).map((typeId) => (
              <button
                key={typeId}
                type="button"
                onClick={() => {
                  setTxType(typeId);
                  setTxCategoryId('');
                  setTxToAccountId(typeId === 'transfer' ? transferTargets[0]?.id ?? '' : '');
                  setFormError(null);
                }}
                className={`px-3 py-1 rounded-full transition-colors ${
                  txType === typeId ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {txTypeLabel(typeId)}
              </button>
            ))}
          </div>
        }
      >
        <form onSubmit={handleAddTx} className="space-y-4">
          {formError && <p role="alert" className="text-xs text-danger">{formError}</p>}
          {txType === 'transfer' && transferTargets.length === 0 && (
            <p className="text-xs text-warn">
              {t(
                `Create another ${activeAccCurrency} account to transfer funds.`,
                `Создайте ещё один счёт в ${activeAccCurrency} для перевода.`,
                `Створіть ще один рахунок у ${activeAccCurrency} для переказу.`
              )}
            </p>
          )}

          <div className="space-y-3">
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder={t('Amount', 'Сумма', 'Сума')}
              value={txAmount}
              onChange={(e) => setTxAmount(e.target.value)}
              className="w-full h-10 rounded-xl bg-inset border border-line px-3.5 text-sm text-ink outline-none focus:border-accent-ink/60"
              autoFocus
            />
            <input
              type="text"
              placeholder={t('Description (e.g. ATB, Silpo, Coffee)...', 'Описание (напр. АТБ, Сильпо, Кофе)...', 'Опис (напр. АТБ, Сільпо, Кава)...')}
              value={txDesc}
              onChange={(e) => void handleDescAutoCategorize(e.target.value)}
              className="w-full h-10 rounded-xl bg-inset border border-line px-3.5 text-sm text-ink outline-none focus:border-accent-ink/60"
            />
            <div className="grid grid-cols-2 gap-3">
              {txType === 'transfer' ? (
                <SoftSelect
                  value={txToAccountId}
                  onChange={(val) => setTxToAccountId(val)}
                  ariaLabel={t('Destination account', 'Счёт назначения', 'Рахунок призначення')}
                  placeholder={t('Choose destination', 'Выберите счёт', 'Оберіть рахунок')}
                  options={transferTargets.map((a) => ({
                    value: a.id,
                    label: a.name,
                    hint: a.currency,
                  }))}
                />
              ) : (
                <SoftSelect
                  value={txCategoryId}
                  onChange={(val) => setTxCategoryId(val)}
                  ariaLabel={t('Category', 'Категория', 'Категорія')}
                  options={[
                    { value: '', label: t('Uncategorized', 'Без категории', 'Без категорії') },
                    ...categories
                      .filter((c) => c.type === txType)
                      .map((c) => ({ value: c.id, label: c.name, dotColor: c.color })),
                  ]}
                />
              )}
              <input
                type="date"
                required
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowTxModal(false)}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              disabled={saving || (txType === 'transfer' && transferTargets.length === 0)}
              className="px-4 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-40"
            >
              {saving ? t('Saving…', 'Сохранение…', 'Збереження…') : t('Save Transaction', 'Сохранить', 'Зберегти')}
            </button>
          </div>
        </form>
      </SoftModal>

      {/* New Account Modal */}
      <SoftModal
        open={showAccountModal}
        onClose={() => setShowAccountModal(false)}
        title={t('New Account / Wallet', 'Новый счёт / кошелёк', 'Новий рахунок / гаманець')}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleCreateAccount} className="space-y-4">
          {formError && <p role="alert" className="text-xs text-danger">{formError}</p>}
          <div className="space-y-3">
            <input
              type="text"
              required
              autoFocus
              placeholder={t('Account name (e.g. Monobank Black)', 'Название счёта (напр. Monobank Black)', 'Назва рахунку (напр. Monobank Black)')}
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              className="w-full h-10 rounded-xl bg-inset border border-line px-3.5 text-sm text-ink outline-none focus:border-accent-ink/60"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <SoftSelect<AccountType>
                value={accType}
                onChange={(val) => setAccType(val)}
                ariaLabel={t('Account type', 'Тип счёта', 'Тип рахунку')}
                options={[
                  { value: 'card', label: t('Card', 'Карта', 'Картка') },
                  { value: 'cash', label: t('Cash', 'Наличные', 'Готівка') },
                  { value: 'bank_account', label: t('Bank Account', 'Банковский счёт', 'Банківський рахунок') },
                ]}
              />
              <SoftSelect
                value={accCurrency}
                onChange={(val) => setAccCurrency(val)}
                ariaLabel={t('Account currency', 'Валюта счёта', 'Валюта рахунку')}
                menuMinWidth={120}
                options={[
                  { value: 'UAH', label: 'UAH' },
                  { value: 'USD', label: 'USD' },
                  { value: 'EUR', label: 'EUR' },
                ]}
              />
            </div>
            <input
              type="number"
              step="0.01"
              placeholder={t('Initial balance', 'Начальный баланс', 'Початковий баланс')}
              value={accInitial}
              onChange={(e) => setAccInitial(e.target.value)}
              className="w-full h-10 rounded-xl bg-inset border border-line px-3.5 text-sm text-ink outline-none focus:border-accent-ink/60"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAccountModal(false)}
              className="px-3.5 py-1.5 text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-40"
            >
              {saving ? t('Creating…', 'Создание…', 'Створення…') : t('Create Account', 'Создать счёт', 'Створити рахунок')}
            </button>
          </div>
        </form>
      </SoftModal>

      <MonthlyBudgetModal
        open={showBudgetModal}
        month={currentMonth}
        onClose={() => setShowBudgetModal(false)}
        onSaved={loadAll}
      />

      {/* Delete Account Confirmation Modal */}
      <SoftModal
        open={Boolean(deleteAccountTarget)}
        onClose={() => !deletingAccount && setDeleteAccountTarget(null)}
        title={
          deleteAccountTarget
            ? `${t('Delete account', 'Удалить счёт', 'Видалити рахунок')} «${deleteAccountTarget.account.name}»?`
            : ''
        }
        maxWidthClass="max-w-sm"
      >
        {deleteAccountTarget && (
          <div className="space-y-4">
            <div className="bento-inner p-3 flex items-center justify-between text-xs">
              <span className="text-muted">{t('Current balance', 'Текущий баланс', 'Поточний баланс')}</span>
              <span className="font-semibold text-ink tabular-nums">
                {deleteAccountTarget.account.current_balance.toLocaleString(intlLoc, {
                  maximumFractionDigits: 2,
                })}{' '}
                {deleteAccountTarget.account.currency}
              </span>
            </div>
            <p className="text-xs text-muted leading-relaxed">
              {deleteAccountTarget.txCount > 0
                ? t(
                    `Linked transactions (${deleteAccountTarget.txCount}) will also be deleted. This action cannot be undone.`,
                    `Также будут удалены связанные операции (${deleteAccountTarget.txCount} шт.). Это действие нельзя отменить.`,
                    `Також буде видалено пов’язані операції (${deleteAccountTarget.txCount} шт.). Цю дію неможливо скасувати.`
                  )
                : t(
                    'This account will be removed from your wallets. This action cannot be undone.',
                    'Счёт будет удалён из списка кошельков. Это действие нельзя отменить.',
                    'Рахунок буде видалено зі списку гаманців. Цю дію неможливо скасувати.'
                  )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setDeleteAccountTarget(null)}
                className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
              >
                {t('Cancel', 'Отмена', 'Скасувати')}
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => void handleConfirmDeleteAccount()}
                className="px-4 py-2 rounded-xl bg-danger text-white text-xs font-semibold hover:opacity-90"
              >
                {deletingAccount ? t('Deleting…', 'Удаление…', 'Видалення…') : t('Delete', 'Удалить', 'Видалити')}
              </button>
            </div>
          </div>
        )}
      </SoftModal>
    </div>
  );
};
