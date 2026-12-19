import { dbClient } from '../db/client';
import { accountRepository } from '../repositories/AccountRepository';
import { categoryRepository } from '../repositories/CategoryRepository';
import { ruleRepository } from '../repositories/RuleRepository';
import { settingsRepository } from '../repositories/SettingsRepository';
import { tagRepository } from '../repositories/TaskRepository';

export class SeedService {
  async ensureInitialData(): Promise<void> {
    const seeded = await settingsRepository.get('initial_seed_v1');
    if (seeded !== 'true') {
      const existingAccounts = await accountRepository.findAllActive();
      if (existingAccounts.length === 0) {
        await accountRepository.create({
          name: 'Основная карта',
          type: 'card',
          currency: 'UAH',
          initial_balance: 0,
          color: '#6366f1',
          icon: 'credit-card',
        });
        await accountRepository.create({
          name: 'Наличные',
          type: 'cash',
          currency: 'UAH',
          initial_balance: 0,
          color: '#10b981',
          icon: 'banknote',
        });
      }

      const existingCategories = await categoryRepository.findAllActive();
      if (existingCategories.length === 0) {
        const groceries = await categoryRepository.create({
          name: 'Продукты',
          type: 'expense',
          icon: 'shopping-cart',
          color: '#10b981',
          monthly_limit: 12000,
        });
        const transport = await categoryRepository.create({
          name: 'Транспорт',
          type: 'expense',
          icon: 'car',
          color: '#3b82f6',
          monthly_limit: 3000,
        });
        const cafes = await categoryRepository.create({
          name: 'Кафе и рестораны',
          type: 'expense',
          icon: 'coffee',
          color: '#f59e0b',
          monthly_limit: 4000,
        });
        await categoryRepository.create({
          name: 'Жилье и коммуналка',
          type: 'expense',
          icon: 'home',
          color: '#8b5cf6',
          monthly_limit: 10000,
        });
        await categoryRepository.create({
          name: 'Здоровье',
          type: 'expense',
          icon: 'heart',
          color: '#ef4444',
          monthly_limit: 3000,
        });
        await categoryRepository.create({
          name: 'Подписки и сервисы',
          type: 'expense',
          icon: 'sparkles',
          color: '#ec4899',
          monthly_limit: 1500,
        });
        await categoryRepository.create({
          name: 'Зарплата',
          type: 'income',
          icon: 'briefcase',
          color: '#22c55e',
          monthly_limit: null,
        });
        await categoryRepository.create({
          name: 'Фриланс / Прочее',
          type: 'income',
          icon: 'trending-up',
          color: '#06b6d4',
          monthly_limit: null,
        });

        // Default auto-categorization rules
        await ruleRepository.create({ keyword: 'ATB', category_id: groceries.id, priority: 10 });
        await ruleRepository.create({ keyword: 'АТБ', category_id: groceries.id, priority: 11 });
        await ruleRepository.create({ keyword: 'Silpo', category_id: groceries.id, priority: 12 });
        await ruleRepository.create({ keyword: 'Сільпо', category_id: groceries.id, priority: 13 });
        await ruleRepository.create({ keyword: 'Uber', category_id: transport.id, priority: 20 });
        await ruleRepository.create({ keyword: 'Bolt', category_id: transport.id, priority: 21 });
        await ruleRepository.create({ keyword: 'Uklon', category_id: transport.id, priority: 22 });
        await ruleRepository.create({ keyword: 'Glovo', category_id: cafes.id, priority: 30 });
      }

      const existingTags = await tagRepository.findAllActive();
      if (existingTags.length === 0) {
        await tagRepository.create('Работа', '#6366f1');
        await tagRepository.create('Личное', '#10b981');
        await tagRepository.create('Финансы', '#f59e0b');
        await tagRepository.create('Здоровье', '#ef4444');
      }

      await settingsRepository.set('initial_seed_v1', 'true');
    }

    await this.deduplicateSeededRecords();
  }

  /**
   * One-time idempotent cleanup for databases where initial seed ran concurrently
   * before `initial_seed_v1` was persisted.
   */
  private async deduplicateSeededRecords(): Promise<void> {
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

export const seedService = new SeedService();
