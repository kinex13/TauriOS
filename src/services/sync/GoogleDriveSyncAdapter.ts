import { invoke } from '@tauri-apps/api/core';
import { dbClient, isTauriRuntime } from '../../db/client';
import { attachmentRepository } from '../../repositories/AttachmentRepository';
import { BaseEntity, generateUuid, nowUtcIso } from '../../types/common';
import {
  DriveBackupEntry,
  DriveEncryptionStatus,
  DriveFileMetadata,
  DriveSyncSummary,
  GoogleOAuthStatus,
  SyncStateRecord,
} from '../../types/sync';
import {
  SYNCABLE_TABLES,
  SyncAdapter,
  SyncPullResult,
  SyncPushPayload,
  SyncableTable,
} from './SyncAdapter';

const SYNC_STATE_ID = 'google_drive';
const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

interface DriveStructure {
  rootId: string;
  syncId: string;
  backupsId: string;
  attachmentsId: string;
}

interface DriveTableSnapshot {
  table: SyncableTable;
  version: 1;
  updatedAt: string;
  deviceId: string;
  records: Record<string, unknown>[];
}

interface TableColumnInfo {
  name: string;
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || 'attachment';
}

function parseIsoTime(value: unknown): number {
  if (typeof value !== 'string' || !value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function isRemoteNewer(remoteUpdatedAt: unknown, localUpdatedAt: unknown): boolean {
  const remoteMs = parseIsoTime(remoteUpdatedAt);
  const localMs = parseIsoTime(localUpdatedAt);
  if (remoteMs !== localMs) {
    return remoteMs > localMs;
  }
  return String(remoteUpdatedAt ?? '') > String(localUpdatedAt ?? '');
}

function parseSnapshotRecords(rawJson: string): Record<string, unknown>[] {
  const parsed: unknown = JSON.parse(rawJson);
  if (Array.isArray(parsed)) {
    return parsed.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
  }
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as DriveTableSnapshot).records)) {
    return (parsed as DriveTableSnapshot).records.filter(
      (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
    );
  }
  return [];
}

function sanitizeRecordForUpload(
  table: SyncableTable,
  record: Record<string, unknown>
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...record, sync_status: 'synced' };
  if (table === 'attachments') {
    // Local file paths are machine-specific and must not leak across devices.
    copy.local_path = null;
  }
  return copy;
}

export class GoogleDriveSyncAdapter implements SyncAdapter {
  readonly providerName = 'google_drive';

  private configured = false;
  private syncStateEnsured = false;
  private tableColumnsCache = new Map<SyncableTable, string[]>();

  isConfigured(): boolean {
    return this.configured;
  }

  async checkOAuthStatus(): Promise<GoogleOAuthStatus> {
    if (!isTauriRuntime()) {
      this.configured = false;
      return {
        connected: false,
        email: null,
        scopes: [],
        expiresAt: null,
        driveEnabled: false,
        gmailEnabled: false,
      };
    }
    const status = await invoke<GoogleOAuthStatus>('google_oauth_status');
    this.configured = Boolean(status.connected && status.driveEnabled);
    return status;
  }

  async getEncryptionStatus(): Promise<DriveEncryptionStatus> {
    if (!isTauriRuntime()) {
      return { enabled: false, hasKeyStored: false };
    }
    return invoke<DriveEncryptionStatus>('drive_encryption_status');
  }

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
    const rows = await dbClient.select<SyncStateRecord>(
      `SELECT * FROM sync_state WHERE id = $1 LIMIT 1`,
      [SYNC_STATE_ID]
    );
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

    const created = await dbClient.select<SyncStateRecord>(
      `SELECT * FROM sync_state WHERE id = $1 LIMIT 1`,
      [SYNC_STATE_ID]
    );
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

  private findSyncFileForTable(
    files: DriveFileMetadata[],
    table: SyncableTable,
    preferEncrypted: boolean
  ): { file: DriveFileMetadata; encrypted: boolean } | null {
    const encName = `${table}.json.enc`;
    const plainName = `${table}.json`;
    const encFile = files.find((f) => f.name === encName);
    const plainFile = files.find((f) => f.name === plainName);

    if (preferEncrypted) {
      if (encFile) return { file: encFile, encrypted: true };
      if (plainFile) return { file: plainFile, encrypted: false };
      return null;
    }

    if (plainFile) return { file: plainFile, encrypted: false };
    if (encFile) return { file: encFile, encrypted: true };
    return null;
  }

  async push(payload: SyncPushPayload[]): Promise<{ syncedIdsByTable: Record<string, string[]> }> {
    const syncedIdsByTable: Record<string, string[]> = {};
    if (!isTauriRuntime() || payload.length === 0) {
      return { syncedIdsByTable };
    }

    const encStatus = await this.getEncryptionStatus();
    const encrypt = encStatus.enabled;
    const state = await this.getSyncState();
    const existingFiles = await invoke<DriveFileMetadata[]>('drive_list_files', {
      folderPath: 'sync',
    });

    for (const item of payload) {
      if (item.records.length === 0) {
        syncedIdsByTable[item.table] = [];
        continue;
      }

      // Build merged snapshot: start from existing remote records (if any),
      // overlay all local rows (or payload records) using Last-Write-Wins by updated_at.
      const mergedById = new Map<string, Record<string, unknown>>();
      const remoteEntry = this.findSyncFileForTable(existingFiles, item.table, encrypt);
      if (remoteEntry) {
        try {
          const remoteText = await invoke<string>('drive_download_text', {
            fileId: remoteEntry.file.id,
            decrypt: remoteEntry.encrypted,
          });
          for (const rec of parseSnapshotRecords(remoteText)) {
            if (typeof rec.id === 'string' && rec.id) {
              mergedById.set(rec.id, rec);
            }
          }
        } catch {
          // If remote file is unreadable/corrupt, rebuild snapshot from local database.
        }
      }

      // Include all local rows (including tombstones) so the table snapshot stays complete.
      const localRows = await dbClient.select<Record<string, unknown>>(
        `SELECT * FROM ${item.table}`
      );
      for (const localRow of localRows) {
        const id = typeof localRow.id === 'string' ? localRow.id : '';
        if (!id) continue;
        const existing = mergedById.get(id);
        if (!existing || !isRemoteNewer(existing.updated_at, localRow.updated_at)) {
          mergedById.set(id, sanitizeRecordForUpload(item.table, localRow));
        }
      }

      // Also apply any explicit payload records in case caller passed in-memory rows.
      for (const rec of item.records) {
        const raw = rec as unknown as Record<string, unknown>;
        const existing = mergedById.get(rec.id);
        if (!existing || !isRemoteNewer(existing.updated_at, raw.updated_at)) {
          mergedById.set(rec.id, sanitizeRecordForUpload(item.table, raw));
        }
      }

      const snapshot: DriveTableSnapshot = {
        table: item.table,
        version: 1,
        updatedAt: nowUtcIso(),
        deviceId: state.device_id,
        records: Array.from(mergedById.values()),
      };

      const fileName = encrypt ? `${item.table}.json.enc` : `${item.table}.json`;
      await invoke<DriveFileMetadata>('drive_upload_text', {
        folderPath: 'sync',
        fileName,
        content: JSON.stringify(snapshot),
        encrypt,
      });

      const pushedIds = item.records.map((r) => r.id);
      if (pushedIds.length > 0) {
        const placeholders = pushedIds.map((_, idx) => `$${idx + 1}`).join(', ');
        await dbClient.execute(
          `UPDATE ${item.table} SET sync_status = 'synced' WHERE id IN (${placeholders})`,
          pushedIds
        );
      }

      syncedIdsByTable[item.table] = pushedIds;
    }

    return { syncedIdsByTable };
  }

  async pull(sinceIso: string | null): Promise<SyncPullResult[]> {
    if (!isTauriRuntime()) return [];

    const encStatus = await this.getEncryptionStatus();
    const files = await invoke<DriveFileMetadata[]>('drive_list_files', {
      folderPath: 'sync',
    });

    const results: SyncPullResult[] = [];
    const sinceMs = sinceIso ? parseIsoTime(sinceIso) : 0;

    for (const table of SYNCABLE_TABLES) {
      const entry = this.findSyncFileForTable(files, table, encStatus.enabled);
      if (!entry) continue;

      const rawText = await invoke<string>('drive_download_text', {
        fileId: entry.file.id,
        decrypt: entry.encrypted,
      });

      const allRecords = parseSnapshotRecords(rawText);
      const filtered = sinceIso
        ? allRecords.filter((rec) => parseIsoTime(rec.updated_at) >= sinceMs)
        : allRecords;

      results.push({
        table,
        records: filtered as unknown as BaseEntity[],
        serverTimestamp: entry.file.modifiedTime || nowUtcIso(),
      });
    }

    return results;
  }

  private async mergeTableRecords(
    table: SyncableTable,
    remoteRecords: Record<string, unknown>[],
    errors: string[]
  ): Promise<number> {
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
            await dbClient.execute(
              `UPDATE ${table} SET ${setClause} WHERE id = $${cols.length + 1}`,
              values
            );
          }
          localMap.set(id, {
            id,
            updated_at: String(recordToWrite.updated_at ?? nowUtcIso()),
            local_path:
              table === 'attachments'
                ? ((recordToWrite.local_path as string | null) ?? null)
                : undefined,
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

  private async uploadPendingAttachments(
    encrypt: boolean,
    errors: string[]
  ): Promise<number> {
    const pending = await attachmentRepository.findPendingUpload();
    let uploadedCount = 0;

    for (const attachment of pending) {
      if (!attachment.local_path) {
        continue;
      }

      try {
        const folderPath = `attachments/${attachment.drive_folder}`;
        const fileName = `${attachment.id}_${sanitizeFileName(attachment.file_name)}`;
        const uploaded = await invoke<DriveFileMetadata>('drive_upload_file', {
          folderPath,
          fileName,
          localPath: attachment.local_path,
          mimeType: attachment.mime_type,
          encrypt,
        });
        await attachmentRepository.markUploaded(attachment.id, uploaded.id);
        uploadedCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`Attachment upload (${attachment.file_name}): ${msg}`);
        await attachmentRepository.markUploadError(attachment.id).catch(() => {});
      }
    }

    return uploadedCount;
  }

  async createBackup(): Promise<DriveBackupEntry> {
    if (!isTauriRuntime()) {
      throw new Error('Google Drive backup requires the Tauri desktop runtime.');
    }
    const encStatus = await this.getEncryptionStatus();
    await invoke<DriveStructure>('drive_ensure_structure');
    const entry = await invoke<DriveBackupEntry>('drive_create_db_backup', {
      encrypt: encStatus.enabled,
    });
    await this.updateSyncState({
      last_backup_at: nowUtcIso(),
      encryption_enabled: encStatus.enabled ? 1 : 0,
    });
    return entry;
  }

  async listBackups(): Promise<DriveBackupEntry[]> {
    if (!isTauriRuntime()) return [];
    const files = await invoke<DriveFileMetadata[]>('drive_list_files', {
      folderPath: 'backups',
    });

    return files
      .map((file) => ({
        fileId: file.id,
        name: file.name,
        sizeBytes: file.size,
        modifiedTime: file.modifiedTime,
        encrypted: file.name.endsWith('.enc'),
      }))
      .sort((a, b) => parseIsoTime(b.modifiedTime) - parseIsoTime(a.modifiedTime));
  }

  async restoreBackup(fileId: string, encrypted: boolean): Promise<string> {
    if (!isTauriRuntime()) {
      throw new Error('Google Drive restore requires the Tauri desktop runtime.');
    }
    return invoke<string>('drive_restore_db_backup', {
      fileId,
      encrypted,
    });
  }

  async syncAll(options?: { forceBackup?: boolean }): Promise<DriveSyncSummary> {
    const startedAt = nowUtcIso();
    const summary: DriveSyncSummary = {
      pushedRecords: 0,
      pulledRecords: 0,
      attachmentsUploaded: 0,
      attachmentsDownloaded: 0,
      backupCreated: false,
      syncedAt: startedAt,
      errors: [],
    };

    if (!isTauriRuntime()) {
      return summary;
    }

    const oauthStatus = await this.checkOAuthStatus();
    if (!oauthStatus.connected || !oauthStatus.driveEnabled) {
      throw new Error('Google Drive is not connected.');
    }

    const encStatus = await this.getEncryptionStatus();
    const state = await this.getSyncState();

    try {
      await invoke<DriveStructure>('drive_ensure_structure');

      // 1. Pull remote table snapshots and merge via LWW (preserving deleted_at tombstones)
      const pullResults = await this.pull(null);
      for (const result of pullResults) {
        const merged = await this.mergeTableRecords(
          result.table,
          result.records as unknown as Record<string, unknown>[],
          summary.errors
        );
        summary.pulledRecords += merged;
      }
      const pulledAt = nowUtcIso();

      // 2. Upload pending local attachments before pushing the attachments table
      summary.attachmentsUploaded = await this.uploadPendingAttachments(
        encStatus.enabled,
        summary.errors
      );

      // 3. Collect pending local changes per table and push to Drive
      const pushPayloads: SyncPushPayload[] = [];
      for (const table of SYNCABLE_TABLES) {
        const pendingRows = await dbClient.select<BaseEntity>(
          `SELECT * FROM ${table} WHERE sync_status = 'pending' ORDER BY updated_at ASC`
        );
        if (pendingRows.length > 0) {
          pushPayloads.push({ table, records: pendingRows });
        }
      }

      if (pushPayloads.length > 0) {
        const { syncedIdsByTable } = await this.push(pushPayloads);
        for (const ids of Object.values(syncedIdsByTable)) {
          summary.pushedRecords += ids.length;
        }
      }
      const pushedAt = nowUtcIso();

      // 4. Daily SQLite backup if forced, never run, or older than 24h
      let nextBackupAt = state.last_backup_at;
      const lastBackupMs = parseIsoTime(state.last_backup_at);
      const needsBackup =
        Boolean(options?.forceBackup) ||
        !state.last_backup_at ||
        Date.now() - lastBackupMs >= BACKUP_INTERVAL_MS;

      if (needsBackup) {
        try {
          await invoke<DriveBackupEntry>('drive_create_db_backup', {
            encrypt: encStatus.enabled,
          });
          summary.backupCreated = true;
          nextBackupAt = nowUtcIso();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          summary.errors.push(`Backup: ${msg}`);
        }
      }

      summary.syncedAt = nowUtcIso();

      await this.updateSyncState({
        last_pull_at: pulledAt,
        last_push_at: pushPayloads.length > 0 ? pushedAt : state.last_push_at ?? pushedAt,
        last_backup_at: nextBackupAt,
        last_error: summary.errors.length > 0 ? summary.errors.join(' | ') : null,
        encryption_enabled: encStatus.enabled ? 1 : 0,
      });

      return summary;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await this.updateSyncState({
        last_error: msg,
        encryption_enabled: encStatus.enabled ? 1 : 0,
      }).catch(() => {});
      throw err;
    }
  }
}

export const googleDriveSyncAdapter = new GoogleDriveSyncAdapter();
