import { dbClient } from '../db/client';
import { nowUtcIso } from '../types/common';
import { Account, AccountType, AccountWithBalance } from '../types/finance';
import { BaseRepository } from './BaseRepository';

export interface CreateAccountInput {
  name: string;
  type: AccountType;
  currency?: string;
  initial_balance?: number;
  color?: string;
  icon?: string;
  external_connector_id?: string | null;
}

class AccountRepository extends BaseRepository<Account> {
  constructor() {
    super('accounts');
  }

  async create(input: CreateAccountInput): Promise<Account> {
    const base = this.createBaseFields();
    const account: Account = {
      ...base,
      name: input.name.trim(),
      type: input.type,
      currency: input.currency ?? 'UAH',
      initial_balance: input.initial_balance ?? 0,
      color: input.color ?? '#3b82f6',
      icon: input.icon ?? 'wallet',
      is_archived: 0,
      external_connector_id: input.external_connector_id ?? null,
    };

    await dbClient.execute(
      `INSERT INTO accounts (
        id, name, type, currency, initial_balance, color, icon, is_archived, external_connector_id,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        account.id,
        account.name,
        account.type,
        account.currency,
        account.initial_balance,
        account.color,
        account.icon,
        account.is_archived,
        account.external_connector_id,
        account.created_at,
        account.updated_at,
        account.deleted_at,
        account.sync_status,
      ]
    );
    return account;
  }

  async update(id: string, patch: Partial<CreateAccountInput>): Promise<void> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (patch.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(patch.name.trim());
    }
    if (patch.type !== undefined) {
      fields.push(`type = $${idx++}`);
      values.push(patch.type);
    }
    if (patch.currency !== undefined) {
      fields.push(`currency = $${idx++}`);
      values.push(patch.currency);
    }
    if (patch.initial_balance !== undefined) {
      fields.push(`initial_balance = $${idx++}`);
      values.push(patch.initial_balance);
    }
    if (patch.color !== undefined) {
      fields.push(`color = $${idx++}`);
      values.push(patch.color);
    }
    if (patch.external_connector_id !== undefined) {
      fields.push(`external_connector_id = $${idx++}`);
      values.push(patch.external_connector_id);
    }
    if (fields.length === 0) return;

    fields.push(`updated_at = $${idx++}`);
    values.push(nowUtcIso());
    fields.push(`sync_status = $${idx++}`);
    values.push('pending');
    values.push(id);

    await dbClient.execute(
      `UPDATE accounts SET ${fields.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL`,
      values
    );
  }

  async findAllWithBalances(): Promise<AccountWithBalance[]> {
    return dbClient.select<AccountWithBalance>(
      `SELECT
        a.*,
        a.initial_balance
          + COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.account_id = a.id AND t.type = 'income' AND t.deleted_at IS NULL), 0)
          - COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.account_id = a.id AND t.type = 'expense' AND t.deleted_at IS NULL), 0)
          - COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.account_id = a.id AND t.type = 'transfer' AND t.deleted_at IS NULL), 0)
          + COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.to_account_id = a.id AND t.type = 'transfer' AND t.deleted_at IS NULL), 0)
          AS current_balance
       FROM accounts a
       WHERE a.deleted_at IS NULL AND a.is_archived = 0
       ORDER BY a.created_at ASC`
    );
  }

  async findByExternalConnectorId(externalConnectorId: string): Promise<Account | null> {
    const rows = await dbClient.select<Account>(
      `SELECT * FROM accounts WHERE external_connector_id = $1 AND deleted_at IS NULL LIMIT 1`,
      [externalConnectorId]
    );
    return rows[0] ?? null;
  }

  async getNetTransactionDelta(accountId: string): Promise<number> {
    const rows = await dbClient.select<{ net_delta: number }>(
      `SELECT
        COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.account_id = $1 AND t.type = 'income' AND t.deleted_at IS NULL), 0)
        - COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.account_id = $1 AND t.type = 'expense' AND t.deleted_at IS NULL), 0)
        - COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.account_id = $1 AND t.type = 'transfer' AND t.deleted_at IS NULL), 0)
        + COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.to_account_id = $1 AND t.type = 'transfer' AND t.deleted_at IS NULL), 0)
        AS net_delta`,
      [accountId]
    );
    return rows[0]?.net_delta ?? 0;
  }

  async countTransactions(accountId: string): Promise<number> {
    const rows = await dbClient.select<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM transactions WHERE (account_id = $1 OR to_account_id = $1) AND deleted_at IS NULL`,
      [accountId]
    );
    return rows[0]?.cnt ?? 0;
  }

  async softDeleteWithTransactions(accountId: string): Promise<void> {
    const now = nowUtcIso();
    // import_hash is cleared so removing an account does not leave tombstones that would block
    // re-importing the same bank history after the account is connected again.
    await dbClient.execute(
      `UPDATE transactions
       SET deleted_at = $1, updated_at = $1, sync_status = 'pending', import_hash = NULL
       WHERE (account_id = $2 OR to_account_id = $2) AND deleted_at IS NULL`,
      [now, accountId]
    );
    await this.softDelete(accountId);
  }
}

export const accountRepository = new AccountRepository();
