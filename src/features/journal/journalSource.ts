import { dailyNoteRepository } from '../../repositories/DailyNoteRepository';
import { tagRepository, taskRepository } from '../../repositories/TaskRepository';
import { taskService } from '../../services/TaskService';
import { CreateTaskInput, DailyNote, Tag, TaskStatus, TaskWithDetails } from '../../types/tasks';

/** Shared UI contract; the desktop implementation always uses the local database. */
export interface JournalSource {
  tasks(date: string): Promise<TaskWithDetails[]>;
  tags(): Promise<Tag[]>;
  note(date: string): Promise<DailyNote | null>;
  create(input: CreateTaskInput): Promise<unknown>;
  createTag(name: string, color: string): Promise<Tag>;
  status(id: string, status: TaskStatus): Promise<void>;
  remove(id: string): Promise<void>;
  rollover(date: string): Promise<number>;
  saveNote(date: string, content: string, mood: string | null): Promise<unknown>;
}

export const desktopJournalSource: JournalSource = {
  tasks: (date) => taskRepository.findByDate(date),
  tags: () => tagRepository.findAllActive('name ASC'),
  note: (date) => dailyNoteRepository.findByDate(date),
  create: (input) => taskRepository.create(input),
  createTag: (name, color) => tagRepository.create(name, color),
  status: (id, status) => taskRepository.updateStatus(id, status),
  remove: (id) => taskRepository.softDelete(id),
  rollover: (date) => taskService.rolloverUnfinishedTasks(date),
  saveNote: (date, content, mood) => dailyNoteRepository.upsert(date, content, mood),
};
