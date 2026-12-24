import React, { memo, useCallback, useMemo } from 'react';
import { format, isToday, isYesterday } from 'date-fns';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronRight,
  FileText,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { getDateFnsLocale, getIntlLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { CategoryIcon } from '../../../components/finance/CategoryIcon';
import { CategoryPicker } from '../../../components/finance/CategoryPicker';
import { isCrossCurrencyTransferHash } from '../../../services/AnalyticsService';
import { currencyService } from '../../../services/CurrencyService';
import { Category, TransactionType, TransactionWithMeta } from '../../../types/finance';

interface TransactionsFeedCardProps {
  transactions: TransactionWithMeta[];
  categories: Category[];
  txTypeFilter: 'all' | TransactionType;
  onChangeTypeFilter: (filter: 'all' | TransactionType) => void;
  uncategorizedOnly: boolean;
  onToggleUncategorized: () => void;
  uncategorizedCount: number;
  selectedCategory: Category | null;
  onClearCategoryFilter: () => void;
  onClearAllFilters: () => void;
  showSearch: boolean;
  onToggleSearch: () => void;
  search: string;
  onChangeSearch: (q: string) => void;
  onOpenImport: () => void;
  selectedTxId: string | null;
  onSelectTx: (tx: TransactionWithMeta) => void;
  onDeleteTx: (tx: TransactionWithMeta) => void;
  onQuickChangeCategory: (tx: TransactionWithMeta, categoryId: string) => void;
  onCategoryCreated: (category: Category) => void;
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
    categories,
    txTypeFilter,
    onChangeTypeFilter,
    uncategorizedOnly,
    onToggleUncategorized,
    uncategorizedCount,
    selectedCategory,
    onClearCategoryFilter,
    onClearAllFilters,
    showSearch,
    onToggleSearch,
    search,
    onChangeSearch,
    onOpenImport,
    selectedTxId,
    onSelectTx,
    onDeleteTx,
    onQuickChangeCategory,
    onCategoryCreated,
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

    const activeFilterCount =
      (search.trim() ? 1 : 0) +
      (txTypeFilter !== 'all' ? 1 : 0) +
      (uncategorizedOnly ? 1 : 0) +
      (selectedCategory ? 1 : 0);

    const hasActiveFilter = activeFilterCount > 0;

    return (
      <BentoCard className="lg:col-span-4 p-5 flex flex-col gap-3 min-w-0">
        {/* Header with title, active filter counter, search toggle, and CSV/XLSX import */}
        <div className="flex max-[359px]:flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-sm font-medium text-ink truncate">
              {t('Recent Transactions', 'Последние операции', 'Останні операції')}
            </h3>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={onClearAllFilters}
                title={t('Reset all filters', 'Сбросить все фильтры', 'Скинути всі фільтри')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/15 text-accent-ink border border-accent/40 text-[10.5px] font-medium hover:bg-accent/25 transition-colors shrink-0"
              >
                <span className="tabular-nums">{activeFilterCount}</span>
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleSearch}
              aria-label={t('Search transactions', 'Поиск операций', 'Пошук операцій')}
              aria-pressed={showSearch || Boolean(search.trim())}
              title={t('Search transactions', 'Поиск операций', 'Пошук операцій')}
              className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors ${
                showSearch || search.trim()
                  ? 'bg-ink text-canvas border-ink'
                  : 'bg-inset border-line text-muted hover:text-ink'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenImport}
              aria-label={t(
                'Import CSV/XLSX Statement',
                'Импорт выписки CSV/XLSX',
                'Імпорт виписки CSV/XLSX'
              )}
              title={t('Import CSV/XLSX Statement', 'Импорт выписки CSV/XLSX', 'Імпорт виписки CSV/XLSX')}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-inset border border-line text-[11px] font-medium text-muted hover:text-ink hover:border-accent-ink/40 transition-colors"
            >
              <Upload className="w-3 h-3" />
              <span>{t('Import', 'Импорт', 'Імпорт')}</span>
            </button>
          </div>
        </div>

        {/* Search input */}
        {(showSearch || search.trim().length > 0) && (
          <div className="relative flex items-center shrink-0">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder={t('Search transactions…', 'Поиск операций…', 'Пошук операцій…')}
              className="w-full h-8 bg-inset border border-line rounded-xl pl-8 pr-8 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
            {search && (
              <button
                type="button"
                onClick={() => onChangeSearch('')}
                aria-label={t('Clear search', 'Очистить поиск', 'Очистити пошук')}
                className="absolute right-2.5 text-muted hover:text-ink"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Compact filter bar: type pills + uncategorized + active category */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <div className="inline-flex max-[320px]:grid max-[320px]:grid-cols-2 max-[320px]:rounded-xl items-center gap-0.5 rounded-full bg-inset border border-line p-0.5 text-[11px]">
            {(['all', 'expense', 'income', 'transfer'] as const).map((typeId) => (
              <button
                key={typeId}
                type="button"
                aria-pressed={txTypeFilter === typeId}
                onClick={() => onChangeTypeFilter(typeId)}
                className={`px-2 py-0.5 rounded-full transition-colors whitespace-nowrap ${
                  txTypeFilter === typeId
                    ? 'bg-card text-ink font-medium shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {txTypeLabel(typeId)}
              </button>
            ))}
          </div>

          {(uncategorizedCount > 0 || uncategorizedOnly) && (
            <button
              type="button"
              onClick={onToggleUncategorized}
              aria-pressed={uncategorizedOnly}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] transition-colors ${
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
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/20 text-accent-ink border border-accent/60 text-[11px] font-medium"
            >
              <CategoryIcon
                icon={selectedCategory.icon}
                color={selectedCategory.color}
                variant="plain"
                size="xs"
              />
              <span className="truncate max-w-[110px]">{selectedCategory.name}</span>
              <X className="w-3 h-3 shrink-0" />
            </button>
          )}
        </div>

        {/* Feed list */}
        <div className="flex-1 min-h-0 max-h-[580px] overflow-y-auto scroll-fade-y pb-5 pr-0.5 -mr-1">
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
                  <div className="sticky top-0 z-10 px-2 py-1 text-[11px] font-medium text-muted bg-card/95 backdrop-blur-sm">
                    {group.label}
                  </div>
                  <div className="space-y-1">
                    {group.items.map((tx) => {
                      const isSelected = tx.id === selectedTxId;
                      const isFxTransfer = isCrossCurrencyTransferHash(tx.import_hash);
                      const isTransferLike = tx.type === 'transfer' || isFxTransfer;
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
                          className={`group bento-row flex-wrap min-h-[54px] px-2.5 py-2 flex items-center justify-between gap-2.5 cursor-pointer border transition-colors ${
                            isSelected
                              ? 'bg-inset border-accent-ink/45'
                              : 'border-transparent hover:border-line/60'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-[1_1_170px] overflow-hidden">
                            <div
                              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                isTransferLike
                                  ? 'bg-info/15 text-info'
                                  : tx.type === 'income'
                                    ? 'bg-accent/20 text-accent-ink'
                                    : 'bg-inset text-ink'
                              }`}
                            >
                              {isTransferLike ? (
                                <ArrowLeftRight className="w-3.5 h-3.5" />
                              ) : tx.type === 'income' ? (
                                <ArrowDownLeft className="w-4 h-4" />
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
                                ) : isFxTransfer ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-info/10 border border-info/30 text-info text-[10px] font-medium truncate max-w-full">
                                    {t('FX Transfer', 'Валютный перевод', 'Валютний переказ')}
                                  </span>
                                ) : (
                                  <CategoryPicker
                                    variant="inline"
                                    value={tx.category_id ?? ''}
                                    onChange={(nextCategoryId) => onQuickChangeCategory(tx, nextCategoryId)}
                                    categories={categories}
                                    type={tx.type as 'income' | 'expense'}
                                    onCategoryCreated={onCategoryCreated}
                                    ariaLabel={t(
                                      `Change category for ${title}`,
                                      `Изменить категорию для ${title}`,
                                      `Змінити категорію для ${title}`
                                    )}
                                  />
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                            <div className="text-right">
                              <div
                                className={`text-[13px] font-semibold tabular-nums leading-tight ${
                                  isFxTransfer
                                    ? 'text-info'
                                    : tx.type === 'income'
                                      ? 'text-accent-ink'
                                      : 'text-ink'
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
