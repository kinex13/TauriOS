import React, { memo, useCallback } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { getIntlLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { currencyService } from '../../../services/CurrencyService';
import { AccountType, AccountWithBalance } from '../../../types/finance';

interface WalletsListCardProps {
  accounts: AccountWithBalance[];
  activeAccountId: string | null;
  onSelectAccount: (index: number) => void;
  onOpenNewAccount: () => void;
  onEditAccount: (account: AccountWithBalance) => void;
  onRequestDeleteAccount: (account: AccountWithBalance) => void;
}

export const WalletsListCard: React.FC<WalletsListCardProps> = memo(
  ({
    accounts,
    activeAccountId,
    onSelectAccount,
    onOpenNewAccount,
    onEditAccount,
    onRequestDeleteAccount,
  }) => {
    const { locale, displayCurrency } = usePreferences();

    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );
    const intlLoc = getIntlLocale(locale);

    const accountTypeLabel = (type: AccountType) => {
      if (type === 'card') return t('Card', 'Карта', 'Картка');
      if (type === 'cash') return t('Cash', 'Наличные', 'Готівка');
      return t('Bank account', 'Банковский счёт', 'Банківський рахунок');
    };

    return (
      <BentoCard className="p-5 shrink-0 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-ink">
            {t('Accounts & Wallets', 'Счета и кошельки', 'Рахунки та гаманці')}
          </h3>
          <button
            type="button"
            onClick={onOpenNewAccount}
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
                activeAccountId === acc.id ? 'bg-inset' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectAccount(idx)}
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
                      ≈{' '}
                      {currencyService
                        .convert(acc.current_balance, acc.currency, displayCurrency)
                        .toLocaleString(intlLoc, {
                          maximumFractionDigits: 2,
                        })}{' '}
                      {displayCurrency}
                    </div>
                  )}
                </div>
              </button>
              <button
                type="button"
                aria-label={`${t('Edit account', 'Редактировать счёт', 'Редагувати рахунок')} ${acc.name}`}
                title={t('Edit account', 'Редактировать счёт', 'Редагувати рахунок')}
                onClick={() => onEditAccount(acc)}
                className="p-1.5 rounded-lg text-faint hover:text-ink opacity-50 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`${t('Delete account', 'Удалить счёт', 'Видалити рахунок')} ${acc.name}`}
                title={t('Delete account', 'Удалить счёт', 'Видалити рахунок')}
                onClick={() => onRequestDeleteAccount(acc)}
                className="p-1.5 rounded-lg text-faint hover:text-danger opacity-50 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </BentoCard>
    );
  }
);
WalletsListCard.displayName = 'WalletsListCard';
