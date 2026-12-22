import { seedRepository } from '../repositories/SeedRepository';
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

    await seedRepository.deduplicateSeededRecords();
  }
}

export const seedService = new SeedService();
