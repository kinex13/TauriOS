import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function loadBackdrop() {
  const storage = new Map();
  const attrs = new Map();
  const props = new Map();
  const dataset = {};

  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };

  globalThis.document = {
    documentElement: {
      dataset,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      style: {
        setProperty: (k, v) => props.set(k, String(v)),
        getPropertyValue: (k) => props.get(k) ?? '',
      },
    },
  };

  const source = readFileSync('src/app/backdrop.ts', 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const exports = {};
  new Function('exports', transpiled)(exports);
  return { exports, storage, attrs, props, dataset };
}

test('default backdrop settings include expanded glass studio defaults', () => {
  const { exports } = loadBackdrop();
  const cfg = exports.loadBackdropSettings();
  assert.equal(cfg.preset, 'night');
  assert.equal(cfg.glass, 'crystal');
  assert.equal(cfg.desktopMaterial, 'clear');
  assert.equal(cfg.seamlessHeader, true);
  assert.equal(cfg.headerTransparency, 92);
  assert.equal(cfg.glassSaturation, 155);
  assert.equal(cfg.borderLuminosity, 68);
  assert.equal(cfg.cardTransparency, 64);
  assert.equal(cfg.cardBlur, 8);
  assert.equal(cfg.railTransparency, 64);
  assert.equal(cfg.windowTransparency, 92);
  assert.equal(cfg.backdropFrost, 10);
  assert.equal(cfg.navMode, 'sidebar-autohide');
  assert.equal(cfg.autoHideRail, false);
});

test('legacy stored backdrop JSON migrates safely and clamps out-of-bounds values', () => {
  const { exports, storage } = loadBackdrop();
  storage.set(
    'lifeos_backdrop_v1',
    JSON.stringify({
      preset: 'ocean',
      glass: 'crystal',
      desktopMaterial: 'invalid-material',
      cardTransparency: 140,
      railTransparency: -10,
      cardBlur: 99,
      windowTransparency: 120,
      backdropFrost: -5,
      headerTransparency: 999,
      glassSaturation: 50,
      borderLuminosity: 150,
    })
  );
  const cfg = exports.loadBackdropSettings();
  assert.equal(cfg.preset, 'ocean');
  assert.equal(cfg.glass, 'crystal');
  assert.equal(cfg.desktopMaterial, 'clear');
  assert.equal(cfg.cardTransparency, 85);
  assert.equal(cfg.railTransparency, 0);
  assert.equal(cfg.cardBlur, 28);
  assert.equal(cfg.windowTransparency, 100);
  assert.equal(cfg.backdropFrost, 0);
  assert.equal(cfg.headerTransparency, 95);
  assert.equal(cfg.glassSaturation, 100);
  assert.equal(cfg.borderLuminosity, 100);
  assert.equal(cfg.seamlessHeader, true);
});

test('legacy stored backdrop JSON lacking new fields uses glass-level fallbacks', () => {
  const { exports, storage } = loadBackdrop();
  storage.set(
    'lifeos_backdrop_v1',
    JSON.stringify({
      preset: 'mist',
      glass: 'airy',
      autoHideRail: false,
    })
  );
  const cfg = exports.loadBackdropSettings();
  assert.equal(cfg.preset, 'mist');
  assert.equal(cfg.glass, 'airy');
  assert.equal(cfg.navMode, 'sidebar-autohide');
  assert.equal(cfg.desktopMaterial, 'clear');
  assert.equal(cfg.headerTransparency, exports.GLASS_PRESETS.airy.headerTransparency);
  assert.equal(cfg.glassSaturation, exports.GLASS_PRESETS.airy.glassSaturation);
  assert.equal(cfg.borderLuminosity, exports.GLASS_PRESETS.airy.borderLuminosity);
  assert.equal(cfg.seamlessHeader, true);
});

test('applyBackdropCssTokens exports header, saturation, border glow, and material tokens', () => {
  const { exports, attrs, props, dataset } = loadBackdrop();
  exports.applyBackdropCssTokens({
    ...exports.DEFAULT_BACKDROP,
    preset: 'acrylic',
    desktopMaterial: 'clear',
    seamlessHeader: false,
    headerTransparency: 80,
    glassSaturation: 155,
    borderLuminosity: 60,
    cardTransparency: 50,
    cardBlur: 20,
    railTransparency: 60,
  });

  assert.equal(attrs.get('data-backdrop'), 'rich');
  assert.equal(dataset.preset, 'acrylic');
  assert.equal(dataset.desktopMaterial, 'clear');
  assert.equal(dataset.seamlessHeader, 'false');
  assert.equal(props.get('--header-alpha'), '0.20');
  assert.equal(props.get('--header-blur'), '20px');
  assert.equal(props.get('--glass-saturate'), '155%');
  assert.equal(props.get('--card-alpha'), '0.50');
  assert.equal(props.get('--rail-alpha'), '0.40');
  assert.equal(props.get('--card-blur'), '20px');
  assert.ok(Number(props.get('--glass-border-alpha-light')) > 0.09);
  assert.ok(Number(props.get('--glass-border-alpha-dark')) > 0.12);

  exports.applyBackdropCssTokens({
    ...exports.DEFAULT_BACKDROP,
    seamlessHeader: true,
    cardBlur: 20,
  });
  assert.equal(dataset.seamlessHeader, 'true');
  assert.equal(props.get('--header-blur'), '10px');
});
