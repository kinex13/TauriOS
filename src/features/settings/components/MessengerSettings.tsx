import { useMessengerStore } from '../../../stores/useMessengerStore';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import {
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  HardDrive,
  KeyRound,
  LoaderCircle,
  Lock,
  Mail,
  MessageCircle,
  Phone,
  QrCode,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  Unplug,
} from 'lucide-react';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { QrCodeBox } from '../../../components/ui/QrCodeBox';
import { SoftModal } from '../../../components/ui/SoftModal';
import { SoftSelect } from '../../../components/ui/SoftSelect';
import { WhatsAppBridgeConnector } from '../../../services/messaging/BridgeConnector';
import {
  ChannelAuthStatus,
  MessengerChannel,
  messengerSyncService,
  QrLinkSession,
  SyncIntervalMinutes,
} from '../../../services/messaging/MessengerSyncService';
import { useSyncStore, useUIStore } from '../../../stores';

interface MessengerSettingsProps {
  onNotify: (msg: string) => void;
  onError: (msg: string | null) => void;
  onClearStatus: () => void;
}

const StatusPill: React.FC<{
  status: ChannelAuthStatus;
  t: (en: string, ruText: string, ukText: string) => string;
}> = ({ status, t }) => {
  const styles: Record<ChannelAuthStatus, string> = {
    disconnected: 'bg-inset text-muted border-line',
    connecting: 'bg-info/15 text-info border-info/40',
    connected: 'bg-accent/20 text-accent-ink border-accent/60',
    error: 'bg-danger/15 text-danger border-danger/40',
  };
  const label =
    status === 'connected'
      ? t('Connected', 'Подключён', 'Підключено')
      : status === 'connecting'
        ? t('Connecting…', 'Подключение…', 'Підключення…')
        : status === 'error'
          ? t('Error', 'Ошибка', 'Помилка')
          : t('Disconnected', 'Отключён', 'Відключено');

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${styles[status]}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          status === 'connected'
            ? 'bg-accent-ink'
            : status === 'connecting'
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

export const MessengerSettings: React.FC<MessengerSettingsProps> = ({ onNotify, onError, onClearStatus }) => {
  const locale = useUIStore((s) => s.locale);
  const messengersState = useMessengerStore((s) => s.messengersState);
  const messengersSyncing = useUIStore((s) => s.messengersSyncing);
  const refreshMessengersState = useUIStore((s) => s.refreshMessengersState);
  const syncMessengers = useUIStore((s) => s.syncMessengers);
  const clearMessengerMessages = useUIStore((s) => s.clearMessengerMessages);
  const pushTestMessengerMessage = useUIStore((s) => s.pushTestMessengerMessage);

  const googleAccount = useSyncStore((s) => s.googleAccount);
  const connectingGoogle = useSyncStore((s) => s.connectingGoogle);
  const refreshGoogleAccount = useSyncStore((s) => s.refreshGoogleAccount);
  const connectGoogle = useSyncStore((s) => s.connectGoogle);
  const cancelGoogleConnect = useSyncStore((s) => s.cancelGoogleConnect);
  const disconnectGoogle = useSyncStore((s) => s.disconnectGoogle);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const [syncingChannel, setSyncingChannel] = useState<MessengerChannel | null>(null);

  // Gmail OAuth Connect Flow state
  const [gmailClientSecret, setGmailClientSecret] = useState('');
  const [gmailHasSecret, setGmailHasSecret] = useState(false);
  const [showGmailConfig, setShowGmailConfig] = useState(false);

  // Telegram Phone/QR Connect Flow state
  const [tgPhoneStep, setTgPhoneStep] = useState<'idle' | 'code' | '2fa'>('idle');
  const [tgCodeHash, setTgCodeHash] = useState('');
  const [tgCode, setTgCode] = useState('');
  const [tg2fa, setTg2fa] = useState('');
  const [tgBusy, setTgBusy] = useState(false);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [qrBusyChannel, setQrBusyChannel] = useState<'telegram' | 'whatsapp' | 'signal' | null>(null);
  const [bridgeChecking, setBridgeChecking] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    { kind: 'clear_inbox' } | { kind: 'disconnect'; channel: MessengerChannel } | null
  >(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const [showBridgeUrls, setShowBridgeUrls] = useState<Record<'telegram' | 'whatsapp' | 'signal', boolean>>({
    telegram: false,
    whatsapp: false,
    signal: false,
  });

  // Active QR linking sessions for Telegram / WhatsApp / Signal
  const [qrSessions, setQrSessions] = useState<
    Partial<Record<'telegram' | 'whatsapp' | 'signal', QrLinkSession>>
  >({});

  useEffect(() => {
    void messengerSyncService.migrateLegacySecrets().then(() => refreshMessengersState());
    void messengerSyncService.getGmailClientSecretExists().then(setGmailHasSecret);
    void refreshGoogleAccount();
  }, [refreshMessengersState, refreshGoogleAccount]);

  // Poll active QR linking sessions every 2.5s until connected / expired / cancelled
  useEffect(() => {
    const activeEntries = (['telegram', 'whatsapp', 'signal'] as const).filter(
      (ch) => messengersState.channels[ch].authStatus === 'connecting' && Boolean(qrSessions[ch])
    );

    if (activeEntries.length === 0) return;

    let disposed = false;
    const busy = new Set<string>();
    const timer = window.setInterval(() => {
      for (const ch of activeEntries) {
        const sess = qrSessions[ch];
        if (!sess || busy.has(ch)) continue;
        busy.add(ch);
        const bridgeUrl = messengersState.channels[ch].bridgeUrl;
        void messengerSyncService
          .pollQrLinking(ch, bridgeUrl, sess.sessionId, locale)
          .then((res) => {
            if (disposed) return;
            if (!mountedRef.current) return;
            refreshMessengersState();
            if (res.status === 'connected') {
              setQrSessions((prev) => {
                const next = { ...prev };
                delete next[ch];
                return next;
              });
              onNotify(
                `${ch.toUpperCase()} ${t('connected:', 'подключён:', 'підключено:')} ${res.accountLabel ?? ''}`
              );
            } else if (res.status === 'expired' || res.status === 'error') {
              setQrSessions((prev) => {
                const next = { ...prev };
                delete next[ch];
                return next;
              });
            }
          })
          .catch(() => {
            // Keep polling quietly; transient bridge errors shouldn't crash UI
          })
          .finally(() => busy.delete(ch));
      }
    }, 2500);

    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [messengersState.channels, qrSessions, locale, refreshMessengersState, onNotify, t]);

  const handleSyncSingle = async (channel: MessengerChannel) => {
    if (syncingChannel || messengersSyncing) return;
    setSyncingChannel(channel);
    onClearStatus();
    onError(null);
    try {
      const res = await syncMessengers(channel);
      if (!mountedRef.current) return;
      refreshMessengersState();
      if (res.ok) onNotify(res.message);
      else onError(res.message);
    } catch (err) {
      if (mountedRef.current) {
        onError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mountedRef.current) setSyncingChannel(null);
    }
  };

  const handleDisconnect = async (channel: MessengerChannel) => {
    onClearStatus();
    onError(null);
    if (channel === 'telegram') {
      setTgPhoneStep('idle');
      setTgCode('');
      setTg2fa('');
      setTgCodeHash('');
    }
    if (channel !== 'gmail') {
      setQrSessions((prev) => {
        const next = { ...prev };
        delete next[channel];
        return next;
      });
    }
    if (channel === 'gmail') {
      await disconnectGoogle().catch(() => {});
    }
    await messengerSyncService.disconnectChannel(channel);
    refreshMessengersState();
    onNotify(
      t('Disconnected securely.', 'Сессия отключена и ключи удалены.', 'Сесію відключено, ключі видалено.')
    );
  };

  const handleStartQr = async (channel: 'telegram' | 'whatsapp' | 'signal') => {
    if (qrBusyChannel) return;
    setQrBusyChannel(channel);
    onClearStatus();
    onError(null);
    try {
      const bridgeUrl = messengersState.channels[channel].bridgeUrl;
      const res = await messengerSyncService.startQrLinking(channel, bridgeUrl, locale);
      if (!mountedRef.current) return;
      refreshMessengersState();
      if (res.ok && res.session) {
        setQrSessions((prev) => ({ ...prev, [channel]: res.session }));
      } else if (res.error) {
        onError(res.error);
      }
    } catch (err) {
      if (mountedRef.current) {
        onError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mountedRef.current) setQrBusyChannel(null);
    }
  };

  const handleCheckBridge = async (bridgeUrl: string, label: string) => {
    if (bridgeChecking) return;
    setBridgeChecking(true);
    onClearStatus();
    onError(null);
    try {
      const connector = new WhatsAppBridgeConnector();
      const ok = await connector.checkHealth(bridgeUrl);
      if (!mountedRef.current) return;
      if (ok) {
        onNotify(`${label}: ${t('Bridge is reachable', 'Мост доступен', 'Міст доступний')}`);
      } else {
        onError(
          `${label}: ${t(
            'Bridge did not respond. Check that the local bridge daemon is running.',
            'Мост не отвечает. Проверьте, что локальный демон запущен.',
            'Міст не відповідає. Перевірте, що локальний демон запущено.'
          )}`
        );
      }
    } catch (err) {
      if (mountedRef.current) {
        onError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mountedRef.current) setBridgeChecking(false);
    }
  };

  const handleCancelConnecting = (channel: MessengerChannel) => {
    if (channel === 'telegram') {
      setTgPhoneStep('idle');
      setTgCode('');
      setTg2fa('');
    }
    if (channel === 'gmail') {
      void cancelGoogleConnect();
    } else {
      setQrSessions((prev) => {
        const next = { ...prev };
        delete next[channel];
        return next;
      });
    }
    messengerSyncService.cancelConnecting(channel);
    refreshMessengersState();
  };

  const gmailCfg = messengersState.channels.gmail;
  const effectiveGmailStatus: ChannelAuthStatus = connectingGoogle
    ? 'connecting'
    : googleAccount?.connected
      ? 'connected'
      : gmailCfg.authStatus;
  const effectiveGmailEmail = googleAccount?.email || gmailCfg.accountLabel || gmailCfg.email;
  const tgCfg = messengersState.channels.telegram;
  const waCfg = messengersState.channels.whatsapp;
  const sigCfg = messengersState.channels.signal;

  return (
    <div className="space-y-4">
      <BentoCard className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <Lock className="w-4 h-4 text-accent-ink shrink-0" />
            <span>
              {t(
                'Messengers & Mail Connect Flow',
                'Единое подключение мессенджеров и почты',
                'Єдине підключення месенджерів і пошти'
              )}
            </span>
          </div>
          <p className="text-[11px] text-muted mt-0.5">
            {t(
              'OAuth 2.0 & bridge sessions are encrypted natively in Windows DPAPI vault (never stored in localStorage).',
              'Токены OAuth 2.0 и сессии хранятся только локально в зашифрованном хранилище Windows DPAPI.',
              'Токени OAuth 2.0 та сесії зберігаються лише локально в зашифрованому сховищі Windows DPAPI.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="min-w-[13.5rem]">
            <SoftSelect<string>
              ariaLabel={t('Auto-sync interval', 'Интервал автосинхронизации', 'Інтервал автосинхронізації')}
              value={String(messengersState.pollIntervalMin)}
              onChange={(val) => {
                const next: SyncIntervalMinutes =
                  val === 'startup' ? 'startup' : (Number(val) as SyncIntervalMinutes);
                messengerSyncService.setPollInterval(next);
                refreshMessengersState();
              }}
              options={[
                {
                  value: 'startup',
                  label: t('On startup (optimal)', 'При запуске (оптимально)', 'При запуску (оптимально)'),
                },
                { value: '0', label: t('Auto: Off', 'Авто: Выкл', 'Авто: Вимк') },
                { value: '1', label: t('Every 1 min', 'Каждую 1 мин', 'Щохвилини') },
                { value: '5', label: t('Every 5 min', 'Каждые 5 мин', 'Кожні 5 хв') },
                { value: '15', label: t('Every 15 min', 'Каждые 15 мин', 'Кожні 15 хв') },
              ]}
            />
          </div>

          <button
            type="button"
            disabled={messengersSyncing || syncingChannel !== null}
            onClick={async () => {
              onClearStatus();
              onError(null);
              const res = await syncMessengers();
              refreshMessengersState();
              if (res.ok) onNotify(res.message);
              else onError(res.message);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${messengersSyncing ? 'animate-spin' : ''}`} />
            {t('Sync All', 'Синхронизировать все', 'Синхронізувати всі')}
          </button>

          {messengersState.messages.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmAction({ kind: 'clear_inbox' })}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-inset border border-line text-xs text-muted hover:text-ink"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t('Clear inbox', 'Очистить', 'Очистити')}
            </button>
          )}
        </div>
      </BentoCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* GMAIL — Unified Google OAuth 2.0 (Drive + Gmail) */}
        <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#F87171]/15 text-[#F87171] shrink-0">
                  <Mail className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-medium text-ink">
                    {t('Gmail · Google Account', 'Gmail · Аккаунт Google', 'Gmail · Акаунт Google')}
                  </h2>
                  <p className="text-[11px] text-muted truncate">
                    {effectiveGmailEmail ||
                      t(
                        'Unified Google OAuth 2.0 (Drive + Gmail)',
                        'Единый Google OAuth 2.0 (Drive + Gmail)',
                        'Єдиний Google OAuth 2.0 (Drive + Gmail)'
                      )}
                  </p>
                </div>
              </div>
              <StatusPill status={effectiveGmailStatus} t={t} />
            </div>

            {effectiveGmailStatus === 'connecting' ? (
              <div className="bento-inner p-4 text-center space-y-2.5">
                <LoaderCircle className="w-6 h-6 text-info animate-spin mx-auto" />
                <div className="text-xs font-medium text-ink">
                  {t(
                    'Complete sign-in in your browser…',
                    'Завершите вход в открывшемся окне браузера…',
                    'Завершіть вхід у відкритому вікні браузера…'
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
                  onClick={() => void handleCancelConnecting('gmail')}
                  className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-muted hover:text-ink"
                >
                  {t('Cancel', 'Отмена', 'Скасувати')}
                </button>
              </div>
            ) : effectiveGmailStatus === 'connected' ? (
              <div className="bento-inner p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-accent-ink shrink-0" />
                    <span className="truncate font-medium text-ink">{effectiveGmailEmail}</span>
                  </div>
                  {gmailCfg.lastSyncAt && (
                    <span className="text-[11px] text-muted tabular-nums shrink-0">
                      {format(new Date(gmailCfg.lastSyncAt), 'HH:mm')}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/20 text-accent-ink border border-accent/50">
                    <HardDrive className="w-2.5 h-2.5" />
                    {t('Shared with Google Drive', 'Общий с Google Drive', 'Спільний із Google Drive')}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-inset text-muted border border-line">
                    <Mail className="w-2.5 h-2.5" />
                    Gmail readonly
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-muted leading-relaxed">
                  {t(
                    'Uses the unified Google Account sign-in (Drive + Gmail) stored in Windows DPAPI vault.',
                    'Использует единый вход Google Account (Drive + Gmail) с хранением токенов в Windows DPAPI.',
                    'Використовує єдиний вхід Google Account (Drive + Gmail) зі збереженням токенів у Windows DPAPI.'
                  )}
                </p>

                <button
                  type="button"
                  onClick={() => setShowGmailConfig((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${showGmailConfig ? 'rotate-180' : ''}`}
                  />
                  {t(
                    'OAuth App Settings (Client ID)',
                    'Параметры OAuth-приложения (Client ID)',
                    'Параметри OAuth-додатка (Client ID)'
                  )}
                </button>

                {(showGmailConfig || !gmailCfg.oauthClientId.trim()) && (
                  <div className="bento-inner p-3 space-y-2">
                    <input
                      type="text"
                      value={gmailCfg.oauthClientId}
                      onChange={(e) => {
                        messengerSyncService.updateChannelConfig('gmail', { oauthClientId: e.target.value });
                        refreshMessengersState();
                      }}
                      placeholder="1234567890-xxx.apps.googleusercontent.com"
                      className="w-full h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                    />
                    <input
                      type="password"
                      value={gmailClientSecret}
                      onChange={(e) => setGmailClientSecret(e.target.value)}
                      placeholder={
                        gmailHasSecret
                          ? t(
                              'Client Secret saved in DPAPI vault (leave blank to keep)',
                              'Client Secret сохранён в DPAPI (не менять)',
                              'Client Secret збережено в DPAPI'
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

            {gmailCfg.lastError && (
              <p className="text-[11px] text-danger break-words">{gmailCfg.lastError}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {effectiveGmailStatus === 'connected' ? (
              <>
                <button
                  type="button"
                  disabled={syncingChannel !== null || messengersSyncing}
                  onClick={() => void handleSyncSingle('gmail')}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingChannel === 'gmail' ? 'animate-spin' : ''}`} />
                  {t('Sync now', 'Синхронизировать', 'Синхронізувати')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushTestMessengerMessage('gmail');
                    onNotify(
                      t(
                        'Test Gmail notice added.',
                        'Тестовое уведомление Gmail добавлено.',
                        'Тестове сповіщення Gmail додано.'
                      )
                    );
                  }}
                  className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                >
                  {t('Test notice', 'Тест уведомления', 'Тест сповіщення')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction({ kind: 'disconnect', channel: 'gmail' })}
                  className="ml-auto inline-flex items-center gap-1 h-8 px-2.5 rounded-xl text-xs text-danger hover:bg-danger/10"
                >
                  <Unplug className="w-3 h-3" />
                  {t('Disconnect', 'Отключить', 'Відключити')}
                </button>
              </>
            ) : effectiveGmailStatus !== 'connecting' ? (
              <>
                <button
                  type="button"
                  disabled={gmailBusy || connectingGoogle}
                  onClick={() => {
                    if (gmailBusy || connectingGoogle) return;
                    setGmailBusy(true);
                    onClearStatus();
                    onError(null);
                    void connectGoogle(gmailCfg.oauthClientId, gmailClientSecret || undefined)
                      .then((res) => {
                        if (!mountedRef.current) return;
                        setGmailClientSecret('');
                        void messengerSyncService.getGmailClientSecretExists().then((exists) => {
                          if (mountedRef.current) setGmailHasSecret(exists);
                        });
                        refreshMessengersState();
                        onNotify(
                          `${t('Google Account connected (Drive & Gmail):', 'Аккаунт Google подключён (Drive и Gmail):', 'Акаунт Google підключено (Drive та Gmail):')} ${res.email}`
                        );
                      })
                      .catch((err) => {
                        if (mountedRef.current) {
                          const msg = err instanceof Error ? err.message : String(err);
                          if (!msg.toLowerCase().includes('cancel')) {
                            onError(msg);
                          }
                        }
                      })
                      .finally(() => {
                        if (mountedRef.current) setGmailBusy(false);
                      });
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {t('Sign in with Google', 'Подключить через Google', 'Підключити через Google')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushTestMessengerMessage('gmail');
                    onNotify(
                      t(
                        'Test Gmail notice added.',
                        'Тестовое уведомление Gmail добавлено.',
                        'Тестове сповіщення Gmail додано.'
                      )
                    );
                  }}
                  className="h-9 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                >
                  {t('Test notice', 'Тест уведомления', 'Тест сповіщення')}
                </button>
              </>
            ) : null}
          </div>
        </BentoCard>

        {/* TELEGRAM — Phone + OTP / QR Code Flow */}
        <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#38BDF8]/15 text-[#38BDF8] shrink-0">
                  <Send className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-medium text-ink">Telegram</h2>
                  <p className="text-[11px] text-muted truncate">
                    {tgCfg.accountLabel ||
                      t(
                        'Phone code or QR session',
                        'Вход по телефону или QR-коду',
                        'Вхід за телефоном або QR-кодом'
                      )}
                  </p>
                </div>
              </div>
              <StatusPill status={tgCfg.authStatus} t={t} />
            </div>

            {tgCfg.authStatus === 'connected' ? (
              <div className="bento-inner p-3.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-accent-ink shrink-0" />
                  <span className="truncate font-medium text-ink">
                    {tgCfg.accountLabel || tgCfg.phoneNumber}
                  </span>
                </div>
                {tgCfg.lastSyncAt && (
                  <span className="text-[11px] text-muted tabular-nums shrink-0">
                    {format(new Date(tgCfg.lastSyncAt), 'HH:mm')}
                  </span>
                )}
              </div>
            ) : tgCfg.authStatus === 'connecting' && tgCfg.authMethod === 'qr' ? (
              <div className="bento-inner p-4 flex flex-col items-center text-center gap-2.5">
                <QrCodeBox
                  qrImageUrl={qrSessions.telegram?.qrImageUrl}
                  qrText={qrSessions.telegram?.qrText}
                  alt="Telegram QR"
                />
                <p className="text-[11px] text-muted">
                  {t(
                    'Open Telegram → Settings → Devices → Link Desktop Device.',
                    'Откройте Telegram → Настройки → Устройства → Подключить устройство.',
                    'Відкрийте Telegram → Налаштування → Пристрої → Підключити пристрій.'
                  )}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleStartQr('telegram')}
                    className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-ink hover:border-accent-ink/50"
                  >
                    {t('Refresh QR', 'Обновить QR', 'Оновити QR')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelConnecting('telegram')}
                    className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-muted hover:text-ink"
                  >
                    {t('Cancel', 'Отмена', 'Скасувати')}
                  </button>
                </div>
              </div>
            ) : tgCfg.authStatus === 'connecting' && tgPhoneStep !== 'idle' ? (
              <div className="bento-inner p-3.5 space-y-2.5">
                <div className="text-xs font-medium text-ink">
                  {tgPhoneStep === '2fa'
                    ? t(
                        'Enter Telegram 2FA Cloud Password',
                        'Введите облачный пароль (2FA)',
                        'Введіть хмарний пароль (2FA)'
                      )
                    : `${t('Confirmation code sent to', 'Код подтверждения отправлен на', 'Код підтвердження надіслано на')} ${tgCfg.phoneNumber}`}
                </div>
                {tgPhoneStep === 'code' ? (
                  <input
                    type="text"
                    value={tgCode}
                    onChange={(e) => setTgCode(e.target.value)}
                    placeholder={t('5-digit code from Telegram…', 'Код из Telegram…', 'Код із Telegram…')}
                    className="w-full h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                  />
                ) : (
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={tg2fa}
                      onChange={(e) => setTg2fa(e.target.value)}
                      placeholder={t('2FA Password…', 'Облачный пароль…', 'Хмарний пароль…')}
                      className="w-full h-9 rounded-xl bg-card border border-line pl-8 pr-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                    />
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={tgBusy || (tgPhoneStep === 'code' ? !tgCode.trim() : !tg2fa.trim())}
                    onClick={async () => {
                      if (tgBusy) return;
                      setTgBusy(true);
                      onError(null);
                      try {
                        const res = await messengerSyncService.verifyTelegramPhoneCode(
                          tgCfg.bridgeUrl,
                          tgCfg.phoneNumber,
                          tgCode,
                          tgCodeHash,
                          tgPhoneStep === '2fa' ? tg2fa : undefined,
                          locale
                        );
                        if (!mountedRef.current) return;
                        refreshMessengersState();
                        if (res.status === 'awaiting_2fa') {
                          setTgPhoneStep('2fa');
                        } else if (res.status === 'connected') {
                          setTgPhoneStep('idle');
                          setTgCode('');
                          setTg2fa('');
                          onNotify(
                            `${t('Telegram connected:', 'Telegram подключён:', 'Telegram підключено:')} ${res.accountLabel ?? ''}`
                          );
                        } else if (res.message) {
                          onError(res.message);
                        }
                      } catch (err) {
                        if (mountedRef.current) {
                          onError(err instanceof Error ? err.message : String(err));
                        }
                      } finally {
                        if (mountedRef.current) setTgBusy(false);
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    {tgBusy ? '…' : t('Confirm', 'Подтвердить', 'Підтвердити')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelConnecting('telegram')}
                    className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-muted hover:text-ink"
                  >
                    {t('Back', 'Назад', 'Назад')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="inline-flex rounded-full bg-inset border border-line p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      messengerSyncService.updateChannelConfig('telegram', { authMethod: 'phone' });
                      refreshMessengersState();
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full transition-colors ${
                      tgCfg.authMethod === 'phone' ? 'bg-card text-ink font-medium shadow-sm' : 'text-muted'
                    }`}
                  >
                    <Phone className="w-3 h-3" />
                    {t('Phone', 'Телефон', 'Телефон')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      messengerSyncService.updateChannelConfig('telegram', { authMethod: 'qr' });
                      refreshMessengersState();
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full transition-colors ${
                      tgCfg.authMethod === 'qr' ? 'bg-card text-ink font-medium shadow-sm' : 'text-muted'
                    }`}
                  >
                    <QrCode className="w-3 h-3" />
                    {t('QR code', 'QR-код', 'QR-код')}
                  </button>
                </div>

                {tgCfg.authMethod === 'phone' && (
                  <input
                    type="tel"
                    value={tgCfg.phoneNumber}
                    onChange={(e) => {
                      messengerSyncService.updateChannelConfig('telegram', { phoneNumber: e.target.value });
                      refreshMessengersState();
                    }}
                    placeholder="+380 67 000 00 00"
                    className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                  />
                )}

                <button
                  type="button"
                  onClick={() => setShowBridgeUrls((s) => ({ ...s, telegram: !s.telegram }))}
                  className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${showBridgeUrls.telegram ? 'rotate-180' : ''}`}
                  />
                  {t('Local bridge endpoint', 'Адрес локального моста', 'Адреса локального мосту')}
                </button>
                {showBridgeUrls.telegram && (
                  <input
                    type="url"
                    value={tgCfg.bridgeUrl}
                    onChange={(e) => {
                      messengerSyncService.updateChannelConfig('telegram', { bridgeUrl: e.target.value });
                      refreshMessengersState();
                    }}
                    placeholder="http://127.0.0.1:8081"
                    className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                  />
                )}
              </div>
            )}

            {tgCfg.lastError && <p className="text-[11px] text-danger break-words">{tgCfg.lastError}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {tgCfg.authStatus === 'connected' ? (
              <>
                <button
                  type="button"
                  disabled={syncingChannel !== null || messengersSyncing}
                  onClick={() => void handleSyncSingle('telegram')}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingChannel === 'telegram' ? 'animate-spin' : ''}`} />
                  {t('Sync now', 'Синхронизировать', 'Синхронізувати')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushTestMessengerMessage('telegram');
                    onNotify(
                      t(
                        'Test Telegram notice added.',
                        'Тестовое сообщение Telegram добавлено.',
                        'Тестове повідомлення Telegram додано.'
                      )
                    );
                  }}
                  className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                >
                  {t('Test notice', 'Тест уведомления', 'Тест сповіщення')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction({ kind: 'disconnect', channel: 'telegram' })}
                  className="ml-auto inline-flex items-center gap-1 h-8 px-2.5 rounded-xl text-xs text-danger hover:bg-danger/10"
                >
                  <Unplug className="w-3 h-3" />
                  {t('Disconnect', 'Отключить', 'Відключити')}
                </button>
              </>
            ) : tgCfg.authStatus !== 'connecting' ? (
              <>
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={async () => {
                    onClearStatus();
                    onError(null);
                    if (tgCfg.authMethod === 'qr') {
                      await handleStartQr('telegram');
                    } else {
                      setTgBusy(true);
                      try {
                        const res = await messengerSyncService.requestTelegramPhoneCode(
                          tgCfg.bridgeUrl,
                          tgCfg.phoneNumber,
                          locale
                        );
                        if (!mountedRef.current) return;
                        refreshMessengersState();
                        if (res.ok && res.phoneCodeHash !== undefined) {
                          setTgCodeHash(res.phoneCodeHash);
                          setTgPhoneStep('code');
                        } else if (res.error) {
                          onError(res.error);
                        }
                      } catch (err) {
                        if (mountedRef.current) {
                          onError(err instanceof Error ? err.message : String(err));
                        }
                      } finally {
                        if (mountedRef.current) setTgBusy(false);
                      }
                    }
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {tgCfg.authMethod === 'qr' ? (
                    <QrCode className="w-3.5 h-3.5" />
                  ) : (
                    <Phone className="w-3.5 h-3.5" />
                  )}
                  {tgCfg.authMethod === 'qr'
                    ? t('Show QR Code', 'Подключить по QR', 'Підключити за QR')
                    : t('Send Code', 'Получить код', 'Отримати код')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushTestMessengerMessage('telegram');
                    onNotify(
                      t(
                        'Test Telegram notice added.',
                        'Тестовое сообщение Telegram добавлено.',
                        'Тестове повідомлення Telegram додано.'
                      )
                    );
                  }}
                  className="h-9 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                >
                  {t('Test notice', 'Тест уведомления', 'Тест сповіщення')}
                </button>
              </>
            ) : null}
          </div>
        </BentoCard>

        {/* WHATSAPP — QR Device Linking */}
        <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#34D399]/15 text-[#34D399] shrink-0">
                  <MessageCircle className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-medium text-ink">WhatsApp</h2>
                  <p className="text-[11px] text-muted truncate">
                    {waCfg.accountLabel ||
                      t(
                        'QR device linking (WAHA bridge)',
                        'Привязка устройства по QR (WAHA)',
                        'Прив’язка пристрою за QR (WAHA)'
                      )}
                  </p>
                </div>
              </div>
              <StatusPill status={waCfg.authStatus} t={t} />
            </div>

            {waCfg.authStatus === 'connecting' ? (
              <div className="bento-inner p-4 flex flex-col items-center text-center gap-2.5">
                <QrCodeBox
                  qrImageUrl={qrSessions.whatsapp?.qrImageUrl}
                  qrText={qrSessions.whatsapp?.qrText}
                  alt="WhatsApp QR"
                />
                <p className="text-[11px] text-muted">
                  {t(
                    'Open WhatsApp on your phone → Linked Devices → Link a Device.',
                    'Откройте WhatsApp на телефоне → Связанные устройства → Привязка устройства.',
                    'Відкрийте WhatsApp на телефоні → Пов’язані пристрої → Прив’язати пристрій.'
                  )}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleStartQr('whatsapp')}
                    className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-ink hover:border-accent-ink/50"
                  >
                    {t('Refresh QR', 'Обновить QR', 'Оновити QR')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelConnecting('whatsapp')}
                    className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-muted hover:text-ink"
                  >
                    {t('Cancel', 'Отмена', 'Скасувати')}
                  </button>
                </div>
              </div>
            ) : waCfg.authStatus === 'connected' ? (
              <div className="bento-inner p-3.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-accent-ink shrink-0" />
                  <span className="truncate font-medium text-ink">
                    {waCfg.accountLabel || 'WhatsApp Web'}
                  </span>
                </div>
                {waCfg.lastSyncAt && (
                  <span className="text-[11px] text-muted tabular-nums shrink-0">
                    {format(new Date(waCfg.lastSyncAt), 'HH:mm')}
                  </span>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-muted leading-relaxed">
                  {t(
                    'Link WhatsApp via QR code through your local WAHA / Baileys bridge daemon.',
                    'Подключите WhatsApp по QR-коду через локальный мост WAHA / Baileys без копирования ключей.',
                    'Підключіть WhatsApp за QR-кодом через локальний міст WAHA / Baileys.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => setShowBridgeUrls((s) => ({ ...s, whatsapp: !s.whatsapp }))}
                  className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${showBridgeUrls.whatsapp ? 'rotate-180' : ''}`}
                  />
                  {t('Local bridge endpoint', 'Адрес локального моста', 'Адреса локального мосту')}
                </button>
                {showBridgeUrls.whatsapp && (
                  <input
                    type="url"
                    value={waCfg.bridgeUrl}
                    onChange={(e) => {
                      messengerSyncService.updateChannelConfig('whatsapp', { bridgeUrl: e.target.value });
                      refreshMessengersState();
                    }}
                    placeholder="http://127.0.0.1:3000"
                    className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                  />
                )}
              </div>
            )}

            {waCfg.lastError && <p className="text-[11px] text-danger break-words">{waCfg.lastError}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {waCfg.authStatus === 'connected' ? (
              <>
                <button
                  type="button"
                  disabled={syncingChannel !== null || messengersSyncing}
                  onClick={() => void handleSyncSingle('whatsapp')}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingChannel === 'whatsapp' ? 'animate-spin' : ''}`} />
                  {t('Sync now', 'Синхронизировать', 'Синхронізувати')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushTestMessengerMessage('whatsapp');
                    onNotify(
                      t(
                        'Test WhatsApp notice added.',
                        'Тестовое сообщение WhatsApp добавлено.',
                        'Тестове повідомлення WhatsApp додано.'
                      )
                    );
                  }}
                  className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                >
                  {t('Test notice', 'Тест уведомления', 'Тест сповіщення')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction({ kind: 'disconnect', channel: 'whatsapp' })}
                  className="ml-auto inline-flex items-center gap-1 h-8 px-2.5 rounded-xl text-xs text-danger hover:bg-danger/10"
                >
                  <Unplug className="w-3 h-3" />
                  {t('Disconnect', 'Отключить', 'Відключити')}
                </button>
              </>
            ) : waCfg.authStatus !== 'connecting' ? (
              <>
                <button
                  type="button"
                  disabled={bridgeChecking}
                  onClick={() => void handleCheckBridge(waCfg.bridgeUrl, 'WhatsApp')}
                  className="h-9 px-3 rounded-xl bg-inset border border-line text-xs text-muted hover:text-ink disabled:opacity-50"
                >
                  {bridgeChecking ? '…' : t('Check bridge', 'Проверить мост', 'Перевірити міст')}
                </button>
                <button
                  type="button"
                  disabled={qrBusyChannel === 'whatsapp'}
                  onClick={() => void handleStartQr('whatsapp')}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  {t('Link via QR Code', 'Подключить по QR', 'Підключити за QR')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushTestMessengerMessage('whatsapp');
                    onNotify(
                      t(
                        'Test WhatsApp notice added.',
                        'Тестовое сообщение WhatsApp добавлено.',
                        'Тестове повідомлення WhatsApp додано.'
                      )
                    );
                  }}
                  className="h-9 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                >
                  {t('Test notice', 'Тест уведомления', 'Тест сповіщення')}
                </button>
              </>
            ) : null}
          </div>
        </BentoCard>

        {/* SIGNAL — QR Device Linking */}
        <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#6366F1]/15 text-[#6366F1] shrink-0">
                  <Shield className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-medium text-ink">Signal</h2>
                  <p className="text-[11px] text-muted truncate">
                    {sigCfg.accountLabel ||
                      t(
                        'QR device linking (signal-cli bridge)',
                        'Привязка устройства по QR (signal-cli)',
                        'Прив’язка пристрою за QR (signal-cli)'
                      )}
                  </p>
                </div>
              </div>
              <StatusPill status={sigCfg.authStatus} t={t} />
            </div>

            {sigCfg.authStatus === 'connecting' ? (
              <div className="bento-inner p-4 flex flex-col items-center text-center gap-2.5">
                <QrCodeBox
                  qrImageUrl={qrSessions.signal?.qrImageUrl}
                  qrText={qrSessions.signal?.qrText}
                  alt="Signal QR"
                />
                <p className="text-[11px] text-muted">
                  {t(
                    'Open Signal → Settings → Linked Devices → Link New Device.',
                    'Откройте Signal → Настройки → Привязанные устройства → Добавить устройство.',
                    'Відкрийте Signal → Налаштування → Пов’язані пристрої → Додати пристрій.'
                  )}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleStartQr('signal')}
                    className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-ink hover:border-accent-ink/50"
                  >
                    {t('Refresh QR', 'Обновить QR', 'Оновити QR')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelConnecting('signal')}
                    className="px-3 py-1.5 rounded-xl bg-card border border-line text-xs text-muted hover:text-ink"
                  >
                    {t('Cancel', 'Отмена', 'Скасувати')}
                  </button>
                </div>
              </div>
            ) : sigCfg.authStatus === 'connected' ? (
              <div className="bento-inner p-3.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-accent-ink shrink-0" />
                  <span className="truncate font-medium text-ink">
                    {sigCfg.accountLabel || sigCfg.phoneNumber}
                  </span>
                </div>
                {sigCfg.lastSyncAt && (
                  <span className="text-[11px] text-muted tabular-nums shrink-0">
                    {format(new Date(sigCfg.lastSyncAt), 'HH:mm')}
                  </span>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-muted leading-relaxed">
                  {t(
                    'Link Signal as a secondary device by scanning a QR code from your local signal-cli REST daemon.',
                    'Привяжите Signal как связанное устройство по QR-коду через локальный демон signal-cli REST API.',
                    'Прив’яжіть Signal як пов’язаний пристрій за QR-кодом через локальний демон signal-cli REST API.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => setShowBridgeUrls((s) => ({ ...s, signal: !s.signal }))}
                  className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${showBridgeUrls.signal ? 'rotate-180' : ''}`}
                  />
                  {t('Local bridge endpoint', 'Адрес локального моста', 'Адреса локального мосту')}
                </button>
                {showBridgeUrls.signal && (
                  <input
                    type="url"
                    value={sigCfg.bridgeUrl}
                    onChange={(e) => {
                      messengerSyncService.updateChannelConfig('signal', { bridgeUrl: e.target.value });
                      refreshMessengersState();
                    }}
                    placeholder="http://127.0.0.1:8080"
                    className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                  />
                )}
              </div>
            )}

            {sigCfg.lastError && <p className="text-[11px] text-danger break-words">{sigCfg.lastError}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {sigCfg.authStatus === 'connected' ? (
              <>
                <button
                  type="button"
                  disabled={syncingChannel !== null || messengersSyncing}
                  onClick={() => void handleSyncSingle('signal')}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingChannel === 'signal' ? 'animate-spin' : ''}`} />
                  {t('Sync now', 'Синхронизировать', 'Синхронізувати')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushTestMessengerMessage('signal');
                    onNotify(
                      t(
                        'Test Signal notice added.',
                        'Тестовое сообщение Signal добавлено.',
                        'Тестове повідомлення Signal додано.'
                      )
                    );
                  }}
                  className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                >
                  {t('Test notice', 'Тест уведомления', 'Тест сповіщення')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction({ kind: 'disconnect', channel: 'signal' })}
                  className="ml-auto inline-flex items-center gap-1 h-8 px-2.5 rounded-xl text-xs text-danger hover:bg-danger/10"
                >
                  <Unplug className="w-3 h-3" />
                  {t('Disconnect', 'Отключить', 'Відключити')}
                </button>
              </>
            ) : sigCfg.authStatus !== 'connecting' ? (
              <>
                <button
                  type="button"
                  disabled={qrBusyChannel === 'signal'}
                  onClick={() => void handleStartQr('signal')}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  {t('Link via QR Code', 'Подключить по QR', 'Підключити за QR')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushTestMessengerMessage('signal');
                    onNotify(
                      t(
                        'Test Signal notice added.',
                        'Тестовое сообщение Signal добавлено.',
                        'Тестове повідомлення Signal додано.'
                      )
                    );
                  }}
                  className="h-9 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                >
                  {t('Test notice', 'Тест уведомления', 'Тест сповіщення')}
                </button>
              </>
            ) : null}
          </div>
        </BentoCard>
      </div>

      <SoftModal
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        title={
          confirmAction?.kind === 'clear_inbox'
            ? t('Clear inbox?', 'Очистить уведомления?', 'Очистити сповіщення?')
            : t('Disconnect channel?', 'Отключить канал?', 'Відключити канал?')
        }
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted">
            {confirmAction?.kind === 'clear_inbox'
              ? t(
                  'All cached notifications in the inbox will be removed.',
                  'Все сохранённые уведомления в ленте будут удалены.',
                  'Усі збережені сповіщення у стрічці буде видалено.'
                )
              : confirmAction?.kind === 'disconnect' && confirmAction.channel === 'gmail'
                ? t(
                    'Disconnecting Gmail also signs out of the unified Google Account (Google Drive + Gmail) and removes tokens from Windows DPAPI vault.',
                    'Отключение Gmail также выйдет из единого аккаунта Google (Google Drive + Gmail) и удалит токены из Windows DPAPI.',
                    'Відключення Gmail також виконає вихід із єдиного акаунта Google (Google Drive + Gmail) і видалить токени з Windows DPAPI.'
                  )
                : t(
                    'Local session tokens for this channel will be removed from Windows DPAPI vault.',
                    'Локальные токены сессии для этого канала будут удалены из Windows DPAPI.',
                    'Локальні токени сесії для цього каналу буде видалено з Windows DPAPI.'
                  )}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmAction(null)}
              className="px-3.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              onClick={() => {
                const action = confirmAction;
                setConfirmAction(null);
                if (!action) return;
                if (action.kind === 'clear_inbox') {
                  clearMessengerMessages();
                  onNotify(t('Inbox cleared.', 'Список уведомлений очищен.', 'Список сповіщень очищено.'));
                } else {
                  void handleDisconnect(action.channel);
                }
              }}
              className="px-3.5 py-1.5 rounded-xl bg-danger text-white text-xs font-medium hover:opacity-90"
            >
              {confirmAction?.kind === 'clear_inbox'
                ? t('Clear', 'Очистить', 'Очистити')
                : t('Disconnect', 'Отключить', 'Відключити')}
            </button>
          </div>
        </div>
      </SoftModal>
    </div>
  );
};
