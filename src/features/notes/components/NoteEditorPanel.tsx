import React, { memo, useCallback, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { CheckSquare, Code2, Eye, FilePlus2, Link2, Pencil, Save, Share2, Star, Trash2 } from 'lucide-react';
import { usePreferences, useWorkspace } from '../../../app/LifeOSContext';
import { getDateFnsLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SoftSelect } from '../../../components/ui/SoftSelect';
import { AttachmentsSection } from '../../../components/attachments/AttachmentsSection';
import { useUIStore } from '../../../stores';
import { NoteItem } from '../../../types/notes';
import { NoteDraft } from '../NoteDraftStore';
import { MarkdownPreview } from './MarkdownPreview';

interface NoteEditorPanelProps {
  activeNote: NoteItem | null;
  notebooks: string[];
  draftTitle: string;
  draftContent: string;
  draftTags: string[];
  loading: boolean;
  busy: boolean;
  saving: boolean;
  savedToast: string;
  onEditDraft: (change: Partial<NoteDraft>) => void;
  onChangeNotebook: (notebook: string) => void;
  onSave: () => void;
  onCopy: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
}

export const NoteEditorPanel: React.FC<NoteEditorPanelProps> = memo(
  ({
    activeNote,
    notebooks,
    draftTitle,
    draftContent,
    draftTags,
    loading,
    busy,
    saving,
    savedToast,
    onEditDraft,
    onChangeNotebook,
    onSave,
    onCopy,
    onToggleFavorite,
    onDelete,
  }) => {
    const { locale } = usePreferences();
    const { navigate } = useWorkspace();
    const [newTagText, setNewTagText] = useState('');
    const [mode, setMode] = useState<'edit' | 'preview'>('edit');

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

    const handleToggleCheckbox = useCallback(
      (lineIndex: number) => {
        const lines = draftContent.split('\n');
        const line = lines[lineIndex];
        if (!line) return;
        if (/^\s*[-*]\s+\[ \]/.test(line)) {
          lines[lineIndex] = line.replace(/\[ \]/, '[x]');
        } else if (/^\s*[-*]\s+\[[xX]\]/.test(line)) {
          lines[lineIndex] = line.replace(/\[[xX]\]/, '[ ]');
        }
        onEditDraft({ content: lines.join('\n') });
      },
      [draftContent, onEditDraft]
    );

    const notebookOptions = Array.from(new Set([activeNote?.notebook || 'General', ...notebooks])).map(
      (nb) => ({ value: nb, label: nb })
    );

    return (
      <BentoCard className="md:col-span-2 lg:col-span-6 p-5 flex flex-col gap-3.5 min-h-0">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-line/70 shrink-0">
          <h2 className="text-sm font-medium text-ink truncate">
            {activeNote
              ? `${t('Active Note:', 'Заметка:', 'Нотатка:')} ${draftTitle || t('Untitled', 'Без названия', 'Без назви')}`
              : t('Your notes', 'Ваши заметки', 'Ваші нотатки')}
          </h2>
          <div className="flex items-center gap-2 shrink-0">
            {activeNote && (
              <div className="inline-flex items-center rounded-lg bg-inset border border-line p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMode('edit')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors ${
                    mode === 'edit' ? 'bg-card text-ink shadow-xs' : 'text-muted hover:text-ink'
                  }`}
                >
                  <Pencil className="w-3 h-3" />
                  {t('Edit', 'Редактор', 'Редактор')}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('preview')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors ${
                    mode === 'preview' ? 'bg-card text-ink shadow-xs' : 'text-muted hover:text-ink'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  {t('Preview', 'Просмотр', 'Перегляд')}
                </button>
              </div>
            )}
            {savedToast && (
              <span role="status" className="text-[11px] font-medium text-accent-ink shrink-0">
                {saving ? t('Saving…', 'Сохранение…', 'Збереження…') : savedToast}
              </span>
            )}
          </div>
        </div>

        {!activeNote && (
          <p className="text-sm text-muted py-4">
            {loading
              ? t('Loading your notes…', 'Загрузка заметок…', 'Завантаження нотаток…')
              : t(
                  'Create your first note with Add note.',
                  'Создайте первую заметку кнопкой «Заметка».',
                  'Створіть першу нотатку кнопкою «Нотатка».'
                )}
          </p>
        )}
        <fieldset
          disabled={!activeNote || busy}
          className="flex-1 min-h-0 flex flex-col gap-3 disabled:opacity-50"
        >
          <div className="space-y-1.5 shrink-0">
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
                  {formatDistanceToNow(new Date(activeNote.updated_at), {
                    addSuffix: true,
                    locale: dfLocale,
                  })}
                </span>
              )}
              <span>•</span>
              {activeNote && (
                <div className="min-w-[120px] max-w-[190px]">
                  <SoftSelect
                    variant="compact"
                    ariaLabel={t('Notebook', 'Блокнот', 'Нотатник')}
                    value={activeNote.notebook}
                    onChange={onChangeNotebook}
                    menuMinWidth={160}
                    options={notebookOptions}
                  />
                </div>
              )}
              {activeNote?.linked_transaction_id && (
                <button
                  type="button"
                  onClick={() => {
                    useUIStore.getState().setTargetTransactionId(activeNote.linked_transaction_id ?? null);
                    navigate('banking');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/20 text-accent-ink border border-accent/60 hover:bg-accent/30 transition-colors"
                >
                  <Link2 className="w-3 h-3" />
                  {t('Linked to Banking Transaction', 'Связано с операцией', 'Пов’язано з операцією')}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-line shrink-0">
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

            <div className="flex items-center gap-1.5 text-xs text-muted">
              <button
                type="button"
                onClick={onCopy}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-inset hover:text-ink transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                {t('Copy', 'Копия', 'Копія')}
              </button>
              <button
                type="button"
                onClick={onToggleFavorite}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-inset transition-colors ${
                  activeNote?.is_favorite ? 'text-warn' : 'hover:text-ink'
                }`}
              >
                <Star className="w-3.5 h-3.5" fill={activeNote?.is_favorite ? 'currentColor' : 'none'} />
                {t('Favorite', 'Избранное', 'Обране')}
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onDelete}
                aria-label={t('Delete note', 'Удалить заметку', 'Видалити нотатку')}
                title={t('Delete note', 'Удалить заметку', 'Видалити нотатку')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-muted hover:bg-danger/10 hover:text-danger transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t('Delete', 'Удалить', 'Видалити')}</span>
              </button>
            </div>
          </div>

          {mode === 'edit' ? (
            <textarea
              value={draftContent}
              onChange={(e) => onEditDraft({ content: e.target.value })}
              aria-label={t('Note content', 'Текст заметки', 'Текст нотатки')}
              onBlur={onSave}
              placeholder={t(
                'Write in Markdown (# Heading, - [ ] task, **bold**, `code`)...',
                'Пишите в Markdown (# Заголовок, - [ ] задача, **жирный**, `код`)...',
                'Пишіть у Markdown (# Заголовок, - [ ] задача, **жирний**, `код`)...'
              )}
              className="w-full flex-1 min-h-[200px] rounded-[14px] bg-inset border border-line p-4 text-[13.5px] leading-7 text-ink outline-none focus:border-accent-ink/60 resize-none font-normal overflow-y-auto"
            />
          ) : (
            <div className="w-full flex-1 min-h-[200px] rounded-[14px] bg-inset border border-line p-4 overflow-y-auto">
              <MarkdownPreview
                content={draftContent}
                emptyLabel={t(
                  'Nothing to preview yet.',
                  'Пока нечего отображать.',
                  'Поки немає чого відображати.'
                )}
                onToggleCheckbox={handleToggleCheckbox}
              />
            </div>
          )}

          {activeNote && (
            <div className="pt-2 border-t border-line/60 shrink-0">
              <AttachmentsSection entityType="note" entityId={activeNote.id} compact />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMode('edit');
                onEditDraft({
                  content: `${draftContent}${draftContent ? '\n\n' : ''}## ${t('New Section', 'Новый раздел', 'Новий розділ')}\n`,
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/60 transition-colors"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-muted" />
              {t('Add Section', 'Раздел', 'Розділ')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('edit');
                onEditDraft({
                  content: `${draftContent}${draftContent ? '\n' : ''}- [ ] `,
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/60 transition-colors"
            >
              <CheckSquare className="w-3.5 h-3.5 text-muted" />
              {t('Checklist', 'Чек-лист', 'Чек-лист')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('edit');
                onEditDraft({
                  content: `${draftContent}${draftContent ? '\n\n' : ''}\`\`\`ts\n// code snippet\n\`\`\`\n`,
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/60 transition-colors"
            >
              <Code2 className="w-3.5 h-3.5 text-muted" />
              {t('Code', 'Код', 'Код')}
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-accent/20 border border-accent/60 text-xs font-medium text-accent-ink hover:bg-accent/30 transition-colors disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {t('Save', 'Сохранить', 'Зберегти')}
            </button>
          </div>
        </fieldset>
      </BentoCard>
    );
  }
);
NoteEditorPanel.displayName = 'NoteEditorPanel';
