import React, { memo, useCallback } from 'react';
import { ArrowDownLeft, ArrowUpRight, FileText, Trash2 } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { getIntlLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { currencyService } from '../../../services/CurrencyService';
import { TransactionType, TransactionWithMeta } from '../../../types/finance';

interface TransactionsFeedCardProps {
  transactions: TransactionWithMeta[];
  txTypeFilter: 'all' | TransactionType;
  onChangeTypeFilter: (filter: 'all' | TransactionType) => void;
  showSearch: boolean;
  search: string;
  onChangeSearch: (q: string) => void;
  onOpenNote: (tx: TransactionWithMeta) => void;
  onDeleteTx: (txId: string) => void;
}

export const TransactionsFeedCard: React.FC<TransactionsFeedCardProps> = memo(({
  transactions,
  txTypeFilter,
  onChangeTypeFilter,
  showSearch,
  search,
  onChangeSearch,
  onOpenNote,
  onDeleteTx,
}) => {
  const { locale, displayCurrency } = usePreferences();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);

  const txTypeLabel = (type: 'all' | TransactionType) => {
    if (type === 'all') return t('All', 'Все', 'Всі');
    if (type === 'expense') return t('Expense', 'Расход', 'Витрата');
    if (type === 'income') return t('Income', 'Доход', 'Дохід');
    return t('Transfer', 'Перевод', 'Переказ');
  };

  return (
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
              onClick={() => onChangeTypeFilter(typeId)}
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
          onChange={(e) => onChangeSearch(e.target.value)}
          placeholder={t('Search transactions...', 'Поиск операций...', 'Пошук операцій...')}
          className="w-full bg-inset border border-line rounded-xl px-3 py-2 text-xs text-ink outline-none focus:border-accent-ink/60"
        />
      )}

      <div className="divide-y divide-line max-h-[500px] overflow-y-auto pr-0.5 flex-1">
        {transactions.length === 0 ? (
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
          transactions.map((tx) => (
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
                    {tx.type === 'transfer' && (
                      <span>
                        {tx.account_name} → {tx.to_account_name}
                      </span>
                    )}
                    {tx.category_name && (
                      <span className="px-2 py-0.5 rounded-md bg-inset border border-line text-ink">
                        {tx.category_name}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenNote(tx)}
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
                  onClick={() => onDeleteTx(tx.id)}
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
  );
});
TransactionsFeedCard.displayName = 'TransactionsFeedCard';
