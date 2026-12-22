import { readFileSync } from 'node:fs';
import { parse } from '@iarna/toml';
import assert from 'node:assert/strict';
const read = (path) => readFileSync(path, 'utf8');
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const cargo = parse(read('src-tauri/Cargo.toml'));
const app = JSON.parse(read('src-tauri/tauri.conf.json'));
function check(file, value, expected) {
  assert.equal(value, expected, file + ' expected ' + expected + ', got ' + value);
}
assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'package.json version');
for (const [file, p] of Object.entries({
  'package.json': pkg,
  'package-lock.json': lock,
  'package-lock.json packages root': lock.packages[''],
  'Cargo.toml': cargo.package,
  'Cargo.lock': parse(read('src-tauri/Cargo.lock')).package.find((x) => x.name === 'life-organizer'),
})) {
  check(file + ' name', p?.name, 'life-organizer');
  check(file + ' version', p?.version, pkg.version);
}
check('Cargo.toml lib', cargo.lib.name, 'life_organizer_lib');
check('Cargo.toml author', cargo.package.authors[0], 'TauriOS');
check('tauri.conf.json productName', app.productName, 'TauriOS');
check('tauri.conf.json identifier', app.identifier, 'com.lifeos.organizer');
check('tauri.conf.json version', app.version, pkg.version);
for (const [file, title] of [
  ['Cargo.toml', cargo.package.description],
  ['tauri.conf.json', app.app.windows[0].title],
  ['index.html', read('index.html').split('<title>')[1]],
])
  check(file + ' brand', title?.split(' ')[0], 'TauriOS');
