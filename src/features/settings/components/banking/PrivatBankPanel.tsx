import React, { memo, useCallback, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Eye, EyeOff, KeyRound, Landmark, RefreshCw, Unplug } from 'lucide-react';
import { getIntlLocale, tr } from '../../../../app/i18n';
import { BentoCard } from '../../../../components/bento/BentoCard';
import { SoftModal } from '../../../../components/ui/SoftModal';
import { SoftSelect } from '../../../../components/ui/SoftSelect';
import { ExternalBankAccount } from '../../../../services/banking/BankConnector';
import { SyncDaysOption } from '../../../../services/banking/MonobankSyncService';
import {
  PrivatBankStoredMeta,
  privatBankSyncService,
} from '../../../../services/banking/PrivatBankSyncService';
import { useFinanceStore, useUIStore } from '../../../../stores';

interface PrivatBankRowProps {
  account: ExternalBankAccount;
  selected: boolean;
  intlLoc: string;
  syncDisabled: boolean;
  syncLabel: string;
  onToggle: (externalId: string) => void;
  onSyncOne: (externalId: string) => void;
}

const PrivatBankAccountRow: React.FC<PrivatBankRowProps> = memo(
  ({ account, selected, intlLoc, syncDisabled, syncLabel, onToggle, onSyncOne }) => (
    <div className="bento-row px-3 py-2.5 flex items-center justify-between gap-3">
      <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggle(account.externalId)}
          className="w-4 h-4 rounded accent-emerald-500 cursor-pointer shrink-0"
        />
        <div className="min-w-0">
          <div className="text-xs font-medium text-ink truncate">{account.name}</div>
          <div className="text-[11px] text-muted truncate font-mono">
            {account.currency}
            {account.iban ? ` · ${account.iban}` : ''}
          </div>
        </div>
      </label>

      <div className="flex items-center gap-3 shrink-0">
        <div className="text-right tabular-nums text-xs font-semibold text-ink">
          {account.balance.toLocaleString(intlLoc, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}{' '}
          <span className="text-[10.5px] font-normal text-muted">{account.currency}</span>
        </div>
        <button
          type="button"
          disabled={syncDisabled}
          onClick={() => onSyncOne(account.externalId)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-inset border border-line text-[11px] font-medium text-ink hover:border-accent-ink/50 transition-colors"
        >
          <RefreshCw className="w-3 h-3" />
          {syncLabel}
        </button>
      </div>
    </div>
  )
);
PrivatBankAccountRow.displayName = 'PrivatBankAccountRow';

export interface PrivatBankSharedController {
  pbMeta: PrivatBankStoredMeta;
  pbBusy: boolean;
  pbTokenInput: string;
  setPbTokenInput: (v: string) => void;
  pbIbanInput: string;
  setPbIbanInput: (v: string) => void;
  showPbToken: boolean;
  setShowPbToken: React.Dispatch<React.SetStateAction<boolean>>;
  handleConnectPrivatBank: (e: React.FormEvent) => Promise<void>;
  handleDisconnectPrivatBank: () => void;
  handleSyncPrivatBank: (iban?: string) => Promise<void>;
  handleChangeSyncDays: (days: SyncDaysOption) => void;
  togglePbAccountSelection: (externalId: string) => void;
}

export function usePrivatBankSettingsController(callbacks: {
  onNotify: (msg: string) => void;
  onError: (msg: string | null) => void;
  onClearStatus: () => void;
}): PrivatBankSharedController {
  const locale = useUIStore((s) => s.locale);
  const privatbank = useFinanceStore((s) => s.privatbank);
  const refreshPrivatBankState = useFinanceStore((s) => s.refreshPrivatBankState);
  const triggerPrivatBankSync = useFinanceStore((s) => s.triggerPrivatBankSync);

  const [pbTokenInput, setPbTokenInput] = useState(() => privatBankSyncService.getToken());
  const [pbIbanInput, setPbIbanInput] = useState(() => privatBankSyncService.getState().meta.optionalIban);
  const [showPbToken, setShowPbToken] = useState(false);
  const [pbMeta, setPbMeta] = useState(() => privatBankSyncService.getState().meta);
  const [pbBusy, setPbBusy] = useState(false);

  const handleConnectPrivatBank = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (pbBusy) return;
      setPbBusy(true);
      callbacks.onClearStatus();
      callbacks.onError(null);
      try {
        const nextMeta = await privatBankSyncService.saveTokenAndConnect(pbTokenInput, pbIbanInput);
        setPbTokenInput('');
        setPbMeta(nextMeta);
        refreshPrivatBankState();
        callbacks.onNotify(
          `${tr(locale, 'PrivatBank connected:', 'PrivatBank подключён:', 'PrivatBank підключено:')} ${nextMeta.clientName} (${nextMeta.accounts.length})`
        );
      } catch (err) {
        setPbMeta(privatBankSyncService.getState().meta);
        callbacks.onError(err instanceof Error ? err.message : String(err));
      } finally {
        setPbBusy(false);
      }
    },
    [pbBusy, pbTokenInput, pbIbanInput, locale, refreshPrivatBankState, callbacks]
  );

  const handleDisconnectPrivatBank = useCallback(() => {
    privatBankSyncService.disconnect();
    setPbTokenInput('');
    setPbIbanInput('');
    setPbMeta(privatBankSyncService.getState().meta);
    refreshPrivatBankState();
    callbacks.onError(null);
    callbacks.onNotify(
      tr(
        locale,
        'PrivatBank token removed. Local transactions preserved.',
        'Токен PrivatBank удалён. Локальные операции сохранены.',
        'Токен PrivatBank видалено. Локальні операції збережено.'
      )
    );
  }, [locale, refreshPrivatBankState, callbacks]);

  const handleSyncPrivatBank = useCallback(
    async (iban?: string) => {
      if (pbBusy || privatbank.syncing) return;
      setPbBusy(true);
      callbacks.onClearStatus();
      callbacks.onError(null);
      try {
        const res = await triggerPrivatBankSync(iban);
        setPbMeta(privatBankSyncService.getState().meta);
        if (res) callbacks.onNotify(res.message);
      } catch (err) {
        setPbMeta(privatBankSyncService.getState().meta);
        callbacks.onError(err instanceof Error ? err.message : String(err));
      } finally {
        setPbBusy(false);
      }
    },
    [pbBusy, privatbank.syncing, triggerPrivatBankSync, callbacks]
  );

  const handleChangeSyncDays = useCallback((days: SyncDaysOption) => {
    setPbMeta(privatBankSyncService.setSyncDays(days));
  }, []);

  const togglePbAccountSelection = useCallback((externalId: string) => {
    setPbMeta((prev) => {
      const exists = prev.selectedAccountIds.includes(externalId);
      const nextIds = exists
        ? prev.selectedAccountIds.filter((id) => id !== externalId)
        : [...prev.selectedAccountIds, externalId];
      return privatBankSyncService.setSelectedAccountIds(nextIds);
    });
  }, []);

  return {
    pbMeta,
    pbBusy,
    pbTokenInput,
    setPbTokenInput,
    pbIbanInput,
    setPbIbanInput,
    showPbToken,
    setShowPbToken,
    handleConnectPrivatBank,
    handleDisconnectPrivatBank,
    handleSyncPrivatBank,
    handleChangeSyncDays,
    togglePbAccountSelection,
  };
}

export const PrivatBankConnectionCard: React.FC<{ ctrl: PrivatBankSharedController }> = memo(({ ctrl }) => {
  const locale = useUIStore((s) => s.locale);
  const privatbank = useFinanceStore((s) => s.privatbank);
  const cancelPrivatBankSync = useFinanceStore((s) => s.cancelPrivatBankSync);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const pbRangeOptions = useMemo(
    () => [
      { value: '7', label: t('7 days', '7 дней', '7 днів') },
      { value: '30', label: t('30 days', '30 дней', '30 днів') },
      { value: '90', label: t('3 months', '3 месяца', '3 місяці') },
      { value: '180', label: t('6 months', '6 месяцев', '6 місяців') },
      { value: '365', label: t('1 year', '1 год', '1 рік') },
    ],
    [t]
  );

  return (
    <BentoCard className="p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-ink">
          <Landmark className="w-4 h-4 text-accent-ink" />
          <span>PrivatBank Personal API</span>
        </div>
        <span
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
            privatbank.connected
              ? 'bg-accent/20 text-accent-ink border-accent/60'
              : 'bg-inset text-muted border-line'
          }`}
        >
          {privatbank.connected
            ? `${t('Connected', 'Подключён', 'Підключено')}${ctrl.pbMeta.clientName ? `: ${ctrl.pbMeta.clientName}` : ''}`
            : t('Not connected', 'Не подключён', 'Не підключено')}
        </span>
      </div>

      <p className="text-xs text-muted leading-relaxed">
        {t(
          'Connect Privat24 / Autoclient API (acp.privatbank.ua). Token is stored locally on this device only.',
          'Подключение Privat24 / Автоклієнт API (acp.privatbank.ua). Токен хранится только локально на этом устройстве.',
          'Підключення Приват24 / Автоклієнт API (acp.privatbank.ua). Токен зберігається лише локально на цьому пристрої.'
        )}
      </p>

      <form onSubmit={(e) => void ctrl.handleConnectPrivatBank(e)} className="space-y-2.5">
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="privatbank-token"
              type={ctrl.showPbToken ? 'text' : 'password'}
              value={ctrl.pbTokenInput}
              onChange={(e) => ctrl.setPbTokenInput(e.target.value)}
              placeholder={
                privatbank.connected && !ctrl.pbTokenInput
                  ? t(
                      'Stored in Windows DPAPI vault (paste new to replace)',
                      'Сохранено в Windows DPAPI (вставьте новый для замены)',
                      'Збережено у Windows DPAPI (вставте новий для заміни)'
                    )
                  : t('PrivatBank API Token…', 'Токен PrivatBank API…', 'Токен PrivatBank API…')
              }
              className="w-full h-10 rounded-xl bg-inset border border-line pl-8 pr-9 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
            />
            <button
              type="button"
              onClick={() => ctrl.setShowPbToken((v) => !v)}
              aria-label={ctrl.showPbToken ? 'Hide token' : 'Show token'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
            >
              {ctrl.showPbToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={ctrl.pbBusy || !ctrl.pbTokenInput.trim()}
            className="h-10 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 shrink-0"
          >
            {privatbank.connected
              ? t('Refresh', 'Обновить', 'Оновити')
              : t('Connect', 'Подключить', 'Підключити')}
          </button>
        </div>

        <input
          type="text"
          value={ctrl.pbIbanInput}
          onChange={(e) => ctrl.setPbIbanInput(e.target.value)}
          placeholder={t(
            'IBAN filter (optional, leave blank to load all accounts)',
            'IBAN (необязательно — оставьте пустым для всех счетов)',
            'IBAN (необов’язково — залиште порожнім для всіх рахунків)'
          )}
          className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
        />
      </form>

      {privatbank.connected && (
        <div className="bento-inner p-3.5 space-y-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
            <SoftSelect<string>
              ariaLabel={t('PrivatBank sync range', 'Период PrivatBank', 'Період PrivatBank')}
              value={String(ctrl.pbMeta.syncDays)}
              onChange={(val) => ctrl.handleChangeSyncDays(Number(val) as SyncDaysOption)}
              fullWidth
              menuMinWidth={190}
              options={pbRangeOptions}
            />
            <button
              type="button"
              disabled={ctrl.pbBusy || privatbank.syncing || ctrl.pbMeta.selectedAccountIds.length === 0}
              onClick={() => void ctrl.handleSyncPrivatBank()}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-accent/25 text-accent-ink border border-accent/60 text-xs font-semibold hover:bg-accent/35 transition-colors shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${ctrl.pbBusy || privatbank.syncing ? 'animate-spin' : ''}`}
              />
              <span>
                {privatbank.syncing
                  ? t('Syncing…', 'Загрузка…', 'Завантаження…')
                  : t('Sync now', 'Синхронизировать', 'Синхронізувати')}
              </span>
            </button>
          </div>

          {privatbank.progress && (
            <div className="rounded-xl bg-card/70 border border-accent/50 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink truncate">
                  {privatbank.progress.accountName} · {privatbank.progress.currentChunk}/
                  {privatbank.progress.totalChunks}
                </span>
                <button
                  type="button"
                  onClick={cancelPrivatBankSync}
                  className="px-2 py-0.5 rounded-lg bg-danger/15 text-danger text-[11px] font-medium hover:bg-danger/25 transition-colors shrink-0"
                >
                  {t('Stop', 'Остановить', 'Зупинити')}
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted tabular-nums">
                <span>{privatbank.progress.currentRangeLabel}</span>
                <span>+{privatbank.progress.importedCount}</span>
              </div>
              <div className="h-1.5 rounded-full bg-inset overflow-hidden">
                <div
                  className="h-full rounded-full bg-accent-ink transition-all"
                  style={{
                    width: `${Math.max(
                      5,
                      Math.round(
                        (privatbank.progress.currentChunk / Math.max(1, privatbank.progress.totalChunks)) *
                          100
                      )
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {!privatbank.syncing && privatbank.lastResultMsg && (
            <div className="rounded-xl bg-card/70 border border-line px-3 py-2 text-[11px] text-muted break-words">
              {privatbank.lastResultMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
            <span>
              {(privatbank.lastSyncAt ?? ctrl.pbMeta.lastSyncAt)
                ? `${t('Last sync:', 'Последняя синхронизация:', 'Остання синхронізація:')} ${format(
                    new Date((privatbank.lastSyncAt ?? ctrl.pbMeta.lastSyncAt)!),
                    'dd.MM · HH:mm'
                  )}`
                : t('Not synced yet', 'Ещё не синхронизировано', 'Ще не синхронізовано')}
            </span>
            <button
              type="button"
              onClick={() => setConfirmDisconnect(true)}
              className="inline-flex items-center gap-1 text-danger hover:underline"
            >
              <Unplug className="w-3 h-3" />
              {t('Disconnect', 'Отключить', 'Відключити')}
            </button>
          </div>
        </div>
      )}

      <SoftModal
        open={confirmDisconnect}
        onClose={() => setConfirmDisconnect(false)}
        title={t('Disconnect PrivatBank?', 'Отключить PrivatBank?', 'Відключити PrivatBank?')}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted">
            {t(
              'The API token will be removed from Windows DPAPI vault. Existing transactions stay in SQLite.',
              'Токен API будет удалён из Windows DPAPI. Существующие операции останутся в SQLite.',
              'Токен API буде видалено з Windows DPAPI. Наявні операції залишаться в SQLite.'
            )}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDisconnect(false)}
              className="px-3.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmDisconnect(false);
                ctrl.handleDisconnectPrivatBank();
              }}
              className="px-3.5 py-1.5 rounded-xl bg-danger text-white text-xs font-medium hover:opacity-90"
            >
              {t('Disconnect', 'Отключить', 'Відключити')}
            </button>
          </div>
        </div>
      </SoftModal>
    </BentoCard>
  );
});
PrivatBankConnectionCard.displayName = 'PrivatBankConnectionCard';

export const PrivatBankAccountsCard: React.FC<{ ctrl: PrivatBankSharedController }> = memo(({ ctrl }) => {
  const locale = useUIStore((s) => s.locale);
  const privatbank = useFinanceStore((s) => s.privatbank);
  const intlLoc = getIntlLocale(locale);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const syncLabel = t('Sync', 'Синхр.', 'Синхр.');
  const syncDisabled = ctrl.pbBusy || privatbank.syncing;
  const onSyncOne = useCallback(
    (id: string) => {
      void ctrl.handleSyncPrivatBank(id);
    },
    [ctrl]
  );

  return (
    <BentoCard className="p-5 flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium text-ink">
            {t('PrivatBank Accounts', 'Счета PrivatBank', 'Рахунки PrivatBank')}
          </h2>
          <p className="text-[11px] text-muted mt-0.5">
            {t(
              'Select active PrivatBank accounts & IBANs to include in sync.',
              'Выберите активные счета PrivatBank для синхронизации баланса и выписок.',
              'Оберіть активні рахунки PrivatBank для синхронізації балансу та виписок.'
            )}
          </p>
        </div>
        <span className="text-xs text-muted tabular-nums">{ctrl.pbMeta.accounts.length}</span>
      </div>

      {!privatbank.connected || ctrl.pbMeta.accounts.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center py-8 px-6 bento-inner">
          <Landmark className="w-6 h-6 text-muted mb-2" strokeWidth={1.5} />
          <div className="text-xs font-medium text-ink">
            {t('Connect PrivatBank above', 'Подключите PrivatBank выше', 'Підключіть PrivatBank вище')}
          </div>
          <p className="mt-1 max-w-md text-[11px] text-muted">
            {t(
              'Enter your PrivatBank Personal API token to list and toggle active accounts here.',
              'После ввода токена здесь отобразятся ваши счета PrivatBank для выбора.',
              'Після введення токена тут з’являться ваші рахунки PrivatBank для вибору.'
            )}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-line overflow-y-auto max-h-[260px] pr-0.5">
          {ctrl.pbMeta.accounts.map((acc) => (
            <PrivatBankAccountRow
              key={acc.externalId}
              account={acc}
              selected={ctrl.pbMeta.selectedAccountIds.includes(acc.externalId)}
              intlLoc={intlLoc}
              syncDisabled={syncDisabled}
              syncLabel={syncLabel}
              onToggle={ctrl.togglePbAccountSelection}
              onSyncOne={onSyncOne}
            />
          ))}
        </div>
      )}
    </BentoCard>
  );
});
PrivatBankAccountsCard.displayName = 'PrivatBankAccountsCard';
