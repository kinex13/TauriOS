import { BaseEntity } from './common';

export type AttachmentEntityType = 'task' | 'note' | 'transaction';
export type AttachmentDriveFolder = 'tasks' | 'notes' | 'transactions';
export type AttachmentUploadStatus = 'pending' | 'uploaded' | 'error';

export const MAX_ATTACHMENT_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export interface Attachment extends BaseEntity {
  entity_type: AttachmentEntityType;
  entity_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  local_path: string | null;
  drive_file_id: string | null;
  drive_folder: AttachmentDriveFolder;
  upload_status: AttachmentUploadStatus;
}

export interface CreateAttachmentInput {
  entity_type: AttachmentEntityType;
  entity_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  local_path: string | null;
  drive_file_id?: string | null;
  upload_status?: AttachmentUploadStatus;
}

export interface LocalAttachmentSaveResult {
  localPath: string;
  sizeBytes: number;
  sha256: string;
  fileName: string;
  mimeType: string;
}

export function entityTypeToDriveFolder(entityType: AttachmentEntityType): AttachmentDriveFolder {
  switch (entityType) {
    case 'task':
      return 'tasks';
    case 'note':
      return 'notes';
    case 'transaction':
      return 'transactions';
  }
}
