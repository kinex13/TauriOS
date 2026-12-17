import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, formatDistanceToNow, subDays } from 'date-fns';
import {
  Code2,
  FilePlus2,
  FileText,
  FolderPlus,
  Link2,
  Plus,
  Save,
  Search,
  Share2,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { getDateFnsLocale, tr } from '../../app/i18n';
import { useLifeOS } from '../../app/LifeOSContext';
import { ActionTile } from '../../components/bento/ActionTile';
import { BentoCard } from '../../components/bento/BentoCard';
import { HatchedBarChart, HatchedBarItem } from '../../components/bento/HatchedBarChart';
import { TrendAreaChart } from '../../components/bento/TrendAreaChart';
import { SoftModal } from '../../components/ui/SoftModal';
import { SoftSelect } from '../../components/ui/SoftSelect';
import { noteRepository } from '../../repositories/NoteRepository';
import { NoteItem } from '../../types/notes';
import { NoteDraft, NoteDraftStore } from './NoteDraftStore';

const drafts = new NoteDraftStore((id, draft) => noteRepository.update(id, draft), () => window.localStorage);

export const NotesBentoPage: React.FC = () => {
  const { locale, activeNoteId, setActiveNoteId, bumpRevision, revision, navigate } = useLifeOS();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const dfLocale = getDateFnsLocale(locale);

  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [selectedNotebook, setSelectedNotebook] = useState<string>('');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const loadVersion = useRef(0);
  const [editVersion, setEditVersion] = useState(0);
  const activeIdRef = useRef(activeNoteId);
  activeIdRef.current = activeNoteId;

  const [newTagText, setNewTagText] = useState('');
  const [newNotebookModal, setNewNotebookModal] = useState(false);
  const [newNotebookName, setNewNotebookName] = useState('');

  const loadNotes = useCallback(async () => {
    const request = ++loadVersion.current;
    setLoading(true);
    try {
      const list = await noteRepository.findAll();
      if (request !== loadVersion.current) return;
      setNotes(list);
      if (!list.some((note) => note.id === activeIdRef.current)) {
        setActiveNoteId(list[0]?.id ?? null);
      }
    } catch {
      if (request === loadVersion.current) {
        setError(t('Could not load notes. Your drafts are kept here.', 'Не удалось загрузить заметки.', 'Не вдалося завантажити нотатки.'));
      }
    } finally {
      if (request === loadVersion.current) setLoading(false);
    }
  }, [setActiveNoteId, t]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes, revision]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) ?? null,
    [notes, activeNoteId]
  );

  const draft = activeNote ? drafts.get(activeNote) : { title: '', content: '', tags: [] };
  const { title: draftTitle, content: draftContent, tags: draftTags } = draft;
  const editDraft = (change: Partial<NoteDraft>) => {
    if (!activeNote || busyRef.current) return;
    drafts.edit(activeNote, change);
    setSavedToast(t('Unsaved changes', 'Есть несохранённые правки', 'Є незбережені зміни'));
    setEditVersion((value) => value + 1);
  };

  const saveNote = useCallback(
    async (id: string): Promise<boolean> => {
      const hadChanges = drafts.isDirty(id);
      setSaving(true);
      try {
        const saved = await drafts.save(id);
        if (hadChanges) {
          setNotes((list) =>
            list.map((note) =>
              note.id === id ? { ...note, ...saved, updated_at: new Date().toISOString() } : note
            )
          );
          bumpRevision();
        }
        setError('');
        setSavedToast(t('Saved', 'Сохранено', 'Збережено'));
        setEditVersion((value) => value + 1);
        return true;
      } catch {
        setError(
          t(
            'Could not save this note. Use Save Draft to retry.',
            'Не удалось сохранить заметку. Черновик сохранён, повторите попытку.',
            'Не вдалося зберегти нотатку. Чернетка збережена, повторіть спробу.'
          )
        );
        return false;
      } finally {
        setSaving(false);
      }
    },
    [bumpRevision, t]
  );

  useEffect(() => {
    const id = activeNote?.id;
    if (!id || !drafts.isDirty(id) || busy) return;
    const timer = window.setTimeout(() => { void saveNote(id); }, 650);
    return () => window.clearTimeout(timer);
  }, [activeNote?.id, editVersion, busy, saveNote]);

  useEffect(() => {
    const preventUnsavedClose = (event: BeforeUnloadEvent) => {
      if (drafts.dirtyIds().length === 0) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', preventUnsavedClose);
    return () => {
      loadVersion.current += 1;
      window.removeEventListener('beforeunload', preventUnsavedClose);
      for (const id of drafts.dirtyIds()) void drafts.save(id).catch(() => {});
    };
  }, []);

  const notebooks = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      map.set(n.notebook, (map.get(n.notebook) ?? 0) + 1);
    }
    return Array.from(map.entries());
  }, [notes]);

  const allTags = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      for (const tg of n.tags) {
        map.set(tg, (map.get(tg) ?? 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [notes]);

  const filteredSnippets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      if (selectedNotebook && n.notebook !== selectedNotebook) return false;
      if (selectedTag && !n.tags.includes(selectedTag)) return false;
      if (q && !n.title.toLowerCase().includes(q) && !n.content.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [notes, selectedNotebook, selectedTag, search]);

  const runAction = async (action: () => Promise<void>): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch {
      setError(
        t(
          'Could not complete this action. Your draft is kept here.',
          'Не удалось выполнить действие. Черновик сохранён.',
          'Не вдалося виконати дію. Чернетка збережена.'
        )
      );
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleSelectNote = async (nextId: string) => {
    if (nextId === activeNote?.id) return;
    await runAction(async () => {
      if (activeNote && !(await saveNote(activeNote.id))) throw new Error('Save failed');
      setActiveNoteId(nextId);
      setSavedToast('');
      setNewTagText('');
    });
  };

  const handleSave = async () => {
    if (activeNote && !busyRef.current) await saveNote(activeNote.id);
  };

  const handleCreateNote = async (notebook = selectedNotebook || 'General') =>
    runAction(async () => {
      if (activeNote && !(await saveNote(activeNote.id))) throw new Error('Save failed');
      const created = await noteRepository.create({
        title: t('Untitled Note', 'Новая заметка', 'Нова нотатка'),
        notebook,
        tags: selectedTag ? [selectedTag] : [],
        content: '',
      });
      loadVersion.current += 1;
      setLoading(false);
      setNotes((list) => [created, ...list]);
      setActiveNoteId(created.id);
      setSavedToast('');
      setNewTagText('');
      bumpRevision();
    });

  const handleToggleFavorite = async () => {
    if (!activeNote) return;
    await runAction(async () => {
      const favorite = activeNote.is_favorite === 0;
      await noteRepository.update(activeNote.id, { is_favorite: favorite });
      setNotes((list) =>
        list.map((note) => (note.id === activeNote.id ? { ...note, is_favorite: favorite ? 1 : 0 } : note))
      );
      bumpRevision();
    });
  };

  const handleDeleteActive = async () => {
    if (!activeNote) return;
    await runAction(async () => {
      if (!(await saveNote(activeNote.id))) throw new Error('Save failed');
      await noteRepository.softDelete(activeNote.id);
      drafts.forget(activeNote.id);
      loadVersion.current += 1;
      setLoading(false);
      const remaining = notes.filter((note) => note.id !== activeNote.id);
      setNotes(remaining);
      setActiveNoteId(remaining[0]?.id ?? null);
      setSavedToast(t('Note deleted', 'Заметка удалена', 'Нотатку видалено'));
      bumpRevision();
    });
  };

  const handleCopy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(`${draftTitle}\n\n${draftContent}`);
      setSavedToast(t('Copied to clipboard', 'Скопировано в буфер', 'Скопійовано в буфер'));
    } catch {
      setError(t('Could not copy the note.', 'Не удалось скопировать заметку.', 'Не вдалося скопіювати нотатку.'));
    }
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTagText.trim().replace(/^#/, '').toLowerCase();
    if (!cleaned || draftTags.includes(cleaned)) return;
    editDraft({ tags: [...draftTags, cleaned] });
    setNewTagText('');
  };

  const handleCreateNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNotebookName.trim()) return;
    if (!(await handleCreateNote(newNotebookName.trim()))) return;
    setSelectedNotebook(newNotebookName.trim());
    setNewNotebookName('');
    setNewNotebookModal(false);
  };

  const hatchedOrg: HatchedBarItem[] = notebooks.map(([notebook, count]) => ({
    label: notebook,
    percent: Math.round((notes.filter((note) => note.notebook === notebook && note.tags.length > 0).length / count) * 100),
    tooltip: `${notebook}: ${t('notes with tags', 'заметки с тегами', 'нотатки з тегами')}`,
  }));
  const activityTrend = Array.from({ length: 7 }, (_, index) => {
    const date = subDays(new Date(), 6 - index);
    const day = format(date, 'yyyy-MM-dd');
    return {
      label: format(date, 'dd MMM', { locale: dfLocale }),
      value: notes.filter((note) => format(new Date(note.created_at), 'yyyy-MM-dd') === day).length,
    };
  });

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch">
      {error && (
        <div role="alert" className="md:col-span-2 lg:col-span-12 rounded-xl border border-danger/40 p-3 text-sm text-danger flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => { setError(''); void loadNotes(); }} className="underline shrink-0">
            {t('Retry', 'Повторить', 'Повторити')}
          </button>
        </div>
      )}
      {loading && notes.length === 0 && (
        <p role="status" className="md:col-span-2 lg:col-span-12 text-xs text-muted">
          {t('Loading notes…', 'Загрузка заметок…', 'Завантаження нотаток…')}
        </p>
      )}

      {/* LEFT COLUMN */}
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
                onClick={() => setSelectedNotebook('')}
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
                onClick={() => void handleCreateNote()}
              />
              <button
                type="button"
                onClick={() => void handleCreateNote(t('Quick Drafts', 'Черновики', 'Чернетки'))}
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
                onClick={() => setNewNotebookModal(true)}
              />
              <div className="flex-1 min-w-0 bento-inner p-3 flex flex-col justify-between gap-1.5">
                <div className="flex items-center justify-between text-[10px] text-muted px-0.5">
                  <span>{t('Notebook', 'Блокнот', 'Нотатник')}</span>
                  <span>{notes.length} {t('items', 'шт.', 'шт.')}</span>
                </div>
                <SoftSelect
                  variant="compact"
                  ariaLabel={t('Filter by notebook', 'Фильтр по блокноту', 'Фільтр за нотатником')}
                  value={selectedNotebook}
                  onChange={(val) => setSelectedNotebook(val)}
                  menuMinWidth={190}
                  className="w-full"
                  options={[
                    { value: '', label: t('All notebooks', 'Все блокноты', 'Усі нотатники'), hint: `${notes.length}` },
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
                onClick={() => setSelectedTag((prev) => (prev === tag ? '' : tag))}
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
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search notes...', 'Поиск заметок...', 'Пошук нотаток...')}
              className="flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-muted"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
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

      {/* CENTER COLUMN: Active Note Editor */}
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
              onChange={(e) => editDraft({ title: e.target.value })}
              aria-label={t('Note title', 'Заголовок заметки', 'Заголовок нотатки')}
              onBlur={() => void handleSave()}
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
                    onClick={() => editDraft({ tags: draftTags.filter((x) => x !== tg) })}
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
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-inset hover:text-ink"
              >
                <Share2 className="w-3.5 h-3.5" />
                {t('Copy', 'Копия', 'Копія')}
              </button>
              <button
                type="button"
                onClick={() => void handleToggleFavorite()}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-inset ${
                  activeNote?.is_favorite ? 'text-warn' : 'hover:text-ink'
                }`}
              >
                <Star className="w-3.5 h-3.5" fill={activeNote?.is_favorite ? 'currentColor' : 'none'} />
                {t('Favorite', 'Избранное', 'Обране')}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteActive()}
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
            onChange={(e) => editDraft({ content: e.target.value })}
            aria-label={t('Note content', 'Текст заметки', 'Текст нотатки')}
            onBlur={() => void handleSave()}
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
              onClick={() => editDraft({ content: `${draftContent}\n\n• ${t('New Section:', 'Новый раздел:', 'Новий розділ:')}\n  ` })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/60 transition-colors"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-muted" />
              {t('Add Section', 'Добавить раздел', 'Додати розділ')}
            </button>
            <button
              type="button"
              onClick={() => editDraft({ content: `${draftContent}\n\n\`\`\`ts\n// code snippet\n\`\`\`\n` })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/60 transition-colors"
            >
              <Code2 className="w-3.5 h-3.5 text-muted" />
              {t('Code Block', 'Блок кода', 'Блок коду')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-inset border border-accent/60 text-xs font-medium text-accent-ink hover:bg-accent/20 transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? t('Saving...', 'Сохранение...', 'Збереження...') : t('Save Draft', 'Сохранить', 'Зберегти')}
            </button>
          </div>
        </fieldset>
      </BentoCard>

      {/* RIGHT COLUMN */}
      <div className="md:col-span-2 lg:col-span-4 flex flex-col gap-4">
        <BentoCard className="p-4 space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-sm font-medium text-ink">{t('Note Organization', 'Организация заметок', 'Організація нотаток')}</h3>
              <div className="text-3xl font-semibold text-ink tracking-tight tabular-nums mt-1">
                {Math.min(100, Math.round((notes.filter((n) => n.tags.length > 0).length / Math.max(1, notes.length)) * 100))}%
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-accent/20 text-accent-ink border border-accent/60">
              {notes.filter((note) => note.tags.length > 0).length}/{notes.length} {t('tagged', 'с тегами', 'з тегами')}
            </span>
          </div>

          <HatchedBarChart items={hatchedOrg} />
        </BentoCard>

        <BentoCard className="p-4 flex-1 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-ink">{t('Recent Snippets', 'Недавние заметки', 'Нещодавні нотатки')}</h3>
            <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-inset border border-line text-muted">
              {filteredSnippets.length} {t('Items', 'Шт.', 'Шт.')}
            </span>
          </div>

          <div className="divide-y divide-line max-h-[300px] overflow-y-auto pr-0.5">
            {!loading && filteredSnippets.length === 0 && (
              <p className="py-4 text-xs text-muted">
                {notes.length
                  ? t('No notes match these filters.', 'Нет заметок по фильтру.', 'Немає нотаток за фільтром.')
                  : t('No notes yet.', 'Заметок пока нет.', 'Нотаток ще немає.')}
              </p>
            )}
            {filteredSnippets.map((item) => {
              const isSelected = item.id === activeNote?.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleSelectNote(item.id)}
                  disabled={busy}
                  className={`w-full text-left bento-row px-2.5 py-2.5 ${isSelected ? 'bg-inset' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink truncate">{item.title}</span>
                    <span className="text-[10px] text-muted shrink-0">{item.updated_at.slice(5, 10)}</span>
                  </div>
                  <p className="text-[11px] text-muted truncate mt-1">
                    {item.content.replace(/\s+/g, ' ').slice(0, 60) || t('Empty note', 'Пустая заметка', 'Порожня нотатка')}
                  </p>
                </button>
              );
            })}
          </div>
        </BentoCard>
      </div>

      {/* New Notebook Modal */}
      <SoftModal
        open={newNotebookModal}
        onClose={() => setNewNotebookModal(false)}
        title={t('New Notebook', 'Новый блокнот', 'Новий нотатник')}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleCreateNotebook} className="space-y-4">
          <input
            type="text"
            required
            autoFocus
            value={newNotebookName}
            onChange={(e) => setNewNotebookName(e.target.value)}
            placeholder={t('e.g. Architecture, Finance, Health...', 'Например: Финансы, Идеи, Здоровье...', 'Наприклад: Фінанси, Ідеї, Здоров’я...')}
            className="w-full rounded-xl bg-inset border border-line px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent-ink/60"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewNotebookModal(false)}
              className="px-3.5 py-1.5 text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              disabled={busy || loading || !newNotebookName.trim()}
              className="px-4 py-1.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
            >
              {t('Create', 'Создать', 'Створити')}
            </button>
          </div>
        </form>
      </SoftModal>
    </div>
  );
};
