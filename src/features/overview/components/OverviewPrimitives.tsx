import React, { memo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Locale } from '../../../app/navigation';
import { tr } from '../../../app/i18n';
import { BentoCard, BentoCardTone } from '../../../components/bento/BentoCard';

export type Period = '7d' | '28d';

export const PeriodSegmentedToggle: React.FC<{
  value: Period;
  onChange: (p: Period) => void;
  locale: Locale;
}> = memo(({ value, onChange, locale }) => {
  const options: { value: Period; label: string }[] = [
    { value: '7d', label: tr(locale, '7d', '7 дн.', '7 дн.') },
    { value: '28d', label: tr(locale, '28d', '28 дн.', '28 дн.') },
  ];

  return (
    <div
      role="tablist"
      aria-label={tr(locale, 'Period', 'Период', 'Період')}
      className="inline-flex items-center rounded-xl bg-inset/80 border border-line p-0.5 text-[11.5px]"
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`px-2.5 py-1 rounded-[10px] font-medium transition-colors ${
              active ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
});
PeriodSegmentedToggle.displayName = 'PeriodSegmentedToggle';

export interface KpiCardProps {
  tone: BentoCardTone;
  icon: React.ReactNode;
  title: string;
  value: React.ReactNode;
  caption: React.ReactNode;
  progress?: number | null;
  progressDanger?: boolean;
  onClick: () => void;
}

export const KpiCard: React.FC<KpiCardProps> = memo(
  ({ tone, icon, title, value, caption, progress, progressDanger, onClick }) => (
    <BentoCard tone={tone} interactive className="p-0 overflow-hidden">
      <button
        type="button"
        onClick={onClick}
        className="w-full h-full text-left p-4 flex flex-col gap-2.5 focus-visible:outline-none"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-xl bento-tone-badge flex items-center justify-center shrink-0">
              {icon}
            </span>
            <span className="text-[12.5px] font-medium text-muted truncate">{title}</span>
          </span>
          <ArrowUpRight className="w-3.5 h-3.5 text-faint shrink-0" strokeWidth={1.75} />
        </div>

        <div className="text-[22px] xl:text-[24px] leading-tight font-semibold tracking-[-0.02em] text-ink tabular-nums truncate">
          {value}
        </div>

        {typeof progress === 'number' && (
          <div className="h-1.5 w-full rounded-full bg-inset overflow-hidden">
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${
                progressDanger ? 'bg-danger' : 'bg-accent'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
            />
          </div>
        )}

        <div className="mt-auto text-[11.5px] text-muted truncate">{caption}</div>
      </button>
    </BentoCard>
  )
);
KpiCard.displayName = 'KpiCard';
