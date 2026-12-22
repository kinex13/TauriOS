import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { poll, subscribeUntilDisposed, afterSaving, LatestOperation } from '../src/services/Operations.ts';
import { applyRules } from '../src/services/RuleApplication.ts';

function load(file, deps) {
  const code = ts.transpileModule(readFileSync('src/' + file + '.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function('exports', 'require', code)(exports, (name) => {
    assert.ok(deps[name], name);
    return deps[name];
  });
  return exports;
}
function fixture() {
  const db = new DatabaseSync(':memory:');
  const bindings = (params) => Object.fromEntries(params.map((v, i) => ['$' + (i + 1), v]));
  const dbClient = {
    execute: async (query, params = []) => ({
      rowsAffected: db.prepare(query).run(bindings(params)).changes,
    }),
    select: async (query, params = []) => db.prepare(query).all(bindings(params)),
    withWriteLock: (fn) => fn(),
  };
  const deps = {
    '../db/client': { dbClient },
    '../types/common': { nowUtcIso: () => new Date().toISOString() },
    './BaseRepository': { BaseRepository: class {} },
    './AccountRepository': {},
  };
  return { db, deps };
}
test('rule priority, protected manual categories, atomic rollback and retry', async () => {
  const { db, deps } = fixture();
  db.exec(
    "CREATE TABLE categories(id,type,deleted_at);INSERT INTO categories VALUES('food','expense',NULL),('other','expense',NULL);CREATE TABLE transactions(id,type,description,category_id,category_source,updated_at,sync_status,deleted_at);INSERT INTO transactions(id,type,description,category_source) VALUES('a','expense','Cafe',NULL),('b','expense','Cafe',NULL),('c','expense','Cafe','manual'),('d','transfer','Cafe',NULL)"
  );
  const { transactionRepository: repo } = load('repositories/TransactionRepository', deps);
  repo.findFiltered = async () => db.prepare('SELECT * FROM transactions').all();
  const rules = {
    findAllOrdered: async () =>
      ['food', 'other'].map((category_id) => ({
        category_id,
        keyword: 'cafe',
        match_type: 'contains',
        is_active: 1,
      })),
  };
  db.exec(
    "CREATE TRIGGER failure BEFORE UPDATE ON transactions WHEN NEW.id='b' BEGIN SELECT RAISE(ABORT,'failed'); END"
  );
  await assert.rejects(applyRules(rules, repo), /failed/);
  assert.equal(db.prepare('SELECT count(category_id) n FROM transactions').get().n, 0);
  db.exec('DROP TRIGGER failure');
  assert.equal(await applyRules(rules, repo), 2);
  assert.equal(await applyRules(rules, repo), 0);
  assert.deepEqual(
    db
      .prepare('SELECT category_id FROM transactions ORDER BY id')
      .all()
      .map((x) => x.category_id),
    ['food', 'food', null, null]
  );
  db.close();
});
test('a failed save prevents creation and selection', async () => {
  let called = 0;
  await assert.rejects(
    afterSaving(
      'a',
      async () => false,
      () => called++
    )
  );
  assert.equal(called, 0);
  await afterSaving(
    'a',
    async () => true,
    () => called++
  );
  assert.equal(called, 1);
});
test('latest response wins, cancellation and failure settle loading', async () => {
  const op = new LatestOperation(),
    seen = [],
    states = [];
  const older = Promise.withResolvers();
  const run = (task) =>
    op.run(
      'load',
      task,
      (v) => seen.push(v),
      (s) => states.push(s)
    );
  const first = run(() => older.promise);
  await run(async () => 2);
  older.resolve(1);
  await first;
  assert.deepEqual(seen, [2]);
  await run(async () => {
    throw Error('sensitive');
  });
  assert.equal(states.at(-1).error.code, 'failed');
  assert.ok(!JSON.stringify(states).includes('sensitive'));
  await run(async () => {
    throw Object.assign(Error(), { name: 'AbortError' });
  });
  assert.equal(states.at(-1).status, 'idle');
});
test('10 remounts, late listeners and slow polling', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let listeners = 0,
    calls = 0;
  for (let i = 0; i < 10; i++) {
    const gate = Promise.withResolvers();
    const off = subscribeUntilDisposed(() => gate.promise, assert.fail);
    off();
    off();
    listeners++;
    gate.resolve(() => listeners--);
    await gate.promise;
    assert.equal(listeners, 0);
    const stop = poll(
      10,
      async () => {
        calls++;
        await gate.promise;
      },
      assert.fail
    );
    t.mock.timers.tick(50);
    stop();
    stop();
    await gate.promise;
    t.mock.timers.tick(100);
    assert.equal(calls, i + 1);
  }
});
test('concurrent sync, failed upload, edit during upload, acknowledgment and conflict', async () => {
  const { db, deps } = fixture();
  db.exec(
    "CREATE TABLE tasks(id TEXT PRIMARY KEY, updated_at TEXT,sync_status TEXT);INSERT INTO tasks VALUES('a','2026-01-01','pending')"
  );
  const { syncRepository: repo } = load('repositories/SyncRepository', deps);
  let calls = 0;
  const adapter = {
    async syncAll() {
      const rows = await repo.pending('tasks');
      if (rows.length) {
        calls++;
        if (calls === 1) throw Error('offline');
        if (calls === 2) db.exec("UPDATE tasks SET updated_at='2026-01-02'");
        await repo.acknowledge('tasks', rows);
      }
      return { errors: [] };
    },
  };
  const { SyncOrchestrator } = load('services/sync/SyncOrchestrator', {
    '../../db/client': { isTauriRuntime: () => true },
    './GoogleDriveSyncAdapter': { googleDriveSyncAdapter: adapter },
  });
  const sync = new SyncOrchestrator();
  await assert.rejects(Promise.all([sync.syncNow(), sync.syncNow()]), /offline/);
  assert.equal(calls, 1);
  await sync.syncNow();
  assert.equal((await repo.pending('tasks')).length, 1);
  await sync.syncNow();
  await sync.syncNow();
  assert.equal(calls, 3);
  assert.equal(await repo.mergeTableRecords('tasks', [{ id: 'a', updated_at: '2026-01-01' }], []), 0);
  assert.equal(await repo.mergeTableRecords('tasks', [{ id: 'a', updated_at: '2026-01-03' }], []), 1);
  await assert.rejects(repo.snapshot('other'));
  db.close();
});
test('SQL and driver imports stay behind repository boundaries', () => {
  for (const path of readdirSync('src', { recursive: true }).map((p) => p.replaceAll('\\', '/'))) {
    if (!/\.tsx?$/.test(path) || /^(db|repositories)\//.test(path)) continue;
    const code = readFileSync('src/' + path, 'utf8');
    assert.doesNotMatch(
      code,
      /@tauri-apps\/plugin-sql|dbClient\.(execute|select)\(|\b(?:INSERT INTO|DELETE FROM|SELECT [^\n]+ FROM|UPDATE \w+ SET)\b/,
      path
    );
  }
});
