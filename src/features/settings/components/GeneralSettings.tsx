import { useAcrylic } from '../../../app/acrylic';
import React, { useCallback, useRef } from 'react';
import {
  Check,
  Globe,
  ImagePlus,
  Layers,
  Monitor,
  Moon,
  PanelLeft,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  User,
  Wallet,
} from 'lucide-react';
import { ThemeMode, usePreferences } from '../../../app/LifeOSContext';
import { BACKDROP_PRESETS, compressImageToDataUrl, GLASS_PRESETS, GlassLevel } from '../../../app/backdrop';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { SUPPORTED_DISPLAY_CURRENCIES } from '../../../services/CurrencyService';

interface GeneralSettingsProps {
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
  backupSlot?: React.ReactNode;
}

export const GeneralSettings: React.FC<GeneralSettingsProps> = ({ onNotify, onError, backupSlot }) => {
  const {
    locale,
    setLocale,
    userName,
    setUserName,
    theme,
    themeMode,
    setThemeMode,
    backdrop,
    updateBackdrop,
    displayCurrency,
    setDisplayCurrency,
    fxRates,
    fxLoading,
    refreshFxRates,
  } = usePreferences();

  const acrylic = useAcrylic(backdrop.preset);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const handleUploadBackdrop = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      updateBackdrop({ preset: 'custom', customImage: dataUrl });
      onNotify(
        t('Custom backdrop updated.', 'Фоновое изображение обновлено.', 'Фонове зображення оновлено.')
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <div className="lg:col-span-5 flex flex-col gap-4">
        <BentoCard className="p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <User className="w-4 h-4 text-accent-ink" />
            <span>{t('Profile & Interface', 'Профиль и интерфейс', 'Профіль і інтерфейс')}</span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="settings-user-name" className="block text-xs text-muted">
              {t('Greeting name', 'Имя в приветствии', 'Ім’я у вітанні')}
            </label>
            <input
              id="settings-user-name"
              type="text"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              placeholder={t('e.g. Alex', 'Например, Алекс', 'Наприклад, Олексій')}
              className="w-full h-10 px-3 rounded-xl bg-inset border border-line text-xs text-ink outline-none focus:border-accent-ink/60"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs font-medium text-ink">{t('Theme', 'Тема', 'Тема')}</span>
            <div
              role="group"
              aria-label={t('Theme mode', 'Режим темы', 'Режим теми')}
              className="inline-flex rounded-full bg-inset border border-line p-1 text-xs"
            >
              {(
                [
                  ['light', Sun, t('Light', 'Светлая', 'Світла')],
                  ['dark', Moon, t('Dark', 'Тёмная', 'Темна')],
                  ['system', Monitor, t('Auto', 'Авто', 'Авто')],
                ] as [ThemeMode, typeof Sun, string][]
              ).map(([mode, Icon, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setThemeMode(mode)}
                  aria-pressed={themeMode === mode}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium transition-colors ${
                    themeMode === mode ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Globe className="w-3.5 h-3.5 text-muted" />
              <span className="text-xs font-medium text-ink">
                {t('Language', 'Язык интерфейса', 'Мова інтерфейсу')}
              </span>
            </div>
            <div
              role="group"
              aria-label={t('Interface language', 'Язык интерфейса', 'Мова інтерфейсу')}
              className="inline-flex rounded-full bg-inset border border-line p-1 text-xs"
            >
              {(
                [
                  ['en', 'EN'],
                  ['ru', 'RU'],
                  ['uk', 'UA'],
                ] as const
              ).map(([lang, label]) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLocale(lang)}
                  aria-pressed={locale === lang}
                  className={`px-3 py-1 rounded-full font-medium uppercase transition-colors ${
                    locale === lang ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Display Currency & Auto FX Conversion */}
          <div className="pt-2 border-t border-line/60 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wallet className="w-3.5 h-3.5 text-muted" />
                <span className="text-xs font-medium text-ink">
                  {t('Display currency', 'Валюта отчётов', 'Валюта звітів')}
                </span>
              </div>
              <div
                role="group"
                aria-label={t('Display currency', 'Валюта отчётов', 'Валюта звітів')}
                className="inline-flex rounded-full bg-inset border border-line p-1 text-xs"
              >
                {SUPPORTED_DISPLAY_CURRENCIES.map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    aria-pressed={displayCurrency === curr}
                    onClick={() => setDisplayCurrency(curr)}
                    className={`px-2.5 py-0.5 rounded-full font-medium transition-colors ${
                      displayCurrency === curr ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {curr}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
              <span className="tabular-nums truncate">
                1 USD = {(fxRates.ratesToUah.USD ?? 41.5).toFixed(2)} ₴ · 1 EUR ={' '}
                {(fxRates.ratesToUah.EUR ?? 44.8).toFixed(2)} ₴
              </span>
              <button
                type="button"
                disabled={fxLoading}
                onClick={() =>
                  void refreshFxRates()
                    .then((snap) =>
                      onNotify(
                        `${t('Exchange rates updated', 'Курсы обновлены', 'Курси оновлено')} (${snap.source})`
                      )
                    )
                    .catch((err) => onError(err instanceof Error ? err.message : String(err)))
                }
                className="inline-flex items-center gap-1 text-accent-ink hover:underline shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${fxLoading ? 'animate-spin' : ''}`} />
                {t('Update FX', 'Обновить курс', 'Оновити курс')}
              </button>
            </div>
          </div>
        </BentoCard>

        {backupSlot}
      </div>

      <div className="lg:col-span-7 flex flex-col gap-4">
        {/* Block 1: Workspace Backdrop */}
        <BentoCard className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-ink">
              <Layers className="w-4 h-4 text-accent-ink" />
              <span>{t('Workspace Backdrop', 'Фон рабочего пространства', 'Фон робочого простору')}</span>
            </div>
            <span className="text-[11px] text-muted">
              {backdrop.preset === 'sunset' || backdrop.preset === 'night'
                ? t('Fixed palette', 'Фиксированная палитра', 'Фіксована палітра')
                : t('Light & Dark adaptive', 'Светлая и тёмная темы', 'Світла й темна теми')}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {BACKDROP_PRESETS.map((preset) => {
              const selected = backdrop.preset === preset.id;
              const presetLabel =
                locale === 'ru' ? preset.labelRu : locale === 'uk' ? preset.labelUk : preset.labelEn;
              return (
                <button
                  key={preset.id}
                  aria-pressed={selected}
                  type="button"
                  onClick={() => updateBackdrop({ preset: preset.id })}
                  className={`group relative rounded-2xl border p-2 text-left transition-all ${
                    selected
                      ? 'border-accent-ink bg-accent/15'
                      : 'border-line bg-inset/70 hover:border-muted/60'
                  }`}
                >
                  <div
                    className="h-14 w-full rounded-xl border border-line/50 overflow-hidden relative"
                    style={
                      ['solid', 'sunset', 'night'].includes(preset.id)
                        ? { background: preset.swatch }
                        : preset.getStyle(theme)
                    }
                  >
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-ink text-canvas flex items-center justify-center shadow">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between px-0.5">
                    <span className="text-xs font-medium text-ink">{presetLabel}</span>
                  </div>
                </button>
              );
            })}

            {/* Custom image tile */}
            <div
              className={`relative rounded-2xl border p-2 text-left transition-all ${
                backdrop.preset === 'custom'
                  ? 'border-accent-ink bg-accent/15'
                  : 'border-line bg-inset/70 hover:border-muted/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleUploadBackdrop(e)}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => {
                  if (backdrop.customImage && backdrop.preset !== 'custom') {
                    updateBackdrop({ preset: 'custom' });
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                className="w-full text-left"
              >
                <div
                  className="h-14 w-full rounded-xl border border-dashed border-line flex items-center justify-center overflow-hidden relative bg-card/50"
                  style={
                    backdrop.customImage
                      ? {
                          backgroundImage: `url("${backdrop.customImage}")`,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                        }
                      : undefined
                  }
                >
                  {!backdrop.customImage && <ImagePlus className="w-5 h-5 text-muted" />}
                  {backdrop.preset === 'custom' && (
                    <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-ink text-canvas flex items-center justify-center shadow">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center justify-between px-0.5">
                  <span className="text-xs font-medium text-ink">
                    {t('Custom photo', 'Своё фото', 'Своє фото')}
                  </span>
                </div>
              </button>
              {backdrop.customImage && (
                <div className="mt-1 flex items-center gap-2 px-0.5 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-info hover:underline"
                  >
                    {t('Replace', 'Заменить', 'Замінити')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateBackdrop({
                        customImage: null,
                        preset: backdrop.preset === 'custom' ? 'ocean' : backdrop.preset,
                      })
                    }
                    className="text-danger hover:underline"
                  >
                    {t('Clear', 'Удалить', 'Видалити')}
                  </button>
                </div>
              )}
            </div>
          </div>

          <label className="bento-inner p-3.5 flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-xs font-medium text-ink">
              {t(
                'Windows Acrylic for this backdrop',
                'Windows Acrylic для этого фона',
                'Windows Acrylic для цього тла'
              )}
              {acrylic.unavailable && (
                <span className="block text-muted">
                  {t(
                    'Desktop blur unavailable',
                    'Размытие рабочего стола недоступно',
                    'Розмиття робочого столу недоступне'
                  )}
                </span>
              )}
            </span>
            <input
              type="checkbox"
              role="switch"
              className="h-4 w-4 accent-current"
              checked={acrylic.enabled}
              onChange={acrylic.toggle}
            />
          </label>
          <div className="bento-inner p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{t('Backdrop blur', 'Размытие фона', 'Розмиття фону')}</span>
                <span className="tabular-nums font-medium text-ink">{backdrop.blur} px</span>
              </div>
              <input
                type="range"
                min={0}
                max={16}
                step={1}
                disabled={backdrop.preset === 'solid'}
                value={Math.min(16, backdrop.blur)}
                onChange={(e) => updateBackdrop({ blur: Number(e.target.value) })}
                className="w-full accent-emerald-500 cursor-pointer"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">
                  {t('Readability scrim', 'Затемнение подложки', 'Затемнення підкладки')}
                </span>
                <span className="tabular-nums font-medium text-ink">{backdrop.scrim}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={75}
                step={5}
                disabled={backdrop.preset === 'solid'}
                value={backdrop.scrim}
                onChange={(e) => updateBackdrop({ scrim: Number(e.target.value) })}
                className="w-full accent-emerald-500 cursor-pointer"
              />
            </label>
          </div>
        </BentoCard>

        {/* Block 2: Transparency & Auto-Hiding Navigation Sidebar */}
        <BentoCard className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-ink">
              <SlidersHorizontal className="w-4 h-4 text-accent-ink" />
              <span>{t('Transparency & Sidebar', 'Прозрачность и панель', 'Прозорість і панель')}</span>
            </div>

            <div className="inline-flex rounded-full bg-inset border border-line p-1 text-xs">
              {(
                [
                  ['airy', t('Ultra', 'Ультра-стекло', 'Ультра-скло')],
                  ['frosted', t('Frosted', 'Стекло', 'Скло')],
                  ['solid', t('Dense', 'Плотный', 'Щільний')],
                ] as [GlassLevel, string][]
              ).map(([lvl, lbl]) => (
                <button
                  key={lvl}
                  type="button"
                  disabled={backdrop.preset === 'solid'}
                  onClick={() => updateBackdrop({ glass: lvl, ...GLASS_PRESETS[lvl] })}
                  className={`px-2.5 py-1 rounded-full font-medium transition-colors ${
                    backdrop.glass === lvl ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {backdrop.preset === 'solid' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-inset border border-line px-3.5 py-2.5 text-xs">
              <span className="text-muted">
                {t(
                  'Choose any backdrop preset or custom photo to activate frosted glass transparency.',
                  'В режиме «Чистый» фон однотонный. Включите любой фон, чтобы видеть эффект стекла.',
                  'У режимі «Мінімал» фон однотонний. Увімкніть будь-який фон для ефекту скла.'
                )}
              </span>
              <button
                type="button"
                onClick={() => updateBackdrop({ preset: 'ocean' })}
                className="px-2.5 py-1 rounded-lg bg-accent/20 text-accent-ink font-medium hover:bg-accent/30 transition-colors shrink-0"
              >
                {t('Use Ocean', 'Включить «Океан»', 'Увімкнути «Океан»')}
              </button>
            </div>
          )}

          <div className="bento-inner p-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted">
                    {t('Cards transparency', 'Прозрачность карточек', 'Прозорість карток')}
                  </span>
                  <span className="tabular-nums font-medium text-ink">{backdrop.cardTransparency}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={2}
                  disabled={backdrop.preset === 'solid'}
                  value={backdrop.cardTransparency}
                  onChange={(e) => updateBackdrop({ cardTransparency: Number(e.target.value) })}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </label>

              <label className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted">
                    {t('Sidebar transparency', 'Прозрачность боковой панели', 'Прозорість бічної панелі')}
                  </span>
                  <span className="tabular-nums font-medium text-ink">{backdrop.railTransparency}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={76}
                  step={2}
                  disabled={backdrop.preset === 'solid'}
                  value={Math.min(76, backdrop.railTransparency)}
                  onChange={(e) => updateBackdrop({ railTransparency: Number(e.target.value) })}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </label>
            </div>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{t('Glass blur', 'Размытие стекла', 'Розмиття скла')}</span>
                <span className="tabular-nums font-medium text-ink">{backdrop.cardBlur} px</span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                disabled={backdrop.preset === 'solid'}
                value={Math.min(20, backdrop.cardBlur)}
                onChange={(e) => updateBackdrop({ cardBlur: Number(e.target.value) })}
                className="w-full accent-emerald-500 cursor-pointer"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <PanelLeft className="w-4 h-4 text-muted shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-ink">
                  {t('Top navigation', 'Верхняя навигация', 'Верхня навігація')}
                </div>
                <div className="text-[11px] text-muted">
                  {t(
                    'Turn off for a fixed sidebar',
                    'Выключите для боковой панели',
                    'Вимкніть для бічної панелі'
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={backdrop.autoHideRail}
              aria-label={t('Auto-hide sidebar when idle', 'Скрывать боковую панель', 'Ховати бічну панель')}
              onClick={() => updateBackdrop({ autoHideRail: !backdrop.autoHideRail })}
              className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                backdrop.autoHideRail ? 'bg-accent-ink' : 'bg-line'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                  backdrop.autoHideRail ? 'translate-x-[18px]' : 'translate-x-[2px]'
                }`}
              />
            </button>
          </div>
        </BentoCard>
      </div>
    </div>
  );
};
