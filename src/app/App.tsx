import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { AlertCircle, LoaderCircle, Monitor, RotateCcw } from 'lucide-react';
import { hasOpenSoftModal } from '../components/ui/SoftModal';
import { isTauriRuntime } from '../db/client';
import { OverviewBentoPage } from '../features/overview/OverviewBentoPage';
import { monobankSyncService } from '../services/banking/MonobankSyncService';
import { seedService } from '../services/SeedService';
import { matchesCombo } from './hotkeys';
import { loadStoredLocale, tr } from './i18n';
import { Layout } from './Layout';
import { LifeOSProvider, ThemeMode } from './LifeOSContext';
import { NavSection } from './navigation';
import { ScreenErrorBoundary } from './ScreenErrorBoundary';
import { useFinanceStore, useUIStore } from '../stores';

import { installCardMotion } from '../components/bento/cardMotion';
import '../styles/controls.css';

const TasksBentoPage = lazy(() =>
  import('../features/journal/TasksBentoPage').then((m) => ({ default: m.TasksBentoPage }))
);
const CalendarPage = lazy(() =>
  import('../features/calendar/CalendarPage').then((m) => ({ default: m.CalendarPage }))
);
const BankingBentoPage = lazy(() =>
  import('../features/finance/BankingBentoPage').then((m) => ({ default: m.BankingBentoPage }))
);
const NotesBentoPage = lazy(() =>
  import('../features/notes/NotesBentoPage').then((m) => ({ default: m.NotesBentoPage }))
);
const AnalyticsPage = lazy(() =>
  import('../features/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);
const SettingsPage = lazy(() =>
  import('../features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

let initialization: Promise<void> | undefined;
const initializeData = () =>
  (initialization ??= seedService.ensureInitialData(loadStoredLocale()).catch((error) => {
    initialization = undefined;
    throw error;
  }));

const LoadingState: React.FC<{ message: string }> = ({ message }) => (
  <div
    role="status"
    aria-live="polite"
    className="flex min-h-[320px] flex-col items-center justify-center gap-4 px-6 text-center"
  >
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-card border border-accent/60 text-accent-ink">
      <LoaderCircle size={22} className="animate-spin" aria-hidden="true" />
    </div>
    <p className="text-xs text-muted">{message}</p>
  </div>
);

type DocWithViewTransition = Document & {
  startViewTransition?: (cb: () => void) => void;
};

const GlobalHotkeyListener: React.FC = () => {
  const hotkeys = useUIStore((s) => s.hotkeys);
  const isRecordingHotkey = useUIStore((s) => s.isRecordingHotkey);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const navigate = useUIStore((s) => s.navigate);
  const openQuickExpense = useUIStore((s) => s.openQuickExpense);

  useEffect(() => {
    if (!hotkeys.enabled || isRecordingHotkey) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isRecordingHotkey || hasOpenSoftModal()) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      const b = hotkeys.bindings;
      if (matchesCombo(e, b.focus_search)) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('tauri-os:focus-search'));
        return;
      }
      if (isTyping && !(e.ctrlKey && !e.altKey)) return;

      if (matchesCombo(e, b.nav_overview)) {
        e.preventDefault();
        navigate('overview');
      } else if (matchesCombo(e, b.nav_tasks)) {
        e.preventDefault();
        navigate('tasks');
      } else if (matchesCombo(e, b.nav_calendar)) {
        e.preventDefault();
        navigate('calendar');
      } else if (matchesCombo(e, b.nav_banking)) {
        e.preventDefault();
        navigate('banking');
      } else if (matchesCombo(e, b.nav_notes)) {
        e.preventDefault();
        navigate('notes');
      } else if (matchesCombo(e, b.nav_analytics)) {
        e.preventDefault();
        navigate('analytics');
      } else if (matchesCombo(e, b.nav_settings)) {
        e.preventDefault();
        navigate('settings');
      } else if (matchesCombo(e, b.toggle_theme)) {
        e.preventDefault();
        toggleTheme();
      } else if (matchesCombo(e, b.quick_expense)) {
        e.preventDefault();
        openQuickExpense();
      } else if (matchesCombo(e, b.new_task)) {
        e.preventDefault();
        navigate('tasks');
        window.setTimeout(() => {
          document.getElementById('quick-add-task-input')?.focus();
        }, 120);
      } else if (matchesCombo(e, b.new_note)) {
        e.preventDefault();
        useUIStore.getState().openNewNote();
      } else if (matchesCombo(e, b.open_calendar)) {
        e.preventDefault();
        navigate('calendar');
      } else if (matchesCombo(e, b.sync_banks)) {
        e.preventDefault();
        void (async () => {
          const { monobank, privatbank, triggerMonobankSync, triggerPrivatBankSync } =
            useFinanceStore.getState();
          if (monobank.connected && !monobank.syncing) {
            const check = await monobankSyncService.canSyncNow().catch(() => ({ allowed: false }));
            if (check.allowed) await triggerMonobankSync().catch(() => {});
          }
          if (privatbank.connected && !privatbank.syncing) {
            await triggerPrivatBankSync().catch(() => {});
          }
        })();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hotkeys, isRecordingHotkey, navigate, toggleTheme, openQuickExpense]);

  useEffect(() => {
    const onOpenCalendar = () => {
      navigate('calendar');
    };
    window.addEventListener('tauri-os:open-calendar', onOpenCalendar);
    return () => window.removeEventListener('tauri-os:open-calendar', onOpenCalendar);
  }, [navigate]);

  return null;
};

export const App: React.FC = () => {
  useEffect(installCardMotion, []);
  const [section, setSection] = useState<NavSection>('overview');
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('lifeos_theme_mode');
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
      return 'system';
    } catch {
      return 'system';
    }
  });
  const [systemDark, setSystemDark] = useState<boolean>(
    () =>
      typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  );
  const theme: 'light' | 'dark' = themeMode === 'system' ? (systemDark ? 'dark' : 'light') : themeMode;
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const bootLocale = loadStoredLocale();

  const applyThemeDom = useCallback((nextMode: ThemeMode, sysDark: boolean) => {
    const resolved = nextMode === 'system' ? (sysDark ? 'dark' : 'light') : nextMode;
    document.documentElement.classList.toggle('dark', resolved === 'dark');
    try {
      localStorage.setItem('lifeos_theme_mode', nextMode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const changeThemeMode = useCallback(
    (nextMode: ThemeMode) => {
      const doc = document as DocWithViewTransition;
      const update = () => {
        applyThemeDom(nextMode, systemDark);
        setThemeModeState(nextMode);
      };
      if (doc.startViewTransition && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        doc.startViewTransition(update);
      } else {
        update();
      }
    },
    [applyThemeDom, systemDark]
  );

  useEffect(() => {
    applyThemeDom(themeMode, systemDark);
  }, [applyThemeDom, themeMode, systemDark]);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!isTauriRuntime()) {
        setBootError(
          tr(
            loadStoredLocale(),
            'Your data stays on this device. Open TauriOS on Windows to use your tasks, notes and finances.',
            'Ваши данные хранятся на этом устройстве. Откройте TauriOS на Windows для работы с задачами и финансами.',
            'Ваші дані зберігаються на цьому пристрої. Відкрийте TauriOS у Windows для роботи із завданнями та фінансами.'
          )
        );
        setReady(true);
        return;
      }
      try {
        await initializeData();
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : 'SQLite initialization error');
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bootAttempt]);

  const toggleTheme = useCallback(
    () => changeThemeMode(theme === 'dark' ? 'light' : 'dark'),
    [changeThemeMode, theme]
  );

  return (
    <MotionConfig reducedMotion="user">
      <LifeOSProvider
        section={section}
        onNavigate={setSection}
        theme={theme}
        themeMode={themeMode}
        onChangeThemeMode={changeThemeMode}
        onToggleTheme={toggleTheme}
        dataReady={ready && !bootError}
      >
        <GlobalHotkeyListener />
        <Layout activeSection={section} onNavigate={setSection} theme={theme} onToggleTheme={toggleTheme}>
          {!ready ? (
            <LoadingState
              message={tr(
                bootLocale,
                'Opening your workspace…',
                'Открываем рабочее пространство…',
                'Відкриваємо робочий простір…'
              )}
            />
          ) : bootError ? (
            <section role="alert" className="mx-auto my-12 max-w-lg bento-card p-8 text-center">
              <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-info/10 text-info">
                {isTauriRuntime() ? <AlertCircle size={26} /> : <Monitor size={26} />}
              </div>
              <h2 className="text-lg font-semibold text-ink">
                {isTauriRuntime()
                  ? tr(
                      bootLocale,
                      'Unable to open your data',
                      'Не удалось открыть базу данных',
                      'Не вдалося відкрити базу даних'
                    )
                  : tr(
                      bootLocale,
                      'Open TauriOS on Windows',
                      'Откройте TauriOS на Windows',
                      'Відкрийте TauriOS у Windows'
                    )}
              </h2>
              <p className="mt-3 text-xs leading-relaxed text-muted">{bootError}</p>
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={() => {
                    setBootError(null);
                    setReady(false);
                    setBootAttempt((attempt) => attempt + 1);
                  }}
                  className="mt-6 inline-flex items-center gap-2 rounded-xl bg-ink px-5 py-2.5 text-xs font-semibold text-canvas hover:opacity-90"
                >
                  <RotateCcw size={15} />
                  {tr(bootLocale, 'Try again', 'Повторить', 'Повторити')}
                </button>
              )}
            </section>
          ) : (
            <ScreenErrorBoundary key={section}>
              <motion.div
                key={section}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'opacity, transform' }}
              >
                <Suspense
                  fallback={
                    <LoadingState
                      message={tr(bootLocale, 'Loading view…', 'Загрузка раздела…', 'Завантаження розділу…')}
                    />
                  }
                >
                  {section === 'overview' && <OverviewBentoPage />}
                  {section === 'tasks' && <TasksBentoPage />}
                  {section === 'calendar' && <CalendarPage />}
                  {section === 'banking' && <BankingBentoPage />}
                  {section === 'notes' && <NotesBentoPage />}
                  {section === 'analytics' && <AnalyticsPage />}
                  {section === 'settings' && <SettingsPage />}
                </Suspense>
              </motion.div>
            </ScreenErrorBoundary>
          )}
        </Layout>
      </LifeOSProvider>
    </MotionConfig>
  );
};
