import { dbClient } from '../../db/client';
import { BaseEntity } from '../../types/common';

export const SYNCABLE_TABLES = [
  'tasks',
  'tags',
  'task_tags',
  'daily_notes',
  'reminders',
  'accounts',
  'categories',
  'categorization_rules',
  'import_batches',
  'transactions',
  'notes',
  'app_settings',
  'attachments',
] as const;

export type SyncableTable = (typeof SYNCABLE_TABLES)[number];

export interface SyncPushPayload {
  table: SyncableTable;
  records: BaseEntity[];
}

export interface SyncPullResult {
  table: SyncableTable;
  records: BaseEntity[];
  serverTimestamp: string;
}

/**
 * Abstract cloud sync adapter (ready for future Supabase / PostgreSQL implementation)
 * without requiring any changes in UI components.
 */
export interface SyncAdapter {
  readonly providerName: string;
  isConfigured(): boolean;
  push(payload: SyncPushPayload[]): Promise<{ syncedIdsByTable: Record<string, string[]> }>;
  pull(sinceIso: string | null): Promise<SyncPullResult[]>;
}

class SyncQueueService {
  async getPendingSummary(): Promise<{ totalPending: number; byTable: Record<string, number> }> {
    const byTable: Record<string, number> = {};
    let totalPending = 0;

    for (const table of SYNCABLE_TABLES) {
      const rows = await dbClient.select<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM ${table} WHERE sync_status = 'pending'`
      );
      const cnt = rows[0]?.cnt ?? 0;
      byTable[table] = cnt;
      totalPending += cnt;
    }

    return { totalPending, byTable };
  }
}

export const syncQueueService = new SyncQueueService();
