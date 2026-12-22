import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addMonths,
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
  subMonths,
  subWeeks,
  addWeeks,
} from 'date-fns';
import { Bell, BellRing, Check, ChevronLeft, ChevronRight, Plus, Repeat, Trash2 } from 'lucide-react';
import { getDateFnsLocale, tr } from '../../app/i18n';
import { usePreferences } from '../../app/LifeOSContext';
import { SoftModal } from '../../components/ui/SoftModal';
import { SoftSelect } from '../../components/ui/SoftSelect';
import { tagRepository, taskRepository } from '../../repositories/TaskRepository';
import { taskService } from '../../services/TaskService';
import { RecurrenceRule, ReminderOffsetUnit, Tag, TaskPriority, TaskWithDetails } from '../../types/tasks';
import { TaskDetailsSheet } from '../journal/components/TaskDetailsSheet';

type CalendarView = 'month' | 'week' | 'year';

export const CalendarPage: React.FC = () => {
  const { locale } = usePreferences();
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
  const [tasks, setTasks] = useState<TaskWithDetails[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [notifStatus, setNotifStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<TaskWithDetails | null>(null);
  const [dayOverflowIso, setDayOverflowIso] = useState<string | null>(null);
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<TaskWithDetails | null>(null);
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
      const startStr = format(dateRange.start, 'yyyy-MM-dd');
      const endStr = format(dateRange.end, 'yyyy-MM-dd');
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
  }, [dateRange]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskWithDetails[]>();
    for (const tk of tasks) {
      const list = map.get(tk.scheduled_date) ?? [];
      list.push(tk);
      map.set(tk.scheduled_date, list);
    }
    return map;
  }, [tasks]);

  const handleToggleTaskDone = async (tk: TaskWithDetails) => {
    if (tk.isVirtualOccurrence) return;
    try {
      await taskRepository.updateStatus(tk.id, tk.status === 'done' ? 'todo' : 'done');
      await loadTasks();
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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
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
        : `${t('Year ahead plan', 'План на год вперед', 'План на рік вперед')} (${format(dateRange.start, 'MMM yyyy', { locale: dfLocale })} — ${format(dateRange.end, 'MMM yyyy', { locale: dfLocale })})`;

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2 text-xs text-danger"
        >
          {errorMsg}
        </div>
      )}
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight capitalize">{titleLabel}</h2>
          <p className="text-sm text-muted mt-0.5">
            {t(
              'Long-term planning, recurring tasks and background Windows reminders',
              'Долгосрочное планирование, повторяющиеся задачи и фоновые Windows-напоминания',
              'Довгострокове планування, повторювані завдання та фонові Windows-нагадування'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-line p-0.5 bg-inset">
            {(
              [
                ['month', t('Month', 'Месяц', 'Місяць')],
                ['week', t('Week', 'Неделя', 'Тиждень')],
                ['year', t('Year ahead', 'На год вперед', 'На рік вперед')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setView(id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  view === id ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center rounded-lg border border-line p-0.5">
            <button onClick={handlePrev} className="p-1.5 hover:bg-inset rounded">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => setAnchorDate(new Date())}
              className="px-2.5 py-1 text-xs font-medium hover:bg-inset rounded"
            >
              {t('Today', 'Сегодня', 'Сьогодні')}
            </button>
            <button onClick={handleNext} className="p-1.5 hover:bg-inset rounded">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={() => void handleTestNotification()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-line text-xs font-medium hover:bg-inset"
            title={t(
              'Send test Windows notification',
              'Отправить тестовое уведомление Windows',
              'Надіслати тестове сповіщення Windows'
            )}
          >
            <BellRing className="w-3.5 h-3.5 text-info" />
            {t('Test alert', 'Тест уведомления', 'Тест сповіщення')}
          </button>

          <button
            onClick={() => {
              setFormDate(format(anchorDate, 'yyyy-MM-dd'));
              setShowModal(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-ink hover:opacity-90 text-canvas text-xs font-medium"
          >
            <Plus className="w-4 h-4" />
            {t('Schedule', 'Запланировать', 'Запланувати')}
          </button>
        </div>
      </div>

      {notifStatus && (
        <div className="px-4 py-2.5 rounded-lg bg-info/10 border border-info/40 text-info text-xs font-medium">
          {notifStatus}
        </div>
      )}

      {/* MONTH VIEW */}
      {view === 'month' && (
        <div className="rounded-xl border border-line overflow-hidden">
          <div className="grid grid-cols-7 border-b border-line bg-inset">
            {WEEKDAYS.map((wd) => (
              <div
                key={wd}
                className="py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-muted"
              >
                {wd}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-line">
            {days.map((day) => {
              const iso = format(day, 'yyyy-MM-dd');
              const dayTasks = tasksByDate.get(iso) ?? [];
              const inMonth = isSameMonth(day, anchorDate);
              const today = isToday(day);
              return (
                <div
                  key={iso}
                  onClick={() => {
                    setFormDate(iso);
                    setShowModal(true);
                  }}
                  className={`min-h-[108px] p-2 cursor-pointer transition-colors hover:bg-inset ${
                    !inMonth ? 'bg-inset text-muted' : ''
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span
                      className={`text-xs font-medium w-6 h-6 flex items-center justify-center rounded-full ${
                        today ? 'bg-ink text-canvas' : ''
                      }`}
                    >
                      {format(day, 'd')}
                    </span>
                    {dayTasks.length > 0 && <span className="text-[10px] text-muted">{dayTasks.length}</span>}
                  </div>
                  <div className="space-y-1">
                    {dayTasks.slice(0, 3).map((tk, idx) => (
                      <div
                        key={`${tk.id}-${idx}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!tk.isVirtualOccurrence) setEditingTask(tk);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[11px] truncate flex items-center gap-1 cursor-pointer hover:opacity-85 ${
                          tk.status === 'done'
                            ? 'bg-inset text-muted line-through'
                            : tk.recurrence_rule !== 'none'
                              ? 'bg-info/10 text-info'
                              : 'bg-accent/25 text-accent-ink'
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
                          setDayOverflowIso(iso);
                        }}
                        className="text-[10px] text-accent-ink hover:underline pl-1"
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
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {days.map((day) => {
            const iso = format(day, 'yyyy-MM-dd');
            const dayTasks = tasksByDate.get(iso) ?? [];
            const today = isToday(day);
            return (
              <div
                key={iso}
                className={`rounded-xl border p-3 min-h-[260px] flex flex-col gap-2 ${
                  today ? 'border-info/40 bg-info/10' : 'border-line bg-card'
                }`}
              >
                <div className="flex items-center justify-between pb-2 border-b border-line">
                  <div>
                    <div className="text-[11px] uppercase text-muted">
                      {format(day, 'EEEEEE', { locale: dfLocale })}
                    </div>
                    <div className="text-sm font-semibold">{format(day, 'd MMM', { locale: dfLocale })}</div>
                  </div>
                  <button
                    onClick={() => {
                      setFormDate(iso);
                      setShowModal(true);
                    }}
                    className="p-1 rounded hover:bg-inset text-muted hover:text-info"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5 flex-1">
                  {dayTasks.map((tk, idx) => (
                    <div
                      key={`${tk.id}-${idx}`}
                      onClick={() => {
                        if (!tk.isVirtualOccurrence) setEditingTask(tk);
                      }}
                      className={`rounded-lg border border-line bg-card p-2 text-xs space-y-1 transition-colors ${
                        !tk.isVirtualOccurrence ? 'cursor-pointer hover:border-accent/60' : ''
                      }`}
                    >
                      <div className="flex items-start gap-2">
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
                          className={`font-medium leading-snug ${tk.status === 'done' ? 'line-through text-muted' : ''}`}
                        >
                          {tk.title}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-[10.5px] text-muted">
                        {tk.scheduled_time && <span>{tk.scheduled_time}</span>}
                        {tk.recurrence_rule !== 'none' && (
                          <span className="inline-flex items-center gap-0.5 text-info">
                            <Repeat className="w-3 h-3" />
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
        <div className="space-y-4">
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
                <div className="px-4 py-2.5 bg-inset border-b border-line flex items-center justify-between">
                  <span className="text-sm font-semibold capitalize">
                    {format(parseISO(`${ym}-01`), 'LLLL yyyy', { locale: dfLocale })}
                  </span>
                  <span className="text-xs text-muted">
                    {monthTasks.length} {t('events', 'событий', 'подій')}
                  </span>
                </div>
                <div className="divide-y divide-line">
                  {monthTasks.map((tk, idx) => (
                    <div
                      key={`${tk.id}-${idx}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xs font-mono text-muted w-24 shrink-0">
                          {format(parseISO(tk.scheduled_date), 'd MMM, EEE', { locale: dfLocale })}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!tk.isVirtualOccurrence) setEditingTask(tk);
                          }}
                          className={`font-medium truncate text-left hover:underline ${tk.status === 'done' ? 'line-through text-muted' : ''}`}
                        >
                          {tk.title}
                        </button>
                        {tk.recurrence_rule !== 'none' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-info/10 text-info shrink-0">
                            <Repeat className="w-3 h-3" />
                            {RECURRENCE_LABELS[tk.recurrence_rule]}
                          </span>
                        )}
                        {tk.reminders.length > 0 && <Bell className="w-3.5 h-3.5 text-info shrink-0" />}
                      </div>
                      {!tk.isVirtualOccurrence && (
                        <button
                          type="button"
                          onClick={() => setDeleteTaskTarget(tk)}
                          className="p-1 text-muted hover:text-danger"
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

      {/* DAY OVERFLOW MODAL */}
      <SoftModal
        open={dayOverflowIso !== null}
        onClose={() => setDayOverflowIso(null)}
        title={dayOverflowIso ? format(parseISO(dayOverflowIso), 'd MMMM yyyy', { locale: dfLocale }) : ''}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-2.5">
          {(dayOverflowIso ? (tasksByDate.get(dayOverflowIso) ?? []) : []).map((tk, idx) => (
            <div
              key={`${tk.id}-${idx}`}
              className="flex items-center gap-2.5 rounded-xl bg-inset border border-line px-3 py-2 text-xs"
            >
              {!tk.isVirtualOccurrence && (
                <button
                  type="button"
                  onClick={() => void handleToggleTaskDone(tk)}
                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                    tk.status === 'done' ? 'bg-ink border-ink text-canvas' : 'border-line'
                  }`}
                >
                  {tk.status === 'done' && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDayOverflowIso(null);
                  if (!tk.isVirtualOccurrence) setEditingTask(tk);
                }}
                className={`flex-1 min-w-0 text-left truncate hover:underline ${tk.status === 'done' ? 'line-through text-muted' : 'text-ink'}`}
              >
                {tk.title}
              </button>
              {tk.scheduled_time && (
                <span className="text-[10.5px] text-muted tabular-nums">{tk.scheduled_time}</span>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              if (dayOverflowIso) setFormDate(dayOverflowIso);
              setDayOverflowIso(null);
              setShowModal(true);
            }}
            className="w-full mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('Add task', 'Добавить задачу', 'Додати завдання')}
          </button>
        </div>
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
        onSaved={() => void loadTasks()}
        onTagsChanged={setAllTags}
        onDelete={(tk) => setDeleteTaskTarget(tk)}
      />
    </div>
  );
};
