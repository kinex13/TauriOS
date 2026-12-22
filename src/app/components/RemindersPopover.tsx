import React, { memo, useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell } from 'lucide-react';
import { isTauriRuntime } from '../../db/client';
import { reminderRepository } from '../../repositories/ReminderRepository';
import { Reminder } from '../../types/tasks';
import { useTasksStore, useUIStore } from '../../stores';
import { tr } from '../i18n';

type UpcomingReminder = Reminder & { task_title: string; scheduled_date: string };

export const RemindersPopover: React.FC<{ onNavigateTasks: () => void }> = memo(({ onNavigateTasks }) => {
  const locale = useUIStore((s) => s.locale);
  const revision = useUIStore((s) => s.revision);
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

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={tr(locale, 'Reminders', 'Напоминания', 'Нагадування')}
        aria-expanded={open}
        title={
          upcomingRemindersCount > 0
            ? `${upcomingRemindersCount} ${tr(locale, 'upcoming reminders', 'напоминаний', 'нагадувань')}`
            : tr(locale, 'Reminders', 'Напоминания', 'Нагадування')
        }
        className="glass-bar relative w-10 h-10 rounded-2xl border flex items-center justify-center text-muted hover:text-ink hover:border-line transition-colors"
      >
        <Bell className="w-[17px] h-[17px]" strokeWidth={1.75} />
        {upcomingRemindersCount > 0 && (
          <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-accent ring-2 ring-card" />
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ duration: 0.17, ease: [0.16, 1, 0.3, 1] }}
            style={{ willChange: 'transform, opacity', transformOrigin: 'top right' }}
            className="glass-bar absolute right-0 z-50 mt-2 w-72 rounded-2xl border shadow-pop p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-medium text-ink">
                {tr(locale, 'Upcoming Reminders', 'Напоминания', 'Нагадування')}
              </span>
              <span className="text-[11px] text-muted tabular">{upcomingRemindersCount}</span>
            </div>

            {loading && items.length === 0 ? (
              <p className="px-1 py-3 text-xs text-muted">…</p>
            ) : items.length === 0 ? (
              <p className="px-1 py-3 text-xs text-muted">
                {tr(
                  locale,
                  'No upcoming reminders.',
                  'Нет активных напоминаний.',
                  'Немає активних нагадувань.'
                )}
              </p>
            ) : (
              <ul className="divide-y divide-line max-h-56 overflow-y-auto">
                {items.map((r) => (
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
                      className="w-full text-left bento-row px-2 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="min-w-0">
                        <span className="block text-xs text-ink truncate">{r.task_title}</span>
                        <span className="block text-[11px] text-muted">
                          {format(new Date(r.trigger_at), 'dd MMM · HH:mm')}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNavigateTasks();
              }}
              className="w-full h-8 rounded-xl bg-inset border border-line/70 text-xs text-ink hover:border-accent-ink/50 transition-colors"
            >
              {tr(
                locale,
                'Open Tasks & Calendar',
                'Открыть задачи и календарь',
                'Відкрити завдання й календар'
              )}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});
RemindersPopover.displayName = 'RemindersPopover';
