import React, { memo, useCallback } from 'react';
import { FileText, FolderPlus, Plus, Search, X } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { ActionTile } from '../../../components/bento/ActionTile';
import { BentoCard } from '../../../components/bento/BentoCard';
import { TrendAreaChart, TrendPoint } from '../../../components/bento/TrendAreaChart';
import { SoftSelect } from '../../../components/ui/SoftSelect';

interface NotesSidebarProps {
  notebooks: [string, number][];
  allTags: [string, number][];
  totalNotesCount: number;
  selectedNotebook: string;
  onChangeNotebook: (nb: string) => void;
  selectedTag: string;
  onToggleTag: (tag: string) => void;
  search: string;
  onChangeSearch: (q: string) => void;
  activityTrend: TrendPoint[];
  onCreateNote: (notebook?: string) => void;
  onOpenNewNotebookModal: () => void;
}

export const NotesSidebar: React.FC<NotesSidebarProps> = memo(({
  notebooks,
  allTags,
  totalNotesCount,
  selectedNotebook,
  onChangeNotebook,
  selectedTag,
  onToggleTag,
  search,
  onChangeSearch,
  activityTrend,
  onCreateNote,
  onOpenNewNotebookModal,
}) => {
  const { locale } = usePreferences();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  return (
    <div className="lg:col-span-4 flex flex-col gap-4">
      <BentoCard accent="emerald" className="p-5 space-y-4">
        <div className="flex items-center justify-between text-xs">
          <span className="text-sm font-medium text-accent-ink flex items-center gap-2">
            {t('Notebooks & Quick Capture', 'Блокноты и быстрые заметки', 'Нотатники та швидкі нотатки')}
            <span className="px-1.5 py-0.5 rounded-md bg-inset border border-line text-[10px] text-muted">
              {String(notebooks.length).padStart(2, '0')}
            </span>
          </span>
          {selectedNotebook && (
            <button
              type="button"
              onClick={() => onChangeNotebook('')}
              className="text-[10.5px] text-accent-ink hover:underline"
            >
              {t('All', 'Все', 'Всі')}
            </button>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-stretch gap-3">
            <ActionTile
              variant="blue"
              icon={<Plus className="w-4 h-4" />}
              label={t('Add note', 'Заметка', 'Нотатка')}
              onClick={() => onCreateNote()}
            />
            <button
              type="button"
              onClick={() => onCreateNote(t('Quick Drafts', 'Черновики', 'Чернетки'))}
              className="flex-1 min-w-0 bento-inner p-3.5 text-left flex flex-col justify-between hover:border-accent/60 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-medium text-ink">
                <span>{t('Quick Draft', 'Черновик', 'Швидка нотатка')}</span>
                <FileText className="w-3.5 h-3.5 text-muted" />
              </div>
              <div className="text-[10.5px] text-muted mt-2">
                {t('Instant capture • Brainstorming', 'Быстрая фиксация идей', 'Швидкий запис ідей')}
              </div>
            </button>
          </div>

          <div className="bento-divider my-3" />

          <div className="flex items-stretch gap-3">
            <ActionTile
              variant="crimson"
              icon={<FolderPlus className="w-4 h-4" />}
              label={t('Notebook', 'Блокнот', 'Нотатник')}
              onClick={onOpenNewNotebookModal}
            />
            <div className="flex-1 min-w-0 bento-inner p-3 flex flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between text-[10px] text-muted px-0.5">
                <span>{t('Notebook', 'Блокнот', 'Нотатник')}</span>
                <span>{totalNotesCount} {t('items', 'шт.', 'шт.')}</span>
              </div>
              <SoftSelect
                variant="compact"
                ariaLabel={t('Filter by notebook', 'Фильтр по блокноту', 'Фільтр за нотатником')}
                value={selectedNotebook}
                onChange={onChangeNotebook}
                menuMinWidth={190}
                className="w-full"
                options={[
                  { value: '', label: t('All notebooks', 'Все блокноты', 'Усі нотатники'), hint: `${totalNotesCount}` },
                  ...notebooks.map(([nb, cnt]) => ({ value: nb, label: nb, hint: `${cnt}` })),
                ]}
              />
            </div>
          </div>
        </div>
      </BentoCard>

      <BentoCard className="p-4 flex-1 space-y-3.5">
        <h3 className="text-sm font-medium text-ink">{t('Categories & Tags', 'Категории и теги', 'Категорії та теги')}</h3>

        <div className="flex flex-wrap gap-1.5">
          {allTags.slice(0, 8).map(([tag, cnt]) => (
            <button
              key={tag}
              type="button"
              onClick={() => onToggleTag(tag)}
              className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors ${
                selectedTag === tag
                  ? 'bg-accent/20 border-accent/60 text-accent-ink'
                  : 'bg-inset border-line text-muted hover:text-ink'
              }`}
            >
              #{tag} <span className="text-muted">({cnt})</span>
            </button>
          ))}
        </div>

        <div className="search-shell flex items-center gap-2 rounded-xl bg-inset border border-line px-3 py-2">
          <Search className="w-3.5 h-3.5 text-muted shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder={t('Search notes...', 'Поиск заметок...', 'Пошук нотаток...')}
            className="flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-muted"
          />
          {search && (
            <button
              type="button"
              onClick={() => onChangeSearch('')}
              aria-label={t('Clear search', 'Очистить поиск', 'Очистити пошук')}
              className="text-muted hover:text-ink"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="pt-1">
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-muted">
              {t('Notes created · Last 7 days', 'Создано заметок · 7 дней', 'Створено нотаток · 7 днів')}
            </span>
          </div>
          <TrendAreaChart data={activityTrend} height={86} />
        </div>
      </BentoCard>
    </div>
  );
});
NotesSidebar.displayName = 'NotesSidebar';
