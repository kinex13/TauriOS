import { dbClient } from '../db/client';
import { Reminder, ReminderOffsetUnit } from '../types/tasks';
import { BaseRepository } from './BaseRepository';

export function computeTriggerAtUtc(
  scheduledDate: string,
  scheduledTime: string | null,
  offsetValue: number,
  offsetUnit: ReminderOffsetUnit
): string {
  const timeStr = scheduledTime && /^\d{2}:\d{2}$/.test(scheduledTime) ? scheduledTime : '09:00';
  const [year, month, day] = scheduledDate.split('-').map(Number);
  const [hour, minute] = timeStr.split(':').map(Number);
  const target = new Date(year, month - 1, day, hour, minute, 0, 0);

  let msOffset = 0;
  if (offsetUnit === 'minutes') msOffset = offsetValue * 60 * 1000;
  else if (offsetUnit === 'hours') msOffset = offsetValue * 60 * 60 * 1000;
  else if (offsetUnit === 'days') msOffset = offsetValue * 24 * 60 * 60 * 1000;

  return new Date(target.getTime() - msOffset).toISOString();
}

class ReminderRepository extends BaseRepository<Reminder> {
  constructor() {
    super('reminders');
  }

  async createForTask(
    taskId: string,
    scheduledDate: string,
    scheduledTime: string | null,
    offsetValue: number,
    offsetUnit: ReminderOffsetUnit
  ): Promise<Reminder> {
    const base = this.createBaseFields();
    const triggerAt = computeTriggerAtUtc(scheduledDate, scheduledTime, offsetValue, offsetUnit);
    const reminder: Reminder = {
      ...base,
      task_id: taskId,
      offset_value: offsetValue,
      offset_unit: offsetUnit,
      trigger_at: triggerAt,
      is_triggered: 0,
      triggered_at: null,
    };

    await dbClient.execute(
      `INSERT INTO reminders (
        id, task_id, offset_value, offset_unit, trigger_at, is_triggered, triggered_at,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        reminder.id,
        reminder.task_id,
        reminder.offset_value,
        reminder.offset_unit,
        reminder.trigger_at,
        reminder.is_triggered,
        reminder.triggered_at,
        reminder.created_at,
        reminder.updated_at,
        reminder.deleted_at,
        reminder.sync_status,
      ]
    );
    return reminder;
  }

  async getRemindersForTasks(taskIds: string[]): Promise<Map<string, Reminder[]>> {
    const map = new Map<string, Reminder[]>();
    if (taskIds.length === 0) return map;

    const placeholders = taskIds.map((_, i) => `$${i + 1}`).join(', ');
    const rows = await dbClient.select<Reminder>(
      `SELECT * FROM reminders
       WHERE task_id IN (${placeholders}) AND deleted_at IS NULL
       ORDER BY trigger_at ASC`,
      taskIds
    );
    for (const row of rows) {
      const list = map.get(row.task_id) ?? [];
      list.push(row);
      map.set(row.task_id, list);
    }
    return map;
  }

  async findUpcoming(limit = 20): Promise<(Reminder & { task_title: string; scheduled_date: string })[]> {
    return dbClient.select(
      `SELECT r.*, t.title AS task_title, t.scheduled_date
       FROM reminders r
       INNER JOIN tasks t ON t.id = r.task_id
       WHERE r.deleted_at IS NULL AND t.deleted_at IS NULL AND r.is_triggered = 0 AND t.status != 'done'
       ORDER BY r.trigger_at ASC
       LIMIT $1`,
      [limit]
    );
  }
}

export const reminderRepository = new ReminderRepository();
