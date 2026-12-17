import { ruleRepository } from '../repositories/RuleRepository';
import { CategorizationRule } from '../types/finance';

class CategorizationService {
  matchCategory(description: string, rules: CategorizationRule[]): string | null {
    const normalized = description.trim().toLowerCase();
    if (!normalized) return null;

    for (const rule of rules) {
      if (rule.is_active === 0) continue;
      const kw = rule.keyword.trim().toLowerCase();
      if (!kw) continue;

      if (rule.match_type === 'exact' && normalized === kw) {
        return rule.category_id;
      }
      if (rule.match_type === 'starts_with' && normalized.startsWith(kw)) {
        return rule.category_id;
      }
      if (rule.match_type === 'contains' && normalized.includes(kw)) {
        return rule.category_id;
      }
    }
    return null;
  }

  async suggestCategoryId(description: string): Promise<string | null> {
    const rules = await ruleRepository.findAllOrdered();
    return this.matchCategory(description, rules);
  }
}

export const categorizationService = new CategorizationService();
