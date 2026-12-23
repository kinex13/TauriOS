import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

if (process.platform !== 'win32') throw Error('Desktop preview requires Windows');
const id = 'com.lifeos.preview.' + randomUUID().replaceAll('-', '');
const roots = [process.env.APPDATA, process.env.LOCALAPPDATA];
if (!roots.every((root) => root && isAbsolute(root))) throw Error('Missing Windows profile roots');
const [roaming, local] = roots.map((root) => join(root, id));
const webview = join(local, 'WebView');
const target = resolve('src-tauri/target');
const assets = join(target, id);
const env = {
  ...process.env,
  VITE_RUNTIME_PROBE: '',
  CARGO_TARGET_DIR: target,
  TAURI_CONFIG: JSON.stringify({ identifier: id, build: { frontendDist: './target/' + id } }),
  TAURIOS_PREVIEW: id,
  WEBVIEW2_USER_DATA_FOLDER: webview,
};
const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path');
env[pathKey] = join(env.USERPROFILE, '.cargo/bin') + ';' + env[pathKey];

let child;
let interrupted = false;
function stop() {
  interrupted = true;
  child?.kill();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

function run(command, args) {
  if (interrupted) throw Error('Preview interrupted');
  child = spawn(command, args, { env, stdio: 'inherit' });
  return new Promise((done, fail) => {
    child.once('error', fail);
    child.once('exit', (code) => {
      child = undefined;
      if (code === 0) done();
      else fail(Error(command + ' exited with ' + code));
    });
  });
}

async function checkProfile() {
  const { DatabaseSync } = await import('node:sqlite');
  const file = join(roaming, 'life_organizer.db');
  for (let i = 0; i < 240 && child; i++) {
    await delay(250);
    if (!existsSync(file) || !existsSync(join(webview, 'EBWebView', 'Default'))) continue;
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      if (
        db.prepare("SELECT 1 FROM sqlite_master WHERE name='tasks'").get() &&
        db.prepare("SELECT 1 FROM tasks WHERE id='demo-plan'").get()
      )
        return;
    } finally {
      db.close();
    }
  }
  throw Error('Temporary SQLite demo or WebView profile missing');
}

const owned = [];
try {
  mkdirSync(target, { recursive: true });
  for (const directory of new Set([assets, roaming, local])) {
    mkdirSync(directory); // Exclusive creation. Never claim or delete a pre-existing directory.
    owned.push(directory);
  }
  console.log('Temporary desktop preview', id, '— close the window to discard changes.');
  await run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', assets]);
  await run('cargo', [
    'build',
    '--locked',
    '--profile',
    'preview',
    '--features',
    'custom-protocol',
    '--manifest-path',
    'src-tauri/Cargo.toml',
  ]);
  const running = run(join(target, 'preview/life-organizer.exe'), []);
  if (process.argv.includes('--check')) {
    try {
      await Promise.race([
        checkProfile(),
        running.then(() => {
          throw Error('Preview closed early');
        }),
      ]);
      console.log('Verified demo SQLite and WebView in', id);
    } finally {
      child?.kill();
      await running.catch(() => {});
    }
  } else await running;
} finally {
  const failures = [];
  for (const directory of owned) {
    try {
      rmSync(directory, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Preview cleanup failed');
}
