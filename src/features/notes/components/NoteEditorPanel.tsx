import React, { memo, useCallback, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import {
  ArrowLeft,
  CheckSquare,
  Code2,
  Copy,
  Eye,
  FilePlus2,
  FileText,
  Link2,
  LoaderCircle,
  Pencil,
  Plus,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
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
  onCreateNote: () => void;
  onEditDraft: (change: Partial<NoteDraft>) => void;
  onChangeNotebook: (notebook: string) => void;
  onSave: () => void;
  onCopy: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
  onBackToList?: () => void;
  className?: string;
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
    onCreateNote,
    onEditDraft,
    onChangeNotebook,
    onSave,
    onCopy,
    onToggleFavorite,
    onDelete,
    onBackToList,
    className = '',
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

    // Clean empty / loading state — never render a dead disabled form
    if (!activeNote) {
      return (
        <BentoCard
          tone="notes"
          className={`lg:col-span-6 xl:col-span-7 p-6 flex flex-col items-center justify-center text-center min-h-[320px] ${className}`}
        >
          {loading ? (
            <div className="flex flex-col items-center gap-2.5 text-muted">
              <LoaderCircle className="w-6 h-6 animate-spin text-accent-ink" />
              <p className="text-sm">
                {t('Loading your notes…', 'Загрузка заметок…', 'Завантаження нотаток…')}
              </p>
            </div>
          ) : (
            <div className="max-w-xs space-y-3.5 flex flex-col items-center">
              <div className="w-12 h-12 rounded-2xl bg-inset border border-line flex items-center justify-center text-muted">
                <FileText className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-ink">
                  {t('No note selected', 'Нет выбранной заметки', 'Нотатку не вибрано')}
                </h2>
                <p className="text-xs text-muted leading-relaxed">
                  {t(
                    'Select a note from the list or create a new Markdown note to start writing.',
                    'Выберите заметку из списка слева или создайте новую заметку в Markdown.',
                    'Оберіть нотатку зі списку ліворуч або створіть нову нотатку у Markdown.'
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onCreateNote}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                <Plus className="w-4 h-4" />
                {t('Create Note', 'Создать заметку', 'Створити нотатку')}
              </button>
            </div>
          )}
        </BentoCard>
      );
    }

    return (
      <BentoCard
        tone="notes"
        className={`lg:col-span-6 xl:col-span-7 p-4 flex flex-col gap-2.5 min-h-0 ${className}`}
      >
        {/* Top Compact Toolbar — always visible at 1024x680 */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pb-2.5 border-b border-line/70 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {onBackToList && (
              <button
                type="button"
                onClick={onBackToList}
                className="lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-inset border border-line text-[11.5px] font-medium text-ink"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t('List', 'Список', 'Список')}
              </button>
            )}

            {/* Edit / Preview Segmented Toggle */}
            <div className="inline-flex items-center rounded-lg bg-inset border border-line p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMode('edit')}
                aria-pressed={mode === 'edit'}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors ${
                  mode === 'edit' ? 'bg-card text-ink font-medium shadow-xs' : 'text-muted hover:text-ink'
                }`}
              >
                <Pencil className="w-3 h-3" />
                {t('Edit', 'Редактор', 'Редактор')}
              </button>
              <button
                type="button"
                onClick={() => setMode('preview')}
                aria-pressed={mode === 'preview'}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors ${
                  mode === 'preview' ? 'bg-card text-ink font-medium shadow-xs' : 'text-muted hover:text-ink'
                }`}
              >
                <Eye className="w-3 h-3" />
                {t('Preview', 'Просмотр', 'Перегляд')}
              </button>
            </div>

            <span className="hidden sm:inline-block h-4 w-px bg-line/80 mx-0.5" aria-hidden="true" />

            {/* Formatting actions */}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode('edit');
                onEditDraft({
                  content: `${draftContent}${draftContent ? '\n\n' : ''}## ${t('New Section', 'Новый раздел', 'Новий розділ')}\n`,
                });
              }}
              title={t('Insert section heading', 'Вставить раздел', 'Вставити розділ')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-inset/80 border border-line/80 text-[11px] text-ink hover:border-accent/60 transition-colors"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-muted" />
              <span>{t('Section', 'Раздел', 'Розділ')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode('edit');
                onEditDraft({
                  content: `${draftContent}${draftContent ? '\n' : ''}- [ ] `,
                });
              }}
              title={t('Insert checklist item', 'Вставить чек-лист', 'Вставити чек-лист')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-inset/80 border border-line/80 text-[11px] text-ink hover:border-accent/60 transition-colors"
            >
              <CheckSquare className="w-3.5 h-3.5 text-muted" />
              <span>{t('Checklist', 'Чек-лист', 'Чек-лист')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode('edit');
                onEditDraft({
                  content: `${draftContent}${draftContent ? '\n\n' : ''}\`\`\`ts\n// code snippet\n\`\`\`\n`,
                });
              }}
              title={t('Insert code block', 'Вставить блок кода', 'Вставити блок коду')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-inset/80 border border-line/80 text-[11px] text-ink hover:border-accent/60 transition-colors"
            >
              <Code2 className="w-3.5 h-3.5 text-muted" />
              <span>{t('Code', 'Код', 'Код')}</span>
            </button>
          </div>

          {/* Right actions: Favorite, Copy, Delete, Status, Save */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={onToggleFavorite}
              aria-label={t('Favorite', 'Избранное', 'Обране')}
              aria-pressed={activeNote.is_favorite === 1}
              title={t('Favorite', 'Избранное', 'Обране')}
              className={`p-1.5 rounded-lg hover:bg-inset transition-colors ${
                activeNote.is_favorite ? 'text-warn' : 'text-muted hover:text-ink'
              }`}
            >
              <Star className="w-3.5 h-3.5" fill={activeNote.is_favorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onCopy}
              aria-label={t('Copy note', 'Копировать заметку', 'Копіювати нотатку')}
              title={t('Copy', 'Копия', 'Копія')}
              className="p-1.5 rounded-lg text-muted hover:bg-inset hover:text-ink transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={busy}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onDelete}
              aria-label={t('Delete note', 'Удалить заметку', 'Видалити нотатку')}
              title={t('Delete', 'Удалить', 'Видалити')}
              className="p-1.5 rounded-lg text-muted hover:bg-danger/10 hover:text-danger transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>

            {savedToast && (
              <span
                role="status"
                className="px-1.5 text-[11px] font-medium text-accent-ink whitespace-nowrap"
              >
                {saving ? t('Saving…', 'Сохранение…', 'Збереження…') : savedToast}
              </span>
            )}

            <button
              type="button"
              onClick={onSave}
              disabled={saving || busy}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent/20 border border-accent/60 text-[11.5px] font-medium text-accent-ink hover:bg-accent/30 transition-colors disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t('Save', 'Сохранить', 'Зберегти')}</span>
            </button>
          </div>
        </div>

        {/* Note Title & Metadata */}
        <div className="space-y-1.5 shrink-0">
          <input
            type="text"
            disabled={busy}
            value={draftTitle}
            onChange={(e) => onEditDraft({ title: e.target.value })}
            aria-label={t('Note title', 'Заголовок заметки', 'Заголовок нотатки')}
            onBlur={onSave}
            placeholder={t('Note title...', 'Заголовок заметки...', 'Заголовок нотатки...')}
            className="w-full bg-transparent text-xl font-semibold tracking-tight text-ink outline-none placeholder:text-faint"
          />

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-muted pb-1.5 border-b border-line/60">
            <span>
              {t('Updated', 'Обновлено', 'Оновлено')}{' '}
              {formatDistanceToNow(new Date(activeNote.updated_at), {
                addSuffix: true,
                locale: dfLocale,
              })}
            </span>
            <span aria-hidden="true">·</span>
            <div className="min-w-[110px] max-w-[175px]">
              <SoftSelect
                variant="compact"
                ariaLabel={t('Notebook', 'Блокнот', 'Нотатник')}
                value={activeNote.notebook}
                onChange={onChangeNotebook}
                menuMinWidth={150}
                options={notebookOptions}
              />
            </div>

            {activeNote.linked_transaction_id && (
              <button
                type="button"
                onClick={() => {
                  useUIStore.getState().setTargetTransactionId(activeNote.linked_transaction_id ?? null);
                  navigate('banking');
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/20 text-accent-ink border border-accent/60 hover:bg-accent/30 transition-colors"
              >
                <Link2 className="w-3 h-3" />
                {t('Linked transaction', 'Связанная операция', 'Пов’язана операція')}
              </button>
            )}

            {/* Inline Tags */}
            <div className="flex flex-wrap items-center gap-1 ml-auto">
              {draftTags.map((tg) => (
                <span
                  key={tg}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-inset border border-line text-[10.5px] text-ink"
                >
                  #{tg}
                  <button
                    type="button"
                    disabled={busy}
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
                  disabled={busy}
                  value={newTagText}
                  onChange={(e) => setNewTagText(e.target.value)}
                  placeholder={t('+ tag', '+ тег', '+ тег')}
                  className="w-14 bg-transparent text-[11px] text-muted outline-none focus:text-ink"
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
          </div>
        </div>

        {/* Markdown Editor / Preview Area */}
        {mode === 'edit' ? (
          <textarea
            disabled={busy}
            value={draftContent}
            onChange={(e) => onEditDraft({ content: e.target.value })}
            aria-label={t('Note content', 'Текст заметки', 'Текст нотатки')}
            onBlur={onSave}
            placeholder={t(
              'Write in Markdown (# Heading, - [ ] task, **bold**, `code`)...',
              'Пишите в Markdown (# Заголовок, - [ ] задача, **жирный**, `код`)...',
              'Пишіть у Markdown (# Заголовок, - [ ] задача, **жирний**, `код`)...'
            )}
            className="w-full flex-1 min-h-[180px] rounded-[14px] bg-inset border border-line p-3.5 text-[13.5px] leading-7 text-ink outline-none focus:border-accent-ink/60 resize-none font-normal overflow-y-auto"
          />
        ) : (
          <div className="w-full flex-1 min-h-[180px] rounded-[14px] bg-inset border border-line p-3.5 overflow-y-auto">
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

        {/* Attachments */}
        <div className="pt-2 border-t border-line/60 shrink-0">
          <AttachmentsSection entityType="note" entityId={activeNote.id} compact />
        </div>
      </BentoCard>
    );
  }
);
NoteEditorPanel.displayName = 'NoteEditorPanel';
