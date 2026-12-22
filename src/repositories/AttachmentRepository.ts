import { dbClient } from '../db/client';
import {
  Attachment,
  AttachmentEntityType,
  CreateAttachmentInput,
  entityTypeToDriveFolder,
} from '../types/attachments';
import { generateUuid, nowUtcIso } from '../types/common';
import { BaseRepository } from './BaseRepository';

export class AttachmentRepository extends BaseRepository<Attachment> {
  private tableEnsured = false;

  constructor() {
    super('attachments');
  }

  async ensureTable(): Promise<void> {
    if (this.tableEnsured) return;
    await dbClient.execute(`
      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'note', 'transaction')),
        entity_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT NOT NULL DEFAULT '',
        local_path TEXT,
        drive_file_id TEXT,
        drive_folder TEXT NOT NULL CHECK (drive_folder IN ('tasks', 'notes', 'transactions')),
        upload_status TEXT NOT NULL DEFAULT 'pending' CHECK (upload_status IN ('pending', 'uploaded', 'error')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending', 'synced'))
      )
    `);
    this.tableEnsured = true;
  }

  override async findById(id: string): Promise<Attachment | null> {
    await this.ensureTable();
    return super.findById(id);
  }

  async findByEntity(entityType: AttachmentEntityType, entityId: string): Promise<Attachment[]> {
    await this.ensureTable();
    return dbClient.select<Attachment>(
      `SELECT * FROM attachments
       WHERE entity_type = $1 AND entity_id = $2 AND deleted_at IS NULL
       ORDER BY created_at DESC`,
      [entityType, entityId]
    );
  }

  async create(input: CreateAttachmentInput, idOverride?: string): Promise<Attachment> {
    await this.ensureTable();
    const now = nowUtcIso();
    const record: Attachment = {
      id: idOverride ?? generateUuid(),
      entity_type: input.entity_type,
      entity_id: input.entity_id,
      file_name: input.file_name,
      mime_type: input.mime_type || 'application/octet-stream',
      size_bytes: input.size_bytes,
      sha256: input.sha256,
      local_path: input.local_path,
      drive_file_id: input.drive_file_id ?? null,
      drive_folder: entityTypeToDriveFolder(input.entity_type),
      upload_status: input.upload_status ?? 'pending',
      created_at: now,
      updated_at: now,
      deleted_at: null,
      sync_status: 'pending',
    };

    await dbClient.execute(
      `INSERT INTO attachments (
        id, entity_type, entity_id, file_name, mime_type, size_bytes, sha256,
        local_path, drive_file_id, drive_folder, upload_status,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        record.id,
        record.entity_type,
        record.entity_id,
        record.file_name,
        record.mime_type,
        record.size_bytes,
        record.sha256,
        record.local_path,
        record.drive_file_id,
        record.drive_folder,
        record.upload_status,
        record.created_at,
        record.updated_at,
        record.deleted_at,
        record.sync_status,
      ]
    );

    return record;
  }

  async markUploaded(id: string, driveFileId: string): Promise<void> {
    await this.ensureTable();
    const now = nowUtcIso();
    await dbClient.execute(
      `UPDATE attachments
       SET drive_file_id = $1, upload_status = 'uploaded', updated_at = $2, sync_status = 'pending'
       WHERE id = $3 AND deleted_at IS NULL`,
      [driveFileId, now, id]
    );
  }

  async markUploadError(id: string): Promise<void> {
    await this.ensureTable();
    const now = nowUtcIso();
    await dbClient.execute(
      `UPDATE attachments
       SET upload_status = 'error', updated_at = $1
       WHERE id = $2 AND deleted_at IS NULL`,
      [now, id]
    );
  }

  async updateLocalPath(id: string, localPath: string): Promise<void> {
    await this.ensureTable();
    await dbClient.execute(
      `UPDATE attachments
       SET local_path = $1
       WHERE id = $2`,
      [localPath, id]
    );
  }

  override async softDelete(id: string): Promise<void> {
    await this.ensureTable();
    await super.softDelete(id);
  }

  async findPendingUpload(): Promise<Attachment[]> {
    await this.ensureTable();
    return dbClient.select<Attachment>(
      `SELECT * FROM attachments
       WHERE upload_status = 'pending' AND deleted_at IS NULL
       ORDER BY created_at ASC`
    );
  }
}

export const attachmentRepository = new AttachmentRepository();
