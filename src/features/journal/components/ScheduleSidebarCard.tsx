import React, { memo, useCallback } from 'react';
import { Calendar as CalendarIcon, Check, Clock, Plus, Search } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { ActionTile } from '../../../components/bento/ActionTile';
import { BentoCard } from '../../../components/bento/BentoCard';
import { TrendAreaChart, TrendPoint } from '../../../components/bento/TrendAreaChart';
import { TaskWithDetails } from '../../../types/tasks';

export type TaskPeriodTab = 'today' | 'week' | 'month';
export type TaskFilterPill = 'all' | 'high' | 'medium' | 'done';

interface ScheduleSidebarCardProps {
  focusTask: TaskWithDetails | null;
  upcomingTask: TaskWithDetails | null;
  nextDeadlineDate: string;
  daysLeft: number;
  period: TaskPeriodTab;
  onChangePeriod: (tab: TaskPeriodTab) => void;
  periodDone: number;
  periodPending: number;
  onToggleDoneFilter: () => void;
  onResetFilter: () => void;
  showSearch: boolean;
  onToggleSearch: () => void;
  trendPoints: TrendPoint[];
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
    periodDone,
    periodPending,
    onToggleDoneFilter,
    onResetFilter,
    showSearch,
    onToggleSearch,
    trendPoints,
    onFocusQuickAdd,
    onOpenCalendar,
  }) => {
    const { locale } = usePreferences();
    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );

    return (
      <div className="lg:col-span-4 flex flex-col gap-4 min-h-0">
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
                onClick={onFocusQuickAdd}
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
                    {focusTask?.title ??
                      t('No pending tasks', 'Нет активных задач', 'Немає активних завдань')}
                  </div>
                  <div className="text-[10.5px] text-muted truncate mt-0.5">
                    {focusTask
                      ? t('Active Focus', 'В фокусе', 'У фокусі')
                      : t('All caught up', 'Всё выполнено', 'Усе виконано')}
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
                onClick={onOpenCalendar}
              />
              <button
                type="button"
                onClick={onOpenCalendar}
                className="flex-1 min-w-0 bento-inner p-3.5 text-left flex items-center justify-between gap-2 hover:border-accent-ink/50"
              >
                <div className="min-w-0">
                  <div className="text-[10px] text-muted">
                    {t('Next Deadline', 'Ближайший дедлайн', 'Найближчий дедлайн')}
                  </div>
                  <div className="text-sm font-semibold text-ink mt-0.5">{nextDeadlineDate}</div>
                  <div className="text-[10px] text-muted truncate">
                    {upcomingTask
                      ? upcomingTask.title
                      : t('No upcoming tasks', 'Нет будущих задач', 'Немає майбутніх завдань')}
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

        <BentoCard className="p-4 flex-1 min-h-0 space-y-3.5">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-sm font-medium text-ink">
                {t('Task Progress', 'Прогресс задач', 'Прогрес завдань')}
              </h3>
              <p className="text-[11px] text-muted mt-0.5">
                {t(
                  'Daily completion rate for the selected period',
                  'Процент выполнения за выбранный период',
                  'Відсоток виконання за обраний період'
                )}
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
                onClick={() => onChangePeriod(tab)}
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
                onClick={onToggleDoneFilter}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-accent/20 text-accent-ink border border-accent/60 hover:opacity-85 transition-opacity"
              >
                <Check className="w-3 h-3" />
                {t('Completed', 'Готово', 'Виконано')} ({periodDone})
              </button>
              <button
                type="button"
                onClick={onResetFilter}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-danger/10 text-danger border border-danger/40 hover:opacity-85 transition-opacity"
              >
                {t('Pending', 'В работе', 'В роботі')} ({periodPending})
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleSearch}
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
                onClick={onOpenCalendar}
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
    );
  }
);
ScheduleSidebarCard.displayName = 'ScheduleSidebarCard';
