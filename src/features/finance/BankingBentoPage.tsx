import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { LoaderCircle, Search, Upload } from 'lucide-react';
import { getIntlLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { WidgetErrorBoundary } from '../../app/ScreenErrorBoundary';
import { BentoCard } from '../../components/bento/BentoCard';
import { HatchedBarChart, HatchedBarItem } from '../../components/bento/HatchedBarChart';
import { TrendAreaChart } from '../../components/bento/TrendAreaChart';
import { SoftModal } from '../../components/ui/SoftModal';
import { accountRepository } from '../../repositories/AccountRepository';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { transactionRepository } from '../../repositories/TransactionRepository';
import {
  analyticsService,
  SpendingTrendRange,
  SpendingTrendResult,
} from '../../services/AnalyticsService';
import { categorizationService } from '../../services/CategorizationService';
import { currencyService } from '../../services/CurrencyService';
import { MonthlySummary } from '../../types/analytics';
import {
  AccountType,
  AccountWithBalance,
  Category,
  TransactionType,
  TransactionWithMeta,
} from '../../types/finance';
import { AccountsLimitsCard } from './components/AccountsLimitsCard';
import {
  DeleteAccountModal,
  NewAccountModal,
  QuickTransactionModal,
} from './components/FinanceModals';
import { TransactionsFeedCard } from './components/TransactionsFeedCard';
import { WalletsListCard } from './components/WalletsListCard';
import { MonthlyBudgetModal } from './MonthlyBudgetModal';

const StatementImportModal = lazy(() =>
  import('./StatementImportModal').then((m) => ({ default: m.StatementImportModal }))
);

export const BankingBentoPage: React.FC = () => {
  const { locale, displayCurrency, fxRates } = usePreferences();
  const {
    bumpRevision,
    revision,
    openOrCreateTransactionNote,
    pendingIntent,
    consumeIntent,
  } = useWorkspace();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);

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

  const handleOpenNote = useCallback(
    (tx: TransactionWithMeta) => {
      void openOrCreateTransactionNote(tx).catch((cause) =>
        setError(
          cause instanceof Error
            ? cause.message
            : t('Could not open the note.', 'Не удалось открыть заметку.', 'Не вдалося відкрити нотатку.')
        )
      );
    },
    [openOrCreateTransactionNote, t]
  );

  const handleDeleteTx = useCallback(
    (txId: string) => {
      void (async () => {
        try {
          await transactionRepository.softDelete(txId);
          await loadAll();
          bumpRevision();
        } catch (cause) {
          setError(
            cause instanceof Error
              ? cause.message
              : t('Could not delete transaction.', 'Не удалось удалить операцию.', 'Не вдалося видалити операцію.')
          );
        }
      })();
    },
    [loadAll, bumpRevision, t]
  );

  const handleRequestDeleteAccount = useCallback((acc: AccountWithBalance) => {
    void accountRepository
      .countTransactions(acc.id)
      .catch(() => 0)
      .then((txCount) => setDeleteAccountTarget({ account: acc, txCount }));
  }, []);

  const handleCycleAccount = useCallback(() => {
    setActiveAccountIdx((i) => (i + 1) % Math.max(1, accounts.length));
  }, [accounts.length]);

  const handleOpenNewAccount = useCallback(() => {
    setFormError(null);
    setShowAccountModal(true);
  }, []);

  const handleOpenAddExpense = useCallback(() => {
    setTxType('expense');
    setTxCategoryId('');
    setTxToAccountId('');
    setFormError(null);
    if (activeAccount) setShowTxModal(true);
    else setShowAccountModal(true);
  }, [activeAccount]);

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
        <WidgetErrorBoundary>
          <AccountsLimitsCard
            accounts={accounts}
            activeAccount={activeAccount}
            convertedTotalBalance={convertedTotalBalance}
            summary={summary}
            onCycleAccount={handleCycleAccount}
            onOpenNewAccount={handleOpenNewAccount}
            onOpenAddExpense={handleOpenAddExpense}
            onOpenBudgetModal={() => setShowBudgetModal(true)}
          />
        </WidgetErrorBoundary>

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
                  range === id ? 'bg-card text-ink font-medium shadow-sm' : 'text-muted hover:text-ink'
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
                onClick={() => {
                  setFormError(null);
                  if (accounts.length) setShowImport(true);
                  else setShowAccountModal(true);
                }}
                aria-label={t('Import CSV/XLSX Statement', 'Импорт выписки CSV/XLSX', 'Імпорт виписки CSV/XLSX')}
                title={t('Import CSV/XLSX Statement', 'Импорт выписки CSV/XLSX', 'Імпорт виписки CSV/XLSX')}
                className="w-7 h-7 rounded-full bg-inset border border-line flex items-center justify-center text-muted hover:text-accent-ink"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {(trend?.totalExpense ?? 0) > 0 && trend ? (
            <WidgetErrorBoundary>
              <TrendAreaChart data={trend.points} height={138} />
            </WidgetErrorBoundary>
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
      <WidgetErrorBoundary className="lg:col-span-4">
        <TransactionsFeedCard
          transactions={filteredTransactions}
          txTypeFilter={txTypeFilter}
          onChangeTypeFilter={setTxTypeFilter}
          showSearch={showSearch}
          search={search}
          onChangeSearch={setSearch}
          onOpenNote={handleOpenNote}
          onDeleteTx={handleDeleteTx}
        />
      </WidgetErrorBoundary>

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
            <WidgetErrorBoundary>
              <HatchedBarChart items={hatchedCategories} />
            </WidgetErrorBoundary>
          ) : (
            <div className="h-[148px] flex items-center justify-center text-xs text-muted">
              {t('No expenses this month', 'Нет расходов в этом месяце', 'Немає витрат цього місяця')}
            </div>
          )}
        </BentoCard>

        <WalletsListCard
          accounts={accounts}
          activeAccountId={activeAccount?.id ?? null}
          onSelectAccount={setActiveAccountIdx}
          onOpenNewAccount={handleOpenNewAccount}
          onRequestDeleteAccount={handleRequestDeleteAccount}
        />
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

      <QuickTransactionModal
        open={showTxModal}
        onClose={() => setShowTxModal(false)}
        activeAccount={activeAccount}
        transferTargets={transferTargets}
        categories={categories}
        txType={txType}
        onChangeTxType={(typeId) => {
          setTxType(typeId);
          setTxCategoryId('');
          setTxToAccountId(typeId === 'transfer' ? transferTargets[0]?.id ?? '' : '');
          setFormError(null);
        }}
        txAmount={txAmount}
        onChangeTxAmount={setTxAmount}
        txDesc={txDesc}
        onChangeTxDesc={(v) => void handleDescAutoCategorize(v)}
        txCategoryId={txCategoryId}
        onChangeTxCategoryId={setTxCategoryId}
        txToAccountId={txToAccountId}
        onChangeTxToAccountId={setTxToAccountId}
        txDate={txDate}
        onChangeTxDate={setTxDate}
        formError={formError}
        saving={saving}
        onSubmit={handleAddTx}
      />

      <NewAccountModal
        open={showAccountModal}
        onClose={() => setShowAccountModal(false)}
        accName={accName}
        onChangeAccName={setAccName}
        accType={accType}
        onChangeAccType={setAccType}
        accCurrency={accCurrency}
        onChangeAccCurrency={setAccCurrency}
        accInitial={accInitial}
        onChangeAccInitial={setAccInitial}
        formError={formError}
        saving={saving}
        onSubmit={handleCreateAccount}
      />

      <MonthlyBudgetModal
        open={showBudgetModal}
        month={currentMonth}
        onClose={() => setShowBudgetModal(false)}
        onSaved={loadAll}
      />

      <DeleteAccountModal
        target={deleteAccountTarget}
        deleting={deletingAccount}
        onClose={() => setDeleteAccountTarget(null)}
        onConfirm={() => void handleConfirmDeleteAccount()}
      />
    </div>
  );
};
