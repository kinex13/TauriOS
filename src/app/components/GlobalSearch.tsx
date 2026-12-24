import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addDays, format, subDays } from 'date-fns';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Calendar,
  CheckSquare,
  CornerDownLeft,
  FileText,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { isTauriRuntime } from '../../db/client';
import { noteRepository } from '../../repositories/NoteRepository';
import { taskRepository } from '../../repositories/TaskRepository';
import { transactionRepository } from '../../repositories/TransactionRepository';
import { monobankSyncService } from '../../services/banking/MonobankSyncService';
import { useFinanceStore, useNotesStore, useTasksStore, useUIStore } from '../../stores';
import { Locale, NAV_ITEMS } from '../navigation';
import { tr } from '../i18n';

type HitKind = 'action' | 'task' | 'calendar' | 'transaction' | 'note';

interface SearchHit {
  id: string;
  kind: HitKind;
  title: string;
  titleLower: string;
  subtitle?: string;
  trailing?: string;
  searchBlob: string;
  scheduledDate?: string;
  txQuery?: string;
  run?: () => void;
}

interface GlobalSearchProps {
  variant?: 'header' | 'inline';
}

const GROUP_ORDER: HitKind[] = ['action', 'task', 'calendar', 'transaction', 'note'];

function groupLabel(kind: HitKind, locale: Locale): string {
  switch (kind) {
    case 'action':
      return tr(locale, 'Quick actions', 'Быстрые действия', 'Швидкі дії');
    case 'task':
      return tr(locale, 'Tasks', 'Задачи', 'Завдання');
    case 'calendar':
      return tr(locale, 'Calendar events', 'События и календарь', 'Події та календар');
    case 'transaction':
      return tr(locale, 'Transactions', 'Транзакции', 'Транзакції');
    case 'note':
      return tr(locale, 'Notes', 'Заметки', 'Нотатки');
  }
}

function statusLabel(status: string, locale: Locale): string {
  switch (status) {
    case 'done':
      return tr(locale, 'Completed', 'Выполнено', 'Виконано');
    case 'in_progress':
      return tr(locale, 'In progress', 'В работе', 'У роботі');
    case 'cancelled':
      return tr(locale, 'Cancelled', 'Отменено', 'Скасовано');
    default:
      return tr(locale, 'Planned', 'Запланировано', 'Заплановано');
  }
}

function formatShortcutHint(binding: string): string {
  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || '');
  const raw = binding.trim() || 'Ctrl+K';
  if (isMac) {
    return raw.replace(/^Ctrl\+/i, '⌘').replace(/^Cmd\+/i, '⌘');
  }
  return raw;
}

/**
 * Global Command Palette (Ctrl+K / ⌘K) across quick actions, tasks, calendar events,
 * transactions and notes with keyboard navigation, focus trap and focus restoration.
 */
export const GlobalSearch: React.FC<GlobalSearchProps> = memo(({ variant = 'inline' }) => {
  const locale = useUIStore((s) => s.locale);
  const revision = useUIStore((s) => s.revision);
  const navigate = useUIStore((s) => s.navigate);
  const focusSearchBinding = useUIStore((s) => s.hotkeys.bindings.focus_search);
  const setActiveNoteId = useNotesStore((s) => s.setActiveNoteId);

  const isController = variant === 'header';
  const reduceMotion = useReducedMotion();
  const shortcutHint = useMemo(() => formatShortcutHint(focusSearchBinding), [focusSearchBinding]);

  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState<SearchHit[] | null>(null);
  const [cursor, setCursor] = useState(0);

  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const loadedRevision = useRef(-1);

  const ensureIndex = useCallback(async () => {
    if (!isTauriRuntime() || loadedRevision.current === revision) return;
    loadedRevision.current = revision;
    try {
      const now = new Date();
      const [tasks, notes, transactions] = await Promise.all([
        taskRepository.findByDateRange(
          format(subDays(now, 365), 'yyyy-MM-dd'),
          format(addDays(now, 365), 'yyyy-MM-dd')
        ),
        noteRepository.findAll(),
        transactionRepository.findFiltered({ limit: 250 }),
      ]);
      const seen = new Set<string>();
      const hits: SearchHit[] = [];
      const untitled = tr(locale, 'Untitled', 'Без названия', 'Без назви');

      tasks.forEach((t) => {
        if (t.isVirtualOccurrence || seen.has(t.id)) return;
        seen.add(t.id);
        const isCalendarEvent =
          Boolean(t.scheduled_time) ||
          t.recurrence_rule !== 'none' ||
          (Array.isArray(t.reminders) && t.reminders.length > 0);
        const kind: HitKind = isCalendarEvent ? 'calendar' : 'task';
        const subtitle = isCalendarEvent
          ? t.scheduled_time
            ? `${t.scheduled_date} ${t.scheduled_time}`
            : t.scheduled_date
          : statusLabel(t.status, locale);
        const trailing = t.scheduled_date;
        hits.push({
          id: t.id,
          kind,
          title: t.title,
          titleLower: t.title.toLowerCase(),
          subtitle,
          trailing,
          searchBlob: `${t.title} ${subtitle} ${t.scheduled_date}`.toLowerCase(),
          scheduledDate: t.scheduled_date,
        });
      });

      notes.forEach((n) => {
        const title = n.title || untitled;
        const snippet = n.content.replace(/\s+/g, ' ').trim().slice(0, 64);
        hits.push({
          id: n.id,
          kind: 'note',
          title,
          titleLower: title.toLowerCase(),
          subtitle: snippet || n.notebook,
          trailing: n.notebook,
          searchBlob: `${title} ${n.notebook} ${snippet}`.toLowerCase(),
        });
      });

      transactions.forEach((tx) => {
        const title = tx.description || tx.category_name || tx.account_name || untitled;
        const sign = tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : '';
        const dateObj = new Date(tx.occurred_at);
        const dateLabel = Number.isNaN(dateObj.getTime())
          ? tx.occurred_at.slice(0, 10)
          : format(dateObj, 'yyyy-MM-dd');
        const amountLabel = `${sign}${tx.amount} ${tx.currency}`;
        hits.push({
          id: tx.id,
          kind: 'transaction',
          title,
          titleLower: title.toLowerCase(),
          subtitle: tx.account_name || tx.category_name || dateLabel,
          trailing: amountLabel,
          searchBlob: `${title} ${dateLabel} ${amountLabel} ${tx.account_name ?? ''}`.toLowerCase(),
          txQuery: tx.description || '',
        });
      });

      setIndex(hits);
    } catch {
      loadedRevision.current = -1;
    }
  }, [revision, locale]);

  const openPalette = useCallback(() => {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    setOpen(true);
    setCursor(0);
    void ensureIndex();
  }, [ensureIndex]);

  const closePalette = useCallback(() => {
    setOpen(false);
    setQuery('');
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    window.requestAnimationFrame(() => {
      if (prev && document.contains(prev)) {
        prev.focus();
      } else {
        triggerRef.current?.focus();
      }
    });
  }, []);

  useEffect(() => {
    if (!isController) return;
    const onFocusSearch = () => {
      openPalette();
    };
    window.addEventListener('tauri-os:focus-search', onFocusSearch);
    return () => {
      window.removeEventListener('tauri-os:focus-search', onFocusSearch);
    };
  }, [isController, openPalette]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const quickActions = useMemo<SearchHit[]>(() => {
    const items: Array<{ id: string; title: string; subtitle: string; run: () => void }> = [
      {
        id: 'cmd-new-task',
        title: tr(locale, 'New task', 'Новая задача', 'Нове завдання'),
        subtitle: tr(
          locale,
          'Open quick task input',
          'Открыть быстрый ввод задачи',
          'Відкрити швидке додавання'
        ),
        run: () => {
          navigate('tasks');
          window.setTimeout(() => document.getElementById('quick-add-task-input')?.focus(), 120);
        },
      },
      {
        id: 'cmd-open-calendar',
        title: tr(locale, 'Open calendar', 'Открыть календарь', 'Відкрити календар'),
        subtitle: tr(locale, 'Schedule and reminders', 'Расписание и напоминания', 'Розклад і нагадування'),
        run: () => navigate('calendar'),
      },
      {
        id: 'cmd-add-expense',
        title: tr(locale, 'Add expense', 'Добавить расход', 'Додати витрату'),
        subtitle: tr(locale, 'Create a new transaction', 'Создать новую операцию', 'Створити нову операцію'),
        run: () => useUIStore.getState().openQuickExpense(),
      },
      {
        id: 'cmd-new-note',
        title: tr(locale, 'New note', 'Новая заметка', 'Нова нотатка'),
        subtitle: tr(locale, 'Create a new note', 'Создать новую заметку', 'Створити нову нотатку'),
        run: () => useUIStore.getState().openNewNote(),
      },
      {
        id: 'cmd-toggle-theme',
        title: tr(locale, 'Toggle theme', 'Переключить тему', 'Перемкнути тему'),
        subtitle: tr(
          locale,
          'Switch between light and dark',
          'Светлая или тёмная тема',
          'Світла або темна тема'
        ),
        run: () => useUIStore.getState().toggleTheme(),
      },
      {
        id: 'cmd-sync-banks',
        title: tr(locale, 'Sync banks', 'Синхронизировать банки', 'Синхронізувати банки'),
        subtitle: tr(
          locale,
          'Refresh Monobank and PrivatBank',
          'Обновить выписки Monobank и ПриватБанка',
          'Оновити виписки Monobank і ПриватБанку'
        ),
        run: () => {
          void (async () => {
            const { monobank, privatbank, triggerMonobankSync, triggerPrivatBankSync } =
              useFinanceStore.getState();
            if (monobank.connected && !monobank.syncing) {
              const check = await monobankSyncService.canSyncNow().catch(() => ({ allowed: false }));
              if (check.allowed) await triggerMonobankSync();
            }
            if (privatbank.connected && !privatbank.syncing) {
              await triggerPrivatBankSync();
            }
          })();
        },
      },
      ...NAV_ITEMS.filter((item) => item.id !== 'calendar').map((item) => ({
        id: `cmd-nav-${item.id}`,
        title:
          locale === 'ru'
            ? `Перейти: ${item.labelRu}`
            : locale === 'uk'
              ? `Перейти: ${item.labelUk}`
              : `Go to ${item.labelEn}`,
        subtitle: `${item.labelEn} / ${item.labelRu} / ${item.labelUk}`,
        run: () => navigate(item.id),
      })),
    ];
    return items.map((it) => ({
      ...it,
      kind: 'action' as const,
      titleLower: it.title.toLowerCase(),
      searchBlob: `${it.title} ${it.subtitle}`.toLowerCase(),
    }));
  }, [locale, navigate]);

  const groupedResults = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const byKind: Record<HitKind, SearchHit[]> = {
      action: [],
      task: [],
      calendar: [],
      transaction: [],
      note: [],
    };

    if (!q) {
      byKind.action = quickActions.slice(0, 6);
      if (index) {
        for (const h of index) {
          if (byKind[h.kind].length < 3) {
            byKind[h.kind].push(h);
          }
        }
      }
    } else {
      for (const act of quickActions) {
        if (act.searchBlob.includes(q)) {
          byKind.action.push(act);
        }
      }
      if (index) {
        for (const h of index) {
          if (byKind[h.kind].length < 5 && h.searchBlob.includes(q)) {
            byKind[h.kind].push(h);
          }
        }
      }
    }

    const groups: Array<{ kind: HitKind; label: string; items: SearchHit[] }> = [];
    const flat: SearchHit[] = [];
    for (const kind of GROUP_ORDER) {
      if (byKind[kind].length > 0) {
        groups.push({ kind, label: groupLabel(kind, locale), items: byKind[kind] });
        flat.push(...byKind[kind]);
      }
    }
    return { groups, flat };
  }, [deferredQuery, index, quickActions, locale]);

  useEffect(() => setCursor(0), [deferredQuery]);

  // Keep highlighted option scrolled into view
  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-option-index="${cursor}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [cursor, open]);

  const pick = useCallback(
    (hit: SearchHit) => {
      setOpen(false);
      setQuery('');
      previousFocusRef.current = null;
      if (hit.kind === 'action') {
        hit.run?.();
      } else if (hit.kind === 'calendar') {
        navigate('calendar');
      } else if (hit.kind === 'note') {
        setActiveNoteId(hit.id);
        navigate('notes');
      } else if (hit.kind === 'transaction') {
        useUIStore.getState().setBankingSearchPreset(hit.txQuery || hit.title);
        navigate('banking');
      } else {
        if (hit.scheduledDate) {
          useTasksStore.getState().setTargetTaskDate(hit.scheduledDate);
        }
        navigate('tasks');
      }
    },
    [navigate, setActiveNoteId]
  );

  // Focus trap + Escape handling inside dialog
  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePalette();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => (groupedResults.flat.length === 0 ? 0 : (c + 1) % groupedResults.flat.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) =>
        groupedResults.flat.length === 0
          ? 0
          : (c - 1 + groupedResults.flat.length) % groupedResults.flat.length
      );
      return;
    }
    if (e.key === 'Enter' && groupedResults.flat[cursor]) {
      e.preventDefault();
      pick(groupedResults.flat[cursor]);
      return;
    }
    if (e.key === 'Tab' && dialogRef.current) {
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'input, button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const renderIcon = (hit: SearchHit) => {
    if (hit.kind === 'action') {
      if (hit.id === 'cmd-open-calendar') return <Calendar className="w-4 h-4 text-accent-ink shrink-0" />;
      if (hit.id === 'cmd-toggle-theme') return <Moon className="w-4 h-4 text-accent-ink shrink-0" />;
      if (hit.id === 'cmd-sync-banks') return <RefreshCw className="w-4 h-4 text-accent-ink shrink-0" />;
      if (hit.id.startsWith('cmd-nav-')) return <ArrowRight className="w-4 h-4 text-accent-ink shrink-0" />;
      return <Plus className="w-4 h-4 text-accent-ink shrink-0" />;
    }
    if (hit.kind === 'calendar') return <Calendar className="w-4 h-4 text-info shrink-0" />;
    if (hit.kind === 'note') return <FileText className="w-4 h-4 text-muted shrink-0" />;
    if (hit.kind === 'transaction') return <Wallet className="w-4 h-4 text-accent-ink shrink-0" />;
    return <CheckSquare className="w-4 h-4 text-muted shrink-0" />;
  };

  if (!isController) {
    return (
      <button
        type="button"
        onClick={() => window.dispatchEvent(new CustomEvent('tauri-os:focus-search'))}
        aria-label={tr(locale, 'Search', 'Поиск', 'Пошук')}
        className="glass-bar search-shell titlebar-no-drag flex items-center justify-between gap-2.5 h-10 w-full max-w-md px-3.5 rounded-full border border-line/60 text-muted hover:text-ink transition-colors"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Search className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          <span className="text-[13px] truncate">
            {tr(
              locale,
              'Search tasks, events and notes…',
              'Поиск задач, событий и заметок…',
              'Пошук завдань, подій і нотаток…'
            )}
          </span>
        </span>
        <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md bg-inset/80 border border-line/60 text-[10.5px] font-medium text-muted shrink-0">
          {shortcutHint}
        </kbd>
      </button>
    );
  }

  let flatIndex = 0;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openPalette}
        aria-label={`${tr(locale, 'Search', 'Поиск', 'Пошук')} (${shortcutHint})`}
        title={`${tr(locale, 'Search', 'Поиск', 'Пошук')} (${shortcutHint})`}
        className="titlebar-no-drag h-8 px-2.5 rounded-full bg-inset/75 border border-line/60 hover:border-line hover:bg-inset flex items-center gap-2 text-muted hover:text-ink transition-colors shrink-0"
      >
        <Search className="w-3.5 h-3.5 shrink-0" strokeWidth={1.85} />
        <span className="hidden xl:inline text-[12px] font-medium">
          {tr(locale, 'Search', 'Поиск', 'Пошук')}
        </span>
        <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded-md bg-card/85 border border-line/60 text-[10.5px] font-medium text-muted leading-none">
          {shortcutHint}
        </kbd>
      </button>

      {typeof document !== 'undefined' &&
        (open || !reduceMotion) &&
        createPortal(
          <AnimatePresence>
            {open && (
              <div
                className="fixed inset-0 z-[120] flex items-start justify-center pt-[12vh] px-4"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) closePalette();
                }}
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="fixed inset-0 bg-ink/20 dark:bg-black/50 backdrop-blur-[2px]"
                  aria-hidden="true"
                  onMouseDown={closePalette}
                />

                <motion.div
                  ref={dialogRef}
                  role="dialog"
                  aria-modal="true"
                  aria-label={tr(locale, 'Command palette', 'Быстрый поиск', 'Швидкий пошук')}
                  onKeyDown={handleDialogKeyDown}
                  initial={{ opacity: 0, scale: 0.97, y: -8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="glass-popover relative z-10 w-full max-w-[560px] rounded-[20px] border border-line/80 shadow-pop overflow-hidden"
                >
                  {/* Search input row */}
                  <div className="flex items-center gap-2.5 px-4 h-12 border-b border-line/70">
                    <Search className="w-4 h-4 text-muted shrink-0" strokeWidth={1.8} />
                    <input
                      ref={inputRef}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={tr(
                        locale,
                        'Search actions, tasks, events, transactions and notes…',
                        'Поиск действий, задач, событий, транзакций и заметок…',
                        'Пошук дій, завдань, подій, транзакцій і нотаток…'
                      )}
                      aria-label={tr(locale, 'Search', 'Поиск', 'Пошук')}
                      className="flex-1 min-w-0 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('');
                          inputRef.current?.focus();
                        }}
                        aria-label={tr(locale, 'Clear search', 'Очистить поиск', 'Очистити пошук')}
                        className="w-6 h-6 rounded-lg flex items-center justify-center text-muted hover:text-ink hover:bg-inset/80 transition-colors shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={closePalette}
                      aria-label={tr(locale, 'Close', 'Закрыть', 'Закрити')}
                      className="px-1.5 py-0.5 rounded-md bg-inset/80 border border-line/60 text-[10.5px] font-medium text-muted hover:text-ink transition-colors shrink-0"
                    >
                      Esc
                    </button>
                  </div>

                  {/* Grouped results */}
                  <div
                    ref={listRef}
                    role="listbox"
                    aria-label={tr(locale, 'Search results', 'Результаты поиска', 'Результати пошуку')}
                    className="max-h-[min(60vh,420px)] overflow-y-auto p-2 space-y-2.5"
                  >
                    {groupedResults.flat.length === 0 ? (
                      <div className="px-3 py-8 text-center">
                        <p className="text-sm text-muted">
                          {tr(locale, 'Nothing found', 'Ничего не найдено', 'Нічого не знайдено')}
                        </p>
                        <p className="text-xs text-faint mt-1">
                          {tr(
                            locale,
                            'Try another keyword or clear the search.',
                            'Попробуйте другой запрос или очистите поиск.',
                            'Спробуйте інший запит або очистіть пошук.'
                          )}
                        </p>
                      </div>
                    ) : (
                      groupedResults.groups.map((group) => (
                        <div key={group.kind} role="group" aria-label={group.label}>
                          <div className="px-2.5 py-1 text-[11px] font-medium text-muted">{group.label}</div>
                          <div className="space-y-0.5">
                            {group.items.map((hit) => {
                              const idx = flatIndex++;
                              const selected = idx === cursor;
                              return (
                                <button
                                  key={`${hit.kind}-${hit.id}`}
                                  type="button"
                                  role="option"
                                  aria-selected={selected}
                                  data-option-index={idx}
                                  onMouseDown={(e) => e.preventDefault()}
                                  onMouseEnter={() => setCursor(idx)}
                                  onClick={() => pick(hit)}
                                  className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors ${
                                    selected ? 'bg-inset text-ink' : 'text-ink hover:bg-inset/60'
                                  }`}
                                >
                                  {renderIcon(hit)}
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-[13px] font-medium truncate">
                                      {hit.title}
                                    </span>
                                    {hit.subtitle && (
                                      <span className="block text-[11.5px] text-muted truncate">
                                        {hit.subtitle}
                                      </span>
                                    )}
                                  </span>
                                  {hit.trailing && (
                                    <span className="text-[11.5px] text-muted tabular-nums shrink-0">
                                      {hit.trailing}
                                    </span>
                                  )}
                                  {selected && (
                                    <CornerDownLeft
                                      className="w-3.5 h-3.5 text-muted shrink-0"
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Keyboard hints footer */}
                  <div className="px-3.5 py-2 border-t border-line/60 bg-inset/40 flex items-center justify-between text-[11px] text-muted">
                    <div className="flex items-center gap-3">
                      <span>
                        <kbd className="px-1 py-0.5 rounded bg-card border border-line/60 text-[10px] mr-1">
                          ↑↓
                        </kbd>
                        {tr(locale, 'Navigate', 'Навигация', 'Навігація')}
                      </span>
                      <span>
                        <kbd className="px-1 py-0.5 rounded bg-card border border-line/60 text-[10px] mr-1">
                          Enter
                        </kbd>
                        {tr(locale, 'Open', 'Открыть', 'Відкрити')}
                      </span>
                    </div>
                    <span>{shortcutHint}</span>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
});
GlobalSearch.displayName = 'GlobalSearch';
