import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isToday,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns';
import {
  Bell,
  BellRing,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import { getDateFnsLocale, tr } from '../../app/i18n';
import { usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { BentoCard } from '../../components/bento/BentoCard';
import { SoftModal } from '../../components/ui/SoftModal';
import { SoftSelect, SoftTimeSelect } from '../../components/ui/SoftSelect';
import { tagRepository, taskRepository } from '../../repositories/TaskRepository';
import { taskService } from '../../services/TaskService';
import { RecurrenceRule, ReminderOffsetUnit, Tag, TaskPriority, TaskWithDetails } from '../../types/tasks';
import { TaskDetailsSheet } from '../journal/components/TaskDetailsSheet';

type CalendarView = 'month' | 'week' | 'year';

export const CalendarPage: React.FC = () => {
  const { locale } = usePreferences();
  const { revision, bumpRevision } = useWorkspace();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const dfLocale = getDateFnsLocale(locale);

  const RECURRENCE_LABELS: Record<RecurrenceRule, string> = useMemo(
    () => ({
      none: t('Do not repeat', 'Не повторять', 'Не повторювати'),
      daily: t('Daily', 'Ежедневно', 'Щодня'),
      weekly: t('Weekly', 'Еженедельно', 'Щотижня'),
      monthly: t('Monthly', 'Ежемесячно', 'Щомісяця'),
      yearly: t('Yearly', 'Ежегодно', 'Щороку'),
    }),
    [t]
  );

  const WEEKDAYS = useMemo(
    () =>
      locale === 'ru'
        ? ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
        : locale === 'uk'
          ? ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']
          : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    [locale]
  );

  const [view, setView] = useState<CalendarView>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [selectedDateIso, setSelectedDateIso] = useState<string>(() => format(new Date(), 'yyyy-MM-dd'));
  const [tasks, setTasks] = useState<TaskWithDetails[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [notifStatus, setNotifStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<TaskWithDetails | null>(null);
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<TaskWithDetails | null>(null);

  // Selected-day panel inline quick-add
  const [quickTitle, setQuickTitle] = useState('');
  const [quickTime, setQuickTime] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);

  const loadVersion = useRef(0);
  const notifTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (notifTimerRef.current !== null) window.clearTimeout(notifTimerRef.current);
    };
  }, []);

  // Full schedule modal state (with recurrence & Windows reminder)
  const [showModal, setShowModal] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [formTime, setFormTime] = useState('09:00');
  const [formPriority, setFormPriority] = useState<TaskPriority>('medium');
  const [formRecurrence, setFormRecurrence] = useState<RecurrenceRule>('none');
  const [formRecurrenceEnd, setFormRecurrenceEnd] = useState('');
  const [enableReminder, setEnableReminder] = useState(true);
  const [offsetValue, setOffsetValue] = useState(15);
  const [offsetUnit, setOffsetUnit] = useState<ReminderOffsetUnit>('minutes');

  const dateRange = useMemo(() => {
    if (view === 'month') {
      const start = startOfWeek(startOfMonth(anchorDate), { weekStartsOn: 1 });
      const end = endOfWeek(endOfMonth(anchorDate), { weekStartsOn: 1 });
      return { start, end };
    }
    if (view === 'week') {
      const start = startOfWeek(anchorDate, { weekStartsOn: 1 });
      const end = endOfWeek(anchorDate, { weekStartsOn: 1 });
      return { start, end };
    }
    const start = anchorDate;
    const end = addYears(anchorDate, 1);
    return { start, end };
  }, [view, anchorDate]);

  const loadTasks = useCallback(async () => {
    const req = ++loadVersion.current;
    try {
      const rangeStartStr = format(dateRange.start, 'yyyy-MM-dd');
      const rangeEndStr = format(dateRange.end, 'yyyy-MM-dd');
      // Ensure selectedDateIso is always covered in the fetched range
      const startStr = selectedDateIso < rangeStartStr ? selectedDateIso : rangeStartStr;
      const endStr = selectedDateIso > rangeEndStr ? selectedDateIso : rangeEndStr;
      const [data, tagsData] = await Promise.all([
        taskService.getCalendarTasks(startStr, endStr),
        tagRepository.findAllActive('name ASC'),
      ]);
      if (!mountedRef.current || req !== loadVersion.current) return;
      setTasks(data);
      setAllTags(tagsData);
      setErrorMsg(null);
    } catch (err) {
      if (mountedRef.current && req === loadVersion.current) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    }
  }, [dateRange, selectedDateIso]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks, revision]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskWithDetails[]>();
    for (const tk of tasks) {
      const list = map.get(tk.scheduled_date) ?? [];
      list.push(tk);
      map.set(tk.scheduled_date, list);
    }
    return map;
  }, [tasks]);

  const selectedDayTasks = useMemo(
    () => tasksByDate.get(selectedDateIso) ?? [],
    [tasksByDate, selectedDateIso]
  );

  const selectedDayDate = useMemo(() => parseISO(selectedDateIso), [selectedDateIso]);

  const mobileWeekDays = useMemo(() => {
    const start = startOfWeek(selectedDayDate, { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end: endOfWeek(selectedDayDate, { weekStartsOn: 1 }) });
  }, [selectedDayDate]);

  const openScheduleModalFor = useCallback((iso: string) => {
    setFormDate(iso);
    setShowModal(true);
  }, []);

  const handleToggleTaskDone = async (tk: TaskWithDetails) => {
    if (tk.isVirtualOccurrence) return;
    try {
      await taskRepository.updateStatus(tk.id, tk.status === 'done' ? 'todo' : 'done');
      await loadTasks();
      bumpRevision();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmDeleteTask = async () => {
    if (!deleteTaskTarget) return;
    const target = deleteTaskTarget;
    setDeleteTaskTarget(null);
    try {
      await taskRepository.softDelete(target.id);
      await loadTasks();
      bumpRevision();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleQuickAddSelectedDay = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickTitle.trim();
    if (!clean || quickSaving) return;
    setQuickSaving(true);
    setErrorMsg(null);
    try {
      await taskRepository.create({
        title: clean,
        scheduled_date: selectedDateIso,
        scheduled_time: quickTime || null,
        priority: 'medium',
      });
      setQuickTitle('');
      setQuickTime('');
      await loadTasks();
      bumpRevision();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setQuickSaving(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) return;
    setErrorMsg(null);
    try {
      await taskRepository.create({
        title: formTitle.trim(),
        scheduled_date: formDate,
        scheduled_time: formTime || null,
        priority: formPriority,
        recurrence_rule: formRecurrence,
        recurrence_end_date: formRecurrence !== 'none' && formRecurrenceEnd ? formRecurrenceEnd : null,
        reminder: enableReminder ? { offset_value: Math.max(1, offsetValue), offset_unit: offsetUnit } : null,
      });

      setSelectedDateIso(formDate);
      setFormTitle('');
      setFormTime('09:00');
      setFormPriority('medium');
      setFormRecurrence('none');
      setFormRecurrenceEnd('');
      setEnableReminder(true);
      setOffsetValue(15);
      setOffsetUnit('minutes');
      setShowModal(false);
      await loadTasks();
      bumpRevision();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTestNotification = async () => {
    const ok = await taskService.sendTestNotification(locale);
    if (!mountedRef.current) return;
    setNotifStatus(
      ok
        ? t(
            'Test Windows notification sent!',
            'Тестовое Windows-уведомление отправлено!',
            'Тестове Windows-сповіщення надіслано!'
          )
        : t(
            'Notifications are available in the Tauri desktop app (check Windows permissions).',
            'Уведомления доступны в десктопном приложении Tauri (проверьте разрешения Windows).',
            'Сповіщення доступні в десктопному додатку Tauri (перевірте дозволи Windows).'
          )
    );
    if (notifTimerRef.current !== null) window.clearTimeout(notifTimerRef.current);
    notifTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setNotifStatus(null);
    }, 4500);
  };

  const handlePrev = () => {
    if (view === 'month') setAnchorDate((d) => subMonths(d, 1));
    else if (view === 'week') setAnchorDate((d) => subWeeks(d, 1));
    else setAnchorDate((d) => subMonths(d, 6));
  };

  const handleNext = () => {
    if (view === 'month') setAnchorDate((d) => addMonths(d, 1));
    else if (view === 'week') setAnchorDate((d) => addWeeks(d, 1));
    else setAnchorDate((d) => addMonths(d, 6));
  };

  const handleJumpToday = () => {
    const now = new Date();
    setAnchorDate(now);
    setSelectedDateIso(format(now, 'yyyy-MM-dd'));
  };

  const days = useMemo(
    () => (view === 'year' ? [] : eachDayOfInterval({ start: dateRange.start, end: dateRange.end })),
    [view, dateRange]
  );

  const yearGrouped = useMemo(() => {
    if (view !== 'year') return [];
    const map = new Map<string, TaskWithDetails[]>();
    for (const tk of tasks) {
      const ym = tk.scheduled_date.slice(0, 7);
      const list = map.get(ym) ?? [];
      list.push(tk);
      map.set(ym, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [view, tasks]);

  const titleLabel =
    view === 'month'
      ? format(anchorDate, 'LLLL yyyy', { locale: dfLocale })
      : view === 'week'
        ? `${format(dateRange.start, 'd MMM', { locale: dfLocale })} — ${format(dateRange.end, 'd MMM yyyy', { locale: dfLocale })}`
        : `${t('Year ahead', 'План на год', 'План на рік')} · ${format(dateRange.start, 'MMM yyyy', { locale: dfLocale })} — ${format(dateRange.end, 'MMM yyyy', { locale: dfLocale })}`;

  const priorityBadge = (p: TaskPriority) => {
    if (p === 'urgent' || p === 'high') return 'bg-danger/10 text-danger border-danger/35';
    if (p === 'medium') return 'bg-warn/15 text-warn border-warn/35';
    return 'bg-inset text-muted border-line';
  };

  const priorityLabel = (p: TaskPriority) => {
    if (p === 'urgent') return t('Urgent', 'Срочно', 'Терміново');
    if (p === 'high') return t('High', 'Высокий', 'Високий');
    if (p === 'medium') return t('Medium', 'Средний', 'Середній');
    return t('Low', 'Низкий', 'Низький');
  };

  return (
    <div className="flex flex-col gap-3.5 page-fill">
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2 text-xs text-danger shrink-0"
        >
          {errorMsg}
        </div>
      )}

      {notifStatus && (
        <div className="px-3.5 py-2 rounded-xl bg-info/10 border border-info/35 text-info text-xs font-medium shrink-0">
          {notifStatus}
        </div>
      )}

      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-ink capitalize leading-tight truncate">
            {titleLabel}
          </h1>
          <p className="text-[12px] text-muted mt-0.5 truncate">
            {t(
              'Schedule, recurring tasks & Windows reminders',
              'Расписание, повторяющиеся задачи и Windows-напоминания',
              'Розклад, повторювані завдання та Windows-нагадування'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Switcher */}
          <div
            role="tablist"
            aria-label={t('Calendar view', 'Вид календаря', 'Вигляд календаря')}
            className="inline-flex items-center rounded-xl border border-line p-0.5 bg-inset/80"
          >
            {(
              [
                ['month', t('Month', 'Месяц', 'Місяць')],
                ['week', t('Week', 'Неделя', 'Тиждень')],
                ['year', t('Year', 'Год', 'Рік')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                onClick={() => setView(id)}
                className={`px-3 py-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                  view === id ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Period Nav */}
          <div className="inline-flex items-center rounded-xl border border-line bg-inset/80 p-0.5">
            <button
              type="button"
              onClick={handlePrev}
              aria-label={t('Previous period', 'Предыдущий период', 'Попередній період')}
              className="p-1.5 hover:bg-card rounded-[10px] text-muted hover:text-ink transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleJumpToday}
              className="px-2.5 py-1 text-xs font-medium text-ink hover:bg-card rounded-[10px] transition-colors"
            >
              {t('Today', 'Сегодня', 'Сьогодні')}
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label={t('Next period', 'Следующий период', 'Наступний період')}
              className="p-1.5 hover:bg-card rounded-[10px] text-muted hover:text-ink transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleTestNotification()}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bento-inner text-xs font-medium text-ink"
            title={t(
              'Send test Windows notification',
              'Отправить тестовое уведомление Windows',
              'Надіслати тестове сповіщення Windows'
            )}
          >
            <BellRing className="w-3.5 h-3.5 text-info" />
            <span className="hidden sm:inline">{t('Test alert', 'Тест уведомления', 'Тест сповіщення')}</span>
          </button>

          <button
            type="button"
            onClick={() => openScheduleModalFor(selectedDateIso)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-ink hover:opacity-90 text-canvas text-xs font-medium transition-opacity"
          >
            <Plus className="w-4 h-4" />
            {t('Schedule', 'Запланировать', 'Запланувати')}
          </button>
        </div>
      </div>

      {/* Narrow Screen (< 768px) Compact Day-Strip Selector (replaces cramped 7-col month grid) */}
      <BentoCard className="md:hidden p-3 space-y-2.5 shrink-0">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              const prev = subDays(selectedDayDate, 7);
              setSelectedDateIso(format(prev, 'yyyy-MM-dd'));
              setAnchorDate(prev);
            }}
            aria-label={t('Previous week', 'Предыдущая неделя', 'Попередній тиждень')}
            className="p-1.5 rounded-xl bg-inset text-muted hover:text-ink"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-semibold text-ink capitalize">
            {format(selectedDayDate, 'LLLL yyyy', { locale: dfLocale })}
          </span>
          <button
            type="button"
            onClick={() => {
              const next = addDays(selectedDayDate, 7);
              setSelectedDateIso(format(next, 'yyyy-MM-dd'));
              setAnchorDate(next);
            }}
            aria-label={t('Next week', 'Следующая неделя', 'Наступний тиждень')}
            className="p-1.5 rounded-xl bg-inset text-muted hover:text-ink"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {mobileWeekDays.map((day) => {
            const iso = format(day, 'yyyy-MM-dd');
            const selected = iso === selectedDateIso;
            const today = isToday(day);
            const count = (tasksByDate.get(iso) ?? []).length;
            return (
              <button
                key={iso}
                type="button"
                onClick={() => {
                  setSelectedDateIso(iso);
                  setAnchorDate(day);
                }}
                className={`py-2 rounded-xl flex flex-col items-center gap-0.5 transition-colors border ${
                  selected
                    ? 'bg-ink text-canvas border-ink'
                    : today
                      ? 'bg-info/10 text-ink border-info/40'
                      : 'bg-inset/50 text-ink border-transparent hover:border-line'
                }`}
              >
                <span className={`text-[10px] uppercase ${selected ? 'text-canvas/75' : 'text-muted'}`}>
                  {format(day, 'EEEEEE', { locale: dfLocale })}
                </span>
                <span className="text-xs font-semibold tabular-nums">{format(day, 'd')}</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    count > 0 ? (selected ? 'bg-canvas' : 'bg-accent-ink') : 'bg-transparent'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </BentoCard>

      {/* Main Split Workspace: Calendar Surface (left) + Fixed Selected Day Panel (right) */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-3.5">
        {/* LEFT / MAIN CALENDAR SURFACE (hidden on <768px for month/week so mobile focuses on the clean day list) */}
        <BentoCard
          className={`${
            view === 'year' ? 'flex' : 'hidden md:flex'
          } flex-1 min-w-0 min-h-0 flex-col overflow-hidden p-3.5 md:p-4`}
        >
          {/* MONTH VIEW */}
          {view === 'month' && (
            <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-line overflow-hidden">
              <div className="grid grid-cols-7 border-b border-line bg-inset/70 shrink-0">
                {WEEKDAYS.map((wd) => (
                  <div
                    key={wd}
                    className="py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-muted"
                  >
                    {wd}
                  </div>
                ))}
              </div>
              <div className="flex-1 min-h-0 grid grid-cols-7 auto-rows-fr divide-x divide-y divide-line overflow-y-auto">
                {days.map((day) => {
                  const iso = format(day, 'yyyy-MM-dd');
                  const dayTasks = tasksByDate.get(iso) ?? [];
                  const inMonth = isSameMonth(day, anchorDate);
                  const today = isToday(day);
                  const selected = iso === selectedDateIso;

                  return (
                    <div
                      key={iso}
                      onClick={() => setSelectedDateIso(iso)}
                      onDoubleClick={() => openScheduleModalFor(iso)}
                      className={`min-h-[88px] p-1.5 lg:p-2 cursor-pointer transition-colors flex flex-col ${
                        selected
                          ? 'bg-info/10 ring-1 ring-inset ring-info/50'
                          : !inMonth
                            ? 'bg-inset/45 text-muted hover:bg-inset/75'
                            : 'hover:bg-inset/50'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className={`text-xs font-medium w-6 h-6 flex items-center justify-center rounded-full tabular-nums ${
                            today
                              ? 'bg-ink text-canvas'
                              : selected
                                ? 'text-info font-semibold'
                                : ''
                          }`}
                        >
                          {format(day, 'd')}
                        </span>
                        {dayTasks.length > 0 && (
                          <span className="text-[10px] text-muted tabular-nums">{dayTasks.length}</span>
                        )}
                      </div>

                      <div className="space-y-1 min-w-0">
                        {dayTasks.slice(0, 3).map((tk, idx) => (
                          <div
                            key={`${tk.id}-${idx}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDateIso(iso);
                              if (!tk.isVirtualOccurrence) setEditingTask(tk);
                            }}
                            className={`px-1.5 py-0.5 rounded-md text-[11px] truncate flex items-center gap-1 cursor-pointer hover:opacity-85 ${
                              tk.status === 'done'
                                ? 'bg-inset text-muted line-through'
                                : tk.recurrence_rule !== 'none'
                                  ? 'bg-info/12 text-info'
                                  : 'bg-accent/20 text-accent-ink'
                            }`}
                          >
                            {!tk.isVirtualOccurrence && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleToggleTaskDone(tk);
                                }}
                                aria-label={t('Toggle task', 'Переключить статус', 'Перемкнути статус')}
                                className={`w-3 h-3 rounded-[3px] border flex items-center justify-center shrink-0 ${
                                  tk.status === 'done' ? 'bg-ink border-ink text-canvas' : 'border-current/50'
                                }`}
                              >
                                {tk.status === 'done' && <Check className="w-2 h-2" strokeWidth={3} />}
                              </button>
                            )}
                            {tk.recurrence_rule !== 'none' && <Repeat className="w-2.5 h-2.5 shrink-0" />}
                            <span className="truncate">{tk.title}</span>
                          </div>
                        ))}
                        {dayTasks.length > 3 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDateIso(iso);
                            }}
                            className="text-[10px] font-medium text-info hover:underline pl-1"
                          >
                            +{dayTasks.length - 3} {t('more', 'ещё', 'ще')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* WEEK VIEW */}
          {view === 'week' && (
            <div className="flex-1 min-h-0 grid grid-cols-7 gap-2 overflow-y-auto pr-0.5">
              {days.map((day) => {
                const iso = format(day, 'yyyy-MM-dd');
                const dayTasks = tasksByDate.get(iso) ?? [];
                const today = isToday(day);
                const selected = iso === selectedDateIso;
                return (
                  <div
                    key={iso}
                    onClick={() => setSelectedDateIso(iso)}
                    className={`rounded-xl border p-2.5 flex flex-col gap-2 cursor-pointer transition-colors min-h-[260px] ${
                      selected
                        ? 'border-info/50 bg-info/10'
                        : today
                          ? 'border-accent/50 bg-card'
                          : 'border-line bg-inset/40 hover:border-line'
                    }`}
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-line/70">
                      <div>
                        <div className="text-[10.5px] uppercase text-muted">
                          {format(day, 'EEEEEE', { locale: dfLocale })}
                        </div>
                        <div className="text-xs font-semibold text-ink tabular-nums">
                          {format(day, 'd MMM', { locale: dfLocale })}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDateIso(iso);
                          openScheduleModalFor(iso);
                        }}
                        aria-label={t('Add task', 'Добавить задачу', 'Додати завдання')}
                        className="p-1 rounded-lg hover:bg-card text-muted hover:text-ink"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1.5 flex-1">
                      {dayTasks.map((tk, idx) => (
                        <div
                          key={`${tk.id}-${idx}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDateIso(iso);
                            if (!tk.isVirtualOccurrence) setEditingTask(tk);
                          }}
                          className={`rounded-xl border border-line bg-card p-2 text-xs space-y-1 transition-colors ${
                            !tk.isVirtualOccurrence ? 'cursor-pointer hover:border-accent/60' : ''
                          }`}
                        >
                          <div className="flex items-start gap-1.5">
                            {!tk.isVirtualOccurrence && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleToggleTaskDone(tk);
                                }}
                                aria-label={t('Toggle task', 'Переключить статус', 'Перемкнути статус')}
                                className={`mt-0.5 w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 ${
                                  tk.status === 'done' ? 'bg-ink border-ink text-canvas' : 'border-line'
                                }`}
                              >
                                {tk.status === 'done' && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                              </button>
                            )}
                            <div
                              className={`font-medium leading-snug break-words ${
                                tk.status === 'done' ? 'line-through text-muted' : 'text-ink'
                              }`}
                            >
                              {tk.title}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted">
                            {tk.scheduled_time && <span className="tabular-nums">{tk.scheduled_time}</span>}
                            {tk.recurrence_rule !== 'none' && (
                              <span className="inline-flex items-center gap-0.5 text-info">
                                <Repeat className="w-2.5 h-2.5" />
                                {RECURRENCE_LABELS[tk.recurrence_rule]}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* YEAR AHEAD LIST VIEW */}
          {view === 'year' && (
            <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-0.5">
              {yearGrouped.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line py-14 text-center text-sm text-muted">
                  {t(
                    'No tasks scheduled for the next 12 months yet.',
                    'На ближайшие 12 месяцев пока нет запланированных задач.',
                    'На найближчі 12 місяців поки немає запланованих завдань.'
                  )}
                </div>
              ) : (
                yearGrouped.map(([ym, monthTasks]) => (
                  <div key={ym} className="rounded-xl border border-line overflow-hidden">
                    <div className="px-3.5 py-2 bg-inset/70 border-b border-line flex items-center justify-between">
                      <span className="text-xs font-semibold capitalize text-ink">
                        {format(parseISO(`${ym}-01`), 'LLLL yyyy', { locale: dfLocale })}
                      </span>
                      <span className="text-[11px] text-muted tabular-nums">
                        {monthTasks.length} {t('events', 'событий', 'подій')}
                      </span>
                    </div>
                    <div className="divide-y divide-line">
                      {monthTasks.map((tk, idx) => (
                        <div
                          key={`${tk.id}-${idx}`}
                          onClick={() => setSelectedDateIso(tk.scheduled_date)}
                          className={`px-3.5 py-2 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors ${
                            tk.scheduled_date === selectedDateIso ? 'bg-info/10' : 'hover:bg-inset/50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-[11px] tabular-nums text-muted w-20 shrink-0">
                              {format(parseISO(tk.scheduled_date), 'd MMM, EEE', { locale: dfLocale })}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedDateIso(tk.scheduled_date);
                                if (!tk.isVirtualOccurrence) setEditingTask(tk);
                              }}
                              className={`font-medium truncate text-left hover:underline ${
                                tk.status === 'done' ? 'line-through text-muted' : 'text-ink'
                              }`}
                            >
                              {tk.title}
                            </button>
                            {tk.recurrence_rule !== 'none' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] bg-info/10 text-info shrink-0">
                                <Repeat className="w-3 h-3" />
                                {RECURRENCE_LABELS[tk.recurrence_rule]}
                              </span>
                            )}
                            {tk.reminders.length > 0 && <Bell className="w-3.5 h-3.5 text-info shrink-0" />}
                          </div>
                          {!tk.isVirtualOccurrence && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTaskTarget(tk);
                              }}
                              className="p-1 rounded-lg text-muted hover:text-danger hover:bg-danger/10 transition-colors"
                              title={t('Delete', 'Удалить', 'Видалити')}
                              aria-label={t('Delete task', 'Удалить задачу', 'Видалити завдання')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </BentoCard>

        {/* FIXED RIGHT-SIDE SELECTED DAY PANEL */}
        <BentoCard
          tone="tasks"
          className="w-full md:w-[320px] xl:w-[360px] shrink-0 p-4 flex flex-col gap-3 min-h-0"
        >
          {/* Selected Day Header */}
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-line/70 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <CalendarIcon className="w-3.5 h-3.5 bento-tone-icon shrink-0" />
                <span className="text-[11px] font-medium text-muted uppercase tracking-wide">
                  {isToday(selectedDayDate)
                    ? t('Today', 'Сегодня', 'Сьогодні')
                    : format(selectedDayDate, 'EEEE', { locale: dfLocale })}
                </span>
              </div>
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-ink capitalize mt-0.5 truncate">
                {format(selectedDayDate, 'd MMMM yyyy', { locale: dfLocale })}
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bento-tone-badge tabular-nums">
                {selectedDayTasks.length}
              </span>
              <button
                type="button"
                onClick={() => openScheduleModalFor(selectedDateIso)}
                title={t(
                  'Schedule with recurrence & reminder',
                  'Запланировать с повтором и напоминанием',
                  'Запланувати з повтором та нагадуванням'
                )}
                aria-label={t(
                  'Schedule with recurrence & reminder',
                  'Запланировать с повтором и напоминанием',
                  'Запланувати з повтором та нагадуванням'
                )}
                className="w-8 h-8 rounded-xl bento-inner flex items-center justify-center text-muted hover:text-ink"
              >
                <Bell className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Inline Quick Add for Selected Date */}
          <form
            onSubmit={(e) => void handleQuickAddSelectedDay(e)}
            autoComplete="off"
            className="bento-inner search-shell p-2.5 space-y-2 shrink-0"
          >
            <div className="flex items-center gap-2">
              <Plus className="w-3.5 h-3.5 text-accent-ink shrink-0" />
              <input
                type="text"
                value={quickTitle}
                disabled={quickSaving}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder={t(
                  'Add task to selected day…',
                  'Добавить задачу на этот день…',
                  'Додати завдання на цей день…'
                )}
                aria-label={t('Add task to selected day', 'Добавить задачу на этот день', 'Додати завдання на цей день')}
                className="flex-1 min-w-0 bg-transparent text-xs text-ink placeholder:text-muted outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-line/60">
              <SoftTimeSelect
                variant="compact"
                fullWidth={false}
                value={quickTime}
                onChange={setQuickTime}
                ariaLabel={t('Task time', 'Время задачи', 'Час завдання')}
                emptyLabel={t('No time', 'Без времени', 'Без часу')}
              />
              <button
                type="submit"
                disabled={!quickTitle.trim() || quickSaving}
                className="px-2.5 py-1 rounded-lg bg-ink text-canvas text-[11px] font-medium hover:opacity-90 disabled:opacity-40"
              >
                {quickSaving ? '…' : t('Add', 'Добавить', 'Додати')}
              </button>
            </div>
          </form>

          {/* Selected Day Task List */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-line pr-0.5">
            {selectedDayTasks.length === 0 ? (
              <div className="py-10 px-3 text-center space-y-2">
                <p className="text-xs text-muted">
                  {t(
                    'No tasks or reminders on this date.',
                    'На эту дату нет задач и напоминаний.',
                    'На цю дату немає завдань і нагадувань.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => openScheduleModalFor(selectedDateIso)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bento-inner text-xs font-medium text-ink"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('Add recurring / reminder', 'Добавить с напоминанием', 'Додати з нагадуванням')}
                </button>
              </div>
            ) : (
              selectedDayTasks.map((tk, idx) => {
                const isDone = tk.status === 'done';
                return (
                  <div
                    key={`${tk.id}-${idx}`}
                    className="bento-row px-2 py-2.5 flex items-start justify-between gap-2.5"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {!tk.isVirtualOccurrence ? (
                        <button
                          type="button"
                          onClick={() => void handleToggleTaskDone(tk)}
                          aria-label={t('Toggle task', 'Переключить статус', 'Перемкнути статус')}
                          aria-pressed={isDone}
                          className={`mt-0.5 w-[18px] h-[18px] rounded-[6px] border flex items-center justify-center shrink-0 transition-colors ${
                            isDone
                              ? 'bg-ink border-ink text-canvas'
                              : 'border-line bg-card/60 hover:border-accent-ink'
                          }`}
                        >
                          {isDone && <Check className="w-3 h-3" strokeWidth={2.75} />}
                        </button>
                      ) : (
                        <span
                          className="mt-0.5 w-[18px] h-[18px] rounded-[6px] bg-info/12 text-info flex items-center justify-center shrink-0"
                          title={t('Recurring occurrence', 'Повторяющееся событие', 'Повторювана подія')}
                        >
                          <Repeat className="w-3 h-3" />
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          if (!tk.isVirtualOccurrence) setEditingTask(tk);
                        }}
                        className="flex-1 min-w-0 text-left space-y-1"
                      >
                        <div
                          className={`text-[13px] font-medium leading-snug break-words ${
                            isDone ? 'line-through text-muted' : 'text-ink'
                          }`}
                        >
                          {tk.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          <span
                            className={`px-1.5 py-0.5 rounded-md border font-medium ${priorityBadge(tk.priority)}`}
                          >
                            {priorityLabel(tk.priority)}
                          </span>
                          {tk.scheduled_time && (
                            <span className="inline-flex items-center gap-0.5 text-muted tabular-nums">
                              <Clock className="w-3 h-3" />
                              {tk.scheduled_time}
                            </span>
                          )}
                          {tk.recurrence_rule !== 'none' && (
                            <span className="inline-flex items-center gap-0.5 text-info">
                              <Repeat className="w-3 h-3" />
                              {RECURRENCE_LABELS[tk.recurrence_rule]}
                            </span>
                          )}
                          {tk.reminders.length > 0 && (
                            <Bell className="w-3 h-3 text-info shrink-0" />
                          )}
                        </div>
                      </button>
                    </div>

                    {!tk.isVirtualOccurrence && (
                      <button
                        type="button"
                        onClick={() => setDeleteTaskTarget(tk)}
                        className="p-1.5 rounded-lg text-faint hover:text-danger hover:bg-danger/10 transition-colors shrink-0"
                        title={t('Delete task', 'Удалить задачу', 'Видалити завдання')}
                        aria-label={t('Delete task', 'Удалить задачу', 'Видалити завдання')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </BentoCard>
      </div>

      {/* CREATE SCHEDULED TASK MODAL */}
      <SoftModal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={t(
          'Schedule Task / Reminder',
          'Запланировать задачу / напоминание',
          'Запланувати завдання / нагадування'
        )}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-muted mb-1">{t('Title', 'Название', 'Назва')}</label>
              <input
                type="text"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder={t(
                  'e.g. Renew car insurance',
                  'Например: Оплата страховки авто',
                  'Наприклад: Оплата страховки авто'
                )}
                className="w-full h-10 rounded-xl border border-line bg-inset px-3 text-sm outline-none focus:border-accent-ink/60"
                autoFocus
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-muted mb-1">{t('Date', 'Дата', 'Дата')}</label>
                <input
                  type="date"
                  required
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  className="w-full h-10 rounded-xl border border-line bg-inset px-3 text-xs outline-none focus:border-accent-ink/60"
                />
              </div>
              <div>
                <label className="block text-xs text-muted mb-1">{t('Time', 'Время', 'Час')}</label>
                <input
                  type="time"
                  value={formTime}
                  onChange={(e) => setFormTime(e.target.value)}
                  className="w-full h-10 rounded-xl border border-line bg-inset px-3 text-xs outline-none focus:border-accent-ink/60"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-muted mb-1">
                  {t('Repeat', 'Повторение', 'Повторення')}
                </label>
                <SoftSelect<RecurrenceRule>
                  value={formRecurrence}
                  onChange={(val) => setFormRecurrence(val)}
                  ariaLabel={t('Repeat', 'Повторение', 'Повторення')}
                  options={(Object.entries(RECURRENCE_LABELS) as [RecurrenceRule, string][]).map(
                    ([k, v]) => ({ value: k, label: v })
                  )}
                />
              </div>
              <div>
                <label className="block text-xs text-muted mb-1">
                  {t('Priority', 'Приоритет', 'Пріоритет')}
                </label>
                <SoftSelect<TaskPriority>
                  value={formPriority}
                  onChange={(val) => setFormPriority(val)}
                  ariaLabel={t('Priority', 'Приоритет', 'Пріоритет')}
                  options={[
                    { value: 'low', label: t('Low', 'Низкий', 'Низький'), dotColor: '#9CA3AF' },
                    { value: 'medium', label: t('Medium', 'Средний', 'Середній'), dotColor: '#7CBE8E' },
                    { value: 'high', label: t('High', 'Высокий', 'Високий'), dotColor: '#D6983C' },
                    { value: 'urgent', label: t('Urgent', 'Срочно', 'Терміново'), dotColor: '#E27C66' },
                  ]}
                />
              </div>
            </div>

            {formRecurrence !== 'none' && (
              <div>
                <label className="block text-xs text-muted mb-1">
                  {t(
                    'Repeat until (optional)',
                    'Повторять до (опционально)',
                    'Повторювати до (необов’язково)'
                  )}
                </label>
                <input
                  type="date"
                  value={formRecurrenceEnd}
                  onChange={(e) => setFormRecurrenceEnd(e.target.value)}
                  className="w-full h-10 rounded-xl border border-line bg-inset px-3 text-xs outline-none focus:border-accent-ink/60"
                />
              </div>
            )}

            {/* Reminder config */}
            <div className="rounded-xl border border-line bg-inset/50 p-3 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableReminder}
                  onChange={(e) => setEnableReminder(e.target.checked)}
                  className="rounded accent-[rgb(var(--accent-ink))]"
                />
                {t(
                  'Windows reminder before event',
                  'Windows-напоминание до события',
                  'Windows-нагадування до події'
                )}
              </label>

              {enableReminder && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted">{t('Before', 'За', 'За')}</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={offsetValue}
                    onChange={(e) => setOffsetValue(Number(e.target.value))}
                    className="w-20 h-7 rounded-lg border border-line bg-card px-2 text-xs outline-none"
                  />
                  <SoftSelect<ReminderOffsetUnit>
                    variant="compact"
                    value={offsetUnit}
                    onChange={(val) => setOffsetUnit(val)}
                    ariaLabel={t(
                      'Reminder time unit',
                      'Единица времени напоминания',
                      'Одиниця часу нагадування'
                    )}
                    menuMinWidth={120}
                    options={[
                      { value: 'minutes', label: t('minutes', 'минут', 'хвилин') },
                      { value: 'hours', label: t('hours', 'часов', 'годин') },
                      { value: 'days', label: t('days', 'дней', 'днів') },
                    ]}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowModal(false)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-ink hover:opacity-90 text-canvas text-xs font-semibold"
            >
              {t('Save', 'Сохранить', 'Зберегти')}
            </button>
          </div>
        </form>
      </SoftModal>

      {/* DELETE TASK CONFIRM */}
      <SoftModal
        open={deleteTaskTarget !== null}
        onClose={() => setDeleteTaskTarget(null)}
        title={t('Delete task?', 'Удалить задачу?', 'Видалити завдання?')}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted">{deleteTaskTarget?.title}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTaskTarget(null)}
              className="px-3.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDeleteTask()}
              className="px-3.5 py-1.5 rounded-xl bg-danger text-white text-xs font-medium hover:opacity-90"
            >
              {t('Delete', 'Удалить', 'Видалити')}
            </button>
          </div>
        </div>
      </SoftModal>

      <TaskDetailsSheet
        task={editingTask}
        allTags={allTags}
        open={editingTask !== null}
        onClose={() => setEditingTask(null)}
        onSaved={() => {
          void loadTasks();
          bumpRevision();
        }}
        onTagsChanged={setAllTags}
        onDelete={(tk) => setDeleteTaskTarget(tk)}
      />
    </div>
  );
};
