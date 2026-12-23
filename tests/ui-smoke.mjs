import { compare, contrast } from './visual.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// Run against the local preview. Only this test receives a Tauri bridge; its SQL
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
const page = await browser.newPage({
  timezoneId: 'UTC',
  locale: 'en-US',
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 880 },
  reducedMotion: 'reduce',
});
await page.clock.setFixedTime(new Date('2026-06-17T12:00:00Z'));
await page.route('**/*', (route) =>
  new URL(route.request().url()).origin ===
  new URL(process.env.LIFEOS_TEST_URL ?? 'http://127.0.0.1:1420').origin
    ? route.continue()
    : route.abort()
);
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
    return JSON.stringify({ source: 'NBU', data: [{ cc: 'USD', rate: 41.5 }, { cc: 'EUR', rate: 45 }] });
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
  if (!localStorage.lifeos_locale) localStorage.setItem('lifeos_locale', 'en');
  if (!localStorage.lifeos_theme_mode) localStorage.setItem('lifeos_theme_mode', 'dark');
});
const nav = page.getByRole('navigation', { name: 'Primary navigation' });
const button = (name) => page.getByRole('button', { name, exact: true });
const sections = ['Overview', 'Tasks', 'Banking', 'Notes', 'Analytics', 'Settings'];
async function navigate(name) {
  const target = name === 'Settings' ? button(name) : nav.getByRole('button', { name, exact: true });
  await target.click();
  await page.locator('button[aria-current="page"][aria-label="' + name + '"]').waitFor();
  assert.equal(await page.locator('button[aria-current="page"]').count(), 1);
  await page.getByRole('main').waitFor();
}

async function inspect(label, overview = false) {
  if (overview) await page.locator('.sky-charts .recharts-wrapper > svg').nth(1).waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  const screenshot = await page.screenshot({ path: resolve(output, label + '.png'), animations: 'disabled' });
  if (['overview-dark', 'overview-light', 'overview-390'].includes(label) || label.includes('-scale-')) {
    compare(label, screenshot, output, failures);
    await contrast(page, label, failures);
  }
  const issues = await page.evaluate((overview) => {
    const errors = [];
    const rect = (el) => el.getBoundingClientRect();
    const viewport = [innerWidth, innerHeight];
    for (const selector of ['.lifeos-shell', '.sky-window']) {
      const { left, top, right, bottom } = rect(document.querySelector(selector));
      if ([left, top, right - innerWidth, bottom - innerHeight].some((v) => Math.abs(v) > 1))
        errors.push(selector + ' edges ' + [left, top, right, bottom].map(Math.round) + ' vs ' + viewport);
    }
    for (const el of [document.documentElement, ...document.querySelectorAll('.workspace-scroll, main')]) {
      if (el.scrollWidth > el.clientWidth + 1)
        errors.push(
          (el.className || el.tagName) + ' horizontal overflow ' + (el.scrollWidth - el.clientWidth)
        );
    }
    for (const el of document.querySelectorAll('nav button, .rail-bottom button')) {
      const r = rect(el);
      if (
        !el.ariaLabel ||
        el.tabIndex < 0 ||
        r.left < -1 ||
        r.right > innerWidth + 1 ||
        !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      )
        errors.push('unreachable control ' + el.ariaLabel);
    }
    if (overview) {
      const charts = document.querySelectorAll('.sky-charts .recharts-wrapper > svg');
      if (charts.length !== 2) errors.push('expected two activity charts');
      for (const chart of charts) {
        const r = rect(chart);
        const card = rect(chart.closest('section'));
        if (
          r.width < 100 ||
          r.height < 50 ||
          r.left < card.left - 1 ||
          r.right > card.right + 1 ||
          r.top < card.top - 1 ||
          r.bottom > card.bottom + 1
        )
          errors.push('chart outside card or collapsed');
      }
    }
    return errors;
  }, overview);
  for (const issue of issues) failures.push(label + ' ' + issue);
}

async function theme(mode) {
  await page.waitForFunction(
    (mode) =>
      document.documentElement.classList.contains('dark') === (mode === 'dark') &&
      localStorage.lifeos_theme_mode === mode,
    mode
  );
  await button('Switch to ' + (mode === 'dark' ? 'light' : 'dark') + ' theme').waitFor();
}

try {
  await page.goto(process.env.LIFEOS_TEST_URL ?? 'http://127.0.0.1:1420');
  await nav.waitFor();
  await theme('dark');
  await inspect('overview-dark', true);
  await button('Switch to light theme').click();
  await theme('light');
  for (const [width, height] of [
    [1440, 880],
    [1024, 680],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    for (const name of sections) {
      await navigate(name);
      await inspect(name.toLowerCase() + (width === 1440 ? '-light' : '-' + width), name === 'Overview');
    }
  }
  await page.setViewportSize({ width: 1440, height: 880 });
  await nav.getByRole('button', { name: 'Overview' }).press('Enter');
  await button('New task').click();
  const input = page.getByPlaceholder('What needs to be done?');
  await input.fill('Smoke task');
  await button('Add task').click();
  await input.waitFor({ state: 'hidden' });
  assert.ok(database.prepare('SELECT id FROM tasks WHERE title = ?').get('Smoke task'));
  for (let cycle = 0; cycle < 10; cycle++) {
    for (const name of ['Notes', 'Settings', 'Overview']) await navigate(name);
  }
  await page.evaluate(() => localStorage.setItem('lifeos_locale', 'ru'));
  await page.reload();
  await page.getByRole('navigation').waitFor();
  for (const name of ['Обзор', 'Задачи', 'Финансы', 'Заметки', 'Аналитика', 'Настройки'])
    await button(name).waitFor();
  await button('Новая задача').waitFor();
  await inspect('overview-ru', true);
  for (const [name, preset] of [
    ['Розовый закат', 'sunset'],
    ['Ночь', 'night'],
  ]) {
    await button('Настройки').click();
    await button(name).click();
    assert.equal(await button(name).getAttribute('aria-pressed'), 'true');
    await nav.getByRole('button', { name: 'Обзор', exact: true }).click();
    await page.reload();
    await page.locator('.lifeos-shell[data-scene="' + preset + '"]').waitFor();
    await inspect('overview-' + preset, true);
  }
  const session = await page.context().newCDPSession(page);
  for (const [locale, action, hint] of [
    ['ru', 'Новая задача', 'Добавить в план на сегодня'],
    ['uk', 'Нове завдання', 'Додати в план на сьогодні'],
  ]) {
    await page.evaluate((locale) => localStorage.setItem('lifeos_locale', locale), locale);
    for (const scale of [1.25, 1.5]) {
      const label = locale + '-scale-' + scale * 100;
      await session.send('Emulation.setDeviceMetricsOverride', {
        width: Math.round(1440 / scale),
        height: Math.round(900 / scale),
        deviceScaleFactor: scale,
        mobile: false,
      });
      await page.reload();
      await button(action).first().waitFor();
      assert.equal(await page.evaluate(() => devicePixelRatio), scale);
      const longLabel = page.getByText(hint, { exact: true });
      await longLabel.waitFor();
      if (
        await longLabel.evaluate(
          (el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1
        )
      )
        failures.push(label + ' clipped ' + hint);
      await inspect(label, true);
    }
  }
  assert.deepEqual(failures, []);
  console.log('UI checks passed. Screenshots:', output);
} finally {
  if (failures.length) console.error([...new Set(failures.map((f) => f.replace(/^\S+ /, '')))]);
  await browser.close();
  database.close();
}
