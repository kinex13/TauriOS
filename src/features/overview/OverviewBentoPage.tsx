import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, subDays } from 'date-fns';
import { motion } from 'framer-motion';
import { ArrowUpRight, ChevronRight, FileText, ListChecks, Plus, Wallet } from 'lucide-react';
import { getDateFnsLocale, getIntlLocale, tr } from '../../app/i18n';
import { useIntegrations, usePreferences, useWorkspace } from '../../app/LifeOSContext';
import { WidgetErrorBoundary } from '../../app/ScreenErrorBoundary';
import { BentoCard, CardHeader } from '../../components/bento/BentoCard';
import { GlobalSearch } from '../../app/components/GlobalSearch';
import { LineChart, Line, Tooltip, ResponsiveContainer, XAxis, YAxis } from 'recharts';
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
import { Period, PeriodSelect, QuickAction, UsageRow } from './components/OverviewPrimitives';
import { TaskComposerDialog } from './components/TaskComposerDialog';
import { TodayTasksCard } from './components/TodayTasksCard';

function Dial({ pct }: { pct: number | null }) {
  const amount = Math.min(100, Math.max(0, pct ?? 0));
  return (
    <span className="dial">
      <svg viewBox="0 0 240 124" fill="none" stroke="currentColor" aria-hidden="true">
        <path d="M6 123a114 114 0 0 1 228 0" opacity=".23" strokeWidth="3" />
        <path
          d="M13 123a107 107 0 0 1 214 0"
          opacity=".29"
          strokeWidth="5"
          pathLength="500"
          strokeDasharray=".8 4.2"
        />
        <path
          d="M6 123a114 114 0 0 1 228 0"
          strokeWidth="3"
          pathLength="100"
          strokeDasharray={amount + ' 100'}
          style={{ transition: 'stroke-dasharray .45s' }}
        />
        {pct !== null && (
          <path transform={'rotate(' + amount * 1.8 + ' 120 123)'} d="M1 123h18" strokeWidth="1.5" />
        )}
      </svg>
      <span>
        {pct === null ? (
          '—'
        ) : (
          <>
            {pct}
            <small>%</small>
          </>
        )}
      </span>
    </span>
  );
}

export const OverviewBentoPage: React.FC = () => {
  const { locale, displayCurrency, fxRates } = usePreferences();
  const { markMessageRead } = useIntegrations();
  const { navigate, revision, bumpRevision, setActiveNoteId, openQuickExpense } = useWorkspace();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);
  const dfLocale = getDateFnsLocale(locale);
  const fmtMoney = (n: number, digits = 2) =>
    n.toLocaleString(intlLoc, { minimumFractionDigits: digits, maximumFractionDigits: digits });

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
      c[x.status] += 1;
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

  const activity = useMemo(() => {
    const buckets: { label: string; done: number; total: number; range: string }[] = [];
    if (period === '7d') {
      for (let i = 6; i >= 0; i--) {
        const d = subDays(new Date(), i);
        const iso = format(d, 'yyyy-MM-dd');
        const list = tasks.filter((x) => x.scheduled_date === iso);
        buckets.push({
          label: format(d, 'EEE', { locale: dfLocale }),
          done: list.filter((x) => x.status === 'done').length,
          total: list.length,
          range: format(d, 'dd MMM', { locale: dfLocale }),
        });
      }
    } else {
      for (let w = 3; w >= 0; w--) {
        const end = subDays(new Date(), w * 7);
        const start = subDays(end, 6);
        const s = format(start, 'yyyy-MM-dd');
        const e = format(end, 'yyyy-MM-dd');
        const list = tasks.filter((x) => x.scheduled_date >= s && x.scheduled_date <= e);
        buckets.push({
          label: `${format(start, 'd')}–${format(end, 'd MMM', { locale: dfLocale })}`,
          done: list.filter((x) => x.status === 'done').length,
          total: list.length,
          range: `${format(start, 'dd MMM', { locale: dfLocale })} – ${format(end, 'dd MMM', { locale: dfLocale })}`,
        });
      }
    }
    let done = 0,
      total = 0;
    return buckets.map((b) => {
      done += b.done;
      total += b.total;
      return { ...b, rate: total ? Math.round((100 * done) / total) : 0 };
    });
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
        color: '',
        count: periodTasks.filter((x) => x.priority === p).length,
      }));
    }
    const top = rows.slice(0, 4);
    const rest = rows.slice(4).reduce((s, r) => s + r.count, 0);
    if (rest > 0) top.push({ name: t('Others', 'Другое', 'Інше'), color: '', count: rest });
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
    const overallAttention =
      summary?.overallBudgetStatus === 'warning' || summary?.overallBudgetStatus === 'exceeded';
    return { limit, spent, pct, hasAttention: overallAttention || categoryAttention.length > 0 };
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

  const modules = [
    {
      key: 'tasks',
      name: t('Daily Tasks', 'Задачи дня', 'Завдання дня'),
      sub: overdue
        ? t(`${overdue} overdue from earlier days`, `${overdue} просрочено`, `${overdue} прострочено`)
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
      pct: budget.pct,
      go: () => navigate('analytics'),
    },
    {
      key: 'reminders',
      name: t('Reminders', 'Напоминания', 'Нагадування'),
      sub: t(`${reminders} pending today`, `${reminders} на сегодня`, `${reminders} на сьогодні`),
      ok: true,
      pct: todayTasks.length
        ? Math.round((todayTasks.filter((x) => x.reminders.length).length / todayTasks.length) * 100)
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
      pct: notes.length ? Math.round((notesThisWeek / notes.length) * 100) : 0,
      go: () => navigate('notes'),
    },
  ];

  const segments = [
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
  ];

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

  return (
    <div className="grid grid-cols-2 md:grid-cols-6 xl:grid-cols-12 gap-3">
      {error && (
        <p role="alert" className="col-span-full text-sm text-danger">
          {error}
        </p>
      )}

      <div className="sky-dashboard col-span-full">
        <div className="sky-intro">
          <p>{format(new Date(), 'EEEE, d MMMM', { locale: dfLocale })}</p>
          <h1>
            {t('Daily', 'Обзор', 'Огляд')} <br />
            {t('Overview', 'дня', 'дня')}
          </h1>
          <div className="flex gap-2 items-center">
            <GlobalSearch />
            <button
              className="sky-add"
              onClick={() => setComposerOpen(true)}
              aria-label={t('New task', 'Новая задача', 'Нове завдання')}
            >
              <Plus size={18} />
            </button>
          </div>
        </div>
        <div className="sky-meters">
          {[modules[0], modules[1], modules[3]].map((m, i) => {
            const Icon = [ListChecks, Wallet, FileText][i];
            return (
              <button
                key={m.key}
                onClick={i === 1 && !budget.limit ? () => navigate('settings') : m.go}
                className="bento-card sky-meter"
              >
                <span className="flex items-center gap-2">
                  <Icon size={16} />
                  {m.name}
                  <span className="sky-arrow">
                    <ArrowUpRight size={15} />
                  </span>
                </span>
                <span className="sky-caption">
                  <i style={{ background: m.ok ? '#c1ffa0' : '#ffc3c4' }} />
                  {i === 0
                    ? todayDone + ' / ' + todayTasks.length + ' · ' + m.sub
                    : i === 2
                      ? notesThisWeek +
                        ' / ' +
                        notes.length +
                        ' · ' +
                        t('This week', 'За неделю', 'За тиждень')
                      : m.sub}
                </span>
                <Dial pct={i === 1 && !budget.limit ? null : m.pct} />
              </button>
            );
          })}
        </div>
        <div className="sky-actions">
          <button className="sky-balance" onClick={() => navigate('banking')}>
            <span>
              {t('Total Balance', 'Общий баланс', 'Загальний баланс')} · {displayCurrency}
            </span>
            <span className="sky-arrow">
              <ArrowUpRight size={15} />
            </span>
            <strong>{fmtMoney(balance, 2)}</strong>
          </button>
          {/* ── Quick actions ── */}
          <BentoCard className="col-span-2 md:col-span-3 xl:col-span-4 p-5 md:p-6 flex flex-col gap-3">
            <CardHeader title={t('Quick Action', 'Быстрые действия', 'Швидкі дії')} />
            <QuickAction
              icon={<Plus className="w-4 h-4" strokeWidth={1.75} />}
              title={t('Create New Task', 'Новая задача', 'Нове завдання')}
              hint={t("Add to today's plan", 'Добавить в план на сегодня', 'Додати в план на сьогодні')}
              onClick={() => setComposerOpen(true)}
            />
            <QuickAction
              icon={<Wallet className="w-4 h-4" strokeWidth={1.75} />}
              title={t('Add Expense', 'Добавить расход', 'Додати витрату')}
              hint={t('Log spending or income', 'Записать трату или доход', 'Записати витрату чи дохід')}
              onClick={openQuickExpense}
            />
          </BentoCard>
        </div>
        <div className="sky-charts">
          {[false, true].map((rate) => (
            <BentoCard key={String(rate)} className="p-5 flex flex-col gap-4 min-w-0">
              <CardHeader
                title={
                  rate
                    ? t('Completion rate', 'Выполнение', 'Виконання')
                    : t('Tasks Activity', 'Активность задач', 'Активність завдань')
                }
                action={<PeriodSelect value={period} onChange={setPeriod} locale={locale} />}
              />
              <div>
                <div className="text-muted text-xs">
                  {rate
                    ? t('Cumulative', 'Нарастающим итогом', 'Наростаючим підсумком')
                    : t('Completed / planned', 'Готово / запланировано', 'Готово / заплановано')}
                </div>
                <div className="text-[34px]">
                  {rate ? (
                    completionRate + '%'
                  ) : (
                    <>
                      {counts.done}
                      <span className="opacity-60"> / {totalPeriod}</span>
                    </>
                  )}
                </div>
              </div>
              <WidgetErrorBoundary>
                <div className="h-36">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activity} margin={{ top: 8, right: 14, bottom: 0, left: 0 }}>
                      <XAxis
                        dataKey="label"
                        tickLine={false}
                        axisLine={false}
                        fontSize={11}
                        stroke="rgb(var(--muted))"
                      />
                      <YAxis
                        width={34}
                        tickLine={false}
                        axisLine={false}
                        fontSize={11}
                        allowDecimals={false}
                        domain={[0, rate ? 100 : Math.max(4, ...activity.map((b) => b.total))]}
                        unit={rate ? '%' : ''}
                        stroke="rgb(var(--muted))"
                      />
                      <Tooltip
                        labelFormatter={(_, p) => p[0]?.payload.range}
                        contentStyle={{ background: 'rgb(var(--card))', border: 'none', borderRadius: 14 }}
                      />
                      {!rate && (
                        <Line
                          isAnimationActive={false}
                          dataKey="total"
                          name={t('Planned', 'В плане', 'У плані')}
                          type="monotone"
                          stroke="#fff9a9"
                          strokeOpacity={0.65}
                          dot={false}
                        />
                      )}
                      <Line
                        isAnimationActive={false}
                        dataKey={rate ? 'rate' : 'done'}
                        unit={rate ? '%' : ''}
                        name={rate ? t('Completion', 'Выполнение', 'Виконання') : segments[0].label}
                        type="monotone"
                        stroke="white"
                        strokeWidth={2.6}
                        dot={{ r: 2, fill: 'white' }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </WidgetErrorBoundary>
              <div className="flex justify-between gap-2 mt-auto">
                {segments.slice(rate ? 2 : 0, rate ? 4 : 2).map((v) => (
                  <span key={v.key} className="text-xs">
                    <i style={{ background: v.color }} />
                    {v.count} · {v.label}
                  </span>
                ))}
              </div>
            </BentoCard>
          ))}
        </div>
      </div>
      {/* ── Module status ── */}
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-4 p-5 md:p-6 flex flex-col gap-3">
        <CardHeader
          title={t('Module Status', 'Статус модулей', 'Статус модулів')}
          action={
            <button
              type="button"
              onClick={() => navigate('analytics')}
              aria-label={t('Open analytics', 'Открыть аналитику', 'Відкрити аналітику')}
              className="w-9 h-9 rounded-full bento-inner flex items-center justify-center text-muted hover:text-ink"
            >
              <ArrowUpRight className="w-4 h-4" strokeWidth={1.75} />
            </button>
          }
        />
        <div className="flex flex-col">
          {modules.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={m.go}
              className="bento-row -mx-2 px-2 py-2.5 grid grid-cols-[1fr_auto_auto_auto] items-center gap-3 text-left"
            >
              <span className="min-w-0">
                <span className="block text-[14px] truncate">{m.name}</span>
                <span className="block text-[12px] text-muted truncate">{m.sub}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[12px] text-muted whitespace-nowrap">
                <span className={`w-1.5 h-1.5 rounded-full ${m.ok ? 'bg-accent-ink' : 'bg-warn'}`} />
                {m.ok ? t('On track', 'В норме', 'У нормі') : t('Need attention', 'Внимание', 'Увага')}
              </span>
              <span className="w-10 text-right text-[13px] tabular">{m.pct}%</span>
              <ChevronRight className="w-4 h-4 text-faint" />
            </button>
          ))}
        </div>
      </BentoCard>

      {/* ── Distribution ── */}
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-4 p-5 md:p-6 flex flex-col gap-4">
        <CardHeader
          title={t('Task Distribution', 'Распределение задач', 'Розподіл завдань')}
          action={<PeriodSelect value={period} onChange={setPeriod} locale={locale} />}
        />
        <div className="flex flex-col gap-3.5">
          {distribution.every((r) => r.count === 0) ? (
            <p className="text-sm text-muted py-6 text-center">
              {t(
                'No tasks in this period yet.',
                'В этом периоде задач пока нет.',
                'У цьому періоді завдань ще немає.'
              )}
            </p>
          ) : (
            distribution.map((r, i) => (
              <div key={r.name} className="grid grid-cols-[96px_1fr_32px] items-center gap-3">
                <span className="text-[13.5px] truncate">{r.name}</span>
                <span className="h-2 rounded-full bg-inset overflow-hidden">
                  <motion.span
                    className="block h-full rounded-full bg-accent"
                    initial={{ width: 0 }}
                    animate={{ width: `${r.pct}%` }}
                    transition={{ duration: 0.6, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] }}
                  />
                </span>
                <span className="text-right text-[13px] tabular text-muted">{r.count}</span>
              </div>
            ))
          )}
        </div>
      </BentoCard>

      {/* ── Usage ── */}
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-4 p-5 md:p-6 flex flex-col gap-4">
        <CardHeader title={t('Budget & Focus', 'Бюджет и фокус', 'Бюджет і фокус')} />
        <UsageRow
          icon={<Wallet className="w-4 h-4" strokeWidth={1.6} />}
          label={t('Monthly budget', 'Бюджет месяца', 'Бюджет місяця')}
          value={
            budget.limit ? (
              <>
                <span className="text-ink">{fmtMoney(budget.spent, 0)}</span>
                <span className="text-muted">/{fmtMoney(budget.limit, 0)}</span>
              </>
            ) : (
              <span className="text-muted">
                {t('Set limits in Settings', 'Задайте лимиты', 'Задайте ліміти')}
              </span>
            )
          }
          pct={budget.pct}
          danger={budget.pct >= 100}
          onClick={() => navigate(budget.limit ? 'analytics' : 'settings')}
        />
        <UsageRow
          icon={<ListChecks className="w-4 h-4" strokeWidth={1.6} />}
          label={t("Today's tasks", 'Задачи сегодня', 'Завдання сьогодні')}
          value={
            <>
              <span className="text-ink">{todayDone}</span>
              <span className="text-muted">/{todayTasks.length}</span>
            </>
          }
          pct={todayPct}
          onClick={() => navigate('tasks')}
        />
      </BentoCard>

      {/* ── Performance ── */}
      <BentoCard className="col-span-2 md:col-span-6 xl:col-span-4 p-5 md:p-6 flex flex-col gap-5">
        <CardHeader
          title={t('Task Performance', 'Эффективность', 'Ефективність')}
          action={<PeriodSelect value={period} onChange={setPeriod} locale={locale} />}
        />
        <div className="flex items-end justify-between gap-4">
          <div className="flex items-baseline gap-2">
            <span className="text-[34px] leading-none tabular">{completionRate}%</span>
            <span className="text-[13px] text-muted">{t('Completion rate', 'Выполнение', 'Виконання')}</span>
          </div>
          <div className="text-right">
            <div className="text-[12px] text-muted">{t('Total tasks', 'Всего задач', 'Всього завдань')}</div>
            <div className="text-[15px] tabular">{totalPeriod}</div>
          </div>
        </div>
        <div
          className="flex h-7 gap-1 rounded-lg overflow-hidden"
          role="img"
          aria-label={segments.map((s) => `${s.label} ${s.count}`).join(', ')}
        >
          {totalPeriod === 0 ? (
            <div className="flex-1 bento-hatch rounded-lg" />
          ) : (
            segments
              .filter((s) => s.count > 0)
              .map((s, i) => (
                <motion.div
                  key={s.key}
                  initial={{ flexGrow: 0 }}
                  animate={{ flexGrow: s.count }}
                  transition={{ duration: 0.7, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                  className="h-full min-w-[6px] rounded-md"
                  style={{
                    flexBasis: 0,
                    backgroundImage: `repeating-linear-gradient(-45deg, transparent 0 4px, ${s.color} 4px 6.5px)`,
                  }}
                  title={`${s.label}: ${s.count}`}
                />
              ))
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {segments.map((s) => (
            <div key={s.key}>
              <div className="flex items-center gap-1.5 text-[12.5px] text-muted">
                <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: s.color }} />
                {s.label}
              </div>
              <div className="text-[13px] mt-0.5 tabular">
                {s.count}{' '}
                <span className="text-muted">
                  · {totalPeriod ? Math.round((s.count / totalPeriod) * 100) : 0}%
                </span>
              </div>
            </div>
          ))}
        </div>
      </BentoCard>

      {/* ── Today list (compact 4 cols) ── */}
      <TodayTasksCard
        todayTasks={todayTasks}
        busy={busy}
        onToggleTask={(task) => void toggleTask(task)}
        onOpenBoard={() => navigate('tasks')}
        onOpenComposer={() => setComposerOpen(true)}
      />

      {/* ── Notifications (Messenger & Mail inbox) ── */}
      <WidgetErrorBoundary className="col-span-2 md:col-span-3 xl:col-span-4">
        <NotificationsCard busy={busy} onCreateTaskFromMessage={(msg) => void createTaskFromMessage(msg)} />
      </WidgetErrorBoundary>

      {/* ── Recent notes (compact 4 cols on xl) ── */}
      <BentoCard className="col-span-2 md:col-span-6 xl:col-span-4 p-5 flex flex-col gap-3">
        <CardHeader
          title={t('Recent Notes', 'Недавние заметки', 'Нещодавні нотатки')}
          action={
            <button type="button" onClick={() => navigate('notes')} className="soft-pill hover:text-ink">
              {t('All notes', 'Все заметки', 'Усі нотатки')} <ChevronRight className="w-3.5 h-3.5" />
            </button>
          }
        />
        {notes.length === 0 ? (
          <p className="text-sm text-muted py-6 text-center">
            {t('No notes yet.', 'Заметок пока нет.', 'Нотаток ще немає.')}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {notes.slice(0, 4).map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveNoteId(n.id);
                    navigate('notes');
                  }}
                  className="bento-row -mx-2 px-2 py-2.5 w-[calc(100%+16px)] flex items-center gap-3 text-left"
                >
                  <span className="w-9 h-9 rounded-xl bg-inset flex items-center justify-center text-muted shrink-0">
                    <FileText className="w-4 h-4" strokeWidth={1.6} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] truncate">
                      {n.title || t('Untitled', 'Без названия', 'Без назви')}
                    </span>
                    <span className="block text-[12px] text-muted truncate">
                      {n.content.replace(/\s+/g, ' ').slice(0, 80) || n.notebook}
                    </span>
                  </span>
                  <span className="text-[12px] text-faint shrink-0">
                    {format(new Date(n.updated_at), 'dd MMM', { locale: dfLocale })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </BentoCard>

      <TaskComposerDialog
        open={composerOpen}
        locale={locale}
        onClose={() => setComposerOpen(false)}
        onSave={createTask}
      />
    </div>
  );
};
