import './acrylic.css';
import { useDesktopAcrylic } from '../../app/acrylic';
import React, { memo, useMemo } from 'react';
import { BACKDROP_PRESETS } from '../../app/backdrop';
import { useUIStore } from '../../stores';

export const WorkspaceBackdrop: React.FC = memo(() => {
  const preset = useUIStore((s) => s.backdrop.preset);
  useDesktopAcrylic(preset);
  const customImage = useUIStore((s) => s.backdrop.customImage);
  const blur = useUIStore((s) => s.backdrop.blur);
  const scrim = useUIStore((s) => s.backdrop.scrim);
  const theme = useUIStore((s) => s.theme);

  const bgStyle = useMemo<React.CSSProperties>(() => {
    if (preset === 'solid') return {};
    if (preset === 'custom' && customImage) {
      return {
        backgroundImage: `url("${customImage}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }
    const meta = BACKDROP_PRESETS.find((p) => p.id === preset) ?? BACKDROP_PRESETS[1];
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
          transform: blur > 0 ? 'scale(1.04) translateZ(0)' : 'translateZ(0)',
          filter: blur > 0 ? `blur(${Math.min(16, blur)}px)` : undefined,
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
