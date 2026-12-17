import React from 'react';
import { addDays, format, parseISO } from 'date-fns';
import type { BaseEntity } from '../../types/common';
import type { CreateTaskInput, DailyNote, Tag, TaskWithDetails } from '../../types/tasks';
import { DailyJournalPage } from './DailyJournalPage';
import type { JournalSource } from './journalSource';

/** Development-only, memory-only fixtures. No repositories or native APIs are called. */
function createPreviewSource(): JournalSource {
  let counter = 0;
  const today = format(new Date(), 'yyyy-MM-dd');
  const base = (): BaseEntity => ({
    id: `preview-${++counter}`,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    deleted_at: null,
    sync_status: 'pending',
  });
  const tags: Tag[] = [
    { ...base(), name: 'Работа', color: '#7c6de4' },
    { ...base(), name: 'Личное', color: '#38a89d' },
    { ...base(), name: 'Здоровье', color: '#e29a5f' },
  ];
  const makeTask = (input: CreateTaskInput): TaskWithDetails => {
    const task: TaskWithDetails = {
      ...base(),
      title: input.title.trim(),
      description: input.description ?? null,
      status: input.status ?? 'todo',
      priority: input.priority ?? 'medium',
      scheduled_date: input.scheduled_date,
      scheduled_time: input.scheduled_time ?? null,
      completed_at: input.status === 'done' ? new Date().toISOString() : null,
      rolled_over_from_id: null,
      recurrence_rule: input.recurrence_rule ?? 'none',
      recurrence_interval: input.recurrence_interval ?? 1,
      recurrence_end_date: input.recurrence_end_date ?? null,
      recurrence_parent_id: null,
      tags: tags.filter((tag) => input.tag_ids?.includes(tag.id)),
      reminders: [],
    };
    if (input.reminder) {
      const minutes = input.reminder.offset_value * ({ minutes: 1, hours: 60, days: 1440 }[input.reminder.offset_unit]);
      const scheduled = parseISO(`${input.scheduled_date}T${input.scheduled_time || '09:00'}:00`);
      task.reminders.push({
        ...base(),
        task_id: task.id,
        ...input.reminder,
        trigger_at: new Date(scheduled.getTime() - minutes * 60_000).toISOString(),
        is_triggered: 0,
        triggered_at: null,
      });
    }
    return task;
  };
  let tasks: TaskWithDetails[] = [
    makeTask({ title: 'Подготовить концепцию LiveOS', scheduled_date: today, scheduled_time: '10:00', priority: 'high', tag_ids: [tags[0].id] }),
    makeTask({ title: 'Спланировать задачи на неделю', scheduled_date: today, scheduled_time: '11:30', priority: 'medium', tag_ids: [tags[0].id] }),
    makeTask({ title: 'Записаться на тренировку', scheduled_date: today, scheduled_time: '18:00', priority: 'low', tag_ids: [tags[2].id] }),
    makeTask({ title: 'Собрать референсы для мобильной версии', scheduled_date: today, scheduled_time: '14:00', status: 'in_progress', priority: 'high', tag_ids: [tags[0].id] }),
    makeTask({ title: 'Разобрать личные заметки', scheduled_date: today, status: 'in_progress', priority: 'medium', tag_ids: [tags[1].id] }),
    makeTask({ title: 'Утренняя прогулка без телефона', scheduled_date: today, scheduled_time: '08:00', status: 'done', priority: 'low', tag_ids: [tags[2].id] }),
  ];
  const notes = new Map<string, DailyNote>([[today, {
    ...base(),
    note_date: today,
    content: 'Оставить место для самого важного.\n\nСегодня в фокусе — концепция LiveOS и немного времени для себя.',
    mood: null,
  }]]);

  return {
    tasks: async (date) => structuredClone(tasks.filter((task) => task.scheduled_date === date)),
    tags: async () => structuredClone(tags),
    note: async (date) => structuredClone(notes.get(date) ?? null),
    create: async (input) => {
      const task = makeTask(input);
      tasks = [...tasks, task];
      return structuredClone(task);
    },
    createTag: async (name, color) => {
      const existing = tags.find((tag) => tag.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());
      if (existing) return structuredClone(existing);
      const tag = { ...base(), name: name.trim(), color };
      tags.push(tag);
      return structuredClone(tag);
    },
    status: async (id, status) => {
      tasks = tasks.map((task) => task.id === id ? { ...task, status, completed_at: status === 'done' ? new Date().toISOString() : null, updated_at: new Date().toISOString() } : task);
    },
    remove: async (id) => { tasks = tasks.filter((task) => task.id !== id); },
    rollover: async (date) => {
      const unfinished = tasks.filter((task) => task.scheduled_date === date && (task.status === 'todo' || task.status === 'in_progress'));
      const ids = new Set(unfinished.map((task) => task.id));
      const targetDate = format(addDays(parseISO(date), 1), 'yyyy-MM-dd');
      tasks = tasks.map((task) => ids.has(task.id) ? { ...task, status: 'deferred', updated_at: new Date().toISOString() } : task);
      tasks.push(...unfinished.map((task) => ({
        ...makeTask({ ...task, scheduled_date: targetDate, status: 'todo', recurrence_rule: 'none', tag_ids: task.tags.map((tag) => tag.id) }),
        rolled_over_from_id: task.id,
      })));
      return unfinished.length;
    },
    saveNote: async (date, content, mood) => {
      const note = { ...(notes.get(date) ?? base()), note_date: date, content, mood, updated_at: new Date().toISOString() };
      notes.set(date, note);
      return structuredClone(note);
    },
  };
}

const previewSource = createPreviewSource();

export const PreviewJournal: React.FC = () => <DailyJournalPage source={previewSource} />;
