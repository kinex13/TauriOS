import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));

// Exercise the production TypeScript against a fake Tauri SQL bridge without
// touching the user's database or adding a test framework dependency.
function loadDataLayer(database, tauri = true) {
  const modules = new Map();
  const load = (filename) => {
    if (modules.has(filename)) return modules.get(filename).exports;
    const module = { exports: {} };
    modules.set(filename, module);
    const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS },
    });
    runInNewContext(outputText, {
      module,
      exports: module.exports,
      window: tauri ? { __TAURI_INTERNALS__: {} } : {},
      crypto: globalThis.crypto,
      require: (specifier) => {
        if (specifier === '@tauri-apps/plugin-sql') return { default: database };
        assert.ok(specifier.startsWith('.'), `Unexpected dependency: ${specifier}`);
        return load(resolve(dirname(filename), `${specifier}.ts`));
      },
    }, { filename });
    return module.exports;
  };
  return {
    client: load(resolve(root, 'src/db/client.ts')).dbClient,
    ...load(resolve(root, 'src/repositories/TaskRepository.ts')),
    ...load(resolve(root, 'src/repositories/DailyNoteRepository.ts')),
  };
}

test('concurrent reads wait for a single fully initialized database', async () => {
  let loadCount = 0;
  let initialized = false;
  let finishInitialization;
  const pragmas = [];
  const initialization = new Promise((resolve) => { finishInitialization = resolve; });
  const db = {
    async execute(query) {
      pragmas.push(query);
      if (query === 'PRAGMA busy_timeout = 5000;') {
        await initialization;
        initialized = true;
      }
    },
    async select() {
      assert.equal(initialized, true);
      return [{ value: 42 }];
    },
  };
  const { client } = loadDataLayer({ async load() { loadCount += 1; return db; } });
  const first = client.select('SELECT 42');
  const second = client.select('SELECT 42');
  finishInitialization();
  assert.deepEqual(await Promise.all([first, second]), [[{ value: 42 }], [{ value: 42 }]]);
  assert.deepEqual(pragmas, ['PRAGMA foreign_keys = ON;', 'PRAGMA busy_timeout = 5000;']);
  assert.equal(loadCount, 1);
});

test('withWriteLock serializes concurrent sync write batches without interleaving', async () => {
  const { client } = loadDataLayer({ async load() { return { async execute() {} }; } });
  const trace = [];
  let releaseFirst;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });

  const batchA = client.withWriteLock(async () => {
    trace.push('A:start');
    await firstGate;
    trace.push('A:end');
    return 'A';
  });
  const batchB = client.withWriteLock(async () => {
    trace.push('B:start');
    trace.push('B:end');
    return 'B';
  });

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(trace, ['A:start']);
  releaseFirst();
  assert.deepEqual(await Promise.all([batchA, batchB]), ['A', 'B']);
  assert.deepEqual(trace, ['A:start', 'A:end', 'B:start', 'B:end']);
});

for (const failureStage of ['load', 'initialize']) {
  test(`a failed database ${failureStage} can be retried`, async () => {
    let attempts = 0;
    const failure = new Error('Temporary startup failure');
    const db = {
      async execute() {
        if (failureStage === 'initialize' && attempts === 1) throw failure;
      },
    };
    const { client } = loadDataLayer({
      async load() {
        attempts += 1;
        if (failureStage === 'load' && attempts === 1) throw failure;
        return db;
      },
    });
    const failed = await Promise.allSettled([client.getDb(), client.getDb()]);
    assert.ok(failed.every((result) => result.status === 'rejected' && result.reason === failure));
    assert.equal(attempts, 1);
    assert.equal(await client.getDb(), db);
    assert.equal(attempts, 2);
  });
}

test('browser previews do not try to open the native database', async () => {
  let loads = 0;
  const { client } = loadDataLayer({ async load() { loads += 1; } }, false);
  await assert.rejects(client.getDb(), /Tauri/);
  assert.equal(loads, 0);
});

test('large task ranges hydrate all relations in bounded batches and preserve order', async () => {
  const tasks = Array.from({ length: 1201 }, (_, index) => ({ id: `task-${index}`, title: `Task ${index}` }));
  const relationQueries = [];
  const db = {
    async execute() {},
    async select(query, values) {
      if (query.includes('SELECT * FROM tasks')) return tasks;
      assert.ok(values.length <= 500, 'Relation query exceeds its bind budget');
      relationQueries.push({ query, values });
      if (query.includes('FROM tags')) {
        return values.filter((id) => id !== 'task-1').map((id) => ({ id: `tag-${id}`, task_id: id, name: id }));
      }
      assert.ok(query.includes('FROM reminders'));
      return values.map((id) => ({ id: `reminder-${id}`, task_id: id }));
    },
  };
  const { taskRepository } = loadDataLayer({ async load() { return db; } });
  const result = await taskRepository.findByDateRange('2026-01-01', '2026-12-31');
  assert.equal(result.length, tasks.length);
  assert.equal(relationQueries.length, 6);
  result.forEach((task, index) => {
    assert.equal(task.id, tasks[index].id);
    assert.equal(task.reminders[0].id, `reminder-${task.id}`);
    assert.equal(task.tags.length, index === 1 ? 0 : 1);
    if (index !== 1) assert.equal(task.tags[0].id, `tag-${task.id}`);
  });
});

test('an empty task range does not issue relation queries', async () => {
  let selections = 0;
  const db = { async execute() {}, async select() { selections += 1; return []; } };
  const { taskRepository } = loadDataLayer({ async load() { return db; } });
  assert.equal((await taskRepository.findByDate('2026-12-16')).length, 0);
  assert.equal(selections, 1);
});

test('duplicate selected tag IDs do not create duplicate active links', async () => {
  const insertedTags = [];
  const db = {
    async execute(query, values) {
      if (query.includes('INSERT INTO task_tags')) insertedTags.push(values[2]);
      return { rowsAffected: 1 };
    },
  };
  const { tagRepository } = loadDataLayer({ async load() { return db; } });
  await tagRepository.setTaskTags('task-1', ['tag-a', 'tag-a', 'tag-b']);
  assert.deepEqual(insertedTags, ['tag-a', 'tag-b']);
});

function createNoteDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(resolve(root, 'src/db/migrations/001_initial_schema.sql'), 'utf8'));
  const queries = [];
  const bindings = (values) => Object.fromEntries(values.map((value, index) => [`$${index + 1}`, value]));
  const bridge = {
    async select(query, values = []) {
      queries.push(query);
      return sqlite.prepare(query).all(bindings(values));
    },
    async execute(query, values = []) {
      const result = sqlite.prepare(query).run(bindings(values));
      return { rowsAffected: result.changes };
    },
  };
  return { sqlite, queries, ...loadDataLayer({ async load() { return bridge; } }) };
}

test('concurrent note saves use atomic upserts compatible with the actual partial unique index', async () => {
  const { sqlite, queries, dailyNoteRepository } = createNoteDatabase();
  try {
    const [first, second] = await Promise.all([
      dailyNoteRepository.upsert('2026-12-16', 'First edit', 'good'),
      dailyNoteRepository.upsert('2026-12-16', 'Second edit', 'great'),
    ]);
    assert.equal(queries.length, 2);
    assert.ok(queries.every((query) => query.startsWith('INSERT INTO daily_notes')));
    assert.equal(first.id, second.id);
    assert.equal(first.created_at, second.created_at);
    assert.equal(first.content, 'First edit');
    assert.equal(second.content, 'Second edit');
    assert.equal(second.mood, 'great');
    assert.equal(sqlite.prepare('SELECT count(*) AS count FROM daily_notes').get().count, 1);
    assert.equal(sqlite.prepare('SELECT content FROM daily_notes').get().content, second.content);
  } finally {
    sqlite.close();
  }
});

test('updating an existing note preserves identity and creation time and marks it pending', async () => {
  const { sqlite, dailyNoteRepository } = createNoteDatabase();
  try {
    sqlite.exec(`INSERT INTO daily_notes VALUES (
      'existing-id', '2026-12-16', 'Old text', 'okay',
      '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', NULL, 'synced'
    )`);
    const saved = await dailyNoteRepository.upsert('2026-12-16', 'Updated text', null);
    assert.equal(saved.id, 'existing-id');
    assert.equal(saved.created_at, '2026-01-01T00:00:00Z');
    assert.notEqual(saved.updated_at, '2026-01-01T00:00:00Z');
    assert.equal(saved.sync_status, 'pending');
    assert.equal(saved.content, 'Updated text');
    assert.equal(saved.mood, null);
    assert.equal(saved.deleted_at, null);
  } finally {
    sqlite.close();
  }
});

test('saving after soft deletion creates a new active note and preserves the deleted record', async () => {
  const { sqlite, dailyNoteRepository } = createNoteDatabase();
  try {
    const original = await dailyNoteRepository.upsert('2026-12-16', 'Original text', 'good');
    await dailyNoteRepository.softDelete(original.id);
    const replacement = await dailyNoteRepository.upsert('2026-12-16', 'New text', 'great');
    assert.notEqual(replacement.id, original.id);
    assert.equal(replacement.deleted_at, null);
    const deleted = sqlite.prepare('SELECT * FROM daily_notes WHERE id = ?').get(original.id);
    assert.ok(deleted.deleted_at);
    assert.equal(deleted.content, 'Original text');
    assert.equal((await dailyNoteRepository.findByDate('2026-12-16')).id, replacement.id);
    assert.equal(sqlite.prepare('SELECT count(*) AS count FROM daily_notes').get().count, 2);
  } finally {
    sqlite.close();
  }
});

test('softDelete followed by restore brings a task back with deleted_at null and pending sync', async () => {
  const { sqlite, taskRepository } = createNoteDatabase();
  try {
    const created = await taskRepository.create({
      title: 'Restore me',
      scheduled_date: '2026-12-19',
      priority: 'high',
    });
    await taskRepository.softDelete(created.id);
    const deletedRow = sqlite.prepare('SELECT deleted_at FROM tasks WHERE id = ?').get(created.id);
    assert.ok(deletedRow.deleted_at);
    assert.equal(await taskRepository.findById(created.id), null);

    await taskRepository.restore(created.id);
    const restored = await taskRepository.findById(created.id);
    assert.ok(restored);
    assert.equal(restored.deleted_at, null);
    assert.equal(restored.sync_status, 'pending');
    assert.equal(restored.title, 'Restore me');
  } finally {
    sqlite.close();
  }
});
