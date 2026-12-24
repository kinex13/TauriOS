import React, { memo } from 'react';

export type BentoCardTone =
  'default' | 'balance' | 'income' | 'expense' | 'tasks' | 'notes' | 'analytics' | 'settings';

export interface BentoCardProps {
  children: React.ReactNode;
  /** Semantic domain tone for indicators, icons, badges, and focus rings (never full-card rainbow fills). */
  tone?: BentoCardTone;
  /** Enables subtle pointer sheen strictly on interactive clickable cards; defaults to calm static surface. */
  interactive?: boolean;
  /** Kept for backward compatibility; renders the same calm Soft Glass surface. */
  accent?: 'default' | 'emerald';
  className?: string;
  /** Kept for backward compatibility; static and scrollable cards never use 3D tilt. */
  hoverLift?: boolean;
}

export const BentoCard: React.FC<BentoCardProps> = memo(
  ({ children, tone = 'default', interactive = false, accent = 'default', className = '' }) => (
    <section
      data-tone={tone !== 'default' ? tone : undefined}
      data-interactive-card={interactive ? 'true' : undefined}
      data-static-card={interactive ? undefined : ''}
      className={`${accent === 'emerald' ? 'bento-card-emerald' : 'bento-card'} ${className}`}
    >
      {children}
    </section>
  )
);
BentoCard.displayName = 'BentoCard';

/** Card heading row: title on the left, optional control (period pill, link) on the right. */
export const CardHeader: React.FC<{
  title: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}> = memo(({ title, action, className = '' }) => (
  <div className={`flex max-[359px]:flex-wrap items-center justify-between gap-3 ${className}`}>
    <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">{title}</h2>
    {action}
  </div>
));
CardHeader.displayName = 'CardHeader';
