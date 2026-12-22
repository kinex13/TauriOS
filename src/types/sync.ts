export type DriveSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export interface GoogleOAuthStatus {
  connected: boolean;
  email: string | null;
  scopes: string[];
  expiresAt: number | null;
  driveEnabled: boolean;
  gmailEnabled: boolean;
}

export interface GoogleOAuthStartResult {
  email: string;
  expiresAt: number;
  scopes: string[];
}

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime: string;
}

export interface DriveBackupEntry {
  fileId: string;
  name: string;
  sizeBytes: number;
  modifiedTime: string;
  encrypted: boolean;
}

export interface DriveEncryptionStatus {
  enabled: boolean;
  hasKeyStored: boolean;
}

export interface SyncStateRecord {
  id: string;
  provider: string;
  last_push_at: string | null;
  last_pull_at: string | null;
  last_backup_at: string | null;
  last_error: string | null;
  device_id: string;
  encryption_enabled: number;
  updated_at: string;
}

export interface DriveSyncSummary {
  pushedRecords: number;
  pulledRecords: number;
  attachmentsUploaded: number;
  attachmentsDownloaded: number;
  backupCreated: boolean;
  syncedAt: string;
  errors: string[];
}
