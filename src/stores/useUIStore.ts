import { useMessengerStore } from './useMessengerStore';
import { create } from 'zustand';
import {
  applyBackdropCssTokens,
  BackdropSettings,
  loadBackdropSettings,
  saveBackdropSettings,
} from '../app/backdrop';
import { DEFAULT_HOTKEYS, HotkeyActionId, HotkeyConfig, loadHotkeys, saveHotkeys } from '../app/hotkeys';
import { loadStoredLocale, tr } from '../app/i18n';
import { Locale, NavSection } from '../app/navigation';
import { dbClient, isTauriRuntime } from '../db/client';
import { settingsRepository } from '../repositories/SettingsRepository';
import { currencyService, FxRatesSnapshot } from '../services/CurrencyService';
import {
  MessengerChannel,
  MessengerSyncState,
  messengerSyncService,
} from '../services/messaging/MessengerSyncService';
import type { GlobalSyncStatus } from './useFinanceStore';

export type ThemeMode = 'light' | 'dark' | 'system';
export type PendingIntent =
  'add-expense' | 'new-note' | 'open-monobank-settings' | 'open-banks-settings' | 'open-sync-settings' | null;

const DISPLAY_CURRENCY_KEY = 'lifeos_display_currency';

function loadInitialUserName(): string {
  try {
    return localStorage.getItem('lifeos_user_name') ?? '';
  } catch {
    return '';
  }
}

function loadInitialCurrency(): string {
  try {
    const saved = localStorage.getItem(DISPLAY_CURRENCY_KEY);
    return saved ? saved.toUpperCase() : 'UAH';
  } catch {
    return 'UAH';
  }
}

let messengerSyncLock = false;

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
}

export interface UIStoreState {
  section: NavSection;
  _onNavigate: ((section: NavSection) => void) | null;
  navigate: (section: NavSection) => void;
  _syncNavFromApp: (section: NavSection, onNavigate: (section: NavSection) => void) => void;

  locale: Locale;
  setLocale: (locale: Locale) => void;

  userName: string;
  setUserName: (name: string) => void;

  theme: 'light' | 'dark';
  themeMode: ThemeMode;
  _onChangeThemeMode: ((mode: ThemeMode) => void) | null;
  _onToggleTheme: (() => void) | null;
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  _syncThemeFromApp: (
    theme: 'light' | 'dark',
    themeMode: ThemeMode,
    onChangeThemeMode: (mode: ThemeMode) => void,
    onToggleTheme: () => void
  ) => void;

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

  revision: number;
  bumpRevision: () => void;

  globalSyncStatus: GlobalSyncStatus;
  lastGlobalSyncAt: string | null;
  globalSyncError: string | null;
  setGlobalSyncState: (
    patch: Partial<{
      globalSyncStatus: GlobalSyncStatus;
      lastGlobalSyncAt: string | null;
      globalSyncError: string | null;
    }>
  ) => void;

  pendingIntent: PendingIntent;
  consumeIntent: () => void;
  openQuickExpense: () => void;
  openNewNote: () => void;
  openMonobankSettings: () => void;
  openBanksSettings: () => void;
  openSyncSettings: () => void;

  bankingSearchPreset: string | null;
  setBankingSearchPreset: (query: string | null) => void;
  targetTransactionId: string | null;
  setTargetTransactionId: (id: string | null) => void;

  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id' | 'tone'> & { tone?: ToastTone; durationMs?: number }) => string;
  dismissToast: (id: string) => void;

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

export const useUIStore = create<UIStoreState>((set, get) => ({
  section: 'overview',
  _onNavigate: null,
  navigate: (section) => {
    const handler = get()._onNavigate;
    if (handler) handler(section);
    else set({ section });
  },
  _syncNavFromApp: (section, onNavigate) => {
    const cur = get();
    if (cur.section !== section || cur._onNavigate !== onNavigate) {
      set({ section, _onNavigate: onNavigate });
    }
  },

  locale: loadStoredLocale(),
  setLocale: (next) => {
    set({ locale: next });
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
    }
    try {
      localStorage.setItem('lifeos_locale', next);
    } catch {
      // ignore storage failure
    }
    if (isTauriRuntime()) {
      void dbClient.withWriteLock(() => settingsRepository.set('app_locale', next)).catch(() => {});
    }
  },

  userName: loadInitialUserName(),
  setUserName: (next) => {
    set({ userName: next });
    try {
      localStorage.setItem('lifeos_user_name', next.trim());
    } catch {
      // ignore storage failure
    }
  },

  theme: 'light',
  themeMode: 'light',
  _onChangeThemeMode: null,
  _onToggleTheme: null,
  setThemeMode: (mode) => {
    const handler = get()._onChangeThemeMode;
    if (handler) handler(mode);
    else set({ themeMode: mode });
  },
  toggleTheme: () => {
    const handler = get()._onToggleTheme;
    if (handler) handler();
  },
  _syncThemeFromApp: (theme, themeMode, onChangeThemeMode, onToggleTheme) => {
    const cur = get();
    if (
      cur.theme !== theme ||
      cur.themeMode !== themeMode ||
      cur._onChangeThemeMode !== onChangeThemeMode ||
      cur._onToggleTheme !== onToggleTheme
    ) {
      set({
        theme,
        themeMode,
        _onChangeThemeMode: onChangeThemeMode,
        _onToggleTheme: onToggleTheme,
      });
    }
  },

  backdrop: loadBackdropSettings(),
  setBackdrop: (next) => {
    applyBackdropCssTokens(next);
    saveBackdropSettings(next);
    set({ backdrop: next });
  },
  updateBackdrop: (patch) => {
    const next = { ...get().backdrop, ...patch };
    applyBackdropCssTokens(next);
    saveBackdropSettings(next);
    set({ backdrop: next });
  },

  displayCurrency: loadInitialCurrency(),
  setDisplayCurrency: (next) => {
    const normalized = next.trim().toUpperCase() || 'UAH';
    set({ displayCurrency: normalized });
    try {
      localStorage.setItem(DISPLAY_CURRENCY_KEY, normalized);
    } catch {
      // ignore storage failure
    }
  },
  fxRates: currencyService.getRatesSnapshot(),
  fxLoading: false,
  refreshFxRates: async () => {
    set({ fxLoading: true });
    try {
      const updated = await currencyService.refreshRates();
      set({ fxRates: updated });
      return updated;
    } finally {
      set({ fxLoading: false });
    }
  },

  hotkeys: loadHotkeys(),
  setHotkeysEnabled: (enabled) => {
    const next: HotkeyConfig = { ...get().hotkeys, enabled };
    saveHotkeys(next);
    set({ hotkeys: next });
  },
  updateHotkey: (id, combo) => {
    const cur = get().hotkeys;
    const next: HotkeyConfig = {
      ...cur,
      bindings: { ...cur.bindings, [id]: combo },
    };
    saveHotkeys(next);
    set({ hotkeys: next });
  },
  resetHotkeys: () => {
    const next: HotkeyConfig = { enabled: true, bindings: { ...DEFAULT_HOTKEYS } };
    saveHotkeys(next);
    set({ hotkeys: next });
  },
  isRecordingHotkey: false,
  setIsRecordingHotkey: (recording) => set({ isRecordingHotkey: recording }),

  revision: 0,
  bumpRevision: () => set((s) => ({ revision: s.revision + 1 })),

  globalSyncStatus: 'idle',
  lastGlobalSyncAt: null,
  globalSyncError: null,
  setGlobalSyncState: (patch) => set((prev) => ({ ...prev, ...patch })),

  pendingIntent: null,
  consumeIntent: () => set({ pendingIntent: null }),
  openQuickExpense: () => {
    set({ pendingIntent: 'add-expense' });
    get().navigate('banking');
  },
  openNewNote: () => {
    set({ pendingIntent: 'new-note' });
    get().navigate('notes');
  },
  openMonobankSettings: () => {
    set({ pendingIntent: 'open-banks-settings' });
    get().navigate('settings');
  },
  openBanksSettings: () => {
    set({ pendingIntent: 'open-banks-settings' });
    get().navigate('settings');
  },
  openSyncSettings: () => {
    set({ pendingIntent: 'open-sync-settings' });
    get().navigate('settings');
  },

  bankingSearchPreset: null,
  setBankingSearchPreset: (query) => set({ bankingSearchPreset: query }),
  targetTransactionId: null,
  setTargetTransactionId: (id) => set({ targetTransactionId: id }),

  toasts: [],
  pushToast: ({ message, tone = 'info', actionLabel, onAction, durationMs }) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({
      toasts: [...s.toasts.slice(-3), { id, message, tone, actionLabel, onAction }],
    }));
    const ms = durationMs ?? (actionLabel ? 7000 : 4500);
    if (typeof window !== 'undefined' && ms > 0) {
      window.setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, ms);
    }
    return id;
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  messengersSyncing: false,
  refreshMessengersState: () => {
    useMessengerStore.setState({ messengersState: messengerSyncService.getState() });
  },
  syncMessengers: async (channel) => {
    const { locale } = get();
    if (messengerSyncLock || messengerSyncService.isBusy(channel)) {
      return {
        ok: false,
        addedCount: 0,
        message: tr(
          locale,
          'Sync is already running.',
          'Синхронизация уже выполняется.',
          'Синхронізація вже триває.'
        ),
      };
    }
    messengerSyncLock = true;
    set({ messengersSyncing: true });
    try {
      if (channel) {
        const res = await messengerSyncService.syncChannel(channel, locale);
        useMessengerStore.setState({ messengersState: messengerSyncService.getState() });
        return res;
      }
      const batch = await messengerSyncService.syncAllEnabled(locale);
      useMessengerStore.setState({ messengersState: messengerSyncService.getState() });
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
      messengerSyncLock = false;
      set({ messengersSyncing: false });
    }
  },
  markMessageRead: (id) => {
    useMessengerStore.setState({ messengersState: messengerSyncService.markRead(id) });
  },
  markAllMessagesRead: () => {
    useMessengerStore.setState({ messengersState: messengerSyncService.markAllRead() });
  },
  dismissMessage: (id) => {
    useMessengerStore.setState({ messengersState: messengerSyncService.dismissMessage(id) });
  },
  clearMessengerMessages: () => {
    useMessengerStore.setState({ messengersState: messengerSyncService.clearMessages() });
  },
  pushTestMessengerMessage: (channel) => {
    const { locale } = get();
    useMessengerStore.setState({ messengersState: messengerSyncService.pushTestMessage(channel, locale) });
  },
}));
