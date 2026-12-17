import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, isToday, subDays } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  Bell,
  Check,
  ChevronRight,
  FileText,
  ListChecks,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Shield,
  SlidersHorizontal,
  Wallet,
  X,
} from 'lucide-react';
import { getDateFnsLocale, getIntlLocale, tr } from '../../app/i18n';
import { useLifeOS } from '../../app/LifeOSContext';
import { Locale } from '../../app/navigation';
import { BentoCard, CardHeader } from '../../components/bento/BentoCard';
import { HatchedBarChart, HatchedBarItem } from '../../components/bento/HatchedBarChart';
import { SoftModal } from '../../components/ui/SoftModal';
import { SoftSelect, SoftTimeSelect } from '../../components/ui/SoftSelect';
import { accountRepository } from '../../repositories/AccountRepository';
import { noteRepository } from '../../repositories/NoteRepository';
import { taskRepository } from '../../repositories/TaskRepository';
import { analyticsService } from '../../services/AnalyticsService';
import { currencyService } from '../../services/CurrencyService';
import { MessengerChannel, MessengerMessage } from '../../services/messaging/MessengerSyncService';
import { MonthlySummary } from '../../types/analytics';
import { AccountWithBalance } from '../../types/finance';
import { NoteItem } from '../../types/notes';
import { TaskPriority, TaskWithDetails } from '../../types/tasks';

type Period = '7d' | '4w';

const pad2 = (n: number) => String(n).padStart(2, '0');

const PeriodSelect: React.FC<{ value: Period; onChange: (p: Period) => void; locale: Locale }> = ({
  value,
  onChange,
  locale,
}) => (
  <SoftSelect<Period>
    variant="pill"
    value={value}
    onChange={onChange}
    ariaLabel={tr(locale, 'Period', 'Период', 'Період')}
    menuMinWidth={164}
    options={[
      { value: '7d', label: tr(locale, 'Last 7 Days', 'Последние 7 дней', 'Останні 7 днів') },
      { value: '4w', label: tr(locale, 'Last 4 Weeks', 'Последние 4 недели', 'Останні 4 тижні') },
    ]}
  />
);

const StatCard: React.FC<{ title: string; value: string; caption: string; onClick?: () => void; delay?: number }> = ({
  title,
  value,
  caption,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full bento-card text-left p-5 md:p-6 flex flex-col min-h-[148px] transition-transform duration-150 hover:-translate-y-0.5"
  >
    <span className="text-[15px] text-muted">{title}</span>
    <span className="mt-2 text-[30px] md:text-[34px] leading-none font-normal tabular truncate max-w-full">{value}</span>
    <span className="mt-auto pt-4 text-[13px] text-muted">{caption}</span>
  </button>
);

export const OverviewBentoPage: React.FC = () => {
  const {
    locale,
    displayCurrency,
    fxRates,
    navigate,
    revision,
    bumpRevision,
    setActiveNoteId,
    openQuickExpense,
    openSyncSettings,
    messengersState,
    messengersSyncing,
    syncMessengers,
    markMessageRead,
    dismissMessage,
  } = useLifeOS();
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
  const [msgFilter, setMsgFilter] = useState<'all' | MessengerChannel>('all');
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
            : t('Could not load your overview.', 'Не удалось загрузить обзор.', 'Не вдалося завантажити огляд.')
        );
      }
    }
  }, [todayStr, currentMonth, displayCurrency, locale, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, revision, fxRates]);

  const days = period === '7d' ? 7 : 28;
  const periodStart = format(subDays(new Date(), days - 1), 'yyyy-MM-dd');
  const periodTasks = useMemo(() => tasks.filter((x) => x.scheduled_date >= periodStart), [tasks, periodStart]);
  const todayTasks = useMemo(() => tasks.filter((x) => x.scheduled_date === todayStr), [tasks, todayStr]);

  const counts = useMemo(() => {
    const c = { done: 0, in_progress: 0, deferred: 0, todo: 0 };
    periodTasks.forEach((x) => { c[x.status] += 1; });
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
    const max = Math.max(4, ...buckets.map((b) => b.total));
    const step = Math.ceil(max / 4);
    const top = step * 4;
    const items: HatchedBarItem[] = buckets.map((b, i) => ({
      label: b.label,
      percent: (b.done / top) * 100,
      cap: (b.total / top) * 100,
      highlight: i === buckets.length - 1,
      tooltip: `${b.range}: ${b.done}/${b.total}`,
      details: [
        { label: t('Completed tasks', 'Выполнено', 'Виконано'), value: b.done, swatch: 'accent' },
        { label: t('Planned', 'Запланировано', 'Заплановано'), value: b.total, swatch: 'hatch' },
      ],
    }));
    return { items, ticks: [0, step, step * 2, step * 3, top] };
  }, [tasks, period, dfLocale, t]);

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
    const categoryAttention = limits.filter((b) => b.limitStatus === 'warning' || b.limitStatus === 'exceeded');
    const overallAttention =
      summary?.overallBudgetStatus === 'warning' || summary?.overallBudgetStatus === 'exceeded';
    return { limit, spent, pct, hasAttention: overallAttention || categoryAttention.length > 0 };
  }, [summary]);

  const todayDone = todayTasks.filter((x) => x.status === 'done').length;
  const todayPct = todayTasks.length ? Math.round((todayDone / todayTasks.length) * 100) : 0;
  const overdue = tasks.filter((x) => x.scheduled_date < todayStr && (x.status === 'todo' || x.status === 'in_progress')).length;
  const reminders = todayTasks.reduce((s, x) => s + x.reminders.filter((r) => !r.is_triggered).length, 0);
  const notesThisWeek = notes.filter((n) => n.updated_at.slice(0, 10) >= format(subDays(new Date(), 6), 'yyyy-MM-dd')).length;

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
      pct: todayTasks.length ? Math.round((todayTasks.filter((x) => x.reminders.length).length / todayTasks.length) * 100) : 0,
      go: () => navigate('tasks'),
    },
    {
      key: 'notes',
      name: t('Notes', 'Заметки', 'Нотатки'),
      sub: t(`${notesThisWeek} updated this week`, `${notesThisWeek} обновлено за неделю`, `${notesThisWeek} оновлено за тиждень`),
      ok: true,
      pct: notes.length ? Math.round((notesThisWeek / notes.length) * 100) : 0,
      go: () => navigate('notes'),
    },
  ];

  const segments = [
    { key: 'done', label: t('Done', 'Готово', 'Готово'), count: counts.done, color: 'rgb(var(--accent))' },
    { key: 'in_progress', label: t('In progress', 'В процессе', 'В процесі'), count: counts.in_progress, color: 'rgb(var(--info))' },
    { key: 'deferred', label: t('Deferred', 'Перенесено', 'Перенесено'), count: counts.deferred, color: 'rgb(var(--danger))' },
    { key: 'todo', label: t('To do', 'К выполнению', 'До виконання'), count: counts.todo, color: 'rgb(var(--faint))' },
  ];

  const toggleTask = async (task: TaskWithDetails) => {
    if (busy) return;
    setBusy(true);
    try {
      await taskRepository.updateStatus(task.id, task.status === 'done' ? 'todo' : 'done');
      await loadAll();
      bumpRevision();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not update the task.', 'Не удалось обновить задачу.', 'Не вдалося оновити завдання.'));
    } finally {
      setBusy(false);
    }
  };

  const createTask = async (title: string, priority: TaskPriority, time: string) => {
    await taskRepository.create({ title, priority, scheduled_date: todayStr, scheduled_time: time || null });
    await loadAll();
    bumpRevision();
  };

  const createTaskFromMessage = async (msg: MessengerMessage) => {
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
      setError(cause instanceof Error ? cause.message : t('Could not create task.', 'Не удалось создать задачу.', 'Не вдалося створити завдання.'));
    } finally {
      setBusy(false);
    }
  };

  const enabledChannelsCount = Object.values(messengersState.channels).filter((c) => c.enabled).length;
  const unreadMessagesCount = messengersState.messages.filter((m) => !m.read).length;
  const visibleMessages = useMemo(
    () =>
      msgFilter === 'all'
        ? messengersState.messages
        : messengersState.messages.filter((m) => m.channel === msgFilter),
    [messengersState.messages, msgFilter]
  );

  const channelMeta: Record<
    MessengerChannel,
    { label: string; color: string; bg: string; icon: React.ReactNode }
  > = {
    telegram: {
      label: 'Telegram',
      color: '#38BDF8',
      bg: 'rgba(56, 189, 248, 0.14)',
      icon: <Send className="w-3 h-3" />,
    },
    whatsapp: {
      label: 'WhatsApp',
      color: '#34D399',
      bg: 'rgba(52, 211, 153, 0.14)',
      icon: <MessageCircle className="w-3 h-3" />,
    },
    signal: {
      label: 'Signal',
      color: '#6366F1',
      bg: 'rgba(99, 102, 241, 0.15)',
      icon: <Shield className="w-3 h-3" />,
    },
    gmail: {
      label: 'Gmail',
      color: '#F87171',
      bg: 'rgba(248, 113, 113, 0.14)',
      icon: <Mail className="w-3 h-3" />,
    },
  };

  if (error && !summary) {
    return (
      <BentoCard className="p-6 text-sm text-muted">
        <p role="alert" className="text-danger">{error}</p>
        <button type="button" onClick={() => void loadAll()} className="mt-3 text-accent-ink underline-offset-4 hover:underline">
          {t('Retry', 'Повторить', 'Повторити')}
        </button>
      </BentoCard>
    );
  }

  return (
    <div className="grid grid-cols-2 md:grid-cols-6 xl:grid-cols-12 gap-4">
      {error && <p role="alert" className="col-span-full text-sm text-danger">{error}</p>}

      {/* ── KPI row ── */}
      <div className="col-span-1 md:col-span-3 xl:col-span-3">
        <StatCard
          title={t('Total Tasks', 'Всего задач', 'Всього завдань')}
          value={pad2(totalPeriod)}
          caption={
            period === '7d'
              ? t('Scheduled in the last 7 days', 'За последние 7 дней', 'За останні 7 днів')
              : t('Scheduled in the last 4 weeks', 'За последние 4 недели', 'За останні 4 тижні')
          }
          onClick={() => navigate('tasks')}
        />
      </div>
      <div className="col-span-1 md:col-span-3 xl:col-span-3">
        <StatCard
          title={t('Completed Tasks', 'Выполнено', 'Виконано')}
          value={pad2(counts.done)}
          caption={t('Successfully done', 'Успешно завершено', 'Успішно завершено')}
          onClick={() => navigate('tasks')}
          delay={0.04}
        />
      </div>
      <div className="col-span-1 md:col-span-3 xl:col-span-3">
        <StatCard
          title={t('Notes', 'Заметки', 'Нотатки')}
          value={pad2(notes.length)}
          caption={t('In your notebooks', 'В ваших блокнотах', 'У ваших нотатниках')}
          onClick={() => navigate('notes')}
          delay={0.08}
        />
      </div>
      <div className="col-span-1 md:col-span-3 xl:col-span-3">
        <StatCard
          title={t('Total Balance', 'Общий баланс', 'Загальний баланс')}
          value={fmtMoney(balance, 0)}
          caption={`${displayCurrency} · ${t(`${accounts.length} accounts`, `счетов: ${accounts.length}`, `рахунків: ${accounts.length}`)}`}
          onClick={() => navigate('banking')}
          delay={0.12}
        />
      </div>

      {/* ── Tasks activity ── */}
      <BentoCard className="col-span-2 md:col-span-6 xl:col-span-5 p-5 md:p-6 flex flex-col gap-5">
        <CardHeader title={t('Tasks Activity', 'Активность задач', 'Активність завдань')} action={<PeriodSelect value={period} onChange={setPeriod} locale={locale} />} />
        <HatchedBarChart items={activity.items} ticks={activity.ticks} height={176} />
      </BentoCard>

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
            <button key={m.key} type="button" onClick={m.go} className="bento-row -mx-2 px-2 py-2.5 grid grid-cols-[1fr_auto_auto_auto] items-center gap-3 text-left">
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

      {/* ── Quick actions ── */}
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-3 p-5 md:p-6 flex flex-col gap-3">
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

      {/* ── Distribution ── */}
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-4 p-5 md:p-6 flex flex-col gap-4">
        <CardHeader title={t('Task Distribution', 'Распределение задач', 'Розподіл завдань')} action={<PeriodSelect value={period} onChange={setPeriod} locale={locale} />} />
        <div className="flex flex-col gap-3.5">
          {distribution.every((r) => r.count === 0) ? (
            <p className="text-sm text-muted py-6 text-center">{t('No tasks in this period yet.', 'В этом периоде задач пока нет.', 'У цьому періоді завдань ще немає.')}</p>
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
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-3 p-5 md:p-6 flex flex-col gap-4">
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
              <span className="text-muted">{t('Set limits in Settings', 'Задайте лимиты', 'Задайте ліміти')}</span>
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
      <BentoCard className="col-span-2 md:col-span-6 xl:col-span-5 p-5 md:p-6 flex flex-col gap-5">
        <CardHeader title={t('Task Performance', 'Эффективность', 'Ефективність')} action={<PeriodSelect value={period} onChange={setPeriod} locale={locale} />} />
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
        <div className="flex h-7 gap-1 rounded-lg overflow-hidden" role="img" aria-label={segments.map((s) => `${s.label} ${s.count}`).join(', ')}>
          {totalPeriod === 0 ? (
            <div className="flex-1 bento-hatch rounded-lg" />
          ) : (
            segments.filter((s) => s.count > 0).map((s, i) => (
              <motion.div
                key={s.key}
                initial={{ flexGrow: 0 }}
                animate={{ flexGrow: s.count }}
                transition={{ duration: 0.7, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                className="h-full min-w-[6px] rounded-md"
                style={{ flexBasis: 0, backgroundImage: `repeating-linear-gradient(-45deg, transparent 0 4px, ${s.color} 4px 6.5px)` }}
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
                {s.count} <span className="text-muted">· {totalPeriod ? Math.round((s.count / totalPeriod) * 100) : 0}%</span>
              </div>
            </div>
          ))}
        </div>
      </BentoCard>

      {/* ── Today list (compact 4 cols) ── */}
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-4 p-5 flex flex-col gap-3">
        <CardHeader
          title={t("Today's Tasks", 'Задачи на сегодня', 'Завдання на сьогодні')}
          action={
            <button type="button" onClick={() => navigate('tasks')} className="soft-pill hover:text-ink">
              {t('Board', 'Доска', 'Дошка')} <ChevronRight className="w-3.5 h-3.5" />
            </button>
          }
        />
        {todayTasks.length === 0 ? (
          <button type="button" onClick={() => setComposerOpen(true)} className="bento-inner py-8 text-sm text-muted flex items-center justify-center gap-2 hover:text-ink">
            <Plus className="w-4 h-4" /> {t('Nothing planned — add task', 'Пока пусто — добавить задачу', 'Поки порожньо — додати завдання')}
          </button>
        ) : (
          <ul className="divide-y divide-line">
            {todayTasks.slice(0, 5).map((task) => {
              const done = task.status === 'done';
              return (
                <li key={task.id} className="bento-row -mx-2 px-2 py-2 flex items-center gap-2.5">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    onClick={() => void toggleTask(task)}
                    disabled={busy}
                    aria-label={
                      done
                        ? t('Mark as not done', 'Вернуть в работу', 'Повернути в роботу')
                        : t('Mark as done', 'Отметить выполненной', 'Позначити виконаним')
                    }
                    className={`w-4.5 h-4.5 w-[18px] h-[18px] rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      done ? 'bg-ink border-ink text-canvas' : 'border-line hover:border-accent-ink'
                    }`}
                  >
                    {done && <Check className="w-3 h-3" strokeWidth={3} />}
                  </motion.button>
                  <span className={`flex-1 min-w-0 text-[13.5px] truncate ${done ? 'line-through text-muted' : ''}`}>{task.title}</span>
                  {task.tags.slice(0, 1).map((tag) => (
                    <span key={tag.id} className="hidden sm:inline text-[11px] text-muted shrink-0">#{tag.name.toLowerCase()}</span>
                  ))}
                  {task.reminders.length > 0 && <Bell className="w-3.5 h-3.5 text-faint shrink-0" />}
                  {task.scheduled_time && <span className="text-[11.5px] text-muted tabular shrink-0">{task.scheduled_time}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </BentoCard>

      {/* ── Notifications (Messenger & Mail inbox) ── */}
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-4 p-5 flex flex-col gap-3">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <span>{t('Notifications', 'Уведомления', 'Сповіщення')}</span>
              {unreadMessagesCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-accent/25 text-accent-ink text-[11px] font-medium tabular">
                  {unreadMessagesCount}
                </span>
              )}
            </span>
          }
          action={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={messengersSyncing}
                onClick={() => void syncMessengers()}
                title={t('Sync messengers', 'Обновить сообщения', 'Оновити повідомлення')}
                aria-label={t('Sync messengers', 'Обновить сообщения', 'Оновити повідомлення')}
                className="w-8 h-8 rounded-full bento-inner flex items-center justify-center text-muted hover:text-ink transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${messengersSyncing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={openSyncSettings}
                title={t('Configure Sync', 'Настроить синхронизацию', 'Налаштувати синхронізацію')}
                aria-label={t('Configure Sync', 'Настроить синхронизацию', 'Налаштувати синхронізацію')}
                className="w-8 h-8 rounded-full bento-inner flex items-center justify-center text-muted hover:text-ink transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          }
        />

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-[11px]">
          {(['all', 'telegram', 'whatsapp', 'signal', 'gmail'] as const).map((ch) => {
            const active = msgFilter === ch;
            const hasUnread =
              ch === 'all'
                ? unreadMessagesCount > 0
                : messengersState.messages.some((m) => m.channel === ch && !m.read);
            return (
              <button
                key={ch}
                type="button"
                onClick={() => setMsgFilter(ch)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-colors shrink-0 ${
                  active
                    ? 'bg-ink text-canvas border-ink font-medium'
                    : 'bg-inset/70 border-line/70 text-muted hover:text-ink'
                }`}
              >
                <span>{ch === 'all' ? t('All', 'Все', 'Всі') : channelMeta[ch].label}</span>
                {hasUnread && (
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{
                      backgroundColor:
                        ch === 'all'
                          ? active
                            ? 'rgb(var(--canvas))'
                            : 'rgb(var(--accent-ink))'
                          : channelMeta[ch].color,
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {visibleMessages.length === 0 ? (
          <div className="bento-inner p-4 flex-1 flex flex-col items-center justify-center text-center gap-2.5 min-h-[156px]">
            <p className="text-xs text-muted max-w-[260px] leading-relaxed">
              {enabledChannelsCount === 0
                ? t(
                    'Connect Telegram, WhatsApp, Signal or Gmail to receive incoming messages here.',
                    'Подключите Telegram, WhatsApp, Signal или Gmail, чтобы видеть новые сообщения здесь.',
                    'Підключіть Telegram, WhatsApp, Signal або Gmail, щоб бачити нові повідомлення тут.'
                  )
                : t(
                    'No messages in this filter yet.',
                    'Сообщений в этом фильтре пока нет.',
                    'Повідомлень у цьому фільтрі ще немає.'
                  )}
            </p>
            {enabledChannelsCount === 0 ? (
              <button
                type="button"
                onClick={openSyncSettings}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ink text-canvas text-xs font-medium hover:opacity-90"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {t('Configure Sync', 'Настроить синхронизацию', 'Налаштувати синхронізацію')}
              </button>
            ) : (
              <button
                type="button"
                disabled={messengersSyncing}
                onClick={() => void syncMessengers()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-card border border-line text-xs font-medium text-ink hover:border-accent/60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${messengersSyncing ? 'animate-spin' : ''}`} />
                {t('Check now', 'Проверить сейчас', 'Перевірити зараз')}
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-line max-h-[250px] overflow-y-auto pr-0.5 flex-1">
            {visibleMessages.map((msg) => {
              const meta = channelMeta[msg.channel];
              const dt = new Date(msg.receivedAt);
              const timeStr = Number.isNaN(dt.getTime())
                ? ''
                : isToday(dt)
                ? format(dt, 'HH:mm')
                : format(dt, 'dd MMM', { locale: dfLocale });
              return (
                <div
                  key={msg.id}
                  onClick={() => !msg.read && markMessageRead(msg.id)}
                  className="group bento-row -mx-2 px-2 py-2.5 flex items-start gap-2.5 cursor-pointer"
                >
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                    style={{ backgroundColor: meta.bg, color: meta.color }}
                    title={meta.label}
                  >
                    {meta.icon}
                  </span>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        {!msg.read && (
                          <span className="w-1.5 h-1.5 rounded-full bg-accent-ink shrink-0" />
                        )}
                        <span className={`truncate ${msg.read ? 'text-ink font-normal' : 'text-ink font-medium'}`}>
                          {msg.sender}
                        </span>
                      </span>
                      <span className="text-[10.5px] text-faint tabular shrink-0">{timeStr}</span>
                    </div>
                    {msg.subject && (
                      <div className="text-[11.5px] font-medium text-ink truncate">{msg.subject}</div>
                    )}
                    <p className="text-[12px] text-muted line-clamp-2 leading-snug">{msg.text}</p>
                  </div>

                  <div className="flex flex-col gap-1 opacity-60 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        void createTaskFromMessage(msg);
                      }}
                      title={t('Create task for today', 'Создать задачу на сегодня', 'Створити завдання на сьогодні')}
                      aria-label={t('Create task for today', 'Создать задачу на сегодня', 'Створити завдання на сьогодні')}
                      className="p-1 rounded-md text-muted hover:text-accent-ink hover:bg-inset"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        dismissMessage(msg.id);
                      }}
                      title={t('Dismiss notification', 'Скрыть уведомление', 'Приховати сповіщення')}
                      aria-label={t('Dismiss notification', 'Скрыть уведомление', 'Приховати сповіщення')}
                      className="p-1 rounded-md text-muted hover:text-danger hover:bg-inset"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </BentoCard>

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
          <p className="text-sm text-muted py-6 text-center">{t('No notes yet.', 'Заметок пока нет.', 'Нотаток ще немає.')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {notes.slice(0, 4).map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => { setActiveNoteId(n.id); navigate('notes'); }}
                  className="bento-row -mx-2 px-2 py-2.5 w-[calc(100%+16px)] flex items-center gap-3 text-left"
                >
                  <span className="w-9 h-9 rounded-xl bg-inset flex items-center justify-center text-muted shrink-0">
                    <FileText className="w-4 h-4" strokeWidth={1.6} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] truncate">{n.title || t('Untitled', 'Без названия', 'Без назви')}</span>
                    <span className="block text-[12px] text-muted truncate">{n.content.replace(/\s+/g, ' ').slice(0, 80) || n.notebook}</span>
                  </span>
                  <span className="text-[12px] text-faint shrink-0">{format(new Date(n.updated_at), 'dd MMM', { locale: dfLocale })}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </BentoCard>

      <TaskComposerDialog open={composerOpen} locale={locale} onClose={() => setComposerOpen(false)} onSave={createTask} />
    </div>
  );
};

const QuickAction: React.FC<{ icon: React.ReactNode; title: string; hint: string; onClick: () => void }> = ({ icon, title, hint, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="bento-inner flex-1 min-h-[92px] flex flex-col items-center justify-center gap-1.5 px-3 py-4 text-center hover:bg-card transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.99]"
  >
    <span className="w-8 h-8 rounded-full border border-line bg-card flex items-center justify-center text-ink">{icon}</span>
    <span className="text-[14px]">{title}</span>
    <span className="text-[12px] text-muted">{hint}</span>
  </button>
);

const UsageRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  pct: number;
  danger?: boolean;
  onClick: () => void;
}> = ({ icon, label, value, pct, danger, onClick }) => (
  <button type="button" onClick={onClick} className="bento-row -mx-2 px-2 py-1.5 text-left">
    <div className="flex items-center gap-3">
      <span className="w-10 h-10 rounded-full bento-inner flex items-center justify-center text-muted shrink-0">{icon}</span>
      <div className="min-w-0">
        <div className="text-[13px] text-muted">{label}</div>
        <div className="text-[18px] tabular truncate">{value}</div>
      </div>
    </div>
    <div className="mt-2.5 flex items-center gap-3">
      <span className="flex-1 h-1.5 rounded-full bg-inset overflow-hidden">
        <motion.span
          className={`block h-full rounded-full ${danger ? 'bg-danger' : 'bg-accent'}`}
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(100, pct)}%` }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        />
      </span>
      <span className={`text-[12px] tabular ${danger ? 'text-danger' : 'text-muted'}`}>{pct}%</span>
    </div>
  </button>
);

const TaskComposerDialog: React.FC<{
  open: boolean;
  locale: Locale;
  onClose: () => void;
  onSave: (title: string, priority: TaskPriority, time: string) => Promise<void>;
}> = ({ open, locale, onClose, onSave }) => {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [time, setTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const t = (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setErr(null);
    try {
      await onSave(title.trim(), priority, time);
      setTitle('');
      setTime('');
      onClose();
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : t('Could not save the task.', 'Не удалось сохранить задачу.', 'Не вдалося зберегти завдання.'));
    } finally {
      setSaving(false);
    }
  };

  const priorities: { id: TaskPriority; label: string }[] = [
    { id: 'low', label: t('Low', 'Низкий', 'Низький') },
    { id: 'medium', label: t('Medium', 'Средний', 'Середній') },
    { id: 'high', label: t('High', 'Высокий', 'Високий') },
    { id: 'urgent', label: t('Urgent', 'Срочно', 'Терміново') },
  ];

  return (
    <SoftModal open={open} onClose={onClose} title={t('Create New Task', 'Новая задача', 'Нове завдання')}>
      <form onSubmit={submit} className="space-y-4">
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('What needs to be done?', 'Что нужно сделать?', 'Що потрібно зробити?')}
          className="w-full h-11 px-3.5 rounded-xl bento-inner bg-inset outline-none focus:border-accent-ink/60 text-sm"
        />
        <div className="flex flex-wrap items-center gap-2">
          {priorities.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPriority(p.id)}
              className={`px-3 py-1.5 rounded-lg text-[12.5px] border transition-colors ${
                priority === p.id ? 'bg-ink text-canvas border-ink' : 'border-line text-muted hover:text-ink'
              }`}
            >
              {p.label}
            </button>
          ))}
          <SoftTimeSelect
            variant="field"
            fullWidth={false}
            value={time}
            onChange={(val) => setTime(val)}
            ariaLabel={t('Time', 'Время', 'Час')}
            emptyLabel={t('No time', 'Без времени', 'Без часу')}
            className="ml-auto h-9 w-32"
          />
        </div>
        {err && <p role="alert" className="text-[12.5px] text-danger">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-4 h-10 rounded-xl text-sm text-muted hover:text-ink">
            {t('Cancel', 'Отмена', 'Скасувати')}
          </button>
          <button type="submit" disabled={!title.trim() || saving} className="px-5 h-10 rounded-xl bg-ink text-canvas text-sm hover:opacity-90">
            {saving ? t('Saving…', 'Сохранение…', 'Збереження…') : t('Add task', 'Добавить', 'Додати')}
          </button>
        </div>
      </form>
    </SoftModal>
  );
};
