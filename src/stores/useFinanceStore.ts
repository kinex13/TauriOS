import { create } from 'zustand';
import {
  MonobankSyncProgress,
  monobankSyncService,
  SyncDaysOption,
} from '../services/banking/MonobankSyncService';
import {
  PrivatBankSyncProgress,
  privatBankSyncService,
} from '../services/banking/PrivatBankSyncService';
import { useUIStore } from './useUIStore';

export interface MonobankContextState {
  connected: boolean;
  clientName: string | null;
  lastSyncAt: string | null;
  syncing: boolean;
  cooldownUntil: number;
  lastResultMsg: string | null;
  progress: MonobankSyncProgress | null;
}

export interface PrivatBankContextState {
  connected: boolean;
  clientName: string | null;
  lastSyncAt: string | null;
  syncing: boolean;
  lastResultMsg: string | null;
  progress: PrivatBankSyncProgress | null;
}

export interface FinanceStoreState {
  monobank: MonobankContextState;
  refreshMonobankState: () => void;
  cancelMonobankSync: () => void;
  triggerMonobankSync: (
    accountId?: string,
    daysOverride?: SyncDaysOption
  ) => Promise<{
    syncedAccounts: number;
    importedCount: number;
    skippedDuplicates: number;
    rateLimited: boolean;
    cancelled: boolean;
    message: string;
  } | null>;

  privatbank: PrivatBankContextState;
  refreshPrivatBankState: () => void;
  cancelPrivatBankSync: () => void;
  triggerPrivatBankSync: (
    iban?: string,
    daysOverride?: SyncDaysOption
  ) => Promise<{
    syncedAccounts: number;
    importedCount: number;
    skippedDuplicates: number;
    cancelled: boolean;
    message: string;
  } | null>;
}

let monoAbortController: AbortController | null = null;
let pbAbortController: AbortController | null = null;
let monoSyncingLock = false;
let pbSyncingLock = false;

function buildInitialMonobankState(): MonobankContextState {
  const st = monobankSyncService.getState();
  return {
    connected: st.connected,
    clientName: st.meta.clientName || null,
    lastSyncAt: st.meta.lastSyncAt,
    syncing: false,
    cooldownUntil: st.meta.cooldownUntil,
    lastResultMsg: null,
    progress: null,
  };
}

function buildInitialPrivatbankState(): PrivatBankContextState {
  const st = privatBankSyncService.getState();
  return {
    connected: st.connected,
    clientName: st.meta.clientName || null,
    lastSyncAt: st.meta.lastSyncAt,
    syncing: false,
    lastResultMsg: null,
    progress: null,
  };
}

export const useFinanceStore = create<FinanceStoreState>((set) => ({
  monobank: buildInitialMonobankState(),
  privatbank: buildInitialPrivatbankState(),

  refreshMonobankState: () => {
    const st = monobankSyncService.getState();
    set((prev) => ({
      monobank: {
        ...prev.monobank,
        connected: st.connected,
        clientName: st.meta.clientName || null,
        lastSyncAt: st.meta.lastSyncAt,
        cooldownUntil: st.meta.cooldownUntil,
      },
    }));
  },

  cancelMonobankSync: () => {
    monoAbortController?.abort();
  },

  triggerMonobankSync: async (accountId, daysOverride) => {
    if (monoSyncingLock || monobankSyncService.isBusy()) return null;
    monoSyncingLock = true;
    const controller = new AbortController();
    monoAbortController = controller;

    set((prev) => ({
      monobank: {
        ...prev.monobank,
        syncing: true,
        lastResultMsg: null,
        progress: null,
      },
    }));

    const bumpRevision = () => useUIStore.getState().bumpRevision();
    const runOptions = {
      days: daysOverride,
      signal: controller.signal,
      onProgress: (progress: MonobankSyncProgress) => {
        set((prev) => ({
          monobank: { ...prev.monobank, progress },
        }));
      },
      onChunkSaved: bumpRevision,
    };

    try {
      const result = accountId
        ? await monobankSyncService.syncAccount(accountId, runOptions)
        : await monobankSyncService.syncSelectedAccounts(runOptions);
      const st = monobankSyncService.getState();
      set({
        monobank: {
          connected: st.connected,
          clientName: st.meta.clientName || null,
          lastSyncAt: st.meta.lastSyncAt,
          syncing: false,
          cooldownUntil: result.cooldownUntil,
          lastResultMsg: result.message,
          progress: null,
        },
      });
      if (result.syncedAccounts > 0) {
        bumpRevision();
      }
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const st = monobankSyncService.getState();
      set({
        monobank: {
          connected: st.connected,
          clientName: st.meta.clientName || null,
          lastSyncAt: st.meta.lastSyncAt,
          syncing: false,
          cooldownUntil: st.meta.cooldownUntil,
          lastResultMsg: msg,
          progress: null,
        },
      });
      throw err;
    } finally {
      monoSyncingLock = false;
      if (monoAbortController === controller) {
        monoAbortController = null;
      }
    }
  },

  refreshPrivatBankState: () => {
    const st = privatBankSyncService.getState();
    set((prev) => ({
      privatbank: {
        ...prev.privatbank,
        connected: st.connected,
        clientName: st.meta.clientName || null,
        lastSyncAt: st.meta.lastSyncAt,
      },
    }));
  },

  cancelPrivatBankSync: () => {
    pbAbortController?.abort();
  },

  triggerPrivatBankSync: async (iban, daysOverride) => {
    if (pbSyncingLock || privatBankSyncService.isBusy()) return null;
    pbSyncingLock = true;
    const controller = new AbortController();
    pbAbortController = controller;

    set((prev) => ({
      privatbank: {
        ...prev.privatbank,
        syncing: true,
        lastResultMsg: null,
        progress: null,
      },
    }));

    const bumpRevision = () => useUIStore.getState().bumpRevision();
    const runOptions = {
      days: daysOverride,
      signal: controller.signal,
      onProgress: (progress: PrivatBankSyncProgress) => {
        set((prev) => ({
          privatbank: { ...prev.privatbank, progress },
        }));
      },
      onChunkSaved: bumpRevision,
    };

    try {
      const result = iban
        ? await privatBankSyncService.syncAccount(iban, runOptions)
        : await privatBankSyncService.syncSelectedAccounts(runOptions);
      const st = privatBankSyncService.getState();
      set({
        privatbank: {
          connected: st.connected,
          clientName: st.meta.clientName || null,
          lastSyncAt: st.meta.lastSyncAt,
          syncing: false,
          lastResultMsg: result.message,
          progress: null,
        },
      });
      if (result.syncedAccounts > 0) {
        bumpRevision();
      }
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const st = privatBankSyncService.getState();
      set({
        privatbank: {
          connected: st.connected,
          clientName: st.meta.clientName || null,
          lastSyncAt: st.meta.lastSyncAt,
          syncing: false,
          lastResultMsg: msg,
          progress: null,
        },
      });
      throw err;
    } finally {
      pbSyncingLock = false;
      if (pbAbortController === controller) {
        pbAbortController = null;
      }
    }
  },
}));
