import { dbClient } from '../db/client';
import { BaseEntity, nowUtcIso } from '../types/common';
import { BaseRepository } from './BaseRepository';

export interface AppSetting extends BaseEntity {
  setting_key: string;
  setting_value: string;
}

class SettingsRepository extends BaseRepository<AppSetting> {
  constructor() {
    super('app_settings');
  }

  async get(key: string): Promise<string | null> {
    const rows = await dbClient.select<AppSetting>(
      `SELECT * FROM app_settings WHERE setting_key = $1 AND deleted_at IS NULL LIMIT 1`,
      [key]
    );
    return rows[0]?.setting_value ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    const existing = await dbClient.select<AppSetting>(
      `SELECT * FROM app_settings WHERE setting_key = $1 AND deleted_at IS NULL LIMIT 1`,
      [key]
    );
    if (existing[0]) {
      const now = nowUtcIso();
      await dbClient.execute(
        `UPDATE app_settings
         SET setting_value = $1, updated_at = $2, sync_status = 'pending'
         WHERE id = $3`,
        [value, now, existing[0].id]
      );
      return;
    }

    const base = this.createBaseFields();
    await dbClient.execute(
      `INSERT INTO app_settings (id, setting_key, setting_value, created_at, updated_at, deleted_at, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [base.id, key, value, base.created_at, base.updated_at, base.deleted_at, base.sync_status]
    );
  }
}

export const settingsRepository = new SettingsRepository();
