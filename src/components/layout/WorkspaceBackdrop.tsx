import './acrylic.css';
import { useDesktopAcrylic } from '../../app/acrylic';
import React, { memo, useMemo } from 'react';
import { BACKDROP_PRESETS } from '../../app/backdrop';
import { useUIStore } from '../../stores';

export const WorkspaceBackdrop: React.FC = memo(() => {
  const preset = useUIStore((s) => s.backdrop.preset);
  const customImage = useUIStore((s) => s.backdrop.customImage);
  const blur = useUIStore((s) => s.backdrop.blur);
  const backdropFrost = useUIStore((s) => s.backdrop.backdropFrost);
  const scrim = useUIStore((s) => s.backdrop.scrim);
  const windowTransparency = useUIStore((s) => s.backdrop.windowTransparency);
  const desktopMaterial = useUIStore((s) => s.backdrop.desktopMaterial);
  const theme = useUIStore((s) => s.theme);

  useDesktopAcrylic(preset, theme, windowTransparency, desktopMaterial);

  const bgStyle = useMemo<React.CSSProperties>(() => {
    if (preset === 'solid') return {};
    if (preset === 'custom' && customImage) {
      return {
        backgroundImage: `url("${customImage}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }
    const meta = BACKDROP_PRESETS.find((p) => p.id === preset) ?? BACKDROP_PRESETS[0];
    return meta.getStyle(theme);
  }, [preset, customImage, theme]);

  if (preset === 'solid') {
    return null;
  }

  const scrimAlpha = Math.max(0, Math.min(0.85, scrim / 100));
  const scrimColor =
    theme === 'dark'
      ? `rgba(9, 13, 16, ${scrimAlpha.toFixed(2)})`
      : `rgba(241, 243, 240, ${Math.min(0.84, scrimAlpha * 0.95 + (scrimAlpha > 0 ? 0.05 : 0)).toFixed(2)})`;

  const effectiveBlur = Math.max(blur, Math.round((backdropFrost / 100) * 16));
  const filterParts: string[] = [];
  if (preset === 'dusk' || preset === 'sunset' || preset === 'night') {
    filterParts.push('grayscale(0.55)', 'sepia(0.16)');
  }
  if (effectiveBlur > 0) {
    filterParts.push(`blur(${Math.min(20, effectiveBlur)}px)`);
  }

  return (
    <div
      aria-hidden="true"
      style={{ contain: 'strict' }}
      className="workspace-backdrop pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <div
        className="absolute inset-0"
        data-scene={preset}
        style={{
          ...bgStyle,
          transform: effectiveBlur > 0 ? 'scale(1.05) translateZ(0)' : 'translateZ(0)',
          filter: filterParts.length > 0 ? filterParts.join(' ') : undefined,
        }}
      />
      {(preset === 'dusk' || preset === 'sunset' || preset === 'night') && (
        <div className="sky-tint absolute inset-0" />
      )}
      <div className="absolute inset-0" style={{ backgroundColor: scrimColor }} />
    </div>
  );
});
WorkspaceBackdrop.displayName = 'WorkspaceBackdrop';
