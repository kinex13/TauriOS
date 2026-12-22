import Database from '@tauri-apps/plugin-sql';

const DB_URL = 'sqlite:life_organizer.db';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

class DbClient {
  private dbPromise: Promise<Database> | null = null;
  private writeChain: Promise<void> = Promise.resolve();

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
        await db.execute('PRAGMA busy_timeout = 5000;');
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

  /**
   * Serializes multi-statement write batches (e.g. concurrent Monobank + PrivatBank sync chunks)
   * on the JS side in addition to SQLite's 5000ms busy_timeout so batches never interleave.
   */
  async withWriteLock<T>(task: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.writeChain;
    this.writeChain = prev.then(
      () => gate,
      () => gate
    );
    await prev;
    try {
      return await task();
    } finally {
      release();
    }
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
