import { dbClient } from '../db/client';
import {
  CreateTransactionInput,
  ImportBatch,
  Transaction,
  TransactionWithMeta,
} from '../types/finance';
import { BaseRepository } from './BaseRepository';
import { accountRepository } from './AccountRepository';

export interface TransactionFilter {
  month?: string; // YYYY-MM
  fromIso?: string;
  toIso?: string;
  currency?: string;
  accountId?: string;
  categoryId?: string;
  type?: 'income' | 'expense' | 'transfer';
  search?: string;
  limit?: number | null; // null reads the complete result for analytics
}

class ImportBatchRepository extends BaseRepository<ImportBatch> {
  constructor() {
    super('import_batches');
  }

  async create(input: {
    account_id: string;
    file_name: string;
    file_format: 'csv' | 'xlsx';
    total_rows: number;
    imported_rows: number;
    skipped_duplicates: number;
  }): Promise<ImportBatch> {
    const base = this.createBaseFields();
    const batch: ImportBatch = { ...base, ...input };
    await dbClient.execute(
      `INSERT INTO import_batches (
        id, account_id, file_name, file_format, total_rows, imported_rows, skipped_duplicates,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        batch.id,
        batch.account_id,
        batch.file_name,
        batch.file_format,
        batch.total_rows,
        batch.imported_rows,
        batch.skipped_duplicates,
        batch.created_at,
        batch.updated_at,
        batch.deleted_at,
        batch.sync_status,
      ]
    );
    return batch;
  }
}

export const importBatchRepository = new ImportBatchRepository();

class TransactionRepository extends BaseRepository<Transaction> {
  constructor() {
    super('transactions');
  }

  async create(input: CreateTransactionInput): Promise<Transaction> {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Transaction amount must be greater than zero.');
    }
    const source = await accountRepository.findById(input.account_id);
    if (!source || source.is_archived) throw new Error('Choose an active account.');
    const currency = input.currency ?? source.currency;
    if (currency !== source.currency) {
      throw new Error('Transaction currency must match the account currency.');
    }
    if (input.type === 'transfer') {
      if (!input.to_account_id || input.to_account_id === source.id) {
        throw new Error('Choose a different destination account for the transfer.');
      }
      const destination = await accountRepository.findById(input.to_account_id);
      if (!destination || destination.is_archived) throw new Error('Choose an active destination account.');
      if (destination.currency !== currency) {
        throw new Error('Transfers between different currencies are not supported.');
      }
    }
    const base = this.createBaseFields();
    const tx: Transaction = {
      ...base,
      account_id: input.account_id,
      to_account_id: input.type === 'transfer' ? input.to_account_id! : null,
      category_id: input.type === 'transfer' ? null : input.category_id ?? null,
      type: input.type,
      amount: input.amount,
      currency,
      occurred_at: input.occurred_at,
      description: (input.description ?? '').trim(),
      import_hash: input.import_hash ?? null,
      import_batch_id: input.import_batch_id ?? null,
    };

    await dbClient.execute(
      `INSERT INTO transactions (
        id, account_id, to_account_id, category_id, type, amount, currency,
        occurred_at, description, import_hash, import_batch_id,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        tx.id,
        tx.account_id,
        tx.to_account_id,
        tx.category_id,
        tx.type,
        tx.amount,
        tx.currency,
        tx.occurred_at,
        tx.description,
        tx.import_hash,
        tx.import_batch_id,
        tx.created_at,
        tx.updated_at,
        tx.deleted_at,
        tx.sync_status,
      ]
    );
    return tx;
  }

  async findFiltered(filter: TransactionFilter = {}): Promise<TransactionWithMeta[]> {
    const clauses: string[] = ['t.deleted_at IS NULL'];
    const params: unknown[] = [];
    let idx = 1;

    if (filter.month) {
      clauses.push(`substr(t.occurred_at, 1, 7) = $${idx++}`);
      params.push(filter.month);
    }
    if (filter.fromIso) {
      clauses.push(`t.occurred_at >= $${idx++}`);
      params.push(filter.fromIso);
    }
    if (filter.toIso) {
      clauses.push(`t.occurred_at <= $${idx++}`);
      params.push(filter.toIso);
    }
    if (filter.currency) {
      clauses.push(`t.currency = $${idx++}`);
      params.push(filter.currency);
    }
    if (filter.accountId) {
      clauses.push(`(t.account_id = $${idx} OR t.to_account_id = $${idx})`);
      params.push(filter.accountId);
      idx++;
    }
    if (filter.categoryId) {
      clauses.push(`t.category_id = $${idx++}`);
      params.push(filter.categoryId);
    }
    if (filter.type) {
      clauses.push(`t.type = $${idx++}`);
      params.push(filter.type);
    }
    if (filter.search && filter.search.trim()) {
      clauses.push(`lower(t.description) LIKE lower($${idx++})`);
      params.push(`%${filter.search.trim()}%`);
    }

    const limitSql = filter.limit === null ? '' : `LIMIT ${Number.isFinite(filter.limit) ? Math.max(1, Math.floor(filter.limit!)) : 500}`;

    return dbClient.select<TransactionWithMeta>(
      `SELECT
        t.*,
        a.name AS account_name,
        a2.name AS to_account_name,
        c.name AS category_name,
        c.color AS category_color,
        c.icon AS category_icon
       FROM transactions t
       LEFT JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts a2 ON a2.id = t.to_account_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY t.occurred_at DESC, t.created_at DESC
       ${limitSql}`,
      params
    );
  }

  async findExistingImportHashes(hashes: string[]): Promise<Set<string>> {
    const set = new Set<string>();
    if (hashes.length === 0) return set;

    const chunkSize = 200;
    for (let i = 0; i < hashes.length; i += chunkSize) {
      const chunk = hashes.slice(i, i + chunkSize);
      const placeholders = chunk.map((_, idx) => `$${idx + 1}`).join(', ');
      const rows = await dbClient.select<{ import_hash: string }>(
        `SELECT import_hash FROM transactions
         WHERE import_hash IN (${placeholders}) AND deleted_at IS NULL`,
        chunk
      );
      for (const r of rows) {
        if (r.import_hash) set.add(r.import_hash);
      }
    }
    return set;
  }
}

export const transactionRepository = new TransactionRepository();
