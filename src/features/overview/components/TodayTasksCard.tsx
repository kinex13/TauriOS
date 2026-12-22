import React, { memo, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Bell, Check, ChevronRight, Plus } from 'lucide-react';
import { useTasksStore, useUIStore } from '../../../stores';
import { tr } from '../../../app/i18n';
import { BentoCard, CardHeader } from '../../../components/bento/BentoCard';
import { TaskWithDetails } from '../../../types/tasks';

interface TodayTasksCardProps {
  todayTasks: TaskWithDetails[];
  busy: boolean;
  onToggleTask: (task: TaskWithDetails) => void;
  onOpenBoard: () => void;
  onOpenComposer: () => void;
}

export const TodayTasksCard: React.FC<TodayTasksCardProps> = memo(
  ({ todayTasks, busy, onToggleTask, onOpenBoard, onOpenComposer }) => {
    const locale = useUIStore((s) => s.locale);
    const navigate = useUIStore((s) => s.navigate);
    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );

    return (
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-4 p-5 flex flex-col gap-3">
        <CardHeader
          title={t("Today's Tasks", 'Задачи на сегодня', 'Завдання на сьогодні')}
          action={
            <button type="button" onClick={onOpenBoard} className="soft-pill hover:text-ink">
              {t('Board', 'Доска', 'Дошка')} <ChevronRight className="w-3.5 h-3.5" />
            </button>
          }
        />
        {todayTasks.length === 0 ? (
          <button
            type="button"
            onClick={onOpenComposer}
            className="bento-inner py-8 text-sm text-muted flex items-center justify-center gap-2 hover:text-ink"
          >
            <Plus className="w-4 h-4" />{' '}
            {t(
              'Nothing planned — add task',
              'Пока пусто — добавить задачу',
              'Поки порожньо — додати завдання'
            )}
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
                    onClick={() => onToggleTask(task)}
                    disabled={busy}
                    aria-label={
                      done
                        ? t('Mark as not done', 'Вернуть в работу', 'Повернути в роботу')
                        : t('Mark as done', 'Отметить выполненной', 'Позначити виконаним')
                    }
                    className={`w-[18px] h-[18px] rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      done ? 'bg-ink border-ink text-canvas' : 'border-line hover:border-accent-ink'
                    }`}
                  >
                    {done && <Check className="w-3 h-3" strokeWidth={3} />}
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => {
                      useTasksStore.getState().setTargetTaskDate(task.scheduled_date);
                      useTasksStore.getState().setTargetTaskId(task.id);
                      navigate('tasks');
                    }}
                    className={`flex-1 min-w-0 text-left text-[13.5px] truncate hover:underline ${done ? 'line-through text-muted' : ''}`}
                  >
                    {task.title}
                  </button>
                  {task.tags.slice(0, 1).map((tag) => (
                    <span key={tag.id} className="hidden sm:inline text-[11px] text-muted shrink-0">
                      #{tag.name.toLowerCase()}
                    </span>
                  ))}
                  {task.reminders.length > 0 && <Bell className="w-3.5 h-3.5 text-faint shrink-0" />}
                  {task.scheduled_time && (
                    <span className="text-[11.5px] text-muted tabular shrink-0">{task.scheduled_time}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </BentoCard>
    );
  }
);
TodayTasksCard.displayName = 'TodayTasksCard';
