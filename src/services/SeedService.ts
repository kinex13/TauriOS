import { loadStoredLocale, tr } from '../app/i18n';
import { Locale } from '../app/navigation';
import { seedRepository } from '../repositories/SeedRepository';
import { accountRepository } from '../repositories/AccountRepository';
import { categoryRepository } from '../repositories/CategoryRepository';
import { ruleRepository } from '../repositories/RuleRepository';
import { settingsRepository } from '../repositories/SettingsRepository';
import { tagRepository } from '../repositories/TaskRepository';

export class SeedService {
  async ensureInitialData(locale?: Locale): Promise<void> {
    const effectiveLocale: Locale = locale ?? loadStoredLocale();
    const t = (en: string, ruText: string, ukText: string) => tr(effectiveLocale, en, ruText, ukText);

    const seeded = await settingsRepository.get('initial_seed_v1');
    if (seeded !== 'true') {
      const existingAccounts = await accountRepository.findAllActive();
      if (existingAccounts.length === 0) {
        await accountRepository.create({
          name: t('Main Card', 'Основная карта', 'Основна картка'),
          type: 'card',
          currency: 'UAH',
          initial_balance: 0,
          color: '#6366f1',
          icon: 'credit-card',
        });
        await accountRepository.create({
          name: t('Cash', 'Наличные', 'Готівка'),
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
          name: t('Groceries', 'Продукты', 'Продукти'),
          type: 'expense',
          icon: 'shopping-cart',
          color: '#10b981',
          monthly_limit: 12000,
        });
        const transport = await categoryRepository.create({
          name: t('Transport', 'Транспорт', 'Транспорт'),
          type: 'expense',
          icon: 'car',
          color: '#3b82f6',
          monthly_limit: 3000,
        });
        const cafes = await categoryRepository.create({
          name: t('Cafes & Restaurants', 'Кафе и рестораны', 'Кафе та ресторани'),
          type: 'expense',
          icon: 'coffee',
          color: '#f59e0b',
          monthly_limit: 4000,
        });
        await categoryRepository.create({
          name: t('Housing & Utilities', 'Жильё и коммуналка', 'Житло та комуналка'),
          type: 'expense',
          icon: 'home',
          color: '#8b5cf6',
          monthly_limit: 10000,
        });
        await categoryRepository.create({
          name: t('Health', 'Здоровье', 'Здоров’я'),
          type: 'expense',
          icon: 'heart',
          color: '#ef4444',
          monthly_limit: 3000,
        });
        await categoryRepository.create({
          name: t('Subscriptions & Services', 'Подписки и сервисы', 'Підписки та сервіси'),
          type: 'expense',
          icon: 'sparkles',
          color: '#ec4899',
          monthly_limit: 1500,
        });
        await categoryRepository.create({
          name: t('Salary', 'Зарплата', 'Зарплата'),
          type: 'income',
          icon: 'briefcase',
          color: '#22c55e',
          monthly_limit: null,
        });
        await categoryRepository.create({
          name: t('Freelance / Other', 'Фриланс / Прочее', 'Фриланс / Інше'),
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
        await tagRepository.create(t('Work', 'Работа', 'Робота'), '#6366f1');
        await tagRepository.create(t('Personal', 'Личное', 'Особисте'), '#10b981');
        await tagRepository.create(t('Finance', 'Финансы', 'Фінанси'), '#f59e0b');
        await tagRepository.create(t('Health', 'Здоровье', 'Здоров’я'), '#ef4444');
      }

      await settingsRepository.set('initial_seed_v1', 'true');
    }

    await seedRepository.deduplicateSeededRecords();
  }
}

export const seedService = new SeedService();
