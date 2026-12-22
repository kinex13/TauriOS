import { tr } from '../../app/i18n';
import { Locale } from '../../app/navigation';
import { isTauriRuntime } from '../../db/client';
import {
  ChannelAuthStatus,
  gmailOAuthConnector,
  LocalBridgeConnector,
  QrLinkSession,
  QrPollResult,
  signalBridgeConnector,
  telegramAuthConnector,
  TelegramVerifyResult,
  whatsappBridgeConnector,
} from './BridgeConnector';
import { SECRET_KEYS, secureSecretStore } from './SecureSecretStore';

export type MessengerChannel = 'telegram' | 'whatsapp' | 'signal' | 'gmail';
export type SyncIntervalMinutes = 'startup' | 0 | 1 | 5 | 15;
export type { ChannelAuthStatus, QrLinkSession, QrPollResult, TelegramVerifyResult };

export interface MessengerMessage {
  id: string;
  channel: MessengerChannel;
  sender: string;
  subject?: string;
  text: string;
  receivedAt: string;
  read: boolean;
}

export interface ChannelConnectionConfig {
  enabled: boolean;
  authStatus: ChannelAuthStatus;
  accountLabel: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface TelegramConfig extends ChannelConnectionConfig {
  authMethod: 'phone' | 'qr';
  bridgeUrl: string;
  phoneNumber: string;
  chatFilter: string;
}

export interface WhatsAppConfig extends ChannelConnectionConfig {
  bridgeUrl: string;
}

export interface SignalConfig extends ChannelConnectionConfig {
  bridgeUrl: string;
  phoneNumber: string;
}

export interface GmailConfig extends ChannelConnectionConfig {
  oauthClientId: string;
  email: string;
}

export interface MessengerSyncState {
  channels: {
    telegram: TelegramConfig;
    whatsapp: WhatsAppConfig;
    signal: SignalConfig;
    gmail: GmailConfig;
  };
  pollIntervalMin: SyncIntervalMinutes;
  messages: MessengerMessage[];
}

const STATE_KEY = 'lifeos_messenger_state_v1';
const LEGACY_SECRETS_KEY = 'lifeos_messenger_secrets_v1';
const MAX_MESSAGES = 50;

function defaultState(): MessengerSyncState {
  return {
    channels: {
      telegram: {
        enabled: false,
        authStatus: 'disconnected',
        accountLabel: null,
        authMethod: 'phone',
        bridgeUrl: 'http://127.0.0.1:8081',
        phoneNumber: '',
        chatFilter: '',
        lastSyncAt: null,
        lastError: null,
      },
      whatsapp: {
        enabled: false,
        authStatus: 'disconnected',
        accountLabel: null,
        bridgeUrl: 'http://127.0.0.1:3000',
        lastSyncAt: null,
        lastError: null,
      },
      signal: {
        enabled: false,
        authStatus: 'disconnected',
        accountLabel: null,
        bridgeUrl: 'http://127.0.0.1:8080',
        phoneNumber: '',
        lastSyncAt: null,
        lastError: null,
      },
      gmail: {
        enabled: false,
        authStatus: 'disconnected',
        accountLabel: null,
        oauthClientId: '',
        email: '',
        lastSyncAt: null,
        lastError: null,
      },
    },
    pollIntervalMin: 'startup',
    messages: [],
  };
}

function normalizeStatus(raw: unknown, enabled: boolean): ChannelAuthStatus {
  if (raw === 'disconnected' || raw === 'connecting' || raw === 'connected' || raw === 'error') {
    return raw === 'connecting' ? 'disconnected' : raw;
  }
  return enabled ? 'connected' : 'disconnected';
}

function readState(): MessengerSyncState {
  const base = defaultState();
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<MessengerSyncState> & {
      channels?: {
        telegram?: Partial<TelegramConfig> & { botUsername?: string | null };
        whatsapp?: Partial<WhatsAppConfig> & { endpointUrl?: string; instanceLabel?: string };
        signal?: Partial<SignalConfig>;
        gmail?: Partial<GmailConfig>;
      };
    };
    const ch = parsed.channels;
    const interval = parsed.pollIntervalMin;
    const pollIntervalMin: SyncIntervalMinutes =
      interval === 'startup' || interval === 0 || interval === 1 || interval === 5 || interval === 15
        ? interval
        : 'startup';

    const tgRaw = ch?.telegram;
    const waRaw = ch?.whatsapp;
    const sigRaw = ch?.signal;
    const gmRaw = ch?.gmail;

    const tgEnabled = Boolean(tgRaw?.enabled);
    const waEnabled = Boolean(waRaw?.enabled);
    const sigEnabled = Boolean(sigRaw?.enabled);
    const gmEnabled = Boolean(gmRaw?.enabled);

    return {
      channels: {
        telegram: {
          ...base.channels.telegram,
          ...(tgRaw ?? {}),
          authMethod: tgRaw?.authMethod === 'qr' ? 'qr' : 'phone',
          authStatus: normalizeStatus(tgRaw?.authStatus, tgEnabled),
          accountLabel: tgRaw?.accountLabel ?? tgRaw?.botUsername ?? null,
        },
        whatsapp: {
          ...base.channels.whatsapp,
          ...(waRaw ?? {}),
          bridgeUrl: waRaw?.bridgeUrl || waRaw?.endpointUrl || base.channels.whatsapp.bridgeUrl,
          authStatus: normalizeStatus(waRaw?.authStatus, waEnabled),
          accountLabel: waRaw?.accountLabel ?? waRaw?.instanceLabel ?? null,
        },
        signal: {
          ...base.channels.signal,
          ...(sigRaw ?? {}),
          authStatus: normalizeStatus(sigRaw?.authStatus, sigEnabled),
          accountLabel: sigRaw?.accountLabel ?? (sigRaw?.phoneNumber || null),
        },
        gmail: {
          ...base.channels.gmail,
          ...(gmRaw ?? {}),
          authStatus: normalizeStatus(gmRaw?.authStatus, gmEnabled),
          accountLabel: gmRaw?.accountLabel ?? (gmRaw?.email || null),
        },
      },
      pollIntervalMin,
      messages: Array.isArray(parsed.messages)
        ? parsed.messages
            .filter((m): m is MessengerMessage =>
              Boolean(
                m && typeof m.id === 'string' && typeof m.channel === 'string' && typeof m.text === 'string'
              )
            )
            .slice(0, MAX_MESSAGES)
        : [],
    };
  } catch {
    return base;
  }
}

function saveState(state: MessengerSyncState): void {
  try {
    const trimmed: MessengerSyncState = {
      ...state,
      messages: state.messages.slice(0, MAX_MESSAGES),
    };
    localStorage.setItem(STATE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage failures
  }
}

function mergeMessages(
  existing: MessengerMessage[],
  incoming: MessengerMessage[]
): {
  merged: MessengerMessage[];
  addedCount: number;
} {
  const byId = new Map<string, MessengerMessage>();
  for (const msg of existing) {
    byId.set(msg.id, msg);
  }
  let addedCount = 0;
  for (const msg of incoming) {
    if (!byId.has(msg.id)) {
      byId.set(msg.id, msg);
      addedCount += 1;
    }
  }
  const merged = Array.from(byId.values())
    .sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime())
    .slice(0, MAX_MESSAGES);
  return { merged, addedCount };
}

function formatBridgeError(
  err: unknown,
  channel: MessengerChannel,
  bridgeUrl: string,
  locale: Locale
): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : String(err);
  if (raw === 'BRIDGE_REQUIRES_TAURI') {
    return tr(
      locale,
      'Authorization requires the Tauri Desktop app.',
      'Авторизация работает в десктопном приложении Tauri.',
      'Авторизація працює у десктопному додатку Tauri.'
    );
  }
  if (raw === 'BRIDGE_URL_MISSING') {
    return tr(
      locale,
      'Specify local bridge URL.',
      'Укажите URL локального моста.',
      'Вкажіть URL локального мосту.'
    );
  }
  if (
    raw.includes('Network error') ||
    raw.includes('tcp connect error') ||
    raw.includes('Connection refused')
  ) {
    const hint =
      channel === 'whatsapp'
        ? 'WAHA / WhatsApp bridge'
        : channel === 'signal'
          ? 'signal-cli-rest-api'
          : 'Telegram bridge';
    return tr(
      locale,
      `Local ${hint} is not responding at ${bridgeUrl}. Start the bridge daemon and try again.`,
      `Локальный демон (${hint}) не отвечает по адресу ${bridgeUrl}. Запустите мост и повторите попытку.`,
      `Локальний демон (${hint}) не відповідає за адресою ${bridgeUrl}. Запустіть міст і спробуйте знову.`
    );
  }
  if (raw.includes('AUTH_ERROR')) {
    return tr(
      locale,
      'Session expired or unauthorized. Reconnect the account.',
      'Сессия истекла или отклонена. Подключите аккаунт заново.',
      'Сесія завершилась або відхилена. Підключіть акаунт знову.'
    );
  }
  return raw;
}

function getBridgeConnector(channel: 'telegram' | 'whatsapp' | 'signal'): LocalBridgeConnector {
  if (channel === 'whatsapp') return whatsappBridgeConnector;
  if (channel === 'signal') return signalBridgeConnector;
  return telegramAuthConnector;
}

class MessengerSyncService {
  private syncingChannels = new Set<MessengerChannel>();
  private batchSyncing = false;

  isBusy(channel?: MessengerChannel): boolean {
    if (channel) return this.syncingChannels.has(channel);
    return this.batchSyncing || this.syncingChannels.size > 0;
  }

  getState(): MessengerSyncState {
    return readState();
  }

  /**
   * One-time migration: moves any legacy plain-text tokens from localStorage
   * into the Rust DPAPI vault, then deletes the legacy localStorage entry.
   */
  async migrateLegacySecrets(): Promise<void> {
    try {
      const raw = localStorage.getItem(LEGACY_SECRETS_KEY);
      if (!raw) return;
      const legacy = JSON.parse(raw) as Record<string, string | undefined>;
      if (legacy.telegramBotToken?.trim()) {
        await secureSecretStore.set(SECRET_KEYS.telegramSession, legacy.telegramBotToken.trim());
      }
      if (legacy.whatsappApiToken?.trim()) {
        await secureSecretStore.set(SECRET_KEYS.whatsappSession, legacy.whatsappApiToken.trim());
      }
      if (legacy.signalApiToken?.trim()) {
        await secureSecretStore.set(SECRET_KEYS.signalSession, legacy.signalApiToken.trim());
      }
      localStorage.removeItem(LEGACY_SECRETS_KEY);
    } catch {
      try {
        localStorage.removeItem(LEGACY_SECRETS_KEY);
      } catch {
        // ignore
      }
    }
  }

  updateChannelConfig<K extends MessengerChannel>(
    channel: K,
    patch: Partial<MessengerSyncState['channels'][K]>
  ): MessengerSyncState {
    const state = readState();
    state.channels[channel] = {
      ...state.channels[channel],
      ...patch,
    };
    saveState(state);
    return state;
  }

  setPollInterval(minutes: SyncIntervalMinutes): MessengerSyncState {
    const state = readState();
    state.pollIntervalMin = minutes;
    saveState(state);
    return state;
  }

  async hasGmailOAuthSecret(): Promise<boolean> {
    const st = await secureSecretStore.status([SECRET_KEYS.gmailOauth]);
    return Boolean(st[SECRET_KEYS.gmailOauth]);
  }

  async getGmailClientSecretExists(): Promise<boolean> {
    const st = await secureSecretStore.status([SECRET_KEYS.gmailClientSecret]);
    return Boolean(st[SECRET_KEYS.gmailClientSecret]);
  }

  async saveGmailOAuthAppConfig(clientId: string, clientSecret?: string): Promise<MessengerSyncState> {
    const next = this.updateChannelConfig('gmail', { oauthClientId: clientId.trim() });
    if (clientSecret !== undefined) {
      if (clientSecret.trim()) {
        await secureSecretStore.set(SECRET_KEYS.gmailClientSecret, clientSecret.trim());
      } else {
        await secureSecretStore.delete(SECRET_KEYS.gmailClientSecret);
      }
    }
    return next;
  }

  async startGmailOAuth(
    clientId: string,
    clientSecret: string | undefined,
    locale: Locale = 'ru'
  ): Promise<{ ok: boolean; email?: string; message: string }> {
    const cleanId = clientId.trim();
    if (!cleanId) {
      const msg = tr(
        locale,
        'Enter your Google Desktop OAuth Client ID first.',
        'Сначала укажите Google OAuth Client ID (Desktop app).',
        'Спочатку вкажіть Google OAuth Client ID (Desktop app).'
      );
      this.updateChannelConfig('gmail', { authStatus: 'error', lastError: msg });
      return { ok: false, message: msg };
    }

    await this.saveGmailOAuthAppConfig(cleanId, clientSecret);
    this.updateChannelConfig('gmail', {
      authStatus: 'connecting',
      lastError: null,
    });

    try {
      const storedSecret =
        clientSecret?.trim() || (await secureSecretStore.get(SECRET_KEYS.gmailClientSecret)) || undefined;
      const res = await gmailOAuthConnector.startOAuth(cleanId, storedSecret);
      this.updateChannelConfig('gmail', {
        enabled: true,
        authStatus: 'connected',
        email: res.email,
        accountLabel: res.email,
        lastError: null,
      });
      return {
        ok: true,
        email: res.email,
        message: `${tr(locale, 'Gmail connected:', 'Gmail подключён:', 'Gmail підключено:')} ${res.email}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const cancelled = msg.toLowerCase().includes('cancelled');
      this.updateChannelConfig('gmail', {
        enabled: false,
        authStatus: cancelled ? 'disconnected' : 'error',
        lastError: cancelled ? null : msg,
      });
      return { ok: false, message: msg };
    }
  }

  async cancelGmailOAuth(): Promise<MessengerSyncState> {
    await gmailOAuthConnector.cancelOAuth();
    return this.updateChannelConfig('gmail', {
      authStatus: 'disconnected',
      lastError: null,
    });
  }

  async requestTelegramPhoneCode(
    bridgeUrl: string,
    phoneNumber: string,
    locale: Locale = 'ru'
  ): Promise<{ ok: boolean; phoneCodeHash?: string; error?: string }> {
    const cleanPhone = phoneNumber.trim();
    if (!cleanPhone) {
      return {
        ok: false,
        error: tr(locale, 'Enter phone number.', 'Введите номер телефона.', 'Введіть номер телефону.'),
      };
    }
    this.updateChannelConfig('telegram', {
      bridgeUrl: bridgeUrl.trim(),
      phoneNumber: cleanPhone,
      authMethod: 'phone',
      authStatus: 'connecting',
      lastError: null,
    });
    try {
      const res = await telegramAuthConnector.requestPhoneCode(bridgeUrl, cleanPhone);
      return { ok: true, phoneCodeHash: res.phoneCodeHash };
    } catch (err) {
      const msg = formatBridgeError(err, 'telegram', bridgeUrl, locale);
      this.updateChannelConfig('telegram', {
        authStatus: 'error',
        lastError: msg,
      });
      return { ok: false, error: msg };
    }
  }

  async verifyTelegramPhoneCode(
    bridgeUrl: string,
    phoneNumber: string,
    code: string,
    phoneCodeHash: string,
    password2fa: string | undefined,
    locale: Locale = 'ru'
  ): Promise<TelegramVerifyResult> {
    try {
      const res = await telegramAuthConnector.verifyPhoneCode(
        bridgeUrl,
        phoneNumber,
        code,
        phoneCodeHash,
        password2fa
      );
      if (res.status === 'awaiting_2fa') {
        return res;
      }
      if (res.status === 'connected') {
        if (res.sessionToken) {
          await secureSecretStore.set(SECRET_KEYS.telegramSession, res.sessionToken);
        }
        this.updateChannelConfig('telegram', {
          enabled: true,
          authStatus: 'connected',
          accountLabel: res.accountLabel || phoneNumber.trim(),
          lastError: null,
        });
      }
      return res;
    } catch (err) {
      const msg = formatBridgeError(err, 'telegram', bridgeUrl, locale);
      this.updateChannelConfig('telegram', {
        authStatus: 'error',
        lastError: msg,
      });
      return { status: 'error', message: msg };
    }
  }

  async startQrLinking(
    channel: 'telegram' | 'whatsapp' | 'signal',
    bridgeUrl: string,
    locale: Locale = 'ru'
  ): Promise<{ ok: boolean; session?: QrLinkSession; error?: string }> {
    const cleanUrl = bridgeUrl.trim();
    this.updateChannelConfig(channel, {
      bridgeUrl: cleanUrl,
      ...(channel === 'telegram' ? { authMethod: 'qr' as const } : {}),
      authStatus: 'connecting',
      lastError: null,
    });
    try {
      const connector = getBridgeConnector(channel);
      const session = await connector.startQrLinking(cleanUrl);
      return { ok: true, session };
    } catch (err) {
      const msg = formatBridgeError(err, channel, cleanUrl, locale);
      this.updateChannelConfig(channel, {
        authStatus: 'error',
        lastError: msg,
      });
      return { ok: false, error: msg };
    }
  }

  async pollQrLinking(
    channel: 'telegram' | 'whatsapp' | 'signal',
    bridgeUrl: string,
    sessionId: string,
    locale: Locale = 'ru'
  ): Promise<QrPollResult> {
    try {
      const connector = getBridgeConnector(channel);
      const res = await connector.pollLinkStatus(bridgeUrl, sessionId);
      if (res.status === 'connected') {
        const secretKey =
          channel === 'telegram'
            ? SECRET_KEYS.telegramSession
            : channel === 'whatsapp'
              ? SECRET_KEYS.whatsappSession
              : SECRET_KEYS.signalSession;
        if (res.sessionToken) {
          await secureSecretStore.set(secretKey, res.sessionToken);
        }
        this.updateChannelConfig(channel, {
          enabled: true,
          authStatus: 'connected',
          accountLabel: res.accountLabel || channel,
          ...(channel === 'signal' && res.accountLabel ? { phoneNumber: res.accountLabel } : {}),
          lastError: null,
        });
      } else if (res.status === 'expired' || res.status === 'error') {
        this.updateChannelConfig(channel, {
          authStatus: 'error',
          lastError:
            res.message ||
            tr(locale, 'QR session expired.', 'Срок действия QR истёк.', 'Термін дії QR минув.'),
        });
      }
      return res;
    } catch (err) {
      const msg = formatBridgeError(err, channel, bridgeUrl, locale);
      return { status: 'error', message: msg };
    }
  }

  cancelConnecting(channel: MessengerChannel): MessengerSyncState {
    if (channel === 'gmail') {
      void gmailOAuthConnector.cancelOAuth();
    }
    return this.updateChannelConfig(channel, {
      authStatus: 'disconnected',
      lastError: null,
    });
  }

  async disconnectChannel(channel: MessengerChannel): Promise<MessengerSyncState> {
    const state = readState();
    const defaults = defaultState();

    if (channel === 'telegram') {
      await telegramAuthConnector.disconnect(state.channels.telegram.bridgeUrl);
      await secureSecretStore.delete(SECRET_KEYS.telegramSession);
      state.channels.telegram = {
        ...defaults.channels.telegram,
        bridgeUrl: state.channels.telegram.bridgeUrl,
      };
    } else if (channel === 'whatsapp') {
      await whatsappBridgeConnector.disconnect(state.channels.whatsapp.bridgeUrl);
      await secureSecretStore.delete(SECRET_KEYS.whatsappSession);
      state.channels.whatsapp = {
        ...defaults.channels.whatsapp,
        bridgeUrl: state.channels.whatsapp.bridgeUrl,
      };
    } else if (channel === 'signal') {
      await signalBridgeConnector.disconnect();
      await secureSecretStore.delete(SECRET_KEYS.signalSession);
      state.channels.signal = { ...defaults.channels.signal, bridgeUrl: state.channels.signal.bridgeUrl };
    } else {
      await gmailOAuthConnector.cancelOAuth();
      await secureSecretStore.delete(SECRET_KEYS.gmailOauth);
      state.channels.gmail = {
        ...defaults.channels.gmail,
        oauthClientId: state.channels.gmail.oauthClientId,
      };
    }

    saveState(state);
    return state;
  }

  markRead(id: string): MessengerSyncState {
    const state = readState();
    state.messages = state.messages.map((m) => (m.id === id ? { ...m, read: true } : m));
    saveState(state);
    return state;
  }

  markAllRead(): MessengerSyncState {
    const state = readState();
    state.messages = state.messages.map((m) => ({ ...m, read: true }));
    saveState(state);
    return state;
  }

  dismissMessage(id: string): MessengerSyncState {
    const state = readState();
    state.messages = state.messages.filter((m) => m.id !== id);
    saveState(state);
    return state;
  }

  clearMessages(): MessengerSyncState {
    const state = readState();
    state.messages = [];
    saveState(state);
    return state;
  }

  pushTestMessage(channel: MessengerChannel, locale: Locale = 'ru'): MessengerSyncState {
    const state = readState();
    const samples: Record<MessengerChannel, { sender: string; subject?: string; text: string }> = {
      telegram: {
        sender: 'Alex · Telegram',
        text: tr(
          locale,
          'Can you check the design review notes before 18:00?',
          'Посмотри правки по макету до 18:00, пожалуйста.',
          'Переглянь правки по макету до 18:00, будь ласка.'
        ),
      },
      whatsapp: {
        sender: '+380 67 ••• 42 10',
        text: tr(
          locale,
          'Delivery scheduled for tomorrow between 11:00 and 13:00.',
          'Доставка запланирована на завтра с 11:00 до 13:00.',
          'Доставка запланована на завтра з 11:00 до 13:00.'
        ),
      },
      signal: {
        sender: 'Security Team · Signal',
        text: tr(
          locale,
          'Keys verified. Weekly sync starts in 15 minutes.',
          'Ключи подтверждены. Еженедельный созвон через 15 минут.',
          'Ключі підтверджено. Щотижневий дзвінок через 15 хвилин.'
        ),
      },
      gmail: {
        sender: 'Billing · Gmail',
        subject: tr(
          locale,
          'Monthly invoice ready',
          'Счёт за месяц сформирован',
          'Рахунок за місяць сформовано'
        ),
        text: tr(
          locale,
          'Your cloud hosting statement for this period is available.',
          'Выписка и счёт за облачный хостинг за текущий период готовы.',
          'Виписка та рахунок за хмарний хостинг за поточний період готові.'
        ),
      },
    };

    const sample = samples[channel];
    const msg: MessengerMessage = {
      id: `test:${channel}:${Date.now()}`,
      channel,
      sender: sample.sender,
      subject: sample.subject,
      text: sample.text,
      receivedAt: new Date().toISOString(),
      read: false,
    };
    const { merged } = mergeMessages(state.messages, [msg]);
    state.messages = merged;
    saveState(state);
    return state;
  }

  async syncChannel(
    channel: MessengerChannel,
    locale: Locale = 'ru'
  ): Promise<{ ok: boolean; addedCount: number; message: string }> {
    if (this.syncingChannels.has(channel)) {
      return {
        ok: false,
        addedCount: 0,
        message: tr(
          locale,
          'Channel sync is already running.',
          'Синхронизация канала уже выполняется.',
          'Синхронізація каналу вже триває.'
        ),
      };
    }
    this.syncingChannels.add(channel);
    try {
      return await this.syncChannelLocked(channel, locale);
    } finally {
      this.syncingChannels.delete(channel);
    }
  }

  private async syncChannelLocked(
    channel: MessengerChannel,
    locale: Locale = 'ru'
  ): Promise<{ ok: boolean; addedCount: number; message: string }> {
    const initialState = readState();
    const nowIso = new Date().toISOString();

    if (!isTauriRuntime()) {
      const msg = tr(
        locale,
        'Live sync requires the Tauri Desktop app.',
        'Синхронизация работает в десктопном приложении Tauri.',
        'Синхронізація працює в десктопному додатку Tauri.'
      );
      initialState.channels[channel].lastError = msg;
      saveState(initialState);
      return { ok: false, addedCount: 0, message: msg };
    }

    try {
      if (channel === 'gmail') {
        const hasOauth = await this.hasGmailOAuthSecret();
        if (!hasOauth) {
          throw new Error(
            tr(
              locale,
              'Authorize Gmail via OAuth 2.0 first.',
              'Сначала авторизуйте Gmail через OAuth 2.0.',
              'Спочатку авторизуйте Gmail через OAuth 2.0.'
            )
          );
        }
        const rawMsgs = await gmailOAuthConnector.fetchMessages();
        const incoming: MessengerMessage[] = rawMsgs.map((m) => ({
          id: `gmail:${m.id}`,
          channel: 'gmail',
          sender: m.sender,
          subject: m.subject,
          text: m.text || m.subject,
          receivedAt: m.receivedAt,
          read: false,
        }));

        const state = readState();
        const { merged, addedCount } = mergeMessages(state.messages, incoming);
        state.messages = merged;
        state.channels.gmail.lastSyncAt = nowIso;
        state.channels.gmail.lastError = null;
        state.channels.gmail.authStatus = 'connected';
        saveState(state);
        return { ok: true, addedCount, message: `Gmail: +${addedCount}` };
      }

      if (channel === 'telegram') {
        const cfg = initialState.channels.telegram;
        if (cfg.authStatus !== 'connected') {
          throw new Error(
            tr(
              locale,
              'Connect Telegram first.',
              'Сначала подключите Telegram.',
              'Спочатку підключіть Telegram.'
            )
          );
        }
        const raw = await telegramAuthConnector.fetchMessages(cfg.bridgeUrl);
        const incoming: MessengerMessage[] = raw.map((m) => ({ ...m, channel: 'telegram', read: false }));
        const state = readState();
        const { merged, addedCount } = mergeMessages(state.messages, incoming);
        state.messages = merged;
        state.channels.telegram.lastSyncAt = nowIso;
        state.channels.telegram.lastError = null;
        saveState(state);
        return { ok: true, addedCount, message: `Telegram: +${addedCount}` };
      }

      if (channel === 'signal') {
        const cfg = initialState.channels.signal;
        if (cfg.authStatus !== 'connected') {
          throw new Error(
            tr(
              locale,
              'Link Signal device first.',
              'Сначала привяжите Signal по QR-коду.',
              'Спочатку прив’яжіть Signal за QR-кодом.'
            )
          );
        }
        const raw = await signalBridgeConnector.fetchMessages(
          cfg.bridgeUrl,
          cfg.phoneNumber || cfg.accountLabel || ''
        );
        const incoming: MessengerMessage[] = raw.map((m) => ({ ...m, channel: 'signal', read: false }));
        const state = readState();
        const { merged, addedCount } = mergeMessages(state.messages, incoming);
        state.messages = merged;
        state.channels.signal.lastSyncAt = nowIso;
        state.channels.signal.lastError = null;
        saveState(state);
        return { ok: true, addedCount, message: `Signal: +${addedCount}` };
      }

      // WhatsApp
      const wa = initialState.channels.whatsapp;
      if (wa.authStatus !== 'connected') {
        throw new Error(
          tr(
            locale,
            'Link WhatsApp device first.',
            'Сначала привяжите WhatsApp по QR-коду.',
            'Спочатку прив’яжіть WhatsApp за QR-кодом.'
          )
        );
      }
      const raw = await whatsappBridgeConnector.fetchMessages(wa.bridgeUrl);
      const incoming: MessengerMessage[] = raw.map((m) => ({ ...m, channel: 'whatsapp', read: false }));
      const state = readState();
      const { merged, addedCount } = mergeMessages(state.messages, incoming);
      state.messages = merged;
      state.channels.whatsapp.lastSyncAt = nowIso;
      state.channels.whatsapp.lastError = null;
      saveState(state);
      return { ok: true, addedCount, message: `WhatsApp: +${addedCount}` };
    } catch (cause) {
      const bridgeUrl = channel === 'gmail' ? '' : initialState.channels[channel].bridgeUrl;
      const errText = formatBridgeError(cause, channel, bridgeUrl, locale);
      const state = readState();
      state.channels[channel].lastError = errText;
      if (errText.includes('AUTH_ERROR') || errText.includes('Сессия истекла')) {
        state.channels[channel].authStatus = 'error';
      }
      saveState(state);
      return { ok: false, addedCount: 0, message: errText };
    }
  }

  async syncAllEnabled(locale: Locale = 'ru'): Promise<{
    totalAdded: number;
    results: { channel: MessengerChannel; ok: boolean; addedCount: number; message: string }[];
  }> {
    if (this.batchSyncing) {
      return { totalAdded: 0, results: [] };
    }
    this.batchSyncing = true;
    try {
      const state = readState();
      const order: MessengerChannel[] = ['gmail', 'telegram', 'whatsapp', 'signal'];
      const enabled = order.filter(
        (ch) => state.channels[ch].enabled && state.channels[ch].authStatus === 'connected'
      );
      if (enabled.length === 0) {
        return { totalAdded: 0, results: [] };
      }

      const results: { channel: MessengerChannel; ok: boolean; addedCount: number; message: string }[] = [];
      let totalAdded = 0;
      for (const ch of enabled) {
        const res = await this.syncChannel(ch, locale);
        totalAdded += res.addedCount;
        results.push({ channel: ch, ...res });
      }
      return { totalAdded, results };
    } finally {
      this.batchSyncing = false;
    }
  }
}

export const messengerSyncService = new MessengerSyncService();
