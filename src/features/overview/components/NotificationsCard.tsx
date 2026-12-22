import { useMessengerStore } from '../../../stores/useMessengerStore';
import React, { memo, useCallback, useMemo, useState } from 'react';
import { format, isToday } from 'date-fns';
import { LoaderCircle, Mail, MessageCircle, Plus, Send, Shield, SlidersHorizontal, X } from 'lucide-react';
import { useUIStore } from '../../../stores';
import { getDateFnsLocale, tr } from '../../../app/i18n';
import { BentoCard, CardHeader } from '../../../components/bento/BentoCard';
import { MessengerChannel, MessengerMessage } from '../../../services/messaging/MessengerSyncService';

interface NotificationsCardProps {
  busy: boolean;
  onCreateTaskFromMessage: (msg: MessengerMessage) => void;
}

const CHANNEL_META: Record<
  MessengerChannel,
  { label: string; color: string; bg: string; icon: React.ReactNode }
> = {
  telegram: {
    label: 'Telegram',
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.14)',
    icon: <Send className="w-3 h-3" />,
  },
  whatsapp: {
    label: 'WhatsApp',
    color: '#34D399',
    bg: 'rgba(52, 211, 153, 0.14)',
    icon: <MessageCircle className="w-3 h-3" />,
  },
  signal: {
    label: 'Signal',
    color: '#6366F1',
    bg: 'rgba(99, 102, 241, 0.15)',
    icon: <Shield className="w-3 h-3" />,
  },
  gmail: {
    label: 'Gmail',
    color: '#F87171',
    bg: 'rgba(248, 113, 113, 0.14)',
    icon: <Mail className="w-3 h-3" />,
  },
};

export const NotificationsCard: React.FC<NotificationsCardProps> = memo(
  ({ busy, onCreateTaskFromMessage }) => {
    const locale = useUIStore((s) => s.locale);
    const messengersState = useMessengerStore((s) => s.messengersState);
    const messengersSyncing = useUIStore((s) => s.messengersSyncing);
    const markMessageRead = useUIStore((s) => s.markMessageRead);
    const dismissMessage = useUIStore((s) => s.dismissMessage);
    const openSyncSettings = useUIStore((s) => s.openSyncSettings);

    const [msgFilter, setMsgFilter] = useState<'all' | MessengerChannel>('all');

    const t = useCallback(
      (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
      [locale]
    );
    const dfLocale = getDateFnsLocale(locale);

    const enabledChannelsCount = Object.values(messengersState.channels).filter((c) => c.enabled).length;
    const unreadMessagesCount = messengersState.messages.filter((m) => !m.read).length;
    const visibleMessages = useMemo(
      () =>
        msgFilter === 'all'
          ? messengersState.messages
          : messengersState.messages.filter((m) => m.channel === msgFilter),
      [messengersState.messages, msgFilter]
    );

    return (
      <BentoCard className="col-span-2 md:col-span-3 xl:col-span-4 p-5 flex flex-col gap-3">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <span>{t('Notifications', 'Уведомления', 'Сповіщення')}</span>
              {unreadMessagesCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-accent/25 text-accent-ink text-[11px] font-medium tabular">
                  {unreadMessagesCount}
                </span>
              )}
              {messengersSyncing && (
                <LoaderCircle
                  className="w-3.5 h-3.5 text-accent-ink animate-spin"
                  aria-label={t('Background sync…', 'Фоновая синхронизация…', 'Фонова синхронізація…')}
                />
              )}
            </span>
          }
          action={
            <div className="flex items-center gap-1.5">
              {!messengersSyncing && enabledChannelsCount > 0 && messengersState.pollIntervalMin !== 0 && (
                <span
                  className="w-2 h-2 rounded-full bg-accent-ink"
                  title={t('Auto-sync active', 'Автосинхронизация активна', 'Автосинхронізація активна')}
                />
              )}
              <button
                type="button"
                onClick={openSyncSettings}
                title={t('Configure Sync', 'Настроить синхронизацию', 'Налаштувати синхронізацію')}
                aria-label={t('Configure Sync', 'Настроить синхронизацию', 'Налаштувати синхронізацію')}
                className="w-8 h-8 rounded-full bento-inner flex items-center justify-center text-muted hover:text-ink transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          }
        />

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-[11px]">
          {(['all', 'telegram', 'whatsapp', 'signal', 'gmail'] as const).map((ch) => {
            const active = msgFilter === ch;
            const hasUnread =
              ch === 'all'
                ? unreadMessagesCount > 0
                : messengersState.messages.some((m) => m.channel === ch && !m.read);
            return (
              <button
                key={ch}
                type="button"
                onClick={() => setMsgFilter(ch)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-colors shrink-0 ${
                  active
                    ? 'bg-ink text-canvas border-ink font-medium'
                    : 'bg-inset/70 border-line/70 text-muted hover:text-ink'
                }`}
              >
                <span>{ch === 'all' ? t('All', 'Все', 'Всі') : CHANNEL_META[ch].label}</span>
                {hasUnread && (
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{
                      backgroundColor:
                        ch === 'all'
                          ? active
                            ? 'rgb(var(--canvas))'
                            : 'rgb(var(--accent-ink))'
                          : CHANNEL_META[ch].color,
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {visibleMessages.length === 0 ? (
          <div className="bento-inner p-4 flex-1 flex flex-col items-center justify-center text-center gap-2.5 min-h-[156px]">
            <p className="text-xs text-muted max-w-[260px] leading-relaxed">
              {enabledChannelsCount === 0
                ? t(
                    'Connect Telegram, WhatsApp, Signal or Gmail to receive incoming messages here.',
                    'Подключите Telegram, WhatsApp, Signal или Gmail, чтобы видеть новые сообщения здесь.',
                    'Підключіть Telegram, WhatsApp, Signal або Gmail, щоб бачити нові повідомлення тут.'
                  )
                : t(
                    'No messages in this filter yet.',
                    'Сообщений в этом фильтре пока нет.',
                    'Повідомлень у цьому фільтрі ще немає.'
                  )}
            </p>
            {enabledChannelsCount === 0 ? (
              <button
                type="button"
                onClick={openSyncSettings}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ink text-canvas text-xs font-medium hover:opacity-90"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {t('Configure Sync', 'Настроить синхронизацию', 'Налаштувати синхронізацію')}
              </button>
            ) : (
              <button
                type="button"
                onClick={openSyncSettings}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-card border border-line text-xs font-medium text-ink hover:border-accent/60"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {t('Sync settings', 'Настройки синхронизации', 'Налаштування синхронізації')}
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-line max-h-[250px] overflow-y-auto pr-0.5 flex-1">
            {visibleMessages.map((msg) => {
              const meta = CHANNEL_META[msg.channel];
              const dt = new Date(msg.receivedAt);
              const timeStr = Number.isNaN(dt.getTime())
                ? ''
                : isToday(dt)
                  ? format(dt, 'HH:mm')
                  : format(dt, 'dd MMM', { locale: dfLocale });
              return (
                <div
                  key={msg.id}
                  onClick={() => !msg.read && markMessageRead(msg.id)}
                  className="group bento-row -mx-2 px-2 py-2.5 flex items-start gap-2.5 cursor-pointer"
                >
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                    style={{ backgroundColor: meta.bg, color: meta.color }}
                    title={meta.label}
                  >
                    {meta.icon}
                  </span>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        {!msg.read && <span className="w-1.5 h-1.5 rounded-full bg-accent-ink shrink-0" />}
                        <span
                          className={`truncate ${msg.read ? 'text-ink font-normal' : 'text-ink font-medium'}`}
                        >
                          {msg.sender}
                        </span>
                      </span>
                      <span className="text-[10.5px] text-faint tabular shrink-0">{timeStr}</span>
                    </div>
                    {msg.subject && (
                      <div className="text-[11.5px] font-medium text-ink truncate">{msg.subject}</div>
                    )}
                    <p className="text-[12px] text-muted line-clamp-2 leading-snug">{msg.text}</p>
                  </div>

                  <div className="flex flex-col gap-1 opacity-60 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCreateTaskFromMessage(msg);
                      }}
                      title={t(
                        'Create task for today',
                        'Создать задачу на сегодня',
                        'Створити завдання на сьогодні'
                      )}
                      aria-label={t(
                        'Create task for today',
                        'Создать задачу на сегодня',
                        'Створити завдання на сьогодні'
                      )}
                      className="p-1 rounded-md text-muted hover:text-accent-ink hover:bg-inset"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        dismissMessage(msg.id);
                      }}
                      title={t('Dismiss notification', 'Скрыть уведомление', 'Приховати сповіщення')}
                      aria-label={t('Dismiss notification', 'Скрыть уведомление', 'Приховати сповіщення')}
                      className="p-1 rounded-md text-muted hover:text-danger hover:bg-inset"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </BentoCard>
    );
  }
);
NotificationsCard.displayName = 'NotificationsCard';
