import React, { memo, useCallback } from 'react';
import { Plus, RotateCcw, Search, Star, Trash2, X } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { NoteItem } from '../../../types/notes';

interface NotesListPanelProps {
  heading: string;
  showTrash: boolean;
  notes: NoteItem[];
  trashNotes: NoteItem[];
  totalNotesCount: number;
  activeNoteId: string | null;
  search: string;
  loading: boolean;
  busy: boolean;
  onChangeSearch: (q: string) => void;
  onCreateNote: () => void;
  onSelectNote: (id: string) => void;
  onDeleteNote: (note: NoteItem) => void;
  onRestoreNote: (id: string) => void;
  onRequestHardDelete: (note: NoteItem) => void;
  className?: string;
}

function formatPreview(content: string, emptyLabel: string): string {
  const cleaned = content
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+\[[ xX]\]\s*/gm, '')
    .replace(/[*`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 72) || emptyLabel;
}

export const NotesListPanel: React.FC<NotesListPanelProps> = memo(
  ({
    heading,
    showTrash,
    notes,
    trashNotes,
    totalNotesCount,
    activeNoteId,
    search,
    loading,
    busy,
    onChangeSearch,
    onCreateNote,
    onSelectNote,
    onDeleteNote,
    onRestoreNote,
    onRequestHardDelete,
    className = '',
  }) => {
    const { locale } = usePreferences();
    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );

    const visibleCount = showTrash ? trashNotes.length : notes.length;
    const emptyPreviewLabel = t('Empty note', 'Пустая заметка', 'Порожня нотатка');

    return (
      <BentoCard
        tone="notes"
        className={`lg:col-span-3 xl:col-span-3 p-3.5 flex flex-col gap-2.5 min-h-0 ${className}`}
      >
        {/* Header + New Note CTA */}
        <div className="flex max-[359px]:flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-sm font-semibold text-ink truncate">{heading}</h2>
            <span className="px-1.5 py-0.5 rounded-full text-[10.5px] bg-inset border border-line text-muted shrink-0 tabular-nums">
              {visibleCount}
            </span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCreateNote}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl bg-ink text-canvas text-xs font-medium hover:opacity-90 transition-opacity shrink-0 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('New Note', 'Новая заметка', 'Нова нотатка')}</span>
          </button>
        </div>

        {/* Search input */}
        <div className="search-shell flex items-center gap-2 rounded-xl bg-inset border border-line px-2.5 h-8.5 shrink-0">
          <Search className="w-3.5 h-3.5 text-muted shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => onChangeSearch(e.target.value)}
            aria-label={t('Search notes', 'Поиск заметок', 'Пошук нотаток')}
            placeholder={t('Search notes…', 'Поиск заметок…', 'Пошук нотаток…')}
            className="flex-1 min-w-0 bg-transparent text-xs text-ink outline-none placeholder:text-muted py-1.5"
          />
          {search && (
            <button
              type="button"
              onClick={() => onChangeSearch('')}
              aria-label={t('Clear search', 'Очистить поиск', 'Очистити пошук')}
              className="text-muted hover:text-ink shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Scrollable list */}
        <div className="flex-1 min-h-0 overflow-y-auto scroll-fade-y divide-y divide-line/70 pr-0.5 pb-4">
          {showTrash ? (
            <>
              {trashNotes.length === 0 && (
                <p className="py-8 text-xs text-muted text-center">
                  {t('Trash is empty.', 'Корзина пуста.', 'Кошик порожній.')}
                </p>
              )}
              {trashNotes.map((item) => (
                <div key={item.id} className="px-2 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink truncate">
                      {item.title || t('Untitled', 'Без названия', 'Без назви')}
                    </span>
                    <span className="text-[10.5px] text-muted shrink-0 tabular-nums">
                      {(item.deleted_at ?? item.updated_at).slice(5, 10)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted truncate">
                    {formatPreview(item.content, emptyPreviewLabel)}
                  </p>
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onRestoreNote(item.id)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-accent/15 text-accent-ink text-[11px] font-medium hover:bg-accent/25 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {t('Restore', 'Восстановить', 'Відновити')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onRequestHardDelete(item)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-danger text-[11px] font-medium hover:bg-danger/10 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      {t('Delete forever', 'Удалить навсегда', 'Видалити назавжди')}
                    </button>
                  </div>
                </div>
              ))}
            </>
          ) : (
            <>
              {!loading && notes.length === 0 && (
                <div className="py-8 px-2 text-center space-y-2.5">
                  <p className="text-xs text-muted">
                    {totalNotesCount > 0
                      ? t(
                          'No notes match these filters.',
                          'Нет заметок по выбранному фильтру.',
                          'Немає нотаток за вибраним фільтром.'
                        )
                      : t('No notes yet.', 'Заметок пока нет.', 'Нотаток ще немає.')}
                  </p>
                  {totalNotesCount === 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onCreateNote}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent/20 border border-accent/60 text-xs font-medium text-accent-ink hover:bg-accent/30 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {t('Create note', 'Создать заметку', 'Створити нотатку')}
                    </button>
                  )}
                </div>
              )}
              {notes.map((item) => {
                const isSelected = item.id === activeNoteId;
                return (
                  <div
                    key={item.id}
                    className={`group flex items-center gap-1 rounded-xl transition-colors my-0.5 ${
                      isSelected
                        ? 'bg-inset border border-line/80'
                        : 'border border-transparent hover:bg-inset/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectNote(item.id)}
                      disabled={busy}
                      aria-current={isSelected ? 'true' : undefined}
                      className="flex-1 min-w-0 text-left px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-medium text-ink truncate">
                          {item.is_favorite === 1 && (
                            <Star className="w-3 h-3 text-warn shrink-0" fill="currentColor" />
                          )}
                          <span className="truncate">
                            {item.title || t('Untitled', 'Без названия', 'Без назви')}
                          </span>
                        </span>
                        <span className="text-[10.5px] text-muted shrink-0 tabular-nums">
                          {item.updated_at.slice(5, 10)}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted truncate mt-0.5">
                        {formatPreview(item.content, emptyPreviewLabel)}
                      </p>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNote(item);
                      }}
                      aria-label={`${t('Delete note', 'Удалить заметку', 'Видалити нотатку')}: ${item.title}`}
                      title={t('Delete note', 'Удалить заметку', 'Видалити нотатку')}
                      className="mr-1.5 p-1.5 rounded-lg text-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-danger/10 hover:text-danger transition-all shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </BentoCard>
    );
  }
);
NotesListPanel.displayName = 'NotesListPanel';
