import { dbClient } from '../db/client';
import { DailyNote } from '../types/tasks';
import { BaseRepository } from './BaseRepository';

class DailyNoteRepository extends BaseRepository<DailyNote> {
  constructor() {
    super('daily_notes');
  }

  async findByDate(date: string): Promise<DailyNote | null> {
    const rows = await dbClient.select<DailyNote>(
      `SELECT * FROM daily_notes WHERE note_date = $1 AND deleted_at IS NULL LIMIT 1`,
      [date]
    );
    return rows[0] ?? null;
  }

  async upsert(date: string, content: string, mood: string | null = null): Promise<DailyNote> {
    const base = this.createBaseFields();
    // Match the partial unique index so concurrent saves update the same active
    // note. RETURNING also preserves its original id and creation timestamp.
    const rows = await dbClient.select<DailyNote>(
      `INSERT INTO daily_notes (id, note_date, content, mood, created_at, updated_at, deleted_at, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT(note_date) WHERE deleted_at IS NULL DO UPDATE SET
         content = excluded.content,
         mood = excluded.mood,
         updated_at = excluded.updated_at,
         sync_status = 'pending'
       RETURNING *`,
      [
        base.id,
        date,
        content,
        mood,
        base.created_at,
        base.updated_at,
        base.deleted_at,
        base.sync_status,
      ]
    );
    if (!rows[0]) throw new Error('Не удалось сохранить заметку дня.');
    return rows[0];
  }
}

export const dailyNoteRepository = new DailyNoteRepository();
