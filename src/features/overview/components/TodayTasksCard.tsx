import React, { memo, useCallback, useState } from 'react';
import { Bell, Check, ChevronRight, Plus } from 'lucide-react';
import { useTasksStore, useUIStore } from '../../../stores';
import { tr } from '../../../app/i18n';
import { BentoCard, CardHeader } from '../../../components/bento/BentoCard';
import { TaskWithDetails } from '../../../types/tasks';

interface TodayTasksCardProps {
  todayTasks: TaskWithDetails[];
  busy: boolean;
  className?: string;
  onToggleTask: (task: TaskWithDetails) => void;
  onQuickAdd: (title: string) => Promise<void>;
  onOpenBoard: () => void;
  onOpenComposer: () => void;
}

export const TodayTasksCard: React.FC<TodayTasksCardProps> = memo(
  ({
    todayTasks,
    busy,
    className = 'lg:col-span-7',
    onToggleTask,
    onQuickAdd,
    onOpenBoard,
    onOpenComposer,
  }) => {
    const locale = useUIStore((s) => s.locale);
    const navigate = useUIStore((s) => s.navigate);
    const [draft, setDraft] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );

    const doneCount = todayTasks.filter((tk) => tk.status === 'done').length;

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      const clean = draft.trim();
      if (!clean || submitting || busy) return;
      setSubmitting(true);
      try {
        await onQuickAdd(clean);
        setDraft('');
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <BentoCard tone="tasks" className={`${className} p-4 md:p-5 flex flex-col gap-3 min-h-0`}>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <span>{t('Today', 'Сегодня', 'Сьогодні')}</span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bento-tone-badge tabular-nums">
                {doneCount}/{todayTasks.length}
              </span>
            </span>
          }
          action={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenComposer}
                aria-label={t(
                  'New task with details',
                  'Новая задача с параметрами',
                  'Нове завдання з параметрами'
                )}
                title={t(
                  'New task with details',
                  'Новая задача с параметрами',
                  'Нове завдання з параметрами'
                )}
                className="w-8 h-8 rounded-xl bento-inner flex items-center justify-center text-muted hover:text-ink"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button type="button" onClick={onOpenBoard} className="soft-pill">
                {t('Tasks', 'Все задачи', 'Усі завдання')} <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          }
        />

        {/* Inline Quick Add */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          autoComplete="off"
          className="bento-inner search-shell px-3 py-2 flex items-center gap-2"
        >
          <Plus className="w-3.5 h-3.5 text-muted shrink-0" />
          <input
            type="text"
            value={draft}
            disabled={busy || submitting}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t(
              'Quick add task for today…',
              'Быстро добавить задачу на сегодня…',
              'Швидко додати завдання на сьогодні…'
            )}
            aria-label={t(
              'Quick add task for today',
              'Быстро добавить задачу на сегодня',
              'Швидко додати завдання на сьогодні'
            )}
            className="flex-1 min-w-0 bg-transparent text-[13px] text-ink placeholder:text-muted outline-none"
          />
          {draft.trim() && (
            <button
              type="submit"
              disabled={busy || submitting}
              className="px-2.5 py-1 rounded-lg bg-ink text-canvas text-[11px] font-medium hover:opacity-90 shrink-0"
            >
              {submitting ? '…' : t('Add', 'Добавить', 'Додати')}
            </button>
          )}
        </form>

        {todayTasks.length === 0 ? (
          <div className="bento-inner py-7 px-4 text-center flex flex-col items-center justify-center gap-1.5 flex-1 min-h-[136px]">
            <p className="text-[13px] text-muted">
              {t(
                'No tasks scheduled for today yet.',
                'На сегодня пока нет задач.',
                'На сьогодні поки немає завдань.'
              )}
            </p>
            <p className="text-[11.5px] text-faint">
              {t(
                'Type a task above and press Enter.',
                'Введите задачу в поле выше и нажмите Enter.',
                'Введіть завдання у полі вище та натисніть Enter.'
              )}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line max-h-[248px] overflow-y-auto pr-0.5 flex-1">
            {todayTasks.map((task) => {
              const done = task.status === 'done';
              return (
                <li key={task.id} className="bento-row px-2 py-2 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleTask(task)}
                    disabled={busy}
                    aria-label={
                      done
                        ? t('Mark as not done', 'Вернуть в работу', 'Повернути в роботу')
                        : t('Mark as done', 'Отметить выполненной', 'Позначити виконаним')
                    }
                    aria-pressed={done}
                    className={`w-[18px] h-[18px] rounded-[6px] border flex items-center justify-center shrink-0 transition-colors ${
                      done
                        ? 'bg-info border-info text-white'
                        : 'border-line bg-card/60 hover:border-accent-ink'
                    }`}
                  >
                    {done && <Check className="w-3 h-3" strokeWidth={2.75} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      useTasksStore.getState().setTargetTaskDate(task.scheduled_date);
                      useTasksStore.getState().setTargetTaskId(task.id);
                      navigate('tasks');
                    }}
                    className={`flex-1 min-w-0 text-left text-[13.5px] truncate hover:underline ${
                      done ? 'line-through text-muted' : 'text-ink'
                    }`}
                  >
                    {task.title}
                  </button>
                  {task.tags.slice(0, 1).map((tag) => (
                    <span
                      key={tag.id}
                      className="hidden sm:inline px-1.5 py-0.5 rounded-md bg-inset text-[11px] text-muted shrink-0"
                    >
                      #{tag.name.toLowerCase()}
                    </span>
                  ))}
                  {task.reminders.length > 0 && <Bell className="w-3.5 h-3.5 text-faint shrink-0" />}
                  {task.scheduled_time && (
                    <span className="text-[11.5px] text-muted tabular-nums shrink-0">
                      {task.scheduled_time}
                    </span>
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
