import React, { useCallback, useEffect, useState } from 'react';
import { Keyboard, RotateCcw, X } from 'lucide-react';
import { usePreferences } from '../../../app/LifeOSContext';
import {
  DEFAULT_HOTKEYS,
  eventToCombo,
  formatCombo,
  HOTKEY_META,
  HotkeyActionId,
} from '../../../app/hotkeys';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { useUIStore } from '../../../stores';

interface HotkeysSettingsProps {
  onNotify: (msg: string) => void;
}

export const HotkeysSettings: React.FC<HotkeysSettingsProps> = ({ onNotify }) => {
  const { locale, hotkeys, setHotkeysEnabled, updateHotkey, resetHotkeys, setIsRecordingHotkey } =
    usePreferences();

  const [recordingId, setRecordingId] = useState<HotkeyActionId | null>(null);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  useEffect(() => {
    setIsRecordingHotkey(recordingId !== null);
    if (!recordingId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return;

      const conflict = (Object.entries(hotkeys.bindings) as [HotkeyActionId, string][]).find(
        ([id, existing]) => id !== recordingId && existing && existing.toLowerCase() === combo.toLowerCase()
      );
      if (conflict) {
        const previousCombo = hotkeys.bindings[recordingId];
        updateHotkey(conflict[0], previousCombo);
        useUIStore.getState().pushToast({
          tone: 'info',
          message: t(
            'Conflicting shortcut swapped automatically.',
            'Конфликтующая клавиша автоматически заменена местами.',
            'Конфліктну клавішу автоматично поміняно місцями.'
          ),
        });
      }
      updateHotkey(recordingId, combo);
      setRecordingId(null);
      onNotify(`${t('Shortcut updated:', 'Клавиша обновлена:', 'Клавішу оновлено:')} ${formatCombo(combo)}`);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      setIsRecordingHotkey(false);
    };
  }, [recordingId, hotkeys.bindings, updateHotkey, setIsRecordingHotkey, t, onNotify]);

  useEffect(() => {
    return () => setIsRecordingHotkey(false);
  }, [setIsRecordingHotkey]);

  return (
    <div className="space-y-4">
      <BentoCard tone="settings" className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Keyboard className="w-4 h-4 text-accent-ink shrink-0" />
          <div>
            <div className="text-xs font-medium text-ink">
              {t('Enable keyboard shortcuts', 'Включить горячие клавиши', 'Увімкнути гарячі клавіші')}
            </div>
            <div className="text-[11px] text-muted">
              {t(
                'Works across all keyboard layouts (EN / RU / UA).',
                'Работают при любой раскладке клавиатуры (EN / RU / UA).',
                'Працюють за будь-якої розкладки клавіатури (EN / RU / UA).'
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setRecordingId(null);
              resetHotkeys();
              onNotify(
                t('Shortcuts reset to defaults.', 'Горячие клавиши сброшены.', 'Гарячі клавіші скинуто.')
              );
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-inset border border-line text-xs text-muted hover:text-ink transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('Reset defaults', 'Сбросить по умолчанию', 'Скинути за замовчуванням')}
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={hotkeys.enabled}
            aria-label={t(
              'Enable keyboard shortcuts',
              'Включить горячие клавиши',
              'Увімкнути гарячі клавіші'
            )}
            onClick={() => setHotkeysEnabled(!hotkeys.enabled)}
            className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
              hotkeys.enabled ? 'bg-accent-ink' : 'bg-line'
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                hotkeys.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
              }`}
            />
          </button>
        </div>
      </BentoCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {(
          [
            ['navigation', t('Navigation', 'Навигация', 'Навігація')],
            ['actions', t('Quick Actions', 'Быстрые действия', 'Швидкі дії')],
          ] as const
        ).map(([groupId, groupTitle]) => (
          <BentoCard key={groupId} tone="settings" className="p-5 space-y-3">
            <h2 className="text-sm font-medium text-ink">{groupTitle}</h2>
            <div className="divide-y divide-line">
              {HOTKEY_META.filter((m) => m.group === groupId).map((meta) => {
                const isRec = recordingId === meta.id;
                const combo = hotkeys.bindings[meta.id] ?? DEFAULT_HOTKEYS[meta.id];
                return (
                  <div
                    key={meta.id}
                    className="bento-row px-2 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink">{meta.label[locale]}</div>
                      <div className="text-[11px] text-muted truncate">{meta.description[locale]}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <kbd className="px-2.5 py-1 rounded-lg bg-inset border border-line text-[11px] font-mono text-ink">
                        {isRec
                          ? t('Press keys…', 'Нажмите…', 'Натисніть…')
                          : combo
                            ? formatCombo(combo)
                            : t('Unbound', 'Не задано', 'Не задано')}
                      </kbd>
                      {combo && !isRec && (
                        <button
                          type="button"
                          disabled={!hotkeys.enabled}
                          onClick={() => updateHotkey(meta.id, '')}
                          title={t('Clear shortcut', 'Очистить', 'Очистити')}
                          aria-label={t('Clear shortcut', 'Очистить', 'Очистити')}
                          className="p-1 rounded-lg text-muted hover:text-danger hover:bg-danger/10 disabled:opacity-40"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!hotkeys.enabled}
                        onClick={() => setRecordingId(isRec ? null : meta.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                          isRec
                            ? 'bg-accent/20 text-accent-ink border-accent/60'
                            : 'bg-inset border-line text-muted hover:text-ink'
                        }`}
                      >
                        {isRec ? t('Cancel', 'Отмена', 'Скасувати') : t('Change', 'Изменить', 'Змінити')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </BentoCard>
        ))}
      </div>
    </div>
  );
};
