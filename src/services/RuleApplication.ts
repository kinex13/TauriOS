import type { CategorizationRule, Transaction } from '../types/finance';
export function matchCategory(description: string, rules: CategorizationRule[]): string | null {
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
export async function applyRules(
  rules: { findAllOrdered(): Promise<CategorizationRule[]> },
  transactions: {
    findFiltered(filter: { uncategorized: true; limit: null }): Promise<Transaction[]>;
    applyRuleAssignments(batch: { id: string; category: string }[]): Promise<number>;
  }
) {
  const active = await rules.findAllOrdered();
  const rows = await transactions.findFiltered({ uncategorized: true, limit: null });
  const batch = [];
  for (const tx of rows) {
    if (tx.type === 'transfer' || tx.category_id || tx.category_source === 'manual') continue;
    const category = matchCategory(tx.description ?? '', active);
    if (category) batch.push({ id: tx.id, category });
  }
  return transactions.applyRuleAssignments(batch);
}
