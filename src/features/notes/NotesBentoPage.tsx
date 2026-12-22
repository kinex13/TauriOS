import { LatestOperation, afterSaving, type Operation } from '../../services/Operations';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, subDays } from 'date-fns';
import { RotateCcw, Star, Trash2 } from 'lucide-react';
import { getDateFnsLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { BentoCard } from '../../components/bento/BentoCard';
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
  const [deletedNotes, setDeletedNotes] = useState<NoteItem[]>([]);
  const [showTrash, setShowTrash] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [selectedNotebook, setSelectedNotebook] = useState<string>('');
  const [search, setSearch] = useState('');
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

  const filteredTrash = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deletedNotes.filter((n) => {
      if (q && !n.title.toLowerCase().includes(q) && !n.content.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [deletedNotes, search]);

  const taggedCount = useMemo(() => notes.filter((note) => note.tags.length > 0).length, [notes]);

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
      await afterSaving(activeNote?.id, saveNote, () => nextId);
      setShowTrash(false);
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

  const handleChangeNoteNotebook = useCallback(
    (nextNotebook: string) => {
      if (!activeNote || nextNotebook === activeNote.notebook) return;
      void runAction(async () => {
        await noteRepository.update(activeNote.id, { notebook: nextNotebook });
        setNotes((list) => list.map((n) => (n.id === activeNote.id ? { ...n, notebook: nextNotebook } : n)));
        setSavedToast(t('Moved to notebook', 'Перенесено в блокнот', 'Перенесено до нотатника'));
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
          setActiveNoteId(remainingFiltered[0]?.id ?? remainingAll[0]?.id ?? null);
        }
        setDeletedUndo(removed);
        setSavedToast(
          t('Note moved to trash', 'Заметка перемещена в корзину', 'Нотатку переміщено до кошика')
        );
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
        setSavedToast(t('Note restored', 'Заметка восстановлена', 'Нотатку відновлено'));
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
      setSavedToast(t('Note deleted permanently', 'Заметка удалена навсегда', 'Нотатку видалено назавжди'));
    });
  }, [hardDeleteTarget, runAction, t]);

  const handleCopy = useCallback(() => {
    void (async () => {
      try {
        if (!navigator.clipboard) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(`${draftTitle}\n\n${draftContent}`);
        setSavedToast(t('Copied to clipboard', 'Скопировано в буфер', 'Скопійовано в буфер'));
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
      setSavedToast(
        t(
          'Notebook removed; notes moved.',
          'Блокнот удалён, заметки перенесены.',
          'Нотатник видалено, нотатки перенесено.'
        )
      );
      bumpRevision();
    });
  };

  const handleToggleTag = useCallback((tag: string) => {
    setSelectedTag((prev) => (prev === tag ? '' : tag));
  }, []);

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
    <div className="flex flex-col gap-3">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 p-3 text-sm text-danger flex items-center justify-between gap-3"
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

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch page-fill">
        <NotesSidebar
          notebooks={notebooks}
          allTags={allTags}
          totalNotesCount={notes.length}
          trashCount={deletedNotes.length}
          showTrash={showTrash}
          onToggleTrash={setShowTrash}
          selectedNotebook={selectedNotebook}
          onChangeNotebook={setSelectedNotebook}
          selectedTag={selectedTag}
          onToggleTag={handleToggleTag}
          search={search}
          onChangeSearch={setSearch}
          activityTrend={activityTrend}
          onCreateNote={(nb) => void handleCreateNote(nb)}
          onOpenNewNotebookModal={() => setNewNotebookModal(true)}
          onRenameNotebook={(name) => {
            setRenameNotebookValue(name);
            setRenameNotebookTarget(name);
          }}
          onDeleteNotebook={setDeleteNotebookTarget}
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
          onEditDraft={editDraft}
          onChangeNotebook={handleChangeNoteNotebook}
          onSave={handleSave}
          onCopy={handleCopy}
          onToggleFavorite={handleToggleFavorite}
          onDelete={handleDeleteActive}
        />

        {/* RIGHT COLUMN — Full-height notes / trash list */}
        <BentoCard className="md:col-span-2 lg:col-span-3 p-4 flex flex-col gap-3 min-h-0">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <h3 className="text-sm font-medium text-ink truncate">
              {showTrash ? t('Trash', 'Корзина', 'Кошик') : t('Notes', 'Заметки', 'Нотатки')}
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-inset border border-line text-muted shrink-0 tabular-nums">
              {showTrash
                ? `${filteredTrash.length}`
                : `${taggedCount}/${notes.length} ${t('tagged', 'с тег.', 'з тег.')}`}
            </span>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto scroll-fade-y divide-y divide-line pr-0.5 pb-5">
            {showTrash ? (
              <>
                {filteredTrash.length === 0 && (
                  <p className="py-6 text-xs text-muted text-center">
                    {t('Trash is empty.', 'Корзина пуста.', 'Кошик порожній.')}
                  </p>
                )}
                {filteredTrash.map((item) => (
                  <div key={item.id} className="px-2 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-ink truncate">{item.title}</span>
                      <span className="text-[10px] text-muted shrink-0">
                        {(item.deleted_at ?? item.updated_at).slice(5, 10)}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted truncate">
                      {item.content.replace(/\s+/g, ' ').slice(0, 60) ||
                        t('Empty note', 'Пустая заметка', 'Порожня нотатка')}
                    </p>
                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRestoreNote(item.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent/15 text-accent-ink text-[10.5px] hover:bg-accent/25"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {t('Restore', 'Восстановить', 'Відновити')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setHardDeleteTarget(item)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-danger text-[10.5px] hover:bg-danger/10"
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
                {!loading && filteredSnippets.length === 0 && (
                  <p className="py-6 text-xs text-muted text-center">
                    {notes.length
                      ? t(
                          'No notes match these filters.',
                          'Нет заметок по фильтру.',
                          'Немає нотаток за фільтром.'
                        )
                      : t('No notes yet.', 'Заметок пока нет.', 'Нотаток ще немає.')}
                  </p>
                )}
                {filteredSnippets.map((item) => {
                  const isSelected = item.id === activeNote?.id;
                  return (
                    <div
                      key={item.id}
                      className={`group flex items-center gap-1 rounded-xl transition-colors ${
                        isSelected ? 'bg-inset' : 'hover:bg-inset/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleSelectNote(item.id)}
                        disabled={busy}
                        className="flex-1 min-w-0 text-left px-2.5 py-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1 text-xs font-medium text-ink truncate">
                            {item.is_favorite === 1 && (
                              <Star className="w-3 h-3 text-warn shrink-0" fill="currentColor" />
                            )}
                            <span className="truncate">{item.title}</span>
                          </span>
                          <span className="text-[10px] text-muted shrink-0">
                            {item.updated_at.slice(5, 10)}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted truncate mt-0.5">
                          {item.content.replace(/\s+/g, ' ').slice(0, 56) ||
                            t('Empty note', 'Пустая заметка', 'Порожня нотатка')}
                        </p>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteById(item);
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
            autoFocus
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
