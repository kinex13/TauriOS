import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Eye, EyeOff, KeyRound, Landmark, RefreshCw, Unplug } from 'lucide-react';
import { getIntlLocale, tr } from '../../../../app/i18n';
import { BentoCard } from '../../../../components/bento/BentoCard';
import { SoftModal } from '../../../../components/ui/SoftModal';
import { SoftSelect } from '../../../../components/ui/SoftSelect';
import { ExternalBankAccount } from '../../../../services/banking/BankConnector';
import {
  monobankSyncService,
  MonobankStoredMeta,
  SyncDaysOption,
} from '../../../../services/banking/MonobankSyncService';
import { useFinanceStore, useUIStore } from '../../../../stores';

interface MonobankRowProps {
  account: ExternalBankAccount;
  selected: boolean;
  intlLoc: string;
  syncDisabled: boolean;
  syncLabel: string;
  onToggle: (externalId: string) => void;
  onSyncOne: (externalId: string) => void;
}

const MonobankAccountRow: React.FC<MonobankRowProps> = memo(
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
          <div className="text-[11px] text-muted truncate">
            {account.currency}
            {account.iban ? ` · ${account.iban.slice(0, 12)}…` : ''}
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
MonobankAccountRow.displayName = 'MonobankAccountRow';

export interface MonobankSharedController {
  monoMeta: MonobankStoredMeta;
  monoBusy: boolean;
  cooldownSec: number;
  nextChunkSec: number;
  monoTokenInput: string;
  setMonoTokenInput: (v: string) => void;
  showMonoToken: boolean;
  setShowMonoToken: React.Dispatch<React.SetStateAction<boolean>>;
  handleConnectMonobank: (e: React.FormEvent) => Promise<void>;
  handleDisconnectMonobank: () => void;
  handleSyncMonobank: (accountId?: string) => Promise<void>;
  handleChangeSyncDays: (days: SyncDaysOption) => void;
  toggleMonoAccountSelection: (externalId: string) => void;
}

export function useMonobankSettingsController(callbacks: {
  onNotify: (msg: string) => void;
  onError: (msg: string | null) => void;
  onClearStatus: () => void;
}): MonobankSharedController {
  const locale = useUIStore((s) => s.locale);
  const monobank = useFinanceStore((s) => s.monobank);
  const refreshMonobankState = useFinanceStore((s) => s.refreshMonobankState);
  const triggerMonobankSync = useFinanceStore((s) => s.triggerMonobankSync);

  const [monoTokenInput, setMonoTokenInput] = useState(() => monobankSyncService.getToken());
  const [showMonoToken, setShowMonoToken] = useState(false);
  const [monoMeta, setMonoMeta] = useState(() => monobankSyncService.getState().meta);
  const [monoBusy, setMonoBusy] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const nextChunkAt = monobank.progress?.nextChunkAt ?? 0;
  const effectiveCooldownUntil = Math.max(monobank.cooldownUntil, monoMeta.cooldownUntil, nextChunkAt);
  const cooldownSec = Math.max(0, Math.ceil((effectiveCooldownUntil - nowTick) / 1000));
  const nextChunkSec = Math.max(0, Math.ceil((nextChunkAt - nowTick) / 1000));

  useEffect(() => {
    if (effectiveCooldownUntil <= Date.now()) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= effectiveCooldownUntil) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [effectiveCooldownUntil]);

  const handleConnectMonobank = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (monoBusy) return;
      setMonoBusy(true);
      callbacks.onClearStatus();
      callbacks.onError(null);
      try {
        const nextMeta = await monobankSyncService.saveTokenAndConnect(monoTokenInput);
        setMonoTokenInput('');
        setMonoMeta(nextMeta);
        refreshMonobankState();
        callbacks.onNotify(
          `${tr(locale, 'Monobank connected:', 'Monobank подключён:', 'Monobank підключено:')} ${nextMeta.clientName} (${nextMeta.accounts.length})`
        );
      } catch (err) {
        setMonoMeta(monobankSyncService.getState().meta);
        callbacks.onError(err instanceof Error ? err.message : String(err));
      } finally {
        setMonoBusy(false);
      }
    },
    [monoBusy, monoTokenInput, locale, refreshMonobankState, callbacks]
  );

  const handleDisconnectMonobank = useCallback(() => {
    monobankSyncService.disconnect();
    setMonoTokenInput('');
    setMonoMeta(monobankSyncService.getState().meta);
    refreshMonobankState();
    callbacks.onError(null);
    callbacks.onNotify(
      tr(
        locale,
        'Monobank token removed. Local transactions preserved.',
        'Токен Monobank удалён. Локальные операции сохранены.',
        'Токен Monobank видалено. Локальні операції збережено.'
      )
    );
  }, [locale, refreshMonobankState, callbacks]);

  const handleSyncMonobank = useCallback(
    async (accountId?: string) => {
      if (monoBusy || monobank.syncing) return;
      setMonoBusy(true);
      callbacks.onClearStatus();
      callbacks.onError(null);
      try {
        const res = await triggerMonobankSync(accountId);
        setMonoMeta(monobankSyncService.getState().meta);
        if (res) {
          if (res.rateLimited) callbacks.onError(res.message);
          else callbacks.onNotify(res.message);
        }
      } catch (err) {
        setMonoMeta(monobankSyncService.getState().meta);
        callbacks.onError(err instanceof Error ? err.message : String(err));
      } finally {
        setMonoBusy(false);
      }
    },
    [monoBusy, monobank.syncing, triggerMonobankSync, callbacks]
  );

  const handleChangeSyncDays = useCallback((days: SyncDaysOption) => {
    setMonoMeta(monobankSyncService.setSyncDays(days));
  }, []);

  const toggleMonoAccountSelection = useCallback((externalId: string) => {
    setMonoMeta((prev) => {
      const exists = prev.selectedAccountIds.includes(externalId);
      const nextIds = exists
        ? prev.selectedAccountIds.filter((id) => id !== externalId)
        : [...prev.selectedAccountIds, externalId];
      return monobankSyncService.setSelectedAccountIds(nextIds);
    });
  }, []);

  return {
    monoMeta,
    monoBusy,
    cooldownSec,
    nextChunkSec,
    monoTokenInput,
    setMonoTokenInput,
    showMonoToken,
    setShowMonoToken,
    handleConnectMonobank,
    handleDisconnectMonobank,
    handleSyncMonobank,
    handleChangeSyncDays,
    toggleMonoAccountSelection,
  };
}

export const MonobankConnectionCard: React.FC<{ ctrl: MonobankSharedController }> = memo(({ ctrl }) => {
  const locale = useUIStore((s) => s.locale);
  const monobank = useFinanceStore((s) => s.monobank);
  const cancelMonobankSync = useFinanceStore((s) => s.cancelMonobankSync);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const syncRangeOptions = useMemo(
    () => [
      { value: '7', label: t('7 days (1 req)', '7 дней (1 запрос)', '7 днів (1 запит)') },
      { value: '30', label: t('30 days (1 req)', '30 дней (1 запрос)', '30 днів (1 запит)') },
      { value: '90', label: t('3 months (~2 min)', '3 месяца (~2 мин)', '3 місяці (~2 хв)') },
      { value: '180', label: t('6 months (~5 min)', '6 месяцев (~5 мин)', '6 місяців (~5 хв)') },
      { value: '365', label: t('1 year (~11 min)', '1 год (~11 мин)', '1 рік (~11 хв)') },
      { value: '730', label: t('2 years (~23 min)', '2 года (~23 мин)', '2 роки (~23 хв)') },
    ],
    [t]
  );

  return (
    <BentoCard accent="emerald" className="p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-ink">
          <Landmark className="w-4 h-4 text-accent-ink" />
          <span>Monobank Personal API</span>
        </div>
        <span
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
            monobank.connected
              ? 'bg-accent/20 text-accent-ink border-accent/60'
              : 'bg-inset text-muted border-line'
          }`}
        >
          {monobank.connected
            ? `${t('Connected', 'Подключён', 'Підключено')}${ctrl.monoMeta.clientName ? `: ${ctrl.monoMeta.clientName}` : ''}`
            : t('Not connected', 'Не подключён', 'Не підключено')}
        </span>
      </div>

      <p className="text-xs text-muted leading-relaxed">
        {t(
          'Get your personal X-Token at api.monobank.ua. Stored locally on this device only.',
          'Получите персональный X-Token на api.monobank.ua. Токен хранится только локально на этом устройстве и не попадает в JSON-экспорт.',
          'Отримайте персональний X-Token на api.monobank.ua. Токен зберігається лише локально на цьому пристрої.'
        )}
      </p>

      <form onSubmit={(e) => void ctrl.handleConnectMonobank(e)} className="space-y-2.5">
        <label htmlFor="monobank-token" className="block text-xs text-muted">
          X-Token
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="monobank-token"
              type={ctrl.showMonoToken ? 'text' : 'password'}
              value={ctrl.monoTokenInput}
              onChange={(e) => ctrl.setMonoTokenInput(e.target.value)}
              placeholder={
                monobank.connected && !ctrl.monoTokenInput
                  ? t(
                      'Stored in Windows DPAPI vault (paste new to replace)',
                      'Сохранено в Windows DPAPI (вставьте новый для замены)',
                      'Збережено у Windows DPAPI (вставте новий для заміни)'
                    )
                  : 'u...'
              }
              className="w-full h-10 rounded-xl bg-inset border border-line pl-8 pr-9 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
            />
            <button
              type="button"
              onClick={() => ctrl.setShowMonoToken((v) => !v)}
              aria-label={ctrl.showMonoToken ? 'Hide token' : 'Show token'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
            >
              {ctrl.showMonoToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={ctrl.monoBusy || !ctrl.monoTokenInput.trim()}
            className="h-10 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 shrink-0"
          >
            {monobank.connected
              ? t('Refresh', 'Обновить', 'Оновити')
              : t('Connect', 'Подключить', 'Підключити')}
          </button>
        </div>
      </form>

      {monobank.connected && (
        <div className="bento-inner p-3.5 space-y-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
            <SoftSelect<string>
              ariaLabel={t('Sync range', 'Период синхронизации', 'Період синхронізації')}
              value={String(ctrl.monoMeta.syncDays)}
              onChange={(val) => ctrl.handleChangeSyncDays(Number(val) as SyncDaysOption)}
              fullWidth
              menuMinWidth={210}
              options={syncRangeOptions}
            />
            <button
              type="button"
              disabled={
                ctrl.monoBusy ||
                monobank.syncing ||
                ctrl.cooldownSec > 0 ||
                ctrl.monoMeta.selectedAccountIds.length === 0
              }
              onClick={() => void ctrl.handleSyncMonobank()}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-accent/25 text-accent-ink border border-accent/60 text-xs font-semibold hover:bg-accent/35 transition-colors shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${ctrl.monoBusy || monobank.syncing ? 'animate-spin' : ''}`}
              />
              <span>
                {monobank.syncing
                  ? t('Syncing…', 'Загрузка…', 'Завантаження…')
                  : ctrl.cooldownSec > 0
                    ? `${t('Wait', 'Подождите', 'Зачекайте')} ${ctrl.cooldownSec}s`
                    : t('Sync now', 'Синхронизировать', 'Синхронізувати')}
              </span>
            </button>
          </div>

          {monobank.progress && (
            <div className="rounded-xl bg-card/70 border border-accent/50 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink truncate">
                  {monobank.progress.accountName} · {t('Chunk', 'Чанк', 'Чанк')}{' '}
                  {monobank.progress.currentChunk}/{monobank.progress.totalChunks}
                </span>
                <button
                  type="button"
                  onClick={cancelMonobankSync}
                  className="px-2 py-0.5 rounded-lg bg-danger/15 text-danger text-[11px] font-medium hover:bg-danger/25 transition-colors shrink-0"
                >
                  {t('Stop', 'Остановить', 'Зупинити')}
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted tabular-nums">
                <span>{monobank.progress.currentRangeLabel}</span>
                <span>
                  {t('New:', 'Новых:', 'Нових:')} +{monobank.progress.importedCount}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-inset overflow-hidden">
                <div
                  className="h-full rounded-full bg-accent-ink transition-all"
                  style={{
                    width: `${Math.max(
                      5,
                      Math.round(
                        (monobank.progress.currentChunk / Math.max(1, monobank.progress.totalChunks)) * 100
                      )
                    )}%`,
                  }}
                />
              </div>
              {ctrl.nextChunkSec > 0 && (
                <div className="text-[10.5px] text-muted tabular-nums">
                  {t(
                    `Next request in ${ctrl.nextChunkSec}s (Monobank API rate limit)…`,
                    `Следующий запрос через ${ctrl.nextChunkSec} сек (лимит API Monobank)…`,
                    `Наступний запит через ${ctrl.nextChunkSec} сек (ліміт API Monobank)…`
                  )}
                </div>
              )}
            </div>
          )}

          {!monobank.syncing && monobank.lastResultMsg && (
            <div className="rounded-xl bg-card/70 border border-line px-3 py-2 text-[11px] text-muted break-words">
              {monobank.lastResultMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
            <span>
              {(monobank.lastSyncAt ?? ctrl.monoMeta.lastSyncAt)
                ? `${t('Last sync:', 'Последняя синхронизация:', 'Остання синхронізація:')} ${format(
                    new Date((monobank.lastSyncAt ?? ctrl.monoMeta.lastSyncAt)!),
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
        title={t('Disconnect Monobank?', 'Отключить Monobank?', 'Відключити Monobank?')}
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
                ctrl.handleDisconnectMonobank();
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
MonobankConnectionCard.displayName = 'MonobankConnectionCard';

export const MonobankAccountsCard: React.FC<{ ctrl: MonobankSharedController }> = memo(({ ctrl }) => {
  const locale = useUIStore((s) => s.locale);
  const monobank = useFinanceStore((s) => s.monobank);
  const intlLoc = getIntlLocale(locale);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const syncLabel = t('Sync', 'Синхр.', 'Синхр.');
  const syncDisabled = ctrl.monoBusy || monobank.syncing || ctrl.cooldownSec > 0;
  const onSyncOne = useCallback(
    (id: string) => {
      void ctrl.handleSyncMonobank(id);
    },
    [ctrl]
  );

  return (
    <BentoCard className="p-5 flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium text-ink">
            {t('Monobank Accounts', 'Счета Monobank', 'Рахунки Monobank')}
          </h2>
          <p className="text-[11px] text-muted mt-0.5">
            {t(
              'Select cards to sync automatically (1 req / 60s API limit).',
              'Отметьте активные карты Monobank или синхронизируйте одну карту точечно (лимит 1 запрос / 60 сек).',
              'Позначте активні картки Monobank або синхронізуйте одну картку точково (ліміт 1 запит / 60 сек).'
            )}
          </p>
        </div>
        <span className="text-xs text-muted tabular-nums">{ctrl.monoMeta.accounts.length}</span>
      </div>

      {!monobank.connected || ctrl.monoMeta.accounts.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center py-8 px-6 bento-inner">
          <Landmark className="w-6 h-6 text-muted mb-2" strokeWidth={1.5} />
          <div className="text-xs font-medium text-ink">
            {t('Connect Monobank on the left', 'Подключите Monobank слева', 'Підключіть Monobank ліворуч')}
          </div>
          <p className="mt-1 max-w-md text-[11px] text-muted">
            {t(
              'Your cards and accounts will appear here after adding X-Token.',
              'После ввода X-Token здесь появятся ваши карты для выбора и синхронизации.',
              'Після введення X-Token тут з’являться ваші картки для вибору та синхронізації.'
            )}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-line overflow-y-auto max-h-[260px] pr-0.5">
          {ctrl.monoMeta.accounts.map((acc) => (
            <MonobankAccountRow
              key={acc.externalId}
              account={acc}
              selected={ctrl.monoMeta.selectedAccountIds.includes(acc.externalId)}
              intlLoc={intlLoc}
              syncDisabled={syncDisabled}
              syncLabel={syncLabel}
              onToggle={ctrl.toggleMonoAccountSelection}
              onSyncOne={onSyncOne}
            />
          ))}
        </div>
      )}
    </BentoCard>
  );
});
MonobankAccountsCard.displayName = 'MonobankAccountsCard';
