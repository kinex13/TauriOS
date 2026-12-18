import React, {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { addDays, format, subDays } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckSquare, FileText, Search, X } from 'lucide-react';
import { isTauriRuntime } from '../../db/client';
import { noteRepository } from '../../repositories/NoteRepository';
import { taskRepository } from '../../repositories/TaskRepository';
import { useNotesStore, useUIStore } from '../../stores';
import { tr } from '../i18n';

interface SearchHit {
  id: string;
  kind: 'task' | 'note';
  title: string;
  titleLower: string;
  meta: string;
  metaLower: string;
}

interface MenuRect {
  top: number;
  left: number;
  width: number;
}

/** Global search across tasks (±1 year) and notes with deferred filtering and Portal results. */
export const GlobalSearch: React.FC = memo(() => {
  const locale = useUIStore((s) => s.locale);
  const revision = useUIStore((s) => s.revision);
  const navigate = useUIStore((s) => s.navigate);
  const setActiveNoteId = useNotesStore((s) => s.setActiveNoteId);

  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState<SearchHit[] | null>(null);
  const [cursor, setCursor] = useState(0);
  const [menuRect, setMenuRect] = useState<MenuRect | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadedRevision = useRef(-1);

  const updateMenuRect = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setMenuRect({
      top: r.bottom + 8,
      left: Math.max(12, Math.min(r.left, window.innerWidth - r.width - 12)),
      width: r.width,
    });
  }, []);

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
        const meta = `${t.scheduled_date} · ${t.status.replace('_', ' ')}`;
        hits.push({
          id: t.id,
          kind: 'task',
          title: t.title,
          titleLower: t.title.toLowerCase(),
          meta,
          metaLower: meta.toLowerCase(),
        });
      });
      notes.forEach((n) => {
        const title = n.title || untitled;
        const meta = `${n.notebook} · ${n.content.replace(/\s+/g, ' ').slice(0, 60)}`;
        hits.push({
          id: n.id,
          kind: 'note',
          title,
          titleLower: title.toLowerCase(),
          meta,
          metaLower: meta.toLowerCase(),
        });
      });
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
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('tauri-os:focus-search', onFocusSearch);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('tauri-os:focus-search', onFocusSearch);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    updateMenuRect();
    window.addEventListener('resize', updateMenuRect);
    window.addEventListener('scroll', updateMenuRect, true);
    return () => {
      window.removeEventListener('resize', updateMenuRect);
      window.removeEventListener('scroll', updateMenuRect, true);
    };
  }, [open, updateMenuRect]);

  const results = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q || !index) return [];
    const matched: SearchHit[] = [];
    for (let i = 0; i < index.length && matched.length < 8; i++) {
      const h = index[i];
      if (h.titleLower.includes(q) || h.metaLower.includes(q)) {
        matched.push(h);
      }
    }
    return matched;
  }, [deferredQuery, index]);

  useEffect(() => setCursor(0), [deferredQuery]);

  const pick = (hit: SearchHit) => {
    if (hit.kind === 'note') {
      setActiveNoteId(hit.id);
      navigate('notes');
    } else {
      navigate('tasks');
    }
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
            if (!open) {
              updateMenuRect();
              setOpen(true);
            }
          }}
          onFocus={() => {
            updateMenuRect();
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

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && query.trim() && menuRect && (
              <motion.div
                ref={menuRef}
                initial={{ opacity: 0, scale: 0.97, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98, y: -4 }}
                transition={{ duration: 0.17, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  position: 'fixed',
                  top: menuRect.top,
                  left: menuRect.left,
                  width: menuRect.width,
                  willChange: 'transform, opacity',
                  transformOrigin: 'top center',
                }}
                className="glass-popover z-[110] rounded-2xl border border-line shadow-pop p-1.5"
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
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left ${
                        i === cursor ? 'bg-inset' : ''
                      }`}
                    >
                      {hit.kind === 'note' ? (
                        <FileText className="w-4 h-4 text-muted shrink-0" />
                      ) : (
                        <CheckSquare className="w-4 h-4 text-muted shrink-0" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm truncate">{hit.title}</span>
                        <span className="block text-xs text-muted truncate">{hit.meta}</span>
                      </span>
                    </button>
                  ))
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
});
GlobalSearch.displayName = 'GlobalSearch';
