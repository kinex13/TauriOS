import React, { memo } from 'react';

interface BentoCardProps {
  children: React.ReactNode;
  /** Kept for compatibility: "emerald" now renders the same calm card. */
  accent?: 'default' | 'emerald';
  className?: string;
  hoverLift?: boolean;
}

export const BentoCard: React.FC<BentoCardProps> = memo(
  ({ children, accent = 'default', className = '', hoverLift = false }) => (
    <section
      className={`${accent === 'emerald' ? 'bento-card-emerald' : 'bento-card'} ${
        hoverLift ? 'transition-transform duration-150 hover:-translate-y-0.5' : ''
      } ${className}`}
    >
      {children}
    </section>
  )
);
BentoCard.displayName = 'BentoCard';

/** Card heading row: title on the left, optional control (period pill, link) on the right. */
export const CardHeader: React.FC<{ title: React.ReactNode; action?: React.ReactNode; className?: string }> =
  memo(({ title, action, className = '' }) => (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      <h2 className="text-[17px] font-normal text-ink">{title}</h2>
      {action}
    </div>
  ));
CardHeader.displayName = 'CardHeader';
