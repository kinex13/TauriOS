import { dbClient } from '../db/client';
import { nowUtcIso } from '../types/common';
import {
  CategorySource,
  CreateTransactionInput,
  ImportBatch,
  Transaction,
  TransactionWithMeta,
  UpdateTransactionInput,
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
  /** Only expense/income rows that have no category yet. */
  uncategorized?: boolean;
  type?: 'income' | 'expense' | 'transfer';
  search?: string;
  limit?: number | null; // null reads the complete result for analytics
  offset?: number;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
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
      category_id: input.type === 'transfer' ? null : (input.category_id ?? null),
      type: input.type,
      amount: input.amount,
      currency,
      occurred_at: input.occurred_at,
      description: (input.description ?? '').trim(),
      import_hash: input.import_hash ?? null,
      import_batch_id: input.import_batch_id ?? null,
      source: input.source ?? 'manual',
      mcc: input.mcc ?? null,
      category_source:
        input.type === 'transfer' || !input.category_id ? null : (input.category_source ?? 'manual'),
    };

    await dbClient.execute(
      `INSERT INTO transactions (
        id, account_id, to_account_id, category_id, type, amount, currency,
        occurred_at, description, import_hash, import_batch_id,
        source, mcc, category_source,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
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
        tx.source,
        tx.mcc,
        tx.category_source,
        tx.created_at,
        tx.updated_at,
        tx.deleted_at,
        tx.sync_status,
      ]
    );
    return tx;
  }

  /**
   * Edits a transaction. Amount/date are writable only for manual entries — for bank/import rows
   * the bank statement stays the source of truth. Callers batching several writes must wrap them
   * in dbClient.withWriteLock themselves (the lock is not re-entrant).
   */
  async update(id: string, patch: UpdateTransactionInput): Promise<void> {
    const existing = await this.findById(id);
    if (!existing) throw new Error('Transaction not found.');
    const isManual = (existing.source ?? 'manual') === 'manual';

    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (patch.description !== undefined) {
      fields.push(`description = $${idx++}`);
      values.push(patch.description.trim());
    }

    if (patch.category_id !== undefined) {
      if (patch.category_id !== null) {
        if (existing.type === 'transfer') throw new Error('Transfers cannot have a category.');
        const rows = await dbClient.select<{ type: string }>(
          `SELECT type FROM categories WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
          [patch.category_id]
        );
        if (!rows[0]) throw new Error('Category not found.');
        if (rows[0].type !== existing.type) {
          throw new Error('Category type must match the transaction type.');
        }
      }
      fields.push(`category_id = $${idx++}`);
      values.push(patch.category_id);
      const source: CategorySource | null =
        patch.category_id === null ? null : (patch.category_source ?? 'manual');
      fields.push(`category_source = $${idx++}`);
      values.push(source);
    }

    if (patch.amount !== undefined) {
      if (!isManual) throw new Error('Imported transactions are read-only for amount.');
      if (!Number.isFinite(patch.amount) || patch.amount <= 0) {
        throw new Error('Transaction amount must be greater than zero.');
      }
      fields.push(`amount = $${idx++}`);
      values.push(patch.amount);
    }

    if (patch.occurred_at !== undefined) {
      if (!isManual) throw new Error('Imported transactions are read-only for date.');
      fields.push(`occurred_at = $${idx++}`);
      values.push(patch.occurred_at);
    }

    if (fields.length === 0) return;

    fields.push(`updated_at = $${idx++}`);
    values.push(nowUtcIso());
    fields.push(`sync_status = $${idx++}`);
    values.push('pending');
    values.push(id);

    await dbClient.execute(
      `UPDATE transactions SET ${fields.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL`,
      values
    );
  }

  /** Sets one category on many transactions of the matching type (transfers are skipped). */
  // One statement gives the whole batch SQLite rollback semantics even with pooled connections.
  async applyRuleAssignments(assignments: { id: string; category: string }[]) {
    if (!assignments.length) return 0;
    const result = await dbClient.execute(
      `WITH matches AS (
 SELECT json_extract(value,'$.id') id,json_extract(value,'$.category') category FROM json_each($1))
 UPDATE transactions AS tx SET category_id=m.category, category_source='rule',updated_at=$2,sync_status='pending'
 FROM matches m JOIN categories c ON c.id=m.category AND c.deleted_at IS NULL
 WHERE tx.id=m.id AND tx.deleted_at IS NULL AND tx.type=c.type AND tx.type!='transfer'
 AND tx.category_id IS NULL AND coalesce(tx.category_source,'')!='manual'`,
      [JSON.stringify(assignments), nowUtcIso()]
    );
    return result.rowsAffected;
  }
  async bulkSetCategory(
    ids: string[],
    categoryId: string | null,
    source: CategorySource = 'manual'
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const now = nowUtcIso();
    const chunkSize = 200;
    let affected = 0;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const placeholders = chunk.map((_, n) => `$${n + 4}`).join(', ');
      const typeGuard = categoryId === null ? '' : `AND type = (SELECT type FROM categories WHERE id = $1)`;
      const res = await dbClient.execute(
        `UPDATE transactions
         SET category_id = $1, category_source = $2, updated_at = $3, sync_status = 'pending'
         WHERE id IN (${placeholders}) AND deleted_at IS NULL AND type != 'transfer' ${typeGuard}`,
        [categoryId, categoryId === null ? null : source, now, ...chunk]
      );
      affected += res.rowsAffected;
    }
    return affected;
  }

  /** Ids of uncategorized transactions whose description contains the keyword (case-insensitive). */
  async findSimilarUncategorizedIds(
    keyword: string,
    type: 'income' | 'expense',
    excludeId?: string
  ): Promise<string[]> {
    const kw = keyword.trim();
    if (kw.length < 2) return [];
    const params: unknown[] = [`%${escapeLike(kw)}%`, type];
    let extra = '';
    if (excludeId) {
      params.push(excludeId);
      extra = 'AND id != $3';
    }
    const rows = await dbClient.select<{ id: string }>(
      `SELECT id FROM transactions
       WHERE deleted_at IS NULL AND category_id IS NULL AND type = $2
         AND lower(description) LIKE lower($1) ESCAPE '\\' ${extra}`,
      params
    );
    return rows.map((r) => r.id);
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
    if (filter.uncategorized) {
      clauses.push(`t.category_id IS NULL AND t.type != 'transfer'`);
    }
    if (filter.type) {
      clauses.push(`t.type = $${idx++}`);
      params.push(filter.type);
    }
    if (filter.search && filter.search.trim()) {
      clauses.push(`lower(t.description) LIKE lower($${idx++}) ESCAPE '\\'`);
      params.push(`%${escapeLike(filter.search.trim())}%`);
    }

    const limitSql =
      filter.limit === null
        ? ''
        : `LIMIT ${Number.isFinite(filter.limit) ? Math.max(1, Math.floor(filter.limit!)) : 500}${
            filter.offset && filter.offset > 0 ? ` OFFSET ${Math.floor(filter.offset)}` : ''
          }`;

    return dbClient.select<TransactionWithMeta>(
      `SELECT
        t.*,
        a.name AS account_name,
        a2.name AS to_account_name,
        c.name AS category_name,
        c.color AS category_color,
        c.icon AS category_icon,
        EXISTS(
          SELECT 1 FROM notes n WHERE n.linked_transaction_id = t.id AND n.deleted_at IS NULL
        ) AS has_note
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

  /**
   * Existing import hashes. Bank syncs pass includeDeleted=true so a transaction the user deleted
   * is never silently re-imported on the next sync (soft-deleted rows act as tombstones).
   */
  async findExistingImportHashes(hashes: string[], includeDeleted = false): Promise<Set<string>> {
    const set = new Set<string>();
    if (hashes.length === 0) return set;

    const chunkSize = 200;
    for (let i = 0; i < hashes.length; i += chunkSize) {
      const chunk = hashes.slice(i, i + chunkSize);
      const placeholders = chunk.map((_, idx) => `$${idx + 1}`).join(', ');
      const rows = await dbClient.select<{ import_hash: string }>(
        `SELECT import_hash FROM transactions
         WHERE import_hash IN (${placeholders}) ${includeDeleted ? '' : 'AND deleted_at IS NULL'}`,
        chunk
      );
      for (const r of rows) {
        if (r.import_hash) set.add(r.import_hash);
      }
    }
    return set;
  }

  async countUncategorized(): Promise<number> {
    const rows = await dbClient.select<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM transactions
       WHERE deleted_at IS NULL AND category_id IS NULL AND type != 'transfer'`
    );
    return rows[0]?.cnt ?? 0;
  }

  async findByIdWithMeta(id: string): Promise<TransactionWithMeta | null> {
    const rows = await dbClient.select<TransactionWithMeta>(
      `SELECT
        t.*,
        a.name AS account_name,
        a2.name AS to_account_name,
        c.name AS category_name,
        c.color AS category_color,
        c.icon AS category_icon,
        EXISTS(
          SELECT 1 FROM notes n WHERE n.linked_transaction_id = t.id AND n.deleted_at IS NULL
        ) AS has_note
       FROM transactions t
       LEFT JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts a2 ON a2.id = t.to_account_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.id = $1 AND t.deleted_at IS NULL
       LIMIT 1`,
      [id]
    );
    return rows[0] ?? null;
  }
}

export const transactionRepository = new TransactionRepository();
