import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';
import { Calendar as CalendarIcon } from 'lucide-react';
import { getDateFnsLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { BentoCard } from '../../components/bento/BentoCard';
import { HatchedBarChart, HatchedBarItem } from '../../components/bento/HatchedBarChart';
import { SoftModal } from '../../components/ui/SoftModal';
import { tagRepository, taskRepository } from '../../repositories/TaskRepository';
import { taskService } from '../../services/TaskService';
import { useTasksStore } from '../../stores';
import { Tag, TaskPriority, TaskWithDetails } from '../../types/tasks';
import { CalendarPage } from '../calendar/CalendarPage';
import { ScheduleSidebarCard, TaskFilterPill, TaskPeriodTab } from './components/ScheduleSidebarCard';
import { TaskBoardCard } from './components/TaskBoardCard';

const TaskDetailsSheet = lazy(() =>
  import('./components/TaskDetailsSheet').then((m) => ({ default: m.TaskDetailsSheet }))
);

export const TasksBentoPage: React.FC = () => {
  const { locale } = usePreferences();
  const { bumpRevision, revision } = useWorkspace();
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
  const [showCalendarModal, setShowCalendarModal] = useState(false);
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

  // Quick Add Task inline bar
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
    const onOpenCalendar = () => setShowCalendarModal(true);
    window.addEventListener('tauri-os:open-calendar', onOpenCalendar);
    return () => window.removeEventListener('tauri-os:open-calendar', onOpenCalendar);
  }, []);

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

  const periodTasks = period === 'today' ? tasks : period === 'week' ? weekTasks : monthTasks;
  const periodDone = periodTasks.filter((task) => task.status === 'done').length;
  const periodPending = periodTasks.filter(
    (task) => task.status === 'todo' || task.status === 'in_progress'
  ).length;
  const trendPoints = useMemo(() => {
    const days = period === 'today' ? 1 : period === 'week' ? 7 : 30;
    return Array.from({ length: days }, (_, index) => {
      const date = subDays(parseISO(selectedDate), days - index - 1);
      const dayTasks = monthTasks.filter((task) => task.scheduled_date === format(date, 'yyyy-MM-dd'));
      return {
        label: format(date, 'dd MMM', { locale: dfLocale }),
        value: dayTasks.length
          ? Math.round((dayTasks.filter((task) => task.status === 'done').length / dayTasks.length) * 100)
          : 0,
      };
    });
  }, [monthTasks, period, selectedDate, dfLocale]);

  const projectsSummary = useMemo(() => {
    return tags.slice(0, 4).map((tag) => {
      const count = weekTasks.filter((tk) => tk.tags.some((tt) => tt.id === tag.id)).length;
      return { tag, count };
    });
  }, [tags, weekTasks]);

  const handleToggleDoneFilter = useCallback(() => setFilter((f) => (f === 'done' ? 'all' : 'done')), []);
  const handleResetFilter = useCallback(() => setFilter('all'), []);
  const handleToggleSearch = useCallback(() => setShowSearch((s) => !s), []);
  const handleOpenCalendar = useCallback(() => setShowCalendarModal(true), []);

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 p-3 text-sm text-danger flex items-center justify-between gap-3"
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
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch page-fill">
        <ScheduleSidebarCard
          focusTask={focusTask}
          upcomingTask={upcomingTask}
          nextDeadlineDate={nextDeadlineDate}
          daysLeft={daysLeft}
          period={period}
          onChangePeriod={setPeriod}
          periodDone={periodDone}
          periodPending={periodPending}
          onToggleDoneFilter={handleToggleDoneFilter}
          onResetFilter={handleResetFilter}
          showSearch={showSearch}
          onToggleSearch={handleToggleSearch}
          trendPoints={trendPoints}
          onFocusQuickAdd={focusQuickAdd}
          onOpenCalendar={handleOpenCalendar}
        />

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
          onClearTagFilter={() => setSelectedTagFilter('')}
          showSearch={showSearch}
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
          onSelectTask={(tk) => setEditingTaskId(tk.id)}
          onDelete={handleDelete}
          onRollover={handleRollover}
        />

        {/* RIGHT COLUMN */}
        <div className="md:col-span-2 lg:col-span-4 flex flex-col gap-4 min-h-0">
          <BentoCard className="p-4 space-y-4 shrink-0">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-medium text-ink">
                  {t('Task Productivity', 'Продуктивность', 'Продуктивність')}
                </h3>
                <div className="text-3xl font-semibold text-ink tracking-tight tabular-nums mt-1">
                  {productivityPct}%
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-accent/20 text-accent-ink border border-accent/60">
                {doneCount}/{tasks.length} {t('done', 'готово', 'виконано')}
              </span>
            </div>

            <HatchedBarChart items={hatchedBars} />
          </BentoCard>

          <BentoCard className="p-4 flex-1 min-h-0 overflow-y-auto flex flex-col justify-between space-y-3">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-ink">
                  {t('Projects Overview', 'Проекты и теги', 'Проєкти та теги')}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-inset border border-line text-muted">
                  {weekTasks.length} {t('Items', 'Задач', 'Завдань')}
                </span>
              </div>

              <div className="space-y-2">
                {projectsSummary.length === 0 ? (
                  <div className="bento-inner p-3 text-xs text-muted">
                    {t(
                      'Add tags to group tasks by project.',
                      'Добавьте теги для группировки задач.',
                      'Додайте теги для групування завдань.'
                    )}
                  </div>
                ) : (
                  projectsSummary.map(({ tag, count }) => {
                    const active = selectedTagFilter === tag.id;
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => setSelectedTagFilter((prev) => (prev === tag.id ? '' : tag.id))}
                        className={`w-full text-left bento-inner px-3 py-2.5 flex items-center justify-between transition-colors ${
                          active ? 'border-accent-ink bg-card' : 'hover:border-accent/60'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink truncate">{tag.name}</div>
                          <div className="text-[10.5px] text-muted mt-0.5">
                            {count} {t('tasks this week', 'задач за неделю', 'завдань за тиждень')}
                          </div>
                        </div>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: tag.color }}
                        />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleOpenCalendar}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-info hover:underline"
              >
                <CalendarIcon className="w-3 h-3" />
                {t('Open Calendar & Schedule', 'Открыть календарь', 'Відкрити календар')} &gt;
              </button>
            </div>
          </BentoCard>
        </div>
      </div>

      {/* Long-Term Calendar & Recurring Reminders Modal */}
      <SoftModal
        open={showCalendarModal}
        onClose={() => {
          setShowCalendarModal(false);
          void loadData();
          bumpRevision();
        }}
        title={t(
          'Long-Term Calendar & Windows Reminders',
          'Долгосрочный календарь и напоминания',
          'Довгостроковий календар і нагадування'
        )}
        maxWidthClass="max-w-6xl"
      >
        <CalendarPage />
      </SoftModal>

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
