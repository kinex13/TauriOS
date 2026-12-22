import { isTauriRuntime } from '../../db/client';
import { DriveBackupEntry, DriveSyncStatus, DriveSyncSummary, SyncStateRecord } from '../../types/sync';
import { googleDriveSyncAdapter } from './GoogleDriveSyncAdapter';

const PUSH_DEBOUNCE_MS = 30_000;
const PERIODIC_PULL_INTERVAL_MS = 5 * 60 * 1000;

export interface SyncOrchestratorSnapshot {
  status: DriveSyncStatus;
  lastSummary: DriveSyncSummary | null;
  lastError: string | null;
  lastSyncedAt: string | null;
  periodicPullActive: boolean;
}

export type SyncOrchestratorListener = (snapshot: SyncOrchestratorSnapshot) => void;

export class SyncOrchestrator {
  private generation = 0;
  private checking = false;
  private listeners = new Set<SyncOrchestratorListener>();
  private pushDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicPullTimer: ReturnType<typeof setInterval> | null = null;
  private activeSyncPromise: Promise<DriveSyncSummary> | null = null;

  private snapshot: SyncOrchestratorSnapshot = {
    status: 'idle',
    lastSummary: null,
    lastError: null,
    lastSyncedAt: null,
    periodicPullActive: false,
  };

  getSnapshot(): SyncOrchestratorSnapshot {
    return { ...this.snapshot };
  }

  subscribe(listener: SyncOrchestratorListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<SyncOrchestratorSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    const current = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(current);
      } catch {
        // Ignore subscriber errors so sync lifecycle is never disrupted.
      }
    }
  }

  async syncNow(options?: { forceBackup?: boolean }): Promise<DriveSyncSummary> {
    if (this.pushDebounceTimer) {
      clearTimeout(this.pushDebounceTimer);
      this.pushDebounceTimer = null;
    }

    if (this.activeSyncPromise) {
      return this.activeSyncPromise;
    }

    this.emit({ status: 'syncing', lastError: null });

    const run = (async (): Promise<DriveSyncSummary> => {
      try {
        const summary = await googleDriveSyncAdapter.syncAll(options);
        const hasErrors = summary.errors.length > 0;
        this.emit({
          status: hasErrors ? 'error' : 'synced',
          lastSummary: summary,
          lastError: hasErrors ? summary.errors.join(' | ') : null,
          lastSyncedAt: summary.syncedAt,
        });
        return summary;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.emit({
          status: 'error',
          lastError: msg,
        });
        throw err;
      } finally {
        this.activeSyncPromise = null;
      }
    })();

    this.activeSyncPromise = run;
    return run;
  }

  private async checkAndSync() {
    if (this.checking || this.activeSyncPromise) return;
    const generation = this.generation;
    this.checking = true;
    try {
      const status = await googleDriveSyncAdapter.checkOAuthStatus();
      if (generation === this.generation && status.connected && status.driveEnabled) await this.syncNow();
    } catch {
      if (generation === this.generation) this.emit({ status: 'error', lastError: 'drive.sync.failed' });
    } finally {
      this.checking = false;
    }
  }
  schedulePush(): void {
    if (!isTauriRuntime()) return;

    if (this.pushDebounceTimer) {
      clearTimeout(this.pushDebounceTimer);
    }

    this.pushDebounceTimer = setTimeout(() => {
      this.pushDebounceTimer = null;
      void this.checkAndSync();
    }, PUSH_DEBOUNCE_MS);
  }

  startPeriodicPull(): void {
    if (!isTauriRuntime() || this.periodicPullTimer) return;

    this.periodicPullTimer = setInterval(() => {
      if (this.activeSyncPromise) return;
      void this.checkAndSync();
    }, PERIODIC_PULL_INTERVAL_MS);

    this.emit({ periodicPullActive: true });
  }

  stopPeriodicPull(): void {
    this.generation++;
    if (this.pushDebounceTimer) {
      clearTimeout(this.pushDebounceTimer);
      this.pushDebounceTimer = null;
    }
    if (this.periodicPullTimer) {
      clearInterval(this.periodicPullTimer);
      this.periodicPullTimer = null;
      this.emit({ periodicPullActive: false });
    }
  }

  async createBackupNow(): Promise<DriveBackupEntry> {
    return googleDriveSyncAdapter.createBackup();
  }

  async listBackups(): Promise<DriveBackupEntry[]> {
    return googleDriveSyncAdapter.listBackups();
  }

  async restoreBackup(fileId: string, encrypted: boolean): Promise<string> {
    return googleDriveSyncAdapter.restoreBackup(fileId, encrypted);
  }

  async getSyncState(): Promise<SyncStateRecord | null> {
    if (!isTauriRuntime()) return null;
    return googleDriveSyncAdapter.getSyncState();
  }
}

export const syncOrchestrator = new SyncOrchestrator();
