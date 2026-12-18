import React, { useCallback, useState } from 'react';
import { format } from 'date-fns';
import {
  Eye,
  EyeOff,
  Mail,
  MessageCircle,
  RefreshCw,
  Send,
  Shield,
  Trash2,
} from 'lucide-react';
import { useIntegrations, usePreferences } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SoftSelect } from '../../../components/ui/SoftSelect';
import {
  MessengerChannel,
  messengerSyncService,
  SyncIntervalMinutes,
} from '../../../services/messaging/MessengerSyncService';

interface MessengerSettingsProps {
  onNotify: (msg: string) => void;
  onError: (msg: string | null) => void;
  onClearStatus: () => void;
}

export const MessengerSettings: React.FC<MessengerSettingsProps> = ({
  onNotify,
  onError,
  onClearStatus,
}) => {
  const { locale } = usePreferences();
  const {
    messengersState,
    messengersSyncing,
    refreshMessengersState,
    syncMessengers,
    clearMessengerMessages,
    pushTestMessengerMessage,
  } = useIntegrations();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const [msgSecrets, setMsgSecrets] = useState(() => messengerSyncService.getSecrets());
  const [showMsgSecrets, setShowMsgSecrets] = useState<Record<MessengerChannel, boolean>>({
    telegram: false,
    whatsapp: false,
    signal: false,
    gmail: false,
  });
  const [syncingChannel, setSyncingChannel] = useState<MessengerChannel | null>(null);

  const syncSingleChannel = async (channel: MessengerChannel) => {
    setSyncingChannel(channel);
    onClearStatus();
    onError(null);
    messengerSyncService.updateChannelConfig(channel, { enabled: true });
    refreshMessengersState();
    const res = await syncMessengers(channel);
    setSyncingChannel(null);
    if (res.ok) onNotify(res.message);
    else onError(res.message);
  };

  return (
    <div className="space-y-4">
      <BentoCard className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <RefreshCw className="w-4 h-4 text-accent-ink shrink-0" />
            <span>
              {t(
                'Messengers & Mail Sync',
                'Синхронизация мессенджеров и почты',
                'Синхронізація месенджерів і пошти'
              )}
            </span>
          </div>
          <p className="text-[11px] text-muted mt-0.5">
            {t(
              'Incoming messages appear in Overview → Notifications. Tokens stay locally on this device.',
              'Новые сообщения появляются на «Обзоре» в блоке «Уведомления». Токены хранятся только локально.',
              'Нові повідомлення з’являються на «Огляді» в блоці «Сповіщення». Токени зберігаються лише локально.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="w-36">
            <SoftSelect<string>
              ariaLabel={t('Auto-sync interval', 'Интервал автосинхронизации', 'Інтервал автосинхронізації')}
              value={String(messengersState.pollIntervalMin)}
              onChange={(val) => {
                messengerSyncService.setPollInterval(Number(val) as SyncIntervalMinutes);
                refreshMessengersState();
              }}
              options={[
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
              onClick={() => {
                clearMessengerMessages();
                onNotify(t('Inbox cleared.', 'Список уведомлений очищен.', 'Список сповіщень очищено.'));
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-inset border border-line text-xs text-muted hover:text-ink"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t('Clear inbox', 'Очистить', 'Очистити')}
            </button>
          )}
        </div>
      </BentoCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* Telegram */}
        <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#38BDF8]/15 text-[#38BDF8]">
                  <Send className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-medium text-ink">Telegram</h2>
                  <p className="text-[11px] text-muted">
                    {messengersState.channels.telegram.botUsername
                      ? `${messengersState.channels.telegram.botUsername} · Bot API`
                      : 'Telegram Bot API'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={messengersState.channels.telegram.enabled}
                aria-label="Telegram sync"
                onClick={() => {
                  messengerSyncService.updateChannelConfig('telegram', {
                    enabled: !messengersState.channels.telegram.enabled,
                  });
                  refreshMessengersState();
                }}
                className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                  messengersState.channels.telegram.enabled ? 'bg-accent-ink' : 'bg-line'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                    messengersState.channels.telegram.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-2">
              <div className="relative">
                <input
                  type={showMsgSecrets.telegram ? 'text' : 'password'}
                  value={msgSecrets.telegramBotToken}
                  onChange={(e) => {
                    const next = messengerSyncService.updateSecrets({ telegramBotToken: e.target.value });
                    setMsgSecrets(next);
                  }}
                  placeholder={t('Bot Token (@BotFather)…', 'Bot Token (от @BotFather)…', 'Bot Token (від @BotFather)…')}
                  className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowMsgSecrets((s) => ({ ...s, telegram: !s.telegram }))}
                  aria-label={t('Show token', 'Показать токен', 'Показати токен')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                >
                  {showMsgSecrets.telegram ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <input
                type="text"
                value={messengersState.channels.telegram.chatFilter}
                onChange={(e) => {
                  messengerSyncService.updateChannelConfig('telegram', { chatFilter: e.target.value });
                  refreshMessengersState();
                }}
                placeholder={t(
                  'Optional chat ID or @username filter…',
                  'Опционально: фильтр по Chat ID или @username…',
                  'Опціонально: фільтр за Chat ID або @username…'
                )}
                className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
              />
            </div>

            {messengersState.channels.telegram.lastError && (
              <p className="text-[11px] text-danger break-words">{messengersState.channels.telegram.lastError}</p>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-[10.5px] text-muted flex items-center justify-between">
              <span>{t('Create a bot via @BotFather and paste its token.', 'Создайте бота в @BotFather и вставьте токен.', 'Створіть бота в @BotFather і вставте токен.')}</span>
              {messengersState.channels.telegram.lastSyncAt && (
                <span className="tabular shrink-0 ml-2">
                  {format(new Date(messengersState.channels.telegram.lastSyncAt), 'HH:mm')}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingChannel !== null || messengersSyncing}
                onClick={() => void syncSingleChannel('telegram')}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
              >
                <RefreshCw className={`w-3 h-3 ${syncingChannel === 'telegram' ? 'animate-spin' : ''}`} />
                {t('Test & Sync', 'Проверить и синхр.', 'Перевірити і синхр.')}
              </button>
              <button
                type="button"
                onClick={() => {
                  pushTestMessengerMessage('telegram');
                  onNotify(t('Test Telegram message added to Overview.', 'Тестовое сообщение Telegram добавлено в «Обзор».', 'Тестове повідомлення Telegram додано в «Огляд».'));
                }}
                className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
              >
                {t('Test notice', 'Тест-СМС', 'Тест-СМС')}
              </button>
              <button
                type="button"
                onClick={() => {
                  messengerSyncService.disconnectChannel('telegram');
                  setMsgSecrets(messengerSyncService.getSecrets());
                  refreshMessengersState();
                }}
                className="ml-auto h-8 px-2.5 rounded-xl text-xs text-muted hover:text-danger"
              >
                {t('Reset', 'Сбросить', 'Скинути')}
              </button>
            </div>
          </div>
        </BentoCard>

        {/* WhatsApp */}
        <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#34D399]/15 text-[#34D399]">
                  <MessageCircle className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-medium text-ink">WhatsApp</h2>
                  <p className="text-[11px] text-muted">
                    {messengersState.channels.whatsapp.instanceLabel || 'Cloud API / WAHA Bridge'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={messengersState.channels.whatsapp.enabled}
                aria-label="WhatsApp sync"
                onClick={() => {
                  messengerSyncService.updateChannelConfig('whatsapp', {
                    enabled: !messengersState.channels.whatsapp.enabled,
                  });
                  refreshMessengersState();
                }}
                className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                  messengersState.channels.whatsapp.enabled ? 'bg-accent-ink' : 'bg-line'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                    messengersState.channels.whatsapp.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-2">
              <input
                type="url"
                value={messengersState.channels.whatsapp.endpointUrl}
                onChange={(e) => {
                  messengerSyncService.updateChannelConfig('whatsapp', { endpointUrl: e.target.value });
                  refreshMessengersState();
                }}
                placeholder={t(
                  'Bridge or API URL (https://... or http://localhost:3000/...)',
                  'URL моста или API (https://... или http://localhost:3000/...)',
                  'URL мосту або API (https://... чи http://localhost:3000/...)'
                )}
                className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
              />
              <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-2">
                <input
                  type="text"
                  value={messengersState.channels.whatsapp.authHeader}
                  onChange={(e) => {
                    messengerSyncService.updateChannelConfig('whatsapp', { authHeader: e.target.value });
                    refreshMessengersState();
                  }}
                  placeholder="Authorization"
                  className="h-9 rounded-xl bg-inset border border-line px-2.5 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                />
                <div className="relative">
                  <input
                    type={showMsgSecrets.whatsapp ? 'text' : 'password'}
                    value={msgSecrets.whatsappApiToken}
                    onChange={(e) => {
                      const next = messengerSyncService.updateSecrets({ whatsappApiToken: e.target.value });
                      setMsgSecrets(next);
                    }}
                    placeholder={t('API Key / Bearer token…', 'API ключ / Bearer токен…', 'API ключ / Bearer токен…')}
                    className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMsgSecrets((s) => ({ ...s, whatsapp: !s.whatsapp }))}
                    aria-label={t('Show token', 'Показать токен', 'Показати токен')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  >
                    {showMsgSecrets.whatsapp ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            {messengersState.channels.whatsapp.lastError && (
              <p className="text-[11px] text-danger break-words">{messengersState.channels.whatsapp.lastError}</p>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-[10.5px] text-muted flex items-center justify-between">
              <span>{t('Supports WAHA, Green-API or any JSON webhook feed.', 'Поддерживает WAHA, Green-API или JSON-фид сообщений.', 'Підтримує WAHA, Green-API або JSON-фід повідомлень.')}</span>
              {messengersState.channels.whatsapp.lastSyncAt && (
                <span className="tabular shrink-0 ml-2">
                  {format(new Date(messengersState.channels.whatsapp.lastSyncAt), 'HH:mm')}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingChannel !== null || messengersSyncing}
                onClick={() => void syncSingleChannel('whatsapp')}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
              >
                <RefreshCw className={`w-3 h-3 ${syncingChannel === 'whatsapp' ? 'animate-spin' : ''}`} />
                {t('Test & Sync', 'Проверить и синхр.', 'Перевірити і синхр.')}
              </button>
              <button
                type="button"
                onClick={() => {
                  pushTestMessengerMessage('whatsapp');
                  onNotify(t('Test WhatsApp message added to Overview.', 'Тестовое сообщение WhatsApp добавлено в «Обзор».', 'Тестове повідомлення WhatsApp додано в «Огляд».'));
                }}
                className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
              >
                {t('Test notice', 'Тест-СМС', 'Тест-СМС')}
              </button>
              <button
                type="button"
                onClick={() => {
                  messengerSyncService.disconnectChannel('whatsapp');
                  setMsgSecrets(messengerSyncService.getSecrets());
                  refreshMessengersState();
                }}
                className="ml-auto h-8 px-2.5 rounded-xl text-xs text-muted hover:text-danger"
              >
                {t('Reset', 'Сбросить', 'Скинути')}
              </button>
            </div>
          </div>
        </BentoCard>

        {/* Signal */}
        <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#6366F1]/15 text-[#6366F1]">
                  <Shield className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-medium text-ink">Signal</h2>
                  <p className="text-[11px] text-muted">signal-cli REST API</p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={messengersState.channels.signal.enabled}
                aria-label="Signal sync"
                onClick={() => {
                  messengerSyncService.updateChannelConfig('signal', {
                    enabled: !messengersState.channels.signal.enabled,
                  });
                  refreshMessengersState();
                }}
                className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                  messengersState.channels.signal.enabled ? 'bg-accent-ink' : 'bg-line'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                    messengersState.channels.signal.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-2">
              <input
                type="url"
                value={messengersState.channels.signal.bridgeUrl}
                onChange={(e) => {
                  messengerSyncService.updateChannelConfig('signal', { bridgeUrl: e.target.value });
                  refreshMessengersState();
                }}
                placeholder="http://127.0.0.1:8080"
                className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={messengersState.channels.signal.phoneNumber}
                  onChange={(e) => {
                    messengerSyncService.updateChannelConfig('signal', { phoneNumber: e.target.value });
                    refreshMessengersState();
                  }}
                  placeholder="+380..."
                  className="h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                />
                <div className="relative">
                  <input
                    type={showMsgSecrets.signal ? 'text' : 'password'}
                    value={msgSecrets.signalApiToken}
                    onChange={(e) => {
                      const next = messengerSyncService.updateSecrets({ signalApiToken: e.target.value });
                      setMsgSecrets(next);
                    }}
                    placeholder={t('Auth token (optional)', 'Токен (опц.)', 'Токен (опц.)')}
                    className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMsgSecrets((s) => ({ ...s, signal: !s.signal }))}
                    aria-label={t('Show token', 'Показать токен', 'Показати токен')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  >
                    {showMsgSecrets.signal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            {messengersState.channels.signal.lastError && (
              <p className="text-[11px] text-danger break-words">{messengersState.channels.signal.lastError}</p>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-[10.5px] text-muted flex items-center justify-between">
              <span>{t('Polls /v1/receive/<number> on your local or HTTPS bridge.', 'Опрашивает /v1/receive/<номер> вашего signal-cli моста.', 'Опитує /v1/receive/<номер> вашого signal-cli мосту.')}</span>
              {messengersState.channels.signal.lastSyncAt && (
                <span className="tabular shrink-0 ml-2">
                  {format(new Date(messengersState.channels.signal.lastSyncAt), 'HH:mm')}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingChannel !== null || messengersSyncing}
                onClick={() => void syncSingleChannel('signal')}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
              >
                <RefreshCw className={`w-3 h-3 ${syncingChannel === 'signal' ? 'animate-spin' : ''}`} />
                {t('Test & Sync', 'Проверить и синхр.', 'Перевірити і синхр.')}
              </button>
              <button
                type="button"
                onClick={() => {
                  pushTestMessengerMessage('signal');
                  onNotify(t('Test Signal message added to Overview.', 'Тестовое сообщение Signal добавлено в «Обзор».', 'Тестове повідомлення Signal додано в «Огляд».'));
                }}
                className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
              >
                {t('Test notice', 'Тест-СМС', 'Тест-СМС')}
              </button>
              <button
                type="button"
                onClick={() => {
                  messengerSyncService.disconnectChannel('signal');
                  setMsgSecrets(messengerSyncService.getSecrets());
                  refreshMessengersState();
                }}
                className="ml-auto h-8 px-2.5 rounded-xl text-xs text-muted hover:text-danger"
              >
                {t('Reset', 'Сбросить', 'Скинути')}
              </button>
            </div>
          </div>
        </BentoCard>

        {/* Gmail */}
        <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#F87171]/15 text-[#F87171]">
                  <Mail className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-medium text-ink">Gmail</h2>
                  <p className="text-[11px] text-muted">
                    {messengersState.channels.gmail.mode === 'app_password'
                      ? 'Atom Inbox Feed (App Password)'
                      : 'Gmail REST API (OAuth Bearer)'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-full bg-inset border border-line p-0.5 text-[10.5px]">
                  {(['app_password', 'oauth'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        messengerSyncService.updateChannelConfig('gmail', { mode: m });
                        refreshMessengersState();
                      }}
                      className={`px-2 py-0.5 rounded-full transition-colors ${
                        messengersState.channels.gmail.mode === m ? 'bg-card text-ink shadow-sm' : 'text-muted'
                      }`}
                    >
                      {m === 'app_password' ? 'App Pass' : 'OAuth'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={messengersState.channels.gmail.enabled}
                  aria-label="Gmail sync"
                  onClick={() => {
                    messengerSyncService.updateChannelConfig('gmail', {
                      enabled: !messengersState.channels.gmail.enabled,
                    });
                    refreshMessengersState();
                  }}
                  className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                    messengersState.channels.gmail.enabled ? 'bg-accent-ink' : 'bg-line'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                      messengersState.channels.gmail.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>
            </div>

            {messengersState.channels.gmail.mode === 'app_password' ? (
              <div className="space-y-2">
                <input
                  type="email"
                  value={messengersState.channels.gmail.email}
                  onChange={(e) => {
                    messengerSyncService.updateChannelConfig('gmail', { email: e.target.value });
                    refreshMessengersState();
                  }}
                  placeholder="name@gmail.com"
                  className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                />
                <div className="relative">
                  <input
                    type={showMsgSecrets.gmail ? 'text' : 'password'}
                    value={msgSecrets.gmailAppPassword}
                    onChange={(e) => {
                      const next = messengerSyncService.updateSecrets({ gmailAppPassword: e.target.value });
                      setMsgSecrets(next);
                    }}
                    placeholder={t('16-char Google App Password…', '16-значный пароль приложений Google…', '16-значний пароль додатків Google…')}
                    className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMsgSecrets((s) => ({ ...s, gmail: !s.gmail }))}
                    aria-label={t('Show password', 'Показать пароль', 'Показати пароль')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  >
                    {showMsgSecrets.gmail ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            ) : (
              <div className="relative">
                <input
                  type={showMsgSecrets.gmail ? 'text' : 'password'}
                  value={msgSecrets.gmailOauthToken}
                  onChange={(e) => {
                    const next = messengerSyncService.updateSecrets({ gmailOauthToken: e.target.value });
                    setMsgSecrets(next);
                  }}
                  placeholder="OAuth 2.0 Bearer access token…"
                  className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowMsgSecrets((s) => ({ ...s, gmail: !s.gmail }))}
                  aria-label={t('Show token', 'Показать токен', 'Показати токен')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                >
                  {showMsgSecrets.gmail ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}

            {messengersState.channels.gmail.lastError && (
              <p className="text-[11px] text-danger break-words">{messengersState.channels.gmail.lastError}</p>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-[10.5px] text-muted flex items-center justify-between">
              <span>{t('Create an App Password in Google Account → Security.', 'Создайте пароль приложения в Google Аккаунт → Безопасность.', 'Створіть пароль додатка в Google Акаунт → Безпека.')}</span>
              {messengersState.channels.gmail.lastSyncAt && (
                <span className="tabular shrink-0 ml-2">
                  {format(new Date(messengersState.channels.gmail.lastSyncAt), 'HH:mm')}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingChannel !== null || messengersSyncing}
                onClick={() => void syncSingleChannel('gmail')}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
              >
                <RefreshCw className={`w-3 h-3 ${syncingChannel === 'gmail' ? 'animate-spin' : ''}`} />
                {t('Test & Sync', 'Проверить и синхр.', 'Перевірити і синхр.')}
              </button>
              <button
                type="button"
                onClick={() => {
                  pushTestMessengerMessage('gmail');
                  onNotify(t('Test Gmail notification added to Overview.', 'Тестовое письмо Gmail добавлено в «Обзор».', 'Тестовий лист Gmail додано в «Огляд».'));
                }}
                className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
              >
                {t('Test notice', 'Тест-СМС', 'Тест-СМС')}
              </button>
              <button
                type="button"
                onClick={() => {
                  messengerSyncService.disconnectChannel('gmail');
                  setMsgSecrets(messengerSyncService.getSecrets());
                  refreshMessengersState();
                }}
                className="ml-auto h-8 px-2.5 rounded-xl text-xs text-muted hover:text-danger"
              >
                {t('Reset', 'Сбросить', 'Скинути')}
              </button>
            </div>
          </div>
        </BentoCard>
      </div>
    </div>
  );
};
