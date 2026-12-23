import { dbClient } from '../db/client';
const EXPORT_TABLES = [
  'tasks',
  'tags',
  'task_tags',
  'daily_notes',
  'notes',
  'reminders',
  'accounts',
  'categories',
  'categorization_rules',
  'import_batches',
  'transactions',
  'attachments',
  'app_settings',
] as const;

export const RESTORE_TABLES = [
  'accounts',
  'categories',
  'categorization_rules',
  'import_batches',
  'transactions',
  'tasks',
  'tags',
  'task_tags',
  'daily_notes',
  'notes',
  'reminders',
  'attachments',
  'app_settings',
] as const;

export class BackupRepository {
  async snapshot() {
    const rows: Record<string, unknown[]> = {};
    for (const table of EXPORT_TABLES) rows[table] = await dbClient.select(`SELECT * FROM ${table}`);
    return rows;
  }
  async applyJsonSnapshot(tables: Record<string, unknown[]>): Promise<number> {
    return dbClient.withWriteLock(async () => {
      let restored = 0;
      await dbClient.execute('BEGIN IMMEDIATE');
      try {
        // Parent tasks may follow their children in a snapshot.
        await dbClient.execute('PRAGMA defer_foreign_keys = ON');
        for (const table of RESTORE_TABLES) {
          const rows = tables[table];
          if (!Array.isArray(rows) || rows.length === 0) continue;

          const info = await dbClient.select<{ name: string }>(`PRAGMA table_info(${table})`);
          const validCols = new Set(info.map((c) => c.name));
          if (!validCols.has('id')) continue;

          for (const rawRow of rows) {
            if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) continue;
            const record = rawRow as Record<string, unknown>;
            const cols = Object.keys(record).filter((k) => validCols.has(k));
            if (!cols.includes('id') || cols.length === 0) continue;

            const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
            const values = cols.map((col) => {
              const val = record[col];
              return val === undefined ? null : val;
            });
            // REPLACE deletes the parent first, cascading to unrelated local rows.
            const updates = cols.filter((col) => col !== 'id').map((col) => `${col} = excluded.${col}`);
            const conflict = updates.length ? `DO UPDATE SET ${updates.join(', ')}` : 'DO NOTHING';
            await dbClient.execute(
              `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(id) ${conflict}`,
              values
            );
            restored += 1;
          }
        }
        await dbClient.execute('COMMIT');
        return restored;
      } catch (err) {
        await dbClient.execute('ROLLBACK');
        throw err;
      }
    });
  }
}
export const backupRepository = new BackupRepository();
