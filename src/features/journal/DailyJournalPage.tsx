import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { ru } from 'date-fns/locale';
import { ArrowDownWideNarrow, ArrowRight, ArrowRightCircle, Bell, BookOpen, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, Circle, Clock3, ListTodo, Plus, Search, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react';
import { DailyNote, Tag, TaskStatus, TaskWithDetails } from '../../types/tasks';
import { desktopJournalSource, JournalSource } from './journalSource';
import { PRIORITY_LABELS, STATUS_LABELS, TaskComposer } from './TaskComposer';
import { DailyNoteEditor } from './DailyNoteEditor';

const STATUS_ORDER: TaskStatus[] = ['todo', 'in_progress', 'done', 'deferred'];
const PRIORITY_ORDER = { urgent: 0, high: 1, medium: 2, low: 3 };
const today = () => format(new Date(), 'yyyy-MM-dd');

export const DailyJournalPage: React.FC<{ source?: JournalSource }> = ({ source = desktopJournalSource }) => {
  const [date, setDate] = useState(today);
  const currentDate = useRef(date); currentDate.current = date;
  const requestId = useRef(0);
  const mutationLock = useRef(false);
  const [tasks, setTasks] = useState<TaskWithDetails[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [note, setNote] = useState<DailyNote | null>(null);
  const [loadedDate, setLoadedDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'tasks' | 'notes'>('tasks');
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [sort, setSort] = useState('priority');
  const [collapsed, setCollapsed] = useState<TaskStatus[]>([]);
  const [composer, setComposer] = useState<TaskStatus | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [confirmRollover, setConfirmRollover] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);

  const loadDay = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true); setError('');
    try {
      const [nextTasks, nextTags, nextNote] = await Promise.all([source.tasks(date), source.tags(), source.note(date)]);
      if (request !== requestId.current || currentDate.current !== date) return;
      setTasks(nextTasks); setTags(nextTags); setNote(nextNote); setLoadedDate(date);
    } catch { if (request === requestId.current) setError('Не удалось загрузить день. Ваши данные остаются на устройстве.'); }
    finally { if (request === requestId.current) setLoading(false); }
  }, [date, source]);
  useEffect(() => { void loadDay(); return () => { requestId.current++; }; }, [loadDay]);
  useEffect(() => { setDeleteId(null); setConfirmRollover(false); setNotice(''); }, [date]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const editing = event.target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName) || event.target.isContentEditable);
      if (editing || composer) return;
      if (event.key.toLowerCase() === 'n' && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); setComposer('todo'); }
      if (event.key === '/' && tab === 'tasks') { event.preventDefault(); searchInput.current?.focus(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [composer, tab]);

  // Refresh tasks independently: an unrelated task update must never replace a note draft.
  const refreshTasks = async () => {
    const targetDate = date;
    const next = await source.tasks(targetDate);
    if (currentDate.current === targetDate) setTasks(next);
  };
  const mutate = async (action: () => Promise<unknown>, success?: string) => {
    if (mutationLock.current) return;
    mutationLock.current = true; setBusy(true); setError('');
    try { await action(); await refreshTasks(); if (success && currentDate.current === date) setNotice(success); }
    catch { setError('Не удалось завершить действие. Обновите список перед повторной попыткой.'); }
    finally { setBusy(false); mutationLock.current = false; }
  };

  const visible = useMemo(() => tasks.filter((task) => {
    const query = search.trim().toLocaleLowerCase('ru');
    return (!query || [task.title, task.description ?? '', ...task.tags.map((tag) => tag.name)].some((value) => value.toLocaleLowerCase('ru').includes(query))) && (!tagFilter || task.tags.some((tag) => tag.id === tagFilter));
  }).sort((a, b) => sort === 'priority' ? PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] : (a.scheduled_time || '99:99').localeCompare(b.scheduled_time || '99:99')), [tasks, search, tagFilter, sort]);
  const done = tasks.filter((task) => task.status === 'done').length;
  const inProgress = tasks.filter((task) => task.status === 'in_progress').length;
  const unfinished = tasks.filter((task) => task.status === 'todo' || task.status === 'in_progress').length;
  const activeCount = tasks.filter((task) => task.status !== 'deferred').length;
  const percent = activeCount ? Math.round(done / activeCount * 100) : 0;
  const dayReady = loadedDate === date && !loading;
  const dateLabel = format(parseISO(date), 'EEEE, d MMMM', { locale: ru });
  const groupToggle = (status: TaskStatus) => setCollapsed((prev) => prev.includes(status) ? prev.filter((item) => item !== status) : [...prev, status]);

  return <div className="journal-page">
    <header className="journal-header">
      <div><div className="eyebrow"><span className="tiny-spark"><Sparkles size={13} /></span> МЕНЬШЕ СУЕТЫ. БОЛЬШЕ СМЫСЛА.</div><h1>Мой день<span className="heading-dot">.</span></h1><p>Всё важное — на своём месте. Сосредоточьтесь на главном.</p></div>
      <button className="primary-button new-task-button" onClick={() => setComposer('todo')} disabled={!dayReady} title="Новая задача · N"><Plus size={19} />Новая задача<kbd>N</kbd></button>
    </header>

    <div className="day-overview">
      <div className="day-identity"><span className="day-number">{format(parseISO(date), 'dd')}</span><div><strong>{date === today() ? 'Сегодня' : format(parseISO(date), 'd MMMM', { locale: ru })}</strong><span className="capitalize">{dateLabel}</span></div></div>
      <div className="day-stat"><span className="stat-icon violet"><ListTodo size={19} /></span><div><strong>{dayReady ? unfinished : '—'}</strong><span>в планах</span></div></div>
      <div className="day-stat"><span className="stat-icon amber"><Clock3 size={19} /></span><div><strong>{dayReady ? inProgress : '—'}</strong><span>в процессе</span></div></div>
      <div className="day-stat"><span className="stat-icon green"><CheckCheck size={19} /></span><div><strong>{dayReady ? done : '—'}</strong><span>готово</span></div></div>
      <div className="day-progress"><div className="progress-copy"><span>Прогресс дня</span><strong>{dayReady ? percent : 0}%</strong></div><div className="progress-track" role="progressbar" aria-label="Прогресс дня" aria-valuenow={dayReady ? percent : 0} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${dayReady ? percent : 0}%` }} /></div></div>
    </div>

    <div className="journal-tabs-row">
      <div className="journal-tabs" role="tablist" aria-label="Разделы дня"><button role="tab" aria-selected={tab === 'tasks'} aria-controls="day-panel" className={tab === 'tasks' ? 'active' : ''} onClick={() => setTab('tasks')}><ListTodo size={17} />Задачи <span>{dayReady ? tasks.length : '—'}</span></button><button role="tab" aria-selected={tab === 'notes'} aria-controls="day-panel" className={tab === 'notes' ? 'active' : ''} onClick={() => setTab('notes')}><BookOpen size={17} />Заметки дня</button></div>
      <div className="date-control"><button className="icon-button" aria-label="Предыдущий день" disabled={busy} onClick={() => setDate(format(addDays(parseISO(date), -1), 'yyyy-MM-dd'))}><ChevronLeft size={16} /></button><button className="today-button" disabled={busy} onClick={() => setDate(today())}>Сегодня</button><input aria-label="Выбрать дату" type="date" value={date} disabled={busy} onChange={(event) => event.target.value && setDate(event.target.value)} /><button className="icon-button" aria-label="Следующий день" disabled={busy} onClick={() => setDate(format(addDays(parseISO(date), 1), 'yyyy-MM-dd'))}><ChevronRight size={16} /></button></div>
    </div>

    {error && <div className="error-message" role="alert">{error}<button className="text-button" onClick={() => void (dayReady ? refreshTasks().then(() => setError('')).catch(() => setError('Не удалось обновить список. Попробуйте ещё раз.')) : loadDay())}>Повторить</button></div>}
    {notice && <div className="notice" role="status"><Check size={16} />{notice}<button aria-label="Скрыть сообщение" className="icon-button" onClick={() => setNotice('')}><X size={15} /></button></div>}
    <section id="day-panel" role="tabpanel" aria-label={tab === 'tasks' ? 'Задачи дня' : 'Заметки дня'} aria-busy={loading}>
      {loading ? <div className="journal-loading" role="status"><span className="loading-line" /><span className="loading-line" /><span className="loading-line" /><p>Загружаем ваш день…</p></div> : !dayReady ? null : <>
        <div hidden={tab !== 'tasks'}>
          <div className="task-toolbar"><label className="task-search"><Search size={17} /><input ref={searchInput} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Найти задачу…" aria-label="Поиск задач" /><kbd>/</kbd></label><div className="task-filters"><label><SlidersHorizontal size={15} /><select value={tagFilter} aria-label="Фильтр по тегу" onChange={(event) => setTagFilter(event.target.value)}><option value="">Все теги</option>{tags.map((tag) => <option value={tag.id} key={tag.id}>{tag.name}</option>)}</select></label><label><ArrowDownWideNarrow size={16} /><select aria-label="Сортировка задач" value={sort} onChange={(event) => setSort(event.target.value)}><option value="priority">По приоритету</option><option value="time">По времени</option></select></label></div></div>
          {(search || tagFilter) && <div className="filter-summary">Найдено: {visible.length}<button className="text-button" onClick={() => { setSearch(''); setTagFilter(''); }}>Сбросить фильтры <X size={12} /></button></div>}
          {tasks.length === 0 ? <div className="journal-empty"><span className="empty-illustration"><ListTodo size={30} strokeWidth={1.3} /></span><h2>Свежий день. Чистый лист.</h2><p>Начните с одного небольшого дела.<br />Остальное постепенно встанет на свои места.</p><button className="primary-button" onClick={() => setComposer('todo')}><Plus size={17} />Добавить первую задачу</button></div> : visible.length === 0 ? <div className="journal-empty"><Search size={30} /><h2>Задачи не найдены</h2><p>Попробуйте другой запрос или уберите фильтр.</p><button className="secondary-button" onClick={() => { setSearch(''); setTagFilter(''); }}>Показать все задачи</button></div> : <div className="task-groups">
            {STATUS_ORDER.map((status) => {
              const groupTasks = visible.filter((task) => task.status === status);
              if (!groupTasks.length) return null;
              return <section key={status} className={`task-group status-${status}`} aria-label={STATUS_LABELS[status]}><div className="group-heading"><button aria-expanded={!collapsed.includes(status)} aria-controls={`tasks-${status}`} onClick={() => groupToggle(status)}><ChevronDown size={16} className={collapsed.includes(status) ? 'chevron-closed' : ''} /><span className="group-dot" /><h2>{STATUS_LABELS[status]}</h2><span className="group-count">{groupTasks.length}</span></button>{(status === 'todo' || status === 'in_progress') && <button className="icon-button" aria-label={`Добавить задачу: ${STATUS_LABELS[status]}`} onClick={() => setComposer(status)}><Plus size={17} /></button>}</div>
                <div id={`tasks-${status}`} hidden={collapsed.includes(status)}><div className="task-table-head" aria-hidden="true"><span>Название задачи</span><span>Время</span><span>Теги</span><span>Приоритет</span><span /></div>
                  {groupTasks.map((task) => <div className={`task-row ${task.status === 'done' ? 'is-done' : ''}`} key={task.id}>
                    <div className="task-title-cell"><button className={`task-checkbox ${task.status === 'done' ? 'checked' : ''}`} disabled={busy} aria-label={`${task.status === 'done' ? 'Вернуть в задачи' : 'Завершить'}: ${task.title}`} aria-pressed={task.status === 'done'} onClick={() => void mutate(() => source.status(task.id, task.status === 'done' ? 'todo' : 'done'))}>{task.status === 'done' && <Check size={13} strokeWidth={3} />}</button><div><strong>{task.title}</strong><select className="task-status" aria-label={`Статус: ${task.title}`} disabled={busy} value={task.status} onChange={(event) => void mutate(() => source.status(task.id, event.target.value as TaskStatus))}>{STATUS_ORDER.map((value) => <option key={value} value={value}>{STATUS_LABELS[value]}</option>)}</select></div></div>
                    <span className="task-time">{task.scheduled_time ? <><Clock3 size={13} />{task.scheduled_time}</> : <span className="muted">Без времени</span>}{task.reminders.length > 0 && <Bell size={13} aria-label="Есть напоминание" />}</span>
                    <div className="task-tags">{task.tags.length ? task.tags.map((tag) => <span key={tag.id}><i style={{ background: tag.color }} />{tag.name}</span>) : <span className="muted">—</span>}</div>
                    <span className={`priority-badge priority-${task.priority}`}><i />{PRIORITY_LABELS[task.priority]}</span>
                    <button className="icon-button task-delete" aria-label={`Удалить: ${task.title}`} disabled={busy} onClick={() => setDeleteId(deleteId === task.id ? null : task.id)}><Trash2 size={15} /></button>
                    {deleteId === task.id && <div className="delete-confirm"><span>Удалить эту задачу?</span><button className="text-button danger" disabled={busy} onClick={() => void mutate(async () => { await source.remove(task.id); setDeleteId(null); }, 'Задача удалена')}>Удалить</button><button className="text-button" onClick={() => setDeleteId(null)}>Отмена</button></div>}
                  </div>)}
                </div>
              </section>;
            })}
            <button className="inline-add" onClick={() => setComposer('todo')}><Plus size={16} />Добавить задачу<span>N</span></button>
          </div>}
          <footer className="journal-footer"><span><Circle size={6} fill="currentColor" />{date === today() ? 'Один день — один шаг вперёд.' : format(parseISO(date), 'd MMMM yyyy', { locale: ru })}</span>{unfinished > 0 && <button className="text-button" disabled={busy} onClick={() => setConfirmRollover(!confirmRollover)}><ArrowRightCircle size={15} />Перенести незавершённые</button>}</footer>
          {confirmRollover && <div className="rollover-confirm"><p>Перенести {unfinished} задач на {format(addDays(parseISO(date), 1), 'd MMMM', { locale: ru })}? Напоминания потребуется настроить заново.</p><button className="secondary-button" onClick={() => setConfirmRollover(false)}>Отмена</button><button className="primary-button" disabled={busy} onClick={() => void mutate(async () => { await source.rollover(date); setConfirmRollover(false); }, 'Незавершённые задачи перенесены на следующий день')}>Перенести <ArrowRight size={15} /></button></div>}
        </div>
        <div hidden={tab !== 'notes'}><DailyNoteEditor key={date} date={date} initialNote={note} source={source} /></div>
      </>}
    </section>
    {composer && <TaskComposer date={date} status={composer} tags={tags} source={source} onTagsChanged={setTags} onClose={() => setComposer(null)} onCreated={async () => { await refreshTasks(); setNotice('Задача создана'); }} />}
  </div>;
};
