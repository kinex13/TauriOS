import { dbClient } from '../db/client';
import { accountRepository } from './AccountRepository';
import { categoryRepository } from './CategoryRepository';
import { ruleRepository } from './RuleRepository';
import { settingsRepository } from './SettingsRepository';
import { tagRepository } from './TaskRepository';

export class SeedRepository {
  /**
   * One-time idempotent cleanup for databases where initial seed ran concurrently
   * before `initial_seed_v1` was persisted.
   */
  async deduplicateSeededRecords(): Promise<void> {
    const done = await settingsRepository.get('dedup_seed_v1');
    if (done === 'true') return;

    const now = new Date().toISOString();

    // 1. Deduplicate categories and remap transactions + rules to canonical earliest category
    const categories = await categoryRepository.findAllActive('created_at ASC');
    const canonicalCatByKey = new Map<string, string>();
    for (const cat of categories) {
      const key = `${cat.type}:${cat.name.trim().toLowerCase()}`;
      const canonicalId = canonicalCatByKey.get(key);
      if (!canonicalId) {
        canonicalCatByKey.set(key, cat.id);
        continue;
      }
      await dbClient.execute(
        `UPDATE transactions
         SET category_id = $1, updated_at = $2, sync_status = 'pending'
         WHERE category_id = $3 AND deleted_at IS NULL`,
        [canonicalId, now, cat.id]
      );
      await dbClient.execute(
        `UPDATE categorization_rules
         SET category_id = $1, updated_at = $2, sync_status = 'pending'
         WHERE category_id = $3 AND deleted_at IS NULL`,
        [canonicalId, now, cat.id]
      );
      await categoryRepository.softDelete(cat.id);
    }

    // 2. Deduplicate categorization rules
    const rules = await ruleRepository.findAllActive('priority ASC, created_at ASC');
    const seenRules = new Set<string>();
    for (const rule of rules) {
      const key = `${rule.category_id}:${rule.keyword.trim().toLowerCase()}`;
      if (seenRules.has(key)) {
        await ruleRepository.softDelete(rule.id);
      } else {
        seenRules.add(key);
      }
    }

    // 3. Deduplicate empty duplicate accounts
    const accounts = await accountRepository.findAllActive('created_at ASC');
    const seenAccounts = new Set<string>();
    for (const acc of accounts) {
      const key = `${acc.type}:${acc.currency}:${acc.name.trim().toLowerCase()}`;
      if (!seenAccounts.has(key)) {
        seenAccounts.add(key);
        continue;
      }
      if (acc.initial_balance === 0) {
        const refs = await dbClient.select<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM transactions
           WHERE deleted_at IS NULL AND (account_id = $1 OR to_account_id = $1)`,
          [acc.id]
        );
        if ((refs[0]?.cnt ?? 0) === 0) {
          await accountRepository.softDelete(acc.id);
        }
      }
    }

    // 4. Deduplicate seeded starter notes with identical title + notebook
    const notes = await dbClient.select<{ id: string; title: string; notebook: string; content: string }>(
      `SELECT id, title, notebook, content FROM notes WHERE deleted_at IS NULL AND linked_transaction_id IS NULL ORDER BY created_at ASC`
    );
    const seenNotes = new Set<string>();
    for (const n of notes) {
      const key = `${n.notebook.trim().toLowerCase()}::${n.title.trim().toLowerCase()}::${n.content.trim().slice(0, 80)}`;
      if (seenNotes.has(key)) {
        await dbClient.execute(
          `UPDATE notes SET deleted_at = $1, updated_at = $1, sync_status = 'pending' WHERE id = $2`,
          [now, n.id]
        );
      } else {
        seenNotes.add(key);
      }
    }

    await settingsRepository.set('dedup_seed_v1', 'true');
  }
}
export const seedRepository = new SeedRepository();
