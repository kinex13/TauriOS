import { BaseEntity } from './common';

export type AccountType = 'cash' | 'card' | 'bank_account';
export type CategoryType = 'income' | 'expense';
export type TransactionType = 'income' | 'expense' | 'transfer';
export type RuleMatchType = 'contains' | 'exact' | 'starts_with';

export interface Account extends BaseEntity {
  name: string;
  type: AccountType;
  currency: string;
  initial_balance: number;
  color: string;
  icon: string;
  is_archived: number;
  external_connector_id: string | null;
}

export interface AccountWithBalance extends Account {
  current_balance: number;
}

export interface Category extends BaseEntity {
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  monthly_limit: number | null;
}

export interface CategorizationRule extends BaseEntity {
  keyword: string;
  match_type: RuleMatchType;
  category_id: string;
  priority: number;
  is_active: number;
}

export interface ImportBatch extends BaseEntity {
  account_id: string;
  file_name: string;
  file_format: 'csv' | 'xlsx';
  total_rows: number;
  imported_rows: number;
  skipped_duplicates: number;
}

export type TransactionSource = 'manual' | 'monobank' | 'privatbank' | 'import';
export type CategorySource = 'manual' | 'rule' | 'mcc';

export interface Transaction extends BaseEntity {
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  type: TransactionType;
  amount: number;
  currency: string;
  occurred_at: string; // ISO UTC
  description: string;
  import_hash: string | null;
  import_batch_id: string | null;
  source: TransactionSource;
  mcc: number | null;
  category_source: CategorySource | null;
}

export interface TransactionWithMeta extends Transaction {
  account_name?: string;
  to_account_name?: string | null;
  category_name?: string | null;
  category_color?: string | null;
  category_icon?: string | null;
  /** 1 when an active note is linked to this transaction. */
  has_note?: number;
}

export interface CreateTransactionInput {
  account_id: string;
  to_account_id?: string | null;
  category_id?: string | null;
  type: TransactionType;
  amount: number;
  currency?: string;
  occurred_at: string;
  description?: string;
  import_hash?: string | null;
  import_batch_id?: string | null;
  source?: TransactionSource;
  mcc?: number | null;
  category_source?: CategorySource | null;
}

export interface UpdateTransactionInput {
  description?: string;
  category_id?: string | null;
  category_source?: CategorySource | null;
  /** Manual transactions only. */
  amount?: number;
  /** Manual transactions only. */
  occurred_at?: string;
}

export interface ColumnMapping {
  dateColumn: string;
  amountColumn: string;
  descriptionColumn: string;
  typeColumn?: string;
}

export interface ParsedStatementRow {
  rowIndex: number;
  occurredAt: string;
  amount: number;
  type: 'income' | 'expense';
  description: string;
  categoryId: string | null;
  importHash: string;
  isDuplicate: boolean;
  rawError?: string;
}
