import { PNG } from 'pngjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const snapshots = resolve('tests/baselines');
export function compare(label, buffer, output, failures) {
  const path = resolve(snapshots, label + '.png');
  if (process.argv.includes('--update-snapshots') && !process.env.CI) {
    mkdirSync(snapshots, { recursive: true });
    writeFileSync(path, buffer);
    return;
  }
  if (!existsSync(path)) {
    failures.push(label + ' missing baseline');
    return;
  }
  const expectedBytes = readFileSync(path);
  if (expectedBytes.equals(buffer)) return;
  const expected = PNG.sync.read(expectedBytes);
  const actual = PNG.sync.read(buffer);
  const { width, height } = actual;
  const saveExpected = () => writeFileSync(resolve(output, label + '-expected.png'), expectedBytes);
  if (width !== expected.width || height !== expected.height) {
    saveExpected();
    failures.push(label + ' dimensions changed');
    return;
  }
  const diff = new PNG({ width, height });
  let changed = 0;
  for (let i = 0; i < actual.data.length; i += 4) {
    let delta = 0;
    for (let c = 0; c < 3; c++) delta = Math.max(delta, Math.abs(actual.data[i + c] - expected.data[i + c]));
    if (delta > 32) {
      changed++;
      diff.data[i] = diff.data[i + 3] = 255;
    }
  }
  // Allow minor Edge rasterization differences across Windows builds.
  if (changed > width * height * 0.005) {
    saveExpected();
    writeFileSync(resolve(output, label + '-diff.png'), PNG.sync.write(diff));
    failures.push(label + ' changed ' + ((100 * changed) / (width * height)).toFixed(2) + '% of pixels');
  }
}

export function luminance(rgb) {
  return rgb.reduce((sum, value, i) => {
    const v = value / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);
}

// Sample painted backgrounds, including glass surfaces over the scene.
export async function contrast(page, label, failures) {
  const selector =
    '.sky-content h1, main h2, main h3, .sky-content p.text-muted, main button span.text-muted, nav button span.relative';
  const samples = await page.locator(selector).evaluateAll((nodes) =>
    nodes.flatMap((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
        return [];
      }
      const size = parseFloat(style.fontSize);
      const minimum = size >= 24 || (size >= 18.67 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      const parts = style.color.match(/[\d.]+/g);
      if (!parts || parts.length < 3) return [];
      const [r, g, b, a = 1] = parts.map(Number);
      const cy = Math.floor(y + height / 2);
      const cx = Math.floor(x + Math.min(width / 2, 24));
      if (!width || !height || cy < 0 || cy >= innerHeight || cx < 0 || cx >= innerWidth) return [];
      const hit = document.elementFromPoint(cx, cy);
      if (hit && !node.contains(hit) && !hit.contains(node)) return [];
      const text = (node.innerText || '').trim();
      if (!text) return [];
      return [{ text, rgb: [r, g, b], a, minimum, cy, cx }];
    })
  );
  if (samples.length < 2) failures.push(label + ' insufficient visible headings');
  const bg = PNG.sync.read(
    await page.screenshot({
      animations: 'disabled',
      scale: 'css',
      style: selector + ' {-webkit-text-fill-color:transparent!important}',
    })
  );
  for (const { text, rgb, a, minimum, cx, cy } of samples) {
    if (cx < 0 || cx >= bg.width || cy < 0 || cy >= bg.height) continue;
    const i = 4 * (cy * bg.width + cx);
    const pixels = Array.from(bg.data.subarray(i, i + 3));
    const back = luminance(pixels);
    const front = luminance(rgb.map((v, c) => v * a + pixels[c] * (1 - a)));
    const ratio = (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
    if (ratio < minimum) {
      failures.push(label + ' "' + text + '" contrast ' + ratio.toFixed(2) + ' below ' + minimum);
    }
  }
}

// Relative edge sharpness indicator (ΣΔ² / ΣΔ over green-channel deltas > 5); higher is sharper.
export function sharpness(buffer) {
  const { width, height, data } = PNG.sync.read(buffer);
  let sum = 0;
  let square = 0;
  for (let y = 1; y < height; y++) {
    for (let x = 1; x < width; x++) {
      const i = 4 * (width * y + x);
      for (const offset of [4, 4 * width]) {
        const delta = Math.abs(data[i + 1] - data[i + 1 - offset]);
        if (delta > 5) {
          sum += delta;
          square += delta * delta;
        }
      }
    }
  }
  return sum ? Math.round((square / sum) * 10) / 10 : 0;
}
