import type React from 'react';

export type BackdropPreset =
  'acrylic' | 'solid' | 'ocean' | 'sage' | 'aurora' | 'dusk' | 'sunset' | 'night' | 'mist' | 'custom';
export type GlassLevel = 'solid' | 'frosted' | 'airy' | 'crystal';
export type DesktopMaterial = 'acrylic' | 'mica' | 'mica-alt' | 'clear';
export type NavMode = 'top' | 'sidebar-autohide' | 'sidebar-pinned';

export interface BackdropSettings {
  preset: BackdropPreset;
  customImage: string | null;
  glass: GlassLevel;
  desktopMaterial: DesktopMaterial;
  blur: number; // backdrop image blur: 0 - 24 px
  scrim: number; // backdrop readability scrim: 0 - 75 %
  cardTransparency: number; // 0 - 85 % (alpha = 1 - pct/100)
  railTransparency: number; // 0 - 85 %
  cardBlur: number; // frosted card blur: 0 - 28 px
  windowTransparency: number; // 0 - 100 % (DWM acrylic desktop visibility)
  backdropFrost: number; // 0 - 100 % (backdrop frosted matte intensity)
  headerTransparency: number; // 0 - 95 % (top bar transparency)
  seamlessHeader: boolean; // blend top bar into window backdrop without opaque seam
  glassSaturation: number; // 100 - 180 % (backdrop saturation boost)
  borderLuminosity: number; // 0 - 100 % (specular border & rim intensity)
  navMode: NavMode;
  autoHideRail: boolean;
}

const BACKDROP_STORAGE_KEY = 'lifeos_backdrop_v1';

export const GLASS_PRESETS: Record<
  GlassLevel,
  {
    cardTransparency: number;
    railTransparency: number;
    cardBlur: number;
    windowTransparency: number;
    backdropFrost: number;
    headerTransparency: number;
    glassSaturation: number;
    borderLuminosity: number;
  }
> = {
  solid: {
    cardTransparency: 10,
    railTransparency: 18,
    cardBlur: 6,
    windowTransparency: 40,
    backdropFrost: 55,
    headerTransparency: 34,
    glassSaturation: 110,
    borderLuminosity: 40,
  },
  frosted: {
    cardTransparency: 32,
    railTransparency: 38,
    cardBlur: 14,
    windowTransparency: 72,
    backdropFrost: 35,
    headerTransparency: 76,
    glassSaturation: 130,
    borderLuminosity: 45,
  },
  airy: {
    cardTransparency: 50,
    railTransparency: 52,
    cardBlur: 18,
    windowTransparency: 84,
    backdropFrost: 24,
    headerTransparency: 84,
    glassSaturation: 145,
    borderLuminosity: 55,
  },
  crystal: {
    cardTransparency: 64,
    railTransparency: 64,
    cardBlur: 8,
    windowTransparency: 92,
    backdropFrost: 10,
    headerTransparency: 92,
    glassSaturation: 155,
    borderLuminosity: 68,
  },
};

export const DEFAULT_BACKDROP: BackdropSettings = {
  preset: 'night',
  customImage: null,
  glass: 'crystal',
  desktopMaterial: 'clear',
  blur: 0,
  scrim: 0,
  cardTransparency: 64,
  railTransparency: 64,
  cardBlur: 8,
  windowTransparency: 92,
  backdropFrost: 10,
  headerTransparency: 92,
  seamlessHeader: true,
  glassSaturation: 155,
  borderLuminosity: 68,
  navMode: 'sidebar-autohide',
  autoHideRail: false,
};

export const DEFAULT_GLASS_OPTICS: Partial<BackdropSettings> = {
  glass: DEFAULT_BACKDROP.glass,
  desktopMaterial: DEFAULT_BACKDROP.desktopMaterial,
  blur: DEFAULT_BACKDROP.blur,
  scrim: DEFAULT_BACKDROP.scrim,
  ...GLASS_PRESETS.crystal,
  seamlessHeader: DEFAULT_BACKDROP.seamlessHeader,
};

const OCEAN_SVG_DARK = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#071318"/>
        <stop offset="45%" stop-color="#0d2229"/>
        <stop offset="100%" stop-color="#09151a"/>
      </linearGradient>
      <radialGradient id="glow1" cx="72%" cy="22%" r="48%">
        <stop offset="0%" stop-color="#3a7d7b" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#0d2229" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="glow2" cx="18%" cy="76%" r="52%">
        <stop offset="0%" stop-color="#1e4954" stop-opacity="0.5"/>
        <stop offset="100%" stop-color="#071318" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="crest1" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#7dd3c8" stop-opacity="0.06"/>
        <stop offset="50%" stop-color="#99e2d8" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#5db8ad" stop-opacity="0.05"/>
      </linearGradient>
    </defs>
    <rect width="1600" height="900" fill="url(#bg)"/>
    <rect width="1600" height="900" fill="url(#glow1)"/>
    <rect width="1600" height="900" fill="url(#glow2)"/>
    <path d="M0,490 C280,410 490,560 820,470 C1140,385 1340,475 1600,390 L1600,900 L0,900 Z" fill="#0b1d24" fill-opacity="0.72"/>
    <path d="M0,560 C340,475 610,635 980,530 C1260,450 1440,510 1600,470 L1600,900 L0,900 Z" fill="#071419" fill-opacity="0.82"/>
    <path d="M-40,445 C290,360 540,520 880,425 C1190,340 1390,425 1640,340" fill="none" stroke="url(#crest1)" stroke-width="42" stroke-linecap="round"/>
    <path d="M-40,565 C340,480 610,640 980,535 C1260,455 1440,515 1640,475" fill="none" stroke="url(#crest1)" stroke-width="18" stroke-linecap="round"/>
  </svg>`
);

const OCEAN_SVG_LIGHT = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#d8e4e3"/>
        <stop offset="50%" stop-color="#c4d6d6"/>
        <stop offset="100%" stop-color="#d4dfd9"/>
      </linearGradient>
      <radialGradient id="glow1" cx="74%" cy="22%" r="50%">
        <stop offset="0%" stop-color="#8abdb5" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#c4d6d6" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="glow2" cx="22%" cy="78%" r="50%">
        <stop offset="0%" stop-color="#96b9c2" stop-opacity="0.4"/>
        <stop offset="100%" stop-color="#d8e4e3" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1600" height="900" fill="url(#bg)"/>
    <rect width="1600" height="900" fill="url(#glow1)"/>
    <rect width="1600" height="900" fill="url(#glow2)"/>
    <path d="M0,510 C300,430 560,570 900,480 C1200,400 1390,480 1600,415 L1600,900 L0,900 Z" fill="#b7ccca" fill-opacity="0.55"/>
    <path d="M0,600 C360,520 660,645 1020,560 C1280,500 1460,545 1600,510 L1600,900 L0,900 Z" fill="#adc3c0" fill-opacity="0.6"/>
  </svg>`
);

interface BackdropPresetMeta {
  id: Exclude<BackdropPreset, 'custom'>;
  labelEn: string;
  labelRu: string;
  labelUk: string;
  swatch: string;
  getStyle: (theme: 'light' | 'dark') => React.CSSProperties;
}

export const BACKDROP_PRESETS: BackdropPresetMeta[] = [
  {
    id: 'acrylic',
    labelEn: 'Desktop Glass',
    labelRu: 'Стекло рабочего стола',
    labelUk: 'Скло робочого столу',
    swatch:
      'linear-gradient(135deg, rgba(148, 163, 184, 0.35) 0%, rgba(56, 189, 248, 0.24) 52%, rgba(30, 41, 59, 0.55) 100%)',
    getStyle: (theme) => ({
      backgroundImage:
        theme === 'dark'
          ? 'radial-gradient(circle at 20% 20%, rgba(56, 189, 248, 0.16), transparent 52%), radial-gradient(circle at 80% 80%, rgba(99, 102, 241, 0.14), transparent 55%), linear-gradient(145deg, #14151c 0%, #1c1e28 55%, #12141c 100%)'
          : 'radial-gradient(circle at 20% 20%, rgba(125, 211, 252, 0.35), transparent 52%), radial-gradient(circle at 80% 80%, rgba(165, 180, 252, 0.28), transparent 55%), linear-gradient(145deg, #e8edf5 0%, #eef2f7 55%, #e2e8f0 100%)',
    }),
  },
  {
    id: 'solid',
    labelEn: 'Minimal',
    labelRu: 'Чистый',
    labelUk: 'Мінімал',
    swatch: 'linear-gradient(135deg, rgb(var(--canvas)) 0%, rgb(var(--inset)) 100%)',
    getStyle: () => ({}),
  },
  {
    id: 'ocean',
    labelEn: 'Ocean',
    labelRu: 'Океан',
    labelUk: 'Океан',
    swatch: 'linear-gradient(135deg, #0b2027 0%, #24575c 55%, #0a171c 100%)',
    getStyle: (theme) => ({
      backgroundImage: `url("data:image/svg+xml,${theme === 'dark' ? OCEAN_SVG_DARK : OCEAN_SVG_LIGHT}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    }),
  },
  {
    id: 'sage',
    labelEn: 'Sage Mist',
    labelRu: 'Шалфей',
    labelUk: 'Шавлія',
    swatch: 'linear-gradient(135deg, #1b2f24 0%, #528466 55%, #16221c 100%)',
    getStyle: (theme) => ({
      backgroundImage:
        theme === 'dark'
          ? 'radial-gradient(circle at 18% 20%, rgba(114, 184, 138, 0.34), transparent 52%), radial-gradient(circle at 82% 78%, rgba(74, 134, 110, 0.28), transparent 55%), linear-gradient(135deg, #0c1410 0%, #14211a 50%, #0d1512 100%)'
          : 'radial-gradient(circle at 18% 20%, rgba(132, 198, 152, 0.45), transparent 52%), radial-gradient(circle at 82% 78%, rgba(154, 206, 178, 0.38), transparent 55%), linear-gradient(135deg, #dde6df 0%, #d3dfd6 50%, #dfe5df 100%)',
    }),
  },
  {
    id: 'aurora',
    labelEn: 'Aurora',
    labelRu: 'Аврора',
    labelUk: 'Аврора',
    swatch: 'linear-gradient(135deg, #10252a 0%, #2d6a64 48%, #2b3863 100%)',
    getStyle: (theme) => ({
      backgroundImage:
        theme === 'dark'
          ? 'radial-gradient(circle at 22% 24%, rgba(56, 189, 168, 0.32), transparent 50%), radial-gradient(circle at 78% 28%, rgba(99, 102, 241, 0.26), transparent 48%), radial-gradient(circle at 50% 85%, rgba(20, 83, 75, 0.35), transparent 55%), linear-gradient(145deg, #090e14 0%, #0f1b24 55%, #0b1018 100%)'
          : 'radial-gradient(circle at 22% 24%, rgba(94, 204, 186, 0.38), transparent 50%), radial-gradient(circle at 78% 28%, rgba(140, 148, 246, 0.3), transparent 48%), linear-gradient(145deg, #dae6e6 0%, #d8dfeb 55%, #dce4e2 100%)',
    }),
  },
  {
    id: 'dusk',
    labelEn: 'Warm Dusk',
    labelRu: 'Закат',
    labelUk: 'Захід',
    swatch: "url('/alpine.jpg') center / cover",
    getStyle: alpineStyle,
  },
  {
    id: 'sunset',
    labelEn: 'Sunset',
    labelRu: 'Розовый закат',
    labelUk: 'Рожевий захід',
    swatch: 'linear-gradient(140deg, #ffbe94, #c38691, #603949)',
    getStyle: alpineStyle,
  },
  {
    id: 'mist',
    labelEn: 'Mist',
    labelRu: 'Дымка',
    labelUk: 'Серпанок',
    swatch: 'linear-gradient(140deg, #c8bccc, #827e98, #37394f)',
    getStyle: () => ({
      background:
        "linear-gradient(155deg, #b5acc799, #a7789066 45%, #34354bad), url('/alpine.jpg') center / cover",
    }),
  },
  {
    id: 'night',
    labelEn: 'Night',
    labelRu: 'Ночь',
    labelUk: 'Ніч',
    swatch: 'linear-gradient(140deg, #99acc8, #505976, #222138)',
    getStyle: alpineStyle,
  },
];

function alpineStyle() {
  return { background: "url('/alpine.jpg') center / cover" };
}

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

export function loadBackdropSettings(): BackdropSettings {
  try {
    const raw = localStorage.getItem(BACKDROP_STORAGE_KEY);
    if (!raw) return DEFAULT_BACKDROP;
    const parsed = JSON.parse(raw) as Partial<BackdropSettings>;
    const validPresets: BackdropPreset[] = [...BACKDROP_PRESETS.map(({ id }) => id), 'custom'];
    const validGlass: GlassLevel[] = ['solid', 'frosted', 'airy', 'crystal'];
    const validMaterials: DesktopMaterial[] = ['acrylic', 'mica', 'mica-alt', 'clear'];
    const validNavModes: NavMode[] = ['top', 'sidebar-autohide', 'sidebar-pinned'];
    const preset = validPresets.includes(parsed.preset as BackdropPreset)
      ? (parsed.preset as BackdropPreset)
      : DEFAULT_BACKDROP.preset;
    const glass = validGlass.includes(parsed.glass as GlassLevel)
      ? (parsed.glass as GlassLevel)
      : DEFAULT_BACKDROP.glass;
    const desktopMaterial = validMaterials.includes(parsed.desktopMaterial as DesktopMaterial)
      ? (parsed.desktopMaterial as DesktopMaterial)
      : DEFAULT_BACKDROP.desktopMaterial;
    const navMode: NavMode = validNavModes.includes(parsed.navMode as NavMode)
      ? (parsed.navMode as NavMode)
      : parsed.autoHideRail === false
        ? 'sidebar-autohide'
        : 'top';
    const fallbackGlass = GLASS_PRESETS[glass];
    const customImage =
      typeof parsed.customImage === 'string' && parsed.customImage.startsWith('data:image/')
        ? parsed.customImage
        : null;

    return {
      preset: preset === 'custom' && !customImage ? 'ocean' : preset,
      customImage,
      glass,
      desktopMaterial,
      blur: typeof parsed.blur === 'number' ? clamp(parsed.blur, 0, 24) : DEFAULT_BACKDROP.blur,
      scrim: typeof parsed.scrim === 'number' ? clamp(parsed.scrim, 0, 75) : DEFAULT_BACKDROP.scrim,
      cardTransparency:
        typeof parsed.cardTransparency === 'number'
          ? clamp(parsed.cardTransparency, 0, 85)
          : fallbackGlass.cardTransparency,
      railTransparency:
        typeof parsed.railTransparency === 'number'
          ? clamp(parsed.railTransparency, 0, 85)
          : fallbackGlass.railTransparency,
      cardBlur: typeof parsed.cardBlur === 'number' ? clamp(parsed.cardBlur, 0, 28) : fallbackGlass.cardBlur,
      windowTransparency:
        typeof parsed.windowTransparency === 'number'
          ? clamp(parsed.windowTransparency, 0, 100)
          : fallbackGlass.windowTransparency,
      backdropFrost:
        typeof parsed.backdropFrost === 'number'
          ? clamp(parsed.backdropFrost, 0, 100)
          : fallbackGlass.backdropFrost,
      headerTransparency:
        typeof parsed.headerTransparency === 'number'
          ? clamp(parsed.headerTransparency, 0, 95)
          : fallbackGlass.headerTransparency,
      seamlessHeader:
        typeof parsed.seamlessHeader === 'boolean' ? parsed.seamlessHeader : DEFAULT_BACKDROP.seamlessHeader,
      glassSaturation:
        typeof parsed.glassSaturation === 'number'
          ? clamp(parsed.glassSaturation, 100, 180)
          : fallbackGlass.glassSaturation,
      borderLuminosity:
        typeof parsed.borderLuminosity === 'number'
          ? clamp(parsed.borderLuminosity, 0, 100)
          : fallbackGlass.borderLuminosity,
      navMode,
      autoHideRail: navMode === 'top',
    };
  } catch {
    return DEFAULT_BACKDROP;
  }
}

export function saveBackdropSettings(settings: BackdropSettings): void {
  try {
    localStorage.setItem(BACKDROP_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export function applyBackdropCssTokens(settings: BackdropSettings): void {
  const root = document.documentElement;
  const isRich = settings.preset !== 'solid';
  root.setAttribute('data-backdrop', isRich ? 'rich' : 'solid');

  root.dataset.preset = settings.preset;
  root.dataset.seamlessHeader =
    (settings.seamlessHeader ?? DEFAULT_BACKDROP.seamlessHeader) ? 'true' : 'false';
  root.dataset.desktopMaterial = settings.desktopMaterial ?? DEFAULT_BACKDROP.desktopMaterial;

  const cardTransparency = clamp(settings.cardTransparency ?? DEFAULT_BACKDROP.cardTransparency, 0, 85);
  const railTransparency = clamp(settings.railTransparency ?? DEFAULT_BACKDROP.railTransparency, 0, 85);
  const headerTransparency = clamp(settings.headerTransparency ?? DEFAULT_BACKDROP.headerTransparency, 0, 95);
  const glassSaturation = clamp(settings.glassSaturation ?? DEFAULT_BACKDROP.glassSaturation, 100, 180);
  const borderLuminosity = clamp(settings.borderLuminosity ?? DEFAULT_BACKDROP.borderLuminosity, 0, 100);
  const seamlessHeader = settings.seamlessHeader ?? DEFAULT_BACKDROP.seamlessHeader;

  const cardAlpha = Math.max(0.14, 1 - cardTransparency / 100);
  const insetAlpha = Math.max(0.36, cardAlpha * 0.84);
  const railAlpha = Math.max(0.16, 1 - railTransparency / 100);
  const headerAlpha = Math.max(0.04, 1 - headerTransparency / 100);
  const cardBlur = clamp(settings.cardBlur ?? DEFAULT_BACKDROP.cardBlur, 0, 28);
  const railBlur = clamp(cardBlur, 0, 24);
  const headerBlur = seamlessHeader
    ? Math.min(12, Math.round(cardBlur * 0.5))
    : Math.min(20, Math.max(8, cardBlur));
  const cardFrostAlpha = (cardBlur / 28) * 0.14;
  const backdropFrost = clamp(settings.backdropFrost ?? DEFAULT_BACKDROP.backdropFrost, 0, 100);
  const backdropFrostAlpha = (backdropFrost / 100) * 0.34;
  const backdropFrostBlur = Math.round((backdropFrost / 100) * 16);
  const borderScale = 0.45 + (borderLuminosity / 100) * 1.25;
  const borderAlphaLight = 0.04 + (borderLuminosity / 100) * 0.11;
  const borderAlphaDark = 0.05 + (borderLuminosity / 100) * 0.16;
  const rimAlphaLight = 0.35 + (borderLuminosity / 100) * 0.55;
  const rimAlphaDark = 0.03 + (borderLuminosity / 100) * 0.15;

  root.style.setProperty('--card-alpha', cardAlpha.toFixed(2));
  root.style.setProperty('--inset-alpha', insetAlpha.toFixed(2));
  root.style.setProperty('--rail-alpha', railAlpha.toFixed(2));
  root.style.setProperty('--header-alpha', headerAlpha.toFixed(2));
  root.style.setProperty('--header-blur', `${headerBlur}px`);
  root.style.setProperty('--card-blur', `${cardBlur}px`);
  root.style.setProperty('--rail-blur', `${railBlur}px`);
  root.style.setProperty('--glass-saturate', `${glassSaturation}%`);
  root.style.setProperty('--card-frost-alpha', cardFrostAlpha.toFixed(3));
  root.style.setProperty('--glass-border-scale', borderScale.toFixed(2));
  root.style.setProperty('--glass-border-alpha-light', borderAlphaLight.toFixed(3));
  root.style.setProperty('--glass-border-alpha-dark', borderAlphaDark.toFixed(3));
  root.style.setProperty('--glass-rim-alpha-light', rimAlphaLight.toFixed(3));
  root.style.setProperty('--glass-rim-alpha-dark', rimAlphaDark.toFixed(3));
  root.style.setProperty('--backdrop-frost-alpha', backdropFrostAlpha.toFixed(3));
  root.style.setProperty('--backdrop-frost-blur', `${backdropFrostBlur}px`);
  const winTrans = clamp(settings.windowTransparency ?? DEFAULT_BACKDROP.windowTransparency, 0, 100);
  const windowTintAlpha = Math.max(0, 0.72 * (1 - winTrans / 100));
  const backdropAcrylicOpacity = Math.max(0, 0.85 * (1 - winTrans / 100));
  root.style.setProperty('--window-tint-alpha', windowTintAlpha.toFixed(2));
  root.style.setProperty('--backdrop-acrylic-opacity', backdropAcrylicOpacity.toFixed(2));
  root.style.setProperty('--backdrop-blur', `${Math.max(clamp(settings.blur, 0, 24), backdropFrostBlur)}px`);
}

export async function compressImageToDataUrl(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Неверный формат изображения.'));
    image.src = rawUrl;
  });

  const maxDim = 1920;
  const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * ratio));
  const height = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.84;
  let output = canvas.toDataURL('image/jpeg', quality);
  while (output.length > 520_000 && quality > 0.5) {
    quality -= 0.1;
    output = canvas.toDataURL('image/jpeg', quality);
  }
  return output;
}
