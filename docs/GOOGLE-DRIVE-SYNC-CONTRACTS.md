# Google Drive Sync & Attachments — Shared Contracts

This document defines the exact IPC, SQL, and TypeScript contracts shared across the 4 parallel implementation workers. Do NOT deviate from these command names, argument names, or return shapes.

## 1. Google Drive Folder Structure (scope `https://www.googleapis.com/auth/drive.file`)

```text
TauriOS/
├── sync/           # <table_name>.json (or <table_name>.json.enc when E2E encryption enabled)
├── backups/        # tauri-os-backup-YYYY-MM-DD.db (or .db.enc), retain latest 7
└── attachments/
    ├── tasks/
    ├── notes/
    └── transactions/
```

## 2. Unified Google OAuth (Rust `src-tauri/src/oauth.rs`)

Scopes requested together on sign-in:
- `https://www.googleapis.com/auth/drive.file`
- `https://www.googleapis.com/auth/gmail.readonly`
- `https://www.googleapis.com/auth/userinfo.email`

Vault key: keep `messenger:gmail:oauth` (and read/write unified bundle under `google:oauth:bundle` with fallback migration from `messenger:gmail:oauth` so existing Gmail users stay signed in!).

### IPC Commands (OAuth)
- `google_oauth_start(clientId: string, clientSecret?: string | null): Promise<GoogleOAuthStartResult>`
  - Keep `gmail_oauth_start` as a backwards-compatible alias delegating to the unified flow!
- `google_oauth_cancel(): Promise<void>` (keep `gmail_oauth_cancel` alias)
- `google_oauth_status(): Promise<GoogleOAuthStatus>`
- `google_oauth_disconnect(): Promise<void>`
- `gmail_oauth_sync(...)` — continues to work seamlessly using the unified Google OAuth token.

## 3. Google Drive v3 IPC Commands (Rust `src-tauri/src/google_drive.rs`)

All Drive commands run in Rust using the unified Google OAuth access token (auto-refreshing when expired):

- `drive_ensure_structure(): Promise<{ rootId: string; syncId: string; backupsId: string; attachmentsId: string }>`
- `drive_list_files(folderPath: string): Promise<DriveFileMetadata[]>`
  - `folderPath` examples: `"sync"`, `"backups"`, `"attachments/tasks"`, `"attachments/notes"`, `"attachments/transactions"`
- `drive_upload_text(folderPath: string, fileName: string, content: string, encrypt?: boolean): Promise<DriveFileMetadata>`
  - Creates or updates existing file with the same `fileName` inside `folderPath`.
  - When `encrypt === true`, encrypts content with stored AES-256-GCM key before upload.
- `drive_download_text(fileId: string, decrypt?: boolean): Promise<string>`
- `drive_upload_file(folderPath: string, fileName: string, localPath: string, mimeType?: string, encrypt?: boolean): Promise<DriveFileMetadata>`
- `drive_download_file(fileId: string, destPath: string, decrypt?: boolean): Promise<string>`
- `drive_delete_file(fileId: string): Promise<void>`
- `drive_create_db_backup(encrypt?: boolean): Promise<DriveBackupEntry>`
  - Uses `VACUUM INTO` to a temp file, optionally encrypts, uploads to `TauriOS/backups/tauri-os-backup-YYYY-MM-DD.db[.enc]`, deletes temp file, and prunes backups beyond the 7 most recent.
- `drive_restore_db_backup(fileId: string, encrypted?: boolean): Promise<string>`
  - Downloads backup to a local path and returns path (or restores safely via temp copy + verification).

## 4. Client-Side Optional Encryption (Rust `src-tauri/src/crypto.rs`)

- Algorithm: AES-256-GCM with 12-byte random nonce; key derived via PBKDF2-HMAC-SHA256 (100,000 iterations) from user passphrase + 16-byte random salt.
- Stored in DPAPI vault under key `"drive:encryption:key"` (JSON `{ enabled: bool, key_b64: string, salt_b64: string }`).
- Wire format for encrypted payloads: prefix `"TAURIOS_ENC_V1:"` + base64(12-byte nonce || ciphertext+tag).
- IPC Commands:
  - `drive_encryption_status(): Promise<DriveEncryptionStatus>`
  - `drive_encryption_set_passphrase(passphrase: string, enabled: boolean): Promise<DriveEncryptionStatus>`
  - `drive_encryption_disable(): Promise<DriveEncryptionStatus>`

## 5. Local Attachment Cache (Rust `src-tauri/src/attachments.rs` or in `google_drive.rs`)

- Local cache directory: `<app_data_dir>/attachments/<drive_folder>/<attachment_id>_<sanitized_file_name>`
- Hard size limit: `25 * 1024 * 1024` bytes (25 MB).
- IPC Commands:
  - `attachment_save_from_path(sourcePath: string, attachmentId: string, driveFolder: string): Promise<LocalAttachmentSaveResult>`
  - `attachment_save_bytes(fileName: string, mimeType: string, bytesBase64: string, attachmentId: string, driveFolder: string): Promise<LocalAttachmentSaveResult>`
  - `attachment_read_base64(localPath: string): Promise<string>`
  - `attachment_open_external(localPath: string): Promise<void>`
  - `attachment_delete_local(localPath: string): Promise<void>`

## 6. Worker File Ownership (Strict Non-Overlapping Boundaries)

- **Worker 1 (Rust Backend):** `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`, `src-tauri/src/oauth.rs`, `src-tauri/src/google_drive.rs`, `src-tauri/src/crypto.rs`, `src-tauri/src/attachments.rs`
  - Also registers migration 005 (`005_attachments_and_drive_sync.sql`) in `src-tauri/src/lib.rs` `migrations_list()`.
- **Worker 2 (Data Layer & Sync Engine):** `src/repositories/AttachmentRepository.ts`, `src/services/AttachmentService.ts`, `src/services/sync/SyncAdapter.ts`, `src/services/sync/GoogleDriveSyncAdapter.ts`, `src/services/sync/SyncOrchestrator.ts`, `src/app/hooks/useAutoSync.ts`
- **Worker 3 (Settings & Sync UI):** `src/stores/useSyncStore.ts`, `src/stores/index.ts`, `src/features/settings/components/GoogleDriveSettings.tsx`, `src/features/settings/components/BackupSettings.tsx`, `src/features/settings/components/MessengerSettings.tsx`, `src/features/settings/SettingsPage.tsx`
- **Worker 4 (Attachments UI & Tests):** `src/components/attachments/AttachmentsSection.tsx`, `src/features/journal/components/TaskDetailsSheet.tsx`, `src/features/notes/components/NoteEditorPanel.tsx`, `src/features/finance/components/TransactionDetailsSheet.tsx`, `tests/sync.test.mjs`, `tests/attachments.test.mjs`
