import { compare, contrast, sharpness } from './visual.mjs';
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
  if (command === 'set_acrylic') return false;
  if (command === 'plugin:sql|load') return args.db;
  if (command === 'get_db_path') return 'Isolated UI test database';
  if (command === 'plugin:event|listen') return 1;
  if (command === 'plugin:event|unlisten') return;
  if (command === 'reminder_failures') return null;
  if (command === 'secret_get') return null;
  if (command === 'secret_set' || command === 'secret_delete') return true;
  if (command === 'secrets_status') return {};
  if (command === 'fetch_exchange_rates')
    return JSON.stringify({
      source: 'NBU',
      data: [
        { cc: 'USD', rate: 41.5 },
        { cc: 'EUR', rate: 45 },
      ],
    });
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
  if (
    ['overview-dark', 'overview-light', 'overview-390', 'overview-bloom', 'overview-mist'].includes(label) ||
    label.includes('-scale-')
  ) {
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
    const dialog = document.querySelector('[role=dialog]');
    if (dialog) {
      const { left, top, right, bottom } = rect(dialog);
      if (
        left < -1 ||
        top < -1 ||
        right > innerWidth + 1 ||
        bottom > innerHeight + 1 ||
        dialog.scrollWidth > dialog.clientWidth + 1
      )
        errors.push('dialog overflow');
    }
    for (const el of dialog ? [] : document.querySelectorAll('nav button, .rail-bottom button')) {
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
  await inspect('new-task');
  await button('Add task').click();
  await input.waitFor({ state: 'hidden' });
  assert.ok(database.prepare('SELECT id FROM tasks WHERE title = ?').get('Smoke task'));
  const search = page.getByPlaceholder('Search tasks, notes & transactions...');
  await search.fill('Smoke task');
  await page.getByText('Smoke task', { exact: true }).last().waitFor();
  await inspect('search-task');
  await search.press('Escape');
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
    ['Цветение', 'bloom'],
    ['Дымка', 'mist'],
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
    if (['sunset', 'night'].includes(preset)) await contrast(page, preset, failures);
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
  await session.send('Emulation.clearDeviceMetricsOverride');
  await page.setViewportSize({ width: 1440, height: 880 });
  const date = "'2026-06-12T12:00:00Z'";
  database.exec(
    `INSERT INTO accounts(id,name,type,created_at,updated_at) VALUES('qa','QA','cash',${date},${date})`
  );
  for (const n of [2, 7, 1, 6, 3, 5, 4]) {
    database.exec(`INSERT INTO categories(id,name,type,color,created_at,updated_at)
      VALUES ('qa${n}','Group ${n}','expense','${['', '#7389ba', '#f99b67', '#c09bd8', '#508991', '#e66c84', '#59cd90', '#67b3f9'][n]}',${date},${date});
      INSERT INTO transactions(id,account_id,category_id,type,amount,description,occurred_at,created_at,updated_at)
      VALUES ('qa${n}','qa','qa${n}','expense',${n * 100},'Purchase ${n}',${date},${date},${date})`);
  }
  await page.evaluate(() => {
    localStorage.lifeos_locale = 'en';
    localStorage.lifeos_backdrop_v1 = JSON.stringify({ preset: 'bloom' });
  });
  await page.reload();
  for (const name of ['Banking', 'Analytics']) {
    await navigate(name);
    const rows = page.locator('.spending-legend button');
    await rows.first().waitFor();
    await inspect(name + '-bloom');
    if (name === 'Banking') {
      for (const width of [1024, 1440]) {
        await page.setViewportSize({ width, height: width === 1024 ? 680 : 880 });
        const trend = page.locator('svg[aria-label="Trend sparkline"]');
        await trend.waitFor();
        await inspect('banking-bloom-' + width);
        await trend.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: resolve(output, 'trend-bloom-' + width + '.png'),
          animations: 'disabled',
        });
        assert.ok(
          await trend.evaluate((el) => {
            const card = el.closest('section').getBoundingClientRect();
            const box = el.getBoundingClientRect();
            return (
              box.height > 0 &&
              box.top >= card.top - 1 &&
              box.bottom <= card.bottom + 1 &&
              [...el.querySelectorAll('path')].every((path) => {
                const line = path.getBoundingClientRect();
                return line.top >= box.top - 1 && line.bottom <= box.bottom + 1;
              })
            );
          }),
          'Spending trend outside Banking card at ' + width
        );
      }
    }
    assert.equal(await page.locator('.spending-ring path').count(), 6);
    assert.deepEqual(await rows.locator('span:first-of-type').allTextContents(), [
      'Group 7',
      'Group 6',
      'Group 5',
      'Group 4',
      'Group 3',
      'Other ▾',
    ]);
    assert.deepEqual(
      (await rows.locator('span:nth-of-type(2)').allTextContents()).map((v) =>
        Number(v.replace(/[^0-9.]/g, ''))
      ),
      [700, 600, 500, 400, 300, 300]
    );
    await rows.nth(1).hover();
    assert.equal(await page.locator('.spending-ring strong').innerText(), '21.4%');
    assert.equal(await page.locator('.spending-ring span').innerText(), 'Group 6');
    await rows.last().click();
    assert.equal(await rows.nth(5).getAttribute('aria-expanded'), 'true');
    await rows.nth(7).waitFor();
    await rows.nth(6).click();
    if (name === 'Banking') {
      await page.getByText('Purchase 7', { exact: true }).waitFor({ state: 'hidden' });
      await page.getByText('Purchase 2', { exact: true }).waitFor();
      await page
        .getByRole('button', { name: /On track/ })
        .last()
        .click();
      await page.getByPlaceholder(/Enter monthly budget|^Auto:/).fill('5600');
      await inspect('budget-bloom');
      await button('Save Limits').click();
      await page
        .getByText(/On track.*50%/)
        .first()
        .waitFor();
      await page.getByText('Purchase 2', { exact: true }).click();
      await page.locator('[role=dialog]').waitFor();
      await inspect('transaction-bloom');
      await page.keyboard.press('Escape');
      await page.locator('[role=dialog]').waitFor({ state: 'hidden' });
    } else assert.equal(await rows.nth(6).getAttribute('aria-pressed'), 'true');
  }
  if (process.argv.includes('--matrix')) {
    for (const [width, height] of [
      [1024, 680],
      [1440, 880],
      [1920, 1080],
    ]) {
      for (const scale of [1, 1.25, 1.5]) {
        await session.send('Emulation.setDeviceMetricsOverride', {
          width: Math.round(width / scale),
          height: Math.round(height / scale),
          deviceScaleFactor: scale,
          mobile: false,
        });
        for (const preset of ['bloom', 'mist', 'sunset', 'night']) {
          for (const locale of ['en', 'ru', 'uk']) {
            await page.evaluate(
              ({ locale, preset }) => {
                localStorage.lifeos_locale = locale;
                localStorage.lifeos_backdrop_v1 = JSON.stringify({ preset });
              },
              { locale, preset }
            );
            await page.reload();
            await page.locator('.lifeos-shell[data-scene="' + preset + '"]').waitFor();
            const id = [width, scale, preset, locale].join('-');
            const targets = page.locator('nav button[aria-label], .rail-bottom button:first-child');
            assert.equal(await targets.count(), sections.length);
            for (let i = 0; i < sections.length; i++) {
              await targets.nth(i).click();
              await page
                .locator(
                  '.lifeos-shell[data-section="' +
                    ['overview', 'tasks', 'banking', 'notes', 'analytics', 'settings'][i] +
                    '"]'
                )
                .waitFor();
              await inspect(id + '-' + i, i === 0);
              if (i === 0) await contrast(page, id, failures);
            }
          }
        }
      }
    }
  }
  // UI-03: Verify real-DOM hover clarity and surface-only tilt with motion enabled at 125% DPI.
  const motionPage = await browser.newPage({
    timezoneId: 'UTC',
    locale: 'en-US',
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 880 },
    deviceScaleFactor: 1.25,
    reducedMotion: 'no-preference',
  });
  try {
    await motionPage.route('**/*', (route) =>
      new URL(route.request().url()).origin ===
      new URL(process.env.LIFEOS_TEST_URL ?? 'http://127.0.0.1:1420').origin
        ? route.continue()
        : route.abort()
    );
    await motionPage.exposeFunction('__testInvoke', (command, args = {}) => {
      if (command === 'set_acrylic') return false;
      if (command === 'plugin:sql|load') return args.db;
      if (command === 'get_db_path') return 'Isolated UI test database';
      if (command === 'plugin:event|listen') return 1;
      if (command === 'plugin:event|unlisten') return;
      if (command === 'reminder_failures') return null;
      if (command === 'secret_get') return null;
      if (command === 'secret_set' || command === 'secret_delete') return true;
      if (command === 'secrets_status') return {};
      if (command === 'fetch_exchange_rates') return JSON.stringify({ source: 'NBU', data: [] });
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
    await motionPage.addInitScript(() => {
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: (command, args) => window.__testInvoke(command, args),
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      };
      localStorage.setItem('lifeos_locale', 'ru');
      localStorage.setItem('lifeos_theme_mode', 'dark');
      localStorage.setItem('lifeos_backdrop_v1', JSON.stringify({ preset: 'bloom' }));
    });
    await motionPage.goto(process.env.LIFEOS_TEST_URL ?? 'http://127.0.0.1:1420');
    const hoverCard = motionPage.locator('.sky-meter').first();
    const hoverCaption = motionPage.locator('.sky-caption').first();
    await hoverCaption.waitFor();
    await motionPage.evaluate(() => document.fonts.ready);
    await motionPage.mouse.move(2, 2);
    await motionPage.waitForTimeout(350);
    const restRect = await hoverCaption.boundingBox();
    const restCaptionShot = await hoverCaption.screenshot({ scale: 'device' });
    const restCardShot = await hoverCard.screenshot({ scale: 'device' });
    const restSharpness = sharpness(restCaptionShot);
    const cardBox = await hoverCard.boundingBox();
    await motionPage.mouse.move(cardBox.x + cardBox.width * 0.85, cardBox.y + cardBox.height * 0.74);
    await motionPage.waitForSelector('.sky-meter[data-tilting]', { timeout: 3000 });
    await motionPage.waitForTimeout(350);
    const [cardTransform, surfaceTransform] = await hoverCard.evaluate((el) => [
      getComputedStyle(el).transform,
      getComputedStyle(el, '::before').transform,
    ]);
    assert.equal(cardTransform, 'none', 'Card container must remain untransformed during tilt');
    assert.notEqual(surfaceTransform, 'none', 'Card decorative ::before surface must visibly tilt');
    const tiltRect = await hoverCaption.boundingBox();
    for (const key of ['x', 'y', 'width', 'height']) {
      assert.ok(
        Math.abs(tiltRect[key] - restRect[key]) < 0.01,
        `Caption ${key} shifted during tilt (${restRect[key]} -> ${tiltRect[key]})`
      );
    }
    const tiltCaptionShot = await hoverCaption.screenshot({ scale: 'device' });
    const tiltCardShot = await hoverCard.screenshot({ scale: 'device' });
    const tiltSharpness = sharpness(tiltCaptionShot);
    assert.ok(!tiltCardShot.equals(restCardShot), 'Card surface pixels did not change during hover tilt');
    assert.ok(
      tiltSharpness >= restSharpness * 0.9,
      `Caption sharpness dropped over 10% during tilt (${restSharpness} -> ${tiltSharpness})`
    );
    await motionPage.locator('.sky-balance').hover();
    assert.equal(
      await motionPage.locator('.sky-balance').evaluate((el) => getComputedStyle(el).scale),
      'none',
      'Text button must not scale on hover'
    );
    await motionPage.locator('button.rail-logo').hover();
    await motionPage.waitForFunction(
      () => getComputedStyle(document.querySelector('button.rail-logo')).scale === '1.08'
    );
    await motionPage.mouse.move(2, 2);
    await motionPage.waitForFunction(
      () => getComputedStyle(document.querySelector('.sky-meter'), '::before').transform === 'none'
    );
    await motionPage.waitForTimeout(350);
    const resetSharpness = sharpness(await hoverCaption.screenshot({ scale: 'device' }));
    assert.ok(
      resetSharpness >= restSharpness * 0.95,
      `Caption sharpness did not recover after hover reset (${restSharpness} -> ${resetSharpness})`
    );
  } finally {
    await motionPage.close();
  }

  assert.deepEqual(failures, []);
  console.log('UI checks passed. Screenshots:', output);
} finally {
  if (failures.length) console.error([...new Set(failures.map((f) => f.replace(/^\S+ /, '')))]);
  await browser.close();
  database.close();
}
