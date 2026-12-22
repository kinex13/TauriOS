import type { SyncableTable } from '../../repositories/SyncRepository';
export { SYNCABLE_TABLES, syncQueueService, type SyncableTable } from '../../repositories/SyncRepository';
import { BaseEntity } from '../../types/common';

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
