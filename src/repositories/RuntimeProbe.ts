import Database from '@tauri-apps/plugin-sql';
import { invoke } from '@tauri-apps/api/core';
export async function runProbe(profile: string) {
  const phase = (phase: string) => invoke('runtime_probe', { profile, phase });
  try {
    await phase('check');
    // Both operations would succeed without their respective security policies.
    const denied = await Promise.allSettled([
      invoke('plugin:app|version'),
      fetch('data:text/plain,fixture'),
    ]);
    if (denied.some((result) => result.status !== 'rejected')) throw Error('policy');
    await invoke('plugin:notification|is_permission_granted');
    const stop = await (await import('@tauri-apps/api/event')).listen('probe', () => {});
    stop();
    const restored = await invoke<string | null>('secret_get', { key: 'probe' });
    const db = await Database.load('sqlite:life_organizer.db');
    await db.select('SELECT id FROM sync_state LIMIT 1');
    if (!restored) {
      await db.execute('CREATE TABLE probe (id INTEGER PRIMARY KEY)');
      await db.execute('INSERT INTO probe VALUES (42)');
    }
    if ((await db.select<{ id: number }[]>('SELECT id FROM probe'))[0]?.id !== 42) throw Error('db');
    await phase('close');
    await new Promise((resolve) => setTimeout(resolve, 500));
    await phase('restore');
    await phase('done');
  } catch {
    await phase('failed');
  }
}
