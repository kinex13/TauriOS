-- 005_attachments_and_drive_sync.sql
-- Adds offline-first attachments linked to tasks, notes, and transactions,
-- plus sync_state tracking for Google Drive incremental sync and daily backups.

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
);

CREATE INDEX IF NOT EXISTS idx_attachments_entity
  ON attachments (entity_type, entity_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_attachments_sync
  ON attachments (sync_status, upload_status);

CREATE INDEX IF NOT EXISTS idx_attachments_updated
  ON attachments (updated_at);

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
);
