import React, { memo, useCallback } from 'react';
import { FileText, FolderPlus, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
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
  trashCount: number;
  showTrash: boolean;
  onToggleTrash: (show: boolean) => void;
  selectedNotebook: string;
  onChangeNotebook: (nb: string) => void;
  selectedTag: string;
  onToggleTag: (tag: string) => void;
  search: string;
  onChangeSearch: (q: string) => void;
  activityTrend: TrendPoint[];
  onCreateNote: (notebook?: string) => void;
  onOpenNewNotebookModal: () => void;
  onRenameNotebook: (name: string) => void;
  onDeleteNotebook: (name: string) => void;
}

export const NotesSidebar: React.FC<NotesSidebarProps> = memo(
  ({
    notebooks,
    allTags,
    totalNotesCount,
    trashCount,
    showTrash,
    onToggleTrash,
    selectedNotebook,
    onChangeNotebook,
    selectedTag,
    onToggleTag,
    search,
    onChangeSearch,
    activityTrend,
    onCreateNote,
    onOpenNewNotebookModal,
    onRenameNotebook,
    onDeleteNotebook,
  }) => {
    const { locale } = usePreferences();
    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );

    return (
      <div className="lg:col-span-3 flex flex-col gap-4 min-h-0">
        <BentoCard accent="emerald" className="p-4 space-y-3.5 shrink-0">
          <div className="flex items-center justify-between text-xs gap-2">
            <span className="text-sm font-medium text-accent-ink flex items-center gap-2 min-w-0 truncate">
              {t('Notebooks', 'Блокноты', 'Нотатники')}
              <span className="px-1.5 py-0.5 rounded-md bg-inset border border-line text-[10px] text-muted shrink-0">
                {String(notebooks.length).padStart(2, '0')}
              </span>
            </span>
            {selectedNotebook && !showTrash && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onRenameNotebook(selectedNotebook)}
                  title={t('Rename notebook', 'Переименовать блокнот', 'Перейменувати нотатник')}
                  aria-label={t('Rename notebook', 'Переименовать блокнот', 'Перейменувати нотатник')}
                  className="p-1 rounded-md text-muted hover:text-ink hover:bg-inset"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteNotebook(selectedNotebook)}
                  title={t('Delete notebook', 'Удалить блокнот', 'Видалити нотатник')}
                  aria-label={t('Delete notebook', 'Удалить блокнот', 'Видалити нотатник')}
                  className="p-1 rounded-md text-muted hover:text-danger hover:bg-danger/10"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-stretch gap-2.5">
              <ActionTile
                variant="blue"
                icon={<Plus className="w-4 h-4" />}
                label={t('Note', 'Заметка', 'Нотатка')}
                onClick={() => onCreateNote()}
              />
              <button
                type="button"
                onClick={() => onCreateNote(t('Quick Drafts', 'Черновики', 'Чернетки'))}
                className="flex-1 min-w-0 bento-inner p-3 text-left flex flex-col justify-between hover:border-accent/60 transition-colors"
              >
                <div className="flex items-center justify-between text-xs font-medium text-ink gap-1">
                  <span className="truncate">{t('Draft', 'Черновик', 'Чернетка')}</span>
                  <FileText className="w-3.5 h-3.5 text-muted shrink-0" />
                </div>
                <div className="text-[10.5px] text-muted mt-1.5 leading-snug">
                  {t('Quick idea', 'Быстрая идея', 'Швидка ідея')}
                </div>
              </button>
            </div>

            <div className="bento-divider my-2.5" />

            <div className="flex items-stretch gap-2.5">
              <ActionTile
                variant="crimson"
                icon={<FolderPlus className="w-4 h-4" />}
                label={t('Folder', 'Блокнот', 'Нотатник')}
                onClick={onOpenNewNotebookModal}
              />
              <div className="flex-1 min-w-0 bento-inner p-2.5 flex flex-col justify-between gap-1">
                <div className="flex items-center justify-between text-[10px] text-muted px-0.5">
                  <span>{t('Filter', 'Фильтр', 'Фільтр')}</span>
                  <span>{totalNotesCount}</span>
                </div>
                <SoftSelect
                  variant="compact"
                  ariaLabel={t('Filter by notebook', 'Фильтр по блокноту', 'Фільтр за нотатником')}
                  value={showTrash ? '' : selectedNotebook}
                  onChange={(v) => {
                    onToggleTrash(false);
                    onChangeNotebook(v);
                  }}
                  menuMinWidth={180}
                  className="w-full"
                  options={[
                    {
                      value: '',
                      label: t('All notebooks', 'Все блокноты', 'Усі нотатники'),
                      hint: `${totalNotesCount}`,
                    },
                    ...notebooks.map(([nb, cnt]) => ({ value: nb, label: nb, hint: `${cnt}` })),
                  ]}
                />
              </div>
            </div>
          </div>
        </BentoCard>

        <BentoCard className="p-4 flex-1 min-h-0 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <h3 className="text-sm font-medium text-ink">
              {t('Tags & Filter', 'Теги и поиск', 'Теги і пошук')}
            </h3>
            <button
              type="button"
              onClick={() => onToggleTrash(!showTrash)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] border transition-colors ${
                showTrash
                  ? 'bg-danger/15 border-danger/40 text-danger'
                  : 'bg-inset border-line text-muted hover:text-ink'
              }`}
            >
              <Trash2 className="w-3 h-3" />
              {t('Trash', 'Корзина', 'Кошик')}
              {trashCount > 0 && <span className="tabular-nums">({trashCount})</span>}
            </button>
          </div>

          <div className="search-shell flex items-center gap-2 rounded-xl bg-inset border border-line px-3 py-1.5 shrink-0">
            <Search className="w-3.5 h-3.5 text-muted shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder={t('Search notes...', 'Поиск заметок...', 'Пошук нотаток...')}
              className="flex-1 min-w-0 bg-transparent text-xs text-ink outline-none placeholder:text-muted"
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

          <div className="flex flex-wrap gap-1.5 overflow-y-auto min-h-0">
            {allTags.slice(0, 12).map(([tag, cnt]) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  onToggleTrash(false);
                  onToggleTag(tag);
                }}
                className={`px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                  !showTrash && selectedTag === tag
                    ? 'bg-accent/20 border-accent/60 text-accent-ink'
                    : 'bg-inset border-line text-muted hover:text-ink'
                }`}
              >
                #{tag} <span className="text-muted">({cnt})</span>
              </button>
            ))}
          </div>

          <div className="mt-auto pt-2 shrink-0">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-muted">
                {t('Created · 7 days', 'Создано · 7 дней', 'Створено · 7 днів')}
              </span>
            </div>
            <TrendAreaChart data={activityTrend} height={74} />
          </div>
        </BentoCard>
      </div>
    );
  }
);
NotesSidebar.displayName = 'NotesSidebar';
