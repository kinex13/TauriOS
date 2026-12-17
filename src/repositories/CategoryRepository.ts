import { dbClient } from '../db/client';
import { nowUtcIso } from '../types/common';
import { Category, CategoryType } from '../types/finance';
import { BaseRepository } from './BaseRepository';

export interface CreateCategoryInput {
  name: string;
  type: CategoryType;
  icon?: string;
  color?: string;
  monthly_limit?: number | null;
}

class CategoryRepository extends BaseRepository<Category> {
  constructor() {
    super('categories');
  }

  async create(input: CreateCategoryInput): Promise<Category> {
    const base = this.createBaseFields();
    const category: Category = {
      ...base,
      name: input.name.trim(),
      type: input.type,
      icon: input.icon ?? 'tag',
      color: input.color ?? '#6366f1',
      monthly_limit: input.monthly_limit ?? null,
    };

    await dbClient.execute(
      `INSERT INTO categories (
        id, name, type, icon, color, monthly_limit,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        category.id,
        category.name,
        category.type,
        category.icon,
        category.color,
        category.monthly_limit,
        category.created_at,
        category.updated_at,
        category.deleted_at,
        category.sync_status,
      ]
    );
    return category;
  }

  async update(id: string, patch: Partial<CreateCategoryInput>): Promise<void> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (patch.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(patch.name.trim());
    }
    if (patch.type !== undefined) {
      fields.push(`type = $${idx++}`);
      values.push(patch.type);
    }
    if (patch.icon !== undefined) {
      fields.push(`icon = $${idx++}`);
      values.push(patch.icon);
    }
    if (patch.color !== undefined) {
      fields.push(`color = $${idx++}`);
      values.push(patch.color);
    }
    if (patch.monthly_limit !== undefined) {
      fields.push(`monthly_limit = $${idx++}`);
      values.push(patch.monthly_limit);
    }
    if (fields.length === 0) return;

    fields.push(`updated_at = $${idx++}`);
    values.push(nowUtcIso());
    fields.push(`sync_status = $${idx++}`);
    values.push('pending');
    values.push(id);

    await dbClient.execute(
      `UPDATE categories SET ${fields.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL`,
      values
    );
  }
}

export const categoryRepository = new CategoryRepository();
