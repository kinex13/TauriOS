import React, { memo, useCallback } from 'react';
import { Calendar as CalendarIcon, Clock, Target } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { HatchedBarChart, HatchedBarItem } from '../../../components/bento/HatchedBarChart';
import { CrispAreaChart, CrispAreaPoint } from '../../../components/charts/CrispAreaChart';
import { Tag, TaskWithDetails } from '../../../types/tasks';

export type TaskPeriodTab = 'week' | 'month';
export type TaskFilterPill = 'all' | 'high' | 'medium' | 'done';

interface ScheduleSidebarCardProps {
  focusTask: TaskWithDetails | null;
  upcomingTask: TaskWithDetails | null;
  nextDeadlineDate: string;
  daysLeft: number;
  period: TaskPeriodTab;
  onChangePeriod: (tab: TaskPeriodTab) => void;
  productivityPct: number;
  doneCount: number;
  totalCount: number;
  hatchedBars: HatchedBarItem[];
  monthTrendPoints: CrispAreaPoint[];
  projectsSummary: { tag: Tag; count: number }[];
  weekTasksCount: number;
  selectedTagFilter: string;
  onToggleTagFilter: (tagId: string) => void;
  onSelectFocusTask: (task: TaskWithDetails) => void;
  onFocusQuickAdd: () => void;
  onOpenCalendar: () => void;
}

export const ScheduleSidebarCard: React.FC<ScheduleSidebarCardProps> = memo(
  ({
    focusTask,
    upcomingTask,
    nextDeadlineDate,
    daysLeft,
    period,
    onChangePeriod,
    productivityPct,
    doneCount,
    totalCount,
    hatchedBars,
    monthTrendPoints,
    projectsSummary,
    weekTasksCount,
    selectedTagFilter,
    onToggleTagFilter,
    onSelectFocusTask,
    onFocusQuickAdd,
    onOpenCalendar,
  }) => {
    const { locale } = usePreferences();
    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );

    return (
      <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-3.5 min-h-0">
        {/* 1. Single Crisp Productivity Chart Card (HatchedBarChart 7d / CrispAreaChart 30d) */}
        <BentoCard tone="analytics" className="p-4 space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink">
                {t('Productivity', 'Продуктивность', 'Продуктивність')}
              </h3>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-[26px] font-semibold leading-none tracking-[-0.02em] text-ink tabular-nums">
                  {productivityPct}%
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bento-tone-badge tabular-nums">
                  {doneCount}/{totalCount} {t('done', 'готово', 'виконано')}
                </span>
              </div>
            </div>

            <div
              role="tablist"
              aria-label={t('Chart range', 'Период графика', 'Період графіка')}
              className="inline-flex items-center rounded-xl bg-inset/80 border border-line p-0.5 text-[11px]"
            >
              {(
                [
                  ['week', t('7d', '7 дн.', '7 дн.')],
                  ['month', t('30d', '30 дн.', '30 дн.')],
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={period === tab}
                  onClick={() => onChangePeriod(tab)}
                  className={`px-2 py-1 rounded-[10px] font-medium transition-colors ${
                    period === tab ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {period === 'week' ? (
            <HatchedBarChart items={hatchedBars} height={128} />
          ) : (
            <CrispAreaChart
              data={monthTrendPoints}
              height={154}
              tone="accent"
              locale={locale}
              seriesLabel={t('Completion', 'Выполнение', 'Виконання')}
              formatValue={(v) => `${Math.round(v)}%`}
              formatAxisValue={(v) => `${Math.round(v)}%`}
              ariaLabel={t(
                '30-day task completion rate',
                'Выполнение задач за 30 дней',
                'Виконання завдань за 30 днів'
              )}
            />
          )}
        </BentoCard>

        {/* 2. Compact Focus & Next Deadline Card */}
        <BentoCard tone="tasks" className="p-4 space-y-2.5 shrink-0">
          <button
            type="button"
            onClick={() => (focusTask ? onSelectFocusTask(focusTask) : onFocusQuickAdd())}
            className="w-full text-left bento-inner p-3 flex items-center justify-between gap-3"
          >
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
                <Target className="w-3.5 h-3.5 bento-tone-icon" />
                {t('In Focus', 'В фокусе', 'У фокусі')}
              </div>
              <div className="text-[13px] font-medium text-ink truncate mt-0.5">
                {focusTask?.title ??
                  t(
                    'All caught up — add a task',
                    'Всё выполнено — добавить задачу',
                    'Усе виконано — додати завдання'
                  )}
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-muted tabular-nums shrink-0">
              <Clock className="w-3 h-3" />
              {focusTask?.scheduled_time ?? '—'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenCalendar}
            className="w-full text-left bento-inner p-3 flex items-center justify-between gap-3"
          >
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium text-muted">
                {t('Next Deadline', 'Ближайший дедлайн', 'Найближчий дедлайн')}
              </div>
              <div className="text-[13px] font-medium text-ink truncate mt-0.5">
                {upcomingTask
                  ? upcomingTask.title
                  : t('No upcoming deadlines', 'Нет ближайших дедлайнов', 'Немає найближчих дедлайнів')}
              </div>
            </div>
            <div className="rounded-xl bg-card border border-line px-2.5 py-1 text-center shrink-0">
              <div className="text-[12px] font-semibold text-ink tabular-nums">
                {upcomingTask ? nextDeadlineDate : '—'}
              </div>
              <div className="text-[10px] text-muted tabular-nums">
                {upcomingTask
                  ? `${daysLeft} ${t('d', 'дн.', 'дн.')}`
                  : t('Calendar', 'Календарь', 'Календар')}
              </div>
            </div>
          </button>
        </BentoCard>

        {/* 3. Projects & Tags Card */}
        <BentoCard
          tone="notes"
          className="p-4 flex-1 min-h-0 overflow-y-auto flex flex-col justify-between gap-3"
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink">
                {t('Projects & Tags', 'Проекты и теги', 'Проєкти та теги')}
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[11px] bg-inset border border-line text-muted tabular-nums">
                {weekTasksCount} {t('this week', 'за неделю', 'за тиждень')}
              </span>
            </div>

            {projectsSummary.length === 0 ? (
              <div className="bento-inner p-3 text-xs text-muted">
                {t(
                  'Add tags to group tasks by project.',
                  'Добавьте теги для группировки задач.',
                  'Додайте теги для групування завдань.'
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                {projectsSummary.map(({ tag, count }) => {
                  const active = selectedTagFilter === tag.id;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => onToggleTagFilter(tag.id)}
                      className={`w-full text-left bento-inner px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                        active ? 'border-accent-ink bg-card' : ''
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: tag.color }}
                        />
                        <span className="text-[12.5px] font-medium text-ink truncate">{tag.name}</span>
                      </span>
                      <span className="text-[11px] text-muted tabular-nums shrink-0">{count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onOpenCalendar}
              className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-info hover:underline"
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              {t('Open Calendar', 'Открыть календарь', 'Відкрити календар')}
            </button>
          </div>
        </BentoCard>
      </div>
    );
  }
);
ScheduleSidebarCard.displayName = 'ScheduleSidebarCard';
