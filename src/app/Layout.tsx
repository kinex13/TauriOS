import React from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { format } from 'date-fns';

import { LoaderCircle, Minus, Square, X } from 'lucide-react';
import { WorkspaceBackdrop } from '../components/layout/WorkspaceBackdrop';
import { ToastHost } from '../components/ui/ToastHost';
import { isTauriRuntime } from '../db/client';
import { GlobalSearch } from './components/GlobalSearch';
import { NavigationRail } from './components/NavigationRail';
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
    en: 'Profile, backdrop, banks, categories & shortcuts.',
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
  const autoHide = useUIStore((s) => s.backdrop.autoHideRail);
  const openBanksSettings = useUIStore((s) => s.openBanksSettings);
  const globalSyncStatus = useUIStore((s) => s.globalSyncStatus);
  const lastGlobalSyncAt = useUIStore((s) => s.lastGlobalSyncAt);
  const globalSyncError = useUIStore((s) => s.globalSyncError);
  const messengersSyncing = useUIStore((s) => s.messengersSyncing);
  const monobank = useFinanceStore((s) => s.monobank);
  const privatbank = useFinanceStore((s) => s.privatbank);
  const bankSyncStatus = useFinanceStore((s) => s.bankSyncStatus);
  const bankLastSyncAt = useFinanceStore((s) => s.bankLastSyncAt);
  const bankSyncError = useFinanceStore((s) => s.bankSyncError);

  const userName = rawUserName.trim();
  const activeItem = NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];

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
    ? tr(locale, 'Background sync running…', 'Идёт фоновая синхронизация…', 'Триває фонова синхронізація…')
    : hasSyncError
      ? `${tr(locale, 'Sync issue (check Settings):', 'Ошибка фоновой синхронизации:', 'Помилка фонової синхронізації:')} ${bankSyncError || globalSyncError || ''}`
      : latestSyncIso
        ? `${tr(locale, 'Last auto-sync:', 'Последняя автосинхронизация:', 'Остання автосинхронізація:')} ${format(new Date(latestSyncIso), 'dd.MM HH:mm')}`
        : tr(locale, 'Local SQLite database', 'Локальная база SQLite', 'Локальна база SQLite');

  const win = (action: 'minimize' | 'toggleMaximize' | 'close') => {
    if (isTauriRuntime()) void getCurrentWindow()[action]();
  };

  const statusBadgeText =
    monobank.connected && privatbank.connected
      ? tr(locale, 'SQLite + Banks', 'SQLite + Банки', 'SQLite + Банки')
      : monobank.connected
        ? 'SQLite + Monobank'
        : privatbank.connected
          ? 'SQLite + PrivatBank'
          : tr(locale, 'SQLite Local', 'SQLite локально', 'SQLite локально');

  return (
    <div
      data-section={activeSection}
      data-scene={scene}
      className="lifeos-shell relative isolate h-full w-full bg-canvas text-ink flex"
    >
      <WorkspaceBackdrop />
      <ToastHost />
      <a href="#main-content" className="skip-to-content">
        {tr(locale, 'Skip to content', 'К содержимому', 'До вмісту')}
      </a>

      {!autoHide && (
        <NavigationRail
          activeSection={activeSection}
          onNavigate={onNavigate}
          theme={theme}
          onToggleTheme={onToggleTheme}
        />
      )}

      {/* Main column */}
      <div className="sky-window relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Invisible drag strip with window controls */}
        <div data-tauri-drag-region className="titlebar-drag h-7 shrink-0 flex items-center justify-end pr-2">
          {isTauriRuntime() && (
            <div className="window-controls titlebar-no-drag flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => win('minimize')}
                aria-label={tr(locale, 'Minimize', 'Свернуть', 'Згорнути')}
                className="w-9 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-inset hover:text-ink transition-colors"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => win('toggleMaximize')}
                aria-label={tr(locale, 'Maximize', 'Развернуть', 'Розгорнути')}
                className="w-9 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-inset hover:text-ink transition-colors"
              >
                <Square className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => win('close')}
                aria-label={tr(locale, 'Close to tray', 'Свернуть в трей', 'Згорнути в трей')}
                className="w-9 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-danger/15 hover:text-danger transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="workspace-scroll relative flex-1 overflow-y-auto">
          <div className="sky-content max-w-[1480px] mx-auto px-5 md:px-7 pb-6">
            <header className="sky-header">
              {autoHide ? (
                <NavigationRail
                  activeSection={activeSection}
                  onNavigate={onNavigate}
                  theme={theme}
                  onToggleTheme={onToggleTheme}
                />
              ) : (
                <strong className="mr-auto">TauriOS</strong>
              )}
              <div className="ml-auto shrink-0 flex items-center gap-2 titlebar-no-drag">
                <RemindersPopover onNavigateTasks={() => onNavigate('tasks')} />

                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  aria-label={tr(
                    locale,
                    'Profile & settings',
                    'Профиль и настройки',
                    'Профіль і налаштування'
                  )}
                  className="glass-bar hidden sm:flex items-center gap-2 h-10 pl-1.5 pr-3.5 rounded-2xl border hover:border-line transition-colors"
                >
                  <span className="w-7 h-7 rounded-xl bg-accent/40 text-accent-ink flex items-center justify-center text-xs font-semibold">
                    {(userName || 'T').slice(0, 1).toUpperCase()}
                  </span>
                  <span className="text-[13px]">
                    {userName || tr(locale, 'Profile', 'Профиль', 'Профіль')}
                  </span>
                </button>
              </div>
            </header>
            <div className="sky-status">
              <button
                type="button"
                onClick={openBanksSettings}
                title={syncStatusTooltip}
                aria-label={syncStatusTooltip}
                className="glass-bar hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium text-accent-ink hover:border-accent-ink/50 transition-colors"
              >
                {anySyncing ? (
                  <LoaderCircle className="w-3 h-3 text-accent-ink animate-spin" />
                ) : (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${hasSyncError ? 'bg-warn' : 'bg-accent-ink'}`}
                  />
                )}
                {anySyncing
                  ? tr(locale, 'Syncing…', 'Обновление…', 'Оновлення…')
                  : hasSyncError
                    ? `${statusBadgeText} · ${tr(locale, 'Error', 'Ошибка', 'Помилка')}`
                    : statusBadgeText}
              </button>
            </div>
            {activeSection !== 'overview' && (
              <div className="flex items-center justify-between gap-4 mb-5">
                <div>
                  <h1 className="text-3xl">{title}</h1>
                  <p className="text-sm text-muted">{subtitle}</p>
                </div>
                <GlobalSearch />
              </div>
            )}
            <main id="main-content" tabIndex={-1} className="outline-none">
              {children}
            </main>
          </div>
        </div>
      </div>
    </div>
  );
};
