import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';
import { getDateFnsLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { HatchedBarItem } from '../../components/bento/HatchedBarChart';
import { CrispAreaPoint } from '../../components/charts/CrispAreaChart';
import { tagRepository, taskRepository } from '../../repositories/TaskRepository';
import { taskService } from '../../services/TaskService';
import { useTasksStore } from '../../stores';
import { Tag, TaskPriority, TaskWithDetails } from '../../types/tasks';
import { ScheduleSidebarCard, TaskFilterPill, TaskPeriodTab } from './components/ScheduleSidebarCard';
import { TaskBoardCard } from './components/TaskBoardCard';

const TaskDetailsSheet = lazy(() =>
  import('./components/TaskDetailsSheet').then((m) => ({ default: m.TaskDetailsSheet }))
);

export const TasksBentoPage: React.FC = () => {
  const { locale } = usePreferences();
  const { navigate, bumpRevision, revision } = useWorkspace();
  const targetTaskDate = useTasksStore((s) => s.targetTaskDate);
  const setTargetTaskDate = useTasksStore((s) => s.setTargetTaskDate);
  const targetTaskId = useTasksStore((s) => s.targetTaskId);
  const setTargetTaskId = useTasksStore((s) => s.setTargetTaskId);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const dfLocale = getDateFnsLocale(locale);

  const [selectedDate, setSelectedDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [tasks, setTasks] = useState<TaskWithDetails[]>([]);
  const [weekTasks, setWeekTasks] = useState<TaskWithDetails[]>([]);
  const [monthTasks, setMonthTasks] = useState<TaskWithDetails[]>([]);
  const [upcomingTask, setUpcomingTask] = useState<TaskWithDetails | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [filter, setFilter] = useState<TaskFilterPill>('all');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('');
  const [period, setPeriod] = useState<TaskPeriodTab>('week');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [quickFlash, setQuickFlash] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deletedUndo, setDeletedUndo] = useState<{ id: string; title: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const actionRef = useRef(false);
  const loadVersion = useRef(0);
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;

  // Quick Add Task inline bar (top of TaskBoardCard)
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('high');
  const [quickTagId, setQuickTagId] = useState<string>('');
  const [quickTime, setQuickTime] = useState<string>('');

  const loadData = useCallback(async () => {
    if (selectedDate !== selectedDateRef.current) return;
    const request = ++loadVersion.current;
    setLoading(true);
    const start7 = format(subDays(parseISO(selectedDate), 6), 'yyyy-MM-dd');
    const start30 = format(subDays(parseISO(selectedDate), 29), 'yyyy-MM-dd');
    const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
    const in90Days = format(addDays(new Date(), 90), 'yyyy-MM-dd');
    try {
      const [dayTasks, rangeTasks, futureTasks, allTags] = await Promise.all([
        taskRepository.findByDate(selectedDate),
        taskRepository.findByDateRange(start30, selectedDate),
        taskRepository.findByDateRange(tomorrow, in90Days),
        tagRepository.findAllActive('name ASC'),
      ]);
      if (request !== loadVersion.current || selectedDate !== selectedDateRef.current) return;
      setTasks(dayTasks);
      setWeekTasks(rangeTasks.filter((task) => task.scheduled_date >= start7));
      setMonthTasks(rangeTasks);
      setUpcomingTask(futureTasks.find((tk) => tk.status === 'todo' || tk.status === 'in_progress') ?? null);
      setTags(allTags);
    } catch {
      if (request === loadVersion.current) {
        setError(
          t(
            'Could not load tasks. Please try again.',
            'Не удалось загрузить задачи.',
            'Не вдалося завантажити завдання.'
          )
        );
      }
    } finally {
      if (request === loadVersion.current) setLoading(false);
    }
  }, [selectedDate, t]);

  useEffect(() => {
    void loadData();
    return () => {
      loadVersion.current += 1;
    };
  }, [loadData, revision]);

  useEffect(() => {
    if (!targetTaskDate) return;
    setSelectedDate(targetTaskDate);
    setFilter('all');
    setSelectedTagFilter('');
    setTargetTaskDate(null);
  }, [targetTaskDate, setTargetTaskDate]);

  useEffect(() => {
    if (!targetTaskId) return;
    setEditingTaskId(targetTaskId);
    setTargetTaskId(null);
  }, [targetTaskId, setTargetTaskId]);

  useEffect(() => {
    const onOpenCalendar = () => navigate('calendar');
    window.addEventListener('tauri-os:open-calendar', onOpenCalendar);
    return () => window.removeEventListener('tauri-os:open-calendar', onOpenCalendar);
  }, [navigate]);

  useEffect(() => {
    if (!deletedUndo) return;
    const timer = window.setTimeout(() => setDeletedUndo(null), 7000);
    return () => window.clearTimeout(timer);
  }, [deletedUndo]);

  const focusQuickAdd = useCallback(() => {
    const input = document.getElementById('quick-add-task-input');
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input?.focus();
    setQuickFlash(true);
    window.setTimeout(() => setQuickFlash(false), 900);
  }, []);

  const runMutation = useCallback(
    async (action: string, mutate: () => Promise<void>) => {
      if (actionRef.current) return;
      actionRef.current = true;
      setPendingAction(action);
      setError('');
      try {
        await mutate();
        await loadData();
        bumpRevision();
      } catch {
        setError(
          t(
            'Could not complete this action. Please try again.',
            'Не удалось выполнить действие.',
            'Не вдалося виконати дію.'
          )
        );
      } finally {
        actionRef.current = false;
        setPendingAction(null);
      }
    },
    [loadData, bumpRevision, t]
  );

  const handleQuickAdd = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!quickTitle.trim()) return;
      void runMutation('add', async () => {
        await taskRepository.create({
          title: quickTitle.trim(),
          priority: quickPriority,
          scheduled_date: selectedDate,
          scheduled_time: quickTime || null,
          tag_ids: quickTagId ? [quickTagId] : [],
        });
        setQuickTitle('');
        setQuickTime('');
      });
    },
    [quickTitle, quickPriority, selectedDate, quickTime, quickTagId, runMutation]
  );

  const handleToggleDone = useCallback(
    (task: TaskWithDetails) => {
      const next = task.status === 'done' ? 'todo' : 'done';
      void runMutation(task.id, () => taskRepository.updateStatus(task.id, next));
    },
    [runMutation]
  );

  const handleDelete = useCallback(
    (id: string) => {
      const target = tasks.find((tk) => tk.id === id);
      void runMutation(id, async () => {
        await taskRepository.softDelete(id);
        setDeletedUndo({ id, title: target?.title ?? '' });
      });
    },
    [runMutation, tasks]
  );

  const handleUndoDelete = useCallback(() => {
    if (!deletedUndo) return;
    const { id } = deletedUndo;
    setDeletedUndo(null);
    void runMutation(id, async () => {
      await taskRepository.restore(id);
    });
  }, [deletedUndo, runMutation]);

  const handleRollover = useCallback(() => {
    void runMutation('rollover', async () => {
      await taskService.rolloverUnfinishedTasks(selectedDate);
    });
  }, [runMutation, selectedDate]);

  const visibleTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((tk) => {
      if (filter === 'high' && tk.priority !== 'high' && tk.priority !== 'urgent') return false;
      if (filter === 'medium' && tk.priority !== 'medium') return false;
      if (filter === 'done' && tk.status !== 'done') return false;
      if (selectedTagFilter && !tk.tags.some((tg) => tg.id === selectedTagFilter)) return false;
      if (q && !tk.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tasks, filter, selectedTagFilter, searchQuery]);

  const doneCount = tasks.filter((tk) => tk.status === 'done').length;
  const unfinishedCount = tasks.filter((tk) => tk.status === 'todo' || tk.status === 'in_progress').length;
  const productivityPct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;

  const focusTask = useMemo(
    () =>
      tasks
        .filter((tk) => (tk.status === 'todo' || tk.status === 'in_progress') && tk.scheduled_time)
        .sort((a, b) => a.scheduled_time!.localeCompare(b.scheduled_time!))[0] ??
      tasks.find((tk) => tk.status === 'todo' || tk.status === 'in_progress') ??
      null,
    [tasks]
  );

  const nextDeadlineDate = upcomingTask
    ? format(parseISO(upcomingTask.scheduled_date), 'dd MMM', { locale: dfLocale })
    : t('None', 'Нет', 'Немає');
  const daysLeft = upcomingTask
    ? Math.max(0, differenceInCalendarDays(parseISO(upcomingTask.scheduled_date), new Date()))
    : 0;

  const hatchedBars: HatchedBarItem[] = useMemo(() => {
    const base = parseISO(selectedDate);
    const list: HatchedBarItem[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = subDays(base, i);
      const iso = format(d, 'yyyy-MM-dd');
      const dayItems = weekTasks.filter((tk) => tk.scheduled_date === iso);
      const dayDone = dayItems.filter((tk) => tk.status === 'done').length;
      const pct = dayItems.length > 0 ? Math.round((dayDone / dayItems.length) * 100) : 0;
      list.push({
        label: format(d, 'EEE', { locale: dfLocale }),
        percent: pct,
        highlight: i === 0,
        tooltip: `${format(d, 'dd MMM', { locale: dfLocale })}: ${dayDone}/${dayItems.length} (${pct}%)`,
      });
    }
    return list;
  }, [selectedDate, weekTasks, dfLocale]);

  const monthTrendPoints: CrispAreaPoint[] = useMemo(() => {
    const base = parseISO(selectedDate);
    return Array.from({ length: 30 }, (_, index) => {
      const date = subDays(base, 29 - index);
      const iso = format(date, 'yyyy-MM-dd');
      const dayTasks = monthTasks.filter((task) => task.scheduled_date === iso);
      const dayDone = dayTasks.filter((task) => task.status === 'done').length;
      const pct = dayTasks.length ? Math.round((dayDone / dayTasks.length) * 100) : 0;
      return {
        label: format(date, 'd MMM', { locale: dfLocale }),
        tooltipLabel: `${format(date, 'dd MMM', { locale: dfLocale })} · ${dayDone}/${dayTasks.length}`,
        value: pct,
      };
    });
  }, [monthTasks, selectedDate, dfLocale]);

  const projectsSummary = useMemo(() => {
    return tags.slice(0, 5).map((tag) => {
      const count = weekTasks.filter((tk) => tk.tags.some((tt) => tt.id === tag.id)).length;
      return { tag, count };
    });
  }, [tags, weekTasks]);

  const handleSelectTask = useCallback((task: TaskWithDetails) => setEditingTaskId(task.id), []);
  const handleClearTagFilter = useCallback(() => setSelectedTagFilter(''), []);
  const handleToggleSearch = useCallback(() => setShowSearch((s) => !s), []);
  const handleToggleTagFilter = useCallback(
    (tagId: string) => setSelectedTagFilter((prev) => (prev === tagId ? '' : tagId)),
    []
  );
  const handleOpenCalendar = useCallback(() => navigate('calendar'), [navigate]);

  return (
    <div className="space-y-3.5">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            disabled={!!pendingAction}
            onClick={() => {
              setError('');
              void loadData();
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
            {t('Task deleted', 'Задача удалена', 'Завдання видалено')}
            {deletedUndo.title ? `: «${deletedUndo.title}»` : ''}
          </span>
          <button
            type="button"
            onClick={handleUndoDelete}
            className="font-semibold text-accent-ink hover:underline shrink-0"
          >
            {t('Undo', 'Отменить', 'Скасувати')}
          </button>
        </div>
      )}

      {/* 2-Column Layout: Spacious TaskBoardCard (7-8 cols) + Single Compact Right Sidebar (4-5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch page-fill">
        <TaskBoardCard
          selectedDate={selectedDate}
          onChangeDate={setSelectedDate}
          tasks={tasks}
          visibleTasks={visibleTasks}
          tags={tags}
          unfinishedCount={unfinishedCount}
          filter={filter}
          onChangeFilter={setFilter}
          selectedTagFilter={selectedTagFilter}
          onClearTagFilter={handleClearTagFilter}
          showSearch={showSearch}
          onToggleSearch={handleToggleSearch}
          searchQuery={searchQuery}
          onChangeSearchQuery={setSearchQuery}
          loading={loading}
          pendingAction={pendingAction}
          quickFlash={quickFlash}
          quickTitle={quickTitle}
          onChangeQuickTitle={setQuickTitle}
          quickPriority={quickPriority}
          onChangeQuickPriority={setQuickPriority}
          quickTagId={quickTagId}
          onChangeQuickTagId={setQuickTagId}
          quickTime={quickTime}
          onChangeQuickTime={setQuickTime}
          onQuickAdd={handleQuickAdd}
          onToggleDone={handleToggleDone}
          onSelectTask={handleSelectTask}
          onDelete={handleDelete}
          onRollover={handleRollover}
        />

        <ScheduleSidebarCard
          focusTask={focusTask}
          upcomingTask={upcomingTask}
          nextDeadlineDate={nextDeadlineDate}
          daysLeft={daysLeft}
          period={period}
          onChangePeriod={setPeriod}
          productivityPct={productivityPct}
          doneCount={doneCount}
          totalCount={tasks.length}
          hatchedBars={hatchedBars}
          monthTrendPoints={monthTrendPoints}
          projectsSummary={projectsSummary}
          weekTasksCount={weekTasks.length}
          selectedTagFilter={selectedTagFilter}
          onToggleTagFilter={handleToggleTagFilter}
          onSelectFocusTask={handleSelectTask}
          onFocusQuickAdd={focusQuickAdd}
          onOpenCalendar={handleOpenCalendar}
        />
      </div>

      <Suspense fallback={null}>
        <TaskDetailsSheet
          task={tasks.find((tk) => tk.id === editingTaskId) ?? null}
          allTags={tags}
          open={editingTaskId !== null}
          onClose={() => setEditingTaskId(null)}
          onSaved={() => void loadData()}
          onTagsChanged={setTags}
          onDelete={(tk) => handleDelete(tk.id)}
        />
      </Suspense>
    </div>
  );
};
