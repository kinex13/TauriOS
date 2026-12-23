import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import ts from 'typescript';

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL ?? 'msedge' });
try {
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  await page.setContent(`<body style="--ink:20 20 20;--accent-ink:40 130 70;--inset:230 230 230">
  <button class="rail-logo">TauriOS</button>
  <button class="action">Save</button>
  <section class="bento-card" style="width:400px;height:240px;margin:30px">
  <p>Dashboard</p><input value="editable"><textarea>notes</textarea>
  <div contenteditable>editor</div></section>`);
  await page.addStyleTag({ path: 'src/styles/controls.css' });
  const source = readFileSync('src/components/bento/cardMotion.ts', 'utf8');
  await page.addScriptTag({
    content:
      ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }) +
      '\ninstallCardMotion()',
    type: 'module',
  });
  const style = (selector, property, pseudo = null) =>
    page
      .locator(selector)
      .evaluate((el, [key, p]) => getComputedStyle(el, p)[key], [property, pseudo]);
  await page.keyboard.press('Tab');
  assert.equal(await style('button.rail-logo', 'scale'), '1.08');
  await page.locator('button.rail-logo').blur();
  await page.locator('button.rail-logo').hover();
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('button.rail-logo')).scale === '1.08'
  );
  assert.equal(await style('button.rail-logo', 'backgroundColor'), 'rgba(0, 0, 0, 0)');
  await page.locator('button.action').hover();
  assert.equal(await style('button.action', 'scale'), 'none');
  await page.locator('p').dblclick();
  assert.equal(await page.evaluate(() => getSelection().toString()), '');
  for (const selector of ['input', 'textarea', '[contenteditable]']) {
    assert.equal(await style(selector, 'userSelect'), 'text');
    assert.equal(await style(selector, 'backdropFilter'), 'blur(24px)');
  }
  await page.mouse.move(380, 250);
  await page.waitForSelector('[data-tilting]', { timeout: 3000 });
  assert.equal(await style('section', 'transform'), 'none');
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('section'), '::before').transform !== 'none'
  );
  await page.locator('input').dblclick();
  assert.equal(await page.locator('input').evaluate((el) => el.selectionEnd - el.selectionStart), 8);
  await page.mouse.move(380, 250);
  assert.equal(await page.locator('[data-tilting]').count(), 0);
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('section'), '::before').transform === 'none'
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('input').blur();
  await page.mouse.move(300, 250);
  assert.equal(await style('section', 'transform'), 'none');
  assert.equal(await style('section', 'transform', '::before'), 'none');
  await page.locator('button.rail-logo').hover();
  assert.equal(await style('button.rail-logo', 'scale'), 'none');
} finally {
  await browser.close();
}
