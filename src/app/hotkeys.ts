import { Locale } from './navigation';

export type HotkeyActionId =
  | 'nav_overview'
  | 'nav_tasks'
  | 'nav_calendar'
  | 'nav_banking'
  | 'nav_notes'
  | 'nav_analytics'
  | 'nav_settings'
  | 'focus_search'
  | 'toggle_theme'
  | 'quick_expense'
  | 'sync_banks'
  | 'new_task'
  | 'new_note'
  | 'open_calendar';

export interface HotkeyConfig {
  enabled: boolean;
  bindings: Record<HotkeyActionId, string>;
}

export interface HotkeyMeta {
  id: HotkeyActionId;
  group: 'navigation' | 'actions';
  label: Record<Locale, string>;
  description: Record<Locale, string>;
}

export const HOTKEYS_STORAGE_KEY = 'lifeos_hotkeys_v1';

export const DEFAULT_HOTKEYS: Record<HotkeyActionId, string> = {
  nav_overview: 'Alt+1',
  nav_tasks: 'Alt+2',
  nav_calendar: 'Alt+3',
  nav_banking: 'Alt+4',
  nav_notes: 'Alt+5',
  nav_analytics: 'Alt+6',
  nav_settings: 'Alt+7',
  focus_search: 'Ctrl+K',
  toggle_theme: 'Alt+T',
  quick_expense: 'Alt+E',
  sync_banks: 'Alt+S',
  new_task: 'Alt+N',
  new_note: 'Alt+M',
  open_calendar: 'Alt+C',
};

export const HOTKEY_META: HotkeyMeta[] = [
  {
    id: 'nav_overview',
    group: 'navigation',
    label: { en: 'Open Overview', ru: 'Открыть «Обзор»', uk: 'Відкрити «Огляд»' },
    description: {
      en: 'Switch to dashboard summary',
      ru: 'Переход на главный дашборд',
      uk: 'Перехід на головний дашборд',
    },
  },
  {
    id: 'nav_tasks',
    group: 'navigation',
    label: { en: 'Open Tasks', ru: 'Открыть «Задачи»', uk: 'Відкрити «Завдання»' },
    description: {
      en: 'Daily task board and priorities',
      ru: 'Дневник задач и приоритеты',
      uk: 'Щоденник завдань і пріоритети',
    },
  },
  {
    id: 'nav_calendar',
    group: 'navigation',
    label: { en: 'Open Calendar', ru: 'Открыть «Календарь»', uk: 'Відкрити «Календар»' },
    description: {
      en: 'Long-term schedule and reminders',
      ru: 'Расписание, повторы и напоминания',
      uk: 'Розклад, повтори та нагадування',
    },
  },
  {
    id: 'nav_banking',
    group: 'navigation',
    label: { en: 'Open Banking', ru: 'Открыть «Финансы»', uk: 'Відкрити «Фінанси»' },
    description: {
      en: 'Accounts, transactions & limits',
      ru: 'Счета, операции и лимиты',
      uk: 'Рахунки, операції та ліміти',
    },
  },
  {
    id: 'nav_notes',
    group: 'navigation',
    label: { en: 'Open Notes', ru: 'Открыть «Заметки»', uk: 'Відкрити «Нотатки»' },
    description: {
      en: 'Notebooks and linked notes',
      ru: 'Блокноты и связанные заметки',
      uk: 'Нотатники та пов’язані нотатки',
    },
  },
  {
    id: 'nav_analytics',
    group: 'navigation',
    label: { en: 'Open Analytics', ru: 'Открыть «Аналитику»', uk: 'Відкрити «Аналітику»' },
    description: {
      en: 'Monthly reports and budgets',
      ru: 'Отчёты за месяц и бюджеты',
      uk: 'Звіти за місяць і бюджети',
    },
  },
  {
    id: 'nav_settings',
    group: 'navigation',
    label: { en: 'Open Settings', ru: 'Открыть «Настройки»', uk: 'Відкрити «Налаштування»' },
    description: {
      en: 'Profile, banks, categories & shortcuts',
      ru: 'Профиль, банки, категории и клавиши',
      uk: 'Профіль, банки, категорії та клавіші',
    },
  },
  {
    id: 'focus_search',
    group: 'actions',
    label: { en: 'Focus Global Search', ru: 'Фокус на глобальный поиск', uk: 'Фокус на глобальний пошук' },
    description: {
      en: 'Search tasks and notes anywhere',
      ru: 'Быстрый поиск задач и заметок',
      uk: 'Швидкий пошук завдань і нотаток',
    },
  },
  {
    id: 'toggle_theme',
    group: 'actions',
    label: {
      en: 'Toggle Light / Dark Theme',
      ru: 'Переключить светлую / тёмную тему',
      uk: 'Перемкнути світлу / темну тему',
    },
    description: {
      en: 'Smoothly switch appearance mode',
      ru: 'Мгновенное переключение темы',
      uk: 'Миттєве перемикання теми',
    },
  },
  {
    id: 'quick_expense',
    group: 'actions',
    label: { en: 'Quick Add Expense', ru: 'Быстро добавить расход', uk: 'Швидко додати витрату' },
    description: {
      en: 'Jump to Banking and open transaction modal',
      ru: 'Открыть окно новой операции в Финансах',
      uk: 'Відкрити вікно нової операції у Фінансах',
    },
  },
  {
    id: 'sync_banks',
    group: 'actions',
    label: { en: 'Sync Connected Banks', ru: 'Синхронизировать банки', uk: 'Синхронізувати банки' },
    description: {
      en: 'Run Monobank / PrivatBank sync',
      ru: 'Запустить синхронизацию Monobank / PrivatBank',
      uk: 'Запустити синхронізацію Monobank / PrivatBank',
    },
  },
  {
    id: 'new_task',
    group: 'actions',
    label: { en: 'New Task', ru: 'Новая задача', uk: 'Нове завдання' },
    description: {
      en: 'Jump to Tasks and focus quick add',
      ru: 'Перейти в Задачи и открыть ввод',
      uk: 'Перейти в Завдання і відкрити ввід',
    },
  },
  {
    id: 'new_note',
    group: 'actions',
    label: { en: 'New Note', ru: 'Новая заметка', uk: 'Нова нотатка' },
    description: { en: 'Open Notes workspace', ru: 'Открыть раздел Заметки', uk: 'Відкрити розділ Нотатки' },
  },
  {
    id: 'open_calendar',
    group: 'actions',
    label: { en: 'Open Calendar', ru: 'Открыть календарь', uk: 'Відкрити календар' },
    description: {
      en: 'Open long-term schedule & reminders',
      ru: 'Открыть долгосрочный календарь',
      uk: 'Відкрити довгостроковий календар',
    },
  },
];

export function loadHotkeys(): HotkeyConfig {
  try {
    const raw = localStorage.getItem(HOTKEYS_STORAGE_KEY);
    if (!raw) return { enabled: true, bindings: { ...DEFAULT_HOTKEYS } };
    const parsed = JSON.parse(raw) as Partial<HotkeyConfig>;
    const bindings: Record<HotkeyActionId, string> = { ...DEFAULT_HOTKEYS };
    if (parsed.bindings && typeof parsed.bindings === 'object') {
      for (const id of Object.keys(DEFAULT_HOTKEYS) as HotkeyActionId[]) {
        const val = parsed.bindings[id];
        if (typeof val === 'string') {
          bindings[id] = val.trim();
        }
      }
    }
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      bindings,
    };
  } catch {
    return { enabled: true, bindings: { ...DEFAULT_HOTKEYS } };
  }
}

export function saveHotkeys(cfg: HotkeyConfig): void {
  try {
    localStorage.setItem(HOTKEYS_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

const CODE_TO_KEY: Record<string, string> = {
  Space: 'Space',
  Slash: '/',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Period: '.',
  Backquote: '`',
  Semicolon: ';',
  Quote: "'",
};

/**
 * Extracts a layout-independent key token (e.g. `K`, `1`, `F2`, `Space`) from KeyboardEvent.code
 * so hotkeys work regardless of EN / RU / UK keyboard layout.
 */
function normalizeEventKeyToken(e: KeyboardEvent): string | null {
  const code = e.code || '';
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3).toUpperCase();
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  if (code.startsWith('Numpad') && code.length === 7 && /\d/.test(code.slice(6))) {
    return code.slice(6);
  }
  if (/^F([1-9]|1[0-2])$/.test(code)) {
    return code;
  }
  if (CODE_TO_KEY[code]) {
    return CODE_TO_KEY[code];
  }
  // Ignore bare modifier keys
  const k = e.key;
  if (!k || k === 'Control' || k === 'Alt' || k === 'Shift' || k === 'Meta' || k === 'Escape') {
    return null;
  }
  if (k.length === 1) return k.toUpperCase();
  return k;
}

export function eventToCombo(e: KeyboardEvent): string | null {
  const key = normalizeEventKeyToken(e);
  if (!key) return null;

  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');

  // Require at least one modifier or an F-key so normal typing is never captured
  if (mods.length === 0 && !/^F([1-9]|1[0-2])$/.test(key)) {
    return null;
  }

  return [...mods, key].join('+');
}

export function matchesCombo(e: KeyboardEvent, combo: string): boolean {
  if (!combo.trim()) return false;
  const parts = combo
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;

  const wantCtrl = parts.some((p) => p.toLowerCase() === 'ctrl' || p.toLowerCase() === 'cmd');
  const wantAlt = parts.some((p) => p.toLowerCase() === 'alt');
  const wantShift = parts.some((p) => p.toLowerCase() === 'shift');
  const targetKey = parts[parts.length - 1].toUpperCase();

  if ((e.ctrlKey || e.metaKey) !== wantCtrl) return false;
  if (e.altKey !== wantAlt) return false;
  if (e.shiftKey !== wantShift) return false;

  const actualKey = normalizeEventKeyToken(e);
  if (!actualKey) return false;
  return actualKey.toUpperCase() === targetKey;
}

export function formatCombo(combo: string): string {
  return combo || '—';
}
