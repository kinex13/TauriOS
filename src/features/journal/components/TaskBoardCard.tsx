import React, { memo, useCallback } from 'react';
import { addDays, format, parseISO, subDays } from 'date-fns';
import { motion } from 'framer-motion';
import { ArrowRightCircle, Check, ChevronLeft, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import { getDateFnsLocale, tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SoftSelect, SoftTimeSelect } from '../../../components/ui/SoftSelect';
import { Tag, TaskPriority, TaskWithDetails } from '../../../types/tasks';
import { TaskFilterPill } from './ScheduleSidebarCard';

interface TaskBoardCardProps {
  selectedDate: string;
  onChangeDate: (iso: string) => void;
  tasks: TaskWithDetails[];
  visibleTasks: TaskWithDetails[];
  tags: Tag[];
  unfinishedCount: number;
  filter: TaskFilterPill;
  onChangeFilter: (f: TaskFilterPill) => void;
  selectedTagFilter: string;
  onClearTagFilter: () => void;
  showSearch: boolean;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  loading: boolean;
  pendingAction: string | null;
  quickFlash: boolean;
  quickTitle: string;
  onChangeQuickTitle: (v: string) => void;
  quickPriority: TaskPriority;
  onChangeQuickPriority: (v: TaskPriority) => void;
  quickTagId: string;
  onChangeQuickTagId: (v: string) => void;
  quickTime: string;
  onChangeQuickTime: (v: string) => void;
  onQuickAdd: (e: React.FormEvent) => void;
  onToggleDone: (task: TaskWithDetails) => void;
  onSelectTask: (task: TaskWithDetails) => void;
  onDelete: (id: string) => void;
  onRollover: () => void;
}

export const TaskBoardCard: React.FC<TaskBoardCardProps> = memo(
  ({
    selectedDate,
    onChangeDate,
    tasks,
    visibleTasks,
    tags,
    unfinishedCount,
    filter,
    onChangeFilter,
    selectedTagFilter,
    onClearTagFilter,
    showSearch,
    searchQuery,
    onChangeSearchQuery,
    loading,
    pendingAction,
    quickFlash,
    quickTitle,
    onChangeQuickTitle,
    quickPriority,
    onChangeQuickPriority,
    quickTagId,
    onChangeQuickTagId,
    quickTime,
    onChangeQuickTime,
    onQuickAdd,
    onToggleDone,
    onSelectTask,
    onDelete,
    onRollover,
  }) => {
    const { locale } = usePreferences();
    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );
    const dfLocale = getDateFnsLocale(locale);

    const priorityLabel = (p: TaskPriority) => {
      if (p === 'urgent') return t('Urgent', 'Срочно', 'Терміново');
      if (p === 'high') return t('High', 'Высокий', 'Високий');
      if (p === 'medium') return t('Medium', 'Средний', 'Середній');
      return t('Low', 'Низкий', 'Низький');
    };

    const priorityBadge = (p: TaskPriority) => {
      if (p === 'urgent' || p === 'high') return 'bg-danger/10 text-danger border-danger/40';
      if (p === 'medium') return 'bg-warn/15 text-warn border-warn/40';
      return 'bg-inset text-muted border-line';
    };

    return (
      <BentoCard className="lg:col-span-4 p-4 flex flex-col gap-3.5 min-h-0">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-line/70">
          <span className="text-sm font-medium text-ink">
            {t('Task Board & Backlog', 'Список задач', 'Список завдань')}
          </span>
          <div className="flex items-center gap-1 text-xs text-muted">
            <button
              type="button"
              disabled={!!pendingAction}
              aria-label={t('Previous day', 'Предыдущий день', 'Попередній день')}
              onClick={() => onChangeDate(format(subDays(parseISO(selectedDate), 1), 'yyyy-MM-dd'))}
              className="p-1 rounded-md hover:bg-inset hover:text-ink"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeDate(format(new Date(), 'yyyy-MM-dd'))}
              disabled={!!pendingAction}
              className="px-2 py-0.5 rounded-md hover:bg-inset text-[11px] font-medium text-ink"
            >
              {selectedDate === format(new Date(), 'yyyy-MM-dd')
                ? t('Today', 'Сегодня', 'Сьогодні')
                : format(parseISO(selectedDate), 'dd MMM', { locale: dfLocale })}
            </button>
            <button
              type="button"
              disabled={!!pendingAction}
              aria-label={t('Next day', 'Следующий день', 'Наступний день')}
              onClick={() => onChangeDate(format(addDays(parseISO(selectedDate), 1), 'yyyy-MM-dd'))}
              className="p-1 rounded-md hover:bg-inset hover:text-ink"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-ink">
            {selectedDate === format(new Date(), 'yyyy-MM-dd')
              ? t("Today's Tasks", 'Задачи на сегодня', 'Завдання на сьогодні')
              : `${format(parseISO(selectedDate), 'dd MMM', { locale: dfLocale })} · ${t('Tasks', 'Задачи', 'Завдання')}`}
          </h3>
          <div className="flex items-center gap-2">
            {unfinishedCount > 0 && (
              <button
                type="button"
                onClick={onRollover}
                disabled={!!pendingAction}
                title={t(
                  'Move unfinished tasks to tomorrow',
                  'Перенести невыполненные на завтра',
                  'Перенести невиконані на завтра'
                )}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-info/10 text-info border border-info/40 hover:opacity-85 transition-opacity"
              >
                <ArrowRightCircle className="w-3 h-3" />
                {t('Rollover', 'Перенести', 'Перенести')} ({unfinishedCount})
              </button>
            )}
            <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-inset border border-line text-ink tabular-nums">
              {String(tasks.length).padStart(2, '0')} {t('Tasks', 'Задач', 'Завд.')}
            </span>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', t('All', 'Все', 'Всі')],
                ['high', t('High', 'Высокий', 'Високий')],
                ['medium', t('Medium', 'Средний', 'Середній')],
                ['done', t('Done', 'Готово', 'Готово')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeFilter(id)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors border ${
                  filter === id
                    ? 'bg-ink text-canvas border-ink'
                    : 'bg-transparent text-muted border-line hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
            {selectedTagFilter && (
              <button
                type="button"
                onClick={onClearTagFilter}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-accent/20 text-accent-ink border border-accent/60"
              >
                #{tags.find((tg) => tg.id === selectedTagFilter)?.name ?? 'Tag'}
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          {showSearch && (
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              placeholder={t('Filter tasks...', 'Фильтр задач...', 'Фільтр завдань...')}
              className="bg-inset border border-line rounded-lg px-2.5 py-1 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
          )}
        </div>

        {/* Task List */}
        <div className="divide-y divide-line flex-1 min-h-0 max-h-[60vh] xl:max-h-none overflow-y-auto pr-0.5 pb-5 scroll-fade-y">
          {loading && tasks.length === 0 ? (
            <p role="status" className="py-10 text-center text-xs text-muted">
              {t('Loading tasks…', 'Загрузка задач…', 'Завантаження завдань…')}
            </p>
          ) : visibleTasks.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted">
              {t(
                'No tasks match this view. Add one below and press Enter.',
                'Задач нет. Добавьте новую задачу ниже.',
                'Завдань немає. Додайте нове завдання нижче.'
              )}
            </div>
          ) : (
            visibleTasks.map((task) => {
              const isDone = task.status === 'done';
              return (
                <div
                  key={task.id}
                  className="group bento-row px-2.5 py-3 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.85 }}
                      onClick={() => onToggleDone(task)}
                      disabled={!!pendingAction || task.status === 'deferred'}
                      aria-label={isDone ? `Mark ${task.title} as pending` : `Complete ${task.title}`}
                      aria-pressed={isDone}
                      className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                        isDone ? 'bg-ink border-ink text-canvas' : 'border-line hover:border-accent-ink'
                      }`}
                    >
                      {isDone && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </motion.button>

                    <button
                      type="button"
                      onClick={() => onSelectTask(task)}
                      className="flex-1 min-w-0 text-left space-y-1.5"
                    >
                      <div
                        className={`text-[13px] font-medium leading-snug ${isDone ? 'line-through text-muted' : 'text-ink'}`}
                      >
                        {task.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                        <span
                          className={`px-2 py-0.5 rounded-md border font-medium ${priorityBadge(task.priority)}`}
                        >
                          {priorityLabel(task.priority)}
                        </span>
                        {task.status === 'in_progress' && (
                          <span className="px-2 py-0.5 rounded-md bg-info/10 text-info border border-info/40 font-medium">
                            {t('In Progress', 'В процессе', 'В процесі')}
                          </span>
                        )}
                        {isDone && (
                          <span className="px-2 py-0.5 rounded-md bg-accent/20 text-accent-ink border border-accent/60 font-medium">
                            {t('Completed', 'Выполнено', 'Виконано')}
                          </span>
                        )}
                        {task.status === 'deferred' && (
                          <span className="text-muted">
                            {t('Moved to next day', 'Перенесено на завтра', 'Перенесено на завтра')}
                          </span>
                        )}
                        {task.scheduled_time && (
                          <span className="text-muted tabular-nums">{task.scheduled_time}</span>
                        )}
                        {task.tags.map((tg) => (
                          <span
                            key={tg.id}
                            className="px-2 py-0.5 rounded-md bg-inset text-muted border border-line"
                          >
                            #{tg.name.toLowerCase()}
                          </span>
                        ))}
                      </div>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDelete(task.id)}
                    disabled={!!pendingAction}
                    className="p-1 rounded-md text-faint hover:text-danger opacity-60 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                    title={t('Delete task', 'Удалить задачу', 'Видалити завдання')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Quick Add Task Bar */}
        <form
          onSubmit={onQuickAdd}
          autoComplete="off"
          className={`bento-inner search-shell p-3 space-y-2.5 border-dashed transition-colors ${
            quickFlash ? 'border-accent-ink bg-card' : 'border-line'
          }`}
        >
          <fieldset disabled={!!pendingAction} className="space-y-2.5 disabled:opacity-50">
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-muted shrink-0" />
              <input
                id="quick-add-task-input"
                type="text"
                value={quickTitle}
                onChange={(e) => onChangeQuickTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    onQuickAdd(e as unknown as React.FormEvent);
                  }
                }}
                placeholder={t('Quick add task...', 'Быстрая задача...', 'Швидке завдання...')}
                aria-label={t('New task title', 'Название задачи', 'Назва завдання')}
                className="flex-1 min-w-0 bg-transparent text-xs text-ink placeholder:text-muted outline-none"
              />
              {pendingAction === 'add' ? (
                <span className="pointer-events-none select-none shrink-0 text-[11px] font-medium text-muted/60">
                  {t('Saving…', 'Сохранение…', 'Збереження…')}
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none select-none shrink-0 text-[11px] font-medium transition-opacity ${
                    quickTitle.trim() ? 'text-muted/75' : 'text-muted/40'
                  }`}
                >
                  ↵ Enter
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line/60 text-[10.5px]">
              <SoftSelect<TaskPriority>
                variant="compact"
                fullWidth={false}
                value={quickPriority}
                ariaLabel={t('Task priority', 'Приоритет задачи', 'Пріоритет завдання')}
                onChange={onChangeQuickPriority}
                menuMinWidth={130}
                options={[
                  { value: 'urgent', label: t('Urgent', 'Срочно', 'Терміново'), dotColor: '#E27C66' },
                  { value: 'high', label: t('High', 'Высокий', 'Високий'), dotColor: '#D6983C' },
                  { value: 'medium', label: t('Medium', 'Средний', 'Середній'), dotColor: '#7CBE8E' },
                  { value: 'low', label: t('Low', 'Низкий', 'Низький'), dotColor: '#9CA3AF' },
                ]}
              />

              <SoftSelect
                variant="compact"
                fullWidth={false}
                value={quickTagId}
                ariaLabel={t('Task tag', 'Тег задачи', 'Тег завдання')}
                onChange={onChangeQuickTagId}
                menuMinWidth={150}
                options={[
                  { value: '', label: t('No tag', 'Без тега', 'Без тегу') },
                  ...tags.map((tg) => ({ value: tg.id, label: `#${tg.name}`, dotColor: tg.color })),
                ]}
              />

              <SoftTimeSelect
                variant="compact"
                fullWidth={false}
                value={quickTime}
                onChange={onChangeQuickTime}
                ariaLabel={t('Task time', 'Время задачи', 'Час завдання')}
                emptyLabel={t('No time', 'Без времени', 'Без часу')}
              />
            </div>
          </fieldset>
        </form>
      </BentoCard>
    );
  }
);
TaskBoardCard.displayName = 'TaskBoardCard';
