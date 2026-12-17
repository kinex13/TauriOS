import { dbClient } from '../db/client';
import { nowUtcIso } from '../types/common';
import { CategorizationRule, RuleMatchType } from '../types/finance';
import { BaseRepository } from './BaseRepository';

export interface CreateRuleInput {
  keyword: string;
  match_type?: RuleMatchType;
  category_id: string;
  priority?: number;
  is_active?: number;
}

class RuleRepository extends BaseRepository<CategorizationRule> {
  constructor() {
    super('categorization_rules');
  }

  async create(input: CreateRuleInput): Promise<CategorizationRule> {
    const base = this.createBaseFields();
    const rule: CategorizationRule = {
      ...base,
      keyword: input.keyword.trim(),
      match_type: input.match_type ?? 'contains',
      category_id: input.category_id,
      priority: input.priority ?? 100,
      is_active: input.is_active ?? 1,
    };

    await dbClient.execute(
      `INSERT INTO categorization_rules (
        id, keyword, match_type, category_id, priority, is_active,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        rule.id,
        rule.keyword,
        rule.match_type,
        rule.category_id,
        rule.priority,
        rule.is_active,
        rule.created_at,
        rule.updated_at,
        rule.deleted_at,
        rule.sync_status,
      ]
    );
    return rule;
  }

  async update(
    id: string,
    patch: {
      keyword?: string;
      match_type?: RuleMatchType;
      category_id?: string;
      priority?: number;
      is_active?: number;
    }
  ): Promise<void> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (patch.keyword !== undefined) {
      fields.push(`keyword = $${idx++}`);
      values.push(patch.keyword.trim());
    }
    if (patch.match_type !== undefined) {
      fields.push(`match_type = $${idx++}`);
      values.push(patch.match_type);
    }
    if (patch.category_id !== undefined) {
      fields.push(`category_id = $${idx++}`);
      values.push(patch.category_id);
    }
    if (patch.priority !== undefined) {
      fields.push(`priority = $${idx++}`);
      values.push(patch.priority);
    }
    if (patch.is_active !== undefined) {
      fields.push(`is_active = $${idx++}`);
      values.push(patch.is_active);
    }
    if (fields.length === 0) return;

    fields.push(`updated_at = $${idx++}`);
    values.push(nowUtcIso());
    fields.push(`sync_status = $${idx++}`);
    values.push('pending');
    values.push(id);

    await dbClient.execute(
      `UPDATE categorization_rules SET ${fields.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL`,
      values
    );
  }

  async findAllOrdered(): Promise<CategorizationRule[]> {
    return this.findAllActive('priority ASC, created_at ASC');
  }

  async softDeleteByCategoryId(categoryId: string): Promise<void> {
    const now = nowUtcIso();
    await dbClient.execute(
      `UPDATE categorization_rules
       SET deleted_at = $1, updated_at = $1, sync_status = 'pending'
       WHERE category_id = $2 AND deleted_at IS NULL`,
      [now, categoryId]
    );
  }
}

export const ruleRepository = new RuleRepository();
