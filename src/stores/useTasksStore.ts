import { format } from 'date-fns';
import { create } from 'zustand';
import { isTauriRuntime } from '../db/client';
import { noteRepository } from '../repositories/NoteRepository';
import { reminderRepository } from '../repositories/ReminderRepository';
import { taskRepository } from '../repositories/TaskRepository';

export interface LiveSnapshot {
  todayTasksTotal: number;
  todayTasksDone: number;
  upcomingRemindersCount: number;
  notesCount: number;
}

export interface TasksStoreState {
  snapshot: LiveSnapshot;
  lastReminderTriggeredAt: string | null;
  targetTaskDate: string | null;
  setTargetTaskDate: (date: string | null) => void;
  targetTaskId: string | null;
  setTargetTaskId: (id: string | null) => void;
  refreshSnapshot: () => Promise<void>;
  notifyRemindersTriggered: () => Promise<void>;
}

const INITIAL_SNAPSHOT: LiveSnapshot = {
  todayTasksTotal: 0,
  todayTasksDone: 0,
  upcomingRemindersCount: 0,
  notesCount: 0,
};

let inflightRefresh: Promise<void> | null = null;

export const useTasksStore = create<TasksStoreState>((set, get) => ({
  snapshot: INITIAL_SNAPSHOT,
  lastReminderTriggeredAt: null,
  targetTaskDate: null,
  setTargetTaskDate: (date) => set({ targetTaskDate: date }),
  targetTaskId: null,
  setTargetTaskId: (id) => set({ targetTaskId: id }),

  refreshSnapshot: async () => {
    if (!isTauriRuntime()) return;
    if (inflightRefresh) return inflightRefresh;

    inflightRefresh = (async () => {
      try {
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        const [todayTasks, reminders, notes] = await Promise.all([
          taskRepository.findByDate(todayStr),
          reminderRepository.findUpcoming(15),
          noteRepository.findAll(),
        ]);
        const next: LiveSnapshot = {
          todayTasksTotal: todayTasks.length,
          todayTasksDone: todayTasks.filter((t) => t.status === 'done').length,
          upcomingRemindersCount: reminders.length,
          notesCount: notes.length,
        };
        const prev = get().snapshot;
        if (
          prev.todayTasksTotal !== next.todayTasksTotal ||
          prev.todayTasksDone !== next.todayTasksDone ||
          prev.upcomingRemindersCount !== next.upcomingRemindersCount ||
          prev.notesCount !== next.notesCount
        ) {
          set({ snapshot: next });
        }
      } catch {
        // ignore during early boot
      } finally {
        inflightRefresh = null;
      }
    })();

    return inflightRefresh;
  },

  notifyRemindersTriggered: async () => {
    set({ lastReminderTriggeredAt: new Date().toISOString() });
    await get().refreshSnapshot();
  },
}));
