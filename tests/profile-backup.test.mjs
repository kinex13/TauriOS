import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ts from 'typescript';

function load(file, dependencies) {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, name => dependencies[name]);
  return exports;
}

function service(db, file, interrupt) {
  const client = {
    withWriteLock: fn => fn(),
    select: sql => db.prepare(sql).all(),
    execute(sql, values = []) {
      db.prepare(sql.replace(/\$\d+/g, '?')).run(...values);
      if (/INTO transactions/.test(sql)) interrupt?.();
    },
  };
  const bridge = { dbClient: client, isTauriRuntime: () => true };
  return load('src/services/BackupService.ts', {
    '../db/client': bridge,
    '../repositories/BackupRepository': load('src/repositories/BackupRepository.ts', { '../db/client': bridge }),
    '../app/i18n': { tr: (_, en) => en },
    '@tauri-apps/plugin-dialog': { save: () => file, open: () => file },
    '@tauri-apps/plugin-fs': { readTextFile: path => readFileSync(path, 'utf8'), writeTextFile: writeFileSync },
  }).backupService;
}

function migrate(db) {
  for (const file of readdirSync('src/db/migrations').filter(f => f.endsWith('.sql')).sort())
    db.exec(readFileSync(join('src/db/migrations', file), 'utf8'));
  db.exec('PRAGMA foreign_keys=ON');
}

function state(db) {
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
    .map(({ name }) => [name, db.prepare('SELECT * FROM ' + name + ' ORDER BY id').all()]));
}

if (process.argv[2] === '--interrupt-restore') {
  const db = new DatabaseSync(process.argv[3]);
  db.exec('PRAGMA foreign_keys=ON');
  const api = service(db, process.argv[4], () => process.exit(73));
  await api.applyJsonSnapshot((await api.pickJsonSnapshot()).tables);
} else test('profile backup, interrupted restore, rollback and retry', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'tos03-'));
  const handles = new Set();
  function open(name) {
    const db = new DatabaseSync(join(dir, name));
    handles.add(db);
    return db;
  }
  t.after(() => {
    for (const db of handles) if (db.isOpen) db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const src = open('source.db');
  migrate(src);
  const file = join(dir, 'export.json');
  const cache = join(dir, 'attachments', 'notes');
  mkdirSync(cache, { recursive: true });
  const path = join(cache, 'f_fixture.bin');
  const bytes = Buffer.from([0, 255, 37, 128, 10]);
  writeFileSync(path, bytes);
  const marker = randomUUID();
  writeFileSync(join(dir, 'vault-canary'), marker);
  src.exec(`
    INSERT INTO tasks(id,title,scheduled_date,created_at,updated_at) VALUES ('t','task','2026-01-01','1','1'),('u','next','2026-01-02','1','1');
    UPDATE tasks SET recurrence_parent_id='t' WHERE id='u';
    INSERT INTO accounts(id,name,type,created_at,updated_at) VALUES ('a','wallet','cash','1','1');
    INSERT INTO transactions(id,account_id,type,amount,occurred_at,created_at,updated_at) VALUES ('x','a','income',12.34,'1','1','1'),('y','a','expense',0.01,'2','2','2');
    INSERT INTO notes(id,title,content,linked_transaction_id,created_at,updated_at) VALUES ('n','note','body','x','1','1');
    INSERT INTO daily_notes(id,note_date,content,created_at,updated_at) VALUES ('d','2026-01-01','daily','1','1');
    INSERT INTO sync_state(id,provider,device_id,updated_at) VALUES ('s','drive','device','1');
  `);
  src.prepare("INSERT INTO attachments(id,entity_type,entity_id,file_name,size_bytes,sha256,local_path,drive_folder,created_at,updated_at) VALUES ('f','note','n','fixture.bin',?,?,?,'notes','1','1')")
    .run(bytes.length, createHash('sha256').update(bytes).digest('hex'), path);
  const original = state(src);
  await service(src, file).exportJsonSnapshot();
  const backup = join(dir, 'backup.db');
  src.prepare('VACUUM INTO ?').run(backup);
  for (const name of [file, backup]) {
    assert.ok(!readFileSync(name).includes(marker));
    assert.ok(!/access_token|refresh_token|key_b64|salt_b64/i.test(readFileSync(name, 'latin1')));
  }
  copyFileSync(path, join(dir, 'cache-copy'));
  rmSync(path);
  copyFileSync(backup, join(dir, 'restored.db'));
  const physical = state(open('restored.db'));
  assert.deepEqual(physical, original);
  copyFileSync(join(dir, 'cache-copy'), path);
  assert.deepEqual(readFileSync(physical.attachments[0].local_path), bytes);
  writeFileSync(join(dir, 'bad.db'), readFileSync(backup).subarray(0, 100));
  assert.throws(() => state(open('bad.db')));
  const target = open('target.db');
  migrate(target);
  target.exec("INSERT INTO tasks(id,title,scheduled_date,created_at,updated_at) VALUES ('t','old','2026-01-01','1','1')");
  const before = state(target);
  const bad = join(dir, 'bad.json');
  writeFileSync(bad, readFileSync(file).subarray(0, 100));
  await assert.rejects(service(target, bad).pickJsonSnapshot());
  const api = service(target, file);
  const { tables } = await api.pickJsonSnapshot();
  writeFileSync(bad, JSON.stringify({ tables: { ...tables, notes: [null] } }));
  await assert.rejects(service(target, bad).pickJsonSnapshot(), /Invalid snapshot row/);
  const legacy = structuredClone(tables);
  delete legacy.attachments;
  writeFileSync(bad, JSON.stringify({ schemaVersion: 4, tables: legacy }));
  assert.equal((await service(target, bad).pickJsonSnapshot()).tables.notes.length, 1);
  const broken = structuredClone(tables);
  broken.transactions[1].amount = -1;
  await assert.rejects(api.applyJsonSnapshot(broken), /CHECK/);
  assert.deepEqual(state(target), before);
  target.close();
  const child = spawnSync(process.execPath, [import.meta.filename, '--interrupt-restore', join(dir, 'target.db'), file]);
  assert.equal(child.status, 73);
  const reopened = open('target.db');
  assert.deepEqual(state(reopened), before);
  const retry = service(reopened, file);
  await retry.applyJsonSnapshot(tables);
  const first = state(reopened);
  tables.tasks.reverse();
  await retry.applyJsonSnapshot(tables);
  assert.deepEqual(state(reopened), first);
  assert.deepEqual(first, { ...original, sync_state: [] });
  assert.deepEqual(readFileSync(first.attachments[0].local_path), bytes);
  assert.deepEqual(state(src), original);
});
