import React, { useCallback } from 'react';
import { usePreferences } from '../../../app/LifeOSContext';
import { getIntlLocale, tr } from '../../../app/i18n';
import { SoftModal } from '../../../components/ui/SoftModal';
import { SoftSelect } from '../../../components/ui/SoftSelect';
import { currencyService } from '../../../services/CurrencyService';
import { AccountType, AccountWithBalance, Category, TransactionType } from '../../../types/finance';

interface QuickTransactionModalProps {
  open: boolean;
  onClose: () => void;
  activeAccount: AccountWithBalance | null;
  transferTargets: AccountWithBalance[];
  categories: Category[];
  txType: TransactionType;
  onChangeTxType: (type: TransactionType) => void;
  txAmount: string;
  onChangeTxAmount: (v: string) => void;
  txDesc: string;
  onChangeTxDesc: (v: string) => void;
  txCategoryId: string;
  onChangeTxCategoryId: (v: string) => void;
  txToAccountId: string;
  onChangeTxToAccountId: (v: string) => void;
  txDate: string;
  onChangeTxDate: (v: string) => void;
  formError: string | null;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

export const QuickTransactionModal: React.FC<QuickTransactionModalProps> = ({
  open,
  onClose,
  activeAccount,
  transferTargets,
  categories,
  txType,
  onChangeTxType,
  txAmount,
  onChangeTxAmount,
  txDesc,
  onChangeTxDesc,
  txCategoryId,
  onChangeTxCategoryId,
  txToAccountId,
  onChangeTxToAccountId,
  txDate,
  onChangeTxDate,
  formError,
  saving,
  onSubmit,
}) => {
  const { locale } = usePreferences();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const activeAccCurrency = activeAccount?.currency ?? 'UAH';
  const targetAccount = transferTargets.find((a) => a.id === txToAccountId) ?? null;
  const isCrossCurrencyTransfer =
    txType === 'transfer' && !!targetAccount && targetAccount.currency !== activeAccCurrency;
  const parsedAmount = Number(txAmount);
  const convertedPreview =
    isCrossCurrencyTransfer && Number.isFinite(parsedAmount) && parsedAmount > 0 && targetAccount
      ? currencyService.convert(parsedAmount, activeAccCurrency, targetAccount.currency)
      : null;

  const txTypeLabel = (type: TransactionType) => {
    if (type === 'expense') return t('Expense', 'Расход', 'Витрата');
    if (type === 'income') return t('Income', 'Доход', 'Дохід');
    return t('Transfer', 'Перевод', 'Переказ');
  };

  return (
    <SoftModal
      open={open}
      onClose={onClose}
      title={t('Add Transaction', 'Добавить операцию', 'Додати операцію')}
      subtitle={`${t('Account:', 'Счёт:', 'Рахунок:')} ${activeAccount?.name ?? ''} · ${activeAccCurrency}`}
      headerRight={
        <div className="flex rounded-full bg-inset border border-line p-0.5 text-xs">
          {(['expense', 'income', 'transfer'] as const).map((typeId) => (
            <button
              key={typeId}
              type="button"
              onClick={() => onChangeTxType(typeId)}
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
      <form onSubmit={onSubmit} className="space-y-4">
        {formError && (
          <p role="alert" className="text-xs text-danger">
            {formError}
          </p>
        )}
        {txType === 'transfer' && transferTargets.length === 0 && (
          <p className="text-xs text-warn">
            {t(
              'Create another account to transfer funds.',
              'Создайте ещё один счёт для перевода.',
              'Створіть ще один рахунок для переказу.'
            )}
          </p>
        )}
        {isCrossCurrencyTransfer && targetAccount && convertedPreview !== null && (
          <p className="text-xs text-info bg-info/10 border border-info/30 rounded-xl px-3 py-2 tabular-nums">
            {t('Cross-currency transfer:', 'Конвертация при переводе:', 'Конвертація при переказі:')}{' '}
            {parsedAmount.toFixed(2)} {activeAccCurrency} →{' '}
            <strong>
              {convertedPreview.toFixed(2)} {targetAccount.currency}
            </strong>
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
            onChange={(e) => onChangeTxAmount(e.target.value)}
            className="w-full h-10 rounded-xl bg-inset border border-line px-3.5 text-sm text-ink outline-none focus:border-accent-ink/60"
            autoFocus
          />
          <input
            type="text"
            placeholder={t(
              'Description (e.g. ATB, Silpo, Coffee)...',
              'Описание (напр. АТБ, Сильпо, Кофе)...',
              'Опис (напр. АТБ, Сільпо, Кава)...'
            )}
            value={txDesc}
            onChange={(e) => onChangeTxDesc(e.target.value)}
            className="w-full h-10 rounded-xl bg-inset border border-line px-3.5 text-sm text-ink outline-none focus:border-accent-ink/60"
          />
          <div className="grid grid-cols-2 gap-3">
            {txType === 'transfer' ? (
              <SoftSelect
                value={txToAccountId}
                onChange={onChangeTxToAccountId}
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
                onChange={onChangeTxCategoryId}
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
              onChange={(e) => onChangeTxDate(e.target.value)}
              className="h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
          >
            {t('Cancel', 'Отмена', 'Скасувати')}
          </button>
          <button
            type="submit"
            disabled={saving || (txType === 'transfer' && transferTargets.length === 0)}
            className="px-4 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-40"
          >
            {saving
              ? t('Saving…', 'Сохранение…', 'Збереження…')
              : t('Save Transaction', 'Сохранить', 'Зберегти')}
          </button>
        </div>
      </form>
    </SoftModal>
  );
};

interface NewAccountModalProps {
  open: boolean;
  onClose: () => void;
  editing?: boolean;
  accName: string;
  onChangeAccName: (v: string) => void;
  accType: AccountType;
  onChangeAccType: (v: AccountType) => void;
  accCurrency: string;
  onChangeAccCurrency: (v: string) => void;
  accInitial: string;
  onChangeAccInitial: (v: string) => void;
  formError: string | null;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

export const NewAccountModal: React.FC<NewAccountModalProps> = ({
  open,
  onClose,
  editing = false,
  accName,
  onChangeAccName,
  accType,
  onChangeAccType,
  accCurrency,
  onChangeAccCurrency,
  accInitial,
  onChangeAccInitial,
  formError,
  saving,
  onSubmit,
}) => {
  const { locale } = usePreferences();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  return (
    <SoftModal
      open={open}
      onClose={onClose}
      title={
        editing
          ? t('Edit Account', 'Редактировать счёт', 'Редагувати рахунок')
          : t('New Account / Wallet', 'Новый счёт / кошелёк', 'Новий рахунок / гаманець')
      }
      maxWidthClass="max-w-sm"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {formError && (
          <p role="alert" className="text-xs text-danger">
            {formError}
          </p>
        )}
        <div className="space-y-3">
          <input
            type="text"
            required
            autoFocus
            placeholder={t(
              'Account name (e.g. Monobank Black)',
              'Название счёта (напр. Monobank Black)',
              'Назва рахунку (напр. Monobank Black)'
            )}
            value={accName}
            onChange={(e) => onChangeAccName(e.target.value)}
            className="w-full h-10 rounded-xl bg-inset border border-line px-3.5 text-sm text-ink outline-none focus:border-accent-ink/60"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <SoftSelect<AccountType>
              value={accType}
              onChange={onChangeAccType}
              ariaLabel={t('Account type', 'Тип счёта', 'Тип рахунку')}
              options={[
                { value: 'card', label: t('Card', 'Карта', 'Картка') },
                { value: 'cash', label: t('Cash', 'Наличные', 'Готівка') },
                { value: 'bank_account', label: t('Bank Account', 'Банковский счёт', 'Банківський рахунок') },
              ]}
            />
            <SoftSelect
              value={accCurrency}
              onChange={onChangeAccCurrency}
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
            onChange={(e) => onChangeAccInitial(e.target.value)}
            className="w-full h-10 rounded-xl bg-inset border border-line px-3.5 text-sm text-ink outline-none focus:border-accent-ink/60"
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-3.5 py-1.5 text-xs text-muted hover:text-ink">
            {t('Cancel', 'Отмена', 'Скасувати')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-1.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-40"
          >
            {saving
              ? t('Creating…', 'Создание…', 'Створення…')
              : t('Create Account', 'Создать счёт', 'Створити рахунок')}
          </button>
        </div>
      </form>
    </SoftModal>
  );
};

interface DeleteAccountModalProps {
  target: { account: AccountWithBalance; txCount: number } | null;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const DeleteAccountModal: React.FC<DeleteAccountModalProps> = ({
  target,
  deleting,
  onClose,
  onConfirm,
}) => {
  const { locale } = usePreferences();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);

  return (
    <SoftModal
      open={Boolean(target)}
      onClose={() => !deleting && onClose()}
      title={
        target ? `${t('Delete account', 'Удалить счёт', 'Видалити рахунок')} «${target.account.name}»?` : ''
      }
      maxWidthClass="max-w-sm"
    >
      {target && (
        <div className="space-y-4">
          <div className="bento-inner p-3 flex items-center justify-between text-xs">
            <span className="text-muted">{t('Current balance', 'Текущий баланс', 'Поточний баланс')}</span>
            <span className="font-semibold text-ink tabular-nums">
              {target.account.current_balance.toLocaleString(intlLoc, { maximumFractionDigits: 2 })}{' '}
              {target.account.currency}
            </span>
          </div>
          <p className="text-xs text-muted leading-relaxed">
            {target.txCount > 0
              ? t(
                  `Linked transactions (${target.txCount}) will also be deleted. This action cannot be undone.`,
                  `Также будут удалены связанные операции (${target.txCount} шт.). Это действие нельзя отменить.`,
                  `Також буде видалено пов’язані операції (${target.txCount} шт.). Цю дію неможливо скасувати.`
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
              disabled={deleting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={onConfirm}
              className="px-4 py-2 rounded-xl bg-danger text-white text-xs font-semibold hover:opacity-90"
            >
              {deleting ? t('Deleting…', 'Удаление…', 'Видалення…') : t('Delete', 'Удалить', 'Видалити')}
            </button>
          </div>
        </div>
      )}
    </SoftModal>
  );
};
