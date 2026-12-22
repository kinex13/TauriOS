import React, { memo, useCallback, useMemo } from 'react';
import { format, isToday, isYesterday } from 'date-fns';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronRight, FileText, Trash2, X } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { getDateFnsLocale, getIntlLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { currencyService } from '../../../services/CurrencyService';
import { Category, TransactionType, TransactionWithMeta } from '../../../types/finance';

interface TransactionsFeedCardProps {
  transactions: TransactionWithMeta[];
  txTypeFilter: 'all' | TransactionType;
  onChangeTypeFilter: (filter: 'all' | TransactionType) => void;
  uncategorizedOnly: boolean;
  onToggleUncategorized: () => void;
  uncategorizedCount: number;
  selectedCategory: Category | null;
  onClearCategoryFilter: () => void;
  showSearch: boolean;
  search: string;
  onChangeSearch: (q: string) => void;
  selectedTxId: string | null;
  onSelectTx: (tx: TransactionWithMeta) => void;
  onDeleteTx: (tx: TransactionWithMeta) => void;
  hasMore: boolean;
  onLoadMore: () => void;
}

interface DayGroup {
  dayKey: string;
  label: string;
  items: TransactionWithMeta[];
}

export const TransactionsFeedCard: React.FC<TransactionsFeedCardProps> = memo(
  ({
    transactions,
    txTypeFilter,
    onChangeTypeFilter,
    uncategorizedOnly,
    onToggleUncategorized,
    uncategorizedCount,
    selectedCategory,
    onClearCategoryFilter,
    showSearch,
    search,
    onChangeSearch,
    selectedTxId,
    onSelectTx,
    onDeleteTx,
    hasMore,
    onLoadMore,
  }) => {
    const { locale, displayCurrency } = usePreferences();

    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );
    const intlLoc = getIntlLocale(locale);
    const dfLocale = getDateFnsLocale(locale);

    const txTypeLabel = (type: 'all' | TransactionType) => {
      if (type === 'all') return t('All', 'Все', 'Всі');
      if (type === 'expense') return t('Expense', 'Расход', 'Витрата');
      if (type === 'income') return t('Income', 'Доход', 'Дохід');
      return t('Transfer', 'Перевод', 'Переказ');
    };

    const groups = useMemo<DayGroup[]>(() => {
      const map = new Map<string, DayGroup>();
      for (const tx of transactions) {
        const dt = new Date(tx.occurred_at);
        const valid = !Number.isNaN(dt.getTime());
        const key = valid ? format(dt, 'yyyy-MM-dd') : tx.occurred_at.slice(0, 10);
        let group = map.get(key);
        if (!group) {
          const label = valid
            ? isToday(dt)
              ? t('Today', 'Сегодня', 'Сьогодні')
              : isYesterday(dt)
                ? t('Yesterday', 'Вчера', 'Вчора')
                : format(dt, 'd MMM', { locale: dfLocale })
            : key;
          group = { dayKey: key, label, items: [] };
          map.set(key, group);
        }
        group.items.push(tx);
      }
      return Array.from(map.values());
    }, [transactions, dfLocale, t]);

    const hasActiveFilter =
      Boolean(search.trim()) || txTypeFilter !== 'all' || uncategorizedOnly || Boolean(selectedCategory);

    return (
      <BentoCard className="lg:col-span-4 p-5 flex flex-col gap-3 min-h-0 h-full">
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <h3 className="text-sm font-medium text-ink">
            {t('Recent Transactions', 'Последние операции', 'Останні операції')}
          </h3>
          <div className="flex items-center gap-0.5 rounded-full bg-inset border border-line p-0.5 text-[11px]">
            {(['all', 'expense', 'income', 'transfer'] as const).map((typeId) => (
              <button
                key={typeId}
                type="button"
                onClick={() => onChangeTypeFilter(typeId)}
                className={`px-2 py-0.5 rounded-full transition-colors whitespace-nowrap ${
                  txTypeFilter === typeId ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {txTypeLabel(typeId)}
              </button>
            ))}
          </div>
        </div>

        {(uncategorizedCount > 0 || uncategorizedOnly || selectedCategory) && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 text-[11px]">
            {(uncategorizedCount > 0 || uncategorizedOnly) && (
              <button
                type="button"
                onClick={onToggleUncategorized}
                aria-pressed={uncategorizedOnly}
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border transition-colors ${
                  uncategorizedOnly
                    ? 'bg-warn/20 text-warn border-warn/50 font-medium'
                    : 'bg-inset text-muted border-line hover:text-ink'
                }`}
              >
                <span>{t('Uncategorized', 'Без категории', 'Без категорії')}</span>
                <span className="tabular-nums opacity-80">{uncategorizedCount}</span>
              </button>
            )}
            {selectedCategory && (
              <button
                type="button"
                onClick={onClearCategoryFilter}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-accent/20 text-accent-ink border border-accent/60 font-medium"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: selectedCategory.color }}
                />
                <span>{selectedCategory.name}</span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {showSearch && (
          <input
            type="text"
            value={search}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder={t('Search transactions...', 'Поиск операций...', 'Пошук операцій...')}
            className="w-full shrink-0 bg-inset border border-line rounded-xl px-3 py-2 text-xs text-ink outline-none focus:border-accent-ink/60"
          />
        )}

        <div className="flex-1 min-h-0 max-h-[60vh] xl:max-h-none overflow-y-auto scroll-fade-y pb-5 pr-0.5 -mr-1">
          {groups.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted">
              {hasActiveFilter
                ? t(
                    'No transactions match your filter.',
                    'Нет операций по фильтру.',
                    'Немає операцій за фільтром.'
                  )
                : t(
                    'No transactions yet. Import a CSV/XLSX statement or add an expense.',
                    'Операций пока нет. Импортируйте выписку или добавьте расход.',
                    'Операцій ще немає. Імпортуйте виписку або додайте витрату.'
                  )}
            </div>
          ) : (
            <div className="space-y-3">
              {groups.map((group) => (
                <div key={group.dayKey} className="space-y-1">
                  <div className="sticky top-0 z-10 px-2 py-1 text-[10.5px] font-medium uppercase tracking-wide text-faint bg-card/95 backdrop-blur-sm">
                    {group.label}
                  </div>
                  <div className="space-y-1">
                    {group.items.map((tx) => {
                      const isSelected = tx.id === selectedTxId;
                      const dt = new Date(tx.occurred_at);
                      const timeStr = Number.isNaN(dt.getTime()) ? '' : format(dt, 'HH:mm');
                      const title =
                        tx.description || tx.category_name || t('Transaction', 'Операция', 'Операція');
                      const sign = tx.type === 'transfer' ? '↔ ' : tx.type === 'income' ? '+' : '−';
                      const amountStr = tx.amount.toLocaleString(intlLoc, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      });

                      return (
                        <div
                          key={tx.id}
                          role="button"
                          tabIndex={0}
                          aria-label={`${title}, ${sign}${amountStr} ${tx.currency}`}
                          aria-pressed={isSelected}
                          onClick={() => onSelectTx(tx)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectTx(tx);
                            }
                          }}
                          className={`group bento-row min-h-[54px] px-2.5 py-2 flex items-center justify-between gap-2.5 cursor-pointer border transition-colors ${
                            isSelected
                              ? 'bg-inset border-accent-ink/45'
                              : 'border-transparent hover:border-line/60'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div
                              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                tx.type === 'income'
                                  ? 'bg-accent/20 text-accent-ink'
                                  : tx.type === 'transfer'
                                    ? 'bg-info/15 text-info'
                                    : 'bg-inset text-ink'
                              }`}
                            >
                              {tx.type === 'income' ? (
                                <ArrowDownLeft className="w-4 h-4" />
                              ) : tx.type === 'transfer' ? (
                                <ArrowLeftRight className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowUpRight className="w-4 h-4" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[13px] font-medium text-ink truncate">{title}</span>
                                {Boolean(tx.has_note) && (
                                  <FileText
                                    className="w-3 h-3 text-info shrink-0"
                                    aria-label={t('Has note', 'Есть заметка', 'Є нотатка')}
                                  />
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 text-[10.5px] text-muted mt-0.5 min-w-0">
                                {timeStr && <span className="tabular-nums shrink-0">{timeStr}</span>}
                                {tx.type === 'transfer' ? (
                                  <span className="truncate">
                                    {tx.account_name} → {tx.to_account_name}
                                  </span>
                                ) : tx.category_name ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-inset border border-line text-ink truncate max-w-[140px]">
                                    {tx.category_color && (
                                      <span
                                        className="w-1.5 h-1.5 rounded-full shrink-0"
                                        style={{ backgroundColor: tx.category_color }}
                                      />
                                    )}
                                    <span className="truncate">{tx.category_name}</span>
                                  </span>
                                ) : (
                                  <span className="text-faint truncate">
                                    {t('No category', 'Без категории', 'Без категорії')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="text-right">
                              <div
                                className={`text-[13px] font-semibold tabular-nums leading-tight ${
                                  tx.type === 'income' ? 'text-accent-ink' : 'text-ink'
                                }`}
                              >
                                {sign}
                                {amountStr}{' '}
                                <span className="text-[10px] font-normal text-muted">{tx.currency}</span>
                              </div>
                              {tx.currency !== displayCurrency && (
                                <div className="text-[10px] text-muted tabular-nums leading-tight mt-0.5">
                                  ≈{' '}
                                  {currencyService
                                    .convert(tx.amount, tx.currency, displayCurrency)
                                    .toLocaleString(intlLoc, { maximumFractionDigits: 2 })}{' '}
                                  {displayCurrency}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteTx(tx);
                              }}
                              className="p-1 rounded-md text-faint hover:text-danger opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                              title={t('Delete transaction', 'Удалить операцию', 'Видалити операцію')}
                              aria-label={t('Delete transaction', 'Удалить операцию', 'Видалити операцію')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <ChevronRight className="w-3.5 h-3.5 text-faint opacity-50 group-hover:opacity-100 transition-opacity shrink-0" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {hasMore && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={onLoadMore}
                    className="px-4 py-1.5 rounded-full bg-inset border border-line text-xs text-muted hover:text-ink hover:border-accent-ink/50 transition-colors"
                  >
                    {t('Load more', 'Показать ещё', 'Показати ще')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </BentoCard>
    );
  }
);
TransactionsFeedCard.displayName = 'TransactionsFeedCard';
