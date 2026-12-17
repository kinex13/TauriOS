import Database from '@tauri-apps/plugin-sql';

const DB_URL = 'sqlite:life_organizer.db';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

class DbClient {
  private dbPromise: Promise<Database> | null = null;

  async getDb(): Promise<Database> {
    if (!isTauriRuntime()) {
      throw new Error(
        'SQLite доступен только внутри десктопного приложения Tauri. Запустите: npm run tauri dev'
      );
    }
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const db = await Database.load(DB_URL);
        await db.execute('PRAGMA foreign_keys = ON;');
        return db;
      })().catch((error: unknown) => {
        // Share one attempt across callers, but allow a later action to retry
        // after a transient startup or connection failure.
        this.dbPromise = null;
        throw error;
      });
    }
    return this.dbPromise;
  }

  async select<T>(query: string, bindValues: unknown[] = []): Promise<T[]> {
    const db = await this.getDb();
    return db.select<T[]>(query, bindValues);
  }

  async execute(query: string, bindValues: unknown[] = []): Promise<{ rowsAffected: number }> {
    const db = await this.getDb();
    const res = await db.execute(query, bindValues);
    return { rowsAffected: res.rowsAffected };
  }
}

export const dbClient = new DbClient();
