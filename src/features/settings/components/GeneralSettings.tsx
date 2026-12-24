import { useAcrylic } from '../../../app/acrylic';
import React, { useCallback, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Globe,
  ImagePlus,
  Layers,
  Monitor,
  Moon,
  PanelLeft,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  Wallet,
} from 'lucide-react';
import { ThemeMode, usePreferences } from '../../../app/LifeOSContext';
import {
  BACKDROP_PRESETS,
  BackdropPreset,
  BackdropSettings,
  compressImageToDataUrl,
  DEFAULT_GLASS_OPTICS,
  DesktopMaterial,
  GLASS_PRESETS,
  GlassLevel,
  NavMode,
} from '../../../app/backdrop';
import { tr } from '../../../app/i18n';
import { BentoCard } from '../../../components/bento/BentoCard';
import { GlassSwitch } from '../../../components/ui/GlassSwitch';
import { SUPPORTED_DISPLAY_CURRENCIES } from '../../../services/CurrencyService';

interface GeneralSettingsProps {
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
  backupSlot?: React.ReactNode;
}

/**
 * Distinct, theme-aware miniature preview for each active backdrop preset.
 * Reflects the real light/dark palette of Minimal, Ocean, Sage Mist, Aurora,
 * Warm Dusk, Sunset, Mist, and Night without repeating identical alpine thumbnails.
 */
const BackdropPreviewArt: React.FC<{
  presetId: Exclude<BackdropPreset, 'custom'>;
  theme: 'light' | 'dark';
}> = ({ presetId, theme }) => {
  const isDark = theme === 'dark';

  const bgByPreset: Record<Exclude<BackdropPreset, 'custom'>, string> = {
    acrylic: isDark
      ? 'radial-gradient(circle at 22% 28%, rgba(56, 189, 248, 0.55), transparent 48%), radial-gradient(circle at 78% 72%, rgba(99, 102, 241, 0.52), transparent 50%), linear-gradient(135deg, #0f172a 0%, #1e293b 52%, #111827 100%)'
      : 'radial-gradient(circle at 22% 28%, rgba(125, 211, 252, 0.72), transparent 50%), radial-gradient(circle at 78% 72%, rgba(165, 180, 252, 0.62), transparent 52%), linear-gradient(135deg, #e2e8f0 0%, #f1f5f9 55%, #dbeafe 100%)',
    solid: isDark
      ? 'linear-gradient(135deg, #14151c 0%, #1c1e27 55%, #262935 100%)'
      : 'linear-gradient(135deg, #f3f4f7 0%, #ebedf2 60%, #e4e7ee 100%)',
    ocean: isDark
      ? 'radial-gradient(circle at 75% 22%, rgba(58, 125, 123, 0.72), transparent 55%), linear-gradient(145deg, #071318 0%, #0e242c 52%, #0a171c 100%)'
      : 'radial-gradient(circle at 75% 22%, rgba(122, 186, 178, 0.72), transparent 58%), linear-gradient(145deg, #d8e7e7 0%, #c1d8d8 52%, #cfe0dc 100%)',
    sage: isDark
      ? 'radial-gradient(circle at 22% 24%, rgba(102, 176, 128, 0.55), transparent 55%), radial-gradient(circle at 82% 80%, rgba(58, 124, 96, 0.48), transparent 55%), linear-gradient(140deg, #0d1611 0%, #18271e 55%, #101b15 100%)'
      : 'radial-gradient(circle at 22% 24%, rgba(126, 194, 146, 0.6), transparent 55%), radial-gradient(circle at 82% 80%, rgba(148, 204, 174, 0.5), transparent 55%), linear-gradient(140deg, #e1ece4 0%, #d0e1d5 55%, #dce8df 100%)',
    aurora: isDark
      ? 'radial-gradient(circle at 22% 22%, rgba(45, 212, 191, 0.55), transparent 52%), radial-gradient(circle at 78% 30%, rgba(99, 102, 241, 0.52), transparent 50%), linear-gradient(145deg, #0b111c 0%, #142235 55%, #12172b 100%)'
      : 'radial-gradient(circle at 22% 22%, rgba(82, 200, 182, 0.52), transparent 54%), radial-gradient(circle at 78% 30%, rgba(136, 144, 244, 0.45), transparent 52%), linear-gradient(145deg, #dce9eb 0%, #dae1f2 55%, #e2e8f4 100%)',
    dusk: isDark
      ? 'radial-gradient(circle at 72% 28%, rgba(230, 152, 108, 0.62), transparent 52%), linear-gradient(160deg, #3c2627 0%, #6a4440 48%, #24191e 100%)'
      : 'radial-gradient(circle at 72% 28%, rgba(242, 184, 150, 0.72), transparent 54%), linear-gradient(160deg, #f6e7df 0%, #e7cfc4 52%, #d8c2ba 100%)',
    sunset: isDark
      ? 'radial-gradient(circle at 28% 26%, rgba(255, 190, 148, 0.78), transparent 48%), linear-gradient(145deg, #c97282 0%, #86455d 50%, #3a1f30 100%)'
      : 'radial-gradient(circle at 28% 26%, rgba(255, 194, 158, 0.85), transparent 50%), linear-gradient(145deg, #fae2df 0%, #ebbfc7 52%, #d9a7b6 100%)',
    mist: isDark
      ? 'radial-gradient(circle at 78% 22%, rgba(176, 166, 206, 0.52), transparent 52%), linear-gradient(155deg, #2b293e 0%, #4b4766 50%, #1d1c2b 100%)'
      : 'radial-gradient(circle at 78% 22%, rgba(188, 178, 218, 0.65), transparent 54%), linear-gradient(155deg, #eceaf5 0%, #dad6ea 52%, #cbc7df 100%)',
    night: isDark
      ? 'radial-gradient(circle at 74% 22%, rgba(130, 156, 212, 0.45), transparent 48%), linear-gradient(160deg, #0d1120 0%, #1c2440 52%, #111426 100%)'
      : 'radial-gradient(circle at 74% 22%, rgba(132, 156, 210, 0.5), transparent 50%), linear-gradient(160deg, #dce3f3 0%, #c6d0e8 52%, #b7c2de 100%)',
  };

  const surfaceBg = isDark ? 'rgba(28, 30, 39, 0.72)' : 'rgba(255, 255, 255, 0.78)';
  const surfaceBorder = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.12)';
  const barMuted = isDark ? 'rgba(244, 245, 248, 0.28)' : 'rgba(15, 23, 42, 0.22)';
  const accentDot = presetId === 'sunset' ? '#ff9f6e' : presetId === 'aurora' ? '#2dd4bf' : '#30d158';

  return (
    <div className="absolute inset-0" style={{ background: bgByPreset[presetId] }}>
      {/* Subtle preset-specific landscape/atmosphere silhouette */}
      {presetId === 'acrylic' && (
        <>
          <div
            className="absolute inset-0"
            style={{
              background: isDark ? 'rgba(18, 22, 34, 0.35)' : 'rgba(255, 255, 255, 0.4)',
              backdropFilter: 'blur(3px)',
            }}
            aria-hidden="true"
          />
          <span
            aria-hidden="true"
            className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md text-[9px] font-medium border"
            style={{
              background: isDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.72)',
              borderColor: isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(15, 23, 42, 0.14)',
              color: isDark ? '#f1f5f9' : '#0f172a',
            }}
          >
            Acrylic
          </span>
        </>
      )}
      {presetId === 'ocean' && (
        <svg viewBox="0 0 120 56" className="absolute inset-0 w-full h-full opacity-55" aria-hidden="true">
          <path
            d="M0,36 C28,28 52,42 84,33 C102,28 112,32 120,30 L120,56 L0,56 Z"
            fill={isDark ? '#071419' : '#9bbab8'}
          />
        </svg>
      )}
      {presetId === 'dusk' && (
        <svg viewBox="0 0 120 56" className="absolute inset-0 w-full h-full opacity-55" aria-hidden="true">
          <path
            d="M0,44 L28,28 L54,39 L84,22 L120,40 L120,56 L0,56 Z"
            fill={isDark ? '#211519' : '#b7988f'}
          />
        </svg>
      )}
      {presetId === 'sunset' && (
        <div
          className="absolute top-2 left-3 w-5 h-5 rounded-full opacity-75 blur-[1px]"
          style={{ background: isDark ? '#ffd2a8' : '#f59e7a' }}
          aria-hidden="true"
        />
      )}
      {presetId === 'mist' && (
        <div
          className="absolute inset-x-0 bottom-0 h-6 opacity-45"
          style={{
            background: isDark
              ? 'linear-gradient(to top, rgba(196,190,224,0.45), transparent)'
              : 'linear-gradient(to top, rgba(255,255,255,0.75), transparent)',
          }}
          aria-hidden="true"
        />
      )}
      {presetId === 'night' && (
        <svg viewBox="0 0 120 56" className="absolute inset-0 w-full h-full opacity-75" aria-hidden="true">
          <circle cx="18" cy="12" r="1.2" fill={isDark ? '#e2e8f0' : '#475569'} />
          <circle cx="42" cy="8" r="0.9" fill={isDark ? '#cbd5e1' : '#64748b'} />
          <circle cx="88" cy="14" r="1.3" fill={isDark ? '#f8fafc' : '#334155'} />
          <circle cx="104" cy="9" r="0.9" fill={isDark ? '#cbd5e1' : '#64748b'} />
        </svg>
      )}

      {/* Mini Soft Glass UI Wireframe to show Light/Dark surface contrast */}
      <div className="absolute inset-x-2 bottom-1.5 flex items-end gap-1.5 pointer-events-none">
        <div
          className="w-4 h-7 rounded-md border"
          style={{ background: surfaceBg, borderColor: surfaceBorder }}
        />
        <div
          className="flex-1 h-7 rounded-md border px-1.5 py-1 flex flex-col justify-between"
          style={{ background: surfaceBg, borderColor: surfaceBorder }}
        >
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: accentDot }} />
            <span className="h-1 w-7 rounded-full" style={{ background: barMuted }} />
          </div>
          <span className="h-1 w-11 rounded-full opacity-70" style={{ background: barMuted }} />
        </div>
      </div>
    </div>
  );
};

interface GlassSliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  minHint?: string;
  maxHint?: string;
  onChange: (value: number) => void;
}

const GlassSliderField: React.FC<GlassSliderFieldProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '%',
  disabled = false,
  minHint,
  maxHint,
  onChange,
}) => {
  const clamped = Math.max(min, Math.min(max, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
  const formatted = unit === 'px' ? `${clamped} px` : `${clamped}${unit}`;

  return (
    <label className="block space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-ink truncate">{label}</span>
        <span className="tabular-nums font-semibold text-ink shrink-0">{formatted}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        aria-label={label}
        aria-valuetext={formatted}
        disabled={disabled}
        value={clamped}
        onChange={(e) => onChange(Number(e.target.value))}
        className="glass-slider"
        style={{ '--slider-progress': `${pct.toFixed(1)}%` } as React.CSSProperties}
      />
      {(minHint || maxHint) && (
        <div className="flex items-center justify-between text-[10.5px] text-muted">
          <span>{minHint ?? ''}</span>
          <span>{maxHint ?? ''}</span>
        </div>
      )}
    </label>
  );
};

const GlassStudioPreview: React.FC<{
  backdrop: BackdropSettings;
  theme: 'light' | 'dark';
  materialLabel: string;
  acrylicActive: boolean;
}> = ({ backdrop, theme, materialLabel, acrylicActive }) => {
  const isDark = theme === 'dark';
  const isSolid = backdrop.preset === 'solid';
  const surfaceRgb = isDark ? '28 30 39' : '255 255 255';
  const canvasRgb = isDark ? '20 21 28' : '243 244 247';
  const winTint = isSolid ? 1 : Math.max(0.08, 0.72 * (1 - backdrop.windowTransparency / 100));
  const frostAlpha = isSolid ? 0 : (backdrop.backdropFrost / 100) * 0.34;
  const headerAlpha = isSolid ? 0.94 : Math.max(0.04, 1 - backdrop.headerTransparency / 100);
  const cardAlpha = isSolid ? 0.98 : Math.max(0.14, 1 - backdrop.cardTransparency / 100);
  const railAlpha = isSolid ? 0.95 : Math.max(0.16, 1 - backdrop.railTransparency / 100);
  const borderAlpha = isDark
    ? 0.05 + (backdrop.borderLuminosity / 100) * 0.16
    : 0.04 + (backdrop.borderLuminosity / 100) * 0.11;
  const borderColor = isDark
    ? `rgb(255 255 255 / ${borderAlpha.toFixed(3)})`
    : `rgb(15 23 42 / ${borderAlpha.toFixed(3)})`;
  const rimAlpha = isDark
    ? 0.03 + (backdrop.borderLuminosity / 100) * 0.15
    : 0.35 + (backdrop.borderLuminosity / 100) * 0.55;
  const rimColor = `rgb(255 255 255 / ${rimAlpha.toFixed(3)})`;
  const blurPx = isSolid ? 0 : Math.min(14, Math.round(backdrop.cardBlur * 0.6));
  const bgBlurPx = isSolid ? 0 : Math.round((backdrop.backdropFrost / 100) * 10);
  const sat = `${backdrop.glassSaturation}%`;

  return (
    <div
      className="relative h-[116px] w-full rounded-2xl overflow-hidden border"
      style={{
        borderColor,
        background: isDark
          ? 'radial-gradient(circle at 18% 28%, #38bdf8 0%, transparent 45%), radial-gradient(circle at 82% 24%, #fb923c 0%, transparent 46%), radial-gradient(circle at 52% 88%, #818cf8 0%, transparent 52%), linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #111827 100%)'
          : 'radial-gradient(circle at 18% 28%, #7dd3fc 0%, transparent 48%), radial-gradient(circle at 82% 22%, #fdba74 0%, transparent 48%), radial-gradient(circle at 52% 88%, #c4b5fd 0%, transparent 55%), linear-gradient(135deg, #e2e8f0 0%, #f1f5f9 55%, #dbeafe 100%)',
      }}
      aria-hidden="true"
    >
      {/* Simulated desktop blur / matte veil */}
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(145deg, rgb(${surfaceRgb} / ${frostAlpha.toFixed(3)}), rgb(${canvasRgb} / ${(frostAlpha * 0.65).toFixed(3)})), rgb(${canvasRgb} / ${winTint.toFixed(2)})`,
          backdropFilter: bgBlurPx > 0 ? `blur(${bgBlurPx}px)` : undefined,
          WebkitBackdropFilter: bgBlurPx > 0 ? `blur(${bgBlurPx}px)` : undefined,
        }}
      />

      {/* Mini window shell */}
      <div className="relative h-full w-full flex flex-col">
        {/* Mini topbar */}
        <div
          className="h-7 px-2.5 flex items-center justify-between gap-2 shrink-0"
          style={{
            background:
              backdrop.seamlessHeader && !isSolid
                ? `linear-gradient(to bottom, rgb(${surfaceRgb} / ${headerAlpha.toFixed(2)}), rgb(${surfaceRgb} / ${(headerAlpha * 0.45).toFixed(2)}))`
                : `rgb(${surfaceRgb} / ${headerAlpha.toFixed(2)})`,
            borderBottom:
              backdrop.seamlessHeader && !isSolid ? '1px solid transparent' : `1px solid ${borderColor}`,
          }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-focus/90 shrink-0" />
            <span
              className="h-1.5 w-10 rounded-full"
              style={{ background: isDark ? 'rgb(255 255 255 / 0.45)' : 'rgb(15 23 42 / 0.35)' }}
            />
          </div>
          <span
            className="px-2 py-0.5 rounded-full text-[10px] font-medium tabular-nums border truncate max-w-[170px]"
            style={{
              background: isDark ? 'rgb(15 23 42 / 0.48)' : 'rgb(255 255 255 / 0.72)',
              borderColor,
              color: isDark ? '#f8fafc' : '#0f172a',
            }}
          >
            {acrylicActive && !isSolid
              ? `${materialLabel} · ${backdrop.windowTransparency}%`
              : isSolid
                ? 'Solid'
                : `${backdrop.windowTransparency}%`}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: isDark ? 'rgb(255 255 255 / 0.35)' : 'rgb(15 23 42 / 0.25)' }}
            />
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: isDark ? 'rgb(255 255 255 / 0.35)' : 'rgb(15 23 42 / 0.25)' }}
            />
          </div>
        </div>

        {/* Mini workspace row: side dock + 2 frosted cards */}
        <div className="flex-1 min-h-0 flex items-stretch gap-2 p-2">
          <div
            className="w-7 rounded-xl border flex flex-col items-center justify-center gap-1.5 shrink-0"
            style={{
              background: `rgb(${surfaceRgb} / ${railAlpha.toFixed(2)})`,
              borderColor,
              backdropFilter: blurPx > 0 ? `blur(${blurPx}px) saturate(${sat})` : undefined,
              WebkitBackdropFilter: blurPx > 0 ? `blur(${blurPx}px) saturate(${sat})` : undefined,
            }}
          >
            <span className="w-2.5 h-2.5 rounded-md bg-focus/85" />
            <span
              className="w-2.5 h-2 rounded-md"
              style={{ background: isDark ? 'rgb(255 255 255 / 0.24)' : 'rgb(15 23 42 / 0.18)' }}
            />
            <span
              className="w-2.5 h-2 rounded-md"
              style={{ background: isDark ? 'rgb(255 255 255 / 0.2)' : 'rgb(15 23 42 / 0.14)' }}
            />
          </div>

          <div
            className="flex-1 min-w-0 rounded-xl border p-2 flex flex-col justify-between"
            style={{
              background: `rgb(${surfaceRgb} / ${cardAlpha.toFixed(2)})`,
              borderColor,
              boxShadow: `inset 0 1px 0 ${rimColor}`,
              backdropFilter: blurPx > 0 ? `blur(${blurPx}px) saturate(${sat})` : undefined,
              WebkitBackdropFilter: blurPx > 0 ? `blur(${blurPx}px) saturate(${sat})` : undefined,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="h-1.5 w-14 rounded-full"
                style={{ background: isDark ? 'rgb(255 255 255 / 0.45)' : 'rgb(15 23 42 / 0.32)' }}
              />
              <span className="w-2 h-2 rounded-full bg-accent" />
            </div>
            <div className="space-y-1">
              <div
                className="h-1.5 w-4/5 rounded-full"
                style={{ background: isDark ? 'rgb(10 132 255 / 0.85)' : 'rgb(0 122 255 / 0.8)' }}
              />
              <div
                className="h-1.5 w-3/5 rounded-full"
                style={{ background: isDark ? 'rgb(255 255 255 / 0.28)' : 'rgb(15 23 42 / 0.2)' }}
              />
            </div>
          </div>

          <div
            className="hidden sm:flex w-[34%] rounded-xl border p-2 flex-col justify-between shrink-0"
            style={{
              background: `rgb(${surfaceRgb} / ${cardAlpha.toFixed(2)})`,
              borderColor,
              boxShadow: `inset 0 1px 0 ${rimColor}`,
              backdropFilter: blurPx > 0 ? `blur(${blurPx}px) saturate(${sat})` : undefined,
              WebkitBackdropFilter: blurPx > 0 ? `blur(${blurPx}px) saturate(${sat})` : undefined,
            }}
          >
            <span
              className="h-1.5 w-10 rounded-full"
              style={{ background: isDark ? 'rgb(255 255 255 / 0.4)' : 'rgb(15 23 42 / 0.28)' }}
            />
            <div className="flex items-end gap-1 h-7">
              <span className="flex-1 h-3 rounded-sm bg-focus/35" />
              <span className="flex-1 h-5 rounded-sm bg-focus/55" />
              <span className="flex-1 h-7 rounded-sm bg-accent/85" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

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
  const [showFineTune, setShowFineTune] = useState(false);

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const activePresetMeta = BACKDROP_PRESETS.find((p) => p.id === backdrop.preset);
  const activePresetLabel =
    backdrop.preset === 'custom'
      ? t('Custom photo', 'Своё фото', 'Своє фото')
      : activePresetMeta
        ? locale === 'ru'
          ? activePresetMeta.labelRu
          : locale === 'uk'
            ? activePresetMeta.labelUk
            : activePresetMeta.labelEn
        : backdrop.preset;

  const materialOptions: Array<{ id: DesktopMaterial; label: string; desc: string }> = [
    {
      id: 'acrylic',
      label: 'Acrylic',
      desc: t(
        'Translucent blur showing windows and wallpaper behind TauriOS.',
        'Полупрозрачное размытие окон и рабочего стола позади приложения.',
        'Напівпрозоре розмиття вікон і робочого столу позаду застосунку.'
      ),
    },
    {
      id: 'mica',
      label: 'Mica',
      desc: t(
        'Subtle desktop wallpaper tint that keeps strong contrast.',
        'Мягкий оттенок обоев рабочего стола с высоким контрастом.',
        'М’який відтінок шпалер робочого столу з високим контрастом.'
      ),
    },
    {
      id: 'mica-alt',
      label: 'Mica Alt',
      desc: t(
        'Deeper tabbed-window tint designed for crisp reading.',
        'Более глубокий оттенок фона для комфортного чтения.',
        'Глибший відтінок тла для комфортного читання.'
      ),
    },
    {
      id: 'clear',
      label: t('Clear Blur', 'Чистое размытие', 'Чисте розмиття'),
      desc: t(
        'Direct tinted blur that responds smoothly to the opacity slider.',
        'Прямое размытие с точной реакцией на ползунок прозрачности.',
        'Пряме розмиття з точною реакцією на повзунок прозорості.'
      ),
    },
  ];
  const activeMaterial = materialOptions.find((m) => m.id === backdrop.desktopMaterial) ?? materialOptions[0];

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
        <BentoCard tone="settings" className="p-5 space-y-4">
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

          <div className="space-y-1.5 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-ink">{t('Theme', 'Тема', 'Тема')}</span>
                {themeMode === 'system' && (
                  <span className="px-1.5 py-0.5 rounded-md bg-inset border border-line text-[10px] text-muted">
                    {theme === 'dark'
                      ? t('Now: Dark', 'Сейчас: тёмная', 'Зараз: темна')
                      : t('Now: Light', 'Сейчас: светлая', 'Зараз: світла')}
                  </span>
                )}
              </div>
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
                    className={`inline-flex items-center gap-1 px-2.5 max-[320px]:px-0.5 py-1 rounded-full font-medium transition-colors ${
                      themeMode === mode ? 'glass-pill-active' : 'text-muted hover:text-ink'
                    }`}
                  >
                    <Icon className="w-3 h-3 max-[320px]:hidden" />
                    {lbl}
                  </button>
                ))}
              </div>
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
                    locale === lang ? 'glass-pill-active' : 'text-muted hover:text-ink'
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
                      displayCurrency === curr ? 'glass-pill-active' : 'text-muted hover:text-ink'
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
        {/* Block 1: Workspace Backdrop with distinct Light & Dark thumbnails */}
        <BentoCard tone="settings" className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-ink">
              <Layers className="w-4 h-4 text-accent-ink" />
              <span>{t('Workspace Backdrop', 'Фон рабочего пространства', 'Фон робочого простору')}</span>
            </div>
            <span className="text-[11px] text-muted">
              {theme === 'dark'
                ? t('Dark palette preview', 'Предпросмотр: тёмная тема', 'Попередній перегляд: темна тема')
                : t(
                    'Light palette preview',
                    'Предпросмотр: светлая тема',
                    'Попередній перегляд: світла тема'
                  )}
            </span>
          </div>

          <div className="grid grid-cols-2 max-[320px]:grid-cols-1 sm:grid-cols-3 gap-2.5">
            {BACKDROP_PRESETS.map((preset) => {
              const selected = backdrop.preset === preset.id;
              const presetLabel =
                locale === 'ru' ? preset.labelRu : locale === 'uk' ? preset.labelUk : preset.labelEn;
              return (
                <button
                  key={preset.id}
                  aria-pressed={selected}
                  type="button"
                  onClick={() =>
                    updateBackdrop(
                      preset.id === 'acrylic' && backdrop.cardTransparency < 20
                        ? { preset: preset.id, cardTransparency: 32 }
                        : { preset: preset.id }
                    )
                  }
                  className={`group relative rounded-2xl border p-2 text-left transition-all ${
                    selected
                      ? 'border-accent-ink bg-accent/15'
                      : 'border-line bg-inset/70 hover:border-muted/60'
                  }`}
                >
                  <div className="h-14 w-full rounded-xl border border-line/50 overflow-hidden relative">
                    <BackdropPreviewArt presetId={preset.id} theme={theme} />
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-focus text-white flex items-center justify-center shadow z-10">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between px-0.5">
                    <span className="text-xs font-medium text-ink truncate">{presetLabel}</span>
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
                aria-label={t('Custom photo', 'Своё фото', 'Своє фото')}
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
                    <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-focus text-white flex items-center justify-center shadow">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center justify-between px-0.5">
                  <span className="text-xs font-medium text-ink truncate">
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

          {/* Live interactive preview of the active glass configuration */}
          <GlassStudioPreview
            backdrop={backdrop}
            theme={theme}
            materialLabel={activeMaterial.label}
            acrylicActive={acrylic.enabled}
          />

          {/* Per-backdrop Windows Desktop Glass toggle, material & window/header controls */}
          <div className="bento-inner p-3.5 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Sparkles className="w-4 h-4 text-accent-ink shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-ink">
                    {t(
                      `Windows Acrylic for “${activePresetLabel}”`,
                      `Windows Acrylic для фона «${activePresetLabel}»`,
                      `Windows Acrylic для тла «${activePresetLabel}»`
                    )}
                  </div>
                  <p className="text-[11px] text-muted leading-snug mt-0.5">
                    {acrylic.unavailable
                      ? t(
                          'Desktop blur is unavailable on this platform or display mode.',
                          'Системное размытие рабочего стола недоступно в этом окружении.',
                          'Системне розмиття робочого столу недоступне в цьому середовищі.'
                        )
                      : activeMaterial.desc}
                  </p>
                </div>
              </div>
              <GlassSwitch
                checked={acrylic.enabled}
                onChange={acrylic.toggle}
                ariaLabel={t(
                  'Windows Acrylic for this backdrop',
                  'Windows Acrylic для этого фона',
                  'Windows Acrylic для цього тла'
                )}
              />
            </div>

            {/* 4-way Windows native material selector */}
            <div className="pt-2.5 border-t border-line/60 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">
                {t('Desktop material', 'Материал стекла Windows', 'Матеріал скла Windows')}
              </span>
              <div
                role="group"
                aria-label={t('Desktop material', 'Материал стекла Windows', 'Матеріал скла Windows')}
                className="inline-flex flex-wrap max-w-full rounded-2xl sm:rounded-full bg-inset border border-line p-1 text-xs gap-0.5"
              >
                {materialOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!acrylic.enabled || backdrop.preset === 'solid'}
                    aria-pressed={backdrop.desktopMaterial === opt.id}
                    onClick={() => updateBackdrop({ desktopMaterial: opt.id })}
                    className={`px-2.5 py-1 rounded-full font-medium whitespace-nowrap transition-colors ${
                      backdrop.desktopMaterial === opt.id ? 'glass-pill-active' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Window & Top Bar Surface Sliders */}
            <div className="pt-2.5 border-t border-line/60 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <GlassSliderField
                label={t('Window background transparency', 'Прозрачность фона окна', 'Прозорість фону вікна')}
                min={0}
                max={100}
                step={1}
                disabled={!acrylic.enabled || backdrop.preset === 'solid'}
                value={backdrop.windowTransparency}
                minHint={t('Matte', 'Матовый', 'Матовий')}
                maxHint={t('Clear glass', 'Чистое стекло', 'Чисте скло')}
                onChange={(val) => updateBackdrop({ windowTransparency: val })}
              />

              <GlassSliderField
                label={t('Background frost', 'Матовость фона', 'Матовість фону')}
                min={0}
                max={100}
                step={1}
                disabled={backdrop.preset === 'solid'}
                value={backdrop.backdropFrost}
                minHint={t('Clear', 'Прозрачный', 'Прозорий')}
                maxHint={t('Frosted matte', 'Матовый', 'Матовий')}
                onChange={(val) => updateBackdrop({ backdropFrost: val })}
              />

              <GlassSliderField
                label={t('Top bar transparency', 'Прозрачность верхней панели', 'Прозорість верхньої панелі')}
                min={0}
                max={95}
                step={1}
                disabled={backdrop.preset === 'solid'}
                value={backdrop.headerTransparency}
                minHint={t('Solid', 'Плотная', 'Щільна')}
                maxHint={t('See-through', 'Прозрачная', 'Прозора')}
                onChange={(val) => updateBackdrop({ headerTransparency: val })}
              />

              <div className="flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-card/35 px-3 py-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-ink truncate">
                    {t('Seamless titlebar', 'Бесшовная верхняя панель', 'Безшовна верхня панель')}
                  </div>
                  <p className="text-[10.5px] text-muted leading-snug">
                    {t(
                      'Blend top bar cleanly into backdrop',
                      'Убрать границу под верхней панелью',
                      'Прибрати межу під верхньою панеллю'
                    )}
                  </p>
                </div>
                <GlassSwitch
                  checked={backdrop.seamlessHeader}
                  disabled={backdrop.preset === 'solid'}
                  onChange={() => updateBackdrop({ seamlessHeader: !backdrop.seamlessHeader })}
                  ariaLabel={t('Seamless titlebar', 'Бесшовная верхняя панель', 'Безшовна верхня панель')}
                />
              </div>
            </div>
          </div>
        </BentoCard>

        {/* Block 2: Glass Profile, Widget Optics, Navigation & Collapsible Fine-Tune */}
        <BentoCard tone="settings" className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-ink">
              <SlidersHorizontal className="w-4 h-4 text-accent-ink" />
              <span>{t('Glass & Navigation', 'Стекло и навигация', 'Скло та навігація')}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label={t('Glass intensity', 'Интенсивность стекла', 'Інтенсивність скла')}
                className="inline-flex flex-wrap max-w-full rounded-2xl sm:rounded-full bg-inset border border-line p-1 text-xs gap-0.5"
              >
                {(
                  [
                    ['solid', t('Dense', 'Плотный', 'Щільний')],
                    ['frosted', t('Glass', 'Стекло', 'Скло')],
                    ['airy', t('Ultra Glass', 'Ультра-стекло', 'Ультра-скло')],
                    ['crystal', t('Crystal', 'Кристалл', 'Кристал')],
                  ] as [GlassLevel, string][]
                ).map(([lvl, lbl]) => (
                  <button
                    key={lvl}
                    type="button"
                    disabled={backdrop.preset === 'solid'}
                    aria-pressed={backdrop.glass === lvl}
                    onClick={() => updateBackdrop({ glass: lvl, ...GLASS_PRESETS[lvl] })}
                    className={`px-2.5 max-[320px]:px-1.5 py-1 rounded-full font-medium whitespace-nowrap transition-colors ${
                      backdrop.glass === lvl ? 'glass-pill-active' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  updateBackdrop(DEFAULT_GLASS_OPTICS);
                  onNotify(
                    t(
                      'Glass optics reset to default.',
                      'Параметры стекла сброшены по умолчанию.',
                      'Параметри скла скинуто за замовчуванням.'
                    )
                  );
                }}
                aria-label={t(
                  'Reset glass settings',
                  'Сбросить настройки стекла',
                  'Скинути налаштування скла'
                )}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-line bg-inset/80 text-xs font-medium text-muted hover:text-ink transition-colors shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t('Reset', 'Сбросить', 'Скинути')}</span>
              </button>
            </div>
          </div>

          {backdrop.preset === 'solid' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-inset border border-line px-3.5 py-2.5 text-xs">
              <span className="text-muted">
                {t(
                  'Minimal uses a clean solid canvas. Pick any backdrop preset to enable glass transparency.',
                  'В режиме «Чистый» используется однотонный фон. Выберите любой другой фон для эффекта стекла.',
                  'У режимі «Мінімал» використовується однотонний фон. Оберіть інший фон для ефекту скла.'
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

          {/* Primary widget & panel optics sliders (directly visible) */}
          <div className="bento-inner p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <GlassSliderField
              label={t('Widget transparency', 'Прозрачность виджетов', 'Прозорість віджетів')}
              min={0}
              max={85}
              step={1}
              disabled={backdrop.preset === 'solid'}
              value={backdrop.cardTransparency}
              onChange={(val) => updateBackdrop({ cardTransparency: val })}
            />

            <GlassSliderField
              label={t('Widget frost', 'Матовость виджетов', 'Матовість віджетів')}
              min={0}
              max={28}
              step={1}
              unit="px"
              disabled={backdrop.preset === 'solid'}
              value={backdrop.cardBlur}
              onChange={(val) => updateBackdrop({ cardBlur: val })}
            />

            <GlassSliderField
              label={t('Sidebar transparency', 'Прозрачность панели', 'Прозорість панелі')}
              min={0}
              max={85}
              step={1}
              disabled={backdrop.preset === 'solid'}
              value={backdrop.railTransparency}
              onChange={(val) => updateBackdrop({ railTransparency: val })}
            />

            <GlassSliderField
              label={t('Glass vibrancy', 'Насыщенность стекла', 'Насиченість скла')}
              min={100}
              max={180}
              step={5}
              disabled={backdrop.preset === 'solid'}
              value={backdrop.glassSaturation}
              onChange={(val) => updateBackdrop({ glassSaturation: val })}
            />
          </div>

          {/* Navigation layout 3-way segmented control */}
          <div className="bento-inner p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <PanelLeft className="w-4 h-4 text-muted shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-ink">
                  {t('Navigation layout', 'Расположение панели', 'Розташування панелі')}
                </div>
                <div className="text-[11px] text-muted">
                  {t(
                    'Top bar, minimalist slide-out dock, or pinned side rail',
                    'Верхняя панель, выдвижная боковая или фиксированная',
                    'Верхня панель, висувна бічна або фіксована'
                  )}
                </div>
              </div>
            </div>
            <div
              role="group"
              aria-label={t('Navigation layout', 'Расположение панели', 'Розташування панелі')}
              className="inline-flex flex-wrap max-w-full rounded-2xl sm:rounded-full bg-inset border border-line p-1 text-xs gap-0.5"
            >
              {(
                [
                  ['top', t('Top', 'Сверху', 'Зверху')],
                  ['sidebar-autohide', t('Side (auto)', 'Сбоку (авто)', 'Збоку (авто)')],
                  ['sidebar-pinned', t('Side (pinned)', 'Сбоку (фикс.)', 'Збоку (фікс.)')],
                ] as [NavMode, string][]
              ).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={backdrop.navMode === mode}
                  onClick={() => updateBackdrop({ navMode: mode, autoHideRail: mode === 'top' })}
                  className={`px-2.5 max-[359px]:px-2 py-1 rounded-full font-medium whitespace-nowrap transition-colors ${
                    backdrop.navMode === mode ? 'glass-pill-active' : 'text-muted hover:text-ink'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* Collapsible Fine-Tune disclosure */}
          <div className="border-t border-line/60 pt-2">
            <button
              type="button"
              aria-expanded={showFineTune}
              onClick={() => setShowFineTune((v) => !v)}
              className="w-full flex items-center justify-between gap-2 py-1 text-xs font-medium text-muted hover:text-ink transition-colors"
            >
              <span>{t('Fine-tune glass & backdrop', 'Тонкая настройка', 'Тонке налаштування')}</span>
              <ChevronDown className={`w-4 h-4 transition-transform ${showFineTune ? 'rotate-180' : ''}`} />
            </button>

            {showFineTune && (
              <div className="mt-2.5 bento-inner p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <GlassSliderField
                  label={t('Glass border glow', 'Свечение граней стекла', 'Світіння граней скла')}
                  min={0}
                  max={100}
                  step={5}
                  disabled={backdrop.preset === 'solid'}
                  value={backdrop.borderLuminosity}
                  onChange={(val) => updateBackdrop({ borderLuminosity: val })}
                />

                <GlassSliderField
                  label={t('Extra backdrop blur', 'Доп. размытие фона', 'Дод. розмиття фону')}
                  min={0}
                  max={24}
                  step={1}
                  unit="px"
                  disabled={backdrop.preset === 'solid'}
                  value={backdrop.blur}
                  onChange={(val) => updateBackdrop({ blur: val })}
                />

                <div className="sm:col-span-2">
                  <GlassSliderField
                    label={t('Readability scrim', 'Затемнение подложки', 'Затемнення підкладки')}
                    min={0}
                    max={75}
                    step={5}
                    disabled={backdrop.preset === 'solid'}
                    value={backdrop.scrim}
                    onChange={(val) => updateBackdrop({ scrim: val })}
                  />
                </div>
              </div>
            )}
          </div>
        </BentoCard>
      </div>
    </div>
  );
};
