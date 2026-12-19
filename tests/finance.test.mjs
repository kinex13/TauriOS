import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);

// Run the actual repositories and analytics against isolated SQLite data.
// The production database is never opened.
function createFixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(resolve(root, 'src/db/migrations/001_initial_schema.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(root, 'src/db/migrations/002_notes_and_links.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(root, 'src/db/migrations/003_rules_is_active.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(root, 'src/db/migrations/004_transaction_details.sql'), 'utf8'));
  const bindings = (values) => Object.fromEntries(values.map((value, index) => [`$${index + 1}`, value]));
  const bridge = {
    async select(query, values = []) { return sqlite.prepare(query).all(bindings(values)); },
    async execute(query, values = []) { return { rowsAffected: sqlite.prepare(query).run(bindings(values)).changes }; },
  };
  const storage = new Map();
  const localStorageMock = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, val) { storage.set(key, String(val)); },
    removeItem(key) { storage.delete(key); },
  };
  const modules = new Map();
  const load = (filename) => {
    if (modules.has(filename)) return modules.get(filename).exports;
    const module = { exports: {} };
    modules.set(filename, module);
    const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS },
    });
    runInNewContext(outputText, {
      module, exports: module.exports,
      window: { __TAURI_INTERNALS__: {}, setTimeout: globalThis.setTimeout },
      localStorage: localStorageMock,
      crypto: globalThis.crypto,
      require: (specifier) => {
        if (specifier === '@tauri-apps/plugin-sql') return { default: { async load() { return bridge; } } };
        if (specifier === '@tauri-apps/api/core') return { invoke: async () => { throw new Error('offline'); } };
        if (specifier === 'date-fns' || specifier === 'date-fns/locale') return require(specifier);
        assert.ok(specifier.startsWith('.'), `Unexpected dependency: ${specifier}`);
        return load(resolve(dirname(filename), `${specifier}.ts`));
      },
    }, { filename });
    return module.exports;
  };
  return {
    sqlite,
    localStorageMock,
    ...load(resolve(root, 'src/repositories/AccountRepository.ts')),
    ...load(resolve(root, 'src/repositories/TransactionRepository.ts')),
    ...load(resolve(root, 'src/repositories/CategoryRepository.ts')),
    ...load(resolve(root, 'src/repositories/SettingsRepository.ts')),
    ...load(resolve(root, 'src/services/AnalyticsService.ts')),
    ...load(resolve(root, 'src/services/banking/MonobankSyncService.ts')),
    ...load(resolve(root, 'src/services/banking/CustomBanksService.ts')),
  };
}

const transaction = (account, overrides = {}) => ({
  account_id: account.id, currency: account.currency, type: 'expense', amount: 25,
  occurred_at: '2026-12-17T12:00:00.000Z', ...overrides,
});

test('monthly reports convert multi-currency transactions and category limits into target currency', async (t) => {
  const fixture = createFixture();
  t.after(() => fixture.sqlite.close());
  const { accountRepository, transactionRepository, categoryRepository, analyticsService } = fixture;
  const uah = await accountRepository.create({ name: 'UAH', type: 'cash', currency: 'UAH' });
  const usd = await accountRepository.create({ name: 'USD', type: 'cash', currency: 'USD' });
  const category = await categoryRepository.create({ name: 'Food', type: 'expense', monthly_limit: 100 });
  await transactionRepository.create(transaction(uah, { amount: 80, category_id: category.id }));
  await transactionRepository.create(transaction(usd, { amount: 900, category_id: category.id }));
  await transactionRepository.create(transaction(uah, { amount: 200, type: 'income' }));
  await transactionRepository.create(transaction(usd, { amount: 3000, type: 'income' }));
  await transactionRepository.create(transaction(uah, { amount: 40, occurred_at: '2026-11-17T12:00:00.000Z' }));
  await transactionRepository.create(transaction(usd, { amount: 300, occurred_at: '2026-11-17T12:00:00.000Z' }));
  const local = await analyticsService.getMonthlySummary('2026-12', 'UAH');
  assert.equal(local.currency, 'UAH');
  assert.equal(local.totalExpense, 37430);
  assert.equal(local.totalIncome, 124700);
  assert.equal(local.expenseChangePercent, 199.7);
  assert.equal(local.dailySeries[16].expense, 37430);
  assert.equal(local.budgetProgress[0].monthlyLimit, 100);
  assert.equal(local.budgetProgress[0].limitStatus, 'exceeded');
  const foreign = await analyticsService.getMonthlySummary('2026-12', 'USD');
  assert.equal(foreign.currency, 'USD');
  assert.equal(foreign.totalExpense, 901.93);
  assert.equal(foreign.totalIncome, 3004.82);
  assert.equal(foreign.byCategory[0].monthlyLimit, 2.41);
  assert.equal(foreign.budgetProgress.length, 1);
  assert.equal(foreign.budgetProgress[0].limitStatus, 'exceeded');
});

test('valid transfers move balance once and never count as income or expense', async (t) => {
  const fixture = createFixture();
  t.after(() => fixture.sqlite.close());
  const { accountRepository, transactionRepository, analyticsService } = fixture;
  const source = await accountRepository.create({ name: 'Source', type: 'card', currency: 'USD', initial_balance: 100 });
  const target = await accountRepository.create({ name: 'Target', type: 'cash', currency: 'USD', initial_balance: 10 });
  const saved = await transactionRepository.create(transaction(source, { type: 'transfer', to_account_id: target.id }));
  let balances = await accountRepository.findAllWithBalances();
  assert.equal(balances.find((a) => a.id === source.id).current_balance, 75);
  assert.equal(balances.find((a) => a.id === target.id).current_balance, 35);
  const summary = await analyticsService.getMonthlySummary('2026-12', 'USD');
  assert.equal(summary.totalIncome, 0);
  assert.equal(summary.totalExpense, 0);
  assert.equal(summary.byCategory.length, 0);
  assert.ok(summary.dailySeries.every((day) => day.income === 0 && day.expense === 0));
  await transactionRepository.softDelete(saved.id);
  balances = await accountRepository.findAllWithBalances();
  assert.equal(balances.find((a) => a.id === source.id).current_balance, 100);
  assert.equal(balances.find((a) => a.id === target.id).current_balance, 10);
});

test('invalid transfers and amounts are rejected without writing rows', async (t) => {
  const fixture = createFixture();
  t.after(() => fixture.sqlite.close());
  const { accountRepository, transactionRepository } = fixture;
  const source = await accountRepository.create({ name: 'UAH', type: 'cash', currency: 'UAH' });
  const foreign = await accountRepository.create({ name: 'USD', type: 'cash', currency: 'USD' });
  for (const to_account_id of [null, source.id, foreign.id, 'missing']) {
    await assert.rejects(transactionRepository.create(transaction(source, { type: 'transfer', to_account_id })));
  }
  for (const amount of [0, -25, NaN, Infinity]) {
    await assert.rejects(transactionRepository.create(transaction(source, { amount })));
  }
  await assert.rejects(transactionRepository.create(transaction(source, { currency: 'USD' })));
  assert.equal((await transactionRepository.findFiltered({ limit: null })).length, 0);
});

test('monthly totals include transactions beyond the old 5000-row cap', async (t) => {
  const fixture = createFixture();
  t.after(() => fixture.sqlite.close());
  const { accountRepository, analyticsService, sqlite } = fixture;
  const account = await accountRepository.create({ name: 'Cash', type: 'cash' });
  const insert = sqlite.prepare(`INSERT INTO transactions
    (id, account_id, type, amount, currency, occurred_at, description, created_at, updated_at, sync_status)
    VALUES (?, ?, 'expense', 1, 'UAH', '2026-12-17T12:00:00.000Z', '', '2026-12-17', '2026-12-17', 'pending')`);
  sqlite.exec('BEGIN');
  for (let index = 0; index < 5001; index += 1) insert.run(`entry-${index}`, account.id);
  sqlite.exec('COMMIT');
  const summary = await analyticsService.getMonthlySummary('2026-12');
  assert.equal(summary.totalExpense, 5001);
  assert.equal(summary.dailySeries[16].expense, 5001);
});

test('monobank enforces 60s cooldown from SQLite monobank_last_synced_at and PrivatBank is in templates', async (t) => {
  const fixture = createFixture();
  t.after(() => fixture.sqlite.close());
  const { monobankSyncService, settingsRepository, BANK_QUICK_TEMPLATES } = fixture;

  const pbTpl = BANK_QUICK_TEMPLATES.find((item) => item.id === 'privatbank');
  assert.ok(pbTpl);
  assert.equal(pbTpl.providerKind, 'privatbank');

  // Empty localStorage, recent SQLite sync -> blocked for 60s
  const recentIso = new Date(Date.now() - 15_000).toISOString();
  await settingsRepository.set('monobank_last_synced_at', recentIso);
  const blocked = await monobankSyncService.canSyncNow();
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.waitSec >= 40);

  // Older than 61s in SQLite and cleared localStorage -> allowed
  fixture.localStorageMock.removeItem('lifeos_monobank_meta');
  const staleIso = new Date(Date.now() - 75_000).toISOString();
  await settingsRepository.set('monobank_last_synced_at', staleIso);
  const allowed = await monobankSyncService.canSyncNow();
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.waitSec, 0);
});

test('findFiltered applies type filter in SQL before LIMIT 60', async (t) => {
  const fixture = createFixture();
  t.after(() => fixture.sqlite.close());
  const { accountRepository, transactionRepository, sqlite } = fixture;
  const account = await accountRepository.create({ name: 'Main', type: 'card', currency: 'UAH' });

  await transactionRepository.create(
    transaction(account, {
      type: 'income',
      amount: 15000,
      occurred_at: '2026-12-01T10:00:00.000Z',
      description: 'Salary',
    })
  );

  const insert = sqlite.prepare(`INSERT INTO transactions
    (id, account_id, type, amount, currency, occurred_at, description, created_at, updated_at, sync_status)
    VALUES (?, ?, 'expense', 50, 'UAH', ?, 'Coffee', '2026-12-17', '2026-12-17', 'pending')`);
  sqlite.exec('BEGIN');
  for (let i = 0; i < 65; i += 1) {
    const day = String(2 + (i % 20)).padStart(2, '0');
    insert.run(`exp-${i}`, account.id, `2026-12-${day}T12:00:00.000Z`);
  }
  sqlite.exec('COMMIT');

  const unfiltered = await transactionRepository.findFiltered({ limit: 60 });
  assert.equal(unfiltered.length, 60);
  assert.ok(unfiltered.every((tx) => tx.type === 'expense'));

  const incomes = await transactionRepository.findFiltered({ type: 'income', limit: 60 });
  assert.equal(incomes.length, 1);
  assert.equal(incomes[0].description, 'Salary');
});

test('bank legacy plaintext tokens migrate out of localStorage', async (t) => {
  const fixture = createFixture();
  t.after(() => fixture.sqlite.close());
  const { localStorageMock, monobankSyncService, customBanksService } = fixture;

  localStorageMock.setItem('lifeos_monobank_token', 'u_legacy_mono_secret');
  const hasMono = await monobankSyncService.migrateLegacyToken();
  assert.equal(hasMono, true);
  assert.equal(localStorageMock.getItem('lifeos_monobank_token'), null);
  assert.equal(monobankSyncService.getToken(), '');

  localStorageMock.setItem(
    'lifeos_custom_banks_v1',
    JSON.stringify([
      {
        id: 'cb-1',
        name: 'Wise',
        mode: 'rest_api',
        currency: 'USD',
        apiUrl: 'https://api.wise.com/v1/profiles',
        apiToken: 'wise_secret_token_999',
        createdAt: '2026-12-19T10:00:00.000Z',
      },
    ])
  );
  await customBanksService.migrateLegacyTokens();
  const savedRaw = localStorageMock.getItem('lifeos_custom_banks_v1');
  assert.ok(savedRaw);
  assert.equal(savedRaw.includes('wise_secret_token_999'), false);
  const parsed = JSON.parse(savedRaw);
  assert.equal(parsed[0].apiToken, undefined);
  assert.equal(parsed[0].hasToken, true);
});

test('transaction update guards bank provenance, tombstones block re-import, and bulk triage works', async (t) => {
  const fixture = createFixture();
  t.after(() => fixture.sqlite.close());
  const { accountRepository, categoryRepository, transactionRepository } = fixture;

  const acc = await accountRepository.create({ name: 'Mono', type: 'card', currency: 'UAH' });
  const food = await categoryRepository.create({ name: 'Groceries', type: 'expense' });
  const incomeCat = await categoryRepository.create({ name: 'Salary', type: 'income' });

  const manual = await transactionRepository.create(
    transaction(acc, { description: 'Cash coffee', amount: 80, source: 'manual' })
  );
  await transactionRepository.update(manual.id, {
    description: 'Specialty coffee',
    amount: 95,
    category_id: food.id,
  });
  const updatedManual = await transactionRepository.findByIdWithMeta(manual.id);
  assert.equal(updatedManual.description, 'Specialty coffee');
  assert.equal(updatedManual.amount, 95);
  assert.equal(updatedManual.category_id, food.id);
  assert.equal(updatedManual.category_source, 'manual');

  // Category type mismatch rejected
  await assert.rejects(
    transactionRepository.update(manual.id, { category_id: incomeCat.id })
  );

  // Bank transaction blocks amount/date edits but allows description & category
  const bank1 = await transactionRepository.create(
    transaction(acc, {
      description: 'Посад №1',
      amount: 56.9,
      source: 'monobank',
      mcc: 5411,
      import_hash: 'mono:0:posad1',
    })
  );
  const bank2 = await transactionRepository.create(
    transaction(acc, {
      description: 'Посад №2',
      amount: 102.8,
      source: 'monobank',
      mcc: 5411,
      import_hash: 'mono:0:posad2',
    })
  );

  await assert.rejects(transactionRepository.update(bank1.id, { amount: 999 }));
  await assert.rejects(
    transactionRepository.update(bank1.id, { occurred_at: '2026-12-01T00:00:00.000Z' })
  );
  await transactionRepository.update(bank1.id, { description: 'Посад (дом)', category_id: food.id });
  const updatedBank1 = await transactionRepository.findByIdWithMeta(bank1.id);
  assert.equal(updatedBank1.description, 'Посад (дом)');
  assert.equal(updatedBank1.mcc, 5411);
  assert.equal(updatedBank1.category_id, food.id);

  // Similar uncategorized + bulkSetCategory + countUncategorized + pagination
  assert.equal(await transactionRepository.countUncategorized(), 1);
  const similar = await transactionRepository.findSimilarUncategorizedIds('Посад', 'expense', bank1.id);
  assert.deepEqual(similar, [bank2.id]);
  const bulkCount = await transactionRepository.bulkSetCategory(similar, food.id, 'rule');
  assert.equal(bulkCount, 1);
  assert.equal(await transactionRepository.countUncategorized(), 0);
  const page2 = await transactionRepository.findFiltered({ limit: 1, offset: 1 });
  assert.equal(page2.length, 1);

  // Soft-deleted bank transaction remains a tombstone for bank sync (includeDeleted = true)
  await transactionRepository.softDelete(bank2.id);
  const activeHashes = await transactionRepository.findExistingImportHashes(['mono:0:posad2'], false);
  const tombstoneHashes = await transactionRepository.findExistingImportHashes(['mono:0:posad2'], true);
  assert.equal(activeHashes.has('mono:0:posad2'), false);
  assert.equal(tombstoneHashes.has('mono:0:posad2'), true);

  // Deleting an entire account clears import_hash so reconnecting it can re-import history
  await accountRepository.softDeleteWithTransactions(acc.id);
  const afterAccDelete = await transactionRepository.findExistingImportHashes(['mono:0:posad1'], true);
  assert.equal(afterAccDelete.has('mono:0:posad1'), false);
});
