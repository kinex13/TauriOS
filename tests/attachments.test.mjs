import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const migration005Sql = readFileSync(
  resolve(root, 'src/db/migrations/005_attachments_and_drive_sync.sql'),
  'utf8'
);

async function loadAttachmentsTypesModule() {
  const source = readFileSync(resolve(root, 'src/types/attachments.ts'), 'utf8').replace(
    /^\s*import\s+\{[^}]*\}\s+from\s+['"]\.\/common['"];?\s*$/m,
    ''
  );
  const stripped = stripTypeScriptTypes(source, { mode: 'strip' });
  const encoded = Buffer.from(stripped, 'utf8').toString('base64');
  return import(`data:text/javascript;base64,${encoded}`);
}

function createMigration005Db() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration005Sql);
  return sqlite;
}

function insertAttachment(sqlite, overrides = {}) {
  const row = {
    id: 'att-1',
    entity_type: 'task',
    entity_id: 'task-1',
    file_name: 'receipt.pdf',
    mime_type: 'application/pdf',
    size_bytes: 1024,
    sha256: 'abc123',
    local_path: '/cache/tasks/att-1_receipt.pdf',
    drive_file_id: null,
    drive_folder: 'tasks',
    upload_status: 'pending',
    created_at: '2026-12-20T10:00:00.000Z',
    updated_at: '2026-12-20T10:00:00.000Z',
    deleted_at: null,
    sync_status: 'pending',
    ...overrides,
  };
  sqlite
    .prepare(
      `INSERT INTO attachments (
        id, entity_type, entity_id, file_name, mime_type, size_bytes, sha256,
        local_path, drive_file_id, drive_folder, upload_status,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES (
        $id, $entity_type, $entity_id, $file_name, $mime_type, $size_bytes, $sha256,
        $local_path, $drive_file_id, $drive_folder, $upload_status,
        $created_at, $updated_at, $deleted_at, $sync_status
      )`
    )
    .run(Object.fromEntries(Object.entries(row).map(([k, v]) => [`$${k}`, v])));
  return row;
}

test('migration 005 creates attachments and sync_state tables with expected columns and indexes', () => {
  const sqlite = createMigration005Db();
  try {
    // Idempotent re-execution must not fail
    sqlite.exec(migration005Sql);

    const tables = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => r.name);
    assert.ok(tables.includes('attachments'));
    assert.ok(tables.includes('sync_state'));

    const attachmentCols = sqlite
      .prepare('PRAGMA table_info(attachments)')
      .all()
      .map((c) => c.name);
    assert.deepEqual(attachmentCols, [
      'id',
      'entity_type',
      'entity_id',
      'file_name',
      'mime_type',
      'size_bytes',
      'sha256',
      'local_path',
      'drive_file_id',
      'drive_folder',
      'upload_status',
      'created_at',
      'updated_at',
      'deleted_at',
      'sync_status',
    ]);

    const syncStateCols = sqlite
      .prepare('PRAGMA table_info(sync_state)')
      .all()
      .map((c) => c.name);
    assert.deepEqual(syncStateCols, [
      'id',
      'provider',
      'last_push_at',
      'last_pull_at',
      'last_backup_at',
      'last_error',
      'device_id',
      'encryption_enabled',
      'updated_at',
    ]);

    const indexes = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'attachments'")
      .all()
      .map((r) => r.name);
    assert.ok(indexes.includes('idx_attachments_entity'));
    assert.ok(indexes.includes('idx_attachments_sync'));
    assert.ok(indexes.includes('idx_attachments_updated'));
  } finally {
    sqlite.close();
  }
});

test('attachments table enforces entity_type, drive_folder, upload_status, and sync_status CHECK constraints', () => {
  const sqlite = createMigration005Db();
  try {
    // All valid entity_type / drive_folder pairs succeed
    insertAttachment(sqlite, { id: 'a-task', entity_type: 'task', drive_folder: 'tasks' });
    insertAttachment(sqlite, { id: 'a-note', entity_type: 'note', drive_folder: 'notes' });
    insertAttachment(sqlite, {
      id: 'a-tx',
      entity_type: 'transaction',
      drive_folder: 'transactions',
    });

    // Invalid entity_type fails CHECK
    assert.throws(
      () => insertAttachment(sqlite, { id: 'bad-type', entity_type: 'project' }),
      /CHECK constraint failed/
    );

    // Invalid drive_folder fails CHECK
    assert.throws(
      () => insertAttachment(sqlite, { id: 'bad-folder', drive_folder: 'projects' }),
      /CHECK constraint failed/
    );

    // Invalid upload_status fails CHECK
    assert.throws(
      () => insertAttachment(sqlite, { id: 'bad-upload', upload_status: 'queued' }),
      /CHECK constraint failed/
    );

    // Invalid sync_status fails CHECK
    assert.throws(
      () => insertAttachment(sqlite, { id: 'bad-sync', sync_status: 'dirty' }),
      /CHECK constraint failed/
    );
  } finally {
    sqlite.close();
  }
});

test('soft-delete hides attachment from active entity queries while preserving tombstone for sync', () => {
  const sqlite = createMigration005Db();
  try {
    insertAttachment(sqlite, { id: 'att-1', entity_type: 'task', entity_id: 'task-42' });
    insertAttachment(sqlite, { id: 'att-2', entity_type: 'task', entity_id: 'task-42', file_name: 'photo.png', mime_type: 'image/png' });

    const listActive = () =>
      sqlite
        .prepare(
          'SELECT id FROM attachments WHERE entity_type = ? AND entity_id = ? AND deleted_at IS NULL ORDER BY created_at ASC, id ASC'
        )
        .all('task', 'task-42')
        .map((r) => r.id);

    assert.deepEqual(listActive(), ['att-1', 'att-2']);

    const deletedAt = '2026-12-20T12:00:00.000Z';
    sqlite
      .prepare(
        "UPDATE attachments SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ?"
      )
      .run(deletedAt, deletedAt, 'att-1');

    assert.deepEqual(listActive(), ['att-2']);

    const tombstone = sqlite.prepare('SELECT * FROM attachments WHERE id = ?').get('att-1');
    assert.equal(tombstone.deleted_at, deletedAt);
    assert.equal(tombstone.updated_at, deletedAt);
    assert.equal(tombstone.sync_status, 'pending');
  } finally {
    sqlite.close();
  }
});

test('pending upload queries select active pending/error attachments and exclude uploaded or soft-deleted ones', () => {
  const sqlite = createMigration005Db();
  try {
    insertAttachment(sqlite, { id: 'att-pending', upload_status: 'pending' });
    insertAttachment(sqlite, { id: 'att-error', upload_status: 'error' });
    insertAttachment(sqlite, {
      id: 'att-uploaded',
      upload_status: 'uploaded',
      drive_file_id: 'drv-123',
      sync_status: 'synced',
    });
    insertAttachment(sqlite, {
      id: 'att-deleted',
      upload_status: 'pending',
      deleted_at: '2026-12-20T11:00:00.000Z',
    });

    const queryPendingUploads = () =>
      sqlite
        .prepare(
          "SELECT id FROM attachments WHERE deleted_at IS NULL AND upload_status IN ('pending', 'error') ORDER BY id ASC"
        )
        .all()
        .map((r) => r.id);

    assert.deepEqual(queryPendingUploads(), ['att-error', 'att-pending']);

    sqlite
      .prepare(
        "UPDATE attachments SET upload_status = 'uploaded', drive_file_id = ?, sync_status = 'synced', updated_at = ? WHERE id = ?"
      )
      .run('drv-456', '2026-12-20T13:00:00.000Z', 'att-pending');

    assert.deepEqual(queryPendingUploads(), ['att-error']);
  } finally {
    sqlite.close();
  }
});

test('entityTypeToDriveFolder maps entity types and MAX_ATTACHMENT_SIZE_BYTES enforces 25 MB limit', async () => {
  const { entityTypeToDriveFolder, MAX_ATTACHMENT_SIZE_BYTES } =
    await loadAttachmentsTypesModule();

  assert.equal(entityTypeToDriveFolder('task'), 'tasks');
  assert.equal(entityTypeToDriveFolder('note'), 'notes');
  assert.equal(entityTypeToDriveFolder('transaction'), 'transactions');

  assert.equal(MAX_ATTACHMENT_SIZE_BYTES, 25 * 1024 * 1024);

  const isWithinLimit = (sizeBytes) => sizeBytes >= 0 && sizeBytes <= MAX_ATTACHMENT_SIZE_BYTES;
  assert.equal(isWithinLimit(0), true);
  assert.equal(isWithinLimit(1024 * 1024), true);
  assert.equal(isWithinLimit(MAX_ATTACHMENT_SIZE_BYTES), true);
  assert.equal(isWithinLimit(MAX_ATTACHMENT_SIZE_BYTES + 1), false);
});
