import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const migration001Sql = readFileSync(
  resolve(root, 'src/db/migrations/001_initial_schema.sql'),
  'utf8'
);
const migration005Sql = readFileSync(
  resolve(root, 'src/db/migrations/005_attachments_and_drive_sync.sql'),
  'utf8'
);

/**
 * Last-Write-Wins (LWW) conflict resolver for offline-first sync records.
 * - Compares ISO 8601 UTC `updated_at` timestamps.
 * - Newer `updated_at` always wins (including soft-delete tombstones).
 * - On an exact timestamp tie, resolves deterministically:
 *   1. If one record is a soft-delete tombstone and the other is active, the tombstone wins
 *      (delete-wins tie-break prevents resurrected ghost records across devices).
 *   2. Otherwise, keeps local (no unnecessary write churn) when content is identical or tied.
 */
function resolveLwwRecord(local, remote) {
  if (!local) {
    return { winner: 'remote', record: { ...remote, sync_status: 'synced' } };
  }
  if (!remote) {
    return { winner: 'local', record: local };
  }

  const localMs = Date.parse(local.updated_at);
  const remoteMs = Date.parse(remote.updated_at);

  if (remoteMs > localMs) {
    return { winner: 'remote', record: { ...remote, sync_status: 'synced' } };
  }
  if (localMs > remoteMs) {
    return { winner: 'local', record: local };
  }

  // Exact updated_at tie-breaking
  const localDeleted = local.deleted_at !== null && local.deleted_at !== undefined;
  const remoteDeleted = remote.deleted_at !== null && remote.deleted_at !== undefined;
  if (remoteDeleted && !localDeleted) {
    return { winner: 'remote', record: { ...remote, sync_status: 'synced' } };
  }
  return { winner: 'local', record: local };
}

/**
 * Backup retention pruner matching the Google Drive sync contract:
 * retains the latest `maxRetained` (default 7) backups sorted newest-first
 * by `modifiedTime` (with filename descending tie-break) and returns `{ kept, toDelete }`.
 */
function planBackupPruning(backups, maxRetained = 7) {
  const sorted = [...backups].sort((a, b) => {
    const timeDiff = Date.parse(b.modifiedTime) - Date.parse(a.modifiedTime);
    if (timeDiff !== 0) return timeDiff;
    return b.name.localeCompare(a.name);
  });
  return {
    kept: sorted.slice(0, maxRetained),
    toDelete: sorted.slice(maxRetained),
  };
}

function createSyncDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration001Sql);
  sqlite.exec(migration005Sql);
  return sqlite;
}

test('LWW merge selects whichever record has the newer updated_at timestamp', () => {
  const localOlder = {
    id: 'task-1',
    title: 'Local old title',
    updated_at: '2026-12-20T10:00:00.000Z',
    deleted_at: null,
    sync_status: 'pending',
  };
  const remoteNewer = {
    id: 'task-1',
    title: 'Remote newer title',
    updated_at: '2026-12-20T10:05:00.000Z',
    deleted_at: null,
    sync_status: 'synced',
  };

  const remoteWins = resolveLwwRecord(localOlder, remoteNewer);
  assert.equal(remoteWins.winner, 'remote');
  assert.equal(remoteWins.record.title, 'Remote newer title');
  assert.equal(remoteWins.record.sync_status, 'synced');

  const localNewer = {
    ...localOlder,
    title: 'Local newest edit',
    updated_at: '2026-12-20T10:10:00.000Z',
  };
  const localWins = resolveLwwRecord(localNewer, remoteNewer);
  assert.equal(localWins.winner, 'local');
  assert.equal(localWins.record.title, 'Local newest edit');
  assert.equal(localWins.record.sync_status, 'pending');
});

test('LWW merge propagates soft-delete tombstones when newer and preserves newer local restores', () => {
  const localActive = {
    id: 'note-1',
    title: 'Active note',
    updated_at: '2026-12-20T09:00:00.000Z',
    deleted_at: null,
    sync_status: 'synced',
  };
  const remoteTombstone = {
    id: 'note-1',
    title: 'Active note',
    updated_at: '2026-12-20T09:30:00.000Z',
    deleted_at: '2026-12-20T09:30:00.000Z',
    sync_status: 'synced',
  };

  // Newer remote soft-delete propagates to local
  const tombstoneApplied = resolveLwwRecord(localActive, remoteTombstone);
  assert.equal(tombstoneApplied.winner, 'remote');
  assert.equal(tombstoneApplied.record.deleted_at, '2026-12-20T09:30:00.000Z');

  // Newer local restore wins over an older remote tombstone
  const localRestored = {
    id: 'note-1',
    title: 'Restored note',
    updated_at: '2026-12-20T10:00:00.000Z',
    deleted_at: null,
    sync_status: 'pending',
  };
  const restoreWins = resolveLwwRecord(localRestored, remoteTombstone);
  assert.equal(restoreWins.winner, 'local');
  assert.equal(restoreWins.record.deleted_at, null);
  assert.equal(restoreWins.record.title, 'Restored note');
});

test('LWW conflict tie-breaking is deterministic on equal updated_at timestamps', () => {
  const ts = '2026-12-20T12:00:00.000Z';

  // Active vs active tie keeps local deterministically
  const activeTie = resolveLwwRecord(
    { id: 'tx-1', title: 'Local', updated_at: ts, deleted_at: null, sync_status: 'pending' },
    { id: 'tx-1', title: 'Remote', updated_at: ts, deleted_at: null, sync_status: 'synced' }
  );
  assert.equal(activeTie.winner, 'local');
  assert.equal(activeTie.record.title, 'Local');

  // Active local vs deleted remote on exact same timestamp prefers tombstone
  const deleteTie = resolveLwwRecord(
    { id: 'tx-2', title: 'Local', updated_at: ts, deleted_at: null, sync_status: 'pending' },
    { id: 'tx-2', title: 'Remote', updated_at: ts, deleted_at: ts, sync_status: 'synced' }
  );
  assert.equal(deleteTie.winner, 'remote');
  assert.equal(deleteTie.record.deleted_at, ts);

  // Remote insert when missing locally
  const remoteNew = resolveLwwRecord(null, {
    id: 'tx-3',
    title: 'New from remote',
    updated_at: ts,
    deleted_at: null,
    sync_status: 'pending',
  });
  assert.equal(remoteNew.winner, 'remote');
  assert.equal(remoteNew.record.sync_status, 'synced');
});

test('SQLite LWW pull merge updates tasks and records sync_state timestamps', () => {
  const sqlite = createSyncDatabase();
  try {
    sqlite.exec(`
      INSERT INTO tasks (
        id, title, description, status, priority, scheduled_date, scheduled_time,
        recurrence_rule, recurrence_end_date, created_at, updated_at, deleted_at, sync_status
      ) VALUES (
        'task-sync-1', 'Local Draft', NULL, 'todo', 'medium', '2026-12-20', NULL,
        'none', NULL, '2026-12-20T08:00:00.000Z', '2026-12-20T08:00:00.000Z', NULL, 'pending'
      )
    `);

    const remoteTasks = [
      {
        id: 'task-sync-1',
        title: 'Updated On Other Device',
        description: 'Synced description',
        status: 'done',
        priority: 'high',
        scheduled_date: '2026-12-20',
        scheduled_time: null,
        recurrence_rule: 'none',
        recurrence_end_date: null,
        created_at: '2026-12-20T08:00:00.000Z',
        updated_at: '2026-12-20T09:00:00.000Z',
        deleted_at: null,
        sync_status: 'synced',
      },
      {
        id: 'task-sync-2',
        title: 'Created Remotely',
        description: null,
        status: 'todo',
        priority: 'low',
        scheduled_date: '2026-12-21',
        scheduled_time: null,
        recurrence_rule: 'none',
        recurrence_end_date: null,
        created_at: '2026-12-20T09:15:00.000Z',
        updated_at: '2026-12-20T09:15:00.000Z',
        deleted_at: null,
        sync_status: 'synced',
      },
    ];

    for (const remote of remoteTasks) {
      const local = sqlite.prepare('SELECT * FROM tasks WHERE id = ?').get(remote.id) ?? null;
      const decision = resolveLwwRecord(local, remote);
      if (decision.winner === 'remote') {
        const r = decision.record;
        sqlite
          .prepare(
            `INSERT INTO tasks (
              id, title, description, status, priority, scheduled_date, scheduled_time,
              recurrence_rule, recurrence_end_date, created_at, updated_at, deleted_at, sync_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              description = excluded.description,
              status = excluded.status,
              priority = excluded.priority,
              scheduled_date = excluded.scheduled_date,
              scheduled_time = excluded.scheduled_time,
              recurrence_rule = excluded.recurrence_rule,
              recurrence_end_date = excluded.recurrence_end_date,
              updated_at = excluded.updated_at,
              deleted_at = excluded.deleted_at,
              sync_status = 'synced'`
          )
          .run(
            r.id,
            r.title,
            r.description,
            r.status,
            r.priority,
            r.scheduled_date,
            r.scheduled_time,
            r.recurrence_rule,
            r.recurrence_end_date,
            r.created_at,
            r.updated_at,
            r.deleted_at
          );
      }
    }

    const merged1 = sqlite.prepare('SELECT title, status, sync_status FROM tasks WHERE id = ?').get('task-sync-1');
    const merged2 = sqlite.prepare('SELECT title, sync_status FROM tasks WHERE id = ?').get('task-sync-2');
    assert.deepEqual({ ...merged1 }, { title: 'Updated On Other Device', status: 'done', sync_status: 'synced' });
    assert.deepEqual({ ...merged2 }, { title: 'Created Remotely', sync_status: 'synced' });

    // Record sync_state entry
    sqlite
      .prepare(
        `INSERT INTO sync_state (
          id, provider, last_push_at, last_pull_at, last_backup_at,
          last_error, device_id, encryption_enabled, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'google-drive',
        'google_drive',
        '2026-12-20T09:16:00.000Z',
        '2026-12-20T09:16:05.000Z',
        '2026-12-20T09:00:00.000Z',
        null,
        'device-win-1',
        1,
        '2026-12-20T09:16:05.000Z'
      );

    const state = sqlite.prepare('SELECT * FROM sync_state WHERE id = ?').get('google-drive');
    assert.equal(state.provider, 'google_drive');
    assert.equal(state.encryption_enabled, 1);
    assert.equal(state.last_pull_at, '2026-12-20T09:16:05.000Z');
  } finally {
    sqlite.close();
  }
});

test('7-backup retention pruning keeps the 7 most recent backups and prunes older ones', () => {
  const makeBackup = (day, encrypted = false) => {
    const dd = String(day).padStart(2, '0');
    return {
      fileId: `file-${dd}`,
      name: `tauri-os-backup-2026-12-${dd}.db${encrypted ? '.enc' : ''}`,
      sizeBytes: 204800,
      modifiedTime: `2026-12-${dd}T03:00:00.000Z`,
      encrypted,
    };
  };

  // Fewer than 7 backups -> nothing pruned
  const smallSet = [makeBackup(1), makeBackup(2), makeBackup(3)];
  const smallPlan = planBackupPruning(smallSet, 7);
  assert.equal(smallPlan.kept.length, 3);
  assert.equal(smallPlan.toDelete.length, 0);

  // Exactly 7 backups -> nothing pruned
  const exactSet = Array.from({ length: 7 }, (_, i) => makeBackup(i + 1));
  const exactPlan = planBackupPruning(exactSet, 7);
  assert.equal(exactPlan.kept.length, 7);
  assert.equal(exactPlan.toDelete.length, 0);

  // 10 unsorted backups (mix of plain and encrypted) -> latest 7 kept, oldest 3 pruned
  const tenSet = [
    makeBackup(5, true),
    makeBackup(10, true),
    makeBackup(2, false),
    makeBackup(8, false),
    makeBackup(1, false),
    makeBackup(9, true),
    makeBackup(4, false),
    makeBackup(7, true),
    makeBackup(3, false),
    makeBackup(6, false),
  ];
  const prunedPlan = planBackupPruning(tenSet, 7);
  assert.deepEqual(
    prunedPlan.kept.map((b) => b.fileId),
    ['file-10', 'file-09', 'file-08', 'file-07', 'file-06', 'file-05', 'file-04']
  );
  assert.deepEqual(
    prunedPlan.toDelete.map((b) => b.fileId),
    ['file-03', 'file-02', 'file-01']
  );
});
