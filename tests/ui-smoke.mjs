import { compare, contrast, luminance, sharpness } from './visual.mjs';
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
const baseUrl = process.env.LIFEOS_TEST_URL ?? 'http://127.0.0.1:1420';
const baseOrigin = new URL(baseUrl).origin;

const browser = await chromium.launch({
  headless: true,
  channel: process.env.PLAYWRIGHT_CHANNEL ?? 'msedge',
  timeout: 20000,
});

const acrylicCalls = [];
function attachMockBridge(targetPage) {
  return targetPage.exposeFunction('__testInvoke', (command, args = {}) => {
    if (command === 'set_acrylic') {
      acrylicCalls.push({
        enabled: Boolean(args.enabled),
        dark: args.dark,
        opacity: args.opacity,
        material: args.material,
      });
      return Boolean(args.enabled);
    }
    if (command === 'plugin:sql|load') return args.db;
    if (command === 'get_db_path') return 'Isolated UI test database';
    if (command === 'plugin:event|listen') return 1;
    if (command === 'plugin:event|unlisten') return;
    if (command === 'reminder_failures') return null;
    if (command === 'secret_get') return null;
    if (command === 'secret_set' || command === 'secret_delete') return true;
    if (command === 'secrets_status') return {};
    if (command === 'fetch_exchange_rates') {
      return JSON.stringify({
        source: 'NBU',
        data: [
          { cc: 'USD', rate: 41.5 },
          { cc: 'EUR', rate: 45 },
        ],
      });
    }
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
}

const failures = [];
let page;
let nav;
let cdpSession;
async function setSimulatedDesktop(isDark) {
  if (!cdpSession) return;
  await cdpSession.send('Emulation.setDefaultBackgroundColorOverride', {
    color: isDark ? { r: 16, g: 20, b: 28, a: 1 } : { r: 235, g: 240, b: 246, a: 1 },
  });
}
async function resetViewport(width, height, deviceScaleFactor = 1) {
  const storageState = await page?.context().storageState();
  await page?.close();
  const viewport = {
    width: Math.round(width / deviceScaleFactor),
    height: Math.round(height / deviceScaleFactor),
  };
  page = await browser.newPage({
    timezoneId: 'UTC',
    locale: 'en-US',
    serviceWorkers: 'block',
    viewport,
    deviceScaleFactor,
    storageState,
    reducedMotion: 'reduce',
  });
  cdpSession = await page.context().newCDPSession(page);
  const savedTheme = storageState?.origins?.[0]?.localStorage?.find(
    (item) => item.name === 'lifeos_theme_mode'
  )?.value;
  await setSimulatedDesktop(savedTheme !== 'light');
  await page.clock.setFixedTime(new Date('2026-06-17T12:00:00Z'));
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === baseOrigin ? route.continue() : route.abort()
  );
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => failures.push(`pageerror: ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!text.includes('net::ERR_FAILED') || msg.location().url.startsWith(baseOrigin)) {
        failures.push(`console.error: ${text}`);
      }
    }
  });

  await attachMockBridge(page);
  await page.addInitScript(() => {
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      unregisterCallback: () => {},
      invoke: (command, args) => window.__testInvoke(command, args),
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    };
    if (!localStorage.lifeos_locale) localStorage.setItem('lifeos_locale', 'en');
    if (!localStorage.lifeos_theme_mode) localStorage.setItem('lifeos_theme_mode', 'dark');
  });

  nav = page.getByRole('navigation', { name: 'Primary navigation' });
  await page.goto(baseUrl);
  assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]), [
    viewport.width,
    viewport.height,
    deviceScaleFactor,
  ]);
}
const button = (name) => page.getByRole('button', { name, exact: true });
const sections = [
  { id: 'overview', en: 'Overview', ru: 'Обзор', uk: 'Огляд' },
  { id: 'tasks', en: 'Tasks', ru: 'Задачи', uk: 'Завдання' },
  { id: 'calendar', en: 'Calendar', ru: 'Календарь', uk: 'Календар' },
  { id: 'banking', en: 'Banking', ru: 'Финансы', uk: 'Фінанси' },
  { id: 'notes', en: 'Notes', ru: 'Заметки', uk: 'Нотатки' },
  { id: 'analytics', en: 'Analytics', ru: 'Аналитика', uk: 'Аналітика' },
  { id: 'settings', en: 'Settings', ru: 'Настройки', uk: 'Налаштування' },
];

const BASELINE_LABELS = new Set([
  'overview-dark',
  'overview-light',
  'overview-390',
  'overview-mist',
  'ru-scale-125',
  'ru-scale-150',
  'uk-scale-125',
  'uk-scale-150',
]);

async function navigate(name) {
  const target = ['Settings', 'Настройки', 'Налаштування'].includes(name)
    ? button(name)
    : nav.getByRole('button', { name, exact: true });
  await target.click();
  await page.locator(`button[aria-current="page"][aria-label="${name}"]`).waitFor();
  assert.equal(await page.locator('button[aria-current="page"]').count(), 1);
  await page.getByRole('main').waitFor();
  await page.locator('main').getByText('Loading view...').waitFor({ state: 'hidden' });
  await page.locator('main section.bento-card:visible').first().waitFor();
}

async function checkTypographyAndSvgs(label) {
  const issues = await page.evaluate(() => {
    const errs = [];
    // 1. Typography: unified stack, zero Urbanist / Manrope, tabular-nums on KPI/money elements
    const bodyFont = getComputedStyle(document.body).fontFamily;
    if (/urbanist|manrope/i.test(bodyFont)) errs.push(`banned font on body: ${bodyFont}`);
    if (!/inter|sf pro|system-ui|-apple-system/i.test(bodyFont)) {
      errs.push(`unexpected font stack: ${bodyFont}`);
    }
    if (
      ![...document.fonts].some((f) => f.family.includes('Inter Variable') && f.status === 'loaded') ||
      !document.fonts.check('14px "Inter Variable"', document.querySelector('h1')?.textContent || 'Finance')
    )
      errs.push('Inter not loaded');
    if (document.querySelector('.bento-card .bento-card')) errs.push('nested BentoCard');
    const headings = document.querySelectorAll('main h1, main h2, main h3');
    for (const el of headings) {
      const f = getComputedStyle(el).fontFamily;
      if (/urbanist|manrope/i.test(f)) errs.push(`banned font on heading "${el.textContent?.trim()}": ${f}`);
      if (f !== bodyFont) errs.push(`mismatched heading font "${el.textContent?.trim()}": ${f}`);
    }
    for (const el of document.querySelectorAll('.tabular-nums')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const vn = getComputedStyle(el).fontVariantNumeric;
      if (!vn.includes('tabular-nums')) {
        errs.push(`missing tabular-nums on "${el.textContent?.trim().slice(0, 24)}": ${vn}`);
        break;
      }
    }

    // 2. Crisp 1:1 SVGs: zero preserveAspectRatio="none", exact viewBox vs rendered rect
    for (const svg of document.querySelectorAll('svg')) {
      const par = svg.getAttribute('preserveAspectRatio');
      if (par && par.trim().toLowerCase() === 'none') {
        errs.push(`preserveAspectRatio="none" found on SVG (${svg.getAttribute('aria-label') || 'unnamed'})`);
      }
      const vb = svg.getAttribute('viewBox');
      if (!vb) continue;
      const role = svg.getAttribute('role');
      if (role !== 'img') continue;
      const [, , vw, vh] = vb.split(/[\s,]+/).map(Number);
      const rect = svg.getBoundingClientRect();
      if (rect.width < 20 || rect.height < 20 || !vw || !vh) continue;
      if (svg.classList.contains('spending-svg')) {
        const aspectDiff = Math.abs(rect.width / rect.height - vw / vh);
        if (aspectDiff > 0.02) {
          errs.push(
            `spending-svg aspect mismatch: ${rect.width.toFixed(1)}x${rect.height.toFixed(1)} vs viewBox ${vw}x${vh}`
          );
        }
      } else {
        if (Math.abs(rect.width - vw) > 1.5 || Math.abs(rect.height - vh) > 1.5) {
          errs.push(
            `chart svg viewBox mismatch (${svg.getAttribute('aria-label') || 'chart'}): rendered ${rect.width.toFixed(1)}x${rect.height.toFixed(1)} vs viewBox ${vw}x${vh}`
          );
        }
      }
    }

    return errs;
  });
  for (const issue of issues) failures.push(`${label} ${issue}`);
}

async function checkSpendingWidgetLayout(label) {
  const issues = await page.evaluate(() => {
    const errs = [];
    const widget = document.querySelector('.spending-category-widget');
    if (!widget) return ['missing .spending-category-widget'];
    const wStyle = getComputedStyle(widget);
    if (wStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' && wStyle.backgroundColor !== 'transparent') {
      errs.push(`spending widget has nested background: ${wStyle.backgroundColor}`);
    }
    if (parseFloat(wStyle.borderTopWidth) > 0 || parseFloat(wStyle.borderLeftWidth) > 0) {
      errs.push(`spending widget has nested border: ${wStyle.borderTopWidth}`);
    }
    if (wStyle.boxShadow !== 'none') {
      errs.push(`spending widget has nested shadow: ${wStyle.boxShadow}`);
    }
    const svg = widget.querySelector('svg');
    const legend = widget.querySelector('.spending-legend');
    if (svg && legend) {
      const sRect = svg.getBoundingClientRect();
      const lRect = legend.getBoundingClientRect();
      if (sRect.bottom > lRect.top + 1) {
        errs.push(
          `spending wheel NOT strictly above legend: svg.bottom=${sRect.bottom.toFixed(1)} > legend.top=${lRect.top.toFixed(1)}`
        );
      }
      // Single scrollbar check: no inner element inside widget other than .spending-legend should be vertically scrollable
      for (const el of widget.querySelectorAll('*')) {
        if (el === legend) continue;
        const oy = getComputedStyle(el).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2) {
          errs.push(`nested scrollable container inside spending widget: ${el.className || el.tagName}`);
        }
      }
    }
    return errs;
  });
  for (const issue of issues) failures.push(`${label} ${issue}`);
}

async function collapseAutohideRail() {
  const hasAutohide = await page.evaluate(() => {
    const aside = document.querySelector('aside[data-sidebar-mode="autohide"]');
    if (!aside) return false;
    if (document.activeElement instanceof HTMLElement && aside.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    return true;
  });
  await page.mouse.move(0, 0);
  if (hasAutohide) {
    await page.waitForFunction(
      () =>
        document
          .querySelector('aside[data-sidebar-mode="autohide"]')
          ?.getAttribute('data-expanded') === 'false'
    );
  }
}

async function inspect(label, { overview = false, checkContrast = false } = {}) {
  if (overview) {
    await page.locator('svg[role="img"]').first().waitFor();
  }
  await page.evaluate(() => document.fonts.ready);
  await collapseAutohideRail();
  const screenshot = await page.screenshot({ path: resolve(output, `${label}.png`), animations: 'disabled' });
  if (BASELINE_LABELS.has(label)) {
    compare(label, screenshot, output, failures);
  }
  if (checkContrast || BASELINE_LABELS.has(label)) {
    await contrast(page, label, failures);
  }
  await checkTypographyAndSvgs(label);
  const issues = await page.evaluate((isOverview) => {
    const errors = [];
    const rect = (el) => el.getBoundingClientRect();
    const viewport = [innerWidth, innerHeight];
    for (const button of document.querySelectorAll('header.titlebar-drag button')) {
      const { left, right, width } = rect(button);
      if (width && (left < -1 || right > innerWidth + 1)) {
        errors.push(`title bar control outside viewport: ${button.ariaLabel}`);
      }
    }
    for (const selector of ['.lifeos-shell', '.sky-window']) {
      const node = document.querySelector(selector);
      if (!node) {
        errors.push(`missing ${selector}`);
        continue;
      }
      const { left, top, right, bottom } = rect(node);
      if ([left, top, right - innerWidth, bottom - innerHeight].some((v) => Math.abs(v) > 1.5)) {
        errors.push(`${selector} edges ${[left, top, right, bottom].map(Math.round)} vs ${viewport}`);
      }
    }
    for (const el of [document.documentElement, ...document.querySelectorAll('.workspace-scroll, main')]) {
      if (el.scrollWidth > el.clientWidth + 1.5) {
        errors.push(`${el.className || el.tagName} horizontal overflow ${el.scrollWidth - el.clientWidth}`);
      }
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
      ) {
        errors.push('dialog overflow');
      }
    }
    for (const el of dialog ? [] : document.querySelectorAll('nav[aria-label="Primary navigation"] button')) {
      const r = rect(el);
      if (
        !el.ariaLabel ||
        el.tabIndex < 0 ||
        r.left < -1 ||
        r.right > innerWidth + 1 ||
        !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      ) {
        errors.push(`unreachable control ${el.ariaLabel}`);
      }
    }
    if (isOverview) {
      const charts = [...document.querySelectorAll('main svg[role="img"]')];
      if (charts.length !== 1) {
        errors.push(`expected one merged overview chart (activity + completion), got ${charts.length}`);
      }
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
        ) {
          errors.push(`overview chart outside card or collapsed: ${chart.getAttribute('aria-label')}`);
        }
        if (!chart.querySelector('[data-series="completed"]') || !chart.querySelector('[data-series="planned"]')) {
          errors.push('merged overview chart missing completed or planned data-series path');
        }
      }
      const distDots = [...document.querySelectorAll('main [data-dist-dot]')];
      if (distDots.length === 4) {
        const colors = new Set(distDots.map((el) => getComputedStyle(el).backgroundColor));
        if (colors.size < 4) {
          errors.push(`expected 4 distinct Task Distribution colors, got ${colors.size}: ${[...colors].join(', ')}`);
        }
      }
      for (const chart of charts) {
        const yLabels = [...chart.querySelectorAll('text[text-anchor="end"]')].map((el) =>
          (el.textContent || '').trim()
        );
        for (let i = 1; i < yLabels.length; i += 1) {
          if (yLabels[i] && yLabels[i] === yLabels[i - 1]) {
            errors.push(`duplicate Y-axis tick label "${yLabels[i]}" in chart: [${yLabels.join(', ')}]`);
            break;
          }
        }
      }
    }
    return errors;
  }, overview);
  for (const issue of issues) failures.push(`${label} ${issue}`);
}

async function theme(mode) {
  await page.waitForFunction(
    (m) =>
      document.documentElement.classList.contains('dark') === (m === 'dark') &&
      localStorage.lifeos_theme_mode === m,
    mode
  );
  await button('Switch to ' + (mode === 'dark' ? 'light' : 'dark') + ' theme').waitFor();
}

try {
  await resetViewport(1440, 880);
  await nav.waitFor();
  await theme('dark');
  await page.waitForFunction(() => document.documentElement.dataset.acrylic === 'true');
  assert.ok(
    acrylicCalls.some((c) => c.enabled && c.dark === true && typeof c.opacity === 'number'),
    'Expected initial set_acrylic call with dark: true and opacity byte'
  );
  await inspect('overview-dark', { overview: true, checkContrast: true });

  // Capture Dark-mode Tasks Productivity tooltip and verify it stays strictly inside the viewport
  await navigate('Tasks');
  await collapseAutohideRail();
  await page.screenshot({ path: resolve(output, 'tasks-dark.png'), animations: 'disabled' });
  const darkLastBar = page.locator('main [tabindex="0"][aria-label]').last();
  await darkLastBar.hover();
  const darkTip = page.locator('[data-hatch-tooltip]');
  await darkTip.waitFor({ state: 'visible' });
  const darkTipBox = await darkTip.boundingBox();
  assert.ok(
    darkTipBox &&
      darkTipBox.width > 40 &&
      darkTipBox.x >= 0 &&
      darkTipBox.x + darkTipBox.width <= 1440 &&
      darkTipBox.y >= 0 &&
      darkTipBox.y + darkTipBox.height <= 880,
    `Dark Productivity tooltip clipped or misplaced at 1440x880: ${JSON.stringify(darkTipBox)}`
  );
  await page.screenshot({ path: resolve(output, 'tasks-tooltip-dark.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await darkTip.waitFor({ state: 'hidden' });

  // Capture Dark-mode Transparency Studio
  await navigate('Settings');
  await collapseAutohideRail();
  await page.screenshot({ path: resolve(output, 'settings-studio-dark.png'), animations: 'disabled' });
  await navigate('Overview');

  // Switch to Light mode and verify Desktop Glass syncs dark: false and renders light frosted cards
  await button('Switch to light theme').click();
  await setSimulatedDesktop(false);
  await theme('light');
  await page.waitForFunction(() => {
    const card = document.querySelector('.bento-card');
    if (!card) return false;
    const raw = getComputedStyle(card).backgroundColor;
    const parts = raw
      .match(/[\d.]+/g)
      ?.slice(0, 3)
      .map(Number) ?? [0, 0, 0];
    return parts[0] > 180 && parts[1] > 180 && parts[2] > 180;
  });
  assert.ok(
    acrylicCalls.some((c) => c.enabled && c.dark === false),
    'Expected set_acrylic call with dark: false after switching to light mode'
  );
  const lightCardRgb = await page.evaluate(() => {
    const raw = getComputedStyle(document.querySelector('.bento-card')).backgroundColor;
    return (
      raw
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number) ?? [0, 0, 0]
    );
  });
  const lightLum = luminance(lightCardRgb);
  assert.ok(
    lightLum >= 0.78,
    `Light mode card surface is too dark! rgb(${lightCardRgb.join(',')}), luminance=${lightLum.toFixed(3)}`
  );
  assert.ok(
    await page.evaluate(() =>
      ['html', 'body', '#root'].every(
        (sel) => getComputedStyle(document.querySelector(sel)).backgroundColor === 'rgba(0, 0, 0, 0)'
      )
    ),
    'Default Desktop Glass mode must keep root layers transparent for Windows Acrylic'
  );
  const lightActivePillBg = await page.evaluate(() => {
    const active = document.querySelector('nav[aria-label="Primary navigation"] button[aria-current="page"] .glass-pill-active');
    return active ? getComputedStyle(active).backgroundColor : null;
  });
  assert.ok(
    lightActivePillBg && lightActivePillBg !== 'rgb(15, 23, 42)',
    `Light active nav pill should use cohesive frosted surface instead of black inversion, got: ${lightActivePillBg}`
  );

  // Full 7-section sweep across 1440×880, 1024×680, 390×844 in Light mode
  for (const [width, height] of [
    [1440, 880],
    [1024, 680],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    for (const section of sections) {
      await navigate(section.en);
      if (section.id === 'notes' && width === 1024) {
        // Verify top editor toolbar visible at 1024×680 (if a note exists or empty state is clean)
        const notesCheck = await page.evaluate(() => {
          const cards = [...document.querySelectorAll('main section.bento-card')].filter(
            (el) => el.getBoundingClientRect().width > 0
          );
          if (cards.length < 3) return `expected 3 visible columns on Notes at 1024x680, got ${cards.length}`;
          const editBtn = [...document.querySelectorAll('button')].find(
            (b) => b.textContent?.trim() === 'Edit'
          );
          if (editBtn) {
            const r = editBtn.getBoundingClientRect();
            if (r.top < 0 || r.bottom > innerHeight) {
              return `Notes editor toolbar clipped at 1024x680 (top=${r.top}, bottom=${r.bottom})`;
            }
          }
          return null;
        });
        if (notesCheck) failures.push(`notes-${width} ${notesCheck}`);
      }
      if (section.id === 'overview' && width === 1440) {
        const inboxActiveAll = await page.evaluate(() => {
          const btn = [...document.querySelectorAll('main button')].find(
            (b) => b.textContent?.trim() === 'All' && b.className.includes('glass-pill-active')
          );
          return btn ? getComputedStyle(btn).backgroundColor : null;
        });
        assert.ok(
          inboxActiveAll && inboxActiveAll !== 'rgb(15, 23, 42)',
          `Overview Inbox "All" chip must use .glass-pill-active in Light mode, got: ${inboxActiveAll}`
        );
      }
      if (section.id === 'settings' && width === 1440) {
        const settingsTabOk = await page.evaluate(() => {
          const tab = document.querySelector('main [role="tab"][aria-selected="true"]');
          return tab
            ? tab.classList.contains('glass-pill-active') &&
                getComputedStyle(tab).backgroundColor !== 'rgb(15, 23, 42)'
            : false;
        });
        assert.ok(settingsTabOk, 'Active Settings tab must use .glass-pill-active in Light mode');
        await collapseAutohideRail();
        await page.screenshot({ path: resolve(output, 'settings-studio-light.png'), animations: 'disabled' });
      }
      if (section.id === 'tasks' && (width === 1440 || width === 1024)) {
        if (width === 1440) {
          const tasksPillOk = await page.evaluate(() => {
            const allBtn = [...document.querySelectorAll('main button')].find(
              (b) => b.textContent?.trim() === 'All'
            );
            const sevenDayTab = document.querySelector('main [role="tab"][aria-selected="true"]');
            return Boolean(
              allBtn?.classList.contains('glass-pill-active') &&
                getComputedStyle(allBtn).backgroundColor !== 'rgb(15, 23, 42)' &&
                sevenDayTab?.classList.contains('glass-pill-active')
            );
          });
          assert.ok(tasksPillOk, 'Tasks active filter pill and 7d tab must use .glass-pill-active in Light mode');
        }
        const lastBar = page.locator('main [tabindex="0"][aria-label]').last();
        await lastBar.hover();
        const tip = page.locator('[data-hatch-tooltip]');
        await tip.waitFor({ state: 'visible' });
        const tipBox = await tip.boundingBox();
        assert.ok(
          tipBox &&
            tipBox.width > 40 &&
            tipBox.x >= 0 &&
            tipBox.x + tipBox.width <= width &&
            tipBox.y >= 0 &&
            tipBox.y + tipBox.height <= height,
          `Light Productivity tooltip clipped at ${width}x${height}: ${JSON.stringify(tipBox)}`
        );
        await page.keyboard.press('Escape');
        await tip.waitFor({ state: 'hidden' });
      }
      if (section.id === 'tasks' && width === 1024) {
        const quickBox = await page.locator('#quick-add-task-input').boundingBox();
        assert.ok(
          quickBox && quickBox.y >= 0 && quickBox.y + quickBox.height <= 680,
          `#quick-add-task-input not visible above fold at 1024x680: ${JSON.stringify(quickBox)}`
        );
      }
      if (section.id === 'calendar' && width >= 1024) {
        await page.locator('main section.bento-card:visible').nth(1).waitFor();
        const calCards = await page.locator('main section.bento-card:visible').count();
        assert.ok(calCards >= 2, `Calendar must render main grid + right selected-day panel at ${width}`);
      }
      await inspect(`${section.id}${width === 1440 ? '-light' : `-${width}`}`, {
        overview: section.id === 'overview',
        checkContrast: true,
      });
    }
  }

  // Exercise bottom-bar hit targets and labels with Cyrillic text.
  for (const locale of ['ru', 'uk']) {
    await page.evaluate((loc) => localStorage.setItem('lifeos_locale', loc), locale);
    await page.reload();
    await navigate(sections.find((s) => s.id === 'banking')[locale]);
    await inspect('banking-390-' + locale, { checkContrast: true });
    assert.deepEqual(
      await nav
        .locator('button span.relative')
        .evaluateAll((labels) =>
          labels
            .filter((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.innerText)
        ),
      [],
      'Clipped bottom navigation in ' + locale
    );
    await page.mouse.move(180, 350);
    await page.mouse.wheel(0, 540);
    await page.waitForFunction(() => document.querySelector('.workspace-scroll').scrollTop > 0);
    await navigate(sections[0][locale]);
  }
  await page.evaluate(() => localStorage.setItem('lifeos_locale', 'en'));
  await page.reload();

  // Test 1920×1080 wide desktop viewport
  await page.setViewportSize({ width: 1920, height: 1080 });
  await navigate('Overview');
  await inspect('overview-1920', { overview: true });

  await page.setViewportSize({ width: 1440, height: 880 });

  // Check the empty state before inserting test data.
  await navigate('Notes');
  const noteCountRow = database.prepare('SELECT COUNT(*) AS cnt FROM notes WHERE deleted_at IS NULL').get();
  if (Number(noteCountRow.cnt) === 0) {
    await page.getByText('No note selected', { exact: true }).waitFor();
    await inspect('notes-empty-light');
  }

  // New task creation & Command Palette (Ctrl+K)
  await navigate('Overview');
  await button('New task').click();
  const input = page.getByPlaceholder('What needs to be done?');
  await input.fill('Smoke task');
  await inspect('new-task');
  await button('Add task').click();
  await input.waitFor({ state: 'hidden' });
  assert.ok(database.prepare('SELECT id FROM tasks WHERE title = ?').get('Smoke task'));

  await page.keyboard.press('Control+k');
  const paletteDialog = page.getByRole('dialog', { name: 'Command palette' });
  await paletteDialog.waitFor();
  const paletteInput = paletteDialog.getByRole('textbox', { name: 'Search' });
  await paletteInput.fill('Smoke task');
  await paletteDialog.getByRole('option').filter({ hasText: 'Smoke task' }).first().waitFor();
  await inspect('command-palette');
  await page.keyboard.press('Escape');
  await paletteDialog.waitFor({ state: 'hidden' });
  for (let cycle = 0; cycle < 3; cycle++) {
    await page.keyboard.press('Control+k');
    await paletteDialog.getByRole('listbox', { name: 'Search results' }).waitFor();
    await paletteDialog.locator('input:focus').waitFor();
    await page.keyboard.press('Escape');
    await paletteDialog.waitFor({ state: 'hidden', timeout: 3000 });
  }

  // Rapid navigation stability sweep (no stale state or leaks)
  for (let cycle = 0; cycle < 10; cycle++) {
    for (const name of ['Notes', 'Calendar', 'Settings', 'Overview']) {
      await navigate(name);
    }
  }

  // Switch to Russian & verify presets (Mist, Sunset, Night — NO Bloom!)
  await page.evaluate(() => localStorage.setItem('lifeos_locale', 'ru'));
  await page.reload();
  await page.getByRole('navigation').waitFor();
  for (const s of sections) {
    await button(s.ru).first().waitFor();
  }
  await button('Новая задача').waitFor();
  await inspect('overview-ru', { overview: true });

  await button('Настройки').click();
  assert.equal(
    await button('Ночь').getAttribute('aria-pressed'),
    'true',
    'Night preset must be selected by default'
  );
  const transparencySlider = page.getByRole('slider', { name: 'Прозрачность фона окна' });
  const backdropFrostSlider = page.getByRole('slider', { name: 'Матовость фона' });
  const topbarTransparencySlider = page.getByRole('slider', { name: 'Прозрачность верхней панели' });
  const seamlessSwitch = page.getByRole('switch', { name: 'Бесшовная верхняя панель' });
  const widgetTransparencySlider = page.getByRole('slider', { name: 'Прозрачность виджетов' });
  const widgetFrostSlider = page.getByRole('slider', { name: 'Матовость виджетов' });
  const sidebarTransparencySlider = page.getByRole('slider', { name: 'Прозрачность панели' });
  const vibrancySlider = page.getByRole('slider', { name: 'Насыщенность стекла' });
  await transparencySlider.waitFor({ state: 'visible' });
  await backdropFrostSlider.waitFor({ state: 'visible' });
  await topbarTransparencySlider.waitFor({ state: 'visible' });
  await seamlessSwitch.waitFor({ state: 'visible' });
  await widgetTransparencySlider.waitFor({ state: 'visible' });
  await widgetFrostSlider.waitFor({ state: 'visible' });
  await sidebarTransparencySlider.waitFor({ state: 'visible' });
  await vibrancySlider.waitFor({ state: 'visible' });
  await page.screenshot({ path: resolve(output, 'settings-ru.png'), animations: 'disabled' });

  // Verify Desktop material 4-way selector invokes set_acrylic with material
  for (const [label, expected] of [
    ['Mica', 'mica'],
    ['Mica Alt', 'mica-alt'],
    ['Чистое размытие', 'clear'],
    ['Acrylic', 'acrylic'],
  ]) {
    const prevMatCalls = acrylicCalls.length;
    await button(label).click();
    await page.waitForFunction(
      (mat) => document.documentElement.dataset.desktopMaterial === mat,
      expected
    );
    assert.ok(
      acrylicCalls.slice(prevMatCalls).some((c) => c.enabled && c.material === expected),
      `Expected set_acrylic call with material: ${expected}`
    );
  }

  // Verify Top bar transparency, Seamless titlebar, Sidebar transparency & Glass vibrancy
  const beforeHeaderAlpha = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--header-alpha').trim()
  );
  await topbarTransparencySlider.fill('40');
  await page.waitForFunction(
    (prev) =>
      getComputedStyle(document.documentElement).getPropertyValue('--header-alpha').trim() !== prev,
    beforeHeaderAlpha
  );
  await seamlessSwitch.click();
  await page.waitForFunction(() => document.documentElement.dataset.seamlessHeader === 'false');
  await seamlessSwitch.click();
  await page.waitForFunction(() => document.documentElement.dataset.seamlessHeader === 'true');

  const beforeRailAlpha = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--rail-alpha').trim()
  );
  await sidebarTransparencySlider.fill('60');
  await page.waitForFunction(
    (prev) => getComputedStyle(document.documentElement).getPropertyValue('--rail-alpha').trim() !== prev,
    beforeRailAlpha
  );

  const beforeSaturate = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--glass-saturate').trim()
  );
  await vibrancySlider.fill('165');
  await page.waitForFunction(
    (prev) =>
      getComputedStyle(document.documentElement).getPropertyValue('--glass-saturate').trim() !== prev,
    beforeSaturate
  );

  // Verify Fine-tune Glass border glow slider
  await page.getByRole('button', { name: 'Тонкая настройка' }).click();
  const borderGlowSlider = page.getByRole('slider', { name: 'Свечение граней стекла' });
  await borderGlowSlider.waitFor({ state: 'visible' });
  const beforeBorderLight = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--glass-border-alpha-light').trim()
  );
  await borderGlowSlider.fill('80');
  await page.waitForFunction(
    (prev) =>
      getComputedStyle(document.documentElement).getPropertyValue('--glass-border-alpha-light').trim() !==
      prev,
    beforeBorderLight
  );

  // Verify Glass profile & Reset button back to Crystal + Clear Blur defaults
  await button('Стекло').click();
  await page.waitForFunction(
    () => getComputedStyle(document.documentElement).getPropertyValue('--card-alpha').trim() === '0.68'
  );
  await button('Сбросить настройки стекла').click();
  await page.waitForFunction(
    () =>
      getComputedStyle(document.documentElement).getPropertyValue('--card-alpha').trim() === '0.36' &&
      getComputedStyle(document.documentElement).getPropertyValue('--header-alpha').trim() === '0.08' &&
      document.documentElement.dataset.desktopMaterial === 'clear' &&
      document.documentElement.dataset.seamlessHeader === 'true'
  );

  const beforeTint = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--window-tint-alpha').trim()
  );
  const prevCalls = acrylicCalls.length;
  await transparencySlider.fill('40');
  await page.waitForFunction(
    (prev) =>
      getComputedStyle(document.documentElement).getPropertyValue('--window-tint-alpha').trim() !== prev,
    beforeTint
  );
  assert.ok(
    acrylicCalls.slice(prevCalls).some((c) => c.enabled && c.opacity === 120),
    'Window transparency slider must send updated opacity byte to set_acrylic'
  );
  await transparencySlider.fill('92');
  await page.waitForFunction(
    (prev) =>
      getComputedStyle(document.documentElement).getPropertyValue('--window-tint-alpha').trim() === prev,
    beforeTint
  );

  // Verify background frost, widget transparency & widget frost sliders directly update tokens & blur
  const beforeFrost = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--backdrop-frost-alpha').trim()
  );
  await backdropFrostSlider.fill('60');
  await page.waitForFunction(
    (prev) =>
      getComputedStyle(document.documentElement).getPropertyValue('--backdrop-frost-alpha').trim() !== prev,
    beforeFrost
  );
  await backdropFrostSlider.fill('10');
  await page.waitForFunction(
    (prev) =>
      getComputedStyle(document.documentElement).getPropertyValue('--backdrop-frost-alpha').trim() === prev,
    beforeFrost
  );

  const beforeCardAlpha = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--card-alpha').trim()
  );
  await widgetTransparencySlider.fill('48');
  await page.waitForFunction(
    (prev) => getComputedStyle(document.documentElement).getPropertyValue('--card-alpha').trim() !== prev,
    beforeCardAlpha
  );
  await widgetTransparencySlider.fill('64');
  await page.waitForFunction(
    (prev) => getComputedStyle(document.documentElement).getPropertyValue('--card-alpha').trim() === prev,
    beforeCardAlpha
  );

  await widgetFrostSlider.fill('20');
  await page.waitForFunction(
    () =>
      getComputedStyle(document.documentElement).getPropertyValue('--card-blur').trim() === '20px' &&
      getComputedStyle(document.querySelector('.bento-card')).backdropFilter.includes('blur(20px)')
  );
  await widgetFrostSlider.fill('8');
  await page.waitForFunction(
    () => getComputedStyle(document.documentElement).getPropertyValue('--card-blur').trim() === '8px'
  );

  // Verify minimalist slide-out sidebar mode
  await button('Сбоку (авто)').click();
  const autoRail = page.locator('aside[data-sidebar-mode="autohide"]');
  await autoRail.waitFor({ state: 'visible' });
  assert.equal(await page.locator('header nav[aria-label="Primary navigation"]').count(), 0);
  await autoRail.hover();
  await page.waitForFunction(
    () => document.querySelector('aside[data-sidebar-mode="autohide"]')?.getAttribute('data-expanded') === 'true'
  );
  await autoRail.getByText('Обзор', { exact: true }).waitFor({ state: 'visible' });
  await autoRail.getByRole('button', { name: 'Обзор', exact: true }).click();
  await page.locator('.lifeos-shell[data-section="overview"]').waitFor();
  await autoRail.hover();
  await page.waitForFunction(
    () => document.querySelector('aside[data-sidebar-mode="autohide"]')?.getAttribute('data-expanded') === 'true'
  );
  await page.screenshot({ path: resolve(output, 'sidebar-autohide.png'), animations: 'disabled' });
  await autoRail.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.locator('.lifeos-shell[data-section="settings"]').waitFor();
  await button('Сверху').click();
  await page.locator('header nav[aria-label="Primary navigation"]').waitFor({ state: 'visible' });

  for (const [name, preset] of [
    ['Дымка', 'mist'],
    ['Розовый закат', 'sunset'],
    ['Ночь', 'night'],
  ]) {
    await button('Настройки').click();
    assert.equal(await button('Цветение').count(), 0, 'Bloom preset must remain removed');
    assert.equal(await button('Bloom').count(), 0, 'Bloom preset must remain removed');
    await button(name).click();
    assert.equal(await button(name).getAttribute('aria-pressed'), 'true');
    if (preset === 'mist') {
      // Verify Windows Acrylic toggle works cleanly with our mock bridge (Mist defaults to enabled)
      const acrylicSwitch = page.getByRole('switch', { name: 'Windows Acrylic для этого фона' });
      await page.waitForFunction(() => document.documentElement.dataset.acrylic === 'true');
      assert.ok(
        await page.evaluate(() =>
          ['html', 'body', '#root'].every(
            (sel) => getComputedStyle(document.querySelector(sel)).backgroundColor === 'rgba(0, 0, 0, 0)'
          )
        ),
        'Opaque layer obscures Windows Acrylic'
      );
      await page.screenshot({ path: resolve(output, 'mist-acrylic.png'), animations: 'disabled' });
      await acrylicSwitch.click();
      await page.waitForFunction(() => !document.documentElement.dataset.acrylic);
      await acrylicSwitch.click();
      await page.waitForFunction(() => document.documentElement.dataset.acrylic === 'true');
      // Restore non-acrylic state before capturing standard Mist baseline screenshot
      await acrylicSwitch.click();
      await page.waitForFunction(() => !document.documentElement.dataset.acrylic);
    }
    await nav.getByRole('button', { name: 'Обзор', exact: true }).click();
    await page.reload();
    await page.locator(`.lifeos-shell[data-scene="${preset}"]`).waitFor();
    await inspect(`overview-${preset}`, { overview: true, checkContrast: true });
  }

  // DPI scaling checks (125% & 150%) in RU and UK
  for (const [locale, action] of [
    ['ru', 'Новая задача'],
    ['uk', 'Нове завдання'],
  ]) {
    await page.evaluate((loc) => localStorage.setItem('lifeos_locale', loc), locale);
    for (const scale of [1.25, 1.5]) {
      const label = `${locale}-scale-${scale * 100}`;
      await resetViewport(1440, 900, scale);
      await button(action).first().waitFor();
      assert.equal(await page.evaluate(() => devicePixelRatio), scale);
      await inspect(label, { overview: true });
      const longLabel = button(action).first();
      assert.ok(
        await longLabel.evaluate(
          (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
        ),
        label + ' clipped ' + action
      );
    }
  }
  await resetViewport(1440, 880);

  // Seed rich finance data + cross-currency FX transfer pair to verify wheel, picker, filters, and FX exclusion
  const date = "'2026-06-12T12:00:00Z'";
  database.exec(
    `INSERT INTO accounts(id,name,type,currency,created_at,updated_at) VALUES('qa','QA UAH Card','card','UAH',${date},${date});
     INSERT INTO accounts(id,name,type,currency,created_at,updated_at) VALUES('qausd','QA USD Card','card','USD',${date},${date});`
  );
  for (const n of [2, 7, 1, 6, 3, 5, 4]) {
    database.exec(`INSERT INTO categories(id,name,type,color,icon,created_at,updated_at)
      VALUES ('qa${n}','Group ${n}','expense','${['', '#7389ba', '#f99b67', '#c09bd8', '#508991', '#e66c84', '#59cd90', '#67b3f9'][n]}','shopping-cart',${date},${date});
      INSERT INTO transactions(id,account_id,category_id,type,currency,amount,description,occurred_at,created_at,updated_at)
      VALUES ('qa${n}','qa','qa${n}','expense','UAH',${n * 100},'Purchase ${n}',${date},${date},${date})`);
  }
  // Paired cross-currency transfer — MUST be excluded from totalExpense & totalIncome!
  database.exec(`
    INSERT INTO transactions(id,account_id,category_id,type,currency,amount,description,import_hash,occurred_at,created_at,updated_at)
    VALUES ('fx_out','qa',NULL,'expense','UAH',4150,'FX Out','fx_transfer:qa-pair:out',${date},${date},${date});
    INSERT INTO transactions(id,account_id,category_id,type,currency,amount,description,import_hash,occurred_at,created_at,updated_at)
    VALUES ('fx_in','qausd',NULL,'income','USD',100,'FX In','fx_transfer:qa-pair:in',${date},${date},${date});
  `);

  await page.evaluate(() => {
    localStorage.lifeos_locale = 'en';
    localStorage.lifeos_theme_mode = 'light';
    localStorage.lifeos_display_currency = 'UAH';
    localStorage.lifeos_backdrop_v1 = JSON.stringify({ preset: 'mist' });
  });
  await page.reload();

  for (const name of ['Banking', 'Analytics']) {
    await navigate(name);
    const rows = page.locator('.spending-legend button');
    await rows.first().waitFor();
    await checkSpendingWidgetLayout(`${name.toLowerCase()}-mist`);
    await inspect(`${name.toLowerCase()}-mist`);

    if (name === 'Banking') {
      // Check FX transfer exclusion: total expense must stay 2800 (700+600+500+400+300+200+100), NOT 6950!
      const amountSum = await rows
        .locator('.spending-row-amount')
        .allTextContents()
        .then((list) => list.reduce((sum, v) => sum + Number(v.replace(/[^0-9.]/g, '')), 0));
      assert.equal(
        Math.round(amountSum),
        2800,
        `FX transfer leaked into spending breakdown sum! Got ${amountSum}`
      );

      // Verify search & CSV/XLSX Import controls exist in TransactionsFeedCard
      await button('Search transactions').waitFor();
      await button('Import CSV/XLSX Statement').waitFor();

      // Validate the seeded trend, legend and account controls at each breakpoint.
      for (const width of [390, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: width === 1024 ? 680 : 880 });
        const trend = page.locator('svg[aria-label="Trend chart"]');
        await trend.waitFor();
        await inspect('banking-mist-' + width);
        await checkSpendingWidgetLayout('banking-mist-' + width);
        const accounts = page.locator('section[data-tone="balance"]').first();
        await accounts.waitFor();
        assert.deepEqual(
          await accounts.evaluate((card) =>
            [...card.querySelectorAll('button, .tabular-nums')]
              .filter(
                (el) =>
                  el.scrollWidth > el.clientWidth + 1 ||
                  el.getBoundingClientRect().right > card.getBoundingClientRect().right + 1
              )
              .map((el) => el.innerText)
          ),
          [],
          'Clipped account controls at ' + width
        );
        await trend.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: resolve(output, 'trend-mist-' + width + '.png'),
          animations: 'disabled',
        });
        assert.ok(
          await trend.evaluate((el) => {
            const card = el.closest('section').getBoundingClientRect();
            const box = el.getBoundingClientRect();
            const labels = [...el.querySelectorAll('text')].map((node) => node.getBoundingClientRect());
            return (
              box.height >= 100 &&
              box.top >= card.top - 1 &&
              box.bottom <= card.bottom + 1 &&
              labels.every((a, i) =>
                labels
                  .slice(i + 1)
                  .every(
                    (b) => a.right <= b.left || b.right <= a.left || a.top >= b.bottom || b.top >= a.bottom
                  )
              ) &&
              [...el.querySelectorAll('path')].every((path) => {
                const line = path.getBoundingClientRect();
                return line.top >= box.top - 1 && line.bottom <= box.bottom + 1;
              })
            );
          }),
          'Overlapping labels or trend outside Banking card at ' + width
        );
      }
    }

    // Verify top-5 + Other grouping (6 segments)
    assert.equal(await page.locator('.spending-ring path.spending-hit-arc').count(), 6);
    assert.deepEqual(await rows.locator('.spending-row-label').allTextContents(), [
      'Group 7',
      'Group 6',
      'Group 5',
      'Group 4',
      'Group 3',
      'Other',
    ]);
    assert.deepEqual(
      (await rows.locator('.spending-row-amount').allTextContents()).map((v) =>
        Number(v.replace(/[^0-9.]/g, ''))
      ),
      [700, 600, 500, 400, 300, 300]
    );

    // Hover readout check + wheel-scroll stability (no transform, no active-state reset)
    await rows.nth(1).hover();
    assert.equal(await page.locator('.spending-center-pct').innerText(), '21.4%');
    assert.equal(await page.locator('.spending-center-name').innerText(), 'Group 6');
    const legend = page.locator('.spending-legend');
    const legendBox = await legend.boundingBox();
    await page.mouse.move(legendBox.x + legendBox.width / 2, legendBox.y + legendBox.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(80);
    const cardTransformDuringScroll = await page
      .locator('.spending-category-widget')
      .evaluate((el) => getComputedStyle(el.closest('.bento-card')).transform);
    assert.equal(cardTransformDuringScroll, 'none', 'BentoCard must have no transform during legend scroll');

    // Expand "Other" and click a nested category
    await rows.nth(5).click();
    assert.equal(await rows.nth(5).getAttribute('aria-expanded'), 'true');
    await rows.nth(7).waitFor();
    await rows.nth(6).click();

    if (name === 'Banking') {
      // Wheel click filters feed without losing the budget button!
      await page.getByText('Purchase 7', { exact: true }).waitFor({ state: 'hidden' });
      await page.getByText('Purchase 2', { exact: true }).waitFor();
      const budgetBtn = page.getByRole('button', { name: /Set budget|On track/ }).first();
      await budgetBtn.waitFor();
      await budgetBtn.click();
      await page.getByPlaceholder(/Enter monthly budget|^Auto:/).fill('5600');
      await inspect('budget-mist');
      await button('Save Limits').click();
      await page
        .getByText(/On track.*50%/)
        .first()
        .waitFor();

      // Open TransactionDetailsSheet & close via Escape
      await page.getByText('Purchase 2', { exact: true }).click();
      await page.locator('[role=dialog]').waitFor();
      await inspect('transaction-mist');
      await page.keyboard.press('Escape');
      await page.locator('[role=dialog]').waitFor({ state: 'hidden' });

      // Test QuickTransactionModal: source account selector + CategoryPicker 2.0 (search, icons, + New category)
      await button('Add expense').click();
      const txDialog = page.locator('[role=dialog]');
      await txDialog.waitFor();
      await txDialog.getByRole('button', { name: 'Account' }).waitFor();
      const catTrigger = txDialog.getByRole('button', { name: 'Category' });
      await catTrigger.click();
      const catDialog = page.getByRole('dialog', { name: 'Category' });
      await catDialog.waitFor();
      await catDialog.locator('input:focus').waitFor();
      await catDialog.getByRole('listbox', { name: 'Category' }).waitFor();
      for (const key of ['Tab', 'Shift+Tab', 'Shift+Tab', 'Tab']) {
        await page.keyboard.press(key);
        assert.ok(
          await catDialog.evaluate((el) => el.contains(document.activeElement)),
          key + ' left picker'
        );
      }
      await page.keyboard.press('Escape');
      await catDialog.waitFor({ state: 'hidden' });
      assert.ok(await catTrigger.evaluate((el) => el === document.activeElement));
      await page.keyboard.press('Enter');
      await catDialog.getByPlaceholder('Search category…').fill('Group 7');
      await catDialog.getByRole('option', { name: 'Group 7' }).first().waitFor();
      await catDialog.getByRole('button', { name: /Clear search/ }).click();
      await catDialog.getByRole('button', { name: /New category/ }).click();
      await catDialog.getByPlaceholder('Category name…').fill('QA Coffee');
      await catDialog.getByRole('button', { name: 'coffee', exact: true }).click();
      await catDialog.getByRole('button', { name: 'Create', exact: true }).click();
      await catDialog.waitFor({ state: 'hidden', timeout: 3000 });
      assert.ok(
        database.prepare('SELECT id FROM categories WHERE name = ?').get('QA Coffee'),
        'CategoryPicker inline + New category must persist category in SQLite'
      );
      await inspect('quick-transaction-picker');
      await page.keyboard.press('Escape');
      await txDialog.waitFor({ state: 'hidden', timeout: 3000 });
    } else {
      assert.equal(await rows.nth(6).getAttribute('aria-pressed'), 'true');
      await button('Reset').click();
      assert.notEqual(await rows.nth(6).getAttribute('aria-pressed'), 'true');
      // Analytics: FX transfer excluded from Total Expense (2800) and Total Income (0)
      const analyticsText = await page.locator('main').innerText();
      assert.ok(
        analyticsText.includes('2,800') || analyticsText.includes('2 800'),
        `Analytics totalExpense should be 2800 (FX transfer excluded), got: ${analyticsText.slice(0, 260)}`
      );
    }
  }

  // 390 physical pixels at 150% leaves only 260 CSS pixels, including window controls.
  await resetViewport(390, 844, 1.5);
  await navigate('Overview');
  await button('Reminders').click();
  const reminders = page.locator('header .glass-popover');
  await reminders.waitFor();
  await inspect('reminders-150');
  const popover = await reminders.boundingBox();
  assert.ok(popover && popover.x >= 0 && popover.x + popover.width <= 260, 'Reminders clipped');
  await page.keyboard.press('Escape');
  await reminders.waitFor({ state: 'hidden' });

  const composerTrigger = button('New task with details');
  await composerTrigger.focus();
  await page.keyboard.press('Enter');
  await page.locator('[role=dialog] input:focus').waitFor();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await button('Close').evaluate((el) => el === document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert.ok(await page.getByRole('dialog').evaluate((el) => el.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.ok(await composerTrigger.evaluate((el) => el === document.activeElement));

  await navigate('Banking');
  await button('Add expense').click();
  const transaction = page.getByRole('dialog', { name: 'Add Transaction' });
  await transaction.waitFor();
  await transaction.getByLabel('Transaction date').waitFor();
  await inspect('transaction-150');
  await transaction.getByRole('button', { name: 'Close', exact: true }).click();
  await transaction.waitFor({ state: 'hidden' });

  for (const locale of ['ru', 'uk']) {
    await page.evaluate((loc) => localStorage.setItem('lifeos_locale', loc), locale);
    await page.reload();
    for (const section of sections) {
      await navigate(section[locale]);
      await inspect('compact-' + locale + '-' + section.id);
    }
    const labels = await nav
      .locator('button span.relative')
      .evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.innerText)
      );
    assert.deepEqual(labels, [], 'Truncated compact navigation');
  }

  // The standard Mist sweep disables Acrylic. Check the default translucent scene too.
  await page.evaluate(() => {
    localStorage.lifeos_locale = 'ru';
    localStorage.lifeos_theme_mode = 'light';
    localStorage.setItem('lifeos.acrylic.mist', 'true');
  });
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.acrylic === 'true');
  await navigate('Календарь');
  await inspect('calendar-compact-acrylic', { checkContrast: true });
  await page.evaluate(() => localStorage.setItem('lifeos.acrylic.mist', 'false'));

  // Optional full matrix sweep (pass --matrix)
  if (process.argv.includes('--matrix')) {
    for (const [width, height] of [
      [390, 844],
      [1024, 680],
      [1440, 880],
      [1920, 1080],
    ]) {
      for (const scale of [1, 1.25, 1.5]) {
        await resetViewport(width, height, scale);
        for (const mode of ['light', 'dark']) {
          for (const preset of [
            'solid',
            'dusk',
            'mist',
            'sunset',
            'night',
            'ocean',
            'sage',
            'aurora',
            'custom',
          ]) {
            for (const locale of ['en', 'ru', 'uk']) {
              await page.evaluate(
                ({ loc, p, mode }) => {
                  localStorage.lifeos_locale = loc;
                  localStorage.lifeos_theme_mode = mode;
                  const backdrop = { preset: p };
                  if (p === 'custom') {
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d');
                    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
                    gradient.addColorStop(0, '#748ca4');
                    gradient.addColorStop(1, '#615379');
                    ctx.fillStyle = gradient;
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    backdrop.customImage = canvas.toDataURL();
                  }
                  localStorage.lifeos_backdrop_v1 = JSON.stringify(backdrop);
                },
                { loc: locale, p: preset, mode }
              );
              await page.reload();
              await page.locator(`.lifeos-shell[data-scene="${preset}"]`).waitFor();
              const id = [width, scale, mode, preset, locale].join('-');
              assert.equal(
                await page.evaluate(() => document.documentElement.classList.contains('dark')),
                mode === 'dark'
              );
              assert.equal(await nav.getByRole('button').count(), sections.length - 1);
              const before = failures.length;
              for (const s of sections) {
                await navigate(s[locale]);
                await page.locator(`.lifeos-shell[data-section="${s.id}"]`).waitFor();
                await inspect(`${id}-${s.id}`, {
                  overview: s.id === 'overview',
                  checkContrast: true,
                });
              }
              console.log(id, failures.length === before ? 'OK' : failures.slice(before));
            }
          }
        }
      }
    }
  }

  // Real-DOM motion check: zero 3D tilt on static/scrollable BentoCards with reducedMotion off at 125% DPI
  const motionPage = await browser.newPage({
    timezoneId: 'UTC',
    locale: 'en-US',
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 880 },
    deviceScaleFactor: 1.25,
    reducedMotion: 'no-preference',
  });
  try {
    const motionCdp = await motionPage.context().newCDPSession(motionPage);
    await motionCdp.send('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 16, g: 20, b: 28, a: 1 },
    });
    await motionPage.route('**/*', (route) =>
      new URL(route.request().url()).origin === baseOrigin ? route.continue() : route.abort()
    );
    await attachMockBridge(motionPage);
    await motionPage.addInitScript(() => {
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: (command, args) => window.__testInvoke(command, args),
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      };
      localStorage.setItem('lifeos_locale', 'ru');
      localStorage.setItem('lifeos_theme_mode', 'dark');
      localStorage.setItem('lifeos_backdrop_v1', JSON.stringify({ preset: 'mist' }));
    });
    await motionPage.goto(baseUrl);
    const hoverCard = motionPage
      .locator('main section.bento-card[data-static-card][data-tone=tasks]')
      .first();
    const heading = hoverCard.locator('h2').first();
    await hoverCard.waitFor();
    await motionPage.evaluate(() => document.fonts.ready);
    await motionPage.mouse.move(2, 2);
    await motionPage.waitForTimeout(200);
    const restRect = await heading.boundingBox();
    const restSharpness = sharpness(await heading.screenshot({ scale: 'device' }));
    const restCard = await hoverCard.screenshot();
    const cardBox = await hoverCard.boundingBox();
    await motionPage.mouse.move(cardBox.x + cardBox.width * 0.78, cardBox.y + cardBox.height * 0.52);
    await motionPage.waitForTimeout(200);
    const [tiltingCount, cardTransform, beforeTransform] = await hoverCard.evaluate((el) => [
      document.querySelectorAll('[data-tilting]').length,
      getComputedStyle(el).transform,
      getComputedStyle(el, '::before').transform,
    ]);
    assert.equal(tiltingCount, 0, 'Static/scrollable cards must NEVER enter data-tilting');
    assert.equal(cardTransform, 'none', 'BentoCard must remain untransformed on hover');
    assert.equal(beforeTransform, 'none', 'BentoCard ::before must remain untransformed on hover');
    assert.ok(!restCard.equals(await hoverCard.screenshot()), 'No visible hover feedback');
    const hoverRect = await heading.boundingBox();
    assert.ok(restRect && hoverRect, 'Missing heading during hover');
    {
      for (const key of ['x', 'y', 'width', 'height']) {
        assert.ok(
          Math.abs(hoverRect[key] - restRect[key]) < 0.05,
          `Heading ${key} shifted during hover (${restRect[key]} -> ${hoverRect[key]})`
        );
      }
    }
    assert.ok(restSharpness > 0, 'Missing text edges');
    const hoverSharpness = sharpness(await heading.screenshot({ scale: 'device' }));
    assert.ok(
      hoverSharpness >= restSharpness * 0.95,
      `Heading sharpness dropped on hover (${restSharpness} -> ${hoverSharpness})`
    );
    const action = motionPage.getByRole('button', { name: 'Новая задача', exact: true });
    await action.hover();
    assert.equal(await action.evaluate((el) => getComputedStyle(el).scale), 'none');
    await motionPage.mouse.move(2, 2);
    await motionPage.waitForTimeout(250);
    assert.ok(
      sharpness(await heading.screenshot({ scale: 'device' })) >= restSharpness * 0.95,
      'Sharpness did not recover'
    );
  } finally {
    await motionPage.close();
  }

  assert.deepEqual(failures, []);
  console.log('UI checks passed. Screenshots:', output);
} finally {
  if (failures.length) console.error('UI FAILURES:', [...new Set(failures)]);
  await browser.close();
  database.close();
}
