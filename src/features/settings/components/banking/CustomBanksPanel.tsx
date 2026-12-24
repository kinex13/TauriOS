import React, { memo, useCallback, useMemo, useState } from 'react';
import { Building2, Landmark, Pencil, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { tr } from '../../../../app/i18n';
import { BentoCard } from '../../../../components/bento/BentoCard';
import { SoftModal } from '../../../../components/ui/SoftModal';
import { SoftSelect } from '../../../../components/ui/SoftSelect';
import { accountRepository } from '../../../../repositories/AccountRepository';
import {
  BANK_QUICK_TEMPLATES,
  BankQuickTemplate,
  CustomBankEntry,
  CustomBankMode,
  customBanksService,
} from '../../../../services/banking/CustomBanksService';
import { useFinanceStore, useUIStore } from '../../../../stores';
import {
  PrivatBankAccountsCard,
  PrivatBankConnectionCard,
  usePrivatBankSettingsController,
} from './PrivatBankPanel';

interface CustomBankRowProps {
  bank: CustomBankEntry;
  disabled: boolean;
  pinging: boolean;
  modeLabel: string;
  testLabel: string;
  accountLabel: string;
  accountTitle: string;
  deleteLabel: string;
  editLabel: string;
  onTest: (entry: CustomBankEntry) => void;
  onCreateWallet: (entry: CustomBankEntry) => void;
  onEdit: (entry: CustomBankEntry) => void;
  onRequestDelete: (entry: CustomBankEntry) => void;
}

const CustomBankRow: React.FC<CustomBankRowProps> = memo(
  ({
    bank,
    disabled,
    pinging,
    modeLabel,
    testLabel,
    accountLabel,
    accountTitle,
    deleteLabel,
    editLabel,
    onTest,
    onCreateWallet,
    onEdit,
    onRequestDelete,
  }) => (
    <div className="bento-row px-2 py-2.5 flex items-center justify-between gap-2 text-xs">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="font-medium text-ink truncate">{bank.name}</span>
          <span className="px-1.5 py-0.5 rounded bg-inset border border-line/70 text-[10px] text-muted">
            {bank.currency}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-inset border border-line/70 text-[10px] text-muted">
            {modeLabel}
          </span>
        </div>
        {bank.lastStatus && <div className="text-[10.5px] text-muted mt-0.5">{bank.lastStatus}</div>}
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {bank.mode === 'rest_api' && bank.apiUrl && (
          <button
            type="button"
            disabled={pinging}
            onClick={() => onTest(bank)}
            className="px-2 py-1 rounded-lg bg-inset border border-line text-[11px] text-ink hover:border-accent-ink/50"
          >
            {pinging ? '…' : testLabel}
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => onCreateWallet(bank)}
          title={accountTitle}
          className="px-2 py-1 rounded-lg bg-inset border border-line text-[11px] text-ink hover:border-accent-ink/50"
        >
          + {accountLabel}
        </button>
        <button
          type="button"
          aria-label={`${editLabel} ${bank.name}`}
          onClick={() => onEdit(bank)}
          className="p-1 text-muted hover:text-ink"
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label={`${deleteLabel} ${bank.name}`}
          onClick={() => onRequestDelete(bank)}
          className="p-1 text-muted hover:text-danger"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
);
CustomBankRow.displayName = 'CustomBankRow';

interface CustomBanksCardProps {
  disabled: boolean;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string | null) => void;
  onClearStatus?: () => void;
  onCustomBanksCountChange?: (count: number) => void;
}

export const CustomBanksCard: React.FC<CustomBanksCardProps> = memo(
  ({ disabled, runAction, onNotify, onError, onClearStatus, onCustomBanksCountChange }) => {
    const locale = useUIStore((s) => s.locale);
    const bumpRevision = useUIStore((s) => s.bumpRevision);
    const privatbank = useFinanceStore((s) => s.privatbank);

    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );

    const pbCallbacks = useMemo(
      () => ({
        onNotify,
        onError,
        onClearStatus: onClearStatus ?? (() => {}),
      }),
      [onNotify, onError, onClearStatus]
    );
    const pbCtrl = usePrivatBankSettingsController(pbCallbacks);

    const [customBanks, setCustomBanks] = useState<CustomBankEntry[]>(() => customBanksService.list());
    const [showPrivatBankModal, setShowPrivatBankModal] = useState(false);
    const [showAddBankModal, setShowAddBankModal] = useState(false);
    const [editingBankId, setEditingBankId] = useState<string | null>(null);
    const [newBankName, setNewBankName] = useState('');
    const [newBankMode, setNewBankMode] = useState<CustomBankMode>('manual');
    const [newBankCurrency, setNewBankCurrency] = useState('UAH');
    const [newBankUrl, setNewBankUrl] = useState('');
    const [newBankHeader, setNewBankHeader] = useState('Authorization');
    const [newBankToken, setNewBankToken] = useState('');
    const [newBankCreateWallet, setNewBankCreateWallet] = useState(true);
    const [pingingBankId, setPingingBankId] = useState<string | null>(null);
    const [deleteBankTarget, setDeleteBankTarget] = useState<{ id: string; name: string } | null>(null);

    const openAddBankWithTemplate = useCallback((tpl?: BankQuickTemplate) => {
      if (tpl?.providerKind === 'privatbank') {
        setShowPrivatBankModal(true);
        return;
      }
      setEditingBankId(null);
      setNewBankName(tpl?.name ?? '');
      setNewBankMode(tpl?.mode ?? 'manual');
      setNewBankCurrency(tpl?.currency ?? 'UAH');
      setNewBankUrl(tpl?.apiUrl ?? '');
      setNewBankHeader(tpl?.authHeader ?? 'Authorization');
      setNewBankToken('');
      setNewBankCreateWallet(true);
      setShowAddBankModal(true);
    }, []);

    const openEditBank = useCallback((entry: CustomBankEntry) => {
      setEditingBankId(entry.id);
      setNewBankName(entry.name);
      setNewBankMode(entry.mode);
      setNewBankCurrency(entry.currency);
      setNewBankUrl(entry.apiUrl ?? '');
      setNewBankHeader(entry.authHeader ?? 'Authorization');
      setNewBankToken('');
      setNewBankCreateWallet(false);
      setShowAddBankModal(true);
    }, []);

    const handleCreateCustomBank = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newBankName.trim()) return;
      onError(null);
      if (editingBankId) {
        await runAction(async () => {
          const patch: Partial<CustomBankEntry> = {
            name: newBankName.trim(),
            mode: newBankMode,
            currency: newBankCurrency,
            apiUrl: newBankMode === 'rest_api' ? newBankUrl.trim() || undefined : undefined,
            authHeader: newBankMode === 'rest_api' ? newBankHeader.trim() || 'Authorization' : undefined,
          };
          if (newBankToken.trim()) {
            patch.apiToken = newBankToken.trim();
          }
          const updated = await customBanksService.update(editingBankId, patch);
          setCustomBanks(updated);
          setShowAddBankModal(false);
          setEditingBankId(null);
          onNotify(`${t('Bank updated:', 'Банк обновлён:', 'Банк оновлено:')} ${newBankName.trim()}`);
        });
        return;
      }
      await runAction(async () => {
        const entry = await customBanksService.add({
          name: newBankName.trim(),
          mode: newBankMode,
          currency: newBankCurrency,
          apiUrl: newBankMode === 'rest_api' ? newBankUrl.trim() || undefined : undefined,
          authHeader: newBankMode === 'rest_api' ? newBankHeader.trim() || 'Authorization' : undefined,
          apiToken: newBankMode === 'rest_api' ? newBankToken.trim() || undefined : undefined,
        });
        const updated = customBanksService.list();
        setCustomBanks(updated);
        onCustomBanksCountChange?.(updated.length);

        let walletFailed = false;
        if (newBankCreateWallet) {
          try {
            await accountRepository.create({
              name: entry.name,
              type: 'bank_account',
              currency: entry.currency,
              initial_balance: 0,
              color: '#3b82f6',
              icon: 'landmark',
              external_connector_id: `custom:${entry.id}`,
            });
            bumpRevision();
          } catch (err) {
            walletFailed = true;
            onError(err instanceof Error ? err.message : String(err));
          }
        }

        setShowAddBankModal(false);
        if (!walletFailed) {
          onNotify(`${t('Bank added:', 'Банк добавлен:', 'Банк додано:')} ${entry.name}`);
        }
      });
    };

    const handleTestCustomBank = useCallback(
      (entry: CustomBankEntry) => {
        void (async () => {
          setPingingBankId(entry.id);
          onError(null);
          try {
            const res = await customBanksService.testApiConnection(entry);
            setCustomBanks(customBanksService.list());
            onNotify(`${entry.name}: ${res.status}`);
          } catch (err) {
            onError(err instanceof Error ? err.message : String(err));
          } finally {
            setPingingBankId(null);
          }
        })();
      },
      [onError, onNotify]
    );

    const handleCreateWalletForBank = useCallback(
      (entry: CustomBankEntry) => {
        void runAction(async () => {
          await accountRepository.create({
            name: entry.name,
            type: 'bank_account',
            currency: entry.currency,
            initial_balance: 0,
            color: '#3b82f6',
            icon: 'landmark',
            external_connector_id: `custom:${entry.id}`,
          });
          bumpRevision();
          onNotify(
            `${t('Account created:', 'Счёт создан:', 'Рахунок створено:')} ${entry.name} (${entry.currency})`
          );
        });
      },
      [runAction, bumpRevision, onNotify, t]
    );

    const handleRequestDelete = useCallback((entry: CustomBankEntry) => {
      setDeleteBankTarget({ id: entry.id, name: entry.name });
    }, []);

    const handleConfirmDeleteBank = () => {
      if (!deleteBankTarget) return;
      const next = customBanksService.remove(deleteBankTarget.id);
      setCustomBanks(next);
      onCustomBanksCountChange?.(next.length);
      setDeleteBankTarget(null);
      onNotify(t('Deleted.', 'Удалено.', 'Видалено.'));
    };

    const manualModeLabel = t('Manual / CSV', 'Вручную / CSV', 'Вручну / CSV');
    const testLabel = t('Test API', 'Проверить', 'Перевірити');
    const accountLabel = t('Account', 'Счёт', 'Рахунок');
    const accountTitle = t(
      'Create account in Banking',
      'Создать счёт в Финансах',
      'Створити рахунок у Фінансах'
    );
    const deleteLabel = t('Delete', 'Удалить', 'Видалити');

    return (
      <>
        <BentoCard className="p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-ink">
              <Building2 className="w-4 h-4 text-info" />
              <span>{t('Connect Other Banks', 'Подключить другие банки', 'Підключити інші банки')}</span>
            </div>
            <button
              type="button"
              onClick={() => openAddBankWithTemplate()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-ink text-canvas text-[11px] font-semibold hover:opacity-90"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('Add bank', 'Добавить банк', 'Додати банк')}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {BANK_QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => openAddBankWithTemplate(tpl)}
                className={`px-2.5 py-1 rounded-full border text-[11px] transition-colors ${
                  tpl.providerKind === 'privatbank' && privatbank.connected
                    ? 'bg-accent/15 border-accent/60 text-accent-ink font-medium'
                    : 'bg-inset border-line text-muted hover:text-ink hover:border-accent-ink/50'
                }`}
              >
                {tpl.providerKind === 'privatbank' && privatbank.connected ? '✓ ' : '+ '}
                {tpl.name}
              </button>
            ))}
          </div>

          {privatbank.connected && (
            <div className="bento-inner px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Landmark className="w-4 h-4 text-accent-ink shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-ink truncate">PrivatBank Personal API</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-accent/20 text-accent-ink text-[10px] font-medium">
                      {t('Connected', 'Подключён', 'Підключено')}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-muted truncate">
                    {pbCtrl.pbMeta.clientName || 'Privat24'} · {pbCtrl.pbMeta.accounts.length}{' '}
                    {t('accounts', 'сч.', 'рах.')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPrivatBankModal(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-card border border-line text-[11px] font-medium text-ink hover:border-accent-ink/50 shrink-0"
              >
                <SlidersHorizontal className="w-3 h-3" />
                {t('Configure', 'Настроить', 'Налаштувати')}
              </button>
            </div>
          )}

          {customBanks.length === 0 ? (
            !privatbank.connected && (
              <p className="text-xs text-muted py-2">
                {t(
                  'Connect PrivatBank API or add any external bank (REST API or CSV/XLSX wallet) to track alongside Monobank.',
                  'Подключите PrivatBank API или добавьте любой другой банк (REST API или CSV/XLSX) к вашим счетам.',
                  'Підключіть PrivatBank API або додайте будь-який інший банк (REST API або CSV/XLSX) до ваших рахунків.'
                )}
              </p>
            )
          ) : (
            <div className="divide-y divide-line">
              {customBanks.map((bank) => (
                <CustomBankRow
                  key={bank.id}
                  bank={bank}
                  disabled={disabled}
                  pinging={pingingBankId === bank.id}
                  modeLabel={bank.mode === 'rest_api' ? 'API' : manualModeLabel}
                  testLabel={testLabel}
                  accountLabel={accountLabel}
                  accountTitle={accountTitle}
                  deleteLabel={deleteLabel}
                  editLabel={t('Edit', 'Изменить', 'Редагувати')}
                  onTest={handleTestCustomBank}
                  onCreateWallet={handleCreateWalletForBank}
                  onEdit={openEditBank}
                  onRequestDelete={handleRequestDelete}
                />
              ))}
            </div>
          )}
        </BentoCard>

        {/* PrivatBank Personal API Modal */}
        <SoftModal
          open={showPrivatBankModal}
          onClose={() => setShowPrivatBankModal(false)}
          title="PrivatBank Personal API"
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4">
            <PrivatBankConnectionCard ctrl={pbCtrl} />
            <PrivatBankAccountsCard ctrl={pbCtrl} />
          </div>
        </SoftModal>

        {/* Add Other Bank Modal */}
        <SoftModal
          open={showAddBankModal}
          onClose={() => {
            setShowAddBankModal(false);
            setEditingBankId(null);
          }}
          title={
            editingBankId
              ? t('Edit Bank', 'Редактировать банк', 'Редагувати банк')
              : t('Add Bank', 'Добавить банк', 'Додати банк')
          }
          maxWidthClass="max-w-md"
        >
          <form onSubmit={(e) => void handleCreateCustomBank(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs text-muted mb-1">
                {t('Bank name', 'Название банка', 'Назва банку')}
              </label>
              <input
                type="text"
                required
                data-modal-autofocus
                value={newBankName}
                onChange={(e) => setNewBankName(e.target.value)}
                placeholder={t(
                  'e.g. PUMB, Sense Bank, Revolut',
                  'Например: ПУМБ, Sense Bank',
                  'Наприклад: ПУМБ, Sense Bank'
                )}
                className="w-full h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-muted mb-1">
                  {t('Connection mode', 'Режим подключения', 'Режим підключення')}
                </label>
                <SoftSelect<CustomBankMode>
                  value={newBankMode}
                  onChange={(val) => setNewBankMode(val)}
                  ariaLabel={t('Connection mode', 'Режим подключения', 'Режим підключення')}
                  options={[
                    {
                      value: 'manual',
                      label: t('Manual / CSV / XLSX', 'Вручную / CSV / XLSX', 'Вручну / CSV / XLSX'),
                    },
                    { value: 'rest_api', label: 'REST API (HTTPS)' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs text-muted mb-1">{t('Currency', 'Валюта', 'Валюта')}</label>
                <SoftSelect
                  value={newBankCurrency}
                  onChange={(val) => setNewBankCurrency(val)}
                  ariaLabel={t('Currency', 'Валюта', 'Валюта')}
                  options={[
                    { value: 'UAH', label: 'UAH' },
                    { value: 'USD', label: 'USD' },
                    { value: 'EUR', label: 'EUR' },
                    { value: 'PLN', label: 'PLN' },
                    { value: 'GBP', label: 'GBP' },
                  ]}
                />
              </div>
            </div>

            {newBankMode === 'rest_api' && (
              <div className="bento-inner p-3 space-y-2.5">
                <input
                  type="url"
                  value={newBankUrl}
                  onChange={(e) => setNewBankUrl(e.target.value)}
                  placeholder="https://api.example.com/v1/accounts"
                  className="w-full h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newBankHeader}
                    onChange={(e) => setNewBankHeader(e.target.value)}
                    placeholder="Authorization"
                    className="h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                  />
                  <input
                    type="password"
                    value={newBankToken}
                    onChange={(e) => setNewBankToken(e.target.value)}
                    placeholder={t('API Key / Bearer', 'API-ключ / Токен', 'API-ключ / Токен')}
                    className="h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                  />
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
              <input
                type="checkbox"
                checked={newBankCreateWallet}
                onChange={(e) => setNewBankCreateWallet(e.target.checked)}
                className="w-4 h-4 rounded accent-accent-ink cursor-pointer"
              />
              {t(
                'Also create local account in Banking',
                'Сразу создать счёт в разделе «Финансы»',
                'Одразу створити рахунок у розділі «Фінанси»'
              )}
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddBankModal(false)}
                className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
              >
                {t('Cancel', 'Отмена', 'Скасувати')}
              </button>
              <button
                type="submit"
                disabled={!newBankName.trim()}
                className="px-4 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
              >
                {t('Add bank', 'Добавить', 'Додати')}
              </button>
            </div>
          </form>
        </SoftModal>

        {/* Delete Bank Confirmation */}
        <SoftModal
          open={Boolean(deleteBankTarget)}
          onClose={() => setDeleteBankTarget(null)}
          title={deleteBankTarget ? `${deleteLabel} “${deleteBankTarget.name}”?` : ''}
          maxWidthClass="max-w-sm"
        >
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteBankTarget(null)}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              onClick={handleConfirmDeleteBank}
              className="px-4 py-2 rounded-xl bg-danger text-white text-xs font-semibold hover:opacity-90"
            >
              {deleteLabel}
            </button>
          </div>
        </SoftModal>
      </>
    );
  }
);
CustomBanksCard.displayName = 'CustomBanksCard';
