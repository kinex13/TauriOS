import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, subDays } from 'date-fns';
import { motion } from 'framer-motion';
import { ArrowUpRight, ChevronRight, FileText, ListChecks, PiggyBank, Plus, Wallet } from 'lucide-react';
import { GlobalSearch } from '../../app/components/GlobalSearch';
import { getDateFnsLocale, getIntlLocale, tr } from '../../app/i18n';
import { useIntegrations, usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { WidgetErrorBoundary } from '../../app/ScreenErrorBoundary';
import { BentoCard, CardHeader } from '../../components/bento/BentoCard';
import { CrispAreaChart, CrispAreaPoint } from '../../components/charts/CrispAreaChart';
import { accountRepository } from '../../repositories/AccountRepository';
import { noteRepository } from '../../repositories/NoteRepository';
import { taskRepository } from '../../repositories/TaskRepository';
import { analyticsService } from '../../services/AnalyticsService';
import { currencyService } from '../../services/CurrencyService';
import { MessengerMessage } from '../../services/messaging/MessengerSyncService';
import { MonthlySummary } from '../../types/analytics';
import { AccountWithBalance } from '../../types/finance';
import { NoteItem } from '../../types/notes';
import { TaskPriority, TaskWithDetails } from '../../types/tasks';
import { NotificationsCard } from './components/NotificationsCard';
import { Period, PeriodSelect, QuickActionRow, RadialDial, UsageRow } from './components/OverviewPrimitives';
import { TaskComposerDialog } from './components/TaskComposerDialog';
import { TodayTasksCard } from './components/TodayTasksCard';

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  urgent: 'rgb(var(--danger))',
  high: 'rgb(var(--warn))',
  medium: 'rgb(var(--info))',
  low: 'rgb(var(--accent))',
};

export const OverviewBentoPage: React.FC = () => {
  const { locale, displayCurrency, fxRates } = usePreferences();
  const { markMessageRead } = useIntegrations();
  const { navigate, revision, bumpRevision, setActiveNoteId, openQuickExpense, openNewNote } = useWorkspace();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);
  const dfLocale = getDateFnsLocale(locale);
  const fmtMoney = useCallback(
    (n: number, digits = 2) =>
      n.toLocaleString(intlLoc, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    [intlLoc]
  );

  const [tasks, setTasks] = useState<TaskWithDetails[]>([]);
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [period, setPeriod] = useState<Period>('7d');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const loadVersion = useRef(0);

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const currentMonth = format(new Date(), 'yyyy-MM');

  const loadAll = useCallback(async () => {
    const version = ++loadVersion.current;
    setError(null);
    try {
      const start = format(subDays(new Date(), 27), 'yyyy-MM-dd');
      const [taskList, accs, noteList, monthly] = await Promise.all([
        taskRepository.findByDateRange(start, todayStr),
        accountRepository.findAllWithBalances(),
        noteRepository.findAll(),
        analyticsService.getMonthlySummary(currentMonth, displayCurrency, locale),
      ]);
      if (version !== loadVersion.current) return;
      setTasks(taskList);
      setAccounts(accs);
      setNotes(noteList);
      setSummary(monthly);
    } catch (cause) {
      if (version === loadVersion.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : t(
                'Could not load your overview.',
                'Не удалось загрузить обзор.',
                'Не вдалося завантажити огляд.'
              )
        );
      }
    }
  }, [todayStr, currentMonth, displayCurrency, locale, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, revision, fxRates]);

  const days = period === '7d' ? 7 : 28;
  const periodStart = format(subDays(new Date(), days - 1), 'yyyy-MM-dd');
  const periodTasks = useMemo(
    () => tasks.filter((x) => x.scheduled_date >= periodStart && x.scheduled_date <= todayStr),
    [tasks, periodStart, todayStr]
  );
  const todayTasks = useMemo(() => tasks.filter((x) => x.scheduled_date === todayStr), [tasks, todayStr]);

  const counts = useMemo(() => {
    const c = { done: 0, in_progress: 0, deferred: 0, todo: 0 };
    periodTasks.forEach((x) => {
      if (x.status === 'done') c.done += 1;
      else if (x.status === 'in_progress') c.in_progress += 1;
      else if (x.status === 'deferred') c.deferred += 1;
      else c.todo += 1;
    });
    return c;
  }, [periodTasks]);
  const totalPeriod = periodTasks.length;
  const completionRate = totalPeriod ? Math.round((counts.done / totalPeriod) * 100) : 0;

  const balance = useMemo(
    () =>
      accounts.reduce(
        (s, a) => s + currencyService.convert(a.current_balance, a.currency, displayCurrency),
        0
      ),
    [accounts, displayCurrency, fxRates]
  );

  const chartSeries = useMemo(() => {
    const rawBuckets: { label: string; tooltipLabel: string; done: number; total: number }[] = [];
    if (period === '7d') {
      for (let i = 6; i >= 0; i--) {
        const d = subDays(new Date(), i);
        const iso = format(d, 'yyyy-MM-dd');
        const list = tasks.filter((x) => x.scheduled_date === iso);
        const done = list.filter((x) => x.status === 'done').length;
        const total = list.length;
        const bucketRate = total ? Math.round((done / total) * 100) : 0;
        const dateLabel = format(d, 'dd MMM', { locale: dfLocale });
        rawBuckets.push({
          label: format(d, 'EEE', { locale: dfLocale }),
          tooltipLabel: `${dateLabel} · ${done}/${total} (${bucketRate}%)`,
          done,
          total,
        });
      }
    } else {
      for (let w = 3; w >= 0; w--) {
        const end = subDays(new Date(), w * 7);
        const start = subDays(end, 6);
        const s = format(start, 'yyyy-MM-dd');
        const e = format(end, 'yyyy-MM-dd');
        const list = tasks.filter((x) => x.scheduled_date >= s && x.scheduled_date <= e);
        const done = list.filter((x) => x.status === 'done').length;
        const total = list.length;
        const bucketRate = total ? Math.round((done / total) * 100) : 0;
        const dateLabel = `${format(start, 'dd MMM', { locale: dfLocale })} – ${format(end, 'dd MMM', { locale: dfLocale })}`;
        rawBuckets.push({
          label: `${format(start, 'd')}–${format(end, 'd MMM', { locale: dfLocale })}`,
          tooltipLabel: `${dateLabel} · ${done}/${total} (${bucketRate}%)`,
          done,
          total,
        });
      }
    }

    const completedPoints: CrispAreaPoint[] = [];
    const plannedPoints: CrispAreaPoint[] = [];

    for (const b of rawBuckets) {
      completedPoints.push({ label: b.label, tooltipLabel: b.tooltipLabel, value: b.done });
      plannedPoints.push({ label: b.label, tooltipLabel: b.tooltipLabel, value: b.total });
    }

    return { completedPoints, plannedPoints };
  }, [tasks, period, dfLocale]);

  const distribution = useMemo(() => {
    const map = new Map<string, { name: string; color: string; count: number }>();
    periodTasks.forEach((task) => {
      task.tags.forEach((tag) => {
        const cur = map.get(tag.id) ?? { name: tag.name, color: tag.color, count: 0 };
        cur.count += 1;
        map.set(tag.id, cur);
      });
    });
    let rows = Array.from(map.values()).sort((a, b) => b.count - a.count);
    if (rows.length === 0) {
      const pri: Record<TaskPriority, string> = {
        urgent: t('Urgent', 'Срочно', 'Терміново'),
        high: t('High', 'Высокий', 'Високий'),
        medium: t('Medium', 'Средний', 'Середній'),
        low: t('Low', 'Низкий', 'Низький'),
      };
      rows = (Object.keys(pri) as TaskPriority[]).map((p) => ({
        name: pri[p],
        color: PRIORITY_COLORS[p],
        count: periodTasks.filter((x) => x.priority === p).length,
      }));
    }
    const top = rows.slice(0, 4);
    const rest = rows.slice(4).reduce((s, r) => s + r.count, 0);
    if (rest > 0) top.push({ name: t('Others', 'Другое', 'Інше'), color: 'rgb(var(--muted))', count: rest });
    const max = Math.max(1, ...top.map((r) => r.count));
    return top.map((r) => ({ ...r, pct: (r.count / max) * 100 }));
  }, [periodTasks, t]);

  const budget = useMemo(() => {
    const limits = (summary?.budgetProgress ?? []).filter((b) => b.monthlyLimit);
    const limit = summary?.overallBudgetLimit ?? 0;
    const spent = summary?.totalExpense ?? 0;
    const pct =
      summary?.overallBudgetUsagePercent !== null && summary?.overallBudgetUsagePercent !== undefined
        ? Math.round(summary.overallBudgetUsagePercent)
        : 0;
    const categoryAttention = limits.filter(
      (b) => b.limitStatus === 'warning' || b.limitStatus === 'exceeded'
    );
    const overallExceeded = summary?.overallBudgetStatus === 'exceeded' || pct >= 100;
    const overallWarning = summary?.overallBudgetStatus === 'warning' || (pct >= 85 && !overallExceeded);
    const dialTone: 'default' | 'warn' | 'danger' =
      limit <= 0 ? 'default' : overallExceeded ? 'danger' : overallWarning ? 'warn' : 'default';
    return {
      limit,
      spent,
      pct,
      dialTone,
      hasAttention: overallExceeded || overallWarning || categoryAttention.length > 0,
    };
  }, [summary]);

  const todayDone = todayTasks.filter((x) => x.status === 'done').length;
  const todayPct = todayTasks.length ? Math.round((todayDone / todayTasks.length) * 100) : 0;
  const overdue = tasks.filter(
    (x) => x.scheduled_date < todayStr && (x.status === 'todo' || x.status === 'in_progress')
  ).length;
  const reminders = todayTasks.reduce((s, x) => s + x.reminders.filter((r) => !r.is_triggered).length, 0);
  const weekCutoff = format(subDays(new Date(), 6), 'yyyy-MM-dd');
  const notesThisWeek = notes.filter((n) => {
    const dt = new Date(n.updated_at);
    return !Number.isNaN(dt.getTime()) && format(dt, 'yyyy-MM-dd') >= weekCutoff;
  }).length;
  const notesWeekPct = notes.length ? Math.round((notesThisWeek / notes.length) * 100) : 0;

  const modules = useMemo(
    () => [
      {
        key: 'tasks',
        name: t('Daily Tasks', 'Задачи дня', 'Завдання дня'),
        sub: overdue
          ? t(`${overdue} overdue`, `${overdue} просрочено`, `${overdue} прострочено`)
          : t('Plan for today', 'План на сегодня', 'План на сьогодні'),
        ok: overdue === 0,
        pct: todayPct,
        go: () => navigate('tasks'),
      },
      {
        key: 'budget',
        name: t('Monthly Budget', 'Бюджет месяца', 'Бюджет місяця'),
        sub: budget.limit
          ? `${fmtMoney(budget.spent, 0)} / ${fmtMoney(budget.limit, 0)} ${displayCurrency}`
          : t('No limits set yet', 'Лимиты не заданы', 'Ліміти не задано'),
        ok: !budget.hasAttention,
        pct: budget.limit > 0 ? budget.pct : 0,
        go: () => navigate(budget.limit > 0 ? 'analytics' : 'settings'),
      },
      {
        key: 'reminders',
        name: t('Reminders', 'Напоминания', 'Нагадування'),
        sub: t(`${reminders} pending today`, `${reminders} на сегодня`, `${reminders} на сьогодні`),
        ok: true,
        pct: todayTasks.length
          ? Math.round((todayTasks.filter((x) => x.reminders.length > 0).length / todayTasks.length) * 100)
          : 0,
        go: () => navigate('tasks'),
      },
      {
        key: 'notes',
        name: t('Notes', 'Заметки', 'Нотатки'),
        sub: t(
          `${notesThisWeek} updated this week`,
          `${notesThisWeek} обновлено за неделю`,
          `${notesThisWeek} оновлено за тиждень`
        ),
        ok: true,
        pct: notesWeekPct,
        go: () => navigate('notes'),
      },
    ],
    [
      t,
      overdue,
      todayPct,
      navigate,
      budget,
      fmtMoney,
      displayCurrency,
      reminders,
      todayTasks,
      notesThisWeek,
      notesWeekPct,
    ]
  );

  const segments = useMemo(
    () => [
      { key: 'done', label: t('Done', 'Готово', 'Готово'), count: counts.done, color: 'rgb(var(--accent))' },
      {
        key: 'in_progress',
        label: t('In progress', 'В процессе', 'В процесі'),
        count: counts.in_progress,
        color: 'rgb(var(--info))',
      },
      {
        key: 'deferred',
        label: t('Deferred', 'Перенесено', 'Перенесено'),
        count: counts.deferred,
        color: 'rgb(var(--danger))',
      },
      {
        key: 'todo',
        label: t('To do', 'К выполнению', 'До виконання'),
        count: counts.todo,
        color: 'rgb(var(--faint))',
      },
    ],
    [t, counts]
  );

  const toggleTask = useCallback(
    async (task: TaskWithDetails) => {
      if (busy) return;
      setBusy(true);
      try {
        await taskRepository.updateStatus(task.id, task.status === 'done' ? 'todo' : 'done');
        await loadAll();
        bumpRevision();
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : t('Could not update the task.', 'Не удалось обновить задачу.', 'Не вдалося оновити завдання.')
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, loadAll, bumpRevision, t]
  );

  const createTask = useCallback(
    async (title: string, priority: TaskPriority, time: string) => {
      await taskRepository.create({
        title,
        priority,
        scheduled_date: todayStr,
        scheduled_time: time || null,
      });
      await loadAll();
      bumpRevision();
    },
    [todayStr, loadAll, bumpRevision]
  );

  const quickAddTodayTask = useCallback(
    async (title: string) => {
      await taskRepository.create({
        title,
        priority: 'medium',
        scheduled_date: todayStr,
        scheduled_time: null,
      });
      await loadAll();
      bumpRevision();
    },
    [todayStr, loadAll, bumpRevision]
  );

  const createTaskFromMessage = useCallback(
    async (msg: MessengerMessage) => {
      if (busy) return;
      setBusy(true);
      try {
        const prefix = msg.subject ? `${msg.subject}: ` : '';
        const rawTitle = `${msg.sender} — ${prefix}${msg.text}`.replace(/\s+/g, ' ').trim();
        const title = rawTitle.length > 110 ? `${rawTitle.slice(0, 107)}…` : rawTitle;
        await taskRepository.create({
          title,
          priority: 'medium',
          scheduled_date: todayStr,
          scheduled_time: null,
        });
        markMessageRead(msg.id);
        await loadAll();
        bumpRevision();
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : t('Could not create task.', 'Не удалось создать задачу.', 'Не вдалося створити завдання.')
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, todayStr, markMessageRead, loadAll, bumpRevision, t]
  );

  if (error && !summary) {
    return (
      <BentoCard className="p-6 text-sm text-muted">
        <p role="alert" className="text-danger">
          {error}
        </p>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="mt-3 text-accent-ink underline-offset-4 hover:underline"
        >
          {t('Retry', 'Повторить', 'Повторити')}
        </button>
      </BentoCard>
    );
  }

  const meterItems = [
    {
      key: 'tasks',
      icon: ListChecks,
      title: t('Daily Tasks', 'Задачи дня', 'Завдання дня'),
      dotColor: overdue === 0 ? 'rgb(var(--accent-ink))' : 'rgb(var(--warn))',
      caption: `${todayDone} / ${todayTasks.length} · ${
        overdue > 0
          ? t(`${overdue} overdue`, `${overdue} просрочено`, `${overdue} прострочено`)
          : t('Plan for today', 'План на сегодня', 'План на сьогодні')
      }`,
      pct: todayPct,
      dialTone: 'default' as const,
      onClick: () => navigate('tasks'),
    },
    {
      key: 'budget',
      icon: Wallet,
      title: t('Monthly Budget', 'Бюджет месяца', 'Бюджет місяця'),
      dotColor:
        budget.dialTone === 'danger'
          ? 'rgb(var(--danger))'
          : budget.dialTone === 'warn'
            ? 'rgb(var(--warn))'
            : 'rgb(var(--accent-ink))',
      caption:
        budget.limit > 0
          ? `${fmtMoney(budget.spent, 0)} / ${fmtMoney(budget.limit, 0)} ${displayCurrency}`
          : t('No limits set yet', 'Лимиты не заданы', 'Ліміти не задано'),
      pct: budget.limit > 0 ? budget.pct : null,
      dialTone: budget.dialTone,
      onClick: () => navigate(budget.limit > 0 ? 'analytics' : 'settings'),
    },
    {
      key: 'notes',
      icon: FileText,
      title: t('Notes', 'Заметки', 'Нотатки'),
      dotColor: 'rgb(var(--accent-ink))',
      caption: `${notesThisWeek} / ${notes.length} · ${t('This week', 'За неделю', 'За тиждень')}`,
      pct: notesWeekPct,
      dialTone: 'default' as const,
      onClick: () => navigate('notes'),
    },
  ];

  return (
    <div className="space-y-3">
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2 text-xs text-danger"
        >
          {error}
        </p>
      )}

      {/* ── Exact Screenshot Hero Grid scaled cleanly to ~80% ── */}
      <div className="sky-dashboard">
        <div className="sky-intro">
          <p className="capitalize">{format(new Date(), 'EEEE, d MMMM', { locale: dfLocale })}</p>
          <h1>
            {t('Daily', 'Обзор', 'Огляд')} <br className="hidden min-[961px]:inline" />
            {t('Overview', 'дня', 'дня')}
          </h1>
          <div className="flex items-center gap-2">
            <GlobalSearch variant="inline" />
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              aria-label={t('New task', 'Новая задача', 'Нове завдання')}
              title={t('New task', 'Новая задача', 'Нове завдання')}
              className="sky-add bento-inner flex items-center justify-center text-ink hover:bg-card transition-colors"
            >
              <Plus className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="sky-meters">
          {meterItems.map((m) => {
            const Icon = m.icon;
            return (
              <button key={m.key} type="button" onClick={m.onClick} className="bento-card sky-meter">
                <span className="flex items-center gap-1.5 min-w-0">
                  <Icon className="w-3.5 h-3.5 shrink-0 text-muted" strokeWidth={1.75} />
                  <span className="truncate font-medium">{m.title}</span>
                  <span className="sky-arrow bento-inner flex items-center justify-center text-muted">
                    <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </span>
                </span>
                <span className="sky-caption">
                  <span className="sky-status-dot" style={{ backgroundColor: m.dotColor }} />
                  <span className="truncate tabular-nums">{m.caption}</span>
                </span>
                <RadialDial pct={m.pct} tone={m.dialTone} />
              </button>
            );
          })}
        </div>

        <div className="sky-actions">
          <button
            type="button"
            onClick={() => navigate('banking')}
            className="bento-card sky-balance hover:border-muted/60"
          >
            <span className="truncate">
              {t('Total Balance', 'Общий баланс', 'Загальний баланс')} · {displayCurrency}
            </span>
            <span className="sky-arrow bento-inner flex items-center justify-center text-muted">
              <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
            <strong>{fmtMoney(balance, 2)}</strong>
          </button>

          <BentoCard tone="tasks" className="p-4 flex flex-col gap-2.5">
            <CardHeader title={t('Quick Action', 'Быстрые действия', 'Швидкі дії')} />
            <QuickActionRow
              icon={<Plus className="w-3.5 h-3.5" strokeWidth={1.9} />}
              title={t('Create New Task', 'Новая задача', 'Нове завдання')}
              hint={t("Add to today's plan", 'Добавить в план на сегодня', 'Додати в план на сьогодні')}
              onClick={() => setComposerOpen(true)}
            />
            <QuickActionRow
              icon={<Wallet className="w-3.5 h-3.5" strokeWidth={1.75} />}
              title={t('Add Expense', 'Добавить расход', 'Додати витрату')}
              hint={t('Log spending or income', 'Записать трату или доход', 'Записати витрату чи дохід')}
              onClick={openQuickExpense}
            />
          </BentoCard>
        </div>

        <div className="sky-charts">
          <BentoCard tone="analytics" className="p-4 flex flex-col gap-2.5 min-w-0">
            <CardHeader
              className="flex-wrap gap-y-2"
              title={t('Tasks Activity & Completion', 'Активность и выполнение', 'Активність і виконання')}
              action={
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-muted whitespace-nowrap">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: 'rgb(var(--chart-planned, 255 255 255))',
                        boxShadow: '0 0 0 1px rgb(var(--hairline))',
                      }}
                    />
                    {t('Planned', 'Запланировано', 'Заплановано')}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-muted whitespace-nowrap">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: 'rgb(var(--info))' }}
                    />
                    {t('Completed', 'Выполнено', 'Виконано')}
                  </span>
                  <PeriodSelect value={period} onChange={setPeriod} locale={locale} />
                </div>
              }
            />
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[11px] text-muted">
                  {t('Completed / planned', 'Готово / запланировано', 'Готово / заплановано')}
                </div>
                <div className="text-[26px] leading-tight font-medium text-ink tabular-nums">
                  {counts.done}
                  <span className="text-muted font-normal"> / {totalPeriod}</span>
                </div>
              </div>
              <div className="text-right min-w-0">
                <div className="text-[11px] text-muted">
                  {t('Completion rate', 'Выполнение', 'Виконання')}
                </div>
                <div className="text-[26px] leading-tight font-medium text-ink tabular-nums">
                  {completionRate}%
                </div>
              </div>
            </div>
            <WidgetErrorBoundary>
              <CrispAreaChart
                data={chartSeries.completedPoints}
                height={144}
                tone="info"
                locale={locale}
                seriesLabel={t('Completed', 'Выполнено', 'Виконано')}
                formatValue={(v) => `${Math.round(v)}`}
                formatAxisValue={(v) => `${Math.round(v)}`}
                emptyLabel={t('No activity yet', 'Пока нет активности', 'Поки немає активності')}
                ariaLabel={t(
                  'Tasks planned vs completed and completion rate chart',
                  'График запланированных и выполненных задач и доли выполнения',
                  'Графік запланованих і виконаних завдань та частки виконання'
                )}
                secondarySeries={{
                  data: chartSeries.plannedPoints,
                  label: t('Planned', 'Запланировано', 'Заплановано'),
                  stroke: 'rgb(var(--chart-planned, 255 255 255) / 0.92)',
                  fill: 'rgb(var(--chart-planned, 255 255 255))',
                  formatValue: (v) => `${Math.round(v)}`,
                }}
              />
            </WidgetErrorBoundary>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mt-auto pt-1">
              {segments.map((v) => (
                <span
                  key={v.key}
                  className="inline-flex items-center text-[11px] text-muted tabular-nums truncate"
                >
                  <span className="sky-status-dot" style={{ backgroundColor: v.color }} />
                  {v.count} · {v.label}
                </span>
              ))}
            </div>
          </BentoCard>
        </div>
      </div>

      {/* ── Row 3: Exact bottom cards from screenshot at ~80% scale ── */}
      <div className="grid grid-cols-1 md:grid-cols-6 xl:grid-cols-12 gap-2.5 items-stretch">
        <BentoCard tone="analytics" className="md:col-span-3 xl:col-span-4 p-4 flex flex-col gap-2.5">
          <CardHeader
            title={t('Module Status', 'Статус модулей', 'Статус модулів')}
            action={
              <button
                type="button"
                onClick={() => navigate('analytics')}
                aria-label={t('Open analytics', 'Открыть аналитику', 'Відкрити аналітику')}
                className="w-7 h-7 rounded-full bento-inner flex items-center justify-center text-muted hover:text-ink"
              >
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            }
          />
          <div className="flex flex-col divide-y divide-line/60">
            {modules.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={m.go}
                className="bento-row -mx-1.5 px-1.5 py-2 grid grid-cols-[1fr_auto_auto_auto] items-center gap-2.5 text-left"
              >
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium text-ink truncate">{m.name}</span>
                  <span className="block text-[11px] text-muted truncate tabular-nums">{m.sub}</span>
                </span>
                <span className="inline-flex items-center text-[11px] text-muted whitespace-nowrap">
                  <span
                    className="sky-status-dot"
                    style={{ backgroundColor: m.ok ? 'rgb(var(--accent-ink))' : 'rgb(var(--warn))' }}
                  />
                  {m.ok ? t('On track', 'В норме', 'В нормі') : t('Attention', 'Внимание', 'Увага')}
                </span>
                <span className="text-[12px] font-medium text-ink tabular-nums">{m.pct}%</span>
                <ChevronRight className="w-3.5 h-3.5 text-faint shrink-0" />
              </button>
            ))}
          </div>
        </BentoCard>

        <BentoCard tone="tasks" className="md:col-span-3 xl:col-span-4 p-4 flex flex-col gap-2.5">
          <CardHeader
            title={t('Task Distribution', 'Распределение задач', 'Розподіл завдань')}
            action={<PeriodSelect value={period} onChange={setPeriod} locale={locale} />}
          />
          <div className="flex flex-col gap-2.5 my-auto">
            {distribution.map((row) => (
              <div key={row.name} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <span
                      data-dist-dot=""
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: row.color || 'rgb(var(--info))' }}
                    />
                    <span className="text-ink truncate">{row.name}</span>
                  </span>
                  <span className="text-muted tabular-nums shrink-0">{row.count}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-inset overflow-hidden">
                  <motion.div
                    data-dist-bar=""
                    className="h-full rounded-full"
                    style={{ backgroundColor: row.color || 'rgb(var(--info))' }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(0, Math.min(100, row.pct))}%` }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
              </div>
            ))}
          </div>
        </BentoCard>

        <BentoCard tone="balance" className="md:col-span-6 xl:col-span-4 p-4 flex flex-col gap-2.5">
          <CardHeader title={t('Budget & Focus', 'Бюджет и фокус', 'Бюджет і фокус')} />
          <div className="flex flex-col gap-1.5 my-auto">
            <UsageRow
              icon={<PiggyBank className="w-3.5 h-3.5" strokeWidth={1.75} />}
              label={t('Monthly budget', 'Бюджет месяца', 'Бюджет місяця')}
              value={
                budget.limit > 0
                  ? `${fmtMoney(budget.spent, 0)} / ${fmtMoney(budget.limit, 0)} ${displayCurrency}`
                  : t('Not configured', 'Не задан', 'Не задано')
              }
              pct={budget.limit > 0 ? budget.pct : 0}
              warn={budget.dialTone === 'warn'}
              danger={budget.dialTone === 'danger'}
              onClick={() => navigate(budget.limit > 0 ? 'analytics' : 'settings')}
            />
            <UsageRow
              icon={<ListChecks className="w-3.5 h-3.5" strokeWidth={1.75} />}
              label={t('Daily tasks', 'Задачи дня', 'Завдання дня')}
              value={`${todayDone} / ${todayTasks.length}`}
              pct={todayPct}
              onClick={() => navigate('tasks')}
            />
            <UsageRow
              icon={<FileText className="w-3.5 h-3.5" strokeWidth={1.75} />}
              label={t('Notes updated', 'Обновлено заметок', 'Оновлено нотаток')}
              value={`${notesThisWeek} / ${notes.length}`}
              pct={notesWeekPct}
              onClick={() => navigate('notes')}
            />
          </div>
        </BentoCard>
      </div>

      {/* ── Row 4: Preserved Operational PR #6 Widgets (Today's Tasks, Inbox & Recent Notes) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-stretch">
        <TodayTasksCard
          className="lg:col-span-7"
          todayTasks={todayTasks}
          busy={busy}
          onToggleTask={(task) => void toggleTask(task)}
          onQuickAdd={quickAddTodayTask}
          onOpenBoard={() => navigate('tasks')}
          onOpenComposer={() => setComposerOpen(true)}
        />

        <WidgetErrorBoundary className="lg:col-span-5">
          <NotificationsCard
            className="lg:col-span-5 h-full"
            busy={busy}
            onCreateTaskFromMessage={(msg) => void createTaskFromMessage(msg)}
          />
        </WidgetErrorBoundary>

        <BentoCard tone="notes" className="lg:col-span-12 p-4 flex flex-col gap-2.5 min-h-0">
          <CardHeader
            title={t('Recent Notes', 'Недавние заметки', 'Нещодавні нотатки')}
            action={
              <button type="button" onClick={() => navigate('notes')} className="soft-pill">
                {t('All notes', 'Все заметки', 'Усі нотатки')} <ChevronRight className="w-3.5 h-3.5" />
              </button>
            }
          />
          {notes.length === 0 ? (
            <div className="bento-inner py-5 px-4 flex flex-wrap items-center justify-center gap-3 text-center">
              <p className="text-xs text-muted">
                {t('No notes yet.', 'Заметок пока нет.', 'Нотаток ще немає.')}
              </p>
              <button
                type="button"
                onClick={openNewNote}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ink text-canvas text-xs font-medium hover:opacity-90"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('Create note', 'Создать заметку', 'Створити нотатку')}
              </button>
            </div>
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
              {notes.slice(0, 4).map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveNoteId(n.id);
                      navigate('notes');
                    }}
                    className="bento-inner bento-row p-2.5 w-full h-full flex items-center gap-2.5 text-left"
                  >
                    <span className="w-7 h-7 rounded-lg bg-inset flex items-center justify-center text-muted shrink-0">
                      <FileText className="w-3.5 h-3.5" strokeWidth={1.6} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12.5px] font-medium text-ink truncate">
                        {n.title || t('Untitled', 'Без названия', 'Без назви')}
                      </span>
                      <span className="block text-[11px] text-muted truncate">
                        {n.content.replace(/\s+/g, ' ').slice(0, 60) || n.notebook}
                      </span>
                    </span>
                    <span className="text-[10.5px] text-faint tabular-nums shrink-0">
                      {format(new Date(n.updated_at), 'dd MMM', { locale: dfLocale })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </BentoCard>
      </div>

      <TaskComposerDialog
        open={composerOpen}
        locale={locale}
        onClose={() => setComposerOpen(false)}
        onSave={createTask}
      />
    </div>
  );
};
