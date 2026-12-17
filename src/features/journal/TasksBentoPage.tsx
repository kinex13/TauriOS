import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';
import { motion } from 'framer-motion';
import {
  ArrowRightCircle,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Search,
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
import { SoftSelect, SoftTimeSelect } from '../../components/ui/SoftSelect';
import { tagRepository, taskRepository } from '../../repositories/TaskRepository';
import { taskService } from '../../services/TaskService';
import { Tag, TaskPriority, TaskWithDetails } from '../../types/tasks';
import { CalendarPage } from '../calendar/CalendarPage';

type FilterPill = 'all' | 'high' | 'medium' | 'done';
type PeriodTab = 'today' | 'week' | 'month';

export const TasksBentoPage: React.FC = () => {
  const { locale, bumpRevision, revision } = useLifeOS();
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
  const [filter, setFilter] = useState<FilterPill>('all');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('');
  const [period, setPeriod] = useState<PeriodTab>('week');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [quickFlash, setQuickFlash] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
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
        setError(t('Could not load tasks. Please try again.', 'Не удалось загрузить задачи.', 'Не вдалося завантажити завдання.'));
      }
    } finally {
      if (request === loadVersion.current) setLoading(false);
    }
  }, [selectedDate, t]);

  useEffect(() => {
    void loadData();
    return () => { loadVersion.current += 1; };
  }, [loadData, revision]);

  const focusQuickAdd = () => {
    const input = document.getElementById('quick-add-task-input');
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input?.focus();
    setQuickFlash(true);
    window.setTimeout(() => setQuickFlash(false), 900);
  };

  const runMutation = async (action: string, mutate: () => Promise<void>) => {
    if (actionRef.current) return;
    actionRef.current = true;
    setPendingAction(action);
    setError('');
    try {
      await mutate();
      await loadData();
      bumpRevision();
    } catch {
      setError(t('Could not complete this action. Please try again.', 'Не удалось выполнить действие.', 'Не вдалося виконати дію.'));
    } finally {
      actionRef.current = false;
      setPendingAction(null);
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    await runMutation('add', async () => {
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
  };

  const handleToggleDone = async (task: TaskWithDetails) => {
    const next = task.status === 'done' ? 'todo' : 'done';
    await runMutation(task.id, () => taskRepository.updateStatus(task.id, next));
  };

  const handleDelete = async (id: string) => {
    await runMutation(id, () => taskRepository.softDelete(id));
  };

  const handleRollover = async () => {
    await runMutation('rollover', async () => {
      await taskService.rolloverUnfinishedTasks(selectedDate);
    });
  };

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
  const periodPending = periodTasks.filter((task) => task.status === 'todo' || task.status === 'in_progress').length;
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

  const priorityLabel = (p: TaskPriority) => {
    if (p === 'urgent') return t('Urgent', 'Срочно', 'Терміново');
    if (p === 'high') return t('High', 'Высокий', 'Високий');
    if (p === 'medium') return t('Medium', 'Средний', 'Середній');
    return t('Low', 'Низкий', 'Низький');
  };

  const priorityBadge = (p: TaskPriority) => {
    if (p === 'urgent' || p === 'high') return 'bg-danger/10 text-danger border-danger/40';
    if (p === 'medium') return 'bg-warn/15 text-warn border-warn/40';
    return 'bg-inset text-muted border-line';
  };

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="rounded-xl border border-danger/40 p-3 text-sm text-danger flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            disabled={!!pendingAction}
            onClick={() => { setError(''); void loadData(); }}
            className="underline shrink-0"
          >
            {t('Retry', 'Повторить', 'Повторити')}
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch">
        {/* LEFT COLUMN */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          <BentoCard accent="emerald" className="p-5 space-y-4">
            <h2 className="text-sm font-medium text-accent-ink">
              {t('Daily Schedule & Timeline', 'Расписание дня', 'Розклад дня')}
            </h2>
            <div className="min-w-0">
              <div className="flex items-stretch gap-3">
                <ActionTile
                  variant="blue"
                  icon={<Plus className="w-4 h-4" />}
                  label={t('Add task', 'Задача', 'Завдання')}
                  onClick={focusQuickAdd}
                />
                <div className="flex-1 min-w-0 bento-inner p-3.5 flex flex-col justify-center">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink tabular-nums">
                      {focusTask?.scheduled_time ?? t('No time set', 'Без времени', 'Без часу')}
                    </span>
                    <Clock className="w-3.5 h-3.5 text-muted" />
                  </div>
                  <div className="mt-1.5">
                    <div className="text-xs font-medium text-ink truncate">
                      {focusTask?.title ?? t('No pending tasks', 'Нет активных задач', 'Немає активних завдань')}
                    </div>
                    <div className="text-[10.5px] text-muted truncate mt-0.5">
                      {focusTask ? t('Active Focus', 'В фокусе', 'У фокусі') : t('All caught up', 'Всё выполнено', 'Усе виконано')}
                    </div>
                  </div>
                </div>
              </div>

              <div className="bento-divider my-3" />

              <div className="flex items-stretch gap-3">
                <ActionTile
                  variant="crimson"
                  icon={<Plus className="w-4 h-4" />}
                  label={t('Add event', 'Событие', 'Подія')}
                  onClick={() => setShowCalendarModal(true)}
                />
                <button
                  type="button"
                  onClick={() => setShowCalendarModal(true)}
                  className="flex-1 min-w-0 bento-inner p-3.5 text-left flex items-center justify-between gap-2 hover:border-accent-ink/50"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] text-muted">{t('Next Deadline', 'Ближайший дедлайн', 'Найближчий дедлайн')}</div>
                    <div className="text-sm font-semibold text-ink mt-0.5">{nextDeadlineDate}</div>
                    <div className="text-[10px] text-muted truncate">
                      {upcomingTask ? upcomingTask.title : t('No upcoming tasks', 'Нет будущих задач', 'Немає майбутніх завдань')}
                    </div>
                  </div>
                  <div className="rounded-lg bg-card border border-line px-2 py-1.5 text-center shrink-0">
                    <div className="text-xs font-semibold text-ink tabular-nums">
                      {upcomingTask ? String(daysLeft).padStart(2, '0') : '—'}
                    </div>
                    <div className="text-[9px] text-muted">{t('Days left', 'Дней ост.', 'Днів зал.')}</div>
                  </div>
                </button>
              </div>
            </div>
          </BentoCard>

          <BentoCard className="p-4 flex-1 space-y-3.5">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-medium text-ink">{t('Task Progress', 'Прогресс задач', 'Прогрес завдань')}</h3>
                <p className="text-[11px] text-muted mt-0.5">
                  {t('Daily completion rate for the selected period', 'Процент выполнения за выбранный период', 'Відсоток виконання за обраний період')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 border-b border-line pb-2 text-xs">
              {(
                [
                  ['today', t('Today', 'Сегодня', 'Сьогодні')],
                  ['week', t('Week', 'Неделя', 'Тиждень')],
                  ['month', t('Month', 'Месяц', 'Місяць')],
                ] as const
              ).map(([tab, tabLabel]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPeriod(tab)}
                  className={`pb-1 transition-colors border-b-2 -mb-[9px] ${
                    period === tab
                      ? 'text-ink border-accent-ink font-medium'
                      : 'text-muted border-transparent hover:text-ink'
                  }`}
                >
                  {tabLabel}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFilter((f) => (f === 'done' ? 'all' : 'done'))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-accent/20 text-accent-ink border border-accent/60 hover:opacity-85 transition-opacity"
                >
                  <Check className="w-3 h-3" />
                  {t('Completed', 'Готово', 'Виконано')} ({periodDone})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-danger/10 text-danger border border-danger/40 hover:opacity-85 transition-opacity"
                >
                  {t('Pending', 'В работе', 'В роботі')} ({periodPending})
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSearch((s) => !s)}
                  aria-label={t('Search tasks', 'Поиск задач', 'Пошук завдань')}
                  aria-pressed={showSearch}
                  className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors ${
                    showSearch
                      ? 'bg-ink text-canvas border-ink'
                      : 'bg-inset border-line text-muted hover:text-ink'
                  }`}
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowCalendarModal(true)}
                  aria-label={t('Open Long-term Calendar', 'Открыть календарь', 'Відкрити календар')}
                  title={t('Open Long-term Calendar', 'Открыть календарь', 'Відкрити календар')}
                  className="w-7 h-7 rounded-full bg-inset border border-line flex items-center justify-center text-muted hover:text-accent-ink"
                >
                  <CalendarIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <TrendAreaChart data={trendPoints} />
          </BentoCard>
        </div>

        {/* CENTER COLUMN */}
        <BentoCard className="lg:col-span-4 p-4 flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-line/70">
            <span className="text-sm font-medium text-ink">
              {t('Task Board & Backlog', 'Список задач', 'Список завдань')}
            </span>
            <div className="flex items-center gap-1 text-xs text-muted">
              <button
                type="button"
                disabled={!!pendingAction}
                aria-label={t('Previous day', 'Предыдущий день', 'Попередній день')}
                onClick={() => setSelectedDate(format(subDays(parseISO(selectedDate), 1), 'yyyy-MM-dd'))}
                className="p-1 rounded-md hover:bg-inset hover:text-ink"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(format(new Date(), 'yyyy-MM-dd'))}
                disabled={!!pendingAction}
                className="px-2 py-0.5 rounded-md hover:bg-inset text-[11px] font-medium text-ink"
              >
                {selectedDate === format(new Date(), 'yyyy-MM-dd')
                  ? t('Today', 'Сегодня', 'Сьогодні')
                  : format(parseISO(selectedDate), 'dd MMM', { locale: dfLocale })}
              </button>
              <button
                type="button"
                disabled={!!pendingAction}
                aria-label={t('Next day', 'Следующий день', 'Наступний день')}
                onClick={() => setSelectedDate(format(addDays(parseISO(selectedDate), 1), 'yyyy-MM-dd'))}
                className="p-1 rounded-md hover:bg-inset hover:text-ink"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-ink">
              {selectedDate === format(new Date(), 'yyyy-MM-dd')
                ? t("Today's Tasks", 'Задачи на сегодня', 'Завдання на сьогодні')
                : `${format(parseISO(selectedDate), 'dd MMM', { locale: dfLocale })} · ${t('Tasks', 'Задачи', 'Завдання')}`}
            </h3>
            <div className="flex items-center gap-2">
              {unfinishedCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRollover()}
                  disabled={!!pendingAction}
                  title={t('Move unfinished tasks to tomorrow', 'Перенести невыполненные на завтра', 'Перенести невиконані на завтра')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-info/10 text-info border border-info/40 hover:opacity-85 transition-opacity"
                >
                  <ArrowRightCircle className="w-3 h-3" />
                  {t('Rollover', 'Перенести', 'Перенести')} ({unfinishedCount})
                </button>
              )}
              <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-inset border border-line text-ink tabular-nums">
                {String(tasks.length).padStart(2, '0')} {t('Tasks', 'Задач', 'Завд.')}
              </span>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', t('All', 'Все', 'Всі')],
                  ['high', t('High', 'Высокий', 'Високий')],
                  ['medium', t('Medium', 'Средний', 'Середній')],
                  ['done', t('Done', 'Готово', 'Готово')],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors border ${
                    filter === id
                      ? 'bg-ink text-canvas border-ink'
                      : 'bg-transparent text-muted border-line hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
              {selectedTagFilter && (
                <button
                  type="button"
                  onClick={() => setSelectedTagFilter('')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-accent/20 text-accent-ink border border-accent/60"
                >
                  #{tags.find((tg) => tg.id === selectedTagFilter)?.name ?? 'Tag'}
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            {showSearch && (
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('Filter tasks...', 'Фильтр задач...', 'Фільтр завдань...')}
                className="bg-inset border border-line rounded-lg px-2.5 py-1 text-xs text-ink outline-none focus:border-accent-ink/60"
              />
            )}
          </div>

          {/* Task List */}
          <div className="divide-y divide-line flex-1 max-h-[400px] overflow-y-auto pr-0.5">
            {loading && tasks.length === 0 ? (
              <p role="status" className="py-10 text-center text-xs text-muted">
                {t('Loading tasks…', 'Загрузка задач…', 'Завантаження завдань…')}
              </p>
            ) : visibleTasks.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted">
                {t(
                  'No tasks match this view. Add one below and press Enter.',
                  'Задач нет. Добавьте новую задачу ниже.',
                  'Завдань немає. Додайте нове завдання нижче.'
                )}
              </div>
            ) : (
              visibleTasks.map((task) => {
                const isDone = task.status === 'done';
                return (
                  <div key={task.id} className="group bento-row px-2.5 py-3 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.85 }}
                        onClick={() => void handleToggleDone(task)}
                        disabled={!!pendingAction || task.status === 'deferred'}
                        aria-label={isDone ? `Mark ${task.title} as pending` : `Complete ${task.title}`}
                        aria-pressed={isDone}
                        className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                          isDone
                            ? 'bg-ink border-ink text-canvas'
                            : 'border-line hover:border-accent-ink'
                        }`}
                      >
                        {isDone && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </motion.button>

                      <div className="min-w-0 space-y-1.5">
                        <div className={`text-[13px] font-medium leading-snug ${isDone ? 'line-through text-muted' : 'text-ink'}`}>
                          {task.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          <span className={`px-2 py-0.5 rounded-md border font-medium ${priorityBadge(task.priority)}`}>
                            {priorityLabel(task.priority)}
                          </span>
                          {isDone && (
                            <span className="px-2 py-0.5 rounded-md bg-accent/20 text-accent-ink border border-accent/60 font-medium">
                              {t('Completed', 'Выполнено', 'Виконано')}
                            </span>
                          )}
                          {task.status === 'deferred' && (
                            <span className="text-muted">{t('Moved to next day', 'Перенесено на завтра', 'Перенесено на завтра')}</span>
                          )}
                          {task.scheduled_time && (
                            <span className="text-muted tabular-nums">{task.scheduled_time}</span>
                          )}
                          {task.tags.map((tg) => (
                            <span key={tg.id} className="px-2 py-0.5 rounded-md bg-inset text-muted border border-line">
                              #{tg.name.toLowerCase()}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDelete(task.id)}
                      disabled={!!pendingAction}
                      className="p-1 rounded-md text-faint hover:text-danger opacity-60 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      title={t('Delete task', 'Удалить задачу', 'Видалити завдання')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Bottom Quick Add Task Bar */}
          <form
            onSubmit={handleQuickAdd}
            className={`bento-inner search-shell p-3 space-y-2.5 border-dashed transition-colors ${
              quickFlash ? 'border-accent-ink bg-card' : 'border-line'
            }`}
          >
            <fieldset disabled={!!pendingAction} className="space-y-2.5 disabled:opacity-50">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-muted shrink-0" />
                <input
                  id="quick-add-task-input"
                  type="text"
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleQuickAdd(e as unknown as React.FormEvent);
                    }
                  }}
                  placeholder={t('Quick add task...', 'Быстрая задача...', 'Швидке завдання...')}
                  aria-label={t('New task title', 'Название задачи', 'Назва завдання')}
                  className="flex-1 min-w-0 bg-transparent text-xs text-ink placeholder:text-muted outline-none"
                />
                {pendingAction === 'add' ? (
                  <span className="pointer-events-none select-none shrink-0 text-[11px] font-medium text-muted/60">
                    {t('Saving…', 'Сохранение…', 'Збереження…')}
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none select-none shrink-0 text-[11px] font-medium transition-opacity ${
                      quickTitle.trim() ? 'text-muted/75' : 'text-muted/40'
                    }`}
                  >
                    ↵ Enter
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line/60 text-[10.5px]">
                <SoftSelect<TaskPriority>
                  variant="compact"
                  fullWidth={false}
                  value={quickPriority}
                  ariaLabel={t('Task priority', 'Приоритет задачи', 'Пріоритет завдання')}
                  onChange={(val) => setQuickPriority(val)}
                  menuMinWidth={130}
                  options={[
                    { value: 'urgent', label: t('Urgent', 'Срочно', 'Терміново'), dotColor: '#E27C66' },
                    { value: 'high', label: t('High', 'Высокий', 'Високий'), dotColor: '#D6983C' },
                    { value: 'medium', label: t('Medium', 'Средний', 'Середній'), dotColor: '#7CBE8E' },
                    { value: 'low', label: t('Low', 'Низкий', 'Низький'), dotColor: '#9CA3AF' },
                  ]}
                />

                <SoftSelect
                  variant="compact"
                  fullWidth={false}
                  value={quickTagId}
                  ariaLabel={t('Task tag', 'Тег задачи', 'Тег завдання')}
                  onChange={(val) => setQuickTagId(val)}
                  menuMinWidth={150}
                  options={[
                    { value: '', label: t('No tag', 'Без тега', 'Без тегу') },
                    ...tags.map((tg) => ({ value: tg.id, label: `#${tg.name}`, dotColor: tg.color })),
                  ]}
                />

                <SoftTimeSelect
                  variant="compact"
                  fullWidth={false}
                  value={quickTime}
                  onChange={(val) => setQuickTime(val)}
                  ariaLabel={t('Task time', 'Время задачи', 'Час завдання')}
                  emptyLabel={t('No time', 'Без времени', 'Без часу')}
                />
              </div>
            </fieldset>
          </form>
        </BentoCard>

        {/* RIGHT COLUMN */}
        <div className="md:col-span-2 lg:col-span-4 flex flex-col gap-4">
          <BentoCard className="p-4 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-medium text-ink">{t('Task Productivity', 'Продуктивность', 'Продуктивність')}</h3>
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

          <BentoCard className="p-4 flex-1 flex flex-col justify-between space-y-3">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-ink">{t('Projects Overview', 'Проекты и теги', 'Проєкти та теги')}</h3>
                <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-inset border border-line text-muted">
                  {weekTasks.length} {t('Items', 'Задач', 'Завдань')}
                </span>
              </div>

              <div className="space-y-2">
                {projectsSummary.length === 0 ? (
                  <div className="bento-inner p-3 text-xs text-muted">
                    {t('Add tags to group tasks by project.', 'Добавьте теги для группировки задач.', 'Додайте теги для групування завдань.')}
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
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: tag.color }} />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowCalendarModal(true)}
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
        title={t('Long-Term Calendar & Windows Reminders', 'Долгосрочный календарь и напоминания', 'Довгостроковий календар і нагадування')}
        maxWidthClass="max-w-6xl"
      >
        <CalendarPage />
      </SoftModal>
    </div>
  );
};
