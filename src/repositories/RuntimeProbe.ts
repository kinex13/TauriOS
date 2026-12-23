import { dbClient } from '../db/client';
import { backupRepository } from './BackupRepository';
import { invoke } from '@tauri-apps/api/core';

async function checkRestoreRollback(afterRestart: boolean) {
  const stamp = '2026-01-01';
  const original = { id: 'probe-tag-a', name: 'original', created_at: stamp, updated_at: stamp };
  const changed = { ...original, name: 'changed' };
  const added = { ...original, id: 'probe-tag-b', name: 'added' };
  const read = () =>
    dbClient.select<{ id: string; name: string }>(
      'SELECT id, name FROM tags WHERE id IN ($1, $2) ORDER BY id',
      [original.id, added.id]
    );
  if (!afterRestart) {
    await dbClient.execute('INSERT INTO tags (id,name,created_at,updated_at) VALUES ($1,$2,$3,$4)', [
      original.id,
      original.name,
      stamp,
      stamp,
    ]);
    // Fail on row two only when SQLite can see the update made by row one.
    await dbClient.execute(`CREATE TRIGGER probe_fail_second BEFORE INSERT ON tags
      WHEN NEW.id = 'probe-tag-b' AND (SELECT name FROM tags WHERE id = 'probe-tag-a') = 'changed'
      BEGIN SELECT RAISE(ABORT, 'probe second row'); END`);
    const [attempt] = await Promise.allSettled([
      backupRepository.applyJsonSnapshot({ tags: [changed, added] }),
    ]);
    if (attempt.status !== 'rejected' || !String(attempt.reason).includes('probe second row')) {
      throw Error('restore did not reach the injected failure');
    }
  }
  const rows = await read();
  if (rows.length !== 1 || rows[0].id !== original.id || rows[0].name !== original.name) {
    throw Error('partial restore');
  }
  if (afterRestart) {
    await dbClient.execute('DROP TRIGGER probe_fail_second');
    for (let pass = 0; pass < 2; pass++) {
      await backupRepository.applyJsonSnapshot({ tags: [changed, added] });
      const result = await read();
      if (result.length !== 2 || result[0].name !== changed.name || result[1].name !== added.name) {
        throw Error('restore retry');
      }
    }
  }
}
export async function runProbe(profile: string) {
  const phase = (phase: string) => invoke('runtime_probe', { profile, phase });
  try {
    await phase('check');
    // Both operations would succeed without their respective security policies.
    const denied = await Promise.allSettled([invoke('plugin:app|version'), fetch('data:text/plain,fixture')]);
    if (denied.some((result) => result.status !== 'rejected')) throw Error('policy');
    await invoke('plugin:notification|is_permission_granted');
    const stop = await (await import('@tauri-apps/api/event')).listen('probe', () => {});
    stop();
    const restored = await invoke<string | null>('secret_get', { key: 'probe' });
    const db = await dbClient.getDb();
    await db.select('SELECT id FROM sync_state LIMIT 1');
    if (!restored) {
      await db.execute('CREATE TABLE probe (id INTEGER PRIMARY KEY)');
      await db.execute('INSERT INTO probe VALUES (42)');
    }
    if ((await db.select<{ id: number }[]>('SELECT id FROM probe'))[0]?.id !== 42) throw Error('db');
    await checkRestoreRollback(Boolean(restored));
    await phase('close');
    await new Promise((resolve) => setTimeout(resolve, 500));
    await phase('restore');
    await phase('done');
  } catch {
    await phase('failed');
  }
}
