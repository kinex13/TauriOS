import React, { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { format } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { LoaderCircle, Minus, Moon, Settings, Square, Sun, X } from 'lucide-react';
import { WorkspaceBackdrop } from '../components/layout/WorkspaceBackdrop';
import { ToastHost } from '../components/ui/ToastHost';
import { isTauriRuntime } from '../db/client';
import { GlobalSearch } from './components/GlobalSearch';
import { BrandMark, NAV_HOTKEY_MAP, NavigationRail } from './components/NavigationRail';
import { RemindersPopover } from './components/RemindersPopover';
import { tr } from './i18n';
import { useFinanceStore, useUIStore } from '../stores';
import { Locale, NAV_ITEMS, NavSection } from './navigation';

interface LayoutProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  children: React.ReactNode;
}

const SUBTITLES: Record<NavSection, { en: string; ru: string; uk: string }> = {
  overview: {
    en: "Here's what's happening in your TauriOS today.",
    ru: 'Сводка дня, задач и финансов.',
    uk: 'Зведення дня, завдань та фінансів.',
  },
  tasks: {
    en: 'Plan the day, track progress and roll over what is left.',
    ru: 'Планируйте день и переносите остатки.',
    uk: 'Плануйте день і переносьте залишки.',
  },
  calendar: {
    en: 'Long-term schedule, recurring tasks and reminders.',
    ru: 'Расписание, повторяющиеся задачи и напоминания.',
    uk: 'Розклад, повторювані завдання та нагадування.',
  },
  banking: {
    en: 'Accounts, transactions and budgets in one calm place.',
    ru: 'Счета, транзакции и бюджеты.',
    uk: 'Рахунки, транзакції та бюджети.',
  },
  notes: {
    en: 'Capture ideas and link them to tasks and spending.',
    ru: 'Заметки, разделы и связи с тратами.',
    uk: 'Нотатки, розділи та зв’язки з витратами.',
  },
  analytics: {
    en: 'Monthly results, category spending and budget limits.',
    ru: 'Итоги месяца и лимиты бюджета.',
    uk: 'Підсумки місяця та ліміти бюджету.',
  },
  settings: {
    en: 'Profile, backdrop, banks, categories and shortcuts.',
    ru: 'Профиль, фон, банки, категории и клавиши.',
    uk: 'Профіль, фон, банки, категорії та клавіші.',
  },
};

const greeting = (locale: Locale) => {
  const h = new Date().getHours();
  if (locale === 'ru')
    return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
  if (locale === 'uk')
    return h < 5 ? 'Доброї ночі' : h < 12 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора';
  return h < 5 ? 'Good Night' : h < 12 ? 'Good Morning' : h < 18 ? 'Good Afternoon' : 'Good Evening';
};

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

export const Layout: React.FC<LayoutProps> = ({
  activeSection,
  onNavigate,
  theme,
  onToggleTheme,
  children,
}) => {
  const locale = useUIStore((s) => s.locale);
  const rawUserName = useUIStore((s) => s.userName);
  const scene = useUIStore((s) => s.backdrop.preset);
  const navMode = useUIStore((s) => s.backdrop.navMode);
  const hotkeys = useUIStore((s) => s.hotkeys);
  const openSyncSettings = useUIStore((s) => s.openSyncSettings);
  const globalSyncStatus = useUIStore((s) => s.globalSyncStatus);
  const lastGlobalSyncAt = useUIStore((s) => s.lastGlobalSyncAt);
  const globalSyncError = useUIStore((s) => s.globalSyncError);
  const messengersSyncing = useUIStore((s) => s.messengersSyncing);
  const monobank = useFinanceStore((s) => s.monobank);
  const privatbank = useFinanceStore((s) => s.privatbank);
  const bankSyncStatus = useFinanceStore((s) => s.bankSyncStatus);
  const bankLastSyncAt = useFinanceStore((s) => s.bankLastSyncAt);
  const bankSyncError = useFinanceStore((s) => s.bankSyncError);

  const isMobile = useIsMobileViewport();
  const [isMaximized, setIsMaximized] = useState(false);
  const userName = rawUserName.trim();
  const activeItem = NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    const appWindow = getCurrentWindow();
    const syncMax = () => {
      void appWindow
        .isMaximized()
        .then((val) => {
          if (active) setIsMaximized(Boolean(val));
        })
        .catch(() => {});
    };
    syncMax();
    let unlisten: (() => void) | undefined;
    void appWindow
      .onResized(() => {
        syncMax();
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const label = (id: NavSection) => {
    const item = NAV_ITEMS.find((n) => n.id === id)!;
    if (locale === 'ru') return item.labelRu;
    if (locale === 'uk') return item.labelUk;
    return item.labelEn;
  };
  const title =
    activeSection === 'overview'
      ? `${greeting(locale)}${userName ? `, ${userName}` : ''}`
      : label(activeItem.id);
  const subtitle = SUBTITLES[activeSection][locale];

  const anySyncing =
    monobank.syncing || privatbank.syncing || messengersSyncing || globalSyncStatus === 'syncing';
  const hasSyncError = !anySyncing && (globalSyncStatus === 'error' || bankSyncStatus === 'error');
  const latestSyncIso = bankLastSyncAt || lastGlobalSyncAt;
  const syncStatusTooltip = anySyncing
    ? tr(locale, 'Syncing data…', 'Синхронизация данных…', 'Синхронізація даних…')
    : hasSyncError
      ? `${tr(
          locale,
          'Sync needs attention (open Settings):',
          'Ошибка синхронизации (откройте настройки):',
          'Помилка синхронізації (відкрийте налаштування):'
        )} ${bankSyncError || globalSyncError || ''}`.trim()
      : latestSyncIso
        ? `${tr(locale, 'Synced at', 'Синхронизировано', 'Синхронізовано')} ${format(
            new Date(latestSyncIso),
            'dd.MM HH:mm'
          )}`
        : tr(
            locale,
            'Saved locally on this device',
            'Данные сохраняются на этом устройстве',
            'Дані зберігаються на цьому пристрої'
          );

  const win = (action: 'minimize' | 'toggleMaximize' | 'close') => {
    if (isTauriRuntime()) void getCurrentWindow()[action]();
  };

  const settingsLabel = label('settings');
  const settingsShortcut = hotkeys.enabled ? hotkeys.bindings[NAV_HOTKEY_MAP.settings] : '';
  const settingsTitle = settingsShortcut
    ? `${settingsLabel} (${settingsShortcut})`
    : userName
      ? `${settingsLabel} — ${userName}`
      : settingsLabel;

  const themeToggleLabel =
    theme === 'dark'
      ? tr(locale, 'Switch to light theme', 'Переключить на светлую тему', 'Перемкнути на світлу тему')
      : tr(locale, 'Switch to dark theme', 'Переключить на тёмную тему', 'Перемкнути на темну тему');

  return (
    <div
      data-section={activeSection}
      data-scene={scene}
      className="lifeos-shell relative isolate h-full w-full bg-canvas text-ink flex flex-col"
    >
      <WorkspaceBackdrop />
      <ToastHost />
      <a href="#main-content" className="skip-to-content">
        {tr(locale, 'Skip to content', 'К содержимому', 'До вмісту')}
      </a>

      {/* Main window column */}
      <div className="sky-window relative z-10 flex-1 min-w-0 min-h-0 flex flex-col">
        {/* Unified 52px macOS-style frosted top bar */}
        <div className="shrink-0 z-30">
          <header
            data-tauri-drag-region
            className="titlebar-drag titlebar-glass relative h-[52px] w-full flex items-center justify-between gap-2 px-3 sm:px-4 select-none transition-colors"
          >
            {/* Left: Brand mark + compact sync status indicator */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('overview')}
                aria-label="TauriOS"
                title="TauriOS"
                className="group titlebar-no-drag flex items-center gap-2 rounded-xl px-1 py-1 text-ink border-0 bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
              >
                <span className="flex items-center justify-center transition-transform duration-150 ease-out group-hover:scale-[1.08] group-active:scale-[0.98]">
                  <BrandMark className="w-6 h-6" />
                </span>
                <span className="hidden sm:inline text-[14px] font-semibold tracking-tight leading-none">
                  TauriOS
                </span>
              </button>

              <button
                type="button"
                onClick={openSyncSettings}
                title={syncStatusTooltip}
                aria-label={syncStatusTooltip}
                className="titlebar-no-drag w-6 h-6 rounded-full flex items-center justify-center text-muted hover:bg-inset/80 transition-colors shrink-0"
              >
                {anySyncing ? (
                  <LoaderCircle className="w-3.5 h-3.5 text-accent-ink animate-spin" aria-hidden="true" />
                ) : (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      hasSyncError ? 'bg-warn ring-2 ring-warn/25' : 'bg-accent-ink ring-2 ring-accent/30'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>
            </div>

            {/* Center: Unified segmented navigation (only in top nav mode on desktop) */}
            {!isMobile && navMode === 'top' && (
              <div className="min-w-0 flex items-center justify-center">
                <NavigationRail activeSection={activeSection} onNavigate={onNavigate} variant="segmented" />
              </div>
            )}

            {/* Right: Persistent Command Palette trigger, reminders, theme, settings, window controls */}
            <div className="titlebar-no-drag flex items-center gap-1.5 shrink-0">
              <GlobalSearch variant="header" />

              <RemindersPopover
                onNavigateTasks={() => onNavigate('tasks')}
                onNavigateCalendar={() => onNavigate('calendar')}
              />

              {(isMobile || navMode === 'top') && (
                <>
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    aria-label={themeToggleLabel}
                    title={themeToggleLabel}
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-muted hover:text-ink hover:bg-inset/80 transition-colors shrink-0"
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={theme}
                        initial={{ rotate: -45, opacity: 0 }}
                        animate={{ rotate: 0, opacity: 1 }}
                        exit={{ rotate: 45, opacity: 0 }}
                        transition={{ duration: 0.16 }}
                        className="flex items-center justify-center"
                      >
                        {theme === 'dark' ? (
                          <Sun className="w-[16px] h-[16px]" strokeWidth={1.75} />
                        ) : (
                          <Moon className="w-[16px] h-[16px]" strokeWidth={1.75} />
                        )}
                      </motion.span>
                    </AnimatePresence>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    aria-label={settingsLabel}
                    aria-current={activeSection === 'settings' ? 'page' : undefined}
                    title={settingsTitle}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                      activeSection === 'settings'
                        ? 'glass-pill-active'
                        : 'text-muted hover:text-ink hover:bg-inset/80'
                    }`}
                  >
                    <Settings className="w-[16px] h-[16px]" strokeWidth={1.75} />
                  </button>
                </>
              )}

              {isTauriRuntime() && (
                <div className="flex items-center gap-0.5 pl-1.5 ml-0.5 border-l border-line/60">
                  <button
                    type="button"
                    onClick={() => win('minimize')}
                    aria-label={tr(locale, 'Minimize', 'Свернуть', 'Згорнути')}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-inset/80 hover:text-ink transition-colors"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => win('toggleMaximize')}
                    aria-label={
                      isMaximized
                        ? tr(locale, 'Restore', 'Восстановить', 'Відновити')
                        : tr(locale, 'Maximize', 'Развернуть', 'Розгорнути')
                    }
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-inset/80 hover:text-ink transition-colors"
                  >
                    {isMaximized ? (
                      <svg
                        viewBox="0 0 12 12"
                        className="w-3 h-3"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.2"
                        aria-hidden="true"
                      >
                        <rect x="2" y="4" width="6" height="6" rx="1" />
                        <path d="M4 4V2.8A.8.8 0 0 1 4.8 2H9.2A.8.8 0 0 1 10 2.8V7.2A.8.8 0 0 1 9.2 8H8" />
                      </svg>
                    ) : (
                      <Square className="w-3 h-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => win('close')}
                    aria-label={tr(locale, 'Close to tray', 'Свернуть в трей', 'Згорнути в трей')}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-danger/15 hover:text-danger transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </header>
        </div>

        {/* Body row: optional desktop side rail + scrollable workspace */}
        <div className="relative flex-1 min-h-0 flex">
          {!isMobile && (navMode === 'sidebar-autohide' || navMode === 'sidebar-pinned') && (
            <NavigationRail
              variant={navMode}
              activeSection={activeSection}
              onNavigate={onNavigate}
              theme={theme}
              onToggleTheme={onToggleTheme}
            />
          )}

          <div
            className={`workspace-scroll relative flex-1 min-w-0 overflow-y-auto ${
              isMobile ? 'pb-20' : navMode === 'sidebar-autohide' ? 'md:pl-[46px]' : ''
            }`}
          >
            <div className="sky-content max-w-[1480px] mx-auto px-4 sm:px-5 md:px-7 pt-5 pb-6">
              {activeSection !== 'overview' && (
                <div className="mb-5">
                  <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">{title}</h1>
                  <p className="text-sm text-muted dark:text-ink mt-0.5">{subtitle}</p>
                </div>
              )}
              <main id="main-content" tabIndex={-1} className="outline-none">
                {children}
              </main>
            </div>
          </div>
        </div>

        {/* Mobile bottom tab bar (< 768px) */}
        {isMobile && (
          <NavigationRail activeSection={activeSection} onNavigate={onNavigate} variant="mobile-bar" />
        )}
      </div>
    </div>
  );
};
