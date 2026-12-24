import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { LoaderCircle } from 'lucide-react';
import { getIntlLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { WidgetErrorBoundary } from '../../app/ScreenErrorBoundary';
import { BentoCard } from '../../components/bento/BentoCard';
import { TrendAreaChart } from '../../components/bento/TrendAreaChart';
import { SoftModal } from '../../components/ui/SoftModal';
import { dbClient } from '../../db/client';
import { accountRepository } from '../../repositories/AccountRepository';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { ruleRepository } from '../../repositories/RuleRepository';
import { transactionRepository } from '../../repositories/TransactionRepository';
import {
  analyticsService,
  FX_TRANSFER_HASH_PREFIX,
  SpendingTrendRange,
  SpendingTrendResult,
} from '../../services/AnalyticsService';
import { currencyService } from '../../services/CurrencyService';
import { useUIStore } from '../../stores';
import { MonthlySummary } from '../../types/analytics';
import {
  AccountType,
  AccountWithBalance,
  Category,
  CategorizationRule,
  TransactionType,
  TransactionWithMeta,
} from '../../types/finance';
import { AccountsLimitsCard } from './components/AccountsLimitsCard';
import { CategoryBreakdownCard } from './components/CategoryBreakdownCard';
import {
  DeleteAccountModal,
  NewAccountModal,
  QuickTransactionModal,
  RuleSuggestion,
} from './components/FinanceModals';
import { TransactionsFeedCard } from './components/TransactionsFeedCard';
import { WalletsListCard } from './components/WalletsListCard';
import { MonthlyBudgetModal } from './MonthlyBudgetModal';

const StatementImportModal = lazy(() =>
  import('./StatementImportModal').then((m) => ({ default: m.StatementImportModal }))
);
const TransactionDetailsSheet = lazy(() =>
  import('./components/TransactionDetailsSheet').then((m) => ({ default: m.TransactionDetailsSheet }))
);

function localizeFinanceError(
  message: string,
  t: (en: string, ruText: string, ukText: string) => string
): string {
  const lower = message.toLowerCase();
  if (lower.includes('greater than zero')) {
    return t(
      'Transaction amount must be greater than zero.',
      'Сумма операции должна быть больше нуля.',
      'Сума операції має бути більшою за нуль.'
    );
  }
  if (lower.includes('active destination account')) {
    return t(
      'Choose an active destination account.',
      'Выберите активный счёт получателя.',
      'Оберіть активний рахунок отримувача.'
    );
  }
  if (lower.includes('active account')) {
    return t('Choose an active account.', 'Выберите активный счёт.', 'Оберіть активний рахунок.');
  }
  if (lower.includes('currency must match')) {
    return t(
      'Transaction currency must match the account currency.',
      'Валюта операции должна совпадать с валютой счёта.',
      'Валюта операції має збігатися з валютою рахунку.'
    );
  }
  if (lower.includes('different destination account')) {
    return t(
      'Choose a different destination account for the transfer.',
      'Выберите другой счёт получателя для перевода.',
      'Оберіть інший рахунок отримувача для переказу.'
    );
  }
  if (lower.includes('different currencies')) {
    return t(
      'Transfers between different currencies are not supported yet.',
      'Переводы между разными валютами пока не поддерживаются.',
      'Перекази між різними валютами поки не підтримуються.'
    );
  }
  return message;
}

export const BankingBentoPage: React.FC = () => {
  const { locale, displayCurrency, fxRates } = usePreferences();
  const bankingSearchPreset = useUIStore((s) => s.bankingSearchPreset);
  const setBankingSearchPreset = useUIStore((s) => s.setBankingSearchPreset);
  const targetTransactionId = useUIStore((s) => s.targetTransactionId);
  const setTargetTransactionId = useUIStore((s) => s.setTargetTransactionId);
  const { bumpRevision, revision, openOrCreateTransactionNote, pendingIntent, consumeIntent } =
    useWorkspace();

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
  const [uncategorizedOnly, setUncategorizedOnly] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [uncategorizedCount, setUncategorizedCount] = useState(0);
  const [pageLimit, setPageLimit] = useState(60);
  const [hasMore, setHasMore] = useState(false);
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const [undoBanner, setUndoBanner] = useState<{ label: string; restore: () => Promise<void> } | null>(null);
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
  const [txAccountId, setTxAccountId] = useState('');
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [txAmount, setTxAmount] = useState('');
  const [txDesc, setTxDesc] = useState('');
  const [txCategoryId, setTxCategoryId] = useState('');
  const [txToAccountId, setTxToAccountId] = useState('');
  const [txDate, setTxDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [rules, setRules] = useState<CategorizationRule[]>([]);
  const [dismissedRuleKey, setDismissedRuleKey] = useState<string | null>(null);

  // New / Edit Account modal
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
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
      const [accs, cats, rulesList, txsRaw, uncatCount, monthly, trendData] = await Promise.all([
        accountRepository.findAllWithBalances(),
        categoryRepository.findAllActive('name ASC'),
        ruleRepository.findAllOrdered(),
        transactionRepository.findFiltered({
          search: search || undefined,
          type: txTypeFilter === 'all' ? undefined : txTypeFilter,
          categoryId: !uncategorizedOnly && selectedCategoryId ? selectedCategoryId : undefined,
          uncategorized: uncategorizedOnly || undefined,
          limit: pageLimit + 1,
        }),
        transactionRepository.countUncategorized(),
        analyticsService.getMonthlySummary(currentMonth, displayCurrency, locale),
        analyticsService.getSpendingTrend(range, displayCurrency, locale),
      ]);
      if (version !== loadVersion.current) return;
      const more = txsRaw.length > pageLimit;
      setHasMore(more);
      setTransactions(more ? txsRaw.slice(0, pageLimit) : txsRaw);
      setUncategorizedCount(uncatCount);
      setAccounts(accs);
      setAccountsLoaded(true);
      setCategories(cats);
      setRules(rulesList);
      setSummary(monthly);
      setTrend(trendData);
    } catch (cause) {
      if (version === loadVersion.current) {
        setError(
          cause instanceof Error
            ? localizeFinanceError(cause.message, t)
            : t(
                'Could not load banking data.',
                'Не удалось загрузить финансовые данные.',
                'Не вдалося завантажити фінансові дані.'
              )
        );
      }
    }
  }, [
    currentMonth,
    search,
    txTypeFilter,
    uncategorizedOnly,
    selectedCategoryId,
    pageLimit,
    displayCurrency,
    range,
    locale,
    t,
  ]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, revision, fxRates]);

  // Reset pagination when any filter changes
  useEffect(() => {
    setPageLimit(60);
  }, [search, txTypeFilter, uncategorizedOnly, selectedCategoryId]);

  useEffect(() => {
    if (!undoBanner) return;
    const timer = window.setTimeout(() => setUndoBanner(null), 7000);
    return () => window.clearTimeout(timer);
  }, [undoBanner]);

  useEffect(() => {
    if (bankingSearchPreset === null) return;
    setSearch(bankingSearchPreset);
    setShowSearch(true);
    setTxTypeFilter('all');
    setUncategorizedOnly(false);
    setSelectedCategoryId(null);
    setBankingSearchPreset(null);
  }, [bankingSearchPreset, setBankingSearchPreset]);

  useEffect(() => {
    if (!targetTransactionId) return;
    setSelectedTxId(targetTransactionId);
    setTargetTransactionId(null);
  }, [targetTransactionId, setTargetTransactionId]);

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
  const modalSourceAccount = useMemo(
    () => accounts.find((a) => a.id === txAccountId) ?? activeAccount,
    [accounts, txAccountId, activeAccount]
  );
  const transferTargets = useMemo(
    () => accounts.filter((a) => a.id !== modalSourceAccount?.id),
    [accounts, modalSourceAccount?.id]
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
    setTxAccountId(activeAccount?.id ?? accounts[0]?.id ?? '');
    setTxCategoryId('');
    setTxToAccountId('');
    setDismissedRuleKey(null);
    setFormError(null);
    if (accounts.length > 0) setShowTxModal(true);
    else setShowAccountModal(true);
  }, [pendingIntent, accountsLoaded, accounts, activeAccount?.id, consumeIntent]);

  const filteredTransactions = useMemo(
    () => (txTypeFilter === 'all' ? transactions : transactions.filter((tx) => tx.type === txTypeFilter)),
    [transactions, txTypeFilter]
  );

  const budgetUsedPct =
    summary?.overallBudgetUsagePercent !== null && summary?.overallBudgetUsagePercent !== undefined
      ? Math.round(summary.overallBudgetUsagePercent)
      : null;

  const budgetStatus = summary?.overallBudgetStatus ?? 'none';

  const overLimitCount = summary?.budgetProgress.filter((b) => b.limitStatus === 'exceeded').length ?? 0;

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const num = Number(txAmount);
    if (!modalSourceAccount || !Number.isFinite(num) || num <= 0) {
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
          'Choose a different destination account.',
          'Выберите другой счёт назначения.',
          'Оберіть інший рахунок призначення.'
        )
      );
      return;
    }
    setSaving(true);
    try {
      const [yy, mm, dd] = txDate.split('-').map(Number);
      const now = new Date();
      const occurredLocal = new Date(
        yy,
        (mm || 1) - 1,
        dd || 1,
        now.getHours(),
        now.getMinutes(),
        now.getSeconds()
      );
      const occurredIso = Number.isNaN(occurredLocal.getTime())
        ? now.toISOString()
        : occurredLocal.toISOString();

      const destAccount = txType === 'transfer' ? transferTargets.find((a) => a.id === txToAccountId) : null;
      const baseDesc =
        txDesc.trim() ||
        (txType === 'transfer'
          ? t('Account transfer', 'Перевод между счетами', 'Переказ між рахунками')
          : t('Manual entry', 'Ручная операция', 'Ручна операція'));

      if (txType === 'transfer' && destAccount && destAccount.currency !== modalSourceAccount.currency) {
        const converted =
          Math.round(currencyService.convert(num, modalSourceAccount.currency, destAccount.currency) * 100) /
          100;
        const pairId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        await dbClient.withWriteLock(async () => {
          await transactionRepository.create({
            account_id: modalSourceAccount.id,
            category_id: null,
            type: 'expense',
            amount: num,
            currency: modalSourceAccount.currency,
            occurred_at: occurredIso,
            description: `${baseDesc} → ${destAccount.name} (${converted.toFixed(2)} ${destAccount.currency})`,
            import_hash: `${FX_TRANSFER_HASH_PREFIX}${pairId}:out`,
          });
          await transactionRepository.create({
            account_id: destAccount.id,
            category_id: null,
            type: 'income',
            amount: converted,
            currency: destAccount.currency,
            occurred_at: occurredIso,
            description: `${baseDesc} ← ${modalSourceAccount.name} (${num.toFixed(2)} ${modalSourceAccount.currency})`,
            import_hash: `${FX_TRANSFER_HASH_PREFIX}${pairId}:in`,
          });
        });
      } else {
        await transactionRepository.create({
          account_id: modalSourceAccount.id,
          to_account_id: txType === 'transfer' ? txToAccountId : null,
          category_id: txType === 'transfer' ? null : txCategoryId || null,
          type: txType,
          amount: num,
          currency: modalSourceAccount.currency,
          occurred_at: occurredIso,
          description: baseDesc,
        });
      }
      setTxAmount('');
      setTxDesc('');
      setDismissedRuleKey(null);
      setShowTxModal(false);
      await loadAll();
      bumpRevision();
    } catch (cause) {
      setFormError(
        cause instanceof Error
          ? localizeFinanceError(cause.message, t)
          : t(
              'Could not save the transaction.',
              'Не удалось сохранить операцию.',
              'Не вдалося зберегти операцію.'
            )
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
      setFormError(
        t('Enter a valid initial balance.', 'Введите корректный баланс.', 'Введіть коректний баланс.')
      );
      return;
    }
    setSaving(true);
    try {
      if (editingAccountId) {
        await accountRepository.update(editingAccountId, {
          name: accName.trim(),
          type: accType,
          currency: accCurrency,
          initial_balance: Number(accInitial),
        });
      } else {
        await accountRepository.create({
          name: accName.trim(),
          type: accType,
          currency: accCurrency,
          initial_balance: Number(accInitial),
        });
      }
      setAccName('');
      setAccInitial('0');
      setEditingAccountId(null);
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

  const ruleSuggestion = useMemo<RuleSuggestion | null>(() => {
    if (txType === 'transfer') return null;
    const normalized = txDesc.trim().toLowerCase();
    if (normalized.length < 2) return null;
    for (const rule of rules) {
      if (rule.is_active === 0) continue;
      const kw = rule.keyword.trim();
      const kwLower = kw.toLowerCase();
      if (!kwLower) continue;
      const matched =
        (rule.match_type === 'exact' && normalized === kwLower) ||
        (rule.match_type === 'starts_with' && normalized.startsWith(kwLower)) ||
        (rule.match_type === 'contains' && normalized.includes(kwLower));
      if (!matched) continue;
      const cat = categories.find((c) => c.id === rule.category_id && c.type === txType);
      if (!cat) continue;
      const key = `${rule.id}:${cat.id}`;
      if (dismissedRuleKey === key) return null;
      return {
        categoryId: cat.id,
        keyword: kw,
        categoryName: cat.name,
        categoryColor: cat.color,
        categoryIcon: cat.icon,
      };
    }
    return null;
  }, [txDesc, txType, rules, categories, dismissedRuleKey]);

  const handleDescChange = useCallback((val: string) => {
    setTxDesc(val);
    setDismissedRuleKey(null);
  }, []);

  const handleQuickChangeCategory = useCallback(
    (tx: TransactionWithMeta, nextCategoryId: string) => {
      const normalizedNext = nextCategoryId || null;
      if (normalizedNext === (tx.category_id ?? null)) return;
      const prevCategoryId = tx.category_id;
      const prevCategorySource = tx.category_source;
      void (async () => {
        try {
          await transactionRepository.update(tx.id, {
            category_id: normalizedNext,
            category_source: normalizedNext ? 'manual' : null,
          });
          const nextCatName =
            categories.find((c) => c.id === normalizedNext)?.name ??
            t('Uncategorized', 'Без категории', 'Без категорії');
          setUndoBanner({
            label: t(
              `Category set: ${nextCatName}`,
              `Категория изменена: ${nextCatName}`,
              `Категорію змінено: ${nextCatName}`
            ),
            restore: async () => {
              await transactionRepository.update(tx.id, {
                category_id: prevCategoryId,
                category_source: prevCategorySource ?? null,
              });
            },
          });
          await loadAll();
          bumpRevision();
        } catch (cause) {
          setError(
            cause instanceof Error
              ? localizeFinanceError(cause.message, t)
              : t(
                  'Could not update category.',
                  'Не удалось обновить категорию.',
                  'Не вдалося оновити категорію.'
                )
          );
        }
      })();
    },
    [categories, loadAll, bumpRevision, t]
  );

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
    (tx: TransactionWithMeta) => {
      void (async () => {
        try {
          await transactionRepository.softDelete(tx.id);
          if (selectedTxId === tx.id) setSelectedTxId(null);
          const label = tx.description || tx.category_name || `${tx.amount} ${tx.currency}`;
          setUndoBanner({
            label: `${t('Transaction deleted', 'Операция удалена', 'Операцію видалено')}: «${label}»`,
            restore: async () => {
              await transactionRepository.restore(tx.id);
            },
          });
          await loadAll();
          bumpRevision();
        } catch (cause) {
          setError(
            cause instanceof Error
              ? localizeFinanceError(cause.message, t)
              : t(
                  'Could not delete transaction.',
                  'Не удалось удалить операцию.',
                  'Не вдалося видалити операцію.'
                )
          );
        }
      })();
    },
    [selectedTxId, loadAll, bumpRevision, t]
  );

  const handleRunUndo = useCallback(() => {
    if (!undoBanner) return;
    const action = undoBanner;
    setUndoBanner(null);
    void (async () => {
      try {
        await action.restore();
        await loadAll();
        bumpRevision();
      } catch (cause) {
        setError(cause instanceof Error ? localizeFinanceError(cause.message, t) : String(cause));
      }
    })();
  }, [undoBanner, loadAll, bumpRevision, t]);

  const handleSelectTx = useCallback((tx: TransactionWithMeta) => {
    setSelectedTxId(tx.id);
  }, []);

  const handleToggleUncategorized = useCallback(() => {
    setSelectedCategoryId(null);
    setUncategorizedOnly((v) => !v);
  }, []);

  const handleSelectCategoryFromBreakdown = useCallback((catId: string | null) => {
    if (catId === null) {
      setSelectedCategoryId(null);
      setUncategorizedOnly((v) => !v);
    } else {
      setUncategorizedOnly(false);
      setSelectedCategoryId((prev) => (prev === catId ? null : catId));
    }
  }, []);

  const handleTxSaved = useCallback(
    async (undo?: { label: string; restore: () => Promise<void> }) => {
      if (undo) setUndoBanner(undo);
      await loadAll();
      bumpRevision();
    },
    [loadAll, bumpRevision]
  );

  const handleCategoryCreated = useCallback((cat: Category) => {
    setCategories((prev) => [...prev, cat].sort((a, b) => a.name.localeCompare(b.name)));
  }, []);

  const selectedCategoryObj = useMemo(
    () => (selectedCategoryId ? (categories.find((c) => c.id === selectedCategoryId) ?? null) : null),
    [categories, selectedCategoryId]
  );

  const selectedIdx = useMemo(
    () => (selectedTxId ? filteredTransactions.findIndex((x) => x.id === selectedTxId) : -1),
    [filteredTransactions, selectedTxId]
  );
  const selectedTx = selectedIdx >= 0 ? filteredTransactions[selectedIdx] : null;

  const handleRequestDeleteAccount = useCallback((acc: AccountWithBalance) => {
    void accountRepository
      .countTransactions(acc.id)
      .catch(() => 0)
      .then((txCount) => setDeleteAccountTarget({ account: acc, txCount }));
  }, []);

  const handleSelectAccountId = useCallback(
    (accountId: string) => {
      const idx = accounts.findIndex((a) => a.id === accountId);
      if (idx >= 0) setActiveAccountIdx(idx);
    },
    [accounts]
  );

  const handleOpenNewAccount = useCallback(() => {
    setFormError(null);
    setShowAccountModal(true);
  }, []);

  const handleOpenAddExpense = useCallback(() => {
    setTxType('expense');
    setTxAccountId(activeAccount?.id ?? accounts[0]?.id ?? '');
    setTxCategoryId('');
    setTxToAccountId('');
    setDismissedRuleKey(null);
    setFormError(null);
    if (activeAccount) setShowTxModal(true);
    else setShowAccountModal(true);
  }, [activeAccount, accounts]);

  const handleOpenImport = useCallback(() => {
    setFormError(null);
    if (accounts.length) setShowImport(true);
    else setShowAccountModal(true);
  }, [accounts.length]);

  const handleClearAllFilters = useCallback(() => {
    setSearch('');
    setShowSearch(false);
    setTxTypeFilter('all');
    setUncategorizedOnly(false);
    setSelectedCategoryId(null);
  }, []);

  if (error && !summary) {
    return (
      <BentoCard className="p-5 text-sm text-muted">
        <p role="alert" className="text-danger">
          {error}
        </p>
        <button type="button" onClick={() => void loadAll()} className="mt-3 text-info">
          {t('Retry', 'Повторить', 'Повторити')}
        </button>
      </BentoCard>
    );
  }

  return (
    <>
      {error && (
        <p role="alert" className="text-sm text-danger mb-3">
          {error}
        </p>
      )}
      {undoBanner && (
        <div
          role="status"
          className="mb-3 rounded-xl bg-card border border-accent/60 px-3.5 py-2 text-xs text-ink flex items-center justify-between gap-3"
        >
          <span className="truncate">{undoBanner.label}</span>
          <button
            type="button"
            onClick={handleRunUndo}
            className="font-semibold text-accent-ink hover:underline shrink-0"
          >
            {t('Undo', 'Отменить', 'Скасувати')}
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Connected Accounts & Limits + Spending Trend */}
        <div className="lg:col-span-4 flex flex-col gap-4 min-w-0">
          <WidgetErrorBoundary>
            <AccountsLimitsCard
              accounts={accounts}
              activeAccount={activeAccount}
              convertedTotalBalance={convertedTotalBalance}
              summary={summary}
              onSelectAccountId={handleSelectAccountId}
              onOpenNewAccount={handleOpenNewAccount}
              onOpenAddExpense={handleOpenAddExpense}
              onOpenBudgetModal={() => setShowBudgetModal(true)}
            />
          </WidgetErrorBoundary>

          {/* Spending vs Budget Trend */}
          <BentoCard className="p-4 flex flex-col gap-3 min-w-0">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-ink">
                {t(
                  `Spending · ${displayCurrency}`,
                  `Расходы · ${displayCurrency}`,
                  `Витрати · ${displayCurrency}`
                )}{' '}
                <span
                  className={`text-xs ml-1.5 ${(summary?.expenseChangePercent ?? 0) > 0 ? 'text-danger' : 'text-accent-ink'}`}
                >
                  {summary?.expenseChangePercent !== null && summary?.expenseChangePercent !== undefined
                    ? `${summary.expenseChangePercent > 0 ? '+' : ''}${summary.expenseChangePercent}%`
                    : t(
                        'No prior-month comparison',
                        'Нет сравнения с прошлым мес.',
                        'Немає порівняння з мин. міс.'
                      )}
                </span>
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-2xl bg-inset/80 border border-line/60 p-1 text-[11.5px]">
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
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-accent/20 text-accent-ink border border-accent/60">
                  {t('Income', 'Доход', 'Дохід')} +
                  {(trend?.totalIncome ?? summary?.totalIncome ?? 0).toLocaleString(intlLoc, {
                    maximumFractionDigits: 0,
                  })}{' '}
                  {displayCurrency}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-danger/10 text-danger border border-danger/40">
                  {t('Over limit', 'Лимит превышен', 'Ліміт перевищено')}: {overLimitCount}
                </span>
              </div>
            </div>

            {(trend?.totalExpense ?? 0) > 0 && trend ? (
              <WidgetErrorBoundary>
                <TrendAreaChart
                  data={trend.points.map(({ label, value }) => ({
                    label: label.split(' · ')[0],
                    tooltipLabel: label,
                    value,
                  }))}
                  height={148}
                  locale={locale}
                  currency={displayCurrency}
                />
              </WidgetErrorBoundary>
            ) : (
              <div className="flex h-28 items-center justify-center text-xs text-muted">
                {t(
                  `No expenses in ${displayCurrency} for selected period`,
                  `Нет расходов за выбранный период (${displayCurrency})`,
                  `Немає витрат за обраний період (${displayCurrency})`
                )}
              </div>
            )}
          </BentoCard>
        </div>

        {/* CENTER COLUMN: Live Transactions */}
        <WidgetErrorBoundary className="lg:col-span-4">
          <TransactionsFeedCard
            transactions={filteredTransactions}
            categories={categories}
            txTypeFilter={txTypeFilter}
            onChangeTypeFilter={setTxTypeFilter}
            uncategorizedOnly={uncategorizedOnly}
            onToggleUncategorized={handleToggleUncategorized}
            uncategorizedCount={uncategorizedCount}
            selectedCategory={selectedCategoryObj}
            onClearCategoryFilter={() => setSelectedCategoryId(null)}
            onClearAllFilters={handleClearAllFilters}
            showSearch={showSearch}
            onToggleSearch={() => setShowSearch((s) => !s)}
            search={search}
            onChangeSearch={setSearch}
            onOpenImport={handleOpenImport}
            selectedTxId={selectedTxId}
            onSelectTx={handleSelectTx}
            onDeleteTx={handleDeleteTx}
            onQuickChangeCategory={handleQuickChangeCategory}
            onCategoryCreated={handleCategoryCreated}
            hasMore={hasMore}
            onLoadMore={() => setPageLimit((p) => p + 60)}
          />
        </WidgetErrorBoundary>

        {/* RIGHT COLUMN: Category Spending Breakdown + Accounts Overview */}
        <div className="md:col-span-2 lg:col-span-4 flex flex-col gap-4 min-h-0">
          <CategoryBreakdownCard
            summary={summary}
            budgetUsedPct={budgetUsedPct}
            budgetStatus={budgetStatus}
            selectedCategory={selectedCategoryObj}
            uncategorizedOnly={uncategorizedOnly}
            onClearCategoryFilter={() => {
              setSelectedCategoryId(null);
              setUncategorizedOnly(false);
            }}
            onOpenBudget={() => setShowBudgetModal(true)}
            onOpenAddExpense={handleOpenAddExpense}
            onSelectCategory={handleSelectCategoryFromBreakdown}
          />

          <WalletsListCard
            accounts={accounts}
            activeAccountId={activeAccount?.id ?? null}
            onSelectAccount={setActiveAccountIdx}
            onOpenNewAccount={() => {
              setEditingAccountId(null);
              setAccName('');
              setAccType('card');
              setAccCurrency('UAH');
              setAccInitial('0');
              setFormError(null);
              setShowAccountModal(true);
            }}
            onEditAccount={(acc) => {
              setEditingAccountId(acc.id);
              setAccName(acc.name);
              setAccType(acc.type);
              setAccCurrency(acc.currency);
              setAccInitial(String(acc.initial_balance));
              setFormError(null);
              setShowAccountModal(true);
            }}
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
          accounts={accounts}
          selectedAccountId={modalSourceAccount?.id ?? ''}
          onChangeAccountId={(nextId) => {
            setTxAccountId(nextId);
            if (nextId === txToAccountId) {
              const fallbackTarget = accounts.find((a) => a.id !== nextId);
              setTxToAccountId(fallbackTarget?.id ?? '');
            }
          }}
          categories={categories}
          onCategoryCreated={handleCategoryCreated}
          txType={txType}
          onChangeTxType={(typeId) => {
            setTxType(typeId);
            setTxCategoryId('');
            setDismissedRuleKey(null);
            setTxToAccountId(typeId === 'transfer' ? (transferTargets[0]?.id ?? '') : '');
            setFormError(null);
          }}
          txAmount={txAmount}
          onChangeTxAmount={setTxAmount}
          txDesc={txDesc}
          onChangeTxDesc={handleDescChange}
          txCategoryId={txCategoryId}
          onChangeTxCategoryId={setTxCategoryId}
          ruleSuggestion={ruleSuggestion}
          onApplyRuleSuggestion={() => {
            if (ruleSuggestion) setTxCategoryId(ruleSuggestion.categoryId);
          }}
          onDismissRuleSuggestion={() => {
            if (!ruleSuggestion) return;
            const matchedRule = rules.find(
              (r) =>
                r.category_id === ruleSuggestion.categoryId && r.keyword.trim() === ruleSuggestion.keyword
            );
            setDismissedRuleKey(matchedRule ? `${matchedRule.id}:${ruleSuggestion.categoryId}` : 'dismissed');
          }}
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
          editing={editingAccountId !== null}
          onClose={() => {
            setShowAccountModal(false);
            setEditingAccountId(null);
          }}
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

        {selectedTx && (
          <Suspense fallback={null}>
            <TransactionDetailsSheet
              tx={selectedTx}
              categories={categories}
              canPrev={selectedIdx > 0}
              canNext={selectedIdx >= 0 && selectedIdx < filteredTransactions.length - 1}
              onPrev={() => {
                if (selectedIdx > 0) setSelectedTxId(filteredTransactions[selectedIdx - 1].id);
              }}
              onNext={() => {
                if (selectedIdx >= 0 && selectedIdx < filteredTransactions.length - 1) {
                  setSelectedTxId(filteredTransactions[selectedIdx + 1].id);
                }
              }}
              onClose={() => setSelectedTxId(null)}
              onSaved={handleTxSaved}
              onDelete={handleDeleteTx}
              onOpenInNotes={handleOpenNote}
              onCategoryCreated={handleCategoryCreated}
            />
          </Suspense>
        )}
      </div>
    </>
  );
};
