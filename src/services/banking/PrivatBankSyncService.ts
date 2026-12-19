import { format } from 'date-fns';
import { dbClient } from '../../db/client';
import { accountRepository } from '../../repositories/AccountRepository';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { ruleRepository } from '../../repositories/RuleRepository';
import { transactionRepository } from '../../repositories/TransactionRepository';
import { categorizationService } from '../CategorizationService';
import { SECRET_KEYS, secureSecretStore } from '../messaging/SecureSecretStore';
import { ExternalBankAccount } from './BankConnector';
import { SyncDaysOption } from './MonobankSyncService';
import { privatBankConnector } from './PrivatBankConnector';

const TOKEN_KEY = 'lifeos_privatbank_token';
const META_KEY = 'lifeos_privatbank_meta';
const CHUNK_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const VALID_SYNC_DAYS: SyncDaysOption[] = [7, 14, 30, 90, 180, 365, 730];

export interface PrivatBankStoredMeta {
  clientName: string;
  optionalIban: string;
  accounts: ExternalBankAccount[];
  selectedAccountIds: string[];
  syncDays: SyncDaysOption;
  lastSyncAt: string | null;
  hasStoredToken?: boolean;
}

export interface PrivatBankSyncProgress {
  running: boolean;
  accountName: string;
  currentChunk: number;
  totalChunks: number;
  currentRangeLabel: string;
  importedCount: number;
  skippedDuplicates: number;
}

export interface PrivatSyncRunOptions {
  days?: SyncDaysOption;
  signal?: AbortSignal;
  onProgress?: (p: PrivatBankSyncProgress) => void;
  onChunkSaved?: () => void;
}

export interface PrivatBankSyncResult {
  syncedAccounts: number;
  importedCount: number;
  skippedDuplicates: number;
  cancelled: boolean;
  message: string;
}

const DEFAULT_META: PrivatBankStoredMeta = {
  clientName: '',
  optionalIban: '',
  accounts: [],
  selectedAccountIds: [],
  syncDays: 30,
  lastSyncAt: null,
  hasStoredToken: false,
};

function readMeta(): PrivatBankStoredMeta {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return { ...DEFAULT_META };
    const parsed = JSON.parse(raw) as Partial<PrivatBankStoredMeta>;
    const syncDays: SyncDaysOption = VALID_SYNC_DAYS.includes(parsed.syncDays as SyncDaysOption)
      ? (parsed.syncDays as SyncDaysOption)
      : 30;
    return {
      clientName: parsed.clientName ?? '',
      optionalIban: parsed.optionalIban ?? '',
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      selectedAccountIds: Array.isArray(parsed.selectedAccountIds) ? parsed.selectedAccountIds : [],
      syncDays,
      lastSyncAt: parsed.lastSyncAt ?? null,
      hasStoredToken: Boolean(parsed.hasStoredToken),
    };
  } catch {
    return { ...DEFAULT_META };
  }
}

function writeMeta(meta: PrivatBankStoredMeta): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage failures
  }
}

function buildDateChunks(days: number, nowMs: number): { fromMs: number; toMs: number; label: string }[] {
  const startLimit = nowMs - days * MS_PER_DAY;
  const chunkSpan = CHUNK_DAYS * MS_PER_DAY;
  const chunks: { fromMs: number; toMs: number; label: string }[] = [];
  let cursorTo = nowMs;
  while (cursorTo > startLimit) {
    const cursorFrom = Math.max(startLimit, cursorTo - chunkSpan);
    const label = `${format(new Date(cursorFrom), 'dd.MM.yy')} – ${format(new Date(cursorTo), 'dd.MM.yy')}`;
    chunks.push({ fromMs: cursorFrom, toMs: cursorTo, label });
    cursorTo = cursorFrom;
  }
  return chunks;
}

class PrivatBankSyncService {
  private isSyncing = false;

  isBusy(): boolean {
    return this.isSyncing;
  }

  private hasLegacyOrVaultFlag(meta: PrivatBankStoredMeta): boolean {
    if (meta.hasStoredToken) return true;
    try {
      return Boolean(localStorage.getItem(TOKEN_KEY)?.trim());
    } catch {
      return false;
    }
  }

  async migrateLegacyToken(): Promise<boolean> {
    try {
      const legacy = localStorage.getItem(TOKEN_KEY);
      if (legacy && legacy.trim()) {
        await secureSecretStore.set(SECRET_KEYS.privatbankToken, legacy.trim());
        localStorage.removeItem(TOKEN_KEY);
      }
    } catch {
      // ignore storage failures
    }
    const st = await secureSecretStore.status([SECRET_KEYS.privatbankToken]);
    const hasToken = Boolean(st[SECRET_KEYS.privatbankToken]);
    const meta = readMeta();
    if (Boolean(meta.hasStoredToken) !== hasToken) {
      writeMeta({ ...meta, hasStoredToken: hasToken });
    }
    return hasToken;
  }

  getToken(): string {
    // Secrets live strictly inside Windows DPAPI vault and are never exposed back to JS/DOM.
    return '';
  }

  getState(): {
    connected: boolean;
    token: string;
    meta: PrivatBankStoredMeta;
  } {
    const meta = readMeta();
    return {
      connected: this.hasLegacyOrVaultFlag(meta) && meta.accounts.length > 0,
      token: '',
      meta,
    };
  }

  setSelectedAccountIds(ids: string[]): PrivatBankStoredMeta {
    const meta = readMeta();
    const next: PrivatBankStoredMeta = { ...meta, selectedAccountIds: ids };
    writeMeta(next);
    return next;
  }

  setSyncDays(syncDays: SyncDaysOption): PrivatBankStoredMeta {
    const meta = readMeta();
    const next: PrivatBankStoredMeta = { ...meta, syncDays };
    writeMeta(next);
    return next;
  }

  disconnect(): void {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(META_KEY);
    } catch {
      // ignore storage failures
    }
    void secureSecretStore.delete(SECRET_KEYS.privatbankToken).catch(() => {});
  }

  async saveTokenAndConnect(token: string, optionalIban = ''): Promise<PrivatBankStoredMeta> {
    if (this.isSyncing) {
      throw new Error('Синхронизация PrivatBank уже выполняется. Подождите завершения.');
    }
    const trimmed = token.trim();
    if (!trimmed) {
      throw new Error('Введите токен PrivatBank API.');
    }

    const cleanIban = optionalIban.trim().toUpperCase();
    this.isSyncing = true;
    try {
      const prevMeta = readMeta();
      const info = await privatBankConnector.fetchClientAccounts(trimmed, cleanIban);
      const validIds = new Set(info.accounts.map((a) => a.externalId));
      const preserved = prevMeta.selectedAccountIds.filter((id) => validIds.has(id));
      const selectedAccountIds =
        preserved.length > 0 ? preserved : info.accounts.map((a) => a.externalId);

      const next: PrivatBankStoredMeta = {
        clientName: info.clientName,
        optionalIban: cleanIban,
        accounts: info.accounts,
        selectedAccountIds,
        syncDays: prevMeta.syncDays,
        lastSyncAt: prevMeta.lastSyncAt,
        hasStoredToken: true,
      };

      await secureSecretStore.set(SECRET_KEYS.privatbankToken, trimmed);
      try {
        localStorage.removeItem(TOKEN_KEY);
      } catch {
        // ignore storage failures
      }
      writeMeta(next);
      return next;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('AUTH_ERROR')) {
        throw new Error('Токен PrivatBank отклонён (401/403). Проверьте токен в Privat24 / Автоклієнт.');
      }
      throw err;
    } finally {
      this.isSyncing = false;
    }
  }

  async syncAccount(iban: string, options: PrivatSyncRunOptions = {}): Promise<PrivatBankSyncResult> {
    return this.runSync([iban], options);
  }

  async syncSelectedAccounts(options: PrivatSyncRunOptions = {}): Promise<PrivatBankSyncResult> {
    const { meta } = this.getState();
    const targetIds =
      meta.selectedAccountIds.length > 0
        ? meta.selectedAccountIds
        : meta.accounts.slice(0, 1).map((a) => a.externalId);
    return this.runSync(targetIds, options);
  }

  private async runSync(targetIds: string[], options: PrivatSyncRunOptions): Promise<PrivatBankSyncResult> {
    if (this.isSyncing) {
      return {
        syncedAccounts: 0,
        importedCount: 0,
        skippedDuplicates: 0,
        cancelled: false,
        message: 'PrivatBank: синхронизация уже выполняется.',
      };
    }
    this.isSyncing = true;
    try {
      return await this.runSyncLocked(targetIds, options);
    } finally {
      this.isSyncing = false;
    }
  }

  private async runSyncLocked(
    targetIds: string[],
    options: PrivatSyncRunOptions
  ): Promise<PrivatBankSyncResult> {
    const { days: daysOverride, signal, onProgress, onChunkSaved } = options;
    const hasToken = await this.migrateLegacyToken();
    let meta = readMeta();

    if (!hasToken) {
      throw new Error('PrivatBank не подключён. Укажите токен в Настройках.');
    }
    if (targetIds.length === 0) {
      throw new Error('Выберите хотя бы один счёт PrivatBank.');
    }

    try {
      const fresh = await privatBankConnector.fetchClientAccounts(undefined, meta.optionalIban);
      if (fresh.accounts.length > 0) {
        meta = { ...meta, clientName: fresh.clientName, accounts: fresh.accounts };
        writeMeta(meta);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('AUTH_ERROR')) {
        throw new Error('Токен PrivatBank отклонён (401/403).');
      }
      if (meta.accounts.length === 0) throw err;
    }

    const days = daysOverride ?? meta.syncDays;
    const dateChunks = buildDateChunks(days, Date.now());
    const activeAccounts = targetIds
      .map((id) => meta.accounts.find((a) => a.externalId === id))
      .filter((a): a is ExternalBankAccount => Boolean(a));

    const totalChunks = activeAccounts.length * dateChunks.length;
    if (totalChunks === 0) {
      throw new Error('Выбранные счета PrivatBank не найдены.');
    }

    const [activeRules, activeCategories] = await Promise.all([
      ruleRepository.findAllOrdered(),
      categoryRepository.findAllActive('name ASC'),
    ]);

    const syncedSet = new Set<string>();
    let importedCount = 0;
    let skippedDuplicates = 0;
    let cancelled = false;
    let currentChunk = 0;

    for (const pbAcc of activeAccounts) {
      if (signal?.aborted) {
        cancelled = true;
        break;
      }

      const connectorKey = `privatbank:${pbAcc.externalId}`;
      const localAcc = await dbClient.withWriteLock(async () => {
        const existing = await accountRepository.findByExternalConnectorId(connectorKey);
        if (existing) return existing;
        return accountRepository.create({
          name: pbAcc.name,
          type: 'bank_account',
          currency: pbAcc.currency,
          initial_balance: pbAcc.balance,
          color: '#16a34a',
          icon: 'landmark',
          external_connector_id: connectorKey,
        });
      });

      for (const chunk of dateChunks) {
        if (signal?.aborted) {
          cancelled = true;
          break;
        }
        currentChunk += 1;

        onProgress?.({
          running: true,
          accountName: pbAcc.name,
          currentChunk,
          totalChunks,
          currentRangeLabel: chunk.label,
          importedCount,
          skippedDuplicates,
        });

        const statement = await privatBankConnector.fetchTransactions(
          { providerId: 'privatbank' },
          pbAcc.externalId,
          new Date(chunk.fromMs).toISOString(),
          new Date(chunk.toMs).toISOString(),
          pbAcc.currency
        );

        await dbClient.withWriteLock(async () => {
          const hashes = statement.map((tx) => `privat:${pbAcc.externalId}:${tx.externalId}`);
          const existingHashes = await transactionRepository.findExistingImportHashes(hashes, true);

          for (const tx of statement) {
            const hash = `privat:${pbAcc.externalId}:${tx.externalId}`;
            if (existingHashes.has(hash)) {
              skippedDuplicates++;
              continue;
            }
            if (tx.amount <= 0) continue;

            const ruleCategoryId = categorizationService.matchCategory(tx.description, activeRules);
            const categoryId =
              ruleCategoryId && activeCategories.some((c) => c.id === ruleCategoryId && c.type === tx.type)
                ? ruleCategoryId
                : null;

            await transactionRepository.create({
              account_id: localAcc.id,
              category_id: categoryId,
              type: tx.type,
              amount: tx.amount,
              currency: pbAcc.currency,
              occurred_at: tx.occurredAt,
              description: tx.description,
              import_hash: hash,
              source: 'privatbank',
              category_source: categoryId ? 'rule' : null,
            });
            existingHashes.add(hash);
            importedCount++;
          }

          const netDelta = await accountRepository.getNetTransactionDelta(localAcc.id);
          const calibratedInitial = Number((pbAcc.balance - netDelta).toFixed(2));
          await accountRepository.update(localAcc.id, {
            name: pbAcc.name,
            currency: pbAcc.currency,
            initial_balance: calibratedInitial,
          });
        });

        syncedSet.add(pbAcc.externalId);
        meta = { ...meta, lastSyncAt: new Date().toISOString() };
        writeMeta(meta);
        onChunkSaved?.();

        if (currentChunk < totalChunks) {
          await new Promise((r) => window.setTimeout(r, 900));
        }
      }

      if (cancelled) break;
    }

    const syncedAccounts = syncedSet.size;
    const message = cancelled
      ? `PrivatBank: остановлено. Новых операций: ${importedCount}, дубликатов: ${skippedDuplicates}.`
      : `PrivatBank: счетов ${syncedAccounts}, новых операций ${importedCount}, дубликатов ${skippedDuplicates}.`;

    return {
      syncedAccounts,
      importedCount,
      skippedDuplicates,
      cancelled,
      message,
    };
  }
}

export const privatBankSyncService = new PrivatBankSyncService();
