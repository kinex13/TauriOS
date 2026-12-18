import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { format } from 'date-fns';
import { isTauriRuntime } from '../db/client';
import { noteRepository } from '../repositories/NoteRepository';
import { reminderRepository } from '../repositories/ReminderRepository';
import { taskRepository } from '../repositories/TaskRepository';
import { currencyService, FxRatesSnapshot } from '../services/CurrencyService';
import {
  MonobankSyncProgress,
  monobankSyncService,
  SyncDaysOption,
} from '../services/banking/MonobankSyncService';
import {
  PrivatBankSyncProgress,
  privatBankSyncService,
} from '../services/banking/PrivatBankSyncService';
import {
  MessengerChannel,
  MessengerSyncState,
  messengerSyncService,
} from '../services/messaging/MessengerSyncService';
import { TransactionWithMeta } from '../types/finance';
import {
  applyBackdropCssTokens,
  BackdropSettings,
  loadBackdropSettings,
  saveBackdropSettings,
} from './backdrop';
import {
  DEFAULT_HOTKEYS,
  HotkeyActionId,
  HotkeyConfig,
  loadHotkeys,
  saveHotkeys,
} from './hotkeys';
import { loadStoredLocale, tr } from './i18n';
import { Locale, NavSection } from './navigation';

export interface LiveSnapshot {
  todayTasksTotal: number;
  todayTasksDone: number;
  upcomingRemindersCount: number;
  notesCount: number;
}

export interface MonobankContextState {
  connected: boolean;
  clientName: string | null;
  lastSyncAt: string | null;
  syncing: boolean;
  cooldownUntil: number;
  lastResultMsg: string | null;
  progress: MonobankSyncProgress | null;
}

export interface PrivatBankContextState {
  connected: boolean;
  clientName: string | null;
  lastSyncAt: string | null;
  syncing: boolean;
  lastResultMsg: string | null;
  progress: PrivatBankSyncProgress | null;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export type PendingIntent =
  | 'add-expense'
  | 'open-monobank-settings'
  | 'open-banks-settings'
  | 'open-sync-settings'
  | null;

const DISPLAY_CURRENCY_KEY = 'lifeos_display_currency';

export interface PreferencesContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  userName: string;
  setUserName: (name: string) => void;
  theme: 'light' | 'dark';
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  backdrop: BackdropSettings;
  setBackdrop: (next: BackdropSettings) => void;
  updateBackdrop: (patch: Partial<BackdropSettings>) => void;
  displayCurrency: string;
  setDisplayCurrency: (currency: string) => void;
  fxRates: FxRatesSnapshot;
  fxLoading: boolean;
  refreshFxRates: () => Promise<FxRatesSnapshot>;
  hotkeys: HotkeyConfig;
  setHotkeysEnabled: (enabled: boolean) => void;
  updateHotkey: (id: HotkeyActionId, combo: string) => void;
  resetHotkeys: () => void;
  isRecordingHotkey: boolean;
  setIsRecordingHotkey: (recording: boolean) => void;
}

export interface IntegrationsContextValue {
  monobank: MonobankContextState;
  refreshMonobankState: () => void;
  cancelMonobankSync: () => void;
  triggerMonobankSync: (
    accountId?: string,
    daysOverride?: SyncDaysOption
  ) => Promise<{
    syncedAccounts: number;
    importedCount: number;
    skippedDuplicates: number;
    rateLimited: boolean;
    cancelled: boolean;
    message: string;
  } | null>;
  privatbank: PrivatBankContextState;
  refreshPrivatBankState: () => void;
  cancelPrivatBankSync: () => void;
  triggerPrivatBankSync: (
    iban?: string,
    daysOverride?: SyncDaysOption
  ) => Promise<{
    syncedAccounts: number;
    importedCount: number;
    skippedDuplicates: number;
    cancelled: boolean;
    message: string;
  } | null>;
  messengersState: MessengerSyncState;
  messengersSyncing: boolean;
  refreshMessengersState: () => void;
  syncMessengers: (
    channel?: MessengerChannel
  ) => Promise<{ ok: boolean; addedCount: number; message: string }>;
  markMessageRead: (id: string) => void;
  markAllMessagesRead: () => void;
  dismissMessage: (id: string) => void;
  clearMessengerMessages: () => void;
  pushTestMessengerMessage: (channel: MessengerChannel) => void;
}

export interface WorkspaceContextValue {
  section: NavSection;
  navigate: (section: NavSection) => void;
  revision: number;
  bumpRevision: () => void;
  snapshot: LiveSnapshot;
  activeNoteId: string | null;
  setActiveNoteId: (id: string | null) => void;
  pendingIntent: PendingIntent;
  consumeIntent: () => void;
  openQuickExpense: () => void;
  openMonobankSettings: () => void;
  openBanksSettings: () => void;
  openSyncSettings: () => void;
  openOrCreateTransactionNote: (tx: TransactionWithMeta) => Promise<void>;
}

export type LifeOSContextValue = PreferencesContextValue &
  IntegrationsContextValue &
  WorkspaceContextValue;

const PreferencesContext = createContext<PreferencesContextValue | null>(null);
const IntegrationsContext = createContext<IntegrationsContextValue | null>(null);
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const LifeOSProvider: React.FC<{
  section: NavSection;
  onNavigate: (s: NavSection) => void;
  theme: 'light' | 'dark';
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onToggleTheme: () => void;
  dataReady: boolean;
  children: React.ReactNode;
}> = ({
  section,
  onNavigate,
  theme,
  themeMode,
  onChangeThemeMode,
  onToggleTheme,
  dataReady,
  children,
}) => {
  const [locale, setLocaleState] = useState<Locale>(() => loadStoredLocale());
  const [userName, setUserNameState] = useState<string>(() => {
    try {
      return localStorage.getItem('lifeos_user_name') ?? '';
    } catch {
      return '';
    }
  });
  const [displayCurrency, setDisplayCurrencyState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(DISPLAY_CURRENCY_KEY);
      return saved ? saved.toUpperCase() : 'UAH';
    } catch {
      return 'UAH';
    }
  });
  const [fxRates, setFxRates] = useState<FxRatesSnapshot>(() => currencyService.getRatesSnapshot());
  const [fxLoading, setFxLoading] = useState(false);

  const [hotkeys, setHotkeysState] = useState<HotkeyConfig>(() => loadHotkeys());
  const [isRecordingHotkey, setIsRecordingHotkey] = useState(false);

  const [backdrop, setBackdropState] = useState<BackdropSettings>(() => loadBackdropSettings());
  const syncAbortRef = useRef<AbortController | null>(null);
  const pbAbortRef = useRef<AbortController | null>(null);
  const monobankSyncingRef = useRef(false);
  const privatbankSyncingRef = useRef(false);

  const [monobankState, setMonobankState] = useState<MonobankContextState>(() => {
    const st = monobankSyncService.getState();
    return {
      connected: st.connected,
      clientName: st.meta.clientName || null,
      lastSyncAt: st.meta.lastSyncAt,
      syncing: false,
      cooldownUntil: st.meta.cooldownUntil,
      lastResultMsg: null,
      progress: null,
    };
  });

  const [privatbankState, setPrivatbankState] = useState<PrivatBankContextState>(() => {
    const st = privatBankSyncService.getState();
    return {
      connected: st.connected,
      clientName: st.meta.clientName || null,
      lastSyncAt: st.meta.lastSyncAt,
      syncing: false,
      lastResultMsg: null,
      progress: null,
    };
  });

  const [messengersState, setMessengersState] = useState<MessengerSyncState>(() =>
    messengerSyncService.getState()
  );
  const [messengersSyncing, setMessengersSyncing] = useState(false);
  const messengerSyncingRef = useRef(false);

  const [revision, setRevision] = useState(0);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [pendingIntent, setPendingIntent] = useState<PendingIntent>(null);
  const [snapshot, setSnapshot] = useState<LiveSnapshot>({
    todayTasksTotal: 0,
    todayTasksDone: 0,
    upcomingRemindersCount: 0,
    notesCount: 0,
  });

  useEffect(() => {
    applyBackdropCssTokens(backdrop);
    saveBackdropSettings(backdrop);
  }, [backdrop]);

  const setBackdrop = useCallback((next: BackdropSettings) => {
    setBackdropState(next);
  }, []);

  const updateBackdrop = useCallback((patch: Partial<BackdropSettings>) => {
    setBackdropState((prev) => ({ ...prev, ...patch }));
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem('lifeos_locale', next);
    } catch {
      // ignore storage failure
    }
  }, []);

  const setUserName = useCallback((next: string) => {
    setUserNameState(next);
    try {
      localStorage.setItem('lifeos_user_name', next.trim());
    } catch {
      // ignore storage failure
    }
  }, []);

  const setDisplayCurrency = useCallback((next: string) => {
    const normalized = next.trim().toUpperCase() || 'UAH';
    setDisplayCurrencyState(normalized);
    try {
      localStorage.setItem(DISPLAY_CURRENCY_KEY, normalized);
    } catch {
      // ignore storage failure
    }
  }, []);

  const refreshFxRates = useCallback(async () => {
    setFxLoading(true);
    try {
      const updated = await currencyService.refreshRates();
      setFxRates(updated);
      return updated;
    } finally {
      setFxLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime() || !currencyService.isStale()) return;
    void refreshFxRates().catch(() => {
      // silent fallback to cached/default rates
    });
  }, [refreshFxRates]);

  const setHotkeysEnabled = useCallback((enabled: boolean) => {
    setHotkeysState((prev) => {
      const next = { ...prev, enabled };
      saveHotkeys(next);
      return next;
    });
  }, []);

  const updateHotkey = useCallback((id: HotkeyActionId, combo: string) => {
    setHotkeysState((prev) => {
      const next: HotkeyConfig = {
        ...prev,
        bindings: { ...prev.bindings, [id]: combo },
      };
      saveHotkeys(next);
      return next;
    });
  }, []);

  const resetHotkeys = useCallback(() => {
    const next: HotkeyConfig = { enabled: true, bindings: { ...DEFAULT_HOTKEYS } };
    setHotkeysState(next);
    saveHotkeys(next);
  }, []);

  const bumpRevision = useCallback(() => {
    setRevision((r) => r + 1);
  }, []);

  const consumeIntent = useCallback(() => {
    setPendingIntent(null);
  }, []);

  const openQuickExpense = useCallback(() => {
    setPendingIntent('add-expense');
    onNavigate('banking');
  }, [onNavigate]);

  const openBanksSettings = useCallback(() => {
    setPendingIntent('open-banks-settings');
    onNavigate('settings');
  }, [onNavigate]);

  const openSyncSettings = useCallback(() => {
    setPendingIntent('open-sync-settings');
    onNavigate('settings');
  }, [onNavigate]);

  const refreshMessengersState = useCallback(() => {
    setMessengersState(messengerSyncService.getState());
  }, []);

  const syncMessengers = useCallback(
    async (channel?: MessengerChannel) => {
      if (messengerSyncingRef.current) {
        return {
          ok: false,
          addedCount: 0,
          message: tr(locale, 'Sync is already running.', 'Синхронизация уже выполняется.', 'Синхронізація вже триває.'),
        };
      }
      messengerSyncingRef.current = true;
      setMessengersSyncing(true);
      try {
        if (channel) {
          const res = await messengerSyncService.syncChannel(channel, locale);
          setMessengersState(messengerSyncService.getState());
          return res;
        }
        const batch = await messengerSyncService.syncAllEnabled(locale);
        setMessengersState(messengerSyncService.getState());
        if (batch.results.length === 0) {
          return {
            ok: false,
            addedCount: 0,
            message: tr(
              locale,
              'Enable at least one messenger in Settings → Sync.',
              'Включите хотя бы один канал в Настройки → Синхронизация.',
              'Увімкніть хоча б один канал у Налаштування → Синхронізація.'
            ),
          };
        }
        const anyOk = batch.results.some((r) => r.ok);
        const firstErr = batch.results.find((r) => !r.ok)?.message;
        return {
          ok: anyOk,
          addedCount: batch.totalAdded,
          message: anyOk
            ? `${tr(locale, 'Synced messages:', 'Новых сообщений:', 'Нових повідомлень:')} +${batch.totalAdded}`
            : firstErr || tr(locale, 'Sync failed.', 'Ошибка синхронизации.', 'Помилка синхронізації.'),
        };
      } finally {
        messengerSyncingRef.current = false;
        setMessengersSyncing(false);
      }
    },
    [locale]
  );

  const markMessageRead = useCallback((id: string) => {
    setMessengersState(messengerSyncService.markRead(id));
  }, []);

  const markAllMessagesRead = useCallback(() => {
    setMessengersState(messengerSyncService.markAllRead());
  }, []);

  const dismissMessage = useCallback((id: string) => {
    setMessengersState(messengerSyncService.dismissMessage(id));
  }, []);

  const clearMessengerMessages = useCallback(() => {
    setMessengersState(messengerSyncService.clearMessages());
  }, []);

  const pushTestMessengerMessage = useCallback(
    (channel: MessengerChannel) => {
      setMessengersState(messengerSyncService.pushTestMessage(channel, locale));
    },
    [locale]
  );

  useEffect(() => {
    const anyEnabled = Object.values(messengersState.channels).some((ch) => ch.enabled);
    if (!anyEnabled || messengersState.pollIntervalMin <= 0 || !isTauriRuntime()) return;
    const ms = messengersState.pollIntervalMin * 60 * 1000;
    const timer = window.setInterval(() => {
      void syncMessengers();
    }, ms);
    return () => window.clearInterval(timer);
  }, [messengersState.channels, messengersState.pollIntervalMin, syncMessengers]);

  const refreshMonobankState = useCallback(() => {
    const st = monobankSyncService.getState();
    setMonobankState((prev) => ({
      ...prev,
      connected: st.connected,
      clientName: st.meta.clientName || null,
      lastSyncAt: st.meta.lastSyncAt,
      cooldownUntil: st.meta.cooldownUntil,
    }));
  }, []);

  const cancelMonobankSync = useCallback(() => {
    syncAbortRef.current?.abort();
  }, []);

  const triggerMonobankSync = useCallback(
    async (accountId?: string, daysOverride?: SyncDaysOption) => {
      if (monobankSyncingRef.current) return null;
      monobankSyncingRef.current = true;
      const controller = new AbortController();
      syncAbortRef.current = controller;
      setMonobankState((prev) => ({ ...prev, syncing: true, lastResultMsg: null, progress: null }));
      const runOptions = {
        days: daysOverride,
        signal: controller.signal,
        onProgress: (progress: MonobankSyncProgress) => {
          setMonobankState((prev) => ({ ...prev, progress }));
        },
        onChunkSaved: () => {
          bumpRevision();
        },
      };
      try {
        const result = accountId
          ? await monobankSyncService.syncAccount(accountId, runOptions)
          : await monobankSyncService.syncSelectedAccounts(runOptions);
        const st = monobankSyncService.getState();
        setMonobankState({
          connected: st.connected,
          clientName: st.meta.clientName || null,
          lastSyncAt: st.meta.lastSyncAt,
          syncing: false,
          cooldownUntil: result.cooldownUntil,
          lastResultMsg: result.message,
          progress: null,
        });
        if (result.syncedAccounts > 0) {
          bumpRevision();
        }
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const st = monobankSyncService.getState();
        setMonobankState({
          connected: st.connected,
          clientName: st.meta.clientName || null,
          lastSyncAt: st.meta.lastSyncAt,
          syncing: false,
          cooldownUntil: st.meta.cooldownUntil,
          lastResultMsg: msg,
          progress: null,
        });
        throw err;
      } finally {
        monobankSyncingRef.current = false;
        if (syncAbortRef.current === controller) {
          syncAbortRef.current = null;
        }
      }
    },
    [bumpRevision]
  );

  const refreshPrivatBankState = useCallback(() => {
    const st = privatBankSyncService.getState();
    setPrivatbankState((prev) => ({
      ...prev,
      connected: st.connected,
      clientName: st.meta.clientName || null,
      lastSyncAt: st.meta.lastSyncAt,
    }));
  }, []);

  const cancelPrivatBankSync = useCallback(() => {
    pbAbortRef.current?.abort();
  }, []);

  const triggerPrivatBankSync = useCallback(
    async (iban?: string, daysOverride?: SyncDaysOption) => {
      if (privatbankSyncingRef.current) return null;
      privatbankSyncingRef.current = true;
      const controller = new AbortController();
      pbAbortRef.current = controller;
      setPrivatbankState((prev) => ({ ...prev, syncing: true, lastResultMsg: null, progress: null }));
      const runOptions = {
        days: daysOverride,
        signal: controller.signal,
        onProgress: (progress: PrivatBankSyncProgress) => {
          setPrivatbankState((prev) => ({ ...prev, progress }));
        },
        onChunkSaved: () => {
          bumpRevision();
        },
      };
      try {
        const result = iban
          ? await privatBankSyncService.syncAccount(iban, runOptions)
          : await privatBankSyncService.syncSelectedAccounts(runOptions);
        const st = privatBankSyncService.getState();
        setPrivatbankState({
          connected: st.connected,
          clientName: st.meta.clientName || null,
          lastSyncAt: st.meta.lastSyncAt,
          syncing: false,
          lastResultMsg: result.message,
          progress: null,
        });
        if (result.syncedAccounts > 0) {
          bumpRevision();
        }
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const st = privatBankSyncService.getState();
        setPrivatbankState({
          connected: st.connected,
          clientName: st.meta.clientName || null,
          lastSyncAt: st.meta.lastSyncAt,
          syncing: false,
          lastResultMsg: msg,
          progress: null,
        });
        throw err;
      } finally {
        privatbankSyncingRef.current = false;
        if (pbAbortRef.current === controller) {
          pbAbortRef.current = null;
        }
      }
    },
    [bumpRevision]
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (!dataReady || !isTauriRuntime()) return;
    let cancelled = false;
    void (async () => {
      try {
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        const [todayTasks, reminders, notes] = await Promise.all([
          taskRepository.findByDate(todayStr),
          reminderRepository.findUpcoming(15),
          noteRepository.findAll(),
        ]);
        if (cancelled) return;
        setSnapshot({
          todayTasksTotal: todayTasks.length,
          todayTasksDone: todayTasks.filter((t) => t.status === 'done').length,
          upcomingRemindersCount: reminders.length,
          notesCount: notes.length,
        });
      } catch {
        // ignore during early boot
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [revision, dataReady]);

  const openOrCreateTransactionNote = useCallback(
    async (tx: TransactionWithMeta) => {
      const existing = await noteRepository.findByTransactionId(tx.id);
      if (existing) {
        setActiveNoteId(existing.id);
        onNavigate('notes');
        return;
      }
      const fallbackTitle = tr(locale, 'Transaction', 'Операция', 'Операція');
      const created = await noteRepository.create({
        title: `${tx.description || fallbackTitle} (${tx.type === 'income' ? '+' : '-'}${tx.amount} ${tx.currency})`,
        notebook: tr(locale, 'Finance', 'Финансы', 'Фінанси'),
        tags: ['finance', tx.category_name?.toLowerCase().replace(/\s+/g, '-') || 'banking'],
        linked_transaction_id: tx.id,
        content: [
          `• ${tr(locale, 'Transaction Details:', 'Детали операции:', 'Деталі операції:')}`,
          `  ${tr(locale, 'Date:', 'Дата:', 'Дата:')} ${tx.occurred_at.slice(0, 10)}`,
          `  ${tr(locale, 'Account:', 'Счёт:', 'Рахунок:')} ${tx.account_name ?? tr(locale, 'Primary Account', 'Основной счёт', 'Основний рахунок')}`,
          `  ${tr(locale, 'Amount:', 'Сумма:', 'Сума:')} ${tx.type === 'income' ? '+' : '-'}${tx.amount.toFixed(2)} ${tx.currency}`,
          `  ${tr(locale, 'Category:', 'Категория:', 'Категорія:')} ${tx.category_name ?? tr(locale, 'Uncategorized', 'Без категории', 'Без категорії')}`,
          ``,
          `• ${tr(locale, 'Notes & Context:', 'Заметки и контекст:', 'Нотатки та контекст:')}`,
          `  ${tr(locale, 'Add receipt details, business context, or follow-up items here.', 'Добавьте детали чека, контекст или связанные задачи.', 'Додайте деталі чеку, контекст або пов’язані завдання.')}`,
        ].join('\n'),
      });
      setActiveNoteId(created.id);
      bumpRevision();
      onNavigate('notes');
    },
    [bumpRevision, locale, onNavigate]
  );

  const preferencesValue = useMemo<PreferencesContextValue>(
    () => ({
      locale,
      setLocale,
      userName,
      setUserName,
      theme,
      themeMode,
      setThemeMode: onChangeThemeMode,
      toggleTheme: onToggleTheme,
      backdrop,
      setBackdrop,
      updateBackdrop,
      displayCurrency,
      setDisplayCurrency,
      fxRates,
      fxLoading,
      refreshFxRates,
      hotkeys,
      setHotkeysEnabled,
      updateHotkey,
      resetHotkeys,
      isRecordingHotkey,
      setIsRecordingHotkey,
    }),
    [
      locale,
      setLocale,
      userName,
      setUserName,
      theme,
      themeMode,
      onChangeThemeMode,
      onToggleTheme,
      backdrop,
      setBackdrop,
      updateBackdrop,
      displayCurrency,
      setDisplayCurrency,
      fxRates,
      fxLoading,
      refreshFxRates,
      hotkeys,
      setHotkeysEnabled,
      updateHotkey,
      resetHotkeys,
      isRecordingHotkey,
    ]
  );

  const integrationsValue = useMemo<IntegrationsContextValue>(
    () => ({
      monobank: monobankState,
      refreshMonobankState,
      cancelMonobankSync,
      triggerMonobankSync,
      privatbank: privatbankState,
      refreshPrivatBankState,
      cancelPrivatBankSync,
      triggerPrivatBankSync,
      messengersState,
      messengersSyncing,
      refreshMessengersState,
      syncMessengers,
      markMessageRead,
      markAllMessagesRead,
      dismissMessage,
      clearMessengerMessages,
      pushTestMessengerMessage,
    }),
    [
      monobankState,
      refreshMonobankState,
      cancelMonobankSync,
      triggerMonobankSync,
      privatbankState,
      refreshPrivatBankState,
      cancelPrivatBankSync,
      triggerPrivatBankSync,
      messengersState,
      messengersSyncing,
      refreshMessengersState,
      syncMessengers,
      markMessageRead,
      markAllMessagesRead,
      dismissMessage,
      clearMessengerMessages,
      pushTestMessengerMessage,
    ]
  );

  const workspaceValue = useMemo<WorkspaceContextValue>(
    () => ({
      section,
      navigate: onNavigate,
      revision,
      bumpRevision,
      snapshot,
      activeNoteId,
      setActiveNoteId,
      pendingIntent,
      consumeIntent,
      openQuickExpense,
      openMonobankSettings: openBanksSettings,
      openBanksSettings,
      openSyncSettings,
      openOrCreateTransactionNote,
    }),
    [
      section,
      onNavigate,
      revision,
      bumpRevision,
      snapshot,
      activeNoteId,
      pendingIntent,
      consumeIntent,
      openQuickExpense,
      openBanksSettings,
      openSyncSettings,
      openOrCreateTransactionNote,
    ]
  );

  return (
    <PreferencesContext.Provider value={preferencesValue}>
      <IntegrationsContext.Provider value={integrationsValue}>
        <WorkspaceContext.Provider value={workspaceValue}>
          {children}
        </WorkspaceContext.Provider>
      </IntegrationsContext.Provider>
    </PreferencesContext.Provider>
  );
};

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used within LifeOSProvider');
  return ctx;
}

export function useIntegrations(): IntegrationsContextValue {
  const ctx = useContext(IntegrationsContext);
  if (!ctx) throw new Error('useIntegrations must be used within LifeOSProvider');
  return ctx;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within LifeOSProvider');
  return ctx;
}

export function useLifeOS(): LifeOSContextValue {
  const prefs = usePreferences();
  const integrations = useIntegrations();
  const workspace = useWorkspace();
  return useMemo(
    () => ({
      ...prefs,
      ...integrations,
      ...workspace,
    }),
    [prefs, integrations, workspace]
  );
}
