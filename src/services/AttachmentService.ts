import { invoke } from '@tauri-apps/api/core';
import { appDataDir, join } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { isTauriRuntime } from '../db/client';
import { attachmentRepository } from '../repositories/AttachmentRepository';
import {
  Attachment,
  AttachmentEntityType,
  LocalAttachmentSaveResult,
  MAX_ATTACHMENT_SIZE_BYTES,
  entityTypeToDriveFolder,
} from '../types/attachments';
import { generateUuid } from '../types/common';
import { DriveEncryptionStatus } from '../types/sync';
import { syncOrchestrator } from './sync/SyncOrchestrator';

function assertTauriRuntime(): void {
  if (!isTauriRuntime()) {
    throw new Error('Attachments require the Tauri desktop runtime.');
  }
}

function assertFileSizeWithinLimit(sizeBytes: number): void {
  if (sizeBytes > MAX_ATTACHMENT_SIZE_BYTES) {
    const maxMb = Math.round(MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024));
    throw new Error(`Attachment exceeds the maximum allowed size of ${maxMb} MB.`);
  }
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || 'attachment';
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function estimateBase64ByteLength(base64: string): number {
  const cleaned = base64.replace(/\s+/g, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

export class AttachmentService {
  async listByEntity(entityType: AttachmentEntityType, entityId: string): Promise<Attachment[]> {
    return attachmentRepository.findByEntity(entityType, entityId);
  }

  async getById(id: string): Promise<Attachment | null> {
    return attachmentRepository.findById(id);
  }

  async attachFromDialog(
    entityType: AttachmentEntityType,
    entityId: string
  ): Promise<Attachment[]> {
    assertTauriRuntime();
    const selected = await open({
      multiple: true,
      directory: false,
    });
    if (!selected) return [];
    const paths = Array.isArray(selected) ? selected : [selected];
    const results: Attachment[] = [];
    for (const sourcePath of paths) {
      if (typeof sourcePath === 'string' && sourcePath.trim()) {
        const record = await this.attachFromPath(entityType, entityId, sourcePath);
        results.push(record);
      }
    }
    return results;
  }

  async attachFromPath(
    entityType: AttachmentEntityType,
    entityId: string,
    sourcePath: string,
    knownSizeBytes?: number
  ): Promise<Attachment> {
    assertTauriRuntime();
    if (knownSizeBytes !== undefined) {
      assertFileSizeWithinLimit(knownSizeBytes);
    }

    const attachmentId = generateUuid();
    const driveFolder = entityTypeToDriveFolder(entityType);

    const saved = await invoke<LocalAttachmentSaveResult>('attachment_save_from_path', {
      sourcePath,
      attachmentId,
      driveFolder,
    });

    const record = await attachmentRepository.create(
      {
        entity_type: entityType,
        entity_id: entityId,
        file_name: saved.fileName,
        mime_type: saved.mimeType,
        size_bytes: saved.sizeBytes,
        sha256: saved.sha256,
        local_path: saved.localPath,
        upload_status: 'pending',
      },
      attachmentId
    );

    syncOrchestrator.schedulePush();
    return record;
  }

  async attachFromBytes(
    entityType: AttachmentEntityType,
    entityId: string,
    fileName: string,
    mimeType: string,
    data: Uint8Array | ArrayBuffer | string
  ): Promise<Attachment> {
    assertTauriRuntime();

    let bytesBase64: string;
    if (typeof data === 'string') {
      assertFileSizeWithinLimit(estimateBase64ByteLength(data));
      bytesBase64 = data;
    } else {
      const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);
      assertFileSizeWithinLimit(uint8.byteLength);
      bytesBase64 = bytesToBase64(uint8);
    }

    const attachmentId = generateUuid();
    const driveFolder = entityTypeToDriveFolder(entityType);

    const saved = await invoke<LocalAttachmentSaveResult>('attachment_save_bytes', {
      fileName,
      mimeType: mimeType || 'application/octet-stream',
      bytesBase64,
      attachmentId,
      driveFolder,
    });

    const record = await attachmentRepository.create(
      {
        entity_type: entityType,
        entity_id: entityId,
        file_name: saved.fileName,
        mime_type: saved.mimeType,
        size_bytes: saved.sizeBytes,
        sha256: saved.sha256,
        local_path: saved.localPath,
        upload_status: 'pending',
      },
      attachmentId
    );

    syncOrchestrator.schedulePush();
    return record;
  }

  async attachFromFile(
    entityType: AttachmentEntityType,
    entityId: string,
    file: File
  ): Promise<Attachment> {
    assertFileSizeWithinLimit(file.size);
    const buffer = await file.arrayBuffer();
    return this.attachFromBytes(
      entityType,
      entityId,
      file.name,
      file.type || 'application/octet-stream',
      buffer
    );
  }

  async ensureLocalFile(attachment: Attachment): Promise<string> {
    assertTauriRuntime();
    if (attachment.local_path) {
      return attachment.local_path;
    }
    if (!attachment.drive_file_id) {
      throw new Error('Attachment file is not available locally or on Google Drive.');
    }
    return this.downloadFromDrive(attachment);
  }

  async downloadFromDrive(attachment: Attachment): Promise<string> {
    assertTauriRuntime();
    if (!attachment.drive_file_id) {
      throw new Error('Attachment does not have a Google Drive file ID.');
    }

    const baseDir = await appDataDir();
    const destPath = await join(
      baseDir,
      'attachments',
      attachment.drive_folder,
      `${attachment.id}_${sanitizeFileName(attachment.file_name)}`
    );

    let decrypt = false;
    try {
      const encStatus = await invoke<DriveEncryptionStatus>('drive_encryption_status');
      decrypt = encStatus.enabled;
    } catch {
      decrypt = false;
    }

    const downloadedPath = await invoke<string>('drive_download_file', {
      fileId: attachment.drive_file_id,
      destPath,
      decrypt,
    });

    const resolvedPath = downloadedPath || destPath;
    await attachmentRepository.updateLocalPath(attachment.id, resolvedPath);
    return resolvedPath;
  }

  async readBase64(attachmentOrId: Attachment | string): Promise<string> {
    assertTauriRuntime();
    const attachment =
      typeof attachmentOrId === 'string'
        ? await attachmentRepository.findById(attachmentOrId)
        : attachmentOrId;

    if (!attachment) {
      throw new Error('Attachment not found.');
    }

    if (attachment.local_path) {
      try {
        return await invoke<string>('attachment_read_base64', {
          localPath: attachment.local_path,
        });
      } catch (err) {
        if (!attachment.drive_file_id) {
          throw err;
        }
      }
    }

    const localPath = await this.downloadFromDrive(attachment);
    return invoke<string>('attachment_read_base64', { localPath });
  }

  async getPreviewDataUrl(attachment: Attachment): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    try {
      const b64 = await this.readBase64(attachment);
      if (!b64) return null;
      const mime = attachment.mime_type || 'application/octet-stream';
      return `data:${mime};base64,${b64}`;
    } catch {
      return null;
    }
  }

  async openAttachment(attachmentOrId: Attachment | string): Promise<void> {
    return this.openExternal(attachmentOrId);
  }

  async openExternal(attachmentOrId: Attachment | string): Promise<void> {
    assertTauriRuntime();
    const attachment =
      typeof attachmentOrId === 'string'
        ? await attachmentRepository.findById(attachmentOrId)
        : attachmentOrId;

    if (!attachment) {
      throw new Error('Attachment not found.');
    }

    if (attachment.local_path) {
      try {
        await invoke<void>('attachment_open_external', {
          localPath: attachment.local_path,
        });
        return;
      } catch (err) {
        if (!attachment.drive_file_id) {
          throw err;
        }
      }
    }

    const localPath = await this.downloadFromDrive(attachment);
    await invoke<void>('attachment_open_external', { localPath });
  }

  async deleteAttachment(id: string): Promise<void> {
    const existing = await attachmentRepository.findById(id);
    await attachmentRepository.softDelete(id);

    if (existing?.local_path && isTauriRuntime()) {
      await invoke<void>('attachment_delete_local', {
        localPath: existing.local_path,
      }).catch(() => {
        // Local file may already have been removed; soft-delete still succeeded.
      });
    }

    syncOrchestrator.schedulePush();
  }
}

export const attachmentService = new AttachmentService();
