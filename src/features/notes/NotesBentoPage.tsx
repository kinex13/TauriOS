import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, subDays } from 'date-fns';
import { getDateFnsLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { BentoCard } from '../../components/bento/BentoCard';
import { HatchedBarChart, HatchedBarItem } from '../../components/bento/HatchedBarChart';
import { SoftModal } from '../../components/ui/SoftModal';
import { noteRepository } from '../../repositories/NoteRepository';
import { NoteItem } from '../../types/notes';
import { NoteEditorPanel } from './components/NoteEditorPanel';
import { NotesSidebar } from './components/NotesSidebar';
import { NoteDraft, NoteDraftStore } from './NoteDraftStore';

const drafts = new NoteDraftStore(
  (id, draft) => noteRepository.update(id, draft),
  () => window.localStorage
);

export const NotesBentoPage: React.FC = () => {
  const { locale } = usePreferences();
  const { activeNoteId, setActiveNoteId, bumpRevision, revision } = useWorkspace();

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

  const editDraft = useCallback(
    (change: Partial<NoteDraft>) => {
      if (!activeNote || busyRef.current) return;
      drafts.edit(activeNote, change);
      setSavedToast(t('Unsaved changes', 'Есть несохранённые правки', 'Є незбережені зміни'));
      setEditVersion((value) => value + 1);
    },
    [activeNote, t]
  );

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
    const timer = window.setTimeout(() => {
      void saveNote(id);
    }, 650);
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

  const runAction = useCallback(
    async (action: () => Promise<void>): Promise<boolean> => {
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
    },
    [t]
  );

  const handleSelectNote = async (nextId: string) => {
    if (nextId === activeNote?.id) return;
    await runAction(async () => {
      if (activeNote && !(await saveNote(activeNote.id))) throw new Error('Save failed');
      setActiveNoteId(nextId);
      setSavedToast('');
    });
  };

  const handleSave = useCallback(() => {
    if (activeNote && !busyRef.current) void saveNote(activeNote.id);
  }, [activeNote, saveNote]);

  const handleCreateNote = useCallback(
    async (notebook?: string) =>
      runAction(async () => {
        if (activeNote && !(await saveNote(activeNote.id))) throw new Error('Save failed');
        const created = await noteRepository.create({
          title: t('Untitled Note', 'Новая заметка', 'Нова нотатка'),
          notebook: notebook ?? (selectedNotebook || 'General'),
          tags: selectedTag ? [selectedTag] : [],
          content: '',
        });
        loadVersion.current += 1;
        setLoading(false);
        setNotes((list) => [created, ...list]);
        setActiveNoteId(created.id);
        setSavedToast('');
        bumpRevision();
      }),
    [activeNote, saveNote, selectedNotebook, selectedTag, setActiveNoteId, bumpRevision, runAction, t]
  );

  const handleToggleFavorite = useCallback(() => {
    if (!activeNote) return;
    void runAction(async () => {
      const favorite = activeNote.is_favorite === 0;
      await noteRepository.update(activeNote.id, { is_favorite: favorite });
      setNotes((list) =>
        list.map((note) => (note.id === activeNote.id ? { ...note, is_favorite: favorite ? 1 : 0 } : note))
      );
      bumpRevision();
    });
  }, [activeNote, runAction, bumpRevision]);

  const handleDeleteActive = useCallback(() => {
    if (!activeNote) return;
    void runAction(async () => {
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
  }, [activeNote, notes, saveNote, runAction, setActiveNoteId, bumpRevision, t]);

  const handleCopy = useCallback(() => {
    void (async () => {
      try {
        if (!navigator.clipboard) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(`${draftTitle}\n\n${draftContent}`);
        setSavedToast(t('Copied to clipboard', 'Скопировано в буфер', 'Скопійовано в буфер'));
      } catch {
        setError(t('Could not copy the note.', 'Не удалось скопировать заметку.', 'Не вдалося скопіювати нотатку.'));
      }
    })();
  }, [draftTitle, draftContent, t]);

  const handleCreateNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNotebookName.trim()) return;
    if (!(await handleCreateNote(newNotebookName.trim()))) return;
    setSelectedNotebook(newNotebookName.trim());
    setNewNotebookName('');
    setNewNotebookModal(false);
  };

  const handleToggleTag = useCallback((tag: string) => {
    setSelectedTag((prev) => (prev === tag ? '' : tag));
  }, []);

  const hatchedOrg: HatchedBarItem[] = useMemo(
    () =>
      notebooks.map(([notebook, count]) => ({
        label: notebook,
        percent: Math.round(
          (notes.filter((note) => note.notebook === notebook && note.tags.length > 0).length / count) * 100
        ),
        tooltip: `${notebook}: ${t('notes with tags', 'заметки с тегами', 'нотатки з тегами')}`,
      })),
    [notebooks, notes, t]
  );

  const activityTrend = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const date = subDays(new Date(), 6 - index);
        const day = format(date, 'yyyy-MM-dd');
        return {
          label: format(date, 'dd MMM', { locale: dfLocale }),
          value: notes.filter((note) => format(new Date(note.created_at), 'yyyy-MM-dd') === day).length,
        };
      }),
    [notes, dfLocale]
  );

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch">
      {error && (
        <div role="alert" className="md:col-span-2 lg:col-span-12 rounded-xl border border-danger/40 p-3 text-sm text-danger flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setError('');
              void loadNotes();
            }}
            className="underline shrink-0"
          >
            {t('Retry', 'Повторить', 'Повторити')}
          </button>
        </div>
      )}
      {loading && notes.length === 0 && (
        <p role="status" className="md:col-span-2 lg:col-span-12 text-xs text-muted">
          {t('Loading notes…', 'Загрузка заметок…', 'Завантаження нотаток…')}
        </p>
      )}

      <NotesSidebar
        notebooks={notebooks}
        allTags={allTags}
        totalNotesCount={notes.length}
        selectedNotebook={selectedNotebook}
        onChangeNotebook={setSelectedNotebook}
        selectedTag={selectedTag}
        onToggleTag={handleToggleTag}
        search={search}
        onChangeSearch={setSearch}
        activityTrend={activityTrend}
        onCreateNote={(nb) => void handleCreateNote(nb)}
        onOpenNewNotebookModal={() => setNewNotebookModal(true)}
      />

      <NoteEditorPanel
        activeNote={activeNote}
        draftTitle={draftTitle}
        draftContent={draftContent}
        draftTags={draftTags}
        loading={loading}
        busy={busy}
        saving={saving}
        savedToast={savedToast}
        onEditDraft={editDraft}
        onSave={handleSave}
        onCopy={handleCopy}
        onToggleFavorite={handleToggleFavorite}
        onDelete={handleDeleteActive}
      />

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
