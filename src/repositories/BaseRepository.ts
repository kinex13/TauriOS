import { dbClient } from '../db/client';
import { BaseEntity, generateUuid, nowUtcIso } from '../types/common';

export abstract class BaseRepository<T extends BaseEntity> {
  constructor(protected readonly tableName: string) {}

  protected createBaseFields(): BaseEntity {
    const now = nowUtcIso();
    return {
      id: generateUuid(),
      created_at: now,
      updated_at: now,
      deleted_at: null,
      sync_status: 'pending',
    };
  }

  async findById(id: string): Promise<T | null> {
    const rows = await dbClient.select<T>(
      `SELECT * FROM ${this.tableName} WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [id]
    );
    return rows[0] ?? null;
  }

  async findAllActive(orderBy = 'created_at DESC'): Promise<T[]> {
    return dbClient.select<T>(
      `SELECT * FROM ${this.tableName} WHERE deleted_at IS NULL ORDER BY ${orderBy}`
    );
  }

  async softDelete(id: string): Promise<void> {
    const now = nowUtcIso();
    await dbClient.execute(
      `UPDATE ${this.tableName}
       SET deleted_at = $1, updated_at = $1, sync_status = 'pending'
       WHERE id = $2 AND deleted_at IS NULL`,
      [now, id]
    );
  }

  async restore(id: string): Promise<void> {
    const now = nowUtcIso();
    await dbClient.execute(
      `UPDATE ${this.tableName}
       SET deleted_at = NULL, updated_at = $1, sync_status = 'pending'
       WHERE id = $2 AND deleted_at IS NOT NULL`,
      [now, id]
    );
  }

  async countPendingSync(): Promise<number> {
    const rows = await dbClient.select<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE sync_status = 'pending'`
    );
    return rows[0]?.cnt ?? 0;
  }

  async findPendingSync(): Promise<T[]> {
    return dbClient.select<T>(
      `SELECT * FROM ${this.tableName} WHERE sync_status = 'pending' ORDER BY updated_at ASC`
    );
  }

  async markSynced(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const placeholders = ids.map((_, idx) => `$${idx + 1}`).join(', ');
    await dbClient.execute(
      `UPDATE ${this.tableName} SET sync_status = 'synced' WHERE id IN (${placeholders})`,
      ids
    );
  }
}
