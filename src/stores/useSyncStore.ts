import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { isTauriRuntime } from '../db/client';
import { messengerSyncService } from '../services/messaging/MessengerSyncService';
import { SECRET_KEYS, secureSecretStore } from '../services/messaging/SecureSecretStore';
import {
  DriveBackupEntry,
  DriveEncryptionStatus,
  DriveFileMetadata,
  DriveSyncStatus,
  DriveSyncSummary,
  GoogleOAuthStartResult,
  GoogleOAuthStatus,
} from '../types/sync';
import { useUIStore } from './useUIStore';

interface SyncOrchestratorModule {
  syncOrchestrator?: {
    syncNow: () => Promise<DriveSyncSummary>;
    createBackupNow?: () => Promise<DriveBackupEntry>;
    listBackups?: () => Promise<DriveBackupEntry[]>;
    restoreBackup?: (fileId: string, encrypted?: boolean) => Promise<string>;
  };
}

const syncOrchestratorModules = import.meta.glob<SyncOrchestratorModule>(
  '../services/sync/SyncOrchestrator.ts'
);

async function getSyncOrchestrator(): Promise<SyncOrchestratorModule['syncOrchestrator'] | null> {
  const loader = Object.values(syncOrchestratorModules)[0];
  if (!loader) return null;
  try {
    const mod = await loader();
    return mod.syncOrchestrator ?? null;
  } catch {
    return null;
  }
}

function dispatchSyncEvent(name: string, detail?: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  } catch {
    // ignore environments without CustomEvent support
  }
}

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return String(err);
}

function mapFileToBackupEntry(file: DriveFileMetadata): DriveBackupEntry {
  return {
    fileId: file.id,
    name: file.name,
    sizeBytes: Number.isFinite(file.size) ? file.size : 0,
    modifiedTime: file.modifiedTime,
    encrypted: file.name.endsWith('.enc'),
  };
}

function sortBackupsNewestFirst(entries: DriveBackupEntry[]): DriveBackupEntry[] {
  return [...entries].sort((a, b) => {
    const ta = Date.parse(a.modifiedTime);
    const tb = Date.parse(b.modifiedTime);
    if (Number.isNaN(ta) && Number.isNaN(tb)) return b.name.localeCompare(a.name);
    if (Number.isNaN(ta)) return 1;
    if (Number.isNaN(tb)) return -1;
    return tb - ta;
  });
}

function syncMessengerGmailState(status: GoogleOAuthStatus | null): void {
  const current = messengerSyncService.getState().channels.gmail;
  if (status?.connected && status.email) {
    messengerSyncService.updateChannelConfig('gmail', {
      enabled: true,
      authStatus: 'connected',
      email: status.email,
      accountLabel: status.email,
      lastError: null,
    });
    useUIStore.getState().refreshMessengersState();
  } else if (status && !status.connected && current.authStatus === 'connected') {
    messengerSyncService.updateChannelConfig('gmail', {
      enabled: false,
      authStatus: 'disconnected',
      email: '',
      accountLabel: null,
      lastError: null,
    });
    useUIStore.getState().refreshMessengersState();
  }
}

export interface SyncStoreState {
  googleAccount: GoogleOAuthStatus | null;
  encryption: DriveEncryptionStatus;
  status: DriveSyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  lastSummary: DriveSyncSummary | null;
  backups: DriveBackupEntry[];

  connectingGoogle: boolean;
  loadingStatus: boolean;
  loadingBackups: boolean;
  backupBusy: boolean;
  restoringFileId: string | null;
  encryptionBusy: boolean;

  hydrate: () => Promise<void>;
  refreshGoogleAccount: () => Promise<GoogleOAuthStatus | null>;
  connectGoogle: (clientId: string, clientSecret?: string | null) => Promise<GoogleOAuthStartResult>;
  cancelGoogleConnect: () => Promise<void>;
  disconnectGoogle: () => Promise<void>;

  refreshEncryptionStatus: () => Promise<DriveEncryptionStatus>;
  setEncryptionPassphrase: (passphrase: string, enabled: boolean) => Promise<DriveEncryptionStatus>;
  disableEncryption: () => Promise<DriveEncryptionStatus>;

  listBackups: () => Promise<DriveBackupEntry[]>;
  createBackupNow: () => Promise<DriveBackupEntry | null>;
  restoreBackup: (fileId: string, encrypted?: boolean) => Promise<string>;
  syncNow: () => Promise<DriveSyncSummary | null>;

  setStatus: (status: DriveSyncStatus, lastError?: string | null) => void;
  setLastSyncedAt: (iso: string | null) => void;
  clearError: () => void;
}

const DEFAULT_ENCRYPTION: DriveEncryptionStatus = {
  enabled: false,
  hasKeyStored: false,
};

const DISCONNECTED_ACCOUNT: GoogleOAuthStatus = {
  connected: false,
  email: null,
  scopes: [],
  expiresAt: null,
  driveEnabled: false,
  gmailEnabled: false,
};

export const useSyncStore = create<SyncStoreState>((set, get) => ({
  googleAccount: null,
  encryption: DEFAULT_ENCRYPTION,
  status: 'idle',
  lastSyncedAt: null,
  lastError: null,
  lastSummary: null,
  backups: [],

  connectingGoogle: false,
  loadingStatus: false,
  loadingBackups: false,
  backupBusy: false,
  restoringFileId: null,
  encryptionBusy: false,

  hydrate: async () => {
    set({ loadingStatus: true });
    try {
      const [account] = await Promise.all([
        get().refreshGoogleAccount(),
        get().refreshEncryptionStatus(),
      ]);
      if (account?.connected) {
        await get().listBackups();
      } else {
        set({ backups: [] });
      }
    } finally {
      set({ loadingStatus: false });
    }
  },

  refreshGoogleAccount: async () => {
    if (!isTauriRuntime()) {
      const current = get().googleAccount ?? DISCONNECTED_ACCOUNT;
      set({ googleAccount: current });
      return current;
    }
    try {
      const status = await invoke<GoogleOAuthStatus>('google_oauth_status');
      set({ googleAccount: status });
      syncMessengerGmailState(status);
      return status;
    } catch (err) {
      set({ lastError: formatError(err) });
      return get().googleAccount;
    }
  },

  connectGoogle: async (clientId, clientSecret) => {
    const cleanId = clientId.trim();
    if (!cleanId) {
      throw new Error('Enter your Google Desktop OAuth Client ID first.');
    }
    if (!isTauriRuntime()) {
      throw new Error('Google OAuth sign-in requires the Tauri Desktop app.');
    }

    await messengerSyncService.saveGmailOAuthAppConfig(
      cleanId,
      clientSecret !== undefined && clientSecret !== null && clientSecret.trim()
        ? clientSecret.trim()
        : undefined
    );

    const effectiveSecret =
      (clientSecret && clientSecret.trim()) ||
      (await secureSecretStore.get(SECRET_KEYS.gmailClientSecret)) ||
      null;

    set({ connectingGoogle: true, lastError: null });
    messengerSyncService.updateChannelConfig('gmail', {
      authStatus: 'connecting',
      lastError: null,
    });
    useUIStore.getState().refreshMessengersState();

    try {
      const result = await invoke<GoogleOAuthStartResult>('google_oauth_start', {
        clientId: cleanId,
        clientSecret: effectiveSecret,
      });

      const refreshed = await get().refreshGoogleAccount();
      const accountStatus: GoogleOAuthStatus = refreshed ?? {
        connected: true,
        email: result.email,
        scopes: result.scopes,
        expiresAt: result.expiresAt,
        driveEnabled: result.scopes.some((s) => s.includes('drive')),
        gmailEnabled: result.scopes.some((s) => s.includes('gmail')),
      };

      set({
        googleAccount: accountStatus,
        connectingGoogle: false,
        lastError: null,
      });

      messengerSyncService.updateChannelConfig('gmail', {
        enabled: true,
        authStatus: 'connected',
        email: result.email,
        accountLabel: result.email,
        lastError: null,
      });
      useUIStore.getState().refreshMessengersState();

      await Promise.all([get().refreshEncryptionStatus(), get().listBackups()]);
      dispatchSyncEvent('taurios:google-connected', result);
      return result;
    } catch (err) {
      const message = formatError(err);
      const cancelled = message.toLowerCase().includes('cancel');
      set({
        connectingGoogle: false,
        lastError: cancelled ? null : message,
      });
      messengerSyncService.updateChannelConfig('gmail', {
        enabled: false,
        authStatus: cancelled ? 'disconnected' : 'error',
        lastError: cancelled ? null : message,
      });
      useUIStore.getState().refreshMessengersState();
      throw err;
    }
  },

  cancelGoogleConnect: async () => {
    if (isTauriRuntime()) {
      await invoke('google_oauth_cancel').catch(() => {});
    }
    set({ connectingGoogle: false });
    messengerSyncService.updateChannelConfig('gmail', {
      authStatus: 'disconnected',
      lastError: null,
    });
    useUIStore.getState().refreshMessengersState();
  },

  disconnectGoogle: async () => {
    set({ lastError: null });
    if (isTauriRuntime()) {
      await invoke('google_oauth_disconnect');
    }
    const existingClientId = messengerSyncService.getState().channels.gmail.oauthClientId;
    messengerSyncService.updateChannelConfig('gmail', {
      enabled: false,
      authStatus: 'disconnected',
      email: '',
      accountLabel: null,
      oauthClientId: existingClientId,
      lastError: null,
    });
    useUIStore.getState().refreshMessengersState();

    set({
      googleAccount: DISCONNECTED_ACCOUNT,
      backups: [],
      status: 'idle',
      lastSummary: null,
      connectingGoogle: false,
      lastError: null,
    });
    dispatchSyncEvent('taurios:google-disconnected');
  },

  refreshEncryptionStatus: async () => {
    if (!isTauriRuntime()) {
      return get().encryption;
    }
    try {
      const encryption = await invoke<DriveEncryptionStatus>('drive_encryption_status');
      set({ encryption });
      return encryption;
    } catch (err) {
      set({ lastError: formatError(err) });
      return get().encryption;
    }
  },

  setEncryptionPassphrase: async (passphrase, enabled) => {
    if (!isTauriRuntime()) {
      throw new Error('Client-side encryption requires the Tauri Desktop app.');
    }
    set({ encryptionBusy: true, lastError: null });
    try {
      const encryption = await invoke<DriveEncryptionStatus>('drive_encryption_set_passphrase', {
        passphrase,
        enabled,
      });
      set({ encryption });
      return encryption;
    } catch (err) {
      const message = formatError(err);
      set({ lastError: message });
      throw err;
    } finally {
      set({ encryptionBusy: false });
    }
  },

  disableEncryption: async () => {
    if (!isTauriRuntime()) {
      throw new Error('Client-side encryption requires the Tauri Desktop app.');
    }
    set({ encryptionBusy: true, lastError: null });
    try {
      const encryption = await invoke<DriveEncryptionStatus>('drive_encryption_disable');
      set({ encryption });
      return encryption;
    } catch (err) {
      const message = formatError(err);
      set({ lastError: message });
      throw err;
    } finally {
      set({ encryptionBusy: false });
    }
  },

  listBackups: async () => {
    if (!isTauriRuntime()) {
      return get().backups;
    }
    set({ loadingBackups: true });
    try {
      const orchestrator = await getSyncOrchestrator();
      let entries: DriveBackupEntry[];
      if (orchestrator?.listBackups) {
        entries = await orchestrator.listBackups();
      } else {
        const files = await invoke<DriveFileMetadata[]>('drive_list_files', {
          folderPath: 'backups',
        });
        entries = files.map(mapFileToBackupEntry);
      }
      const sorted = sortBackupsNewestFirst(entries);
      set({ backups: sorted });
      return sorted;
    } catch (err) {
      set({ lastError: formatError(err) });
      return get().backups;
    } finally {
      set({ loadingBackups: false });
    }
  },

  createBackupNow: async () => {
    if (!isTauriRuntime()) {
      throw new Error('Cloud backups require the Tauri Desktop app.');
    }
    if (get().backupBusy) return null;
    set({ backupBusy: true, lastError: null });
    try {
      const orchestrator = await getSyncOrchestrator();
      const created = orchestrator?.createBackupNow
        ? await orchestrator.createBackupNow()
        : await invoke<DriveBackupEntry>('drive_create_db_backup', {
            encrypt: get().encryption.enabled,
          });
      await get().listBackups();
      dispatchSyncEvent('taurios:drive-backup-created', created);
      return created;
    } catch (err) {
      const message = formatError(err);
      set({ lastError: message });
      throw err;
    } finally {
      set({ backupBusy: false });
    }
  },

  restoreBackup: async (fileId, encrypted) => {
    if (!isTauriRuntime()) {
      throw new Error('Cloud restore requires the Tauri Desktop app.');
    }
    set({ restoringFileId: fileId, lastError: null });
    try {
      const orchestrator = await getSyncOrchestrator();
      const restoredPath = orchestrator?.restoreBackup
        ? await orchestrator.restoreBackup(fileId, encrypted)
        : await invoke<string>('drive_restore_db_backup', {
            fileId,
            encrypted: Boolean(encrypted),
          });
      useUIStore.getState().bumpRevision();
      dispatchSyncEvent('taurios:drive-backup-restored', { fileId, restoredPath });
      return restoredPath;
    } catch (err) {
      const message = formatError(err);
      set({ lastError: message });
      throw err;
    } finally {
      set({ restoringFileId: null });
    }
  },

  syncNow: async () => {
    if (get().status === 'syncing') return null;
    if (!isTauriRuntime()) {
      const message = 'Google Drive sync requires the Tauri Desktop app.';
      set({ status: 'error', lastError: message });
      throw new Error(message);
    }

    set({ status: 'syncing', lastError: null });
    dispatchSyncEvent('taurios:drive-sync-start');

    try {
      const orchestrator = await getSyncOrchestrator();
      let summary: DriveSyncSummary;

      if (orchestrator?.syncNow) {
        summary = await orchestrator.syncNow();
      } else {
        await invoke('drive_ensure_structure');
        await get().listBackups();
        summary = {
          pushedRecords: 0,
          pulledRecords: 0,
          attachmentsUploaded: 0,
          attachmentsDownloaded: 0,
          backupCreated: false,
          syncedAt: new Date().toISOString(),
          errors: [],
        };
      }

      const hasErrors = summary.errors.length > 0;
      set({
        status: hasErrors ? 'error' : 'synced',
        lastSyncedAt: summary.syncedAt || new Date().toISOString(),
        lastSummary: summary,
        lastError: hasErrors ? summary.errors.join('; ') : null,
      });

      if (summary.pulledRecords > 0 || summary.attachmentsDownloaded > 0) {
        useUIStore.getState().bumpRevision();
      }
      if (summary.backupCreated) {
        await get().listBackups();
      }

      dispatchSyncEvent('taurios:drive-sync-complete', summary);
      return summary;
    } catch (err) {
      const message = formatError(err);
      set({ status: 'error', lastError: message });
      dispatchSyncEvent('taurios:drive-sync-error', { error: message });
      throw err;
    }
  },

  setStatus: (status, lastError) =>
    set((state) => ({
      status,
      lastError: lastError !== undefined ? lastError : state.lastError,
    })),

  setLastSyncedAt: (iso) => set({ lastSyncedAt: iso }),

  clearError: () => set({ lastError: null }),
}));
