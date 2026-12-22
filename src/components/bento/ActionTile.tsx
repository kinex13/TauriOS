import React, { memo } from 'react';
import { motion } from 'framer-motion';

interface ActionTileProps {
  icon: React.ReactNode;
  label: string;
  /** "blue" = primary (neutral ink), "crimson" = secondary (sage accent). Names kept for compatibility. */
  variant: 'blue' | 'crimson';
  onClick: () => void;
  hint?: string;
  className?: string;
}

const TILE_SPRING = { type: 'spring' as const, stiffness: 420, damping: 28 };
const TILE_HOVER = { y: -2 };
const TILE_TAP = { scale: 0.97 };

export const ActionTile: React.FC<ActionTileProps> = memo(
  ({ icon, label, variant, onClick, hint, className = '' }) => {
    const iconStyle =
      variant === 'blue' ? 'bg-card text-ink border border-line' : 'bg-accent/40 text-accent-ink';

    return (
      <motion.button
        type="button"
        whileHover={TILE_HOVER}
        whileTap={TILE_TAP}
        transition={TILE_SPRING}
        onClick={onClick}
        className={`w-24 h-24 shrink-0 flex flex-col items-center justify-center gap-2 rounded-2xl bento-inner px-2 text-xs text-ink hover:bg-card ${className}`}
      >
        <span className={`w-8 h-8 rounded-full flex items-center justify-center ${iconStyle}`}>{icon}</span>
        <span className="truncate max-w-full leading-tight">{label}</span>
        {hint && <span className="truncate max-w-full text-[10px] text-muted -mt-1.5">{hint}</span>}
      </motion.button>
    );
  }
);
ActionTile.displayName = 'ActionTile';
