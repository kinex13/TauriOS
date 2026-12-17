import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  Plus,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { accountRepository } from '../../repositories/AccountRepository';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { transactionRepository } from '../../repositories/TransactionRepository';
import { categorizationService } from '../../services/CategorizationService';
import {
  AccountType,
  AccountWithBalance,
  Category,
  TransactionType,
  TransactionWithMeta,
} from '../../types/finance';
import { StatementImportModal } from './StatementImportModal';

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Наличные',
  card: 'Карта',
  bank_account: 'Счет',
};

export const FinancePage: React.FC = () => {
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<TransactionWithMeta[]>([]);

  // Filters
  const [search, setSearch] = useState('');
  const [filterAccountId, setFilterAccountId] = useState('');
  const [filterType, setFilterType] = useState<'' | TransactionType>('');

  // Quick transaction form
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [txAmount, setTxAmount] = useState('');
  const [txAccountId, setTxAccountId] = useState('');
  const [txToAccountId, setTxToAccountId] = useState('');
  const [txCategoryId, setTxCategoryId] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txDesc, setTxDesc] = useState('');

  // Modals
  const [showImport, setShowImport] = useState(false);
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('card');
  const [accCurrency, setAccCurrency] = useState('UAH');
  const [accInitial, setAccInitial] = useState('0');

  const loadAll = useCallback(async () => {
    const [accs, cats, txs] = await Promise.all([
      accountRepository.findAllWithBalances(),
      categoryRepository.findAllActive('name ASC'),
      transactionRepository.findFiltered({
        search: search || undefined,
        accountId: filterAccountId || undefined,
        type: filterType || undefined,
        limit: 200,
      }),
    ]);
    setAccounts(accs);
    setCategories(cats);
    setTransactions(txs);

    if (!txAccountId && accs[0]) setTxAccountId(accs[0].id);
    if (!txToAccountId && accs[1]) setTxToAccountId(accs[1].id);
  }, [search, filterAccountId, filterType, txAccountId, txToAccountId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Auto-categorize while typing description
  const handleDescChange = async (val: string) => {
    setTxDesc(val);
    if (txType !== 'transfer' && val.trim().length >= 2) {
      const suggested = await categorizationService.suggestCategoryId(val);
      if (suggested) setTxCategoryId(suggested);
    }
  };

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(txAmount);
    if (!txAccountId || !Number.isFinite(num) || num <= 0) return;

    const acc = accounts.find((a) => a.id === txAccountId);
    await transactionRepository.create({
      account_id: txAccountId,
      to_account_id: txType === 'transfer' ? txToAccountId || null : null,
      category_id: txType === 'transfer' ? null : txCategoryId || null,
      type: txType,
      amount: num,
      currency: acc?.currency ?? 'UAH',
      occurred_at: new Date(`${txDate}T12:00:00.000Z`).toISOString(),
      description: txDesc.trim(),
    });

    setTxAmount('');
    setTxDesc('');
    await loadAll();
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    await accountRepository.create({
      name: accName.trim(),
      type: accType,
      currency: accCurrency,
      initial_balance: Number(accInitial) || 0,
    });
    setAccName('');
    setAccInitial('0');
    setShowAddAccount(false);
    await loadAll();
  };

  const totalBalance = accounts.reduce((sum, a) => sum + a.current_balance, 0);
  const filteredCategories = categories.filter((c) => c.type === txType);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Финансы и выписки</h1>
          <p className="text-sm text-muted mt-0.5">
            Общий баланс по всем счетам:{' '}
            <span className="font-semibold text-ink ">
              {totalBalance.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₴
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowAddAccount(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-line text-xs font-medium hover:bg-inset "
          >
            <Plus className="w-3.5 h-3.5" />
            Новый счет
          </button>
          <button
            onClick={() => setShowImport(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-ink hover:opacity-90 text-canvas text-xs font-medium"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Импорт выписки CSV/XLSX
          </button>
        </div>
      </div>

      {/* Account Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {accounts.map((acc) => {
          const Icon =
            acc.type === 'card' ? CreditCard : acc.type === 'bank_account' ? Landmark : Wallet;
          return (
            <div
              key={acc.id}
              onClick={() => setFilterAccountId((prev) => (prev === acc.id ? '' : acc.id))}
              className={`cursor-pointer rounded-xl border p-4 transition-all ${
                filterAccountId === acc.id
                  ? 'border-info/40 bg-info/10 '
                  : 'border-line bg-card hover:border-line '
              }`}
            >
              <div className="flex items-center justify-between text-muted mb-2">
                <span className="text-xs font-medium">{ACCOUNT_TYPE_LABELS[acc.type]}</span>
                <Icon className="w-4 h-4" style={{ color: acc.color }} />
              </div>
              <div className="text-sm font-medium truncate">{acc.name}</div>
              <div className="text-xl font-semibold mt-1 font-mono tracking-tight">
                {acc.current_balance.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}{' '}
                <span className="text-xs font-normal text-muted">{acc.currency}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Add Transaction */}
      <form
        onSubmit={handleAddTx}
        className="rounded-xl border border-line bg-inset p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted">
            Быстрая транзакция
          </span>
          <div className="flex items-center rounded-lg border border-line p-0.5 bg-card ">
            {(
              [
                ['expense', 'Расход'],
                ['income', 'Доход'],
                ['transfer', 'Перевод'],
              ] as const
            ).map(([t, label]) => (
              <button
                type="button"
                key={t}
                onClick={() => setTxType(t)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  txType === t
                    ? 'bg-inset text-ink '
                    : 'text-muted'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <input
            type="number"
            step="0.01"
            min="0.01"
            required
            placeholder="Сумма"
            value={txAmount}
            onChange={(e) => setTxAmount(e.target.value)}
            className="rounded-lg border border-line bg-card px-3 py-2 text-sm font-mono outline-none focus:border-info/40"
          />

          <select
            value={txAccountId}
            onChange={(e) => setTxAccountId(e.target.value)}
            className="rounded-lg border border-line bg-card px-2.5 py-2 text-sm outline-none"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {txType === 'transfer' ? `Из: ${a.name}` : a.name}
              </option>
            ))}
          </select>

          {txType === 'transfer' ? (
            <select
              value={txToAccountId}
              onChange={(e) => setTxToAccountId(e.target.value)}
              className="rounded-lg border border-line bg-card px-2.5 py-2 text-sm outline-none"
            >
              {accounts
                .filter((a) => a.id !== txAccountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    В: {a.name}
                  </option>
                ))}
            </select>
          ) : (
            <select
              value={txCategoryId}
              onChange={(e) => setTxCategoryId(e.target.value)}
              className="rounded-lg border border-line bg-card px-2.5 py-2 text-sm outline-none"
            >
              <option value="">Без категории</option>
              {filteredCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <input
            type="text"
            placeholder="Описание (напр. ATB, Silpo)..."
            value={txDesc}
            onChange={(e) => void handleDescChange(e.target.value)}
            className="rounded-lg border border-line bg-card px-3 py-2 text-sm outline-none focus:border-info/40"
          />

          <input
            type="date"
            value={txDate}
            onChange={(e) => setTxDate(e.target.value)}
            className="rounded-lg border border-line bg-card px-2.5 py-2 text-sm outline-none"
          />

          <button
            type="submit"
            className="rounded-lg bg-ink hover:opacity-90 text-canvas text-xs font-medium px-3 py-2 transition-colors"
          >
            Добавить
          </button>
        </div>
      </form>

      {/* Transactions List */}
      <div className="rounded-xl border border-line overflow-hidden">
        <div className="px-4 py-3 border-b border-line bg-inset flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-muted" />
            <input
              type="text"
              placeholder="Поиск по описанию..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-transparent text-xs outline-none w-full"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as '' | TransactionType)}
              className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs outline-none"
            >
              <option value="">Все типы</option>
              <option value="expense">Расходы</option>
              <option value="income">Доходы</option>
              <option value="transfer">Переводы</option>
            </select>
            {filterAccountId && (
              <button
                onClick={() => setFilterAccountId('')}
                className="text-xs text-info hover:underline"
              >
                Сбросить фильтр счета
              </button>
            )}
          </div>
        </div>

        <div className="divide-y divide-line ">
          {transactions.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted">
              Транзакций пока нет. Добавьте вручную или импортируйте выписку CSV/XLSX.
            </div>
          ) : (
            transactions.map((tx) => (
              <div
                key={tx.id}
                className="group px-4 py-3 flex items-center justify-between gap-3 hover:bg-inset "
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      tx.type === 'income'
                        ? 'bg-accent/15 text-accent-ink '
                        : tx.type === 'transfer'
                        ? 'bg-info/10 text-info '
                        : 'bg-inset text-faint '
                    }`}
                  >
                    {tx.type === 'income' ? (
                      <ArrowDownLeft className="w-4 h-4" />
                    ) : tx.type === 'transfer' ? (
                      <ArrowLeftRight className="w-4 h-4" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">
                      {tx.description ||
                        (tx.type === 'transfer'
                          ? `Перевод: ${tx.account_name} → ${tx.to_account_name}`
                          : tx.category_name || 'Операция')}
                    </div>
                    <div className="flex items-center gap-2 text-[11.5px] text-muted mt-0.5">
                      <span>{tx.occurred_at.slice(0, 10)}</span>
                      <span>•</span>
                      <span>{tx.account_name}</span>
                      {tx.category_name && (
                        <span
                          className="px-1.5 py-0.5 rounded-full text-[10.5px] font-medium"
                          style={{
                            backgroundColor: `${tx.category_color ?? '#6366f1'}20`,
                            color: tx.category_color ?? '#6366f1',
                          }}
                        >
                          {tx.category_name}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`text-sm font-mono font-semibold ${
                      tx.type === 'income'
                        ? 'text-accent-ink '
                        : tx.type === 'transfer'
                        ? 'text-info '
                        : 'text-ink '
                    }`}
                  >
                    {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                    {tx.amount.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} {tx.currency}
                  </span>

                  <button
                    onClick={async () => {
                      await transactionRepository.softDelete(tx.id);
                      await loadAll();
                    }}
                    className="p-1 text-muted hover:text-danger opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Удалить"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Modals */}
      {showImport && (
        <StatementImportModal
          accounts={accounts}
          categories={categories}
          onClose={() => setShowImport(false)}
          onImported={loadAll}
        />
      )}

      {showAddAccount && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAccount}
            className="w-full max-w-sm rounded-2xl border border-line bg-card p-5 space-y-4 shadow-xl"
          >
            <h2 className="text-base font-semibold">Новый счет / кошелек</h2>
            <div className="space-y-3">
              <input
                type="text"
                required
                placeholder="Название (напр. Monobank Black)"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                className="w-full rounded-lg border border-line bg-transparent px-3 py-2 text-sm outline-none"
                autoFocus
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={accType}
                  onChange={(e) => setAccType(e.target.value as AccountType)}
                  className="rounded-lg border border-line bg-card px-2.5 py-2 text-sm outline-none"
                >
                  <option value="card">Карта</option>
                  <option value="cash">Наличные</option>
                  <option value="bank_account">Счет</option>
                </select>
                <select
                  value={accCurrency}
                  onChange={(e) => setAccCurrency(e.target.value)}
                  className="rounded-lg border border-line bg-card px-2.5 py-2 text-sm outline-none"
                >
                  <option value="UAH">UAH</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
              <input
                type="number"
                step="0.01"
                placeholder="Начальный баланс"
                value={accInitial}
                onChange={(e) => setAccInitial(e.target.value)}
                className="w-full rounded-lg border border-line bg-transparent px-3 py-2 text-sm outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddAccount(false)}
                className="px-3 py-1.5 text-xs text-muted"
              >
                Отмена
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-ink text-canvas text-xs font-medium"
              >
                Создать
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
