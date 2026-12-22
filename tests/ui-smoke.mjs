import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// Run against the dev server. Only this test receives a Tauri bridge; its SQL
// executes in an ephemeral database, never in the user's application database.
const { chromium } = process.env.PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href)
  : await import('playwright');
const database = new DatabaseSync(':memory:');
for (const migration of [
  '001_initial_schema.sql',
  '002_notes_and_links.sql',
  '003_rules_is_active.sql',
  '004_transaction_details.sql',
  '005_attachments_and_drive_sync.sql',
]) {
  database.exec(readFileSync(new URL(`../src/db/migrations/${migration}`, import.meta.url), 'utf8'));
}
const output = resolve('artifacts/ui-check');
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  channel: process.env.PLAYWRIGHT_CHANNEL ?? 'msedge',
  timeout: 20000,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
page.setDefaultTimeout(15000);
const failures = [];
page.on('pageerror', (error) => failures.push(error.message));
await page.exposeFunction('__testInvoke', (command, args = {}) => {
  if (command === 'plugin:sql|load') return args.db;
  if (command === 'get_db_path') return 'Isolated UI test database';
  if (command === 'plugin:event|listen') return 1;
  if (command === 'plugin:event|unlisten') return;
  if (command === 'reminder_failures') return null;
  if (command === 'secret_get') return null;
  if (command === 'secret_set' || command === 'secret_delete') return true;
  if (command === 'secrets_status') return {};
  if (command === 'fetch_exchange_rates')
    return { base: 'UAH', rates: { UAH: 1, USD: 41.5, EUR: 45.0 }, updatedAt: new Date().toISOString() };
  if (command.startsWith('plugin:window|')) return;
  if (command === 'plugin:sql|select' || command === 'plugin:sql|execute') {
    const values = Object.fromEntries((args.values ?? []).map((value, i) => [`$${i + 1}`, value]));
    const query = database.prepare(args.query);
    if (command.endsWith('select')) return query.all(values);
    const result = query.run(values);
    return [Number(result.changes), Number(result.lastInsertRowid)];
  }
  throw new Error(`Unexpected native command: ${command}`);
});
await page.addInitScript(() => {
  window.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    unregisterCallback: () => {},
    invoke: (command, args) => window.__testInvoke(command, args),
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
  };
  localStorage.setItem('lifeos_locale', 'en');
  localStorage.setItem('lifeos_theme', 'dark');
});
try {
  await page.goto(process.env.LIFEOS_TEST_URL ?? 'http://127.0.0.1:1420');
  await page.getByRole('navigation', { name: 'Primary navigation' }).waitFor();
  await page.waitForTimeout(700);
  await page.screenshot({ path: resolve(output, 'overview-dark.png'), fullPage: true });
  await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click();
  await page.screenshot({ path: resolve(output, 'overview-light.png'), fullPage: true });
  for (const name of ['Tasks', 'Banking', 'Notes', 'Analytics', 'Settings']) {
    await page
      .locator('button[aria-label="' + name + '"]')
      .first()
      .click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: resolve(output, `${name.toLowerCase()}-light.png`), fullPage: true });
  }
  await page.getByRole('navigation').getByRole('button', { name: 'Overview', exact: true }).click();
  for (let cycle = 0; cycle < 10; cycle++) {
    for (const label of ['Notes', 'Settings', 'Overview']) {
      await page
        .locator('button[aria-label="' + label + '"]')
        .first()
        .click();
      await page.locator('button[aria-current="page"][aria-label="' + label + '"]').waitFor();
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: resolve(output, 'overview-mobile.png'), fullPage: true });
  assert.deepEqual(failures, [], 'No unhandled UI errors');
  console.log('All six screens opened without unhandled errors. Screenshots:', output);
} finally {
  await browser.close();
  database.close();
}
