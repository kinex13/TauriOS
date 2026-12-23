import React, { memo } from 'react';

interface ActionTileProps {
  icon: React.ReactNode;
  label: string;
  /** "blue" = primary (neutral ink), "crimson" = secondary (Glacier Mint accent). Names kept for compatibility. */
  variant: 'blue' | 'crimson';
  onClick: () => void;
  hint?: string;
  className?: string;
}

export const ActionTile: React.FC<ActionTileProps> = memo(
  ({ icon, label, variant, onClick, hint, className = '' }) => {
    const iconStyle =
      variant === 'blue' ? 'bg-surface text-ink border border-hairline' : 'bg-accent/20 text-accent-ink';

    return (
      <button
        type="button"
        data-interactive-card="true"
        onClick={onClick}
        className={`w-24 h-24 shrink-0 flex flex-col items-center justify-center gap-2 rounded-control bento-inner px-2 text-xs font-medium text-ink hover:bg-surface ${className}`}
      >
        <span className={`w-8 h-8 rounded-full flex items-center justify-center ${iconStyle}`}>{icon}</span>
        <span className="truncate max-w-full leading-tight">{label}</span>
        {hint && (
          <span className="truncate max-w-full text-[11px] font-normal text-muted -mt-1.5">{hint}</span>
        )}
      </button>
    );
  }
);
ActionTile.displayName = 'ActionTile';
