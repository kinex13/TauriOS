import { dbClient } from '../db/client';
import { BaseEntity, generateUuid, nowUtcIso } from '../types/common';
import { SyncStateRecord } from '../types/sync';
const SYNC_STATE_ID = 'google_drive';
interface TableColumnInfo {
  name: string;
}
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

export function parseIsoTime(value: unknown): number {
  if (typeof value !== 'string' || !value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function isRemoteNewer(remoteUpdatedAt: unknown, localUpdatedAt: unknown): boolean {
  const remoteMs = parseIsoTime(remoteUpdatedAt);
  const localMs = parseIsoTime(localUpdatedAt);
  if (remoteMs !== localMs) {
    return remoteMs > localMs;
  }
  return String(remoteUpdatedAt ?? '') > String(localUpdatedAt ?? '');
}

function allowed(table: SyncableTable) {
  if (!SYNCABLE_TABLES.includes(table)) throw Error('Unknown table');
  return table;
}
export class SyncRepository {
  readonly providerName = 'google_drive';
  async snapshot(table: SyncableTable) {
    return dbClient.select<Record<string, unknown>>(`SELECT * FROM ${allowed(table)}`);
  }
  async pending(table: SyncableTable) {
    return dbClient.select<BaseEntity>(
      `SELECT * FROM ${allowed(table)} WHERE sync_status = 'pending' ORDER BY updated_at ASC`
    );
  }
  async acknowledge(table: SyncableTable, records: BaseEntity[]) {
    if (!records.length) return;
    await dbClient.execute(
      `UPDATE ${allowed(table)} SET sync_status='synced'
 WHERE (id,updated_at) IN (SELECT json_extract(value,'$.id'),json_extract(value,'$.updated_at') FROM json_each($1))`,
      [JSON.stringify(records.map(({ id, updated_at }) => ({ id, updated_at })))]
    );
  }
  private syncStateEnsured = false;
  private tableColumnsCache = new Map<SyncableTable, string[]>();

  async ensureSyncStateTable(): Promise<void> {
    if (this.syncStateEnsured) return;
    await dbClient.execute(`
      CREATE TABLE IF NOT EXISTS sync_state (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        last_push_at TEXT,
        last_pull_at TEXT,
        last_backup_at TEXT,
        last_error TEXT,
        device_id TEXT NOT NULL,
        encryption_enabled INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )
    `);
    this.syncStateEnsured = true;
  }

  async getSyncState(): Promise<SyncStateRecord> {
    await this.ensureSyncStateTable();
    const rows = await dbClient.select<SyncStateRecord>(`SELECT * FROM sync_state WHERE id = $1 LIMIT 1`, [
      SYNC_STATE_ID,
    ]);
    if (rows[0]) return rows[0];

    const now = nowUtcIso();
    const initial: SyncStateRecord = {
      id: SYNC_STATE_ID,
      provider: this.providerName,
      last_push_at: null,
      last_pull_at: null,
      last_backup_at: null,
      last_error: null,
      device_id: generateUuid(),
      encryption_enabled: 0,
      updated_at: now,
    };

    await dbClient.execute(
      `INSERT OR IGNORE INTO sync_state (
        id, provider, last_push_at, last_pull_at, last_backup_at,
        last_error, device_id, encryption_enabled, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        initial.id,
        initial.provider,
        initial.last_push_at,
        initial.last_pull_at,
        initial.last_backup_at,
        initial.last_error,
        initial.device_id,
        initial.encryption_enabled,
        initial.updated_at,
      ]
    );

    const created = await dbClient.select<SyncStateRecord>(`SELECT * FROM sync_state WHERE id = $1 LIMIT 1`, [
      SYNC_STATE_ID,
    ]);
    return created[0] ?? initial;
  }

  async updateSyncState(
    patch: Partial<
      Pick<
        SyncStateRecord,
        'last_push_at' | 'last_pull_at' | 'last_backup_at' | 'last_error' | 'encryption_enabled'
      >
    >
  ): Promise<SyncStateRecord> {
    const current = await this.getSyncState();
    const next: SyncStateRecord = {
      ...current,
      ...patch,
      updated_at: nowUtcIso(),
    };

    await dbClient.execute(
      `UPDATE sync_state
       SET last_push_at = $1,
           last_pull_at = $2,
           last_backup_at = $3,
           last_error = $4,
           encryption_enabled = $5,
           updated_at = $6
       WHERE id = $7`,
      [
        next.last_push_at,
        next.last_pull_at,
        next.last_backup_at,
        next.last_error,
        next.encryption_enabled,
        next.updated_at,
        SYNC_STATE_ID,
      ]
    );

    return next;
  }

  private async getTableColumns(table: SyncableTable): Promise<string[]> {
    const cached = this.tableColumnsCache.get(table);
    if (cached) return cached;

    const info = await dbClient.select<TableColumnInfo>(`PRAGMA table_info(${table})`);
    const cols = info.map((col) => col.name);
    if (cols.length > 0) {
      this.tableColumnsCache.set(table, cols);
    }
    return cols;
  }

  async mergeTableRecords(
    table: SyncableTable,
    remoteRecords: Record<string, unknown>[],
    errors: string[]
  ): Promise<number> {
    allowed(table);
    if (remoteRecords.length === 0) return 0;

    const validColumns = await this.getTableColumns(table);
    if (validColumns.length === 0) return 0;

    // Sort by created_at ASC so self-referencing parent rows (e.g. tasks) insert before children.
    const sorted = [...remoteRecords].sort((a, b) =>
      String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))
    );

    const existingRows = await dbClient.select<{
      id: string;
      updated_at: string;
      local_path?: string | null;
    }>(
      table === 'attachments'
        ? `SELECT id, updated_at, local_path FROM attachments`
        : `SELECT id, updated_at FROM ${table}`
    );
    const localMap = new Map(existingRows.map((row) => [row.id, row]));

    let applied = 0;

    await dbClient.withWriteLock(async () => {
      for (const remote of sorted) {
        const id = typeof remote.id === 'string' ? remote.id : '';
        if (!id) continue;

        const local = localMap.get(id);
        if (local && !isRemoteNewer(remote.updated_at, local.updated_at)) {
          continue;
        }

        const recordToWrite: Record<string, unknown> = {};
        for (const col of validColumns) {
          if (col === 'sync_status') {
            recordToWrite[col] = 'synced';
          } else if (table === 'attachments' && col === 'local_path') {
            recordToWrite[col] = local ? (local.local_path ?? null) : null;
          } else if (col in remote) {
            recordToWrite[col] = remote[col];
          }
        }

        try {
          if (!local) {
            const cols = Object.keys(recordToWrite);
            const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
            const values = cols.map((c) => recordToWrite[c]);
            await dbClient.execute(
              `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
              values
            );
          } else {
            const cols = Object.keys(recordToWrite).filter((c) => c !== 'id');
            if (cols.length === 0) continue;
            const setClause = cols.map((c, idx) => `${c} = $${idx + 1}`).join(', ');
            const values = [...cols.map((c) => recordToWrite[c]), id];
            await dbClient.execute(`UPDATE ${table} SET ${setClause} WHERE id = $${cols.length + 1}`, values);
          }
          localMap.set(id, {
            id,
            updated_at: String(recordToWrite.updated_at ?? nowUtcIso()),
            local_path:
              table === 'attachments' ? ((recordToWrite.local_path as string | null) ?? null) : undefined,
          });
          applied += 1;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`Merge ${table}[${id}]: ${msg}`);
        }
      }
    });

    return applied;
  }
}
export const syncRepository = new SyncRepository();
