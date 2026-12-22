import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../../db/client';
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
import { SYNCABLE_TABLES, SyncAdapter, SyncPullResult, SyncPushPayload, SyncableTable } from './SyncAdapter';

import { syncRepository, parseIsoTime, isRemoteNewer } from '../../repositories/SyncRepository';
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

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || 'attachment';
}

function parseSnapshotRecords(rawJson: string): Record<string, unknown>[] {
  const parsed: unknown = JSON.parse(rawJson);
  if (Array.isArray(parsed)) {
    return parsed.filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === 'object')
    );
  }
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as DriveTableSnapshot).records)) {
    return (parsed as DriveTableSnapshot).records.filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === 'object')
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

  getSyncState = syncRepository.getSyncState.bind(syncRepository);
  updateSyncState = syncRepository.updateSyncState.bind(syncRepository);
  ensureSyncStateTable = syncRepository.ensureSyncStateTable.bind(syncRepository);
  private configured = false;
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
      const localRows = await syncRepository.snapshot(item.table);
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
      await syncRepository.acknowledge(item.table, item.records);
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

  private async uploadPendingAttachments(encrypt: boolean, errors: string[]): Promise<number> {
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
        const merged = await syncRepository.mergeTableRecords(
          result.table,
          result.records as unknown as Record<string, unknown>[],
          summary.errors
        );
        summary.pulledRecords += merged;
      }
      const pulledAt = nowUtcIso();

      // 2. Upload pending local attachments before pushing the attachments table
      summary.attachmentsUploaded = await this.uploadPendingAttachments(encStatus.enabled, summary.errors);

      // 3. Collect pending local changes per table and push to Drive
      const pushPayloads: SyncPushPayload[] = [];
      for (const table of SYNCABLE_TABLES) {
        const pendingRows = await syncRepository.pending(table);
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
        last_push_at: pushPayloads.length > 0 ? pushedAt : (state.last_push_at ?? pushedAt),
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
