import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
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

const RESTORE_TABLES = [
  'accounts',
  'categories',
  'categorization_rules',
  'import_batches',
  'transactions',
  'tasks',
  'tags',
  'task_tags',
  'daily_notes',
  'notes',
  'reminders',
  'app_settings',
] as const;

export interface ParsedJsonSnapshot {
  path: string;
  fileName: string;
  totalRows: number;
  tables: Record<string, unknown[]>;
}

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
      schemaVersion: 4,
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

  async pickJsonSnapshot(locale: Locale = 'ru'): Promise<ParsedJsonSnapshot | null> {
    if (!isTauriRuntime()) {
      throw new Error(
        tr(
          locale,
          'Backup restore is only available in the desktop app.',
          'Восстановление из бэкапа доступно только в десктопном приложении.',
          'Відновлення з бекапу доступне лише в десктопному додатку.'
        )
      );
    }
    const selected = await open({
      title: tr(
        locale,
        'Choose JSON backup to restore',
        'Выберите JSON-файл резервной копии',
        'Оберіть JSON-файл резервної копії'
      ),
      multiple: false,
      directory: false,
      filters: [{ name: 'JSON Backup', extensions: ['json'] }],
    });
    if (!selected || Array.isArray(selected)) return null;

    const raw = await readTextFile(selected);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(
        tr(
          locale,
          'Invalid JSON file format.',
          'Некорректный формат JSON-файла.',
          'Некоректний формат JSON-файлу.'
        )
      );
    }

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('tables' in parsed) ||
      !(parsed as { tables?: unknown }).tables ||
      typeof (parsed as { tables?: unknown }).tables !== 'object'
    ) {
      throw new Error(
        tr(
          locale,
          'This JSON file is not a valid Tauri OS backup snapshot.',
          'Этот JSON-файл не является корректным снимком Tauri OS.',
          'Цей JSON-файл не є коректним знімком Tauri OS.'
        )
      );
    }

    const tablesRaw = (parsed as { tables: Record<string, unknown> }).tables;
    const normalized: Record<string, unknown[]> = {};
    let totalRows = 0;

    for (const table of RESTORE_TABLES) {
      const list = tablesRaw[table];
      if (!Array.isArray(list)) continue;
      const validRows = list.filter((item): item is Record<string, unknown> =>
        Boolean(
          item &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          typeof (item as Record<string, unknown>).id === 'string'
        )
      );
      if (validRows.length > 0) {
        normalized[table] = validRows;
        totalRows += validRows.length;
      }
    }

    if (totalRows === 0) {
      throw new Error(
        tr(
          locale,
          'Backup file contains no valid records to restore.',
          'Файл резервной копии не содержит записей для восстановления.',
          'Файл резервної копії не містить записів для відновлення.'
        )
      );
    }

    const parts = selected.split(/[\\/]/);
    return {
      path: selected,
      fileName: parts[parts.length - 1] || selected,
      totalRows,
      tables: normalized,
    };
  }

  async applyJsonSnapshot(tables: Record<string, unknown[]>): Promise<number> {
    return dbClient.withWriteLock(async () => {
      let restored = 0;
      await dbClient.execute('BEGIN IMMEDIATE');
      try {
        for (const table of RESTORE_TABLES) {
          const rows = tables[table];
          if (!Array.isArray(rows) || rows.length === 0) continue;

          const info = await dbClient.select<{ name: string }>(`PRAGMA table_info(${table})`);
          const validCols = new Set(info.map((c) => c.name));
          if (!validCols.has('id')) continue;

          for (const rawRow of rows) {
            if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) continue;
            const record = rawRow as Record<string, unknown>;
            const cols = Object.keys(record).filter((k) => validCols.has(k));
            if (!cols.includes('id') || cols.length === 0) continue;

            const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
            const values = cols.map((col) => {
              const val = record[col];
              return val === undefined ? null : val;
            });
            await dbClient.execute(
              `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
              values
            );
            restored += 1;
          }
        }
        await dbClient.execute('COMMIT');
        return restored;
      } catch (err) {
        await dbClient.execute('ROLLBACK').catch(() => {});
        throw err;
      }
    });
  }
}

export const backupService = new BackupService();
