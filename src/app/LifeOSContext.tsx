import { poll, subscribeUntilDisposed } from '../services/Operations';
import { invoke } from '@tauri-apps/api/core';
import { tr } from './i18n';
import { useMessengerStore } from '../stores/useMessengerStore';
import React, { useEffect, useMemo } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useShallow } from 'zustand/react/shallow';
import { dbClient, isTauriRuntime } from '../db/client';
import { settingsRepository } from '../repositories/SettingsRepository';
import { currencyService, FxRatesSnapshot } from '../services/CurrencyService';
import { SyncDaysOption } from '../services/banking/MonobankSyncService';
import { MessengerChannel, MessengerSyncState } from '../services/messaging/MessengerSyncService';
import {
  LiveSnapshot,
  MonobankContextState,
  PendingIntent,
  PrivatBankContextState,
  ThemeMode,
  useFinanceStore,
  useNotesStore,
  useTasksStore,
  useUIStore,
} from '../stores';
import { TransactionWithMeta } from '../types/finance';
import { applyBackdropCssTokens, BackdropSettings } from './backdrop';
import { HotkeyActionId, HotkeyConfig } from './hotkeys';
import { useAutoSync } from './hooks/useAutoSync';
import { Locale, NavSection } from './navigation';

export type { LiveSnapshot, MonobankContextState, PendingIntent, PrivatBankContextState, ThemeMode };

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
  openNewNote: () => void;
  openMonobankSettings: () => void;
  openBanksSettings: () => void;
  openSyncSettings: () => void;
  openOrCreateTransactionNote: (tx: TransactionWithMeta) => Promise<void>;
}

export type LifeOSContextValue = PreferencesContextValue & IntegrationsContextValue & WorkspaceContextValue;

/**
 * Lightweight Zustand store synchronizer (no React Context Provider tree re-renders).
 * Components subscribe directly to granular store slices via Zustand selectors.
 */
export const LifeOSProvider: React.FC<{
  section: NavSection;
  onNavigate: (s: NavSection) => void;
  theme: 'light' | 'dark';
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onToggleTheme: () => void;
  dataReady: boolean;
  children: React.ReactNode;
}> = ({ section, onNavigate, theme, themeMode, onChangeThemeMode, onToggleTheme, dataReady, children }) => {
  const revision = useUIStore((s) => s.revision);
  const pollIntervalMin = useMessengerStore((s) => s.messengersState.pollIntervalMin);
  const anyMessengerEnabled = useMessengerStore((s) =>
    Object.values(s.messengersState.channels).some((ch) => ch.enabled)
  );

  useEffect(() => {
    useUIStore.getState()._syncNavFromApp(section, onNavigate);
  }, [section, onNavigate]);

  useEffect(() => {
    useUIStore.getState()._syncThemeFromApp(theme, themeMode, onChangeThemeMode, onToggleTheme);
  }, [theme, themeMode, onChangeThemeMode, onToggleTheme]);

  useEffect(() => {
    const { backdrop, locale, refreshFxRates } = useUIStore.getState();
    applyBackdropCssTokens(backdrop);
    document.documentElement.lang = locale;
    if (isTauriRuntime() && currencyService.isStale()) {
      void refreshFxRates().catch(() => console.error('preferences.refresh.failed'));
    }
  }, []);

  useEffect(() => {
    if (!dataReady || !isTauriRuntime()) return;
    void useTasksStore.getState().refreshSnapshot();
  }, [dataReady, revision]);

  useEffect(() => {
    if (!dataReady || !isTauriRuntime()) return;
    const currentLocale = useUIStore.getState().locale;
    void dbClient
      .withWriteLock(() => settingsRepository.set('app_locale', currentLocale))
      .catch(() => console.error('preferences.refresh.failed'));
  }, [dataReady]);

  useAutoSync(dataReady);

  useEffect(() => {
    if (
      !anyMessengerEnabled ||
      typeof pollIntervalMin !== 'number' ||
      pollIntervalMin <= 0 ||
      !isTauriRuntime()
    ) {
      return;
    }
    const ms = pollIntervalMin * 60 * 1000;
    return poll(ms, () => useUIStore.getState().syncMessengers(), console.error);
  }, [anyMessengerEnabled, pollIntervalMin]);

  const [blocked, setBlocked] = React.useState<string | null>(null);
  const locale = useUIStore((s) => s.locale);
  const checkFailures = React.useCallback(async (retry = false) => {
    try {
      setBlocked(await invoke<string | null>('reminder_failures', { retry }));
    } catch {
      console.error('reminder.status.failed');
    }
  }, []);
  useEffect(() => {
    if (!dataReady || !isTauriRuntime()) return;
    let active = true;
    const refresh = () => {
      if (!active) return;
      void checkFailures();
      void useTasksStore
        .getState()
        .refreshSnapshot()
        .catch(() => console.error('reminders.refresh.failed'));
    };
    const off = subscribeUntilDisposed(
      () =>
        listen<string[]>('reminders:triggered', () => {
          if (active)
            void useTasksStore
              .getState()
              .notifyRemindersTriggered()
              .catch(() => console.error('reminders.event.failed'));
        }),
      console.error
    );
    const stop = subscribeUntilDisposed(
      () =>
        listen<string>('reminders:blocked', (e) => {
          if (active) setBlocked(e.payload);
        }),
      console.error
    );
    window.addEventListener('focus', refresh);
    void checkFailures();
    return () => {
      active = false;
      off();
      stop();
      window.removeEventListener('focus', refresh);
    };
  }, [dataReady, checkFailures]);
  return (
    <>
      {children}
      {blocked && (
        <div role="alert" className="fixed bottom-4 left-4 z-[9999] rounded-xl bg-slate-900 p-4 text-white">
          {blocked === 'denied'
            ? tr(
                locale,
                'Enable Windows notifications, then retry.',
                'Разрешите уведомления Windows и повторите.',
                'Дозвольте сповіщення Windows і повторіть.'
              )
            : tr(
                locale,
                'Reminder delivery failed.',
                'Не удалось доставить напоминание.',
                'Не вдалося доставити нагадування.'
              )}
          <button className="ml-3 underline" onClick={() => void checkFailures(true)}>
            {tr(locale, 'Retry', 'Повторить', 'Повторити')}
          </button>
        </div>
      )}
    </>
  );
};

export function usePreferences(): PreferencesContextValue {
  return useUIStore(
    useShallow((s) => ({
      locale: s.locale,
      setLocale: s.setLocale,
      userName: s.userName,
      setUserName: s.setUserName,
      theme: s.theme,
      themeMode: s.themeMode,
      setThemeMode: s.setThemeMode,
      toggleTheme: s.toggleTheme,
      backdrop: s.backdrop,
      setBackdrop: s.setBackdrop,
      updateBackdrop: s.updateBackdrop,
      displayCurrency: s.displayCurrency,
      setDisplayCurrency: s.setDisplayCurrency,
      fxRates: s.fxRates,
      fxLoading: s.fxLoading,
      refreshFxRates: s.refreshFxRates,
      hotkeys: s.hotkeys,
      setHotkeysEnabled: s.setHotkeysEnabled,
      updateHotkey: s.updateHotkey,
      resetHotkeys: s.resetHotkeys,
      isRecordingHotkey: s.isRecordingHotkey,
      setIsRecordingHotkey: s.setIsRecordingHotkey,
    }))
  );
}

export function useIntegrations(): IntegrationsContextValue {
  const finance = useFinanceStore(
    useShallow((s) => ({
      monobank: s.monobank,
      refreshMonobankState: s.refreshMonobankState,
      cancelMonobankSync: s.cancelMonobankSync,
      triggerMonobankSync: s.triggerMonobankSync,
      privatbank: s.privatbank,
      refreshPrivatBankState: s.refreshPrivatBankState,
      cancelPrivatBankSync: s.cancelPrivatBankSync,
      triggerPrivatBankSync: s.triggerPrivatBankSync,
    }))
  );
  const { messengersState } = useMessengerStore();
  const messengers = useUIStore(
    useShallow((s) => ({
      messengersSyncing: s.messengersSyncing,
      refreshMessengersState: s.refreshMessengersState,
      syncMessengers: s.syncMessengers,
      markMessageRead: s.markMessageRead,
      markAllMessagesRead: s.markAllMessagesRead,
      dismissMessage: s.dismissMessage,
      clearMessengerMessages: s.clearMessengerMessages,
      pushTestMessengerMessage: s.pushTestMessengerMessage,
    }))
  );
  return useMemo(
    () => ({ ...finance, ...messengers, messengersState }),
    [finance, messengers, messengersState]
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ui = useUIStore(
    useShallow((s) => ({
      section: s.section,
      navigate: s.navigate,
      revision: s.revision,
      bumpRevision: s.bumpRevision,
      pendingIntent: s.pendingIntent,
      consumeIntent: s.consumeIntent,
      openQuickExpense: s.openQuickExpense,
      openNewNote: s.openNewNote,
      openMonobankSettings: s.openMonobankSettings,
      openBanksSettings: s.openBanksSettings,
      openSyncSettings: s.openSyncSettings,
    }))
  );
  const snapshot = useTasksStore((s) => s.snapshot);
  const notes = useNotesStore(
    useShallow((s) => ({
      activeNoteId: s.activeNoteId,
      setActiveNoteId: s.setActiveNoteId,
      openOrCreateTransactionNote: s.openOrCreateTransactionNote,
    }))
  );
  return useMemo(() => ({ ...ui, snapshot, ...notes }), [ui, snapshot, notes]);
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
