import { dbClient } from '../db/client';
import { nowUtcIso } from '../types/common';
import {
  CreateTaskInput,
  Tag,
  Task,
  TaskStatus,
  TaskWithDetails,
  UpdateTaskInput,
} from '../types/tasks';
import { BaseRepository } from './BaseRepository';
import { reminderRepository } from './ReminderRepository';

// Keep relation queries bounded for SQLite builds with lower bind limits.
const TASK_DETAILS_BATCH_SIZE = 500;

class TagRepository extends BaseRepository<Tag> {
  constructor() {
    super('tags');
  }

  async create(name: string, color = '#6366f1'): Promise<Tag> {
    const trimmed = name.trim();
    const existing = await dbClient.select<Tag>(
      `SELECT * FROM tags WHERE lower(name) = lower($1) AND deleted_at IS NULL LIMIT 1`,
      [trimmed]
    );
    if (existing[0]) return existing[0];

    const base = this.createBaseFields();
    await dbClient.execute(
      `INSERT INTO tags (id, name, color, created_at, updated_at, deleted_at, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [base.id, trimmed, color, base.created_at, base.updated_at, base.deleted_at, base.sync_status]
    );
    return { ...base, name: trimmed, color };
  }

  async getTagsForTasks(taskIds: string[]): Promise<Map<string, Tag[]>> {
    const map = new Map<string, Tag[]>();
    if (taskIds.length === 0) return map;

    const placeholders = taskIds.map((_, i) => `$${i + 1}`).join(', ');
    const rows = await dbClient.select<Tag & { task_id: string }>(
      `SELECT t.*, tt.task_id
       FROM tags t
       INNER JOIN task_tags tt ON tt.tag_id = t.id
       WHERE tt.task_id IN (${placeholders})
         AND tt.deleted_at IS NULL
         AND t.deleted_at IS NULL`,
      taskIds
    );

    for (const row of rows) {
      const list = map.get(row.task_id) ?? [];
      list.push({
        id: row.id,
        name: row.name,
        color: row.color,
        created_at: row.created_at,
        updated_at: row.updated_at,
        deleted_at: row.deleted_at,
        sync_status: row.sync_status,
      });
      map.set(row.task_id, list);
    }
    return map;
  }

  async setTaskTags(taskId: string, tagIds: string[]): Promise<void> {
    const now = nowUtcIso();
    // Soft-delete existing links
    await dbClient.execute(
      `UPDATE task_tags SET deleted_at = $1, updated_at = $1, sync_status = 'pending'
       WHERE task_id = $2 AND deleted_at IS NULL`,
      [now, taskId]
    );

    for (const tagId of new Set(tagIds)) {
      const base = this.createBaseFields();
      await dbClient.execute(
        `INSERT INTO task_tags (id, task_id, tag_id, created_at, updated_at, deleted_at, sync_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [base.id, taskId, tagId, base.created_at, base.updated_at, base.deleted_at, base.sync_status]
      );
    }
  }
}

export const tagRepository = new TagRepository();

class TaskRepository extends BaseRepository<Task> {
  constructor() {
    super('tasks');
  }

  async create(input: CreateTaskInput, rolledOverFromId: string | null = null): Promise<Task> {
    const base = this.createBaseFields();
    const task: Task = {
      ...base,
      title: input.title.trim(),
      description: input.description ?? null,
      status: input.status ?? 'todo',
      priority: input.priority ?? 'medium',
      scheduled_date: input.scheduled_date,
      scheduled_time: input.scheduled_time ?? null,
      completed_at: input.status === 'done' ? base.created_at : null,
      rolled_over_from_id: rolledOverFromId,
      recurrence_rule: input.recurrence_rule ?? 'none',
      recurrence_interval: input.recurrence_interval ?? 1,
      recurrence_end_date: input.recurrence_end_date ?? null,
      recurrence_parent_id: null,
    };

    await dbClient.execute(
      `INSERT INTO tasks (
        id, title, description, status, priority, scheduled_date, scheduled_time,
        completed_at, rolled_over_from_id, recurrence_rule, recurrence_interval,
        recurrence_end_date, recurrence_parent_id,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        task.id,
        task.title,
        task.description,
        task.status,
        task.priority,
        task.scheduled_date,
        task.scheduled_time,
        task.completed_at,
        task.rolled_over_from_id,
        task.recurrence_rule,
        task.recurrence_interval,
        task.recurrence_end_date,
        task.recurrence_parent_id,
        task.created_at,
        task.updated_at,
        task.deleted_at,
        task.sync_status,
      ]
    );

    if (input.tag_ids && input.tag_ids.length > 0) {
      await tagRepository.setTaskTags(task.id, input.tag_ids);
    }

    if (input.reminder) {
      await reminderRepository.createForTask(
        task.id,
        task.scheduled_date,
        task.scheduled_time,
        input.reminder.offset_value,
        input.reminder.offset_unit
      );
    }

    return task;
  }

  async update(id: string, input: UpdateTaskInput): Promise<void> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    const push = (col: string, val: unknown) => {
      fields.push(`${col} = $${idx++}`);
      values.push(val);
    };

    if (input.title !== undefined) push('title', input.title.trim());
    if (input.description !== undefined) push('description', input.description);
    if (input.status !== undefined) {
      push('status', input.status);
      push('completed_at', input.status === 'done' ? nowUtcIso() : null);
    }
    if (input.priority !== undefined) push('priority', input.priority);
    if (input.scheduled_date !== undefined) push('scheduled_date', input.scheduled_date);
    if (input.scheduled_time !== undefined) push('scheduled_time', input.scheduled_time);
    if (input.recurrence_rule !== undefined) push('recurrence_rule', input.recurrence_rule);
    if (input.recurrence_interval !== undefined) push('recurrence_interval', input.recurrence_interval);
    if (input.recurrence_end_date !== undefined) push('recurrence_end_date', input.recurrence_end_date);

    if (fields.length === 0) return;

    push('updated_at', nowUtcIso());
    push('sync_status', 'pending');
    values.push(id);

    await dbClient.execute(
      `UPDATE tasks SET ${fields.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL`,
      values
    );
  }

  async updateStatus(id: string, status: TaskStatus): Promise<void> {
    await this.update(id, { status });
  }

  async findByDate(date: string): Promise<TaskWithDetails[]> {
    const tasks = await dbClient.select<Task>(
      `SELECT * FROM tasks
       WHERE scheduled_date = $1 AND deleted_at IS NULL
       ORDER BY
         CASE status WHEN 'in_progress' THEN 1 WHEN 'todo' THEN 2 WHEN 'done' THEN 3 ELSE 4 END,
         CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
         created_at ASC`,
      [date]
    );
    return this.hydrate(tasks);
  }

  async findByDateRange(startDate: string, endDate: string): Promise<TaskWithDetails[]> {
    const tasks = await dbClient.select<Task>(
      `SELECT * FROM tasks
       WHERE scheduled_date >= $1 AND scheduled_date <= $2 AND deleted_at IS NULL
       ORDER BY scheduled_date ASC, scheduled_time ASC, created_at ASC`,
      [startDate, endDate]
    );
    return this.hydrate(tasks);
  }

  async findRecurringTemplates(): Promise<TaskWithDetails[]> {
    const tasks = await dbClient.select<Task>(
      `SELECT * FROM tasks
       WHERE recurrence_rule != 'none' AND deleted_at IS NULL
       ORDER BY scheduled_date ASC`
    );
    return this.hydrate(tasks);
  }

  private async hydrate(tasks: Task[]): Promise<TaskWithDetails[]> {
    const hydrated: TaskWithDetails[] = [];
    for (let offset = 0; offset < tasks.length; offset += TASK_DETAILS_BATCH_SIZE) {
      const batch = tasks.slice(offset, offset + TASK_DETAILS_BATCH_SIZE);
      const ids = batch.map((task) => task.id);
      const [tagsMap, remindersMap] = await Promise.all([
        tagRepository.getTagsForTasks(ids),
        reminderRepository.getRemindersForTasks(ids),
      ]);
      for (const task of batch) {
        hydrated.push({
          ...task,
          tags: tagsMap.get(task.id) ?? [],
          reminders: remindersMap.get(task.id) ?? [],
        });
      }
    }
    return hydrated;
  }
}

export const taskRepository = new TaskRepository();
