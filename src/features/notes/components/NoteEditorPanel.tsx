import React, { memo, useCallback, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { Code2, FilePlus2, Link2, Save, Share2, Star, Trash2 } from 'lucide-react';
import { usePreferences, useWorkspace } from '../../../app/LifeOSContext';
import { getDateFnsLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { NoteItem } from '../../../types/notes';
import { NoteDraft } from '../NoteDraftStore';

interface NoteEditorPanelProps {
  activeNote: NoteItem | null;
  draftTitle: string;
  draftContent: string;
  draftTags: string[];
  loading: boolean;
  busy: boolean;
  saving: boolean;
  savedToast: string;
  onEditDraft: (change: Partial<NoteDraft>) => void;
  onSave: () => void;
  onCopy: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
}

export const NoteEditorPanel: React.FC<NoteEditorPanelProps> = memo(({
  activeNote,
  draftTitle,
  draftContent,
  draftTags,
  loading,
  busy,
  saving,
  savedToast,
  onEditDraft,
  onSave,
  onCopy,
  onToggleFavorite,
  onDelete,
}) => {
  const { locale } = usePreferences();
  const { navigate } = useWorkspace();
  const [newTagText, setNewTagText] = useState('');

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const dfLocale = getDateFnsLocale(locale);

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTagText.trim().replace(/^#/, '').toLowerCase();
    if (!cleaned || draftTags.includes(cleaned)) return;
    onEditDraft({ tags: [...draftTags, cleaned] });
    setNewTagText('');
  };

  return (
    <BentoCard className="lg:col-span-4 p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between pb-2 border-b border-line/70">
        <h2 className="text-sm font-medium text-ink truncate">
          {activeNote
            ? `${t('Active Note:', 'Заметка:', 'Нотатка:')} ${draftTitle || t('Untitled', 'Без названия', 'Без назви')}`
            : t('Your notes', 'Ваши заметки', 'Ваші нотатки')}
        </h2>
        {savedToast && (
          <span role="status" className="text-[11px] font-medium text-accent-ink shrink-0">
            {saving ? t('Saving…', 'Сохранение…', 'Збереження…') : savedToast}
          </span>
        )}
      </div>

      {!activeNote && (
        <p className="text-sm text-muted py-4">
          {loading
            ? t('Loading your notes…', 'Загрузка заметок…', 'Завантаження нотаток…')
            : t('Create your first note with Add note.', 'Создайте первую заметку кнопкой «Заметка».', 'Створіть першу нотатку кнопкою «Нотатка».')}
        </p>
      )}
      <fieldset disabled={!activeNote || busy} className="flex-1 flex flex-col gap-4 disabled:opacity-50">
        <div className="space-y-1.5">
          <input
            type="text"
            value={draftTitle}
            onChange={(e) => onEditDraft({ title: e.target.value })}
            aria-label={t('Note title', 'Заголовок заметки', 'Заголовок нотатки')}
            onBlur={onSave}
            placeholder={t('Note title...', 'Заголовок заметки...', 'Заголовок нотатки...')}
            className="w-full bg-transparent text-2xl font-semibold tracking-tight text-ink outline-none placeholder:text-faint"
          />
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
            {activeNote && (
              <span>
                {t('Updated', 'Обновлено', 'Оновлено')}{' '}
                {formatDistanceToNow(new Date(activeNote.updated_at), { addSuffix: true, locale: dfLocale })}
              </span>
            )}
            <span>•</span>
            <span className="text-muted">#{activeNote?.notebook ?? 'General'}</span>
            {activeNote?.linked_transaction_id && (
              <button
                type="button"
                onClick={() => navigate('banking')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/20 text-accent-ink border border-accent/60"
              >
                <Link2 className="w-3 h-3" />
                {t('Linked to Banking Transaction', 'Связано с операцией', 'Пов’язано з операцією')}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted mr-1">{t('Tags:', 'Теги:', 'Теги:')}</span>
            {draftTags.map((tg) => (
              <span
                key={tg}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-inset border border-line text-[11px] text-ink"
              >
                #{tg}
                <button
                  type="button"
                  onClick={() => onEditDraft({ tags: draftTags.filter((x) => x !== tg) })}
                  aria-label={`${t('Remove tag', 'Удалить тег', 'Видалити тег')} ${tg}`}
                  className="text-muted hover:text-ink"
                >
                  ×
                </button>
              </span>
            ))}
            <form onSubmit={handleAddTag} className="inline-flex items-center gap-1">
              <input
                type="text"
                value={newTagText}
                onChange={(e) => setNewTagText(e.target.value)}
                placeholder={t('+ tag', '+ тег', '+ тег')}
                className="w-16 bg-transparent text-[11px] text-muted outline-none focus:text-ink"
              />
              {newTagText.trim() && (
                <button
                  type="submit"
                  aria-label={t('Add tag', 'Добавить тег', 'Додати тег')}
                  className="w-4 h-4 rounded bg-ink text-canvas flex items-center justify-center text-[10px]"
                >
                  +
                </button>
              )}
            </form>
          </div>

          <div className="flex items-center gap-2 text-xs text-muted">
            <button
              type="button"
              onClick={onCopy}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-inset hover:text-ink"
            >
              <Share2 className="w-3.5 h-3.5" />
              {t('Copy', 'Копия', 'Копія')}
            </button>
            <button
              type="button"
              onClick={onToggleFavorite}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-inset ${
                activeNote?.is_favorite ? 'text-warn' : 'hover:text-ink'
              }`}
            >
              <Star className="w-3.5 h-3.5" fill={activeNote?.is_favorite ? 'currentColor' : 'none'} />
              {t('Favorite', 'Избранное', 'Обране')}
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="p-1 rounded-lg text-muted hover:text-danger"
              title={t('Delete note', 'Удалить заметку', 'Видалити нотатку')}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <textarea
          rows={12}
          value={draftContent}
          onChange={(e) => onEditDraft({ content: e.target.value })}
          aria-label={t('Note content', 'Текст заметки', 'Текст нотатки')}
          onBlur={onSave}
          placeholder={t(
            'Write your notes, architecture ideas, or meeting summaries...',
            'Записывайте идеи, заметки или итоги встреч...',
            'Записуйте ідеї, нотатки чи підсумки зустрічей...'
          )}
          className="w-full flex-1 min-h-[240px] rounded-[14px] bg-inset border border-line p-4 text-[13.5px] leading-7 text-ink outline-none focus:border-accent-ink/60 resize-y font-normal"
        />

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() =>
              onEditDraft({
                content: `${draftContent}\n\n• ${t('New Section:', 'Новый раздел:', 'Новий розділ:')}\n  `,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/60 transition-colors"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-muted" />
            {t('Add Section', 'Добавить раздел', 'Додати розділ')}
          </button>
          <button
            type="button"
            onClick={() =>
              onEditDraft({ content: `${draftContent}\n\n\`\`\`ts\n// code snippet\n\`\`\`\n` })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/60 transition-colors"
          >
            <Code2 className="w-3.5 h-3.5 text-muted" />
            {t('Code Block', 'Блок кода', 'Блок коду')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-inset border border-accent/60 text-xs font-medium text-accent-ink hover:bg-accent/20 transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? t('Saving...', 'Сохранение...', 'Збереження...') : t('Save Draft', 'Сохранить', 'Зберегти')}
          </button>
        </div>
      </fieldset>
    </BentoCard>
  );
});
NoteEditorPanel.displayName = 'NoteEditorPanel';
