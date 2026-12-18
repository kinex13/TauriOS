import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, format, subDays } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckSquare, FileText, Search, X } from 'lucide-react';
import { isTauriRuntime } from '../../db/client';
import { noteRepository } from '../../repositories/NoteRepository';
import { taskRepository } from '../../repositories/TaskRepository';
import { usePreferences, useWorkspace } from '../LifeOSContext';
import { tr } from '../i18n';

interface SearchHit {
  id: string;
  kind: 'task' | 'note';
  title: string;
  meta: string;
}

/** Global search across tasks (±1 year) and notes. Uses configured shortcut event. */
export const GlobalSearch: React.FC = memo(() => {
  const { locale } = usePreferences();
  const { navigate, setActiveNoteId, revision } = useWorkspace();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState<SearchHit[] | null>(null);
  const [cursor, setCursor] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadedRevision = useRef(-1);

  const ensureIndex = useCallback(async () => {
    if (!isTauriRuntime() || loadedRevision.current === revision) return;
    loadedRevision.current = revision;
    try {
      const now = new Date();
      const [tasks, notes] = await Promise.all([
        taskRepository.findByDateRange(
          format(subDays(now, 365), 'yyyy-MM-dd'),
          format(addDays(now, 365), 'yyyy-MM-dd')
        ),
        noteRepository.findAll(),
      ]);
      const seen = new Set<string>();
      const hits: SearchHit[] = [];
      const untitled = tr(locale, 'Untitled', 'Без названия', 'Без назви');
      tasks.forEach((t) => {
        if (t.isVirtualOccurrence || seen.has(t.id)) return;
        seen.add(t.id);
        hits.push({
          id: t.id,
          kind: 'task',
          title: t.title,
          meta: `${t.scheduled_date} · ${t.status.replace('_', ' ')}`,
        });
      });
      notes.forEach((n) =>
        hits.push({
          id: n.id,
          kind: 'note',
          title: n.title || untitled,
          meta: `${n.notebook} · ${n.content.replace(/\s+/g, ' ').slice(0, 60)}`,
        })
      );
      setIndex(hits);
    } catch {
      loadedRevision.current = -1;
    }
  }, [revision, locale]);

  useEffect(() => {
    const onFocusSearch = () => {
      inputRef.current?.focus();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('tauri-os:focus-search', onFocusSearch);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('tauri-os:focus-search', onFocusSearch);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !index) return [];
    return index.filter((h) => h.title.toLowerCase().includes(q) || h.meta.toLowerCase().includes(q)).slice(0, 8);
  }, [query, index]);

  useEffect(() => setCursor(0), [query]);

  const pick = (hit: SearchHit) => {
    if (hit.kind === 'note') {
      setActiveNoteId(hit.id);
      navigate('notes');
    } else navigate('tasks');
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div ref={wrapRef} className="relative w-full max-w-md titlebar-no-drag">
      <label className="glass-bar search-shell flex items-center gap-2.5 h-10 px-3.5 rounded-2xl border cursor-text">
        <Search className="w-4 h-4 text-muted shrink-0" strokeWidth={1.75} />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
            void ensureIndex();
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setCursor((c) => Math.min(c + 1, Math.max(0, results.length - 1)));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setCursor((c) => Math.max(c - 1, 0));
            }
            if (e.key === 'Enter' && results[cursor]) pick(results[cursor]);
            if (e.key === 'Escape') {
              setOpen(false);
              setQuery('');
              inputRef.current?.blur();
            }
          }}
          placeholder={tr(locale, 'Search tasks & notes...', 'Поиск задач и заметок...', 'Пошук завдань і нотаток...')}
          aria-label={tr(locale, 'Search', 'Поиск', 'Пошук')}
          className="flex-1 min-w-0 bg-transparent text-[13px] outline-none placeholder:text-faint"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOpen(false);
            }}
            aria-label={tr(locale, 'Clear search', 'Очистить поиск', 'Очистити пошук')}
            className="text-muted hover:text-ink shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </label>

      <AnimatePresence>
        {open && query.trim() && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -4 }}
            transition={{ duration: 0.17, ease: [0.16, 1, 0.3, 1] }}
            style={{ willChange: 'transform, opacity', transformOrigin: 'top center' }}
            className="glass-bar absolute z-50 left-0 right-0 mt-2 rounded-2xl border shadow-pop p-1.5"
            role="listbox"
          >
            {results.length === 0 ? (
              <p className="px-3 py-4 text-sm text-muted">
                {index ? tr(locale, 'No matches', 'Ничего не найдено', 'Нічого не знайдено') : '…'}
              </p>
            ) : (
              results.map((hit, i) => (
                <button
                  key={`${hit.kind}-${hit.id}`}
                  type="button"
                  role="option"
                  aria-selected={i === cursor}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => pick(hit)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left ${i === cursor ? 'bg-inset' : ''}`}
                >
                  {hit.kind === 'note' ? <FileText className="w-4 h-4 text-muted" /> : <CheckSquare className="w-4 h-4 text-muted" />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm truncate">{hit.title}</span>
                    <span className="block text-xs text-muted truncate">{hit.meta}</span>
                  </span>
                </button>
              ))
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});
GlobalSearch.displayName = 'GlobalSearch';
