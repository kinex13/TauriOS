import { invoke } from '@tauri-apps/api/core';
import { tr } from '../../app/i18n';
import { Locale } from '../../app/navigation';
import { isTauriRuntime } from '../../db/client';

export type MessengerChannel = 'telegram' | 'whatsapp' | 'signal' | 'gmail';
export type SyncIntervalMinutes = 0 | 1 | 5 | 15;

export interface MessengerMessage {
  id: string;
  channel: MessengerChannel;
  sender: string;
  subject?: string;
  text: string;
  receivedAt: string;
  read: boolean;
}

export interface TelegramConfig {
  enabled: boolean;
  chatFilter: string;
  botUsername: string | null;
  lastUpdateId: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface WhatsAppConfig {
  enabled: boolean;
  endpointUrl: string;
  authHeader: string;
  instanceLabel: string;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface SignalConfig {
  enabled: boolean;
  bridgeUrl: string;
  phoneNumber: string;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface GmailConfig {
  enabled: boolean;
  mode: 'app_password' | 'oauth';
  email: string;
  lastSyncAt: string | null;
  lastError: string | null;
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

export interface MessengerSecrets {
  telegramBotToken: string;
  whatsappApiToken: string;
  signalApiToken: string;
  gmailAppPassword: string;
  gmailOauthToken: string;
}

const STATE_KEY = 'lifeos_messenger_state_v1';
const SECRETS_KEY = 'lifeos_messenger_secrets_v1';
const MAX_MESSAGES = 50;

function defaultState(): MessengerSyncState {
  return {
    channels: {
      telegram: {
        enabled: false,
        chatFilter: '',
        botUsername: null,
        lastUpdateId: 0,
        lastSyncAt: null,
        lastError: null,
      },
      whatsapp: {
        enabled: false,
        endpointUrl: '',
        authHeader: 'Authorization',
        instanceLabel: '',
        lastSyncAt: null,
        lastError: null,
      },
      signal: {
        enabled: false,
        bridgeUrl: 'http://127.0.0.1:8080',
        phoneNumber: '',
        lastSyncAt: null,
        lastError: null,
      },
      gmail: {
        enabled: false,
        mode: 'app_password',
        email: '',
        lastSyncAt: null,
        lastError: null,
      },
    },
    pollIntervalMin: 5,
    messages: [],
  };
}

function defaultSecrets(): MessengerSecrets {
  return {
    telegramBotToken: '',
    whatsappApiToken: '',
    signalApiToken: '',
    gmailAppPassword: '',
    gmailOauthToken: '',
  };
}

function readState(): MessengerSyncState {
  const base = defaultState();
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<MessengerSyncState>;
    const channels = parsed.channels;
    const interval = parsed.pollIntervalMin;
    const pollIntervalMin: SyncIntervalMinutes =
      interval === 0 || interval === 1 || interval === 5 || interval === 15 ? interval : 5;

    return {
      channels: {
        telegram: { ...base.channels.telegram, ...(channels?.telegram ?? {}) },
        whatsapp: { ...base.channels.whatsapp, ...(channels?.whatsapp ?? {}) },
        signal: { ...base.channels.signal, ...(channels?.signal ?? {}) },
        gmail: { ...base.channels.gmail, ...(channels?.gmail ?? {}) },
      },
      pollIntervalMin,
      messages: Array.isArray(parsed.messages)
        ? parsed.messages
            .filter(
              (m): m is MessengerMessage =>
                Boolean(m && typeof m.id === 'string' && typeof m.channel === 'string' && typeof m.text === 'string')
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

function readSecrets(): MessengerSecrets {
  const base = defaultSecrets();
  try {
    const raw = localStorage.getItem(SECRETS_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<MessengerSecrets>;
    return { ...base, ...parsed };
  } catch {
    return base;
  }
}

function saveSecrets(secrets: MessengerSecrets): void {
  try {
    localStorage.setItem(SECRETS_KEY, JSON.stringify(secrets));
  } catch {
    // ignore storage failures
  }
}

function mergeMessages(existing: MessengerMessage[], incoming: MessengerMessage[]): {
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

function parseTelegramUpdates(rawUpdates: unknown[], chatFilter: string): {
  messages: MessengerMessage[];
  maxUpdateId: number;
} {
  const filter = chatFilter.trim();
  const messages: MessengerMessage[] = [];
  let maxUpdateId = 0;

  for (const entry of rawUpdates) {
    if (!entry || typeof entry !== 'object') continue;
    const upd = entry as {
      update_id?: number;
      message?: Record<string, unknown>;
      channel_post?: Record<string, unknown>;
    };
    if (typeof upd.update_id === 'number' && upd.update_id > maxUpdateId) {
      maxUpdateId = upd.update_id;
    }
    const msg = (upd.message ?? upd.channel_post) as
      | {
          message_id?: number;
          date?: number;
          text?: string;
          caption?: string;
          chat?: { id?: number; title?: string; username?: string; first_name?: string };
          from?: { first_name?: string; last_name?: string; username?: string };
        }
      | undefined;

    if (!msg) continue;
    const chatIdStr = msg.chat?.id !== undefined ? String(msg.chat.id) : '';
    if (filter && chatIdStr !== filter && msg.chat?.username !== filter.replace(/^@/, '')) {
      continue;
    }
    const text = (msg.text ?? msg.caption ?? '').trim();
    if (!text) continue;

    const fromName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim();
    const sender =
      fromName ||
      (msg.from?.username ? `@${msg.from.username}` : '') ||
      msg.chat?.title ||
      msg.chat?.first_name ||
      'Telegram';

    const receivedAt =
      typeof msg.date === 'number' ? new Date(msg.date * 1000).toISOString() : new Date().toISOString();

    messages.push({
      id: `tg:${chatIdStr}:${msg.message_id ?? upd.update_id ?? Date.now()}`,
      channel: 'telegram',
      sender,
      text,
      receivedAt,
      read: false,
    });
  }

  return { messages, maxUpdateId };
}

function parseGmailAtomXml(xmlStr: string): MessengerMessage[] {
  if (typeof DOMParser === 'undefined') return [];
  const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
  const entries = Array.from(doc.getElementsByTagName('entry'));
  const result: MessengerMessage[] = [];

  for (const entry of entries.slice(0, 20)) {
    const id = entry.getElementsByTagName('id')[0]?.textContent?.trim() || `gmail:${Math.random()}`;
    const title = entry.getElementsByTagName('title')[0]?.textContent?.trim() || '(No subject)';
    const summary = entry.getElementsByTagName('summary')[0]?.textContent?.trim() || '';
    const authorName =
      entry.getElementsByTagName('name')[0]?.textContent?.trim() ||
      entry.getElementsByTagName('email')[0]?.textContent?.trim() ||
      'Gmail';
    const issued =
      entry.getElementsByTagName('issued')[0]?.textContent?.trim() ||
      entry.getElementsByTagName('modified')[0]?.textContent?.trim() ||
      new Date().toISOString();

    result.push({
      id: `gmail:${id}`,
      channel: 'gmail',
      sender: authorName,
      subject: title,
      text: summary || title,
      receivedAt: Number.isNaN(Date.parse(issued)) ? new Date().toISOString() : new Date(issued).toISOString(),
      read: false,
    });
  }
  return result;
}

function parseSignalEnvelopes(rawText: string): MessengerMessage[] {
  const parsed = JSON.parse(rawText) as unknown;
  if (!Array.isArray(parsed)) return [];
  const items: MessengerMessage[] = [];

  for (const row of parsed) {
    if (!row || typeof row !== 'object') continue;
    const obj = row as {
      envelope?: {
        source?: string;
        sourceName?: string;
        timestamp?: number;
        dataMessage?: { message?: string; timestamp?: number };
      };
    };
    const env = obj.envelope;
    const text = env?.dataMessage?.message?.trim();
    if (!env || !text) continue;
    const ts = env.dataMessage?.timestamp ?? env.timestamp ?? Date.now();
    const sender = env.sourceName?.trim() || env.source?.trim() || 'Signal';
    items.push({
      id: `signal:${env.source ?? 'src'}:${ts}`,
      channel: 'signal',
      sender,
      text,
      receivedAt: new Date(ts).toISOString(),
      read: false,
    });
  }
  return items;
}

function parseWhatsAppPayload(rawText: string): MessengerMessage[] {
  const parsed = JSON.parse(rawText) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
    ? ((parsed as { messages?: unknown[]; data?: unknown[]; results?: unknown[] }).messages ??
        (parsed as { data?: unknown[] }).data ??
        (parsed as { results?: unknown[] }).results ??
        [])
    : [];
  if (!Array.isArray(list)) return [];

  const items: MessengerMessage[] = [];
  for (const row of list.slice(0, 25)) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const text = String(r.text ?? r.body ?? r.message ?? r.caption ?? '').trim();
    if (!text) continue;
    const sender = String(r.sender ?? r.senderName ?? r.fromName ?? r.from ?? 'WhatsApp').trim();
    const idRaw = String(r.id ?? r.messageId ?? `${sender}:${text.slice(0, 24)}`);
    const tsRaw = r.timestamp ?? r.receivedAt ?? r.date;
    let receivedAt = new Date().toISOString();
    if (typeof tsRaw === 'number') {
      receivedAt = new Date(tsRaw > 1e12 ? tsRaw : tsRaw * 1000).toISOString();
    } else if (typeof tsRaw === 'string' && !Number.isNaN(Date.parse(tsRaw))) {
      receivedAt = new Date(tsRaw).toISOString();
    }
    items.push({
      id: `wa:${idRaw}`,
      channel: 'whatsapp',
      sender,
      text,
      receivedAt,
      read: false,
    });
  }
  return items;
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

  getSecrets(): MessengerSecrets {
    return readSecrets();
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

  updateSecrets(patch: Partial<MessengerSecrets>): MessengerSecrets {
    const next = { ...readSecrets(), ...patch };
    saveSecrets(next);
    return next;
  }

  setPollInterval(minutes: SyncIntervalMinutes): MessengerSyncState {
    const state = readState();
    state.pollIntervalMin = minutes;
    saveState(state);
    return state;
  }

  disconnectChannel(channel: MessengerChannel): MessengerSyncState {
    const state = readState();
    const secrets = readSecrets();

    if (channel === 'telegram') {
      state.channels.telegram = {
        ...defaultState().channels.telegram,
      };
      secrets.telegramBotToken = '';
    } else if (channel === 'whatsapp') {
      state.channels.whatsapp = { ...defaultState().channels.whatsapp };
      secrets.whatsappApiToken = '';
    } else if (channel === 'signal') {
      state.channels.signal = { ...defaultState().channels.signal };
      secrets.signalApiToken = '';
    } else {
      state.channels.gmail = { ...defaultState().channels.gmail };
      secrets.gmailAppPassword = '';
      secrets.gmailOauthToken = '';
    }

    saveState(state);
    saveSecrets(secrets);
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
        subject: tr(locale, 'Monthly invoice ready', 'Счёт за месяц сформирован', 'Рахунок за місяць сформовано'),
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
    const secrets = readSecrets();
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
      if (channel === 'telegram') {
        const token = secrets.telegramBotToken.trim();
        if (!token) {
          throw new Error(tr(locale, 'Enter Telegram Bot Token.', 'Введите Telegram Bot Token.', 'Введіть Telegram Bot Token.'));
        }
        const meRaw = await invoke<string>('telegram_api_get', {
          token,
          method: 'getMe',
          query: '',
        });
        const meJson = JSON.parse(meRaw) as { ok?: boolean; result?: { username?: string } };
        const offset =
          initialState.channels.telegram.lastUpdateId > 0
            ? initialState.channels.telegram.lastUpdateId + 1
            : 0;
        const query = offset > 0 ? `offset=${offset}&limit=25` : 'limit=25';
        const updRaw = await invoke<string>('telegram_api_get', {
          token,
          method: 'getUpdates',
          query,
        });
        const updJson = JSON.parse(updRaw) as { ok?: boolean; result?: unknown[] };

        // Re-read fresh state after async HTTP to preserve concurrent read/dismiss actions
        const state = readState();
        if (meJson.result?.username) {
          state.channels.telegram.botUsername = `@${meJson.result.username}`;
        }
        const parsed = parseTelegramUpdates(updJson.result ?? [], state.channels.telegram.chatFilter);
        if (parsed.maxUpdateId > state.channels.telegram.lastUpdateId) {
          state.channels.telegram.lastUpdateId = parsed.maxUpdateId;
        }
        const { merged, addedCount } = mergeMessages(state.messages, parsed.messages);
        state.messages = merged;
        state.channels.telegram.lastSyncAt = nowIso;
        state.channels.telegram.lastError = null;
        saveState(state);
        return {
          ok: true,
          addedCount,
          message: `Telegram (${state.channels.telegram.botUsername ?? 'Bot'}): +${addedCount}`,
        };
      }

      if (channel === 'gmail') {
        const cfg = initialState.channels.gmail;
        const raw = await invoke<string>('gmail_fetch_feed', {
          email: cfg.mode === 'app_password' ? cfg.email : '',
          appPassword: cfg.mode === 'app_password' ? secrets.gmailAppPassword : '',
          bearerToken: cfg.mode === 'oauth' ? secrets.gmailOauthToken : '',
        });

        const state = readState();
        let incoming: MessengerMessage[] = [];
        if (raw.trim().startsWith('<')) {
          incoming = parseGmailAtomXml(raw);
        } else {
          const json = JSON.parse(raw) as { messages?: { id: string }[] };
          const count = json.messages?.length ?? 0;
          if (count > 0 && state.messages.every((m) => !m.id.startsWith(`gmail-oauth:`))) {
            incoming = [
              {
                id: `gmail-oauth:${json.messages![0].id}`,
                channel: 'gmail',
                sender: cfg.email || 'Gmail API',
                subject: tr(locale, `${count} inbox messages found`, `Во входящих найдено писем: ${count}`, `У вхідних знайдено листів: ${count}`),
                text: tr(
                  locale,
                  'Gmail OAuth connected. Use App Password mode for full subject/snippet previews.',
                  'Gmail OAuth подключён. Для полного превью писем используйте App Password.',
                  'Gmail OAuth підключено. Для повного прев’ю листів використовуйте App Password.'
                ),
                receivedAt: nowIso,
                read: false,
              },
            ];
          }
        }

        const { merged, addedCount } = mergeMessages(state.messages, incoming);
        state.messages = merged;
        state.channels.gmail.lastSyncAt = nowIso;
        state.channels.gmail.lastError = null;
        saveState(state);
        return { ok: true, addedCount, message: `Gmail: +${addedCount}` };
      }

      if (channel === 'signal') {
        const cfg = initialState.channels.signal;
        const baseUrl = cfg.bridgeUrl.trim().replace(/\/+$/, '');
        if (!baseUrl) {
          throw new Error(tr(locale, 'Enter Signal REST bridge URL.', 'Укажите URL Signal REST bridge.', 'Вкажіть URL Signal REST bridge.'));
        }
        const phone = cfg.phoneNumber.trim();
        const url = phone
          ? `${baseUrl}/v1/receive/${encodeURIComponent(phone)}`
          : `${baseUrl}/v1/about`;

        const raw = await invoke<string>('messenger_http_get', {
          url,
          authHeader: secrets.signalApiToken ? 'Authorization' : '',
          authValue: secrets.signalApiToken ? `Bearer ${secrets.signalApiToken}` : '',
        });

        const state = readState();
        const incoming = phone ? parseSignalEnvelopes(raw) : [];
        const { merged, addedCount } = mergeMessages(state.messages, incoming);
        state.messages = merged;
        state.channels.signal.lastSyncAt = nowIso;
        state.channels.signal.lastError = null;
        saveState(state);
        return { ok: true, addedCount, message: `Signal: +${addedCount}` };
      }

      // WhatsApp Bridge / Cloud API
      const wa = initialState.channels.whatsapp;
      const endpoint = wa.endpointUrl.trim();
      if (!endpoint) {
        throw new Error(tr(locale, 'Enter WhatsApp bridge or API URL.', 'Укажите URL WhatsApp bridge или API.', 'Вкажіть URL WhatsApp bridge або API.'));
      }
      const raw = await invoke<string>('messenger_http_get', {
        url: endpoint,
        authHeader: wa.authHeader.trim(),
        authValue: secrets.whatsappApiToken.trim(),
      });

      const state = readState();
      const incoming = parseWhatsAppPayload(raw);
      const { merged, addedCount } = mergeMessages(state.messages, incoming);
      state.messages = merged;
      state.channels.whatsapp.lastSyncAt = nowIso;
      state.channels.whatsapp.lastError = null;
      saveState(state);
      return { ok: true, addedCount, message: `WhatsApp: +${addedCount}` };
    } catch (cause) {
      const errText =
        cause instanceof Error
          ? cause.message
          : typeof cause === 'string'
          ? cause
          : 'Sync failed';
      const state = readState();
      state.channels[channel].lastError = errText;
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
      const order: MessengerChannel[] = ['telegram', 'whatsapp', 'signal', 'gmail'];
      const enabled = order.filter((ch) => state.channels[ch].enabled);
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
