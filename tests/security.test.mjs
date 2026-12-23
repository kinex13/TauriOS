import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL('../src-tauri/' + file, import.meta.url), 'utf8');
const { windows, security } = JSON.parse(read('tauri.conf.json')).app;
const cap = JSON.parse(read('capabilities/default.json'));

test('only local main has explicit IPC rights', () => {
  assert.deepEqual(windows.map((w) => w.label), ['main']);
  assert.deepEqual(security.capabilities, [cap.identifier]);
  assert.deepEqual(cap.windows, ['main']);
  assert.equal(cap.remote, undefined);
  assert.equal(cap.webviews, undefined);
  assert.ok(cap.permissions.includes('organizer'));
  assert.ok(cap.permissions.every((p) => !p.includes('*') && !p.endsWith(':default')));
  for (const p of ['core:app:allow-version', 'fs:allow-read-file', 'fs:allow-write-file', 'sql:allow-close']) {
    assert.ok(!cap.permissions.includes(p));
  }
  const commands = read('permissions/organizer.toml');
  for (const cmd of ['drive_delete_file', 'telegram_api_get', 'gmail_fetch_feed', 'messenger_http_get']) {
    assert.ok(!commands.includes('"' + cmd + '"'));
  }
});

test('production blocks foreign scripts, frames, forms and network access', () => {
  const rules = new Map(security.csp.split(';').map((rule) => {
    const [name, ...values] = rule.trim().split(/\s+/);
    return [name, values];
  }));
  for (const name of ['default-src', 'base-uri', 'form-action', 'frame-ancestors']) {
    assert.deepEqual(rules.get(name), ["'none'"]);
  }
  assert.deepEqual(rules.get('script-src'), ["'self'"]);
  assert.deepEqual(rules.get('connect-src'), ['ipc:', 'http://ipc.localhost']);
  assert.deepEqual(rules.get('img-src'), ["'self'", 'data:']);
  assert.ok(!rules.has('frame-src'));
  assert.doesNotMatch(security.csp, /\*|unsafe-eval|https:|ws:/);
});
