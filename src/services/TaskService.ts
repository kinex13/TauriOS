import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  format,
  isAfter,
  isBefore,
  parseISO,
} from 'date-fns';
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';
import { isTauriRuntime } from '../db/client';
import { Locale } from '../app/navigation';
import { tr } from '../app/i18n';
import { taskRepository } from '../repositories/TaskRepository';
import { TaskWithDetails } from '../types/tasks';

class TaskService {
  /**
   * Moves all unfinished tasks ('todo' | 'in_progress') from `fromDate` to `toDate`
   * by marking originals as 'deferred' and creating linked tasks for `toDate`.
   */
  async rolloverUnfinishedTasks(fromDate: string, toDate?: string): Promise<number> {
    const targetDate = toDate ?? format(addDays(parseISO(fromDate), 1), 'yyyy-MM-dd');
    const tasks = await taskRepository.findByDate(fromDate);
    const unfinished = tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress');

    for (const task of unfinished) {
      await taskRepository.updateStatus(task.id, 'deferred');
      await taskRepository.create(
        {
          title: task.title,
          description: task.description,
          status: 'todo',
          priority: task.priority,
          scheduled_date: targetDate,
          scheduled_time: task.scheduled_time,
          recurrence_rule: 'none',
          tag_ids: task.tags.map((tag) => tag.id),
        },
        task.id
      );
    }

    return unfinished.length;
  }

  /**
   * Loads concrete tasks in [startDate, endDate] and expands recurring tasks into
   * virtual occurrences for calendar views (month, week, year-ahead list).
   */
  async getCalendarTasks(startDate: string, endDate: string): Promise<TaskWithDetails[]> {
    const [concrete, recurringTemplates] = await Promise.all([
      taskRepository.findByDateRange(startDate, endDate),
      taskRepository.findRecurringTemplates(),
    ]);

    const result: TaskWithDetails[] = [...concrete];
    const seenKeys = new Set(concrete.map((t) => `${t.id}:${t.scheduled_date}`));

    const rangeStart = parseISO(startDate);
    const rangeEnd = parseISO(endDate);

    for (const tpl of recurringTemplates) {
      const interval = Math.max(1, tpl.recurrence_interval || 1);
      const endLimit = tpl.recurrence_end_date ? parseISO(tpl.recurrence_end_date) : rangeEnd;
      const effectiveEnd = isBefore(endLimit, rangeEnd) ? endLimit : rangeEnd;

      let cursor = parseISO(tpl.scheduled_date);
      let guard = 0;

      while (!isAfter(cursor, effectiveEnd) && guard < 400) {
        guard++;
        if (!isBefore(cursor, rangeStart)) {
          const occDate = format(cursor, 'yyyy-MM-dd');
          const key = `${tpl.id}:${occDate}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            result.push({
              ...tpl,
              scheduled_date: occDate,
              status: 'todo',
              isVirtualOccurrence: true,
            });
          }
        }

        if (tpl.recurrence_rule === 'daily') cursor = addDays(cursor, interval);
        else if (tpl.recurrence_rule === 'weekly') cursor = addWeeks(cursor, interval);
        else if (tpl.recurrence_rule === 'monthly') cursor = addMonths(cursor, interval);
        else if (tpl.recurrence_rule === 'yearly') cursor = addYears(cursor, interval);
        else break;
      }
    }

    return result.sort((a, b) => {
      if (a.scheduled_date !== b.scheduled_date) {
        return a.scheduled_date.localeCompare(b.scheduled_date);
      }
      return (a.scheduled_time ?? '99:99').localeCompare(b.scheduled_time ?? '99:99');
    });
  }

  async ensureNotificationPermission(): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    let granted = await isPermissionGranted();
    if (!granted) {
      const permission = await requestPermission();
      granted = permission === 'granted';
    }
    return granted;
  }

  async sendTestNotification(locale: Locale = 'ru'): Promise<boolean> {
    const granted = await this.ensureNotificationPermission();
    if (!granted) return false;
    sendNotification({
      title: tr(
        locale,
        'Tauri OS — Notifications active',
        'Tauri OS — Уведомления активны',
        'Tauri OS — Сповіщення активні'
      ),
      body: tr(
        locale,
        'Background reminders work even when the app is minimized to tray.',
        'Фоновые напоминания работают, даже когда приложение свернуто в трей.',
        'Фонові нагадування працюють, навіть коли додаток згорнуто в трей.'
      ),
    });
    return true;
  }
}

export const taskService = new TaskService();
