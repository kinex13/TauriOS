import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import {
  Keyboard,
  Landmark,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Tag,
  User,
  X,
} from 'lucide-react';
import { useIntegrations, usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { tr } from '../../app/i18n';
import { SoftModal } from '../../components/ui/SoftModal';
import { accountRepository } from '../../repositories/AccountRepository';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { ruleRepository } from '../../repositories/RuleRepository';
import { analyticsService } from '../../services/AnalyticsService';
import { backupService } from '../../services/BackupService';
import { budgetService, MonthlyBudgetConfig } from '../../services/BudgetService';
import { currencyService } from '../../services/CurrencyService';
import { customBanksService } from '../../services/banking/CustomBanksService';
import { MonthlySummary } from '../../types/analytics';
import { AccountWithBalance, CategorizationRule, Category } from '../../types/finance';
import { MonthlyBudgetModal } from '../finance/MonthlyBudgetModal';
import { useSyncStore } from '../../stores';
import { BackupSettings } from './components/BackupSettings';
import { BankingSettings } from './components/BankingSettings';
import { CategoriesSettings } from './components/CategoriesSettings';
import { GeneralSettings } from './components/GeneralSettings';
import { GoogleDriveSettings } from './components/GoogleDriveSettings';
import { HotkeysSettings } from './components/HotkeysSettings';
import { MessengerSettings } from './components/MessengerSettings';
import { RulesSettings } from './components/RulesSettings';

const StatementImportModal = lazy(() =>
  import('../finance/StatementImportModal').then((m) => ({ default: m.StatementImportModal }))
);

type SettingsTab = 'profile' | 'banks' | 'sync' | 'categories' | 'hotkeys';

export const SettingsPage: React.FC = () => {
  const { locale, displayCurrency, fxRates } = usePreferences();
  const { monobank, privatbank, messengersState } = useIntegrations();
  const { pendingIntent, consumeIntent, bumpRevision, revision } = useWorkspace();
  const googleConnected = useSyncStore((s) => Boolean(s.googleAccount?.connected));
  const driveSyncing = useSyncStore((s) => s.status === 'syncing');

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [rules, setRules] = useState<CategorizationRule[]>([]);
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [budgetConfig, setBudgetConfig] = useState<MonthlyBudgetConfig>({
    defaultLimit: null,
    monthOverrides: {},
  });
  const [customBanksCount, setCustomBanksCount] = useState(() => customBanksService.list().length);
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [dbPath, setDbPath] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const actionRunning = useRef(false);
  const requestVersion = useRef(0);
  const mounted = useRef(false);

  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const disabled = busy || (!hasLoadedOnce && loading) || loadError !== null;

  useEffect(() => {
    setStatusMsg(null);
    setActionError(null);
  }, [activeTab]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestVersion.current += 1;
    };
  }, []);

  useEffect(() => {
    if (pendingIntent === 'open-monobank-settings' || pendingIntent === 'open-banks-settings') {
      setActiveTab('banks');
      consumeIntent();
    } else if (pendingIntent === 'open-sync-settings') {
      setActiveTab('sync');
      consumeIntent();
    }
  }, [pendingIntent, consumeIntent]);

  const loadAll = useCallback(async () => {
    const request = ++requestVersion.current;
    setLoading(true);
    setLoadError(null);
    try {
      const currentMonth = format(new Date(), 'yyyy-MM');
      const [cats, accs, rls, path, monthly, cfg] = await Promise.all([
        categoryRepository.findAllActive('type ASC, name ASC'),
        accountRepository.findAllWithBalances(),
        ruleRepository.findAllOrdered(),
        backupService.getDatabasePath(),
        analyticsService.getMonthlySummary(currentMonth, 'UAH', locale),
        budgetService.getConfig(),
      ]);
      if (!mounted.current || request !== requestVersion.current) return;
      setCategories(cats);
      setAccounts(accs);
      setRules(rls);
      setDbPath(path);
      setSummary(monthly);
      setBudgetConfig(cfg);
      setHasLoadedOnce(true);
    } catch (error) {
      if (mounted.current && request === requestVersion.current) {
        setLoadError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (mounted.current && request === requestVersion.current) setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, revision]);

  const notify = useCallback((msg: string) => {
    if (mounted.current) setStatusMsg(msg);
  }, []);

  const clearStatus = useCallback(() => {
    if (mounted.current) setStatusMsg(null);
  }, []);

  const handleError = useCallback((msg: string | null) => {
    if (mounted.current) setActionError(msg);
  }, []);

  const runAction = useCallback(async (action: () => Promise<void>) => {
    if (actionRunning.current) return;
    actionRunning.current = true;
    setBusy(true);
    setStatusMsg(null);
    setActionError(null);
    try {
      await action();
    } catch (error) {
      if (mounted.current) {
        setActionError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      actionRunning.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  const spentByCategoryId = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of summary?.byCategory ?? []) {
      if (row.categoryId) map.set(row.categoryId, row.amount);
    }
    return map;
  }, [summary]);

  const rulesCountByCategoryId = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rules) {
      map.set(r.category_id, (map.get(r.category_id) ?? 0) + 1);
    }
    return map;
  }, [rules]);

  const currentMonth = format(new Date(), 'yyyy-MM');

  const effectiveBudgetPreview = useMemo(() => {
    const categorySumUah = categories
      .filter((c) => c.type === 'expense' && (c.monthly_limit ?? 0) > 0)
      .reduce((sum, c) => sum + (c.monthly_limit ?? 0), 0);
    const resolved = budgetService.resolveEffectiveLimit(
      budgetConfig,
      currentMonth,
      displayCurrency,
      categorySumUah
    );
    const spentInDisplay = currencyService.convert(
      summary?.totalExpense ?? 0,
      'UAH',
      displayCurrency
    );
    return {
      ...resolved,
      spentInDisplay,
    };
  }, [budgetConfig, categories, currentMonth, displayCurrency, summary, fxRates]);

  const connectedBanksCount =
    (monobank.connected ? 1 : 0) + (privatbank.connected ? 1 : 0) + customBanksCount;
  const enabledMessengersCount = Object.values(messengersState.channels).filter((ch) => ch.enabled).length;
  const connectedSyncCount = enabledMessengersCount + (googleConnected && !messengersState.channels.gmail.enabled ? 1 : 0);

  const tabs: { id: SettingsTab; icon: typeof User; label: string; badge?: string }[] = [
    { id: 'profile', icon: User, label: t('Profile & Appearance', 'Профиль и фон', 'Профіль і фон') },
    {
      id: 'banks',
      icon: Landmark,
      label: t('Banks', 'Банки', 'Банки'),
      badge: connectedBanksCount > 0 ? String(connectedBanksCount) : undefined,
    },
    {
      id: 'sync',
      icon: RefreshCw,
      label: t('Sync & Cloud', 'Синхронизация', 'Синхронізація'),
      badge: connectedSyncCount > 0 ? String(connectedSyncCount) : undefined,
    },
    {
      id: 'categories',
      icon: Tag,
      label: t('Categories & Rules', 'Категории и правила', 'Категорії та правила'),
      badge: `${categories.length}`,
    },
    {
      id: 'hotkeys',
      icon: Keyboard,
      label: t('Shortcuts', 'Горячие клавиши', 'Гарячі клавіші'),
    },
  ];

  const syncingBanks = monobank.syncing || privatbank.syncing;

  return (
    <div className="space-y-4">
      {/* Compact segmented navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={t('Settings sections', 'Разделы настроек', 'Розділи налаштувань')}
          className="glass-bar inline-flex flex-wrap items-center gap-1 rounded-2xl border p-1"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                  active
                    ? 'bg-ink text-canvas shadow-sm'
                    : 'text-muted hover:text-ink hover:bg-inset/70'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                      active ? 'bg-canvas/20 text-canvas' : 'bg-accent/25 text-accent-ink'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {(loading || busy || syncingBanks || driveSyncing) && (
          <p role="status" className="flex items-center gap-2 text-xs text-muted">
            <LoaderCircle size={14} className="animate-spin" />
            {loading
              ? t('Loading…', 'Загрузка…', 'Завантаження…')
              : driveSyncing
              ? t('Syncing Drive…', 'Синхронизация Drive…', 'Синхронізація Drive…')
              : syncingBanks
              ? t('Syncing bank…', 'Синхронизация банка…', 'Синхронізація банку…')
              : t('Saving…', 'Сохранение…', 'Збереження…')}
          </p>
        )}
      </div>

      {statusMsg && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl bg-accent/20 border border-accent/60 text-accent-ink text-xs font-medium flex items-center justify-between gap-2 break-words"
        >
          <span>{statusMsg}</span>
          <button type="button" onClick={clearStatus} className="shrink-0 opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger flex items-center justify-between gap-2 break-words"
        >
          <span>{actionError}</span>
          <button type="button" onClick={() => handleError(null)} className="shrink-0 opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {loadError && (
        <div role="alert" className="rounded-xl border border-danger/40 p-4 space-y-3">
          <p className="text-sm text-ink">
            {t('Could not load settings.', 'Не удалось загрузить настройки.', 'Не вдалося завантажити налаштування.')}
          </p>
          <p className="text-xs text-muted break-words">{loadError}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs"
          >
            <RotateCcw size={14} />
            {t('Retry', 'Повторить', 'Повторити')}
          </button>
        </div>
      )}

      {activeTab === 'profile' && (
        <GeneralSettings
          onNotify={notify}
          onError={(msg) => handleError(msg)}
          backupSlot={
            <BackupSettings
              dbPath={dbPath}
              hasAccounts={accounts.length > 0}
              disabled={disabled}
              runAction={runAction}
              onOpenImport={() => setShowImport(true)}
              onOpenCloudSync={() => setActiveTab('sync')}
              onNotify={notify}
              onError={handleError}
            />
          }
        />
      )}

      {activeTab === 'banks' && (
        <BankingSettings
          disabled={disabled}
          runAction={runAction}
          onNotify={notify}
          onError={handleError}
          onClearStatus={clearStatus}
          onCustomBanksCountChange={setCustomBanksCount}
        />
      )}

      {activeTab === 'sync' && (
        <div className="space-y-4">
          <GoogleDriveSettings
            onNotify={notify}
            onError={handleError}
            onClearStatus={clearStatus}
          />
          <MessengerSettings
            onNotify={notify}
            onError={handleError}
            onClearStatus={clearStatus}
          />
        </div>
      )}

      {activeTab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <CategoriesSettings
            categories={categories}
            spentByCategoryId={spentByCategoryId}
            rulesCountByCategoryId={rulesCountByCategoryId}
            effectiveBudgetPreview={effectiveBudgetPreview}
            loading={loading}
            loadError={loadError}
            busy={busy}
            disabled={disabled}
            runAction={runAction}
            onOpenBudgetModal={() => setShowBudgetModal(true)}
            onNotify={notify}
          />
          <RulesSettings
            categories={categories}
            rules={rules}
            loading={loading}
            loadError={loadError}
            busy={busy}
            disabled={disabled}
            runAction={runAction}
            onNotify={notify}
          />
        </div>
      )}

      {activeTab === 'hotkeys' && <HotkeysSettings onNotify={notify} />}

      <MonthlyBudgetModal
        open={showBudgetModal}
        month={currentMonth}
        onClose={() => setShowBudgetModal(false)}
        onSaved={loadAll}
      />

      {showImport && (
        <Suspense
          fallback={
            <SoftModal open onClose={() => setShowImport(false)} maxWidthClass="max-w-sm">
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted">
                <LoaderCircle className="w-4 h-4 animate-spin" />
                {t('Loading statement importer…', 'Загрузка импорта…', 'Завантаження імпорту…')}
              </div>
            </SoftModal>
          }
        >
          <StatementImportModal
            accounts={accounts}
            categories={categories}
            onClose={() => setShowImport(false)}
            onImported={async () => {
              await loadAll();
              bumpRevision();
              notify(t('Statement imported.', 'Выписка импортирована.', 'Виписку імпортовано.'));
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
