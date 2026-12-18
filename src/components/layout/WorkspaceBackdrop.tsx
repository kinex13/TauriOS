import React from 'react';
import { usePreferences } from '../../app/LifeOSContext';
import { BACKDROP_PRESETS } from '../../app/backdrop';

export const WorkspaceBackdrop: React.FC = () => {
  const { backdrop, theme } = usePreferences();

  if (backdrop.preset === 'solid') {
    return null;
  }

  let bgStyle: React.CSSProperties;
  if (backdrop.preset === 'custom' && backdrop.customImage) {
    bgStyle = {
      backgroundImage: `url("${backdrop.customImage}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  } else {
    const meta = BACKDROP_PRESETS.find((p) => p.id === backdrop.preset) ?? BACKDROP_PRESETS[1];
    bgStyle = meta.getStyle(theme);
  }

  const scrimAlpha = Math.max(0, Math.min(0.85, backdrop.scrim / 100));
  const scrimColor =
    theme === 'dark'
      ? `rgba(9, 13, 16, ${scrimAlpha.toFixed(2)})`
      : `rgba(241, 243, 240, ${Math.min(0.84, scrimAlpha * 0.95 + (scrimAlpha > 0 ? 0.05 : 0)).toFixed(2)})`;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      <div
        className="absolute inset-0 transition-opacity duration-300"
        style={{
          ...bgStyle,
          transform: backdrop.blur > 0 ? 'scale(1.05)' : undefined,
          filter: backdrop.blur > 0 ? `blur(${backdrop.blur}px)` : undefined,
        }}
      />
      <div
        className="absolute inset-0 transition-colors duration-200"
        style={{ backgroundColor: scrimColor }}
      />
    </div>
  );
};
