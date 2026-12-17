import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AnimatePresence, motion } from 'framer-motion';
import { addDays, format, subDays } from 'date-fns';
import {
  BarChart3,
  Bell,
  CheckSquare,
  FileText,
  LayoutGrid,
  LucideIcon,
  Minus,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Square,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { WorkspaceBackdrop } from '../components/layout/WorkspaceBackdrop';
import { isTauriRuntime } from '../db/client';
import { noteRepository } from '../repositories/NoteRepository';
import { reminderRepository } from '../repositories/ReminderRepository';
import { taskRepository } from '../repositories/TaskRepository';
import { Reminder } from '../types/tasks';
import { HotkeyActionId } from './hotkeys';
import { tr } from './i18n';
import { useLifeOS } from './LifeOSContext';
import { Locale, NAV_ITEMS, NavSection } from './navigation';

interface LayoutProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  children: React.ReactNode;
}

const ICONS: Record<NavSection, LucideIcon> = {
  overview: LayoutGrid,
  tasks: CheckSquare,
  banking: Wallet,
  notes: FileText,
  analytics: BarChart3,
  settings: Settings,
};

const NAV_HOTKEY_MAP: Record<NavSection, HotkeyActionId> = {
  overview: 'nav_overview',
  tasks: 'nav_tasks',
  banking: 'nav_banking',
  notes: 'nav_notes',
  analytics: 'nav_analytics',
  settings: 'nav_settings',
};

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

/** Transparent-center 5-petal pinwheel brand mark. */
const BrandMark: React.FC = () => {
  const maskId = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 32 32" className="w-6 h-6 shrink-0" aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect width="32" height="32" fill="white" />
          <circle cx="16" cy="16" r="2.6" fill="black" />
        </mask>
      </defs>
      <g mask={`url(#${maskId})`}>
        {[0, 72, 144, 216, 288].map((r) => (
          <path
            key={r}
            d="M16 16 C 14 9, 17 4, 22 4 C 22 10, 20 14, 16 16 Z"
            fill="currentColor"
            transform={`rotate(${r} 16 16)`}
          />
        ))}
      </g>
    </svg>
  );
};

const greeting = (locale: Locale) => {
  const h = new Date().getHours();
  if (locale === 'ru') return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
  if (locale === 'uk') return h < 5 ? 'Доброї ночі' : h < 12 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора';
  return h < 5 ? 'Good Night' : h < 12 ? 'Good Morning' : h < 18 ? 'Good Afternoon' : 'Good Evening';
};

interface SearchHit {
  id: string;
  kind: 'task' | 'note';
  title: string;
  meta: string;
}

/** Global search across tasks (±1 year) and notes. Uses configured shortcut event. */
const GlobalSearch: React.FC = () => {
  const { locale, navigate, setActiveNoteId, revision } = useLifeOS();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState<SearchHit[] | null>(null);
  const [cursor, setCursor] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadedRevision = useRef(-1);

  const ensureIndex = useCallback(async () => {
    if (!isTauriRuntime() || loadedRevision.current === revision) return;
    loadedRevision.current = revision;
    try {
      const now = new Date();
      const [tasks, notes] = await Promise.all([
        taskRepository.findByDateRange(format(subDays(now, 365), 'yyyy-MM-dd'), format(addDays(now, 365), 'yyyy-MM-dd')),
        noteRepository.findAll(),
      ]);
      const seen = new Set<string>();
      const hits: SearchHit[] = [];
      const untitled = tr(locale, 'Untitled', 'Без названия', 'Без назви');
      tasks.forEach((t) => {
        if (t.isVirtualOccurrence || seen.has(t.id)) return;
        seen.add(t.id);
        hits.push({ id: t.id, kind: 'task', title: t.title, meta: `${t.scheduled_date} · ${t.status.replace('_', ' ')}` });
      });
      notes.forEach((n) => hits.push({ id: n.id, kind: 'note', title: n.title || untitled, meta: `${n.notebook} · ${n.content.replace(/\s+/g, ' ').slice(0, 60)}` }));
      setIndex(hits);
    } catch {
      loadedRevision.current = -1;
    }
  }, [revision, locale]);

  useEffect(() => {
    const onFocusSearch = () => {
      inputRef.current?.focus();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('tauri-os:focus-search', onFocusSearch);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('tauri-os:focus-search', onFocusSearch);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !index) return [];
    return index.filter((h) => h.title.toLowerCase().includes(q) || h.meta.toLowerCase().includes(q)).slice(0, 8);
  }, [query, index]);

  useEffect(() => setCursor(0), [query]);

  const pick = (hit: SearchHit) => {
    if (hit.kind === 'note') {
      setActiveNoteId(hit.id);
      navigate('notes');
    } else navigate('tasks');
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div ref={wrapRef} className="relative w-full max-w-md titlebar-no-drag">
      <label className="glass-bar search-shell flex items-center gap-2.5 h-10 px-3.5 rounded-2xl border cursor-text">
        <Search className="w-4 h-4 text-muted shrink-0" strokeWidth={1.75} />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => { setOpen(true); void ensureIndex(); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, Math.max(0, results.length - 1))); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
            if (e.key === 'Enter' && results[cursor]) pick(results[cursor]);
            if (e.key === 'Escape') { setOpen(false); setQuery(''); inputRef.current?.blur(); }
          }}
          placeholder={tr(locale, 'Search tasks & notes...', 'Поиск задач и заметок...', 'Пошук завдань і нотаток...')}
          aria-label={tr(locale, 'Search', 'Поиск', 'Пошук')}
          className="flex-1 min-w-0 bg-transparent text-[13px] outline-none placeholder:text-faint"
        />
        {query && (
          <button
            type="button"
            onClick={() => { setQuery(''); setOpen(false); }}
            aria-label={tr(locale, 'Clear search', 'Очистить поиск', 'Очистити пошук')}
            className="text-muted hover:text-ink shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </label>

      <AnimatePresence>
        {open && query.trim() && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -4 }}
            transition={{ duration: 0.17, ease: [0.16, 1, 0.3, 1] }}
            style={{ willChange: 'transform, opacity', transformOrigin: 'top center' }}
            className="glass-bar absolute z-50 left-0 right-0 mt-2 rounded-2xl border shadow-pop p-1.5"
            role="listbox"
          >
            {results.length === 0 ? (
              <p className="px-3 py-4 text-sm text-muted">
                {index ? tr(locale, 'No matches', 'Ничего не найдено', 'Нічого не знайдено') : '…'}
              </p>
            ) : (
              results.map((hit, i) => (
                <button
                  key={`${hit.kind}-${hit.id}`}
                  type="button"
                  role="option"
                  aria-selected={i === cursor}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => pick(hit)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left ${i === cursor ? 'bg-inset' : ''}`}
                >
                  {hit.kind === 'note' ? <FileText className="w-4 h-4 text-muted" /> : <CheckSquare className="w-4 h-4 text-muted" />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm truncate">{hit.title}</span>
                    <span className="block text-xs text-muted truncate">{hit.meta}</span>
                  </span>
                </button>
              ))
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

type UpcomingReminder = Reminder & { task_title: string; scheduled_date: string };

const RemindersPopover: React.FC<{ onNavigateTasks: () => void }> = ({ onNavigateTasks }) => {
  const { locale, snapshot, revision } = useLifeOS();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<UpcomingReminder[]>([]);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next && isTauriRuntime()) {
      setLoading(true);
      void reminderRepository
        .findUpcoming(6)
        .then(setItems)
        .catch(() => setItems([]))
        .finally(() => setLoading(false));
    }
  };

  useEffect(() => {
    if (!open || !isTauriRuntime()) return;
    void reminderRepository.findUpcoming(6).then(setItems).catch(() => {});
  }, [revision, open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={tr(locale, 'Reminders', 'Напоминания', 'Нагадування')}
        aria-expanded={open}
        title={
          snapshot.upcomingRemindersCount > 0
            ? `${snapshot.upcomingRemindersCount} ${tr(locale, 'upcoming reminders', 'напоминаний', 'нагадувань')}`
            : tr(locale, 'Reminders', 'Напоминания', 'Нагадування')
        }
        className="glass-bar relative w-10 h-10 rounded-2xl border flex items-center justify-center text-muted hover:text-ink hover:border-line transition-colors"
      >
        <Bell className="w-[17px] h-[17px]" strokeWidth={1.75} />
        {snapshot.upcomingRemindersCount > 0 && (
          <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-accent ring-2 ring-card" />
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ duration: 0.17, ease: [0.16, 1, 0.3, 1] }}
            style={{ willChange: 'transform, opacity', transformOrigin: 'top right' }}
            className="glass-bar absolute right-0 z-50 mt-2 w-72 rounded-2xl border shadow-pop p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-medium text-ink">
                {tr(locale, 'Upcoming Reminders', 'Напоминания', 'Нагадування')}
              </span>
              <span className="text-[11px] text-muted tabular">
                {snapshot.upcomingRemindersCount}
              </span>
            </div>

            {loading && items.length === 0 ? (
              <p className="px-1 py-3 text-xs text-muted">…</p>
            ) : items.length === 0 ? (
              <p className="px-1 py-3 text-xs text-muted">
                {tr(locale, 'No upcoming reminders.', 'Нет активных напоминаний.', 'Немає активних нагадувань.')}
              </p>
            ) : (
              <ul className="divide-y divide-line max-h-56 overflow-y-auto">
                {items.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onNavigateTasks();
                      }}
                      className="w-full text-left bento-row px-2 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="min-w-0">
                        <span className="block text-xs text-ink truncate">{r.task_title}</span>
                        <span className="block text-[11px] text-muted">
                          {format(new Date(r.trigger_at), 'dd MMM · HH:mm')}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNavigateTasks();
              }}
              className="w-full h-8 rounded-xl bg-inset border border-line/70 text-xs text-ink hover:border-accent-ink/50 transition-colors"
            >
              {tr(locale, 'Open Tasks & Calendar', 'Открыть задачи и календарь', 'Відкрити завдання й календар')}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const Layout: React.FC<LayoutProps> = ({ activeSection, onNavigate, theme, onToggleTheme, children }) => {
  const {
    locale,
    userName: rawUserName,
    monobank,
    privatbank,
    triggerMonobankSync,
    triggerPrivatBankSync,
    openBanksSettings,
    backdrop,
    hotkeys,
  } = useLifeOS();
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [railExpanded, setRailExpanded] = useState(false);
  const leaveTimerRef = useRef<number | null>(null);
  const autoHide = backdrop.autoHideRail;
  const isExpanded = autoHide && railExpanded;
  const userName = rawUserName.trim();
  const activeItem = NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];

  const label = (id: NavSection) => {
    const item = NAV_ITEMS.find((n) => n.id === id)!;
    if (locale === 'ru') return item.labelRu;
    if (locale === 'uk') return item.labelUk;
    return item.labelEn;
  };
  const title = activeSection === 'overview' ? `${greeting(locale)}${userName ? `, ${userName}` : ''}` : label(activeItem.id);
  const subtitle = SUBTITLES[activeSection][locale];
  const mainNav = NAV_ITEMS.filter((n) => n.id !== 'settings');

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

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
    };
  }, []);

  const openRail = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    if (autoHide) setRailExpanded(true);
  };

  const scheduleCloseRail = () => {
    if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = window.setTimeout(() => {
      setRailExpanded(false);
      leaveTimerRef.current = null;
    }, 130);
  };

  const railButton = (id: NavSection) => {
    const Icon = ICONS[id];
    const active = id === activeSection;
    const shortcutCombo = hotkeys.enabled ? hotkeys.bindings[NAV_HOTKEY_MAP[id]] : '';
    return (
      <button
        key={id}
        type="button"
        onClick={() => onNavigate(id)}
        title={shortcutCombo ? `${label(id)} (${shortcutCombo})` : label(id)}
        aria-label={label(id)}
        aria-current={active ? 'page' : undefined}
        className={`relative rounded-xl flex items-center transition-colors ${
          isExpanded ? 'w-full h-9 justify-start px-2.5 gap-2.5' : 'w-9 h-9 justify-center'
        } ${active ? 'text-canvas' : 'text-muted hover:text-ink hover:bg-inset'}`}
      >
        {active && (
          <motion.span
            layoutId="rail-active"
            transition={{ type: 'spring', stiffness: 540, damping: 38 }}
            className="absolute inset-0 rounded-xl bg-ink"
          />
        )}
        <Icon className="relative z-10 w-[17px] h-[17px] shrink-0" strokeWidth={1.65} />
        {isExpanded && (
          <span className="rail-label relative z-10 text-[12.5px] font-medium truncate">
            {label(id)}
          </span>
        )}
      </button>
    );
  };

  const railClasses = autoHide
    ? `app-rail glass-bar relative z-30 shrink-0 flex flex-col transition-[width,transform,opacity,box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] md:absolute md:left-0 md:top-1/2 md:-translate-y-1/2 md:h-auto md:max-h-[calc(100dvh-48px)] md:overflow-y-auto md:rounded-r-2xl md:border md:border-l-0 ${
        isExpanded
          ? 'md:w-[168px] lg:w-[176px] md:translate-x-0 md:opacity-100 md:shadow-pop md:items-stretch md:px-2.5 md:py-3 md:gap-2'
          : 'md:w-[54px] md:-translate-x-[10px] md:opacity-55 md:items-end md:pr-[4px] md:py-2.5 md:gap-2'
      }`
    : 'app-rail glass-bar relative z-10 shrink-0 w-[64px] h-full flex flex-col items-center py-4 gap-4 border-r';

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

      {/* Left icon rail (compact floating dock that expands smoothly on hover) */}
      <aside
        onMouseEnter={openRail}
        onMouseLeave={scheduleCloseRail}
        onFocus={openRail}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) scheduleCloseRail();
        }}
        className={railClasses}
      >
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className={`rail-logo text-ink flex items-center shrink-0 ${
            isExpanded ? 'px-2 py-0.5 gap-2.5' : 'w-9 h-9 justify-center'
          }`}
          aria-label="Tauri OS"
        >
          <BrandMark />
          {isExpanded && <span className="rail-label text-[14px] font-semibold tracking-tight">Tauri OS</span>}
        </button>
        {!autoHide && <div className="rail-spacer flex-1" />}
        <nav
          aria-label="Primary navigation"
          className={`flex flex-col gap-1 ${
            autoHide ? 'border-t border-line/60 pt-2' : ''
          } ${isExpanded ? 'items-stretch' : 'items-center'}`}
        >
          {mainNav.map((n) => railButton(n.id))}
        </nav>
        {!autoHide && <div className="rail-spacer flex-1" />}
        <div
          className={`rail-bottom flex flex-col gap-1 pt-2 border-t border-line/60 ${
            isExpanded ? 'items-stretch' : 'items-center'
          }`}
        >
          {railButton('settings')}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === 'dark'
                ? tr(locale, 'Switch to light theme', 'Переключить на светлую тему', 'Перемкнути на світлу тему')
                : tr(locale, 'Switch to dark theme', 'Переключить на тёмную тему', 'Перемкнути на темну тему')
            }
            title={
              theme === 'dark'
                ? tr(locale, 'Light mode', 'Светлая тема', 'Світла тема')
                : tr(locale, 'Dark mode', 'Тёмная тема', 'Темна тема')
            }
            className={`rounded-xl flex items-center text-muted hover:text-ink hover:bg-inset transition-colors ${
              isExpanded ? 'w-full h-9 justify-start px-2.5 gap-2.5' : 'w-9 h-9 justify-center'
            }`}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={theme}
                initial={{ rotate: -60, opacity: 0 }}
                animate={{ rotate: 0, opacity: 1 }}
                exit={{ rotate: 60, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="shrink-0"
              >
                {theme === 'dark' ? <Sun className="w-[17px] h-[17px]" strokeWidth={1.65} /> : <Moon className="w-[17px] h-[17px]" strokeWidth={1.65} />}
              </motion.span>
            </AnimatePresence>
            {isExpanded && (
              <span className="rail-label text-[12.5px] font-medium truncate">
                {theme === 'dark'
                  ? tr(locale, 'Light mode', 'Светлая тема', 'Світла тема')
                  : tr(locale, 'Dark mode', 'Тёмная тема', 'Темна тема')}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div className={`relative z-10 flex-1 min-w-0 flex flex-col ${autoHide ? 'md:pl-[44px]' : ''}`}>
        {/* Invisible drag strip with window controls */}
        <div data-tauri-drag-region className="titlebar-drag h-7 shrink-0 flex items-center justify-end pr-2">
          {isTauriRuntime() && (
            <div className="window-controls titlebar-no-drag flex items-center gap-0.5">
              <button type="button" onClick={() => win('minimize')} aria-label="Minimize" className="w-9 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-inset hover:text-ink transition-colors">
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => win('toggleMaximize')} aria-label="Maximize" className="w-9 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-inset hover:text-ink transition-colors">
                <Square className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => win('close')} aria-label="Close to tray" className="w-9 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-danger/15 hover:text-danger transition-colors">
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

            <main id="main-content" tabIndex={-1} className="outline-none">{children}</main>
          </div>
        </div>
      </div>
    </div>
  );
};
