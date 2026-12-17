export type NavSection =
  | 'overview'
  | 'tasks'
  | 'banking'
  | 'notes'
  | 'analytics'
  | 'settings';

export type Locale = 'en' | 'ru' | 'uk';

export interface NavItem {
  id: NavSection;
  labelEn: string;
  labelRu: string;
  labelUk: string;
  breadcrumbEn: string;
  breadcrumbRu: string;
  breadcrumbUk: string;
  shortcut: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'overview',
    labelEn: 'Overview',
    labelRu: 'Обзор',
    labelUk: 'Огляд',
    breadcrumbEn: 'Overview',
    breadcrumbRu: 'Обзор',
    breadcrumbUk: 'Огляд',
    shortcut: '1',
  },
  {
    id: 'tasks',
    labelEn: 'Tasks',
    labelRu: 'Задачи',
    labelUk: 'Завдання',
    breadcrumbEn: 'Tasks',
    breadcrumbRu: 'Задачи',
    breadcrumbUk: 'Завдання',
    shortcut: '2',
  },
  {
    id: 'banking',
    labelEn: 'Banking',
    labelRu: 'Финансы',
    labelUk: 'Фінанси',
    breadcrumbEn: 'Finances',
    breadcrumbRu: 'Финансы',
    breadcrumbUk: 'Фінанси',
    shortcut: '3',
  },
  {
    id: 'notes',
    labelEn: 'Notes',
    labelRu: 'Заметки',
    labelUk: 'Нотатки',
    breadcrumbEn: 'Notes',
    breadcrumbRu: 'Заметки',
    breadcrumbUk: 'Нотатки',
    shortcut: '4',
  },
  {
    id: 'analytics',
    labelEn: 'Analytics',
    labelRu: 'Аналитика',
    labelUk: 'Аналітика',
    breadcrumbEn: 'Analytics',
    breadcrumbRu: 'Аналитика',
    breadcrumbUk: 'Аналітика',
    shortcut: '5',
  },
  {
    id: 'settings',
    labelEn: 'Settings',
    labelRu: 'Настройки',
    labelUk: 'Налаштування',
    breadcrumbEn: 'Settings',
    breadcrumbRu: 'Настройки',
    breadcrumbUk: 'Налаштування',
    shortcut: '6',
  },
];
