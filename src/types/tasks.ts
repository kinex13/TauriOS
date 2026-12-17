import { BaseEntity } from './common';

export type TaskStatus = 'todo' | 'in_progress' | 'done' | 'deferred';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type RecurrenceRule = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type ReminderOffsetUnit = 'minutes' | 'hours' | 'days';

export interface Task extends BaseEntity {
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  scheduled_date: string; // YYYY-MM-DD
  scheduled_time: string | null; // HH:MM
  completed_at: string | null;
  rolled_over_from_id: string | null;
  recurrence_rule: RecurrenceRule;
  recurrence_interval: number;
  recurrence_end_date: string | null;
  recurrence_parent_id: string | null;
}

export interface Tag extends BaseEntity {
  name: string;
  color: string;
}

export interface TaskTag extends BaseEntity {
  task_id: string;
  tag_id: string;
}

export interface Reminder extends BaseEntity {
  task_id: string;
  offset_value: number;
  offset_unit: ReminderOffsetUnit;
  trigger_at: string; // ISO UTC
  is_triggered: number; // 0 | 1
  triggered_at: string | null;
}

export interface TaskWithDetails extends Task {
  tags: Tag[];
  reminders: Reminder[];
  isVirtualOccurrence?: boolean;
}

export interface DailyNote extends BaseEntity {
  note_date: string; // YYYY-MM-DD
  content: string;
  mood: string | null;
}

export interface CreateTaskInput {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  scheduled_date: string;
  scheduled_time?: string | null;
  recurrence_rule?: RecurrenceRule;
  recurrence_interval?: number;
  recurrence_end_date?: string | null;
  tag_ids?: string[];
  reminder?: {
    offset_value: number;
    offset_unit: ReminderOffsetUnit;
  } | null;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  scheduled_date?: string;
  scheduled_time?: string | null;
  completed_at?: string | null;
  recurrence_rule?: RecurrenceRule;
  recurrence_interval?: number;
  recurrence_end_date?: string | null;
}
