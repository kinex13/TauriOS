import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, subDays } from 'date-fns';
import { ChevronRight, FileText, ListChecks, PiggyBank, Plus, Wallet } from 'lucide-react';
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
import { KpiCard, Period, PeriodSegmentedToggle } from './components/OverviewPrimitives';
import { TaskComposerDialog } from './components/TaskComposerDialog';
import { TodayTasksCard } from './components/TodayTasksCard';

export const OverviewBentoPage: React.FC = () => {
  const { locale, userName, displayCurrency, fxRates } = usePreferences();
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

  const periodDone = useMemo(() => periodTasks.filter((x) => x.status === 'done').length, [periodTasks]);
  const totalPeriod = periodTasks.length;
  const completionRate = totalPeriod ? Math.round((periodDone / totalPeriod) * 100) : 0;

  const balance = useMemo(
    () =>
      accounts.reduce(
        (s, a) => s + currencyService.convert(a.current_balance, a.currency, displayCurrency),
        0
      ),
    [accounts, displayCurrency, fxRates]
  );

  const activityChartData = useMemo<CrispAreaPoint[]>(() => {
    if (period === '7d') {
      return Array.from({ length: 7 }, (_, idx) => {
        const d = subDays(new Date(), 6 - idx);
        const iso = format(d, 'yyyy-MM-dd');
        const list = tasks.filter((x) => x.scheduled_date === iso);
        const done = list.filter((x) => x.status === 'done').length;
        return {
          label: format(d, 'EEE', { locale: dfLocale }),
          tooltipLabel: `${format(d, 'dd MMM', { locale: dfLocale })} · ${done}/${list.length}`,
          value: done,
        };
      });
    }

    return Array.from({ length: 28 }, (_, idx) => {
      const d = subDays(new Date(), 27 - idx);
      const iso = format(d, 'yyyy-MM-dd');
      const list = tasks.filter((x) => x.scheduled_date === iso);
      const done = list.filter((x) => x.status === 'done').length;
      return {
        label: format(d, 'd MMM', { locale: dfLocale }),
        tooltipLabel: `${format(d, 'dd MMM', { locale: dfLocale })} · ${done}/${list.length}`,
        value: done,
      };
    });
  }, [tasks, period, dfLocale]);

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
  const weekCutoff = format(subDays(new Date(), 6), 'yyyy-MM-dd');
  const notesThisWeek = notes.filter((n) => {
    const dt = new Date(n.updated_at);
    return !Number.isNaN(dt.getTime()) && format(dt, 'yyyy-MM-dd') >= weekCutoff;
  }).length;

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

  const handleCreateNote = useCallback(() => {
    openNewNote();
  }, [openNewNote]);

  const greetingHeading = userName?.trim()
    ? t(`Welcome back, ${userName.trim()}`, `Привет, ${userName.trim()}`, `Вітаємо, ${userName.trim()}`)
    : t('Daily Overview', 'Обзор дня', 'Огляд дня');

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
    <div className="space-y-3.5">
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2 text-xs text-danger"
        >
          {error}
        </p>
      )}

      {/* ── Top Action-First Header Row (no duplicate GlobalSearch) ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-medium text-muted dark:text-ink capitalize">
            {format(new Date(), 'EEEE, d MMMM', { locale: dfLocale })}
          </p>
          <h1 className="text-[22px] md:text-[24px] font-semibold tracking-[-0.02em] text-ink leading-tight truncate">
            {greetingHeading}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-ink text-canvas text-[12.5px] font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
            {t('New task', 'Новая задача', 'Нове завдання')}
          </button>
          <button
            type="button"
            onClick={openQuickExpense}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bento-inner text-[12.5px] font-medium text-ink"
          >
            <Wallet className="w-3.5 h-3.5 text-muted" strokeWidth={1.8} />
            {t('+ Expense', '+ Расход', '+ Витрата')}
          </button>
          <button
            type="button"
            onClick={handleCreateNote}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bento-inner text-[12.5px] font-medium text-ink"
          >
            <FileText className="w-3.5 h-3.5 text-muted" strokeWidth={1.8} />
            {t('+ Note', '+ Заметка', '+ Нотатка')}
          </button>
        </div>
      </div>

      {/* ── 4 Compact KPI Cards ── */}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          tone="tasks"
          icon={<ListChecks className="w-4 h-4" strokeWidth={1.8} />}
          title={t("Today's Tasks", 'Задачи сегодня', 'Завдання сьогодні')}
          value={
            <>
              {todayDone}
              <span className="text-muted font-normal">/{todayTasks.length}</span>
            </>
          }
          progress={todayPct}
          caption={
            overdue > 0 ? (
              <span className="text-warn">
                {t(`${overdue} overdue`, `${overdue} просрочено`, `${overdue} прострочено`)}
              </span>
            ) : (
              t(`${todayPct}% completed`, `Выполнено ${todayPct}%`, `Виконано ${todayPct}%`)
            )
          }
          onClick={() => navigate('tasks')}
        />

        <KpiCard
          tone="balance"
          icon={<Wallet className="w-4 h-4" strokeWidth={1.8} />}
          title={t('Total Balance', 'Общий баланс', 'Загальний баланс')}
          value={`${fmtMoney(balance, 2)} ${displayCurrency}`}
          caption={t(
            `${accounts.length} active accounts`,
            `${accounts.length} активных счетов`,
            `${accounts.length} активних рахунків`
          )}
          onClick={() => navigate('banking')}
        />

        <KpiCard
          tone={budget.hasAttention ? 'expense' : 'balance'}
          icon={<PiggyBank className="w-4 h-4" strokeWidth={1.8} />}
          title={t('Monthly Budget', 'Бюджет месяца', 'Бюджет місяця')}
          value={budget.limit > 0 ? `${budget.pct}%` : t('No limit', 'Не задан', 'Не задано')}
          progress={budget.limit > 0 ? budget.pct : null}
          progressDanger={budget.pct >= 100 || budget.hasAttention}
          caption={
            budget.limit > 0 ? (
              <span className="tabular-nums">
                {fmtMoney(budget.spent, 0)} / {fmtMoney(budget.limit, 0)} {displayCurrency}
              </span>
            ) : (
              <span className="text-accent-ink font-medium">
                {t('Set monthly limit →', 'Задать лимит →', 'Задати ліміт →')}
              </span>
            )
          }
          onClick={() => navigate(budget.limit > 0 ? 'analytics' : 'settings')}
        />

        <KpiCard
          tone="notes"
          icon={<FileText className="w-4 h-4" strokeWidth={1.8} />}
          title={t('Notes This Week', 'Заметки за неделю', 'Нотатки за тиждень')}
          value={notesThisWeek}
          caption={t(
            `${notes.length} total notes`,
            `Всего заметок: ${notes.length}`,
            `Усього нотаток: ${notes.length}`
          )}
          onClick={() => navigate('notes')}
        />
      </div>

      {/* ── Main Bento Grid (Zero Duplicates) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Row 1: Today's Tasks + Inbox (immediately above the fold on 1440×880 and 1024×680) */}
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

        {/* Row 2: Single CrispAreaChart Activity + Recent Notes */}
        <BentoCard tone="analytics" className="lg:col-span-7 p-4 md:p-5 flex flex-col gap-3 min-w-0">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <span>{t('Activity', 'Активность', 'Активність')}</span>
                <span className="text-[12px] font-normal text-muted tabular-nums">
                  {periodDone}/{totalPeriod} · {completionRate}%
                </span>
              </span>
            }
            action={<PeriodSegmentedToggle value={period} onChange={setPeriod} locale={locale} />}
          />
          <WidgetErrorBoundary>
            <CrispAreaChart
              data={activityChartData}
              height={176}
              tone="info"
              locale={locale}
              seriesLabel={t('Completed', 'Выполнено', 'Виконано')}
              formatValue={(v) => `${Math.round(v)}`}
              formatAxisValue={(v) => `${Math.round(v)}`}
              emptyLabel={t('No activity yet', 'Пока нет активности', 'Поки немає активності')}
              ariaLabel={t(
                'Tasks completed activity chart',
                'График выполненных задач',
                'Графік виконаних завдань'
              )}
            />
          </WidgetErrorBoundary>
        </BentoCard>

        <BentoCard tone="notes" className="lg:col-span-5 p-4 md:p-5 flex flex-col gap-3 min-h-0">
          <CardHeader
            title={t('Recent Notes', 'Недавние заметки', 'Нещодавні нотатки')}
            action={
              <button type="button" onClick={() => navigate('notes')} className="soft-pill">
                {t('All notes', 'Все заметки', 'Усі нотатки')} <ChevronRight className="w-3.5 h-3.5" />
              </button>
            }
          />
          {notes.length === 0 ? (
            <div className="bento-inner py-8 px-4 flex-1 flex flex-col items-center justify-center gap-2 text-center">
              <p className="text-xs text-muted">
                {t('No notes yet.', 'Заметок пока нет.', 'Нотаток ще немає.')}
              </p>
              <button
                type="button"
                onClick={handleCreateNote}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ink text-canvas text-xs font-medium hover:opacity-90"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('Create note', 'Создать заметку', 'Створити нотатку')}
              </button>
            </div>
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
                    className="bento-row px-2 py-2.5 w-full flex items-center gap-3 text-left"
                  >
                    <span className="w-8 h-8 rounded-xl bg-inset flex items-center justify-center text-muted shrink-0">
                      <FileText className="w-4 h-4" strokeWidth={1.6} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-medium text-ink truncate">
                        {n.title || t('Untitled', 'Без названия', 'Без назви')}
                      </span>
                      <span className="block text-[11.5px] text-muted truncate">
                        {n.content.replace(/\s+/g, ' ').slice(0, 80) || n.notebook}
                      </span>
                    </span>
                    <span className="text-[11.5px] text-faint tabular-nums shrink-0">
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
