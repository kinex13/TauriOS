import { LatestOperation, afterSaving, type Operation } from '../../services/Operations';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Folder, List } from 'lucide-react';
import { tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { SoftModal } from '../../components/ui/SoftModal';
import { noteRepository } from '../../repositories/NoteRepository';
import { NoteItem } from '../../types/notes';
import { NoteEditorPanel } from './components/NoteEditorPanel';
import { NotesListPanel } from './components/NotesListPanel';
import { NotesSidebar } from './components/NotesSidebar';
import { NoteDraft, NoteDraftStore } from './NoteDraftStore';

const drafts = new NoteDraftStore(
  (id, draft) => noteRepository.update(id, draft),
  () => window.localStorage
);

type MobilePane = 'folders' | 'list' | 'editor';

export const NotesBentoPage: React.FC = () => {
  const { locale } = usePreferences();
  const { activeNoteId, setActiveNoteId, bumpRevision, revision, pendingIntent, consumeIntent } =
    useWorkspace();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [deletedNotes, setDeletedNotes] = useState<NoteItem[]>([]);
  const [showTrash, setShowTrash] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [selectedNotebook, setSelectedNotebook] = useState<string>('');
  const [search, setSearch] = useState('');
  const [mobilePane, setMobilePane] = useState<MobilePane>('list');
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState('');
  const [load, setLoad] = useState<Operation>({ status: 'loading' });
  const loading = load.status === 'loading';
  const [error, setError] = useState('');
  const [deletedUndo, setDeletedUndo] = useState<{ id: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const loader = useRef(new LatestOperation());
  const [editVersion, setEditVersion] = useState(0);
  const activeIdRef = useRef(activeNoteId);
  activeIdRef.current = activeNoteId;

  const [newNotebookModal, setNewNotebookModal] = useState(false);
  const [newNotebookName, setNewNotebookName] = useState('');
  const [renameNotebookTarget, setRenameNotebookTarget] = useState<string | null>(null);
  const [renameNotebookValue, setRenameNotebookValue] = useState('');
  const [deleteNotebookTarget, setDeleteNotebookTarget] = useState<string | null>(null);
  const [hardDeleteTarget, setHardDeleteTarget] = useState<NoteItem | null>(null);

  const loadNotes = useCallback(async () => {
    await loader.current.run(
      'notes.load',
      () => Promise.all([noteRepository.findAll(), noteRepository.findDeleted()]),
      ([list, trashed]) => {
        setNotes(list);
        setDeletedNotes(trashed);
        if (!list.some((note) => note.id === activeIdRef.current)) {
          setActiveNoteId(list[0]?.id ?? null);
        }
      },
      (state) => {
        setLoad(state);
        if (state.status === 'error') {
          setError(
            t(
              'Could not load notes. Your drafts are kept here.',
              'Не удалось загрузить заметки.',
              'Не вдалося завантажити нотатки.'
            )
          );
        }
      }
    );
  }, [setActiveNoteId, t]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes, revision]);

  useEffect(() => {
    if (!deletedUndo) return;
    const timer = window.setTimeout(() => setDeletedUndo(null), 7000);
    return () => window.clearTimeout(timer);
  }, [deletedUndo]);

  const activeNote = useMemo(() => notes.find((n) => n.id === activeNoteId) ?? null, [notes, activeNoteId]);

  const draft = activeNote ? drafts.get(activeNote) : { title: '', content: '', tags: [] };
  const { title: draftTitle, content: draftContent, tags: draftTags } = draft;

  const editDraft = useCallback(
    (change: Partial<NoteDraft>) => {
      if (!activeNote || busyRef.current) return;
      drafts.edit(activeNote, change);
      setSavedToast(t('Unsaved', 'Есть правки', 'Є зміни'));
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
            'Could not save this note. Use Save to retry.',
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
      loader.current.cancel();
      window.removeEventListener('beforeunload', preventUnsavedClose);
      for (const id of drafts.dirtyIds())
        void drafts.save(id).catch(() => console.error('notes.flush.failed'));
    };
  }, []);

  const notebooks = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      map.set(n.notebook, (map.get(n.notebook) ?? 0) + 1);
    }
    return Array.from(map.entries());
  }, [notes]);

  const notebookNames = useMemo(() => notebooks.map(([name]) => name), [notebooks]);

  const favoritesCount = useMemo(() => notes.filter((n) => n.is_favorite === 1).length, [notes]);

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
      if (favoritesOnly && n.is_favorite !== 1) return false;
      if (selectedNotebook && n.notebook !== selectedNotebook) return false;
      if (selectedTag && !n.tags.includes(selectedTag)) return false;
      if (q && !n.title.toLowerCase().includes(q) && !n.content.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [notes, favoritesOnly, selectedNotebook, selectedTag, search]);

  const filteredTrash = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deletedNotes.filter((n) => {
      if (q && !n.title.toLowerCase().includes(q) && !n.content.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [deletedNotes, search]);

  const listHeading = useMemo(() => {
    if (showTrash) return t('Trash', 'Корзина', 'Кошик');
    if (favoritesOnly) return t('Favorites', 'Избранное', 'Обране');
    if (selectedNotebook) return selectedNotebook;
    if (selectedTag) return `#${selectedTag}`;
    return t('All Notes', 'Все заметки', 'Усі нотатки');
  }, [showTrash, favoritesOnly, selectedNotebook, selectedTag, t]);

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

  const handleSelectNote = useCallback(
    async (nextId: string) => {
      if (nextId === activeNote?.id) {
        setMobilePane('editor');
        return;
      }
      await runAction(async () => {
        await afterSaving(activeNote?.id, saveNote, () => nextId);
        setShowTrash(false);
        setActiveNoteId(nextId);
        setSavedToast('');
        setMobilePane('editor');
      });
    },
    [activeNote?.id, runAction, saveNote, setActiveNoteId]
  );

  const handleSave = useCallback(() => {
    if (activeNote && !busyRef.current) void saveNote(activeNote.id);
  }, [activeNote, saveNote]);

  const handleCreateNote = useCallback(
    async (notebook?: string) =>
      runAction(async () => {
        const created = await afterSaving(
          activeNote && drafts.isDirty(activeNote.id) ? activeNote.id : undefined,
          saveNote,
          () =>
            noteRepository.create({
              title: t('Untitled Note', 'Новая заметка', 'Нова нотатка'),
              notebook: notebook ?? (selectedNotebook || 'General'),
              tags: selectedTag ? [selectedTag] : [],
              content: '',
            })
        );
        loader.current.cancel();
        setLoad({ status: 'idle' });
        setShowTrash(false);
        setFavoritesOnly(false);
        setNotes((list) => [created, ...list]);
        setActiveNoteId(created.id);
        setSavedToast('');
        setMobilePane('editor');
        bumpRevision();
      }),
    [activeNote, saveNote, selectedNotebook, selectedTag, setActiveNoteId, bumpRevision, runAction, t]
  );

  useEffect(() => {
    if (pendingIntent !== 'new-note' || loading) return;
    consumeIntent();
    void handleCreateNote();
  }, [pendingIntent, loading, consumeIntent, handleCreateNote]);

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

  const handleChangeNoteNotebook = useCallback(
    (nextNotebook: string) => {
      if (!activeNote || nextNotebook === activeNote.notebook) return;
      void runAction(async () => {
        await noteRepository.update(activeNote.id, { notebook: nextNotebook });
        setNotes((list) => list.map((n) => (n.id === activeNote.id ? { ...n, notebook: nextNotebook } : n)));
        setSavedToast(t('Moved', 'Перенесено', 'Перенесено'));
        bumpRevision();
      });
    },
    [activeNote, runAction, bumpRevision, t]
  );

  const handleDeleteById = useCallback(
    (target: NoteItem) => {
      const removed = { id: target.id, title: target.title };
      void runAction(async () => {
        await noteRepository.softDelete(target.id);
        drafts.forget(target.id);
        loader.current.cancel();
        setLoad({ status: 'idle' });
        const remainingAll = notes.filter((note) => note.id !== target.id);
        const remainingFiltered = filteredSnippets.filter((note) => note.id !== target.id);
        setNotes(remainingAll);
        setDeletedNotes((prev) => [{ ...target, deleted_at: new Date().toISOString() }, ...prev]);
        if (activeIdRef.current === target.id) {
          const nextId = remainingFiltered[0]?.id ?? remainingAll[0]?.id ?? null;
          setActiveNoteId(nextId);
          if (!nextId) setMobilePane('list');
        }
        setDeletedUndo(removed);
        setSavedToast(t('Moved to trash', 'В корзине', 'У кошику'));
        bumpRevision();
      });
    },
    [notes, filteredSnippets, runAction, setActiveNoteId, bumpRevision, t]
  );

  const handleDeleteActive = useCallback(() => {
    if (!activeNote) return;
    handleDeleteById(activeNote);
  }, [activeNote, handleDeleteById]);

  const handleRestoreNote = useCallback(
    (id: string) => {
      void runAction(async () => {
        await noteRepository.restore(id);
        await loadNotes();
        setShowTrash(false);
        setActiveNoteId(id);
        setMobilePane('editor');
        setSavedToast(t('Restored', 'Восстановлено', 'Відновлено'));
        bumpRevision();
      });
    },
    [runAction, loadNotes, setActiveNoteId, bumpRevision, t]
  );

  const handleUndoDeleteNote = useCallback(() => {
    if (!deletedUndo) return;
    const { id } = deletedUndo;
    setDeletedUndo(null);
    handleRestoreNote(id);
  }, [deletedUndo, handleRestoreNote]);

  const handleConfirmHardDelete = useCallback(() => {
    if (!hardDeleteTarget) return;
    const target = hardDeleteTarget;
    setHardDeleteTarget(null);
    void runAction(async () => {
      await noteRepository.hardDelete(target.id);
      drafts.forget(target.id);
      setDeletedNotes((prev) => prev.filter((n) => n.id !== target.id));
      setSavedToast(t('Deleted forever', 'Удалено навсегда', 'Видалено назавжди'));
    });
  }, [hardDeleteTarget, runAction, t]);

  const handleCopy = useCallback(() => {
    void (async () => {
      try {
        if (!navigator.clipboard) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(`${draftTitle}\n\n${draftContent}`);
        setSavedToast(t('Copied', 'Скопировано', 'Скопійовано'));
      } catch {
        setError(
          t('Could not copy the note.', 'Не удалось скопировать заметку.', 'Не вдалося скопіювати нотатку.')
        );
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

  const handleRenameNotebookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameNotebookTarget || !renameNotebookValue.trim()) return;
    const oldName = renameNotebookTarget;
    const nextName = renameNotebookValue.trim();
    setRenameNotebookTarget(null);
    await runAction(async () => {
      await noteRepository.renameNotebook(oldName, nextName);
      setNotes((list) => list.map((n) => (n.notebook === oldName ? { ...n, notebook: nextName } : n)));
      if (selectedNotebook === oldName) setSelectedNotebook(nextName);
      bumpRevision();
    });
  };

  const handleConfirmDeleteNotebook = async () => {
    if (!deleteNotebookTarget) return;
    const name = deleteNotebookTarget;
    setDeleteNotebookTarget(null);
    await runAction(async () => {
      const fallback = name === 'General' ? 'Archive' : 'General';
      await noteRepository.deleteNotebook(name, fallback);
      setNotes((list) => list.map((n) => (n.notebook === name ? { ...n, notebook: fallback } : n)));
      if (selectedNotebook === name) setSelectedNotebook('');
      setSavedToast(t('Notebook removed', 'Блокнот удалён', 'Нотатник видалено'));
      bumpRevision();
    });
  };

  const createNote = useCallback(() => void handleCreateNote(), [handleCreateNote]);
  const openNewNotebook = useCallback(() => setNewNotebookModal(true), []);
  const openRenameNotebook = useCallback((name: string) => {
    setRenameNotebookValue(name);
    setRenameNotebookTarget(name);
  }, []);

  const handleSelectAll = useCallback(() => {
    setShowTrash(false);
    setFavoritesOnly(false);
    setSelectedNotebook('');
    setSelectedTag('');
    setMobilePane('list');
  }, []);

  const handleSelectFavorites = useCallback(() => {
    setShowTrash(false);
    setFavoritesOnly(true);
    setSelectedNotebook('');
    setSelectedTag('');
    setMobilePane('list');
  }, []);

  const handleSelectTrash = useCallback(() => {
    setShowTrash(true);
    setFavoritesOnly(false);
    setSelectedNotebook('');
    setSelectedTag('');
    setMobilePane('list');
  }, []);

  const handleSelectNotebook = useCallback((nb: string) => {
    setShowTrash(false);
    setFavoritesOnly(false);
    setSelectedNotebook((prev) => (prev === nb ? '' : nb));
    setMobilePane('list');
  }, []);

  const handleToggleTag = useCallback((tag: string) => {
    setShowTrash(false);
    setSelectedTag((prev) => (prev === tag ? '' : tag));
    setMobilePane('list');
  }, []);

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger flex items-center justify-between gap-3"
        >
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
      {deletedUndo && (
        <div
          role="status"
          className="rounded-xl bg-card border border-accent/60 px-3.5 py-2 text-xs text-ink flex items-center justify-between gap-3"
        >
          <span className="truncate">
            {t('Note moved to trash', 'Заметка перемещена в корзину', 'Нотатку переміщено до кошика')}
            {deletedUndo.title ? `: «${deletedUndo.title}»` : ''}
          </span>
          <button
            type="button"
            onClick={handleUndoDeleteNote}
            className="font-semibold text-accent-ink hover:underline shrink-0"
          >
            {t('Undo', 'Отменить', 'Скасувати')}
          </button>
        </div>
      )}

      {/* Mobile / Narrow (< 1024px) Pane Switcher */}
      <div className="lg:hidden flex flex-wrap max-w-full items-center gap-1 p-1 rounded-2xl glass-bar border w-fit">
        {(
          [
            ['folders', Folder, t('Notebooks', 'Блокноты', 'Нотатники')],
            ['list', List, t('Notes', 'Список', 'Список')],
            ['editor', FileText, t('Editor', 'Редактор', 'Редактор')],
          ] as [MobilePane, typeof Folder, string][]
        ).map(([pane, Icon, label]) => (
          <button
            key={pane}
            type="button"
            onClick={() => setMobilePane(pane)}
            aria-pressed={mobilePane === pane}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
              mobilePane === pane ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* 3-Column Apple Notes Layout: Notebooks/Tags -> Notes List -> Markdown Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch page-fill">
        <NotesSidebar
          notebooks={notebooks}
          allTags={allTags}
          totalNotesCount={notes.length}
          favoritesCount={favoritesCount}
          trashCount={deletedNotes.length}
          showTrash={showTrash}
          favoritesOnly={favoritesOnly}
          selectedNotebook={selectedNotebook}
          selectedTag={selectedTag}
          onSelectAll={handleSelectAll}
          onSelectFavorites={handleSelectFavorites}
          onSelectTrash={handleSelectTrash}
          onSelectNotebook={handleSelectNotebook}
          onToggleTag={handleToggleTag}
          onOpenNewNotebookModal={openNewNotebook}
          onRenameNotebook={openRenameNotebook}
          onDeleteNotebook={setDeleteNotebookTarget}
          className={mobilePane === 'folders' ? 'flex' : 'hidden lg:flex'}
        />

        <NotesListPanel
          heading={listHeading}
          showTrash={showTrash}
          notes={filteredSnippets}
          trashNotes={filteredTrash}
          totalNotesCount={notes.length}
          activeNoteId={activeNote?.id ?? null}
          search={search}
          loading={loading}
          busy={busy}
          onChangeSearch={setSearch}
          onCreateNote={createNote}
          onSelectNote={handleSelectNote}
          onDeleteNote={handleDeleteById}
          onRestoreNote={handleRestoreNote}
          onRequestHardDelete={setHardDeleteTarget}
          className={mobilePane === 'list' ? 'flex' : 'hidden lg:flex'}
        />

        <NoteEditorPanel
          activeNote={activeNote}
          notebooks={notebookNames}
          draftTitle={draftTitle}
          draftContent={draftContent}
          draftTags={draftTags}
          loading={loading}
          busy={busy}
          saving={saving}
          savedToast={savedToast}
          onCreateNote={createNote}
          onEditDraft={editDraft}
          onChangeNotebook={handleChangeNoteNotebook}
          onSave={handleSave}
          onCopy={handleCopy}
          onToggleFavorite={handleToggleFavorite}
          onDelete={handleDeleteActive}
          onBackToList={() => setMobilePane('list')}
          className={mobilePane === 'editor' ? 'flex' : 'hidden lg:flex'}
        />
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
            data-modal-autofocus
            value={newNotebookName}
            onChange={(e) => setNewNotebookName(e.target.value)}
            placeholder={t(
              'e.g. Architecture, Finance, Health...',
              'Например: Финансы, Идеи, Здоровье...',
              'Наприклад: Фінанси, Ідеї, Здоров’я...'
            )}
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

      {/* Rename Notebook Modal */}
      <SoftModal
        open={renameNotebookTarget !== null}
        onClose={() => setRenameNotebookTarget(null)}
        title={t('Rename Notebook', 'Переименовать блокнот', 'Перейменувати нотатник')}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleRenameNotebookSubmit} className="space-y-4">
          <input
            type="text"
            required
            data-modal-autofocus
            value={renameNotebookValue}
            onChange={(e) => setRenameNotebookValue(e.target.value)}
            className="w-full rounded-xl bg-inset border border-line px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent-ink/60"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRenameNotebookTarget(null)}
              className="px-3.5 py-1.5 text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              disabled={busy || !renameNotebookValue.trim()}
              className="px-4 py-1.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
            >
              {t('Save', 'Сохранить', 'Зберегти')}
            </button>
          </div>
        </form>
      </SoftModal>

      {/* Delete Notebook Modal */}
      <SoftModal
        open={deleteNotebookTarget !== null}
        onClose={() => setDeleteNotebookTarget(null)}
        title={t('Delete notebook?', 'Удалить блокнот?', 'Видалити нотатник?')}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted">
            {t(
              'Notes inside this notebook will be moved to General (they will not be deleted).',
              'Заметки из этого блокнота будут перенесены в «General» (они не удалятся).',
              'Нотатки з цього нотатника буде перенесено в «General» (вони не видаляться).'
            )}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteNotebookTarget(null)}
              className="px-3.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDeleteNotebook()}
              className="px-3.5 py-1.5 rounded-xl bg-danger text-white text-xs font-medium hover:opacity-90"
            >
              {t('Delete', 'Удалить', 'Видалити')}
            </button>
          </div>
        </div>
      </SoftModal>

      {/* Hard Delete Note Modal */}
      <SoftModal
        open={hardDeleteTarget !== null}
        onClose={() => setHardDeleteTarget(null)}
        title={t('Delete permanently?', 'Удалить навсегда?', 'Видалити назавжди?')}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted">
            {t(
              'This note cannot be recovered after permanent deletion.',
              'Эту заметку нельзя будет восстановить после удаления навсегда.',
              'Цю нотатку не можна буде відновити після видалення назавжди.'
            )}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setHardDeleteTarget(null)}
              className="px-3.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              onClick={handleConfirmHardDelete}
              className="px-3.5 py-1.5 rounded-xl bg-danger text-white text-xs font-medium hover:opacity-90"
            >
              {t('Delete forever', 'Удалить навсегда', 'Видалити назавжди')}
            </button>
          </div>
        </div>
      </SoftModal>
    </div>
  );
};
