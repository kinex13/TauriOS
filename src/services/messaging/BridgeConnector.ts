import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../../db/client';
import { SECRET_KEYS } from './SecureSecretStore';

export type ChannelAuthStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface QrLinkSession {
  sessionId: string;
  qrImageUrl?: string;
  qrText?: string;
  expiresAt?: number;
}

export interface QrPollResult {
  status: 'pending' | 'connected' | 'expired' | 'error';
  accountLabel?: string;
  sessionToken?: string;
  message?: string;
}

export interface TelegramPhoneStartResult {
  phoneCodeHash: string;
}

export interface TelegramVerifyResult {
  status: 'connected' | 'awaiting_2fa' | 'error';
  accountLabel?: string;
  sessionToken?: string;
  message?: string;
}

export interface GmailOAuthStartResult {
  email: string;
  expiresAt: number;
}

export interface GmailSyncedMessageDto {
  id: string;
  sender: string;
  subject: string;
  text: string;
  receivedAt: string;
}

export interface RawBridgeMessage {
  id: string;
  sender: string;
  subject?: string;
  text: string;
  receivedAt: string;
}

export interface LocalBridgeConnector {
  readonly id: 'whatsapp' | 'signal' | 'telegram';
  checkHealth(bridgeUrl: string): Promise<boolean>;
  startQrLinking(bridgeUrl: string): Promise<QrLinkSession>;
  pollLinkStatus(bridgeUrl: string, sessionId: string): Promise<QrPollResult>;
  fetchMessages(bridgeUrl: string, accountLabel?: string): Promise<RawBridgeMessage[]>;
  disconnect(bridgeUrl: string): Promise<void>;
}

interface RustQrResponse {
  kind: 'image' | 'json';
  payload: string;
}

function cleanBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function assertDesktopBridge(bridgeUrl: string): string {
  if (!isTauriRuntime()) {
    throw new Error('BRIDGE_REQUIRES_TAURI');
  }
  const base = cleanBaseUrl(bridgeUrl);
  if (!base) {
    throw new Error('BRIDGE_URL_MISSING');
  }
  return base;
}

function parseGenericMessages(
  rawText: string,
  prefix: 'wa' | 'tg' | 'signal',
  fallbackSender: string
): RawBridgeMessage[] {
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

  const items: RawBridgeMessage[] = [];
  for (const row of list.slice(0, 25)) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const text = String(r.text ?? r.body ?? r.message ?? r.caption ?? '').trim();
    if (!text) continue;
    const sender = String(r.sender ?? r.senderName ?? r.fromName ?? r.from ?? fallbackSender).trim();
    const idRaw = String(r.id ?? r.messageId ?? `${sender}:${text.slice(0, 24)}`);
    const tsRaw = r.timestamp ?? r.receivedAt ?? r.date;
    let receivedAt = new Date().toISOString();
    if (typeof tsRaw === 'number') {
      receivedAt = new Date(tsRaw > 1e12 ? tsRaw : tsRaw * 1000).toISOString();
    } else if (typeof tsRaw === 'string' && !Number.isNaN(Date.parse(tsRaw))) {
      receivedAt = new Date(tsRaw).toISOString();
    }
    items.push({
      id: `${prefix}:${idRaw}`,
      sender,
      text,
      receivedAt,
    });
  }
  return items;
}

/**
 * WhatsApp local bridge / WAHA connector contract:
 * - Health: GET /api/sessions/default (or /health)
 * - QR:     GET /api/default/auth/qr (image/png or JSON { qr, qrText, qrImageUrl, sessionId })
 * - Poll:   GET /api/sessions/default -> { status: 'WORKING'|'SCAN_QR_CODE'|..., me?: { id, pushName } }
 * - Feed:   GET /api/default/messages (or /api/messages)
 * - Logout: POST /api/sessions/default/logout
 */
export class WhatsAppBridgeConnector implements LocalBridgeConnector {
  readonly id = 'whatsapp' as const;

  async checkHealth(bridgeUrl: string): Promise<boolean> {
    const base = assertDesktopBridge(bridgeUrl);
    try {
      await invoke<string>('messenger_http_request', {
        url: `${base}/api/sessions/default`,
        method: 'GET',
        authHeader: 'Authorization',
        authValue: '',
        body: null,
        secretKey: SECRET_KEYS.whatsappSession,
      });
      return true;
    } catch {
      return false;
    }
  }

  async startQrLinking(bridgeUrl: string): Promise<QrLinkSession> {
    const base = assertDesktopBridge(bridgeUrl);
    // Ensure session exists/starts if bridge supports WAHA session start (ignore 404/409)
    await invoke<string>('messenger_http_request', {
      url: `${base}/api/sessions/start`,
      method: 'POST',
      authHeader: 'Authorization',
      authValue: '',
      body: JSON.stringify({ name: 'default' }),
      secretKey: SECRET_KEYS.whatsappSession,
    }).catch(() => {});

    const res = await invoke<RustQrResponse>('messenger_fetch_qr', {
      url: `${base}/api/default/auth/qr`,
      authHeader: 'Authorization',
      authValue: '',
      secretKey: SECRET_KEYS.whatsappSession,
    });

    if (res.kind === 'image') {
      return {
        sessionId: 'default',
        qrImageUrl: res.payload,
        expiresAt: Date.now() + 90_000,
      };
    }

    const json = JSON.parse(res.payload) as Record<string, unknown>;
    return {
      sessionId: String(json.sessionId ?? json.id ?? 'default'),
      qrImageUrl:
        typeof json.qrImageUrl === 'string'
          ? json.qrImageUrl
          : typeof json.data === 'string' && json.data.startsWith('data:image/')
            ? json.data
            : undefined,
      qrText: String(json.qrText ?? json.qr ?? json.value ?? json.code ?? ''),
      expiresAt: Date.now() + 90_000,
    };
  }

  async pollLinkStatus(bridgeUrl: string, sessionId: string): Promise<QrPollResult> {
    const base = assertDesktopBridge(bridgeUrl);
    const raw = await invoke<string>('messenger_http_request', {
      url: `${base}/api/sessions/${encodeURIComponent(sessionId || 'default')}`,
      method: 'GET',
      authHeader: 'Authorization',
      authValue: '',
      body: null,
      secretKey: SECRET_KEYS.whatsappSession,
    });
    const json = JSON.parse(raw) as {
      status?: string;
      connected?: boolean;
      token?: string;
      sessionToken?: string;
      me?: { id?: string; pushName?: string };
    };
    const st = (json.status ?? '').toUpperCase();
    if (json.connected || st === 'WORKING' || st === 'CONNECTED') {
      return {
        status: 'connected',
        accountLabel: json.me?.pushName || json.me?.id || 'WhatsApp Web',
        sessionToken: json.sessionToken ?? json.token,
      };
    }
    if (st === 'FAILED' || st === 'STOPPED') {
      return { status: 'expired', message: 'WhatsApp session expired. Request a new QR code.' };
    }
    return { status: 'pending' };
  }

  async fetchMessages(bridgeUrl: string): Promise<RawBridgeMessage[]> {
    const base = assertDesktopBridge(bridgeUrl);
    const raw = await invoke<string>('messenger_http_request', {
      url: `${base}/api/default/messages`,
      method: 'GET',
      authHeader: 'Authorization',
      authValue: '',
      body: null,
      secretKey: SECRET_KEYS.whatsappSession,
    });
    return parseGenericMessages(raw, 'wa', 'WhatsApp');
  }

  async disconnect(bridgeUrl: string): Promise<void> {
    if (!isTauriRuntime()) return;
    const base = cleanBaseUrl(bridgeUrl);
    if (!base) return;
    await invoke<string>('messenger_http_request', {
      url: `${base}/api/sessions/default/logout`,
      method: 'POST',
      authHeader: 'Authorization',
      authValue: '',
      body: JSON.stringify({}),
      secretKey: SECRET_KEYS.whatsappSession,
    }).catch(() => {});
  }
}

/**
 * Signal local bridge (`signal-cli-rest-api`) contract:
 * - Health: GET /v1/about
 * - QR:     GET /v1/qrcodelink?device_name=TauriOS (returns image/png)
 * - Poll:   GET /v1/accounts -> returns array of linked numbers
 * - Feed:   GET /v1/receive/<number>
 */
export class SignalBridgeConnector implements LocalBridgeConnector {
  readonly id = 'signal' as const;

  async checkHealth(bridgeUrl: string): Promise<boolean> {
    const base = assertDesktopBridge(bridgeUrl);
    try {
      await invoke<string>('messenger_http_request', {
        url: `${base}/v1/about`,
        method: 'GET',
        authHeader: 'Authorization',
        authValue: '',
        body: null,
        secretKey: SECRET_KEYS.signalSession,
      });
      return true;
    } catch {
      return false;
    }
  }

  async startQrLinking(bridgeUrl: string): Promise<QrLinkSession> {
    const base = assertDesktopBridge(bridgeUrl);
    const res = await invoke<RustQrResponse>('messenger_fetch_qr', {
      url: `${base}/v1/qrcodelink?device_name=TauriOS`,
      authHeader: 'Authorization',
      authValue: '',
      secretKey: SECRET_KEYS.signalSession,
    });

    if (res.kind === 'image') {
      return {
        sessionId: 'signal-link',
        qrImageUrl: res.payload,
        expiresAt: Date.now() + 90_000,
      };
    }

    const json = JSON.parse(res.payload) as Record<string, unknown>;
    return {
      sessionId: String(json.sessionId ?? 'signal-link'),
      qrImageUrl: typeof json.qrImageUrl === 'string' ? json.qrImageUrl : undefined,
      qrText: String(json.qrText ?? json.uri ?? json.qr ?? ''),
      expiresAt: Date.now() + 90_000,
    };
  }

  async pollLinkStatus(bridgeUrl: string): Promise<QrPollResult> {
    const base = assertDesktopBridge(bridgeUrl);
    const raw = await invoke<string>('messenger_http_request', {
      url: `${base}/v1/accounts`,
      method: 'GET',
      authHeader: 'Authorization',
      authValue: '',
      body: null,
      secretKey: SECRET_KEYS.signalSession,
    });
    const parsed = JSON.parse(raw) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { accounts?: unknown[] }).accounts)
        ? (parsed as { accounts: unknown[] }).accounts
        : [];
    const first = list[0];
    if (typeof first === 'string' && first.trim()) {
      return { status: 'connected', accountLabel: first.trim() };
    }
    if (first && typeof first === 'object') {
      const obj = first as { number?: string; phone?: string };
      const label = obj.number || obj.phone;
      if (label) return { status: 'connected', accountLabel: label };
    }
    return { status: 'pending' };
  }

  async fetchMessages(bridgeUrl: string, accountLabel?: string): Promise<RawBridgeMessage[]> {
    const base = assertDesktopBridge(bridgeUrl);
    const phone = accountLabel?.trim();
    if (!phone) return [];
    const raw = await invoke<string>('messenger_http_request', {
      url: `${base}/v1/receive/${encodeURIComponent(phone)}`,
      method: 'GET',
      authHeader: 'Authorization',
      authValue: '',
      body: null,
      secretKey: SECRET_KEYS.signalSession,
    });

    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items: RawBridgeMessage[] = [];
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
        sender,
        text,
        receivedAt: new Date(ts).toISOString(),
      });
    }
    return items;
  }

  async disconnect(): Promise<void> {
    // Device unlinking happens from Signal mobile or deleting local session secret
  }
}

/**
 * Telegram MTProto / local bridge auth connector contract:
 * Supports both Phone + OTP code (and optional 2FA) and QR login:
 * - Phone start:  POST /auth/phone/start { phone } -> { phoneCodeHash }
 * - Phone verify: POST /auth/phone/verify { phone, code, phoneCodeHash, password? } -> { status, accountLabel, sessionToken }
 * - QR start:     POST /auth/qr/start -> { sessionId, qrText | qrImageUrl }
 * - QR poll:      GET  /auth/qr/status?sessionId=... -> { status, accountLabel, sessionToken }
 * - Feed:         GET  /messages -> array of messages
 */
export class TelegramAuthConnector implements LocalBridgeConnector {
  readonly id = 'telegram' as const;

  async checkHealth(bridgeUrl: string): Promise<boolean> {
    const base = assertDesktopBridge(bridgeUrl);
    try {
      await invoke<string>('messenger_http_request', {
        url: `${base}/health`,
        method: 'GET',
        authHeader: 'Authorization',
        authValue: '',
        body: null,
        secretKey: SECRET_KEYS.telegramSession,
      });
      return true;
    } catch {
      return false;
    }
  }

  async requestPhoneCode(bridgeUrl: string, phoneNumber: string): Promise<TelegramPhoneStartResult> {
    const base = assertDesktopBridge(bridgeUrl);
    const raw = await invoke<string>('messenger_http_request', {
      url: `${base}/auth/phone/start`,
      method: 'POST',
      authHeader: 'Authorization',
      authValue: '',
      body: JSON.stringify({ phone: phoneNumber.trim() }),
      secretKey: SECRET_KEYS.telegramSession,
    });
    const json = JSON.parse(raw) as { phoneCodeHash?: string; hash?: string };
    return { phoneCodeHash: String(json.phoneCodeHash ?? json.hash ?? '') };
  }

  async verifyPhoneCode(
    bridgeUrl: string,
    phoneNumber: string,
    code: string,
    phoneCodeHash: string,
    password2fa?: string
  ): Promise<TelegramVerifyResult> {
    const base = assertDesktopBridge(bridgeUrl);
    const raw = await invoke<string>('messenger_http_request', {
      url: `${base}/auth/phone/verify`,
      method: 'POST',
      authHeader: 'Authorization',
      authValue: '',
      body: JSON.stringify({
        phone: phoneNumber.trim(),
        code: code.trim(),
        phoneCodeHash,
        password: password2fa?.trim() || undefined,
      }),
      secretKey: SECRET_KEYS.telegramSession,
    });
    const json = JSON.parse(raw) as {
      status?: string;
      needPassword?: boolean;
      username?: string;
      accountLabel?: string;
      sessionToken?: string;
      token?: string;
    };
    if (json.needPassword || json.status === 'awaiting_2fa') {
      return { status: 'awaiting_2fa' };
    }
    const accountLabel =
      json.accountLabel || (json.username ? `@${json.username.replace(/^@/, '')}` : phoneNumber.trim());
    return {
      status: 'connected',
      accountLabel,
      sessionToken: json.sessionToken ?? json.token,
    };
  }

  async startQrLinking(bridgeUrl: string): Promise<QrLinkSession> {
    const base = assertDesktopBridge(bridgeUrl);
    const raw = await invoke<string>('messenger_http_request', {
      url: `${base}/auth/qr/start`,
      method: 'POST',
      authHeader: 'Authorization',
      authValue: '',
      body: JSON.stringify({}),
      secretKey: SECRET_KEYS.telegramSession,
    });
    const json = JSON.parse(raw) as {
      sessionId?: string;
      qrText?: string;
      url?: string;
      qrImageUrl?: string;
    };
    return {
      sessionId: String(json.sessionId ?? 'tg-qr'),
      qrText: json.qrText ?? json.url,
      qrImageUrl: json.qrImageUrl,
      expiresAt: Date.now() + 90_000,
    };
  }

  async pollLinkStatus(bridgeUrl: string, sessionId: string): Promise<QrPollResult> {
    const base = assertDesktopBridge(bridgeUrl);
    const raw = await invoke<string>('messenger_http_request', {
      url: `${base}/auth/qr/status?sessionId=${encodeURIComponent(sessionId)}`,
      method: 'GET',
      authHeader: 'Authorization',
      authValue: '',
      body: null,
      secretKey: SECRET_KEYS.telegramSession,
    });
    const json = JSON.parse(raw) as {
      status?: string;
      username?: string;
      accountLabel?: string;
      sessionToken?: string;
      token?: string;
      message?: string;
    };
    if (json.status === 'connected') {
      return {
        status: 'connected',
        accountLabel:
          json.accountLabel || (json.username ? `@${json.username.replace(/^@/, '')}` : 'Telegram'),
        sessionToken: json.sessionToken ?? json.token,
      };
    }
    if (json.status === 'expired') {
      return { status: 'expired', message: json.message };
    }
    return { status: 'pending' };
  }

  async fetchMessages(bridgeUrl: string): Promise<RawBridgeMessage[]> {
    const base = assertDesktopBridge(bridgeUrl);
    const raw = await invoke<string>('messenger_http_request', {
      url: `${base}/messages`,
      method: 'GET',
      authHeader: 'Authorization',
      authValue: '',
      body: null,
      secretKey: SECRET_KEYS.telegramSession,
    });
    return parseGenericMessages(raw, 'tg', 'Telegram');
  }

  async disconnect(bridgeUrl: string): Promise<void> {
    if (!isTauriRuntime()) return;
    const base = cleanBaseUrl(bridgeUrl);
    if (!base) return;
    await invoke<string>('messenger_http_request', {
      url: `${base}/auth/logout`,
      method: 'POST',
      authHeader: 'Authorization',
      authValue: '',
      body: JSON.stringify({}),
      secretKey: SECRET_KEYS.telegramSession,
    }).catch(() => {});
  }
}

export class GmailOAuthConnector {
  async startOAuth(clientId: string, clientSecret?: string): Promise<GmailOAuthStartResult> {
    if (!isTauriRuntime()) {
      throw new Error('OAuth 2.0 loopback flow requires the Tauri Desktop app.');
    }
    return invoke<GmailOAuthStartResult>('gmail_oauth_start', {
      clientId,
      clientSecret: clientSecret?.trim() ? clientSecret.trim() : null,
    });
  }

  async cancelOAuth(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('gmail_oauth_cancel').catch(() => {});
  }

  async fetchMessages(): Promise<GmailSyncedMessageDto[]> {
    if (!isTauriRuntime()) {
      throw new Error('Gmail sync requires the Tauri Desktop app.');
    }
    return invoke<GmailSyncedMessageDto[]>('gmail_oauth_sync');
  }
}

export const telegramAuthConnector = new TelegramAuthConnector();
export const whatsappBridgeConnector = new WhatsAppBridgeConnector();
export const signalBridgeConnector = new SignalBridgeConnector();
export const gmailOAuthConnector = new GmailOAuthConnector();
