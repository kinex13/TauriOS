import { matchCategory } from './RuleApplication';
import { ruleRepository } from '../repositories/RuleRepository';
import { CategorizationRule } from '../types/finance';

class CategorizationService {
  matchCategory = matchCategory;
  async suggestCategoryId(description: string): Promise<string | null> {
    const rules = await ruleRepository.findAllOrdered();
    return this.matchCategory(description, rules);
  }
}

export const categorizationService = new CategorizationService();
