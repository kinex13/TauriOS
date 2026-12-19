import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/notes/NoteDraftStore.ts', import.meta.url), 'utf8');
const module = { exports: {} };
runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS } }).outputText, { module, exports: module.exports });
const { NoteDraftStore } = module.exports;
const note = (id) => ({ id, title: `Note ${id}`, content: 'Original', tags: ['test'] });
const plain = (value) => JSON.parse(JSON.stringify(value));
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
function storage() {
  const entries = new Map();
  return { entries, getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: (key) => entries.delete(key) };
}

test('edits arriving during a save are serialized and the newest edit wins', async () => {
  const firstWrite = deferred();
  const writes = [];
  let active = 0;
  const drafts = new NoteDraftStore(async (id, draft) => {
    active += 1;
    assert.equal(active, 1, 'Writes for one note must never overlap');
    writes.push({ id, ...plain(draft) });
    if (writes.length === 1) await firstWrite.promise;
    active -= 1;
  });
  const first = note('a');
  drafts.edit(first, { content: 'First edit' });
  const saving = drafts.save('a');
  drafts.edit(first, { content: 'Newest edit', tags: ['new'] });
  const overlappingSave = drafts.save('a');
  assert.equal(saving, overlappingSave);
  firstWrite.resolve();
  const saved = await saving;
  assert.deepEqual(writes.map((entry) => entry.content), ['First edit', 'Newest edit']);
  assert.equal(saved.content, 'Newest edit');
  assert.equal(drafts.isDirty('a'), false);
});

test('switching notes keeps each note draft and write target separate', async () => {
  const writes = [];
  const drafts = new NoteDraftStore(async (id, draft) => { writes.push([id, draft.content]); });
  drafts.edit(note('a'), { content: 'Unsaved A' });
  assert.equal(drafts.get(note('b')).content, 'Original');
  drafts.edit(note('b'), { content: 'Unsaved B' });
  await Promise.all(drafts.dirtyIds().map((id) => drafts.save(id)));
  assert.deepEqual(writes, [['a', 'Unsaved A'], ['b', 'Unsaved B']]);
  assert.equal(drafts.get(note('a')).content, 'Unsaved A');
});

test('failed saves survive a new editor session and retry without losing the draft', async () => {
  const cache = storage();
  const original = note('a');
  const failing = new NoteDraftStore(async () => { throw new Error('Disk busy'); }, () => cache);
  failing.edit(original, { content: 'Keep this edit' });
  await assert.rejects(failing.save('a'), /Disk busy/);
  assert.equal(failing.isDirty('a'), true);
  assert.equal(cache.entries.size, 1);
  const recovered = new NoteDraftStore(async () => {}, () => cache);
  assert.equal(recovered.get(original).content, 'Keep this edit');
  assert.equal(recovered.isDirty('a'), true);
  await recovered.save('a');
  assert.equal(recovered.isDirty('a'), false);
  assert.equal(cache.entries.size, 0);
});

test('editing again during a failed save keeps the latest backup', async () => {
  const gate = deferred();
  const cache = storage();
  const drafts = new NoteDraftStore(async () => { await gate.promise; throw new Error('Save failed'); }, () => cache);
  drafts.edit(note('a'), { content: 'First' });
  const pending = drafts.save('a');
  drafts.edit(note('a'), { content: 'Last' });
  gate.resolve();
  await assert.rejects(pending);
  const recovered = new NoteDraftStore(async () => {}, () => cache);
  assert.equal(recovered.get(note('a')).content, 'Last');
});

test('no-op saves do not write and blank titles normalize only after saving', async () => {
  const writes = [];
  const drafts = new NoteDraftStore(async (id, draft) => { writes.push(plain(draft)); });
  drafts.get(note('a'));
  await drafts.save('a');
  assert.equal(writes.length, 0);
  drafts.edit(note('a'), { title: '  ' });
  assert.equal(drafts.get(note('a')).title, '  ');
  await drafts.save('a');
  assert.equal(drafts.get(note('a')).title, 'Untitled Note');
  assert.equal(writes.length, 1);
});

test('deleting a saved note removes its recovery draft', async () => {
  const cache = storage();
  const drafts = new NoteDraftStore(async () => {}, () => cache);
  drafts.edit(note('a'), { content: 'Draft' });
  drafts.forget('a');
  assert.equal(cache.entries.size, 0);
  assert.deepEqual(plain(drafts.dirtyIds()), []);
});

test('unavailable local storage still retains edits in memory and allows saving', async () => {
  const drafts = new NoteDraftStore(async () => {}, () => { throw new Error('Storage blocked'); });
  drafts.edit(note('a'), { content: 'Keep in memory' });
  assert.equal(drafts.get(note('a')).content, 'Keep in memory');
  await drafts.save('a');
  assert.equal(drafts.isDirty('a'), false);
});

test('external note updates reconcile clean drafts without overwriting dirty ones', () => {
  const drafts = new NoteDraftStore(async () => {});
  const initial = note('a');
  assert.equal(drafts.get(initial).content, 'Original');
  const externallyUpdated = { ...initial, content: 'Updated from Banking' };
  assert.equal(drafts.get(externallyUpdated).content, 'Updated from Banking');
  drafts.edit(externallyUpdated, { content: 'Local unsaved edit' });
  const anotherExternal = { ...initial, content: 'Conflicting remote edit' };
  assert.equal(drafts.get(anotherExternal).content, 'Local unsaved edit');
  assert.equal(drafts.isDirty('a'), true);
});
