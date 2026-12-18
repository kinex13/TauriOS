import React, { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import {
  Building2,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  Plus,
  RefreshCw,
  Trash2,
  Unplug,
} from 'lucide-react';
import { useIntegrations, usePreferences, useWorkspace } from '../../../app/LifeOSContext';
import { getIntlLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SoftModal } from '../../../components/ui/SoftModal';
import { SoftSelect } from '../../../components/ui/SoftSelect';
import { accountRepository } from '../../../repositories/AccountRepository';
import {
  BANK_QUICK_TEMPLATES,
  BankQuickTemplate,
  CustomBankEntry,
  CustomBankMode,
  customBanksService,
} from '../../../services/banking/CustomBanksService';
import {
  monobankSyncService,
  SyncDaysOption,
} from '../../../services/banking/MonobankSyncService';
import { privatBankSyncService } from '../../../services/banking/PrivatBankSyncService';

interface BankingSettingsProps {
  disabled: boolean;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string | null) => void;
  onClearStatus: () => void;
  onCustomBanksCountChange?: (count: number) => void;
}

export const BankingSettings: React.FC<BankingSettingsProps> = ({
  disabled,
  runAction,
  onNotify,
  onError,
  onClearStatus,
  onCustomBanksCountChange,
}) => {
  const { locale } = usePreferences();
  const {
    monobank,
    refreshMonobankState,
    cancelMonobankSync,
    triggerMonobankSync,
    privatbank,
    refreshPrivatBankState,
    cancelPrivatBankSync,
    triggerPrivatBankSync,
  } = useIntegrations();
  const { bumpRevision } = useWorkspace();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);

  // Monobank state
  const [monoTokenInput, setMonoTokenInput] = useState(() => monobankSyncService.getToken());
  const [showMonoToken, setShowMonoToken] = useState(false);
  const [monoMeta, setMonoMeta] = useState(() => monobankSyncService.getState().meta);
  const [monoBusy, setMonoBusy] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // PrivatBank state
  const [pbTokenInput, setPbTokenInput] = useState(() => privatBankSyncService.getToken());
  const [pbIbanInput, setPbIbanInput] = useState(() => privatBankSyncService.getState().meta.optionalIban);
  const [showPbToken, setShowPbToken] = useState(false);
  const [pbMeta, setPbMeta] = useState(() => privatBankSyncService.getState().meta);
  const [pbBusy, setPbBusy] = useState(false);

  // Custom / Other banks state
  const [customBanks, setCustomBanks] = useState<CustomBankEntry[]>(() => customBanksService.list());
  const [showAddBankModal, setShowAddBankModal] = useState(false);
  const [newBankName, setNewBankName] = useState('');
  const [newBankMode, setNewBankMode] = useState<CustomBankMode>('manual');
  const [newBankCurrency, setNewBankCurrency] = useState('UAH');
  const [newBankUrl, setNewBankUrl] = useState('');
  const [newBankHeader, setNewBankHeader] = useState('Authorization');
  const [newBankToken, setNewBankToken] = useState('');
  const [newBankCreateWallet, setNewBankCreateWallet] = useState(true);
  const [pingingBankId, setPingingBankId] = useState<string | null>(null);
  const [deleteBankTarget, setDeleteBankTarget] = useState<{ id: string; name: string } | null>(null);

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

  // Monobank handlers
  const handleConnectMonobank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (monoBusy) return;
    setMonoBusy(true);
    onClearStatus();
    onError(null);
    try {
      const nextMeta = await monobankSyncService.saveTokenAndConnect(monoTokenInput);
      setMonoMeta(nextMeta);
      refreshMonobankState();
      onNotify(
        `${t('Monobank connected:', 'Monobank подключён:', 'Monobank підключено:')} ${nextMeta.clientName} (${nextMeta.accounts.length})`
      );
    } catch (err) {
      setMonoMeta(monobankSyncService.getState().meta);
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setMonoBusy(false);
    }
  };

  const handleDisconnectMonobank = () => {
    monobankSyncService.disconnect();
    setMonoTokenInput('');
    setMonoMeta(monobankSyncService.getState().meta);
    refreshMonobankState();
    onError(null);
    onNotify(
      t(
        'Monobank token removed. Local transactions preserved.',
        'Токен Monobank удалён. Локальные операции сохранены.',
        'Токен Monobank видалено. Локальні операції збережено.'
      )
    );
  };

  const handleSyncMonobank = async (accountId?: string) => {
    if (monoBusy || monobank.syncing) return;
    setMonoBusy(true);
    onClearStatus();
    onError(null);
    try {
      const res = await triggerMonobankSync(accountId);
      setMonoMeta(monobankSyncService.getState().meta);
      if (res) {
        if (res.rateLimited) onError(res.message);
        else onNotify(res.message);
      }
    } catch (err) {
      setMonoMeta(monobankSyncService.getState().meta);
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setMonoBusy(false);
    }
  };

  const toggleMonoAccountSelection = (externalId: string) => {
    const exists = monoMeta.selectedAccountIds.includes(externalId);
    const nextIds = exists
      ? monoMeta.selectedAccountIds.filter((id) => id !== externalId)
      : [...monoMeta.selectedAccountIds, externalId];
    setMonoMeta(monobankSyncService.setSelectedAccountIds(nextIds));
  };

  // PrivatBank handlers
  const handleConnectPrivatBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pbBusy) return;
    setPbBusy(true);
    onClearStatus();
    onError(null);
    try {
      const nextMeta = await privatBankSyncService.saveTokenAndConnect(pbTokenInput, pbIbanInput);
      setPbMeta(nextMeta);
      refreshPrivatBankState();
      onNotify(
        `${t('PrivatBank connected:', 'PrivatBank подключён:', 'PrivatBank підключено:')} ${nextMeta.clientName} (${nextMeta.accounts.length})`
      );
    } catch (err) {
      setPbMeta(privatBankSyncService.getState().meta);
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setPbBusy(false);
    }
  };

  const handleDisconnectPrivatBank = () => {
    privatBankSyncService.disconnect();
    setPbTokenInput('');
    setPbIbanInput('');
    setPbMeta(privatBankSyncService.getState().meta);
    refreshPrivatBankState();
    onError(null);
    onNotify(
      t(
        'PrivatBank token removed. Local transactions preserved.',
        'Токен PrivatBank удалён. Локальные операции сохранены.',
        'Токен PrivatBank видалено. Локальні операції збережено.'
      )
    );
  };

  const handleSyncPrivatBank = async (iban?: string) => {
    if (pbBusy || privatbank.syncing) return;
    setPbBusy(true);
    onClearStatus();
    onError(null);
    try {
      const res = await triggerPrivatBankSync(iban);
      setPbMeta(privatBankSyncService.getState().meta);
      if (res) onNotify(res.message);
    } catch (err) {
      setPbMeta(privatBankSyncService.getState().meta);
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setPbBusy(false);
    }
  };

  const togglePbAccountSelection = (externalId: string) => {
    const exists = pbMeta.selectedAccountIds.includes(externalId);
    const nextIds = exists
      ? pbMeta.selectedAccountIds.filter((id) => id !== externalId)
      : [...pbMeta.selectedAccountIds, externalId];
    setPbMeta(privatBankSyncService.setSelectedAccountIds(nextIds));
  };

  // Custom / Other banks handlers
  const openAddBankWithTemplate = (tpl?: BankQuickTemplate) => {
    setNewBankName(tpl?.name ?? '');
    setNewBankMode(tpl?.mode ?? 'manual');
    setNewBankCurrency(tpl?.currency ?? 'UAH');
    setNewBankUrl(tpl?.apiUrl ?? '');
    setNewBankHeader(tpl?.authHeader ?? 'Authorization');
    setNewBankToken('');
    setNewBankCreateWallet(true);
    setShowAddBankModal(true);
  };

  const handleCreateCustomBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBankName.trim()) return;
    onError(null);
    const entry = customBanksService.add({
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
        onError(err instanceof Error ? err.message : String(err));
      }
    }

    setShowAddBankModal(false);
    onNotify(`${t('Bank added:', 'Банк добавлен:', 'Банк додано:')} ${entry.name}`);
  };

  const handleTestCustomBank = async (entry: CustomBankEntry) => {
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
  };

  const handleCreateWalletForBank = async (entry: CustomBankEntry) => {
    await runAction(async () => {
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
      onNotify(`${t('Account created:', 'Счёт создан:', 'Рахунок створено:')} ${entry.name} (${entry.currency})`);
    });
  };

  const handleConfirmDeleteBank = () => {
    if (!deleteBankTarget) return;
    const next = customBanksService.remove(deleteBankTarget.id);
    setCustomBanks(next);
    onCustomBanksCountChange?.(next.length);
    setDeleteBankTarget(null);
    onNotify(t('Deleted.', 'Удалено.', 'Видалено.'));
  };

  const syncRangeOptions = [
    { value: '7', label: t('7 days (1 req)', '7 дней (1 запрос)', '7 днів (1 запит)') },
    { value: '30', label: t('30 days (1 req)', '30 дней (1 запрос)', '30 днів (1 запит)') },
    { value: '90', label: t('3 months (~2 min)', '3 месяца (~2 мин)', '3 місяці (~2 хв)') },
    { value: '180', label: t('6 months (~5 min)', '6 месяцев (~5 мин)', '6 місяців (~5 хв)') },
    { value: '365', label: t('1 year (~11 min)', '1 год (~11 мин)', '1 рік (~11 хв)') },
    { value: '730', label: t('2 years (~23 min)', '2 года (~23 мин)', '2 роки (~23 хв)') },
  ];

  const pbRangeOptions = [
    { value: '7', label: t('7 days', '7 дней', '7 днів') },
    { value: '30', label: t('30 days', '30 дней', '30 днів') },
    { value: '90', label: t('3 months', '3 месяца', '3 місяці') },
    { value: '180', label: t('6 months', '6 месяцев', '6 місяців') },
    { value: '365', label: t('1 year', '1 год', '1 рік') },
  ];

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: API Connections & Other Banks */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {/* Monobank Personal API */}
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
                  ? `${t('Connected', 'Подключён', 'Підключено')}${monoMeta.clientName ? `: ${monoMeta.clientName}` : ''}`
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

            <form onSubmit={handleConnectMonobank} className="space-y-2.5">
              <label htmlFor="monobank-token" className="block text-xs text-muted">
                X-Token
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="monobank-token"
                    type={showMonoToken ? 'text' : 'password'}
                    value={monoTokenInput}
                    onChange={(e) => setMonoTokenInput(e.target.value)}
                    placeholder="u..."
                    className="w-full h-10 rounded-xl bg-inset border border-line pl-8 pr-9 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMonoToken((v) => !v)}
                    aria-label={showMonoToken ? 'Hide token' : 'Show token'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  >
                    {showMonoToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={monoBusy || !monoTokenInput.trim()}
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
                    value={String(monoMeta.syncDays)}
                    onChange={(val) => {
                      const days = Number(val) as SyncDaysOption;
                      setMonoMeta(monobankSyncService.setSyncDays(days));
                    }}
                    fullWidth
                    menuMinWidth={210}
                    options={syncRangeOptions}
                  />
                  <button
                    type="button"
                    disabled={monoBusy || monobank.syncing || cooldownSec > 0 || monoMeta.selectedAccountIds.length === 0}
                    onClick={() => void handleSyncMonobank()}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-accent/25 text-accent-ink border border-accent/60 text-xs font-semibold hover:bg-accent/35 transition-colors shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${monoBusy || monobank.syncing ? 'animate-spin' : ''}`} />
                    <span>
                      {monobank.syncing
                        ? t('Syncing…', 'Загрузка…', 'Завантаження…')
                        : cooldownSec > 0
                        ? `${t('Wait', 'Подождите', 'Зачекайте')} ${cooldownSec}s`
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
                              (monobank.progress.currentChunk / Math.max(1, monobank.progress.totalChunks)) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                    {nextChunkSec > 0 && (
                      <div className="text-[10.5px] text-muted tabular-nums">
                        {t(
                          `Next request in ${nextChunkSec}s (Monobank API rate limit)…`,
                          `Следующий запрос через ${nextChunkSec} сек (лимит API Monobank)…`,
                          `Наступний запит через ${nextChunkSec} сек (ліміт API Monobank)…`
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <span>
                    {monoMeta.lastSyncAt
                      ? `${t('Last sync:', 'Последняя синхронизация:', 'Остання синхронізація:')} ${format(
                          new Date(monoMeta.lastSyncAt),
                          'dd.MM · HH:mm'
                        )}`
                      : t('Not synced yet', 'Ещё не синхронизировано', 'Ще не синхронізовано')}
                  </span>
                  <button
                    type="button"
                    onClick={handleDisconnectMonobank}
                    className="inline-flex items-center gap-1 text-danger hover:underline"
                  >
                    <Unplug className="w-3 h-3" />
                    {t('Disconnect', 'Отключить', 'Відключити')}
                  </button>
                </div>
              </div>
            )}
          </BentoCard>

          {/* PrivateBank - Private personal API */}
          <BentoCard className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium text-ink">
                <Landmark className="w-4 h-4 text-accent-ink" />
                <span>PrivateBank - Private personal API</span>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                  privatbank.connected
                    ? 'bg-accent/20 text-accent-ink border-accent/60'
                    : 'bg-inset text-muted border-line'
                }`}
              >
                {privatbank.connected
                  ? `${t('Connected', 'Подключён', 'Підключено')}${pbMeta.clientName ? `: ${pbMeta.clientName}` : ''}`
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

            <form onSubmit={handleConnectPrivatBank} className="space-y-2.5">
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="privatbank-token"
                    type={showPbToken ? 'text' : 'password'}
                    value={pbTokenInput}
                    onChange={(e) => setPbTokenInput(e.target.value)}
                    placeholder={t('PrivatBank API Token…', 'Токен PrivatBank API…', 'Токен PrivatBank API…')}
                    className="w-full h-10 rounded-xl bg-inset border border-line pl-8 pr-9 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPbToken((v) => !v)}
                    aria-label={showPbToken ? 'Hide token' : 'Show token'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  >
                    {showPbToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={pbBusy || !pbTokenInput.trim()}
                  className="h-10 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 shrink-0"
                >
                  {privatbank.connected
                    ? t('Refresh', 'Обновить', 'Оновити')
                    : t('Connect', 'Подключить', 'Підключити')}
                </button>
              </div>

              <input
                type="text"
                value={pbIbanInput}
                onChange={(e) => setPbIbanInput(e.target.value)}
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
                    value={String(pbMeta.syncDays)}
                    onChange={(val) => {
                      const days = Number(val) as SyncDaysOption;
                      setPbMeta(privatBankSyncService.setSyncDays(days));
                    }}
                    fullWidth
                    menuMinWidth={190}
                    options={pbRangeOptions}
                  />
                  <button
                    type="button"
                    disabled={pbBusy || privatbank.syncing || pbMeta.selectedAccountIds.length === 0}
                    onClick={() => void handleSyncPrivatBank()}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-accent/25 text-accent-ink border border-accent/60 text-xs font-semibold hover:bg-accent/35 transition-colors shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${pbBusy || privatbank.syncing ? 'animate-spin' : ''}`} />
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
                        {privatbank.progress.accountName} · {privatbank.progress.currentChunk}/{privatbank.progress.totalChunks}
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

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <span>
                    {pbMeta.lastSyncAt
                      ? `${t('Last sync:', 'Последняя синхронизация:', 'Остання синхронізація:')} ${format(
                          new Date(pbMeta.lastSyncAt),
                          'dd.MM · HH:mm'
                        )}`
                      : t('Not synced yet', 'Ещё не синхронизировано', 'Ще не синхронізовано')}
                  </span>
                  <button
                    type="button"
                    onClick={handleDisconnectPrivatBank}
                    className="inline-flex items-center gap-1 text-danger hover:underline"
                  >
                    <Unplug className="w-3 h-3" />
                    {t('Disconnect', 'Отключить', 'Відключити')}
                  </button>
                </div>
              </div>
            )}
          </BentoCard>

          {/* Other Banks */}
          <BentoCard className="p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium text-ink">
                <Building2 className="w-4 h-4 text-info" />
                <span>{t('Other Banks', 'Другие банки', 'Інші банки')}</span>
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
                  className="px-2.5 py-1 rounded-full bg-inset border border-line text-[11px] text-muted hover:text-ink hover:border-accent-ink/50 transition-colors"
                >
                  + {tpl.name}
                </button>
              ))}
            </div>

            {customBanks.length === 0 ? (
              <p className="text-xs text-muted py-2">
                {t(
                  'Add any external bank (REST API or CSV/XLSX wallet) to track alongside Monobank and PrivatBank.',
                  'Добавьте любой другой банк (через REST API или для выписок CSV/XLSX и ручного учёта).',
                  'Додайте будь-який інший банк (через REST API або для виписок CSV/XLSX і ручного обліку).'
                )}
              </p>
            ) : (
              <div className="divide-y divide-line">
                {customBanks.map((bank) => (
                  <div key={bank.id} className="bento-row px-2 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-ink truncate">{bank.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-inset border border-line/70 text-[10px] text-muted">
                          {bank.currency}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-inset border border-line/70 text-[10px] text-muted">
                          {bank.mode === 'rest_api' ? 'API' : t('Manual / CSV', 'Вручную / CSV', 'Вручну / CSV')}
                        </span>
                      </div>
                      {bank.lastStatus && (
                        <div className="text-[10.5px] text-muted mt-0.5">{bank.lastStatus}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {bank.mode === 'rest_api' && bank.apiUrl && (
                        <button
                          type="button"
                          disabled={pingingBankId === bank.id}
                          onClick={() => void handleTestCustomBank(bank)}
                          className="px-2 py-1 rounded-lg bg-inset border border-line text-[11px] text-ink hover:border-accent-ink/50"
                        >
                          {pingingBankId === bank.id
                            ? '…'
                            : t('Test API', 'Проверить', 'Перевірити')}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => void handleCreateWalletForBank(bank)}
                        title={t('Create account in Banking', 'Создать счёт в Финансах', 'Створити рахунок у Фінансах')}
                        className="px-2 py-1 rounded-lg bg-inset border border-line text-[11px] text-ink hover:border-accent-ink/50"
                      >
                        + {t('Account', 'Счёт', 'Рахунок')}
                      </button>
                      <button
                        type="button"
                        aria-label={`${t('Delete', 'Удалить', 'Видалити')} ${bank.name}`}
                        onClick={() => setDeleteBankTarget({ id: bank.id, name: bank.name })}
                        className="p-1 text-muted hover:text-danger"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </BentoCard>

          <BentoCard className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-ink">
                <Cloud className="w-4 h-4 text-accent-ink" />
                <span>{t('Cloud Sync', 'Облачная синхронизация', 'Хмарна синхронізація')}</span>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-inset border border-line text-muted">
                Roadmap
              </span>
            </div>
            <p className="text-[11px] text-muted leading-relaxed">
              {t(
                'SQLite is cloud-ready (UUID v4, soft deletes, sync_status). Automatic multi-device sync is planned next.',
                'База SQLite уже готова к облаку (UUID v4, мягкое удаление, sync_status). Автоматическая синхронизация появится позже.',
                'База SQLite вже готова до хмари (UUID v4, м’яке видалення, sync_status). Автоматична синхронізація з’явиться пізніше.'
              )}
            </p>
          </BentoCard>
        </div>

        {/* RIGHT COLUMN: Monobank Active Accounts + PrivatBank Active Accounts */}
        <div className="lg:col-span-7 flex flex-col gap-4">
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
              <span className="text-xs text-muted tabular-nums">{monoMeta.accounts.length}</span>
            </div>

            {!monobank.connected || monoMeta.accounts.length === 0 ? (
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
                {monoMeta.accounts.map((acc) => {
                  const selected = monoMeta.selectedAccountIds.includes(acc.externalId);
                  return (
                    <div
                      key={acc.externalId}
                      className="bento-row px-3 py-2.5 flex items-center justify-between gap-3"
                    >
                      <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleMonoAccountSelection(acc.externalId)}
                          className="w-4 h-4 rounded accent-emerald-500 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink truncate">{acc.name}</div>
                          <div className="text-[11px] text-muted truncate">
                            {acc.currency}
                            {acc.iban ? ` · ${acc.iban.slice(0, 12)}…` : ''}
                          </div>
                        </div>
                      </label>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right tabular-nums text-xs font-semibold text-ink">
                          {acc.balance.toLocaleString(intlLoc, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          <span className="text-[10.5px] font-normal text-muted">{acc.currency}</span>
                        </div>
                        <button
                          type="button"
                          disabled={monoBusy || monobank.syncing || cooldownSec > 0}
                          onClick={() => void handleSyncMonobank(acc.externalId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-inset border border-line text-[11px] font-medium text-ink hover:border-accent-ink/50 transition-colors"
                        >
                          <RefreshCw className="w-3 h-3" />
                          {t('Sync', 'Синхр.', 'Синхр.')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </BentoCard>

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
              <span className="text-xs text-muted tabular-nums">{pbMeta.accounts.length}</span>
            </div>

            {!privatbank.connected || pbMeta.accounts.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center py-8 px-6 bento-inner">
                <Landmark className="w-6 h-6 text-muted mb-2" strokeWidth={1.5} />
                <div className="text-xs font-medium text-ink">
                  {t('Connect PrivatBank on the left', 'Подключите PrivatBank слева', 'Підключіть PrivatBank ліворуч')}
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
                {pbMeta.accounts.map((acc) => {
                  const selected = pbMeta.selectedAccountIds.includes(acc.externalId);
                  return (
                    <div
                      key={acc.externalId}
                      className="bento-row px-3 py-2.5 flex items-center justify-between gap-3"
                    >
                      <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => togglePbAccountSelection(acc.externalId)}
                          className="w-4 h-4 rounded accent-emerald-500 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink truncate">{acc.name}</div>
                          <div className="text-[11px] text-muted truncate font-mono">
                            {acc.currency}
                            {acc.iban ? ` · ${acc.iban}` : ''}
                          </div>
                        </div>
                      </label>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right tabular-nums text-xs font-semibold text-ink">
                          {acc.balance.toLocaleString(intlLoc, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          <span className="text-[10.5px] font-normal text-muted">{acc.currency}</span>
                        </div>
                        <button
                          type="button"
                          disabled={pbBusy || privatbank.syncing}
                          onClick={() => void handleSyncPrivatBank(acc.externalId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-inset border border-line text-[11px] font-medium text-ink hover:border-accent-ink/50 transition-colors"
                        >
                          <RefreshCw className="w-3 h-3" />
                          {t('Sync', 'Синхр.', 'Синхр.')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </BentoCard>
        </div>
      </div>

      {/* Add Other Bank Modal */}
      <SoftModal
        open={showAddBankModal}
        onClose={() => setShowAddBankModal(false)}
        title={t('Add Bank', 'Добавить банк', 'Додати банк')}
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
              autoFocus
              value={newBankName}
              onChange={(e) => setNewBankName(e.target.value)}
              placeholder={t('e.g. PUMB, Sense Bank, Revolut', 'Например: ПУМБ, Sense Bank', 'Наприклад: ПУМБ, Sense Bank')}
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
                  { value: 'manual', label: t('Manual / CSV / XLSX', 'Вручную / CSV / XLSX', 'Вручну / CSV / XLSX') },
                  { value: 'rest_api', label: 'REST API (HTTPS)' },
                ]}
              />
            </div>
            <div>
              <label className="block text-xs text-muted mb-1">
                {t('Currency', 'Валюта', 'Валюта')}
              </label>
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
              className="w-4 h-4 rounded accent-emerald-500 cursor-pointer"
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
        title={deleteBankTarget ? `${t('Delete', 'Удалить', 'Видалити')} “${deleteBankTarget.name}”?` : ''}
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
            {t('Delete', 'Удалить', 'Видалити')}
          </button>
        </div>
      </SoftModal>
    </>
  );
};
