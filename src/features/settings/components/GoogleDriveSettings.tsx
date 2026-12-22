import { useMessengerStore } from '../../../stores/useMessengerStore';
import React, { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudUpload,
  ExternalLink,
  FolderTree,
  HardDrive,
  KeyRound,
  LoaderCircle,
  Lock,
  Mail,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  Unplug,
  X,
} from 'lucide-react';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SoftModal } from '../../../components/ui/SoftModal';
import { messengerSyncService } from '../../../services/messaging/MessengerSyncService';
import { useSyncStore, useUIStore } from '../../../stores';
import { DriveBackupEntry, DriveSyncStatus } from '../../../types/sync';

interface GoogleDriveSettingsProps {
  onNotify: (msg: string) => void;
  onError: (msg: string | null) => void;
  onClearStatus: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return format(parsed, 'yyyy-MM-dd HH:mm');
}

const SyncStatusBadge: React.FC<{
  status: DriveSyncStatus;
  t: (en: string, ruText: string, ukText: string) => string;
}> = ({ status, t }) => {
  const styles: Record<DriveSyncStatus, string> = {
    idle: 'bg-inset text-muted border-line',
    syncing: 'bg-info/15 text-info border-info/40',
    synced: 'bg-accent/20 text-accent-ink border-accent/60',
    error: 'bg-danger/15 text-danger border-danger/40',
  };
  const label =
    status === 'syncing'
      ? t('Syncing…', 'Синхронизация…', 'Синхронізація…')
      : status === 'synced'
        ? t('Synced', 'Синхронизировано', 'Синхронізовано')
        : status === 'error'
          ? t('Sync Error', 'Ошибка синхронизации', 'Помилка синхронізації')
          : t('Idle', 'Ожидание', 'Очікування');

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${styles[status]}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          status === 'synced'
            ? 'bg-accent-ink'
            : status === 'syncing'
              ? 'bg-info animate-pulse'
              : status === 'error'
                ? 'bg-danger'
                : 'bg-muted'
        }`}
      />
      {label}
    </span>
  );
};

export const GoogleDriveSettings: React.FC<GoogleDriveSettingsProps> = ({
  onNotify,
  onError,
  onClearStatus,
}) => {
  const locale = useUIStore((s) => s.locale);
  const messengersState = useMessengerStore((s) => s.messengersState);
  const refreshMessengersState = useUIStore((s) => s.refreshMessengersState);

  const googleAccount = useSyncStore((s) => s.googleAccount);
  const encryption = useSyncStore((s) => s.encryption);
  const syncStatus = useSyncStore((s) => s.status);
  const lastSyncedAt = useSyncStore((s) => s.lastSyncedAt);
  const lastError = useSyncStore((s) => s.lastError);
  const lastSummary = useSyncStore((s) => s.lastSummary);
  const backups = useSyncStore((s) => s.backups);
  const connectingGoogle = useSyncStore((s) => s.connectingGoogle);
  const loadingStatus = useSyncStore((s) => s.loadingStatus);
  const loadingBackups = useSyncStore((s) => s.loadingBackups);
  const backupBusy = useSyncStore((s) => s.backupBusy);
  const restoringFileId = useSyncStore((s) => s.restoringFileId);
  const encryptionBusy = useSyncStore((s) => s.encryptionBusy);

  const hydrate = useSyncStore((s) => s.hydrate);
  const connectGoogle = useSyncStore((s) => s.connectGoogle);
  const cancelGoogleConnect = useSyncStore((s) => s.cancelGoogleConnect);
  const disconnectGoogle = useSyncStore((s) => s.disconnectGoogle);
  const setEncryptionPassphrase = useSyncStore((s) => s.setEncryptionPassphrase);
  const disableEncryption = useSyncStore((s) => s.disableEncryption);
  const listBackups = useSyncStore((s) => s.listBackups);
  const createBackupNow = useSyncStore((s) => s.createBackupNow);
  const restoreBackup = useSyncStore((s) => s.restoreBackup);
  const syncNow = useSyncStore((s) => s.syncNow);
  const clearError = useSyncStore((s) => s.clearError);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const clientId = messengersState.channels.gmail.oauthClientId;
  const [clientSecret, setClientSecret] = useState('');
  const [hasClientSecret, setHasClientSecret] = useState(false);
  const [showOAuthConfig, setShowOAuthConfig] = useState(false);

  // Client-side encryption form state
  const [showPassphraseForm, setShowPassphraseForm] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');
  const [passphraseError, setPassphraseError] = useState<string | null>(null);

  // Confirmation modals
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [confirmDisableEncryption, setConfirmDisableEncryption] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<DriveBackupEntry | null>(null);

  useEffect(() => {
    void hydrate();
    void messengerSyncService.getGmailClientSecretExists().then(setHasClientSecret);
  }, [hydrate]);

  const connected = Boolean(googleAccount?.connected);
  const driveEnabled = Boolean(googleAccount?.driveEnabled);
  const gmailEnabled = Boolean(googleAccount?.gmailEnabled);

  const handleConnect = async () => {
    if (connectingGoogle) return;
    onClearStatus();
    onError(null);
    if (!clientId.trim()) {
      setShowOAuthConfig(true);
      onError(
        t(
          'Enter your Google Desktop OAuth Client ID first.',
          'Сначала укажите Google OAuth Client ID (Desktop app).',
          'Спочатку вкажіть Google OAuth Client ID (Desktop app).'
        )
      );
      return;
    }
    try {
      const res = await connectGoogle(clientId, clientSecret || undefined);
      setClientSecret('');
      const exists = await messengerSyncService.getGmailClientSecretExists();
      setHasClientSecret(exists);
      onNotify(
        `${t('Google Account connected:', 'Аккаунт Google подключён:', 'Акаунт Google підключено:')} ${res.email}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes('cancel')) {
        onError(msg);
      }
    }
  };

  const handleCancelConnect = async () => {
    await cancelGoogleConnect();
  };

  const handleConfirmDisconnect = async () => {
    setConfirmDisconnect(false);
    onClearStatus();
    onError(null);
    try {
      await disconnectGoogle();
      onNotify(
        t(
          'Google Account disconnected (Drive & Gmail).',
          'Аккаунт Google отключён (Drive и Gmail).',
          'Акаунт Google відключено (Drive та Gmail).'
        )
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSyncNow = async () => {
    if (syncStatus === 'syncing') return;
    onClearStatus();
    onError(null);
    try {
      const summary = await syncNow();
      if (summary) {
        if (summary.errors.length > 0) {
          onError(summary.errors.join('; '));
        } else {
          onNotify(
            t(
              `Google Drive synced (↑${summary.pushedRecords} pushed, ↓${summary.pulledRecords} pulled).`,
              `Google Drive синхронизирован (↑${summary.pushedRecords} отправлено, ↓${summary.pulledRecords} получено).`,
              `Google Drive синхронізовано (↑${summary.pushedRecords} надіслано, ↓${summary.pulledRecords} отримано).`
            )
          );
        }
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleEncryptionToggle = () => {
    setPassphraseError(null);
    if (encryption.enabled) {
      setConfirmDisableEncryption(true);
    } else {
      setShowPassphraseForm((v) => !v);
    }
  };

  const handleSavePassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassphraseError(null);
    onClearStatus();
    onError(null);

    if (passphrase.length < 6) {
      setPassphraseError(
        t(
          'Passphrase must be at least 6 characters.',
          'Парольная фраза должна содержать минимум 6 символов.',
          'Парольна фраза має містити щонайменше 6 символів.'
        )
      );
      return;
    }
    if (passphrase !== passphraseConfirm) {
      setPassphraseError(
        t('Passphrases do not match.', 'Парольные фразы не совпадают.', 'Парольні фрази не збігаються.')
      );
      return;
    }

    try {
      await setEncryptionPassphrase(passphrase, true);
      setPassphrase('');
      setPassphraseConfirm('');
      setShowPassphraseForm(false);
      onNotify(
        t(
          'Client-side AES-256-GCM encryption enabled.',
          'Клиентское шифрование AES-256-GCM включено.',
          'Клієнтське шифрування AES-256-GCM увімкнено.'
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setPassphraseError(msg);
      onError(msg);
    }
  };

  const handleConfirmDisableEncryption = async () => {
    setConfirmDisableEncryption(false);
    onClearStatus();
    onError(null);
    try {
      await disableEncryption();
      setShowPassphraseForm(false);
      onNotify(
        t(
          'Client-side encryption disabled.',
          'Клиентское шифрование отключено.',
          'Клієнтське шифрування вимкнено.'
        )
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCreateBackup = async () => {
    onClearStatus();
    onError(null);
    try {
      const created = await createBackupNow();
      if (created) {
        onNotify(
          `${t('Cloud backup created:', 'Облачный бэкап создан:', 'Хмарний бекап створено:')} ${created.name}`
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmRestore = async () => {
    const candidate = restoreCandidate;
    if (!candidate) return;
    setRestoreCandidate(null);
    onClearStatus();
    onError(null);
    try {
      const restoredPath = await restoreBackup(candidate.fileId, candidate.encrypted);
      onNotify(
        `${t('Cloud backup restored:', 'Облачный бэкап восстановлен:', 'Хмарний бекап відновлено:')} ${
          candidate.name
        }${restoredPath ? ` (${restoredPath})` : ''}`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4">
      {/* Unified Google Account + Sync Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Unified Google Account Card */}
        <BentoCard accent="emerald" className="lg:col-span-6 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl flex items-center justify-center bg-accent/20 text-accent-ink shrink-0">
                  <Cloud className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-medium text-ink">
                    {t(
                      'Sign in with Google — Drive & Gmail',
                      'Вход через Google — Drive и Gmail',
                      'Вхід через Google — Drive та Gmail'
                    )}
                  </h2>
                  <p className="text-[11px] text-muted truncate">
                    {t(
                      'Unified OAuth 2.0 session stored in Windows DPAPI vault',
                      'Единая OAuth 2.0 сессия в хранилище Windows DPAPI',
                      'Єдина OAuth 2.0 сесія у сховищі Windows DPAPI'
                    )}
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border shrink-0 ${
                  connected
                    ? 'bg-accent/20 text-accent-ink border-accent/60'
                    : connectingGoogle
                      ? 'bg-info/15 text-info border-info/40'
                      : 'bg-inset text-muted border-line'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    connected ? 'bg-accent-ink' : connectingGoogle ? 'bg-info animate-pulse' : 'bg-muted'
                  }`}
                />
                {connected
                  ? t('Connected', 'Подключён', 'Підключено')
                  : connectingGoogle
                    ? t('Connecting…', 'Подключение…', 'Підключення…')
                    : t('Not connected', 'Не подключён', 'Не підключено')}
              </span>
            </div>

            {connectingGoogle ? (
              <div className="bento-inner p-4 text-center space-y-2.5">
                <LoaderCircle className="w-6 h-6 text-info animate-spin mx-auto" />
                <div className="text-xs font-medium text-ink">
                  {t(
                    'Complete Google sign-in in your browser…',
                    'Завершите вход Google в открывшемся окне браузера…',
                    'Завершіть вхід Google у відкритому вікні браузера…'
                  )}
                </div>
                <p className="text-[11px] text-muted">
                  {t(
                    'Waiting for local OAuth callback on 127.0.0.1…',
                    'Ожидаем подтверждение Google OAuth 2.0 на локальном порту…',
                    'Очікуємо підтвердження Google OAuth 2.0 на локальному порту…'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCancelConnect()}
                  className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-muted hover:text-ink"
                >
                  {t('Cancel', 'Отмена', 'Скасувати')}
                </button>
              </div>
            ) : connected && googleAccount ? (
              <div className="bento-inner p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-accent-ink shrink-0" />
                    <span className="truncate font-medium text-ink">
                      {googleAccount.email || t('Google Account', 'Аккаунт Google', 'Акаунт Google')}
                    </span>
                  </div>
                  {loadingStatus && <LoaderCircle className="w-3.5 h-3.5 text-muted animate-spin shrink-0" />}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${
                      driveEnabled
                        ? 'bg-accent/20 text-accent-ink border-accent/50'
                        : 'bg-inset text-muted border-line'
                    }`}
                  >
                    <HardDrive className="w-3 h-3" />
                    Drive ({driveEnabled ? 'drive.file' : t('off', 'выкл', 'вимк')})
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${
                      gmailEnabled
                        ? 'bg-accent/20 text-accent-ink border-accent/50'
                        : 'bg-inset text-muted border-line'
                    }`}
                  >
                    <Mail className="w-3 h-3" />
                    Gmail ({gmailEnabled ? 'readonly' : t('off', 'выкл', 'вимк')})
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-muted leading-relaxed">
                  {t(
                    'Connect once to sync SQLite data, attachments, and 7-day cloud backups to Google Drive, plus read-only Gmail notifications.',
                    'Подключите аккаунт один раз для синхронизации данных, вложений и 7-дневных бэкапов в Google Drive, а также уведомлений Gmail.',
                    'Підключіть акаунт один раз для синхронізації даних, вкладень і 7-денних бекапів у Google Drive, а також сповіщень Gmail.'
                  )}
                </p>

                <button
                  type="button"
                  onClick={() => setShowOAuthConfig((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${showOAuthConfig ? 'rotate-180' : ''}`}
                  />
                  {t(
                    'OAuth App Settings (Client ID)',
                    'Параметры OAuth-приложения (Client ID)',
                    'Параметри OAuth-додатка (Client ID)'
                  )}
                </button>

                {(showOAuthConfig || !clientId.trim()) && (
                  <div className="bento-inner p-3 space-y-2">
                    <input
                      type="text"
                      value={clientId}
                      onChange={(e) => {
                        messengerSyncService.updateChannelConfig('gmail', {
                          oauthClientId: e.target.value,
                        });
                        refreshMessengersState();
                      }}
                      placeholder="1234567890-xxx.apps.googleusercontent.com"
                      className="w-full h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                    />
                    <input
                      type="password"
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      placeholder={
                        hasClientSecret
                          ? t(
                              'Client Secret saved in DPAPI vault (leave blank to keep)',
                              'Client Secret сохранён в DPAPI (оставьте пустым)',
                              'Client Secret збережено в DPAPI (залиште порожнім)'
                            )
                          : t(
                              'Client Secret (optional for Desktop OAuth)',
                              'Client Secret (опционально для Desktop OAuth)',
                              'Client Secret (опціонально для Desktop OAuth)'
                            )
                      }
                      className="w-full h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {connected ? (
              <>
                <button
                  type="button"
                  disabled={syncStatus === 'syncing'}
                  onClick={() => void handleSyncNow()}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                  {t('Sync Now', 'Синхронизировать', 'Синхронізувати')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(true)}
                  className="ml-auto inline-flex items-center gap-1 h-9 px-3 rounded-xl text-xs text-danger hover:bg-danger/10"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  {t('Disconnect', 'Отключить', 'Відключити')}
                </button>
              </>
            ) : !connectingGoogle ? (
              <button
                type="button"
                disabled={connectingGoogle}
                onClick={() => void handleConnect()}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {t('Sign in with Google', 'Войти через Google', 'Увійти через Google')}
              </button>
            ) : null}
          </div>
        </BentoCard>

        {/* Sync Status & Folder Structure Card */}
        <BentoCard className="lg:col-span-6 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium text-ink">
                <FolderTree className="w-4 h-4 text-accent-ink shrink-0" />
                <span>
                  {t('Google Drive Sync Status', 'Статус синхронизации Drive', 'Статус синхронізації Drive')}
                </span>
              </div>
              <SyncStatusBadge status={syncStatus} t={t} />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="bento-inner p-3 space-y-0.5">
                <div className="text-[10.5px] uppercase tracking-wider text-muted">
                  {t('Last Sync', 'Последняя синхронизация', 'Остання синхронізація')}
                </div>
                <div className="text-xs font-medium text-ink tabular-nums">
                  {formatTimestamp(lastSyncedAt)}
                </div>
              </div>
              <div className="bento-inner p-3 space-y-0.5">
                <div className="text-[10.5px] uppercase tracking-wider text-muted">
                  {t('Cloud Backups', 'Облачные бэкапы', 'Хмарні бекапи')}
                </div>
                <div className="text-xs font-medium text-ink tabular-nums">
                  {backups.length} / 7 {t('retained', 'хранится', 'зберігається')}
                </div>
              </div>
            </div>

            {lastSummary && (
              <div className="text-[11px] text-muted flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  ↑ {lastSummary.pushedRecords} {t('pushed', 'отправлено', 'надіслано')}
                </span>
                <span>
                  ↓ {lastSummary.pulledRecords} {t('pulled', 'получено', 'отримано')}
                </span>
                <span>
                  {t('Attachments:', 'Вложения:', 'Вкладення:')} ↑{lastSummary.attachmentsUploaded} / ↓
                  {lastSummary.attachmentsDownloaded}
                </span>
              </div>
            )}

            {lastError && (
              <div
                role="alert"
                className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-[11px] text-danger flex items-start justify-between gap-2 break-words"
              >
                <span>{lastError}</span>
                <button
                  type="button"
                  onClick={clearError}
                  className="shrink-0 opacity-75 hover:opacity-100"
                  aria-label={t('Dismiss error', 'Скрыть ошибку', 'Приховати помилку')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="bento-inner p-3 space-y-1.5">
              <div className="text-[10.5px] uppercase tracking-wider text-muted">
                {t('Drive Folder Structure', 'Структура папок Google Drive', 'Структура папок Google Drive')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 font-mono text-[11px] text-ink">
                <div className="px-2 py-1 rounded-lg bg-card border border-line/70 truncate">
                  TauriOS/sync
                </div>
                <div className="px-2 py-1 rounded-lg bg-card border border-line/70 truncate">
                  TauriOS/backups
                </div>
                <div className="px-2 py-1 rounded-lg bg-card border border-line/70 truncate">
                  TauriOS/attachments
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-muted">
              {encryption.enabled
                ? t(
                    'AES-256-GCM encryption active for sync/ and backups/',
                    'Шифрование AES-256-GCM активно для sync/ и backups/',
                    'Шифрування AES-256-GCM активне для sync/ та backups/'
                  )
                : t(
                    'Standard Google Drive encryption in transit & at rest',
                    'Стандартное шифрование Google Drive',
                    'Стандартне шифрування Google Drive'
                  )}
            </span>
            <button
              type="button"
              disabled={!connected || syncStatus === 'syncing'}
              onClick={() => void handleSyncNow()}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              {t('Sync Now', 'Синхронизировать', 'Синхронізувати')}
            </button>
          </div>
        </BentoCard>
      </div>

      {/* Client-Side Encryption + Cloud Backups */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Optional Client-Side Encryption (AES-256-GCM) */}
        <BentoCard className="lg:col-span-5 p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    encryption.enabled
                      ? 'bg-accent/20 text-accent-ink'
                      : 'bg-inset text-muted border border-line'
                  }`}
                >
                  {encryption.enabled ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-medium text-ink">
                    {t('Client-Side Encryption', 'Клиентское шифрование', 'Клієнтське шифрування')}
                  </h3>
                  <p className="text-[11px] text-muted">AES-256-GCM · PBKDF2-HMAC-SHA256</p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={encryption.enabled}
                disabled={encryptionBusy}
                onClick={handleEncryptionToggle}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  encryption.enabled ? 'bg-accent-ink border-accent-ink' : 'bg-inset border-line'
                } disabled:opacity-50`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-canvas shadow transition-transform ${
                    encryption.enabled ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <p className="text-xs text-muted leading-relaxed">
              {t(
                'Optionally encrypt files in TauriOS/sync/ and TauriOS/backups/ with your own passphrase before uploading to Google Drive.',
                'Опционально шифруйте файлы в TauriOS/sync/ и TauriOS/backups/ собственной парольной фразой перед загрузкой в Google Drive.',
                'Опціонально шифруйте файли в TauriOS/sync/ та TauriOS/backups/ власною парольною фразою перед завантаженням у Google Drive.'
              )}
            </p>

            <div className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 flex items-start gap-2 text-[11px] text-ink">
              <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5" />
              <span>
                {t(
                  'Warning: If you lose your passphrase, encrypted sync files and cloud backups cannot be decrypted or recovered.',
                  'Внимание: при потере парольной фразы зашифрованные файлы синхронизации и бэкапы невозможно расшифровать.',
                  'Увага: у разі втрати парольної фрази зашифровані файли синхронізації та бекапи неможливо розшифрувати.'
                )}
              </span>
            </div>

            {(showPassphraseForm || (encryption.enabled && passphraseError)) && (
              <form onSubmit={(e) => void handleSavePassphrase(e)} className="bento-inner p-3 space-y-2.5">
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder={t(
                      'Enter passphrase (min 6 chars)…',
                      'Введите парольную фразу (от 6 симв.)…',
                      'Введіть парольну фразу (від 6 симв.)…'
                    )}
                    className="w-full h-9 rounded-xl bg-card border border-line pl-8 pr-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                  />
                </div>
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={passphraseConfirm}
                    onChange={(e) => setPassphraseConfirm(e.target.value)}
                    placeholder={t(
                      'Confirm passphrase…',
                      'Повторите парольную фразу…',
                      'Повторіть парольну фразу…'
                    )}
                    className="w-full h-9 rounded-xl bg-card border border-line pl-8 pr-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                  />
                </div>
                {passphraseError && <p className="text-[11px] text-danger">{passphraseError}</p>}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowPassphraseForm(false);
                      setPassphrase('');
                      setPassphraseConfirm('');
                      setPassphraseError(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-muted hover:text-ink"
                  >
                    {t('Cancel', 'Отмена', 'Скасувати')}
                  </button>
                  <button
                    type="submit"
                    disabled={encryptionBusy}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    {encryptionBusy && <LoaderCircle className="w-3 h-3 animate-spin" />}
                    {encryption.enabled
                      ? t('Update Passphrase', 'Обновить фразу', 'Оновити фразу')
                      : t('Enable Encryption', 'Включить шифрование', 'Увімкнути шифрування')}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-muted">
              {encryption.enabled
                ? t(
                    'Key stored in Windows DPAPI vault',
                    'Ключ сохранён в Windows DPAPI',
                    'Ключ збережено у Windows DPAPI'
                  )
                : t(
                    'Encryption is currently off',
                    'Шифрование сейчас выключено',
                    'Шифрування зараз вимкнено'
                  )}
            </span>
            {encryption.enabled && !showPassphraseForm && (
              <button
                type="button"
                onClick={() => {
                  setPassphraseError(null);
                  setShowPassphraseForm(true);
                }}
                className="inline-flex items-center gap-1 text-xs text-accent-ink hover:underline"
              >
                <KeyRound className="w-3 h-3" />
                {t('Change passphrase', 'Сменить фразу', 'Змінити фразу')}
              </button>
            )}
          </div>
        </BentoCard>

        {/* Cloud Backups (7-day rotation) */}
        <BentoCard className="lg:col-span-7 p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-medium text-ink">
                  <CloudUpload className="w-4 h-4 text-accent-ink shrink-0" />
                  <span>{t('Cloud Backups', 'Облачные бэкапы', 'Хмарні бекапи')}</span>
                  <span className="px-2 py-0.5 rounded-full bg-inset border border-line text-[10px] font-medium text-muted">
                    7-day rotation
                  </span>
                </div>
                <p className="text-[11px] text-muted mt-0.5 font-mono">
                  TauriOS/backups/tauri-os-backup-YYYY-MM-DD.db
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!connected || loadingBackups}
                  onClick={() => void listBackups()}
                  title={t('Refresh backups list', 'Обновить список бэкапов', 'Оновити список бекапів')}
                  className="inline-flex items-center justify-center h-8 w-8 rounded-xl bg-inset border border-line text-muted hover:text-ink disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingBackups ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  disabled={!connected || backupBusy}
                  onClick={() => void handleCreateBackup()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {backupBusy ? (
                    <LoaderCircle className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5" />
                  )}
                  {t('Create Cloud Backup Now', 'Создать облачный бэкап', 'Створити хмарний бекап')}
                </button>
              </div>
            </div>

            {!connected ? (
              <div className="bento-inner p-4 text-center text-xs text-muted">
                {t(
                  'Sign in with Google above to create and restore encrypted SQLite cloud backups.',
                  'Войдите через Google выше, чтобы создавать и восстанавливать облачные бэкапы SQLite.',
                  'Увійдіть через Google вище, щоб створювати та відновлювати хмарні бекапи SQLite.'
                )}
              </div>
            ) : loadingBackups && backups.length === 0 ? (
              <div className="bento-inner p-4 flex items-center justify-center gap-2 text-xs text-muted">
                <LoaderCircle className="w-4 h-4 animate-spin" />
                {t('Loading cloud backups…', 'Загрузка списка бэкапов…', 'Завантаження списку бекапів…')}
              </div>
            ) : backups.length === 0 ? (
              <div className="bento-inner p-4 text-center text-xs text-muted">
                {t(
                  'No cloud backups found in TauriOS/backups/ yet.',
                  'В папке TauriOS/backups/ пока нет облачных бэкапов.',
                  'У папці TauriOS/backups/ поки немає хмарних бекапів.'
                )}
              </div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {backups.map((backup) => {
                  const isRestoring = restoringFileId === backup.fileId;
                  return (
                    <div
                      key={backup.fileId}
                      className="bento-inner px-3 py-2.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-medium text-ink font-mono truncate">
                            {backup.name}
                          </span>
                          {backup.encrypted && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-accent/20 text-accent-ink border border-accent/50 text-[10px] font-medium shrink-0">
                              <Lock className="w-2.5 h-2.5" />
                              {t('Encrypted', 'Шифр.', 'Шифр.')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted tabular-nums mt-0.5">
                          {formatTimestamp(backup.modifiedTime)} · {formatBytes(backup.sizeBytes)}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={restoringFileId !== null}
                        onClick={() => setRestoreCandidate(backup)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-card border border-line text-[11px] font-medium text-ink hover:border-accent-ink/60 disabled:opacity-50 shrink-0"
                      >
                        {isRestoring ? (
                          <LoaderCircle className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3 h-3" />
                        )}
                        {t('Restore', 'Восстановить', 'Відновити')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </BentoCard>
      </div>

      {/* Disconnect Google Account Confirmation Modal */}
      <SoftModal
        open={confirmDisconnect}
        onClose={() => setConfirmDisconnect(false)}
        title={t('Disconnect Google Account?', 'Отключить аккаунт Google?', 'Відключити акаунт Google?')}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted leading-relaxed">
            {t(
              'This removes your unified Google OAuth tokens from Windows DPAPI vault and disconnects both Google Drive sync and Gmail notifications. Your remote Drive files will not be deleted.',
              'Единые токены Google OAuth будут удалены из хранилища Windows DPAPI. Синхронизация Google Drive и уведомления Gmail будут отключены. Файлы на Google Drive не удаляются.',
              'Єдині токени Google OAuth буде видалено зі сховища Windows DPAPI. Синхронізація Google Drive та сповіщення Gmail будуть вимкнені. Файли на Google Drive не видаляються.'
            )}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDisconnect(false)}
              className="px-3.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDisconnect()}
              className="px-3.5 py-1.5 rounded-xl bg-danger text-white text-xs font-medium hover:opacity-90"
            >
              {t('Disconnect', 'Отключить', 'Відключити')}
            </button>
          </div>
        </div>
      </SoftModal>

      {/* Disable Encryption Confirmation Modal */}
      <SoftModal
        open={confirmDisableEncryption}
        onClose={() => setConfirmDisableEncryption(false)}
        title={t('Disable client-side encryption?', 'Отключить шифрование?', 'Вимкнути шифрування?')}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted leading-relaxed">
            {t(
              'Future sync uploads and cloud backups will be stored unencrypted on Google Drive. Previously encrypted backups will still require your original passphrase to decrypt.',
              'Новые файлы синхронизации и бэкапы будут сохраняться на Google Drive без клиентского шифрования. Ранее зашифрованные бэкапы по-прежнему потребуют исходную фразу.',
              'Нові файли синхронізації та бекапи зберігатимуться на Google Drive без клієнтського шифрування. Раніше зашифровані бекапи все одно потребуватимуть початкову фразу.'
            )}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDisableEncryption(false)}
              className="px-3.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDisableEncryption()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-danger text-white text-xs font-medium hover:opacity-90"
            >
              <ShieldOff className="w-3.5 h-3.5" />
              {t('Disable', 'Отключить', 'Вимкнути')}
            </button>
          </div>
        </div>
      </SoftModal>

      {/* Restore Cloud Backup Confirmation Modal */}
      <SoftModal
        open={restoreCandidate !== null}
        onClose={() => setRestoreCandidate(null)}
        title={t('Restore cloud backup?', 'Восстановить облачный бэкап?', 'Відновити хмарний бекап?')}
        maxWidthClass="max-w-sm"
      >
        {restoreCandidate && (
          <div className="space-y-4">
            <div className="bento-inner p-3 space-y-1 text-xs">
              <div className="font-mono font-medium text-ink break-all">{restoreCandidate.name}</div>
              <div className="text-[11px] text-muted tabular-nums">
                {formatTimestamp(restoreCandidate.modifiedTime)} · {formatBytes(restoreCandidate.sizeBytes)}
                {restoreCandidate.encrypted
                  ? ` · ${t('AES-256-GCM Encrypted', 'Зашифровано AES-256-GCM', 'Зашифровано AES-256-GCM')}`
                  : ''}
              </div>
            </div>
            <p className="text-xs text-muted leading-relaxed">
              {t(
                'Downloading and restoring this SQLite backup will replace or prepare your local database snapshot. Make sure you have saved any recent changes.',
                'Загрузка и восстановление этого SQLite-бэкапа заменит или подготовит локальную копию базы данных. Убедитесь, что недавние изменения сохранены.',
                'Завантаження та відновлення цього SQLite-бекапу замінить або підготує локальну копію бази даних. Переконайтеся, що останні зміни збережено.'
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreCandidate(null)}
                className="px-3.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink"
              >
                {t('Cancel', 'Отмена', 'Скасувати')}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRestore()}
                className="px-3.5 py-1.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
              >
                {t('Restore Backup', 'Восстановить бэкап', 'Відновити бекап')}
              </button>
            </div>
          </div>
        )}
      </SoftModal>
    </div>
  );
};
