import React, { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { motion } from 'framer-motion';
import { Minus, RefreshCw, Square, X } from 'lucide-react';
import { WorkspaceBackdrop } from '../components/layout/WorkspaceBackdrop';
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
    en: "Here's what's happening in your Tauri OS today.",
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
  if (locale === 'ru') return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
  if (locale === 'uk') return h < 5 ? 'Доброї ночі' : h < 12 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора';
  return h < 5 ? 'Good Night' : h < 12 ? 'Good Morning' : h < 18 ? 'Good Afternoon' : 'Good Evening';
};

export const Layout: React.FC<LayoutProps> = ({ activeSection, onNavigate, theme, onToggleTheme, children }) => {
  const locale = useUIStore((s) => s.locale);
  const rawUserName = useUIStore((s) => s.userName);
  const autoHide = useUIStore((s) => s.backdrop.autoHideRail);
  const openBanksSettings = useUIStore((s) => s.openBanksSettings);
  const monobank = useFinanceStore((s) => s.monobank);
  const privatbank = useFinanceStore((s) => s.privatbank);
  const triggerMonobankSync = useFinanceStore((s) => s.triggerMonobankSync);
  const triggerPrivatBankSync = useFinanceStore((s) => s.triggerPrivatBankSync);

  const [nowTick, setNowTick] = useState(() => Date.now());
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

  const cooldownSec = Math.max(0, Math.ceil((monobank.cooldownUntil - nowTick) / 1000));
  const anyBankConnected = monobank.connected || privatbank.connected;
  const anyBankSyncing = monobank.syncing || privatbank.syncing;

  useEffect(() => {
    if (!monobank.connected || monobank.cooldownUntil <= Date.now()) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= monobank.cooldownUntil) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [monobank.connected, monobank.cooldownUntil]);

  const win = (action: 'minimize' | 'toggleMaximize' | 'close') => {
    if (isTauriRuntime()) void getCurrentWindow()[action]();
  };

  const statusBadgeText =
    monobank.connected && privatbank.connected
      ? 'SQLite + Banks'
      : monobank.connected
      ? 'SQLite + Monobank'
      : privatbank.connected
      ? 'SQLite + PrivatBank'
      : 'SQLite Local';

  return (
    <div className="lifeos-shell relative h-screen w-screen overflow-hidden bg-canvas text-ink flex">
      <WorkspaceBackdrop />
      <a href="#main-content" className="skip-to-content">
        {tr(locale, 'Skip to content', 'К содержимому', 'До вмісту')}
      </a>

      <NavigationRail
        activeSection={activeSection}
        onNavigate={onNavigate}
        theme={theme}
        onToggleTheme={onToggleTheme}
      />

      {/* Main column */}
      <div className={`relative z-10 flex-1 min-w-0 flex flex-col ${autoHide ? 'md:pl-[44px]' : ''}`}>
        {/* Invisible drag strip with window controls */}
        <div data-tauri-drag-region className="titlebar-drag h-7 shrink-0 flex items-center justify-end pr-2">
          {isTauriRuntime() && (
            <div className="window-controls titlebar-no-drag flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => win('minimize')}
                aria-label="Minimize"
                className="w-9 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-inset hover:text-ink transition-colors"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => win('toggleMaximize')}
                aria-label="Maximize"
                className="w-9 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-inset hover:text-ink transition-colors"
              >
                <Square className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => win('close')}
                aria-label="Close to tray"
                className="w-9 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-danger/15 hover:text-danger transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="workspace-scroll relative flex-1 overflow-y-auto">
          <div className="max-w-[1480px] mx-auto px-5 md:px-7 pb-6">
            {/* Single compact unified header */}
            <header className="flex flex-wrap md:flex-nowrap items-center gap-3 pt-0.5 pb-4">
              <motion.div
                key={activeSection + locale}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="min-w-0 shrink-0 flex flex-col"
              >
                <div className="flex items-center gap-2.5">
                  <h1 className="text-[20px] md:text-[22px] font-medium tracking-[-0.015em] leading-tight truncate">
                    {title}
                  </h1>
                  <span className="glass-bar hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium text-accent-ink">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent-ink" />
                    {statusBadgeText}
                  </span>
                </div>
                <p className="hidden xl:block text-[12px] text-muted truncate mt-0.5">{subtitle}</p>
              </motion.div>

              <div className="flex-1 flex justify-center min-w-[180px]">
                <GlobalSearch />
              </div>

              <div className="ml-auto shrink-0 flex items-center gap-2 titlebar-no-drag">
                {anyBankConnected && (
                  <button
                    type="button"
                    disabled={!anyBankSyncing && monobank.connected && !privatbank.connected && cooldownSec > 0}
                    onClick={() => {
                      if (anyBankSyncing) {
                        openBanksSettings();
                      } else {
                        if (monobank.connected && cooldownSec === 0) void triggerMonobankSync().catch(() => {});
                        if (privatbank.connected) void triggerPrivatBankSync().catch(() => {});
                      }
                    }}
                    title={
                      monobank.progress
                        ? `${monobank.progress.currentChunk}/${monobank.progress.totalChunks} · ${monobank.progress.currentRangeLabel}`
                        : privatbank.progress
                        ? `${privatbank.progress.currentChunk}/${privatbank.progress.totalChunks} · ${privatbank.progress.currentRangeLabel}`
                        : tr(locale, 'Sync connected banks', 'Синхронизировать банки', 'Синхронізувати банки')
                    }
                    className="glass-bar inline-flex items-center gap-1.5 h-10 px-3 rounded-2xl border text-xs font-medium text-ink hover:border-accent-ink/50 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-accent-ink ${anyBankSyncing ? 'animate-spin' : ''}`} />
                    <span className="hidden lg:inline tabular-nums">
                      {monobank.progress
                        ? `${monobank.progress.currentChunk}/${monobank.progress.totalChunks}`
                        : privatbank.progress
                        ? `${privatbank.progress.currentChunk}/${privatbank.progress.totalChunks}`
                        : anyBankSyncing
                        ? tr(locale, 'Syncing…', 'Синхр…', 'Синхр…')
                        : monobank.connected && !privatbank.connected && cooldownSec > 0
                        ? `${cooldownSec}s`
                        : tr(locale, 'Sync', 'Банки', 'Банки')}
                    </span>
                  </button>
                )}

                <RemindersPopover onNavigateTasks={() => onNavigate('tasks')} />

                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  aria-label={tr(locale, 'Profile & settings', 'Профиль и настройки', 'Профіль і налаштування')}
                  className="glass-bar hidden sm:flex items-center gap-2 h-10 pl-1.5 pr-3.5 rounded-2xl border hover:border-line transition-colors"
                >
                  <span className="w-7 h-7 rounded-xl bg-accent/40 text-accent-ink flex items-center justify-center text-xs font-semibold">
                    {(userName || 'T').slice(0, 1).toUpperCase()}
                  </span>
                  <span className="text-[13px]">{userName || tr(locale, 'Profile', 'Профиль', 'Профіль')}</span>
                </button>
              </div>
            </header>

            <main id="main-content" tabIndex={-1} className="outline-none">
              {children}
            </main>
          </div>
        </div>
      </div>
    </div>
  );
};
