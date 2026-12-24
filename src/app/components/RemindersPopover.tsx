import React, { memo, useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Calendar, CheckSquare } from 'lucide-react';
import { isTauriRuntime } from '../../db/client';
import { reminderRepository } from '../../repositories/ReminderRepository';
import { Reminder } from '../../types/tasks';
import { useTasksStore, useUIStore } from '../../stores';
import { tr } from '../i18n';

type UpcomingReminder = Reminder & { task_title: string; scheduled_date: string };

interface RemindersPopoverProps {
  onNavigateTasks: () => void;
  onNavigateCalendar?: () => void;
}

export const RemindersPopover: React.FC<RemindersPopoverProps> = memo(
  ({ onNavigateTasks, onNavigateCalendar }) => {
    const locale = useUIStore((s) => s.locale);
    const revision = useUIStore((s) => s.revision);
    const navigate = useUIStore((s) => s.navigate);
    const upcomingRemindersCount = useTasksStore((s) => s.snapshot.upcomingRemindersCount);
    const lastReminderTriggeredAt = useTasksStore((s) => s.lastReminderTriggeredAt);
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<UpcomingReminder[]>([]);
    const [loading, setLoading] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      if (!open) return;
      const onDown = (e: MouseEvent) => {
        if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setOpen(false);
      };
      window.addEventListener('mousedown', onDown);
      window.addEventListener('keydown', onKey);
      return () => {
        window.removeEventListener('mousedown', onDown);
        window.removeEventListener('keydown', onKey);
      };
    }, [open]);

    const toggleOpen = () => {
      const next = !open;
      setOpen(next);
      if (next && isTauriRuntime()) {
        setLoading(true);
        void reminderRepository
          .findUpcoming(6)
          .then(setItems)
          .catch(() => setItems([]))
          .finally(() => setLoading(false));
      }
    };

    useEffect(() => {
      if (!open || !isTauriRuntime()) return;
      void reminderRepository
        .findUpcoming(6)
        .then(setItems)
        .catch(() => {});
    }, [revision, lastReminderTriggeredAt, open]);

    const openCalendar = () => {
      setOpen(false);
      if (onNavigateCalendar) onNavigateCalendar();
      else navigate('calendar');
    };

    return (
      <div ref={wrapRef} className="sm:relative">
        <button
          type="button"
          onClick={toggleOpen}
          aria-label={tr(locale, 'Reminders', 'Напоминания', 'Нагадування')}
          aria-expanded={open}
          title={
            upcomingRemindersCount > 0
              ? `${upcomingRemindersCount} ${tr(locale, 'upcoming reminders', 'активных напоминаний', 'активних нагадувань')}`
              : tr(locale, 'Reminders', 'Напоминания', 'Нагадування')
          }
          className="relative w-8 h-8 rounded-xl flex items-center justify-center text-muted hover:text-ink hover:bg-inset/80 transition-colors"
        >
          <Bell className="w-[16px] h-[16px]" strokeWidth={1.75} />
          {upcomingRemindersCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-accent-ink ring-2 ring-card" />
          )}
        </button>

        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              style={{ willChange: 'transform, opacity', transformOrigin: 'top right' }}
              className="glass-popover absolute right-3 sm:right-0 z-[100] mt-2 w-80 max-h-[calc(100dvh-120px)] overflow-y-auto max-w-[calc(100vw-24px)] rounded-[20px] border border-line/70 shadow-pop p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between px-1">
                <span className="text-[12.5px] font-medium text-ink">
                  {tr(locale, 'Upcoming reminders', 'Ближайшие напоминания', 'Найближчі нагадування')}
                </span>
                <span className="text-[11px] font-medium text-muted tabular-nums px-1.5 py-0.5 rounded-md bg-inset/80">
                  {upcomingRemindersCount}
                </span>
              </div>

              {loading && items.length === 0 ? (
                <p className="px-2 py-5 text-center text-xs text-muted">
                  {tr(locale, 'Loading reminders…', 'Загрузка напоминаний…', 'Завантаження нагадувань…')}
                </p>
              ) : items.length === 0 ? (
                <div className="rounded-xl bg-inset/50 border border-line/50 px-3 py-5 text-center space-y-1">
                  <Bell className="w-4 h-4 text-faint mx-auto" strokeWidth={1.6} aria-hidden="true" />
                  <p className="text-xs font-medium text-ink">
                    {tr(
                      locale,
                      'No upcoming reminders',
                      'Нет активных напоминаний',
                      'Немає активних нагадувань'
                    )}
                  </p>
                  <p className="text-[11px] text-muted">
                    {tr(
                      locale,
                      'Schedule a task in Calendar to get notified.',
                      'Запланируйте событие в календаре, чтобы получить уведомление.',
                      'Заплануйте подію в календарі, щоб отримати сповіщення.'
                    )}
                  </p>
                </div>
              ) : (
                <ul className="space-y-1 max-h-60 overflow-y-auto">
                  {items.map((r) => {
                    const triggerDate = new Date(r.trigger_at);
                    const validDate = !Number.isNaN(triggerDate.getTime());
                    return (
                      <li key={r.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            if (r.scheduled_date) {
                              useTasksStore.getState().setTargetTaskDate(r.scheduled_date);
                            }
                            onNavigateTasks();
                          }}
                          className="w-full text-left rounded-xl px-2.5 py-2 hover:bg-inset transition-colors flex items-center justify-between gap-2.5"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-[12.5px] font-medium text-ink truncate">
                              {r.task_title}
                            </span>
                            {validDate && (
                              <span className="block text-[11px] text-muted tabular-nums mt-0.5">
                                {format(triggerDate, 'dd MMM')}
                              </span>
                            )}
                          </span>
                          {validDate && (
                            <span className="text-[11.5px] font-medium text-muted tabular-nums shrink-0">
                              {format(triggerDate, 'HH:mm')}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onNavigateTasks();
                  }}
                  className="h-8 rounded-xl bg-inset/80 border border-line/60 text-xs font-medium text-ink hover:border-line transition-colors flex items-center justify-center gap-1.5"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-muted" />
                  {tr(locale, 'Tasks', 'Задачи', 'Завдання')}
                </button>
                <button
                  type="button"
                  onClick={openCalendar}
                  className="h-8 rounded-xl bg-inset/80 border border-line/60 text-xs font-medium text-ink hover:border-line transition-colors flex items-center justify-center gap-1.5"
                >
                  <Calendar className="w-3.5 h-3.5 text-accent-ink" />
                  {tr(locale, 'Calendar', 'Календарь', 'Календар')}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }
);
RemindersPopover.displayName = 'RemindersPopover';
