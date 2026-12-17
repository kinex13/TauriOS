import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import { tr } from '../app/i18n';
import { Locale } from '../app/navigation';
import { dbClient, isTauriRuntime } from '../db/client';

const EXPORT_TABLES = [
  'tasks',
  'tags',
  'task_tags',
  'daily_notes',
  'notes',
  'reminders',
  'accounts',
  'categories',
  'categorization_rules',
  'import_batches',
  'transactions',
  'app_settings',
] as const;

class BackupService {
  async getDatabasePath(): Promise<string> {
    if (!isTauriRuntime()) return 'Только в Tauri Desktop';
    return invoke<string>('get_db_path');
  }

  async backupSqliteFile(locale: Locale = 'ru'): Promise<string | null> {
    if (!isTauriRuntime()) {
      throw new Error(
        tr(
          locale,
          'SQLite export is only available in the desktop app.',
          'Экспорт SQLite файла доступен только в десктопном приложении.',
          'Експорт файлу SQLite доступний лише в десктопному додатку.'
        )
      );
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const dest = await save({
      title: tr(
        locale,
        'Save database backup',
        'Сохранить резервную копию базы данных',
        'Зберегти резервну копію бази даних'
      ),
      defaultPath: `tauri-os-backup-${stamp}.db`,
      filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }],
    });
    if (!dest) return null;
    return invoke<string>('backup_database', { destination: dest });
  }

  async exportJsonSnapshot(locale: Locale = 'ru'): Promise<string | null> {
    const snapshot: Record<string, unknown> = {
      exportedAt: new Date().toISOString(),
      schemaVersion: 2,
      tables: {} as Record<string, unknown[]>,
    };

    const tablesObj = snapshot.tables as Record<string, unknown[]>;
    for (const table of EXPORT_TABLES) {
      tablesObj[table] = await dbClient.select(`SELECT * FROM ${table}`);
    }

    const jsonStr = JSON.stringify(snapshot, null, 2);
    const stamp = new Date().toISOString().slice(0, 10);

    if (isTauriRuntime()) {
      const dest = await save({
        title: tr(
          locale,
          'Export all data to JSON',
          'Экспорт всех данных в JSON',
          'Експорт усіх даних у JSON'
        ),
        defaultPath: `tauri-os-export-${stamp}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (!dest) return null;
      await writeTextFile(dest, jsonStr);
      return dest;
    }

    // Browser download fallback
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tauri-os-export-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return a.download;
  }
}

export const backupService = new BackupService();
