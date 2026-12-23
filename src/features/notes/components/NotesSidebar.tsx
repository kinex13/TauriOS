import React, { memo, useCallback } from 'react';
import {
  FileText,
  Folder,
  FolderPlus,
  Hash,
  Pencil,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';

interface NotesSidebarProps {
  notebooks: [string, number][];
  allTags: [string, number][];
  totalNotesCount: number;
  favoritesCount: number;
  trashCount: number;
  showTrash: boolean;
  favoritesOnly: boolean;
  selectedNotebook: string;
  selectedTag: string;
  onSelectAll: () => void;
  onSelectFavorites: () => void;
  onSelectTrash: () => void;
  onSelectNotebook: (nb: string) => void;
  onToggleTag: (tag: string) => void;
  onOpenNewNotebookModal: () => void;
  onRenameNotebook: (name: string) => void;
  onDeleteNotebook: (name: string) => void;
  className?: string;
}

export const NotesSidebar: React.FC<NotesSidebarProps> = memo(
  ({
    notebooks,
    allTags,
    totalNotesCount,
    favoritesCount,
    trashCount,
    showTrash,
    favoritesOnly,
    selectedNotebook,
    selectedTag,
    onSelectAll,
    onSelectFavorites,
    onSelectTrash,
    onSelectNotebook,
    onToggleTag,
    onOpenNewNotebookModal,
    onRenameNotebook,
    onDeleteNotebook,
    className = '',
  }) => {
    const { locale } = usePreferences();
    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );

    const isAllActive = !showTrash && !favoritesOnly && !selectedNotebook && !selectedTag;

    return (
      <BentoCard
        tone="notes"
        className={`lg:col-span-3 xl:col-span-2 p-3.5 flex flex-col gap-3 min-h-0 ${className}`}
      >
        {/* Smart Filters */}
        <nav
          aria-label={t('Notes folders', 'Разделы заметок', 'Розділи нотаток')}
          className="space-y-0.5 shrink-0"
        >
          <button
            type="button"
            onClick={onSelectAll}
            aria-current={isAllActive ? 'true' : undefined}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors ${
              isAllActive
                ? 'bg-inset text-ink font-medium border border-line/80'
                : 'text-muted hover:text-ink hover:bg-inset/60 border border-transparent'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <FileText className="w-3.5 h-3.5 shrink-0 text-accent-ink" />
              <span className="truncate">{t('All Notes', 'Все заметки', 'Усі нотатки')}</span>
            </span>
            <span className="text-[11px] text-muted tabular-nums shrink-0">{totalNotesCount}</span>
          </button>

          <button
            type="button"
            onClick={onSelectFavorites}
            aria-current={favoritesOnly && !showTrash ? 'true' : undefined}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors ${
              favoritesOnly && !showTrash
                ? 'bg-inset text-ink font-medium border border-line/80'
                : 'text-muted hover:text-ink hover:bg-inset/60 border border-transparent'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Star
                className={`w-3.5 h-3.5 shrink-0 ${favoritesCount > 0 ? 'text-warn' : 'text-muted'}`}
                fill={favoritesOnly && !showTrash ? 'currentColor' : 'none'}
              />
              <span className="truncate">{t('Favorites', 'Избранное', 'Обране')}</span>
            </span>
            <span className="text-[11px] text-muted tabular-nums shrink-0">{favoritesCount}</span>
          </button>

          <button
            type="button"
            onClick={onSelectTrash}
            aria-current={showTrash ? 'true' : undefined}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors ${
              showTrash
                ? 'bg-danger/10 text-danger font-medium border border-danger/30'
                : 'text-muted hover:text-ink hover:bg-inset/60 border border-transparent'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('Trash', 'Корзина', 'Кошик')}</span>
            </span>
            <span className="text-[11px] tabular-nums shrink-0 opacity-80">{trashCount}</span>
          </button>
        </nav>

        <div className="bento-divider shrink-0" />

        {/* Notebooks */}
        <div className="flex flex-col min-h-0 flex-1 gap-1.5">
          <div className="flex items-center justify-between gap-1 px-1 shrink-0">
            <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
              {t('Notebooks', 'Блокноты', 'Нотатники')}
            </span>
            <button
              type="button"
              onClick={onOpenNewNotebookModal}
              title={t('New Notebook', 'Новый блокнот', 'Новий нотатник')}
              aria-label={t('New Notebook', 'Новый блокнот', 'Новий нотатник')}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[11px] font-medium text-accent-ink hover:bg-accent/15 transition-colors"
            >
              <FolderPlus className="w-3 h-3" />
              <span>{t('Add', 'Блокнот', 'Нотатник')}</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-0.5 pr-0.5">
            {notebooks.length === 0 ? (
              <p className="px-2 py-2 text-[11px] text-muted">
                {t('No notebooks yet', 'Блокнотов пока нет', 'Нотатників ще немає')}
              </p>
            ) : (
              notebooks.map(([nb, cnt]) => {
                const active = !showTrash && selectedNotebook === nb;
                return (
                  <div
                    key={nb}
                    className={`group flex items-center gap-1 rounded-xl transition-colors border ${
                      active
                        ? 'bg-inset border-line/80 text-ink'
                        : 'border-transparent text-muted hover:bg-inset/60 hover:text-ink'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectNotebook(nb)}
                      aria-current={active ? 'true' : undefined}
                      className="flex-1 min-w-0 flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-xs text-left"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Folder className="w-3.5 h-3.5 shrink-0 opacity-75" />
                        <span className={`truncate ${active ? 'font-medium text-ink' : ''}`}>{nb}</span>
                      </span>
                      <span className="text-[10.5px] text-muted tabular-nums shrink-0">{cnt}</span>
                    </button>
                    <div
                      className={`flex items-center gap-0.5 pr-1 shrink-0 transition-opacity ${
                        active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRenameNotebook(nb);
                        }}
                        title={t('Rename notebook', 'Переименовать блокнот', 'Перейменувати нотатник')}
                        aria-label={`${t('Rename notebook', 'Переименовать блокнот', 'Перейменувати нотатник')}: ${nb}`}
                        className="p-1 rounded-md text-muted hover:text-ink hover:bg-card/80"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteNotebook(nb);
                        }}
                        title={t('Delete notebook', 'Удалить блокнот', 'Видалити нотатник')}
                        aria-label={`${t('Delete notebook', 'Удалить блокнот', 'Видалити нотатник')}: ${nb}`}
                        className="p-1 rounded-md text-muted hover:text-danger hover:bg-danger/10"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Tags */}
        <div className="pt-2 border-t border-line/70 flex flex-col gap-1.5 max-h-[36%] shrink-0">
          <div className="flex items-center justify-between gap-1 px-1 shrink-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted">
              <Hash className="w-3 h-3" />
              {t('Tags', 'Теги', 'Теги')}
            </span>
            {selectedTag && !showTrash && (
              <button
                type="button"
                onClick={() => onToggleTag(selectedTag)}
                aria-label={t('Clear tag filter', 'Сбросить тег', 'Скинути тег')}
                className="inline-flex items-center gap-0.5 text-[10.5px] text-muted hover:text-ink"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {allTags.length === 0 ? (
            <p className="px-1 text-[11px] text-muted">
              {t('Add #tags inside any note', 'Добавьте #теги в заметке', 'Додайте #теги у нотатці')}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1 overflow-y-auto pr-0.5">
              {allTags.map(([tag, cnt]) => {
                const active = !showTrash && selectedTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onToggleTag(tag)}
                    className={`px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                      active
                        ? 'bg-accent/20 border-accent/60 text-accent-ink font-medium'
                        : 'bg-inset border-line text-muted hover:text-ink'
                    }`}
                  >
                    #{tag} <span className="opacity-70 tabular-nums">{cnt}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </BentoCard>
    );
  }
);
NotesSidebar.displayName = 'NotesSidebar';
