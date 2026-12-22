import { useEffect } from 'react';
import { isTauriRuntime } from '../../db/client';
import { customBanksService } from '../../services/banking/CustomBanksService';
import { monobankSyncService } from '../../services/banking/MonobankSyncService';
import { privatBankSyncService } from '../../services/banking/PrivatBankSyncService';
import { messengerSyncService } from '../../services/messaging/MessengerSyncService';
import { googleDriveSyncAdapter } from '../../services/sync/GoogleDriveSyncAdapter';
import { syncOrchestrator } from '../../services/sync/SyncOrchestrator';
import { useFinanceStore, useUIStore } from '../../stores';

// Module-level guards prevent React StrictMode double-mount from starting duplicate syncs.
let startupSyncDispatched = false;
let isAutoSyncing = false;

async function runStartupSync(): Promise<void> {
  if (isAutoSyncing) return;
  isAutoSyncing = true;

  const uiStore = useUIStore.getState();
  const financeStore = useFinanceStore.getState();

  try {
    // Migrate any legacy plain-text messenger tokens from localStorage to Rust DPAPI vault.
    if (typeof messengerSyncService.migrateLegacySecrets === 'function') {
      await messengerSyncService.migrateLegacySecrets().catch(() => {});
      useUIStore.getState().refreshMessengersState();
    }

    // Migrate any legacy plain-text bank tokens from localStorage to Rust DPAPI vault.
    await Promise.all([
      monobankSyncService.migrateLegacyToken(),
      privatBankSyncService.migrateLegacyToken(),
      customBanksService.migrateLegacyTokens(),
    ]).catch(() => {});
    financeStore.refreshMonobankState();
    financeStore.refreshPrivatBankState();

    // Hydrate Monobank cooldown from SQLite so the 60s limit holds across restarts.
    await financeStore.hydrateBankCooldowns().catch(() => {});

    const currentFinance = useFinanceStore.getState();
    const currentMessengers = useUIStore.getState().messengersState;
    const monoConnected = currentFinance.monobank.connected;
    const pbConnected = currentFinance.privatbank.connected;
    const messengerAutoSyncEnabled = currentMessengers.pollIntervalMin !== 0;
    const anyMessengerConnected =
      messengerAutoSyncEnabled &&
      Object.values(currentMessengers.channels).some(
        (ch) => ch.enabled && ('authStatus' in ch ? ch.authStatus === 'connected' : true)
      );

    let driveConnected = false;
    try {
      const oauthStatus = await googleDriveSyncAdapter.checkOAuthStatus();
      driveConnected = Boolean(oauthStatus.connected && oauthStatus.driveEnabled);
    } catch {
      driveConnected = false;
    }

    if (!monoConnected && !pbConnected && !anyMessengerConnected && !driveConnected) {
      uiStore.setGlobalSyncState({
        globalSyncStatus: 'idle',
        globalSyncError: null,
      });
      return;
    }

    uiStore.setGlobalSyncState({
      globalSyncStatus: 'syncing',
      globalSyncError: null,
    });

    const errors: string[] = [];
    let syncedAnything = false;

    // 1. Monobank (strict 60s SQLite cooldown guard)
    if (monoConnected) {
      try {
        const check = await monobankSyncService.canSyncNow();
        if (check.allowed) {
          const res = await useFinanceStore.getState().triggerMonobankSync();
          if (res && res.syncedAccounts > 0) {
            syncedAnything = true;
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`Monobank: ${msg}`);
        useFinanceStore.getState().setBankAutoSyncState({
          bankSyncStatus: 'error',
          bankSyncError: msg,
        });
      }
    }

    // 2. PrivatBank
    if (pbConnected) {
      try {
        const res = await useFinanceStore.getState().triggerPrivatBankSync();
        if (res && res.syncedAccounts > 0) {
          syncedAnything = true;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`PrivatBank: ${msg}`);
        useFinanceStore.getState().setBankAutoSyncState({
          bankSyncStatus: 'error',
          bankSyncError: msg,
        });
      }
    }

    // 3. Connected Messengers / Gmail
    if (anyMessengerConnected) {
      try {
        const msgRes = await useUIStore.getState().syncMessengers();
        if (msgRes.ok) {
          syncedAnything = true;
        } else if (msgRes.message) {
          // Record quietly in sync settings without interrupting the user
          errors.push(msgRes.message);
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    // 4. Google Drive incremental sync + 5-minute periodic pull
    if (driveConnected) {
      try {
        const driveRes = await syncOrchestrator.syncNow();
        syncedAnything = true;
        if (driveRes.errors.length > 0) {
          errors.push(`Google Drive: ${driveRes.errors.join(' · ')}`);
        }
      } catch (err) {
        errors.push(`Google Drive: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        syncOrchestrator.startPeriodicPull();
      }
    }

    const nowIso = new Date().toISOString();
    if (errors.length > 0) {
      useUIStore.getState().setGlobalSyncState({
        globalSyncStatus: 'error',
        globalSyncError: errors.join(' · '),
        lastGlobalSyncAt: syncedAnything ? nowIso : useUIStore.getState().lastGlobalSyncAt,
      });
    } else {
      useUIStore.getState().setGlobalSyncState({
        globalSyncStatus: syncedAnything ? 'success' : 'idle',
        globalSyncError: null,
        lastGlobalSyncAt: syncedAnything ? nowIso : useUIStore.getState().lastGlobalSyncAt,
      });
    }
  } finally {
    isAutoSyncing = false;
  }
}

/**
 * Non-blocking startup background auto-sync hook.
 * Must be mounted once after SQLite initialization completes.
 */
export function useAutoSync(dataReady: boolean): void {
  useEffect(() => {
    if (!dataReady || !isTauriRuntime()) return;
    if (startupSyncDispatched || isAutoSyncing) return;

    const timer = window.setTimeout(() => {
      if (startupSyncDispatched || isAutoSyncing) return;
      startupSyncDispatched = true;
      void runStartupSync();
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [dataReady]);
}
