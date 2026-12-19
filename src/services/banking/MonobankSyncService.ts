import { format } from 'date-fns';
import { dbClient, isTauriRuntime } from '../../db/client';
import { accountRepository } from '../../repositories/AccountRepository';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { ruleRepository } from '../../repositories/RuleRepository';
import { settingsRepository } from '../../repositories/SettingsRepository';
import { transactionRepository } from '../../repositories/TransactionRepository';
import { Category } from '../../types/finance';
import { categorizationService } from '../CategorizationService';
import { SECRET_KEYS, secureSecretStore } from '../messaging/SecureSecretStore';
import { ExternalBankAccount } from './BankConnector';
import { monobankConnector } from './MonobankConnector';

const TOKEN_KEY = 'lifeos_monobank_token';
const META_KEY = 'lifeos_monobank_meta';
const SQLITE_LAST_SYNC_KEY = 'monobank_last_synced_at';
const COOLDOWN_MS = 61_000;
const CHUNK_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type SyncDaysOption = 7 | 14 | 30 | 90 | 180 | 365 | 730;
const VALID_SYNC_DAYS: SyncDaysOption[] = [7, 14, 30, 90, 180, 365, 730];

export interface MonobankStoredMeta {
  clientName: string;
  accounts: ExternalBankAccount[];
  selectedAccountIds: string[];
  syncDays: SyncDaysOption;
  lastSyncAt: string | null;
  cooldownUntil: number;
  hasStoredToken?: boolean;
}

export interface MonobankSyncProgress {
  running: boolean;
  accountName: string;
  currentChunk: number;
  totalChunks: number;
  currentRangeLabel: string;
  importedCount: number;
  skippedDuplicates: number;
  nextChunkAt: number;
}

export interface SyncRunOptions {
  days?: SyncDaysOption;
  signal?: AbortSignal;
  onProgress?: (p: MonobankSyncProgress) => void;
  onChunkSaved?: () => void;
}

export interface MonobankSyncResult {
  syncedAccounts: number;
  importedCount: number;
  skippedDuplicates: number;
  rateLimited: boolean;
  cancelled: boolean;
  cooldownUntil: number;
  message: string;
}

const DEFAULT_META: MonobankStoredMeta = {
  clientName: '',
  accounts: [],
  selectedAccountIds: [],
  syncDays: 30,
  lastSyncAt: null,
  cooldownUntil: 0,
  hasStoredToken: false,
};

function computePersistentCooldown(lastSyncAt: string | null, storedCooldown: number): number {
  const syncTs =
    lastSyncAt && !Number.isNaN(Date.parse(lastSyncAt))
      ? Date.parse(lastSyncAt) + COOLDOWN_MS
      : 0;
  return Math.max(storedCooldown, syncTs);
}

function readMeta(): MonobankStoredMeta {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return { ...DEFAULT_META };
    const parsed = JSON.parse(raw) as Partial<MonobankStoredMeta>;
    const syncDays: SyncDaysOption = VALID_SYNC_DAYS.includes(parsed.syncDays as SyncDaysOption)
      ? (parsed.syncDays as SyncDaysOption)
      : 30;
    const lastSyncAt = parsed.lastSyncAt ?? null;
    const rawCooldown = typeof parsed.cooldownUntil === 'number' ? parsed.cooldownUntil : 0;
    return {
      clientName: parsed.clientName ?? '',
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      selectedAccountIds: Array.isArray(parsed.selectedAccountIds) ? parsed.selectedAccountIds : [],
      syncDays,
      lastSyncAt,
      // Enforce strict 60s cooldown on lastSyncAt even after app restart
      cooldownUntil: computePersistentCooldown(lastSyncAt, rawCooldown),
      hasStoredToken: Boolean(parsed.hasStoredToken),
    };
  } catch {
    return { ...DEFAULT_META };
  }
}

function writeMeta(meta: MonobankStoredMeta): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage failures
  }
}

async function waitWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  const target = Date.now() + ms;
  while (Date.now() < target) {
    if (signal?.aborted) return false;
    const step = Math.min(500, target - Date.now());
    await new Promise((resolve) => window.setTimeout(resolve, step));
  }
  return !signal?.aborted;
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

function matchCategoryByMcc(
  mcc: number | undefined,
  txType: 'income' | 'expense',
  categories: Category[]
): string | null {
  if (!mcc || txType !== 'expense') return null;

  let hints: string[] = [];
  if (mcc === 5411 || mcc === 5499 || mcc === 5422 || mcc === 5441 || mcc === 5451 || mcc === 5462) {
    hints = ['продукт', 'grocer', 'супермаркет', 'food'];
  } else if (mcc === 5812 || mcc === 5813 || mcc === 5814) {
    hints = ['кафе', 'ресторан', 'cafe', 'restaurant'];
  } else if (mcc === 4111 || mcc === 4121 || mcc === 4131 || mcc === 5541 || mcc === 5542 || mcc === 4789) {
    hints = ['транспорт', 'transport', 'taxi', 'такси'];
  } else if (mcc === 5912 || mcc === 8011 || mcc === 8021 || mcc === 8062 || mcc === 8099) {
    hints = ['здоров', 'health', 'аптек', 'pharm'];
  } else if (mcc === 4900 || mcc === 4814 || mcc === 4899 || mcc === 5968) {
    hints = ['подпис', 'коммунал', 'связ', 'housing', 'subscription', 'utilities'];
  }

  if (hints.length === 0) return null;
  const match = categories.find(
    (c) => c.type === txType && hints.some((h) => c.name.toLowerCase().includes(h))
  );
  return match?.id ?? null;
}

class MonobankSyncService {
  private isSyncing = false;

  isBusy(): boolean {
    return this.isSyncing;
  }

  async readSqliteLastSyncedAt(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    try {
      const value = await settingsRepository.get(SQLITE_LAST_SYNC_KEY);
      return value && !Number.isNaN(Date.parse(value)) ? value : null;
    } catch {
      return null;
    }
  }

  async writeSqliteLastSyncedAt(iso: string): Promise<void> {
    if (!isTauriRuntime()) return;
    try {
      await dbClient.withWriteLock(() => settingsRepository.set(SQLITE_LAST_SYNC_KEY, iso));
    } catch {
      // ignore sqlite write error
    }
  }

  async hydrateCooldownFromDb(): Promise<{ lastSyncAt: string | null; cooldownUntil: number }> {
    const meta = readMeta();
    const dbIso = await this.readSqliteLastSyncedAt();
    const metaTs = meta.lastSyncAt && !Number.isNaN(Date.parse(meta.lastSyncAt)) ? Date.parse(meta.lastSyncAt) : 0;
    const dbTs = dbIso ? Date.parse(dbIso) : 0;
    const bestLastSyncAt = dbTs > metaTs ? dbIso : meta.lastSyncAt;
    const cooldownUntil = computePersistentCooldown(bestLastSyncAt, meta.cooldownUntil);

    if (bestLastSyncAt !== meta.lastSyncAt || cooldownUntil !== meta.cooldownUntil) {
      writeMeta({
        ...meta,
        lastSyncAt: bestLastSyncAt,
        cooldownUntil,
      });
    }

    return { lastSyncAt: bestLastSyncAt, cooldownUntil };
  }

  async canSyncNow(): Promise<{ allowed: boolean; waitSec: number; cooldownUntil: number }> {
    const { cooldownUntil } = await this.hydrateCooldownFromDb();
    const now = Date.now();
    if (now < cooldownUntil) {
      return {
        allowed: false,
        waitSec: Math.max(1, Math.ceil((cooldownUntil - now) / 1000)),
        cooldownUntil,
      };
    }
    return { allowed: true, waitSec: 0, cooldownUntil };
  }

  private hasLegacyOrVaultFlag(meta: MonobankStoredMeta): boolean {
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
        await secureSecretStore.set(SECRET_KEYS.monobankToken, legacy.trim());
        localStorage.removeItem(TOKEN_KEY);
      }
    } catch {
      // ignore storage failures
    }
    const st = await secureSecretStore.status([SECRET_KEYS.monobankToken]);
    const hasToken = Boolean(st[SECRET_KEYS.monobankToken]);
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
    meta: MonobankStoredMeta;
  } {
    const meta = readMeta();
    return {
      connected: this.hasLegacyOrVaultFlag(meta) && meta.accounts.length > 0,
      token: '',
      meta,
    };
  }

  setSelectedAccountIds(ids: string[]): MonobankStoredMeta {
    const meta = readMeta();
    const next: MonobankStoredMeta = { ...meta, selectedAccountIds: ids };
    writeMeta(next);
    return next;
  }

  setSyncDays(syncDays: SyncDaysOption): MonobankStoredMeta {
    const meta = readMeta();
    const next: MonobankStoredMeta = { ...meta, syncDays };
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
    void secureSecretStore.delete(SECRET_KEYS.monobankToken).catch(() => {});
  }

  async saveTokenAndConnect(token: string): Promise<MonobankStoredMeta> {
    if (this.isSyncing) {
      throw new Error('Синхронизация Monobank уже выполняется. Подождите завершения.');
    }
    const trimmed = token.trim();
    if (!trimmed) {
      throw new Error('Введите токен Monobank (X-Token).');
    }

    this.isSyncing = true;
    try {
      const prevMeta = readMeta();
      if (Date.now() < prevMeta.cooldownUntil) {
        const secLeft = Math.max(1, Math.ceil((prevMeta.cooldownUntil - Date.now()) / 1000));
        throw new Error(`Лимит Monobank (1 запрос/мин). Подождите ${secLeft} сек.`);
      }
      const info = await monobankConnector.fetchClientInfo(trimmed);
      const validIds = new Set(info.accounts.map((a) => a.externalId));
      const preservedSelection = prevMeta.selectedAccountIds.filter((id) => validIds.has(id));
      const firstUah = info.accounts.find((a) => a.currency === 'UAH') ?? info.accounts[0];
      const selectedAccountIds =
        preservedSelection.length > 0 ? preservedSelection : firstUah ? [firstUah.externalId] : [];

      const next: MonobankStoredMeta = {
        clientName: info.clientName,
        accounts: info.accounts,
        selectedAccountIds,
        syncDays: prevMeta.syncDays,
        lastSyncAt: prevMeta.lastSyncAt,
        cooldownUntil: Math.max(prevMeta.cooldownUntil, 0),
        hasStoredToken: true,
      };

      await secureSecretStore.set(SECRET_KEYS.monobankToken, trimmed);
      try {
        localStorage.removeItem(TOKEN_KEY);
      } catch {
        // ignore storage failures
      }
      writeMeta(next);
      return next;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('RATE_LIMIT:429')) {
        const meta = readMeta();
        const cooldownUntil = Date.now() + COOLDOWN_MS;
        writeMeta({ ...meta, cooldownUntil });
        throw new Error('Лимит Monobank: 1 запрос в 60 секунд. Повторите через минуту.');
      }
      if (msg.includes('AUTH_ERROR')) {
        throw new Error('Неверный токен Monobank (401/403). Проверьте X-Token на api.monobank.ua.');
      }
      throw err;
    } finally {
      this.isSyncing = false;
    }
  }

  async syncAccount(monoAccountId: string, options: SyncRunOptions = {}): Promise<MonobankSyncResult> {
    return this.runSync([monoAccountId], options);
  }

  async syncSelectedAccounts(options: SyncRunOptions = {}): Promise<MonobankSyncResult> {
    const { meta } = this.getState();
    const targetIds =
      meta.selectedAccountIds.length > 0
        ? meta.selectedAccountIds
        : meta.accounts.slice(0, 1).map((a) => a.externalId);
    return this.runSync(targetIds, options);
  }

  private async runSync(targetAccountIds: string[], options: SyncRunOptions): Promise<MonobankSyncResult> {
    if (this.isSyncing) {
      const meta = readMeta();
      return {
        syncedAccounts: 0,
        importedCount: 0,
        skippedDuplicates: 0,
        rateLimited: false,
        cancelled: false,
        cooldownUntil: meta.cooldownUntil,
        message: 'Синхронизация Monobank уже выполняется.',
      };
    }
    this.isSyncing = true;
    try {
      return await this.runSyncLocked(targetAccountIds, options);
    } finally {
      this.isSyncing = false;
    }
  }

  private async runSyncLocked(
    targetAccountIds: string[],
    options: SyncRunOptions
  ): Promise<MonobankSyncResult> {
    const { days: daysOverride, signal, onProgress, onChunkSaved } = options;
    const hasToken = await this.migrateLegacyToken();
    await this.hydrateCooldownFromDb();
    let meta = readMeta();

    if (!hasToken) {
      throw new Error('Monobank не подключён. Укажите X-Token в Настройках.');
    }
    if (Date.now() < meta.cooldownUntil) {
      const secLeft = Math.max(1, Math.ceil((meta.cooldownUntil - Date.now()) / 1000));
      return {
        syncedAccounts: 0,
        importedCount: 0,
        skippedDuplicates: 0,
        rateLimited: true,
        cancelled: false,
        cooldownUntil: meta.cooldownUntil,
        message: `Лимит Monobank (1 запрос/мин). Подождите ${secLeft} сек.`,
      };
    }
    if (targetAccountIds.length === 0) {
      throw new Error('Выберите хотя бы один счёт Monobank для синхронизации.');
    }

    // Refresh balances via client-info; fall back to cached accounts on 429
    try {
      const freshInfo = await monobankConnector.fetchClientInfo();
      meta = {
        ...meta,
        clientName: freshInfo.clientName,
        accounts: freshInfo.accounts,
      };
      writeMeta(meta);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('RATE_LIMIT:429')) {
        if (meta.accounts.length === 0) {
          const nowIso = new Date().toISOString();
          const cooldownUntil = Date.now() + COOLDOWN_MS;
          writeMeta({ ...meta, lastSyncAt: nowIso, cooldownUntil });
          await this.writeSqliteLastSyncedAt(nowIso);
          return {
            syncedAccounts: 0,
            importedCount: 0,
            skippedDuplicates: 0,
            rateLimited: true,
            cancelled: false,
            cooldownUntil,
            message: 'Лимит Monobank (429). Подождите ~60 сек до следующего запроса.',
          };
        }
      } else if (msg.includes('AUTH_ERROR')) {
        throw new Error('Токен Monobank отклонён (401/403). Обновите токен в Настройках.');
      } else {
        throw err;
      }
    }

    const days = daysOverride ?? meta.syncDays;
    const nowMs = Date.now();
    const dateChunks = buildDateChunks(days, nowMs);

    const activeAccounts = targetAccountIds
      .map((id) => meta.accounts.find((a) => a.externalId === id))
      .filter((a): a is ExternalBankAccount => Boolean(a));

    const totalChunks = activeAccounts.length * dateChunks.length;
    if (totalChunks === 0) {
      throw new Error('Выбранные счета Monobank не найдены.');
    }

    const [activeRules, activeCategories] = await Promise.all([
      ruleRepository.findAllOrdered(),
      categoryRepository.findAllActive('name ASC'),
    ]);

    const syncedAccountSet = new Set<string>();
    let importedCount = 0;
    let skippedDuplicates = 0;
    let rateLimited = false;
    let cancelled = false;
    let currentChunk = 0;

    for (const monoAcc of activeAccounts) {
      if (signal?.aborted) {
        cancelled = true;
        break;
      }

      const connectorKey = `monobank:${monoAcc.externalId}`;
      const localAcc = await dbClient.withWriteLock(async () => {
        const existing = await accountRepository.findByExternalConnectorId(connectorKey);
        if (existing) return existing;
        return accountRepository.create({
          name: monoAcc.name,
          type: 'card',
          currency: monoAcc.currency,
          initial_balance: monoAcc.balance,
          color: '#18181b',
          icon: 'credit-card',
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
          accountName: monoAcc.name,
          currentChunk,
          totalChunks,
          currentRangeLabel: chunk.label,
          importedCount,
          skippedDuplicates,
          nextChunkAt: 0,
        });

        let statement: Awaited<ReturnType<typeof monobankConnector.fetchTransactions>> | null = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            statement = await monobankConnector.fetchTransactions(
              { providerId: 'monobank' },
              monoAcc.externalId,
              new Date(chunk.fromMs).toISOString(),
              new Date(chunk.toMs).toISOString(),
              monoAcc.currency
            );
            break;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.includes('RATE_LIMIT:429') && attempt === 0) {
              const nextChunkAt = Date.now() + COOLDOWN_MS;
              onProgress?.({
                running: true,
                accountName: monoAcc.name,
                currentChunk,
                totalChunks,
                currentRangeLabel: chunk.label,
                importedCount,
                skippedDuplicates,
                nextChunkAt,
              });
              const ok = await waitWithAbort(COOLDOWN_MS, signal);
              if (!ok) {
                cancelled = true;
                break;
              }
              continue;
            }
            if (msg.includes('RATE_LIMIT:429')) {
              rateLimited = true;
              break;
            }
            if (msg.includes('AUTH_ERROR')) {
              throw new Error('Токен Monobank отклонён (401/403).');
            }
            throw err;
          }
        }

        if (cancelled || rateLimited || !statement) {
          break;
        }

        const syncedIso = new Date().toISOString();
        const chunkCooldownUntil = Date.now() + COOLDOWN_MS;
        await dbClient.withWriteLock(async () => {
          const hashes = statement.map((tx) => `mono:${monoAcc.externalId}:${tx.externalId}`);
          const existingHashes = await transactionRepository.findExistingImportHashes(hashes, true);

          for (const tx of statement) {
            const hash = `mono:${monoAcc.externalId}:${tx.externalId}`;
            if (existingHashes.has(hash)) {
              skippedDuplicates++;
              continue;
            }
            if (tx.amount <= 0) continue;

            const ruleCategoryId = categorizationService.matchCategory(tx.description, activeRules);
            const matchedRuleCategory =
              ruleCategoryId &&
              activeCategories.some((c) => c.id === ruleCategoryId && c.type === tx.type)
                ? ruleCategoryId
                : null;
            const categoryId = matchedRuleCategory ?? matchCategoryByMcc(tx.mcc, tx.type, activeCategories);

            await transactionRepository.create({
              account_id: localAcc.id,
              category_id: categoryId,
              type: tx.type,
              amount: tx.amount,
              currency: monoAcc.currency,
              occurred_at: tx.occurredAt,
              description: tx.description,
              import_hash: hash,
              source: 'monobank',
              mcc: tx.mcc ?? null,
              category_source: matchedRuleCategory ? 'rule' : categoryId ? 'mcc' : null,
            });
            existingHashes.add(hash);
            importedCount++;
          }

          // Recalibrate initial_balance after each chunk so live balance remains accurate
          const netDelta = await accountRepository.getNetTransactionDelta(localAcc.id);
          const calibratedInitial = Number((monoAcc.balance - netDelta).toFixed(2));
          await accountRepository.update(localAcc.id, {
            name: monoAcc.name,
            currency: monoAcc.currency,
            initial_balance: calibratedInitial,
          });
        });

        syncedAccountSet.add(monoAcc.externalId);
        meta = { ...meta, lastSyncAt: syncedIso, cooldownUntil: chunkCooldownUntil };
        writeMeta(meta);
        await this.writeSqliteLastSyncedAt(syncedIso);
        onChunkSaved?.();

        if (currentChunk < totalChunks) {
          const nextChunkAt = Date.now() + COOLDOWN_MS;
          onProgress?.({
            running: true,
            accountName: monoAcc.name,
            currentChunk,
            totalChunks,
            currentRangeLabel: chunk.label,
            importedCount,
            skippedDuplicates,
            nextChunkAt,
          });
          const ok = await waitWithAbort(COOLDOWN_MS, signal);
          if (!ok) {
            cancelled = true;
            break;
          }
        }
      }

      if (cancelled || rateLimited) break;
    }

    const cooldownUntil = Date.now() + COOLDOWN_MS;
    const latestMeta = readMeta();
    const finalIso = latestMeta.lastSyncAt ?? new Date().toISOString();
    writeMeta({ ...latestMeta, cooldownUntil });
    if (rateLimited || syncedAccountSet.size > 0) {
      await this.writeSqliteLastSyncedAt(finalIso);
    }

    const syncedAccounts = syncedAccountSet.size;
    let message: string;
    if (cancelled) {
      message = `Синхронизация остановлена. Импортировано новых операций: ${importedCount}, пропущено дубликатов: ${skippedDuplicates}.`;
    } else if (rateLimited) {
      message = `Частично загружено (лимит Monobank 429). Новых операций: ${importedCount}, счетов: ${syncedAccounts}.`;
    } else {
      message = `Синхронизация завершена: счетов ${syncedAccounts}, новых операций ${importedCount}, пропущено дубликатов ${skippedDuplicates}.`;
    }

    return {
      syncedAccounts,
      importedCount,
      skippedDuplicates,
      rateLimited,
      cancelled,
      cooldownUntil,
      message,
    };
  }
}

export const monobankSyncService = new MonobankSyncService();
