import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import ts from 'typescript';

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL ?? 'msedge' });
try {
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  await page.setContent(`<body style="--ink:20 20 20;--accent-ink:40 130 70;--inset:230 230 230;--focus:0 122 255;--soft-glass-field:rgba(15,23,42,0.05);--soft-glass-border:rgba(15,23,42,0.1);--radius-control:12px">
  <button class="rail-logo">TauriOS</button>
  <button class="action">Save</button>
  <section class="bento-card" data-static-card="" style="width:400px;height:180px;margin:20px">
    <p>Static Dashboard</p><input value="editable"><textarea>notes</textarea>
    <div contenteditable>editor</div>
  </section>
  <section class="bento-card" data-interactive-card="true" style="width:400px;height:120px;margin:20px">
    <p>Interactive Tile</p>
  </section></body>`);
  await page.addStyleTag({ path: 'src/styles/base.css' });
  await page.addStyleTag({ path: 'src/styles/controls.css' });
  const source = readFileSync('src/components/bento/cardMotion.ts', 'utf8');
  await page.addScriptTag({
    content:
      ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }) +
      '\ninstallCardMotion()',
    type: 'module',
  });
  const style = (selector, property, pseudo = null) =>
    page.locator(selector).evaluate((el, [key, p]) => getComputedStyle(el, p)[key], [property, pseudo]);

  // Rail logo focus & hover scale (1.06) with transparent background
  await page.keyboard.press('Tab');
  assert.equal(await style('button.rail-logo', 'scale'), '1.06');
  await page.locator('button.rail-logo').blur();
  await page.locator('button.rail-logo').hover();
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('button.rail-logo')).scale === '1.06'
  );
  assert.equal(await style('button.rail-logo', 'backgroundColor'), 'rgba(0, 0, 0, 0)');

  // Standard action button never scales on hover
  await page.locator('button.action').hover();
  assert.equal(await style('button.action', 'scale'), 'none');

  // Text selection guard on UI chrome vs editable inputs
  await page.locator('section[data-static-card] p').dblclick();
  assert.equal(await page.evaluate(() => getSelection().toString()), '');
  for (const selector of ['input', 'textarea', '[contenteditable]']) {
    assert.equal(await style(selector, 'userSelect'), 'text');
    assert.equal(await style(selector, 'backgroundColor'), 'rgba(15, 23, 42, 0.05)');
    assert.equal(await style(selector, 'backdropFilter'), 'none');
    assert.equal(await style(selector, 'borderRadius'), '12px');
  }

  // Static card: zero 3D tilt, zero sheen on pointer hover
  const staticBox = await page.locator('section[data-static-card]').boundingBox();
  await page.mouse.move(staticBox.x + staticBox.width * 0.7, staticBox.y + staticBox.height * 0.5);
  await page.waitForTimeout(100);
  assert.equal(await page.locator('[data-tilting]').count(), 0);
  assert.equal(await page.locator('section[data-static-card][data-sheen]').count(), 0);
  assert.equal(await style('section[data-static-card]', 'transform'), 'none');
  assert.equal(await style('section[data-static-card]', 'transform', '::before'), 'none');

  // Interactive card: lightweight pointer sheen only, zero 3D tilt transform
  const tileBox = await page.locator('section[data-interactive-card="true"]').boundingBox();
  await page.mouse.move(tileBox.x + tileBox.width * 0.75, tileBox.y + tileBox.height * 0.5);
  await page.waitForSelector('section[data-interactive-card="true"][data-sheen="true"]', {
    timeout: 3000,
  });
  assert.equal(await style('section[data-interactive-card="true"]', 'transform'), 'none');
  assert.equal(await style('section[data-interactive-card="true"]', 'transform', '::before'), 'none');

  // Pointerdown / editing clears sheen cleanly
  await page.locator('input').dblclick();
  assert.equal(await page.locator('input').evaluate((el) => el.selectionEnd - el.selectionStart), 8);
  assert.equal(await page.locator('[data-sheen]').count(), 0);

  // Reduced motion disables sheen and rail logo scale
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('input').blur();
  await page.mouse.move(tileBox.x + tileBox.width * 0.5, tileBox.y + tileBox.height * 0.5);
  await page.waitForTimeout(80);
  assert.equal(await page.locator('[data-sheen]').count(), 0);
  assert.equal(await style('section[data-interactive-card="true"]', 'transform'), 'none');
  await page.locator('button.rail-logo').hover();
  assert.equal(await style('button.rail-logo', 'scale'), 'none');
} finally {
  await browser.close();
}
