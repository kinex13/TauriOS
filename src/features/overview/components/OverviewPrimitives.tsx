import React, { memo } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { Locale } from '../../../app/navigation';
import { tr } from '../../../app/i18n';
import { BentoCard, BentoCardTone } from '../../../components/bento/BentoCard';
import { SoftSelect } from '../../../components/ui/SoftSelect';

export type Period = '7d' | '28d';

export const PeriodSelect: React.FC<{ value: Period; onChange: (p: Period) => void; locale: Locale }> = memo(
  ({ value, onChange, locale }) => (
    <SoftSelect<Period>
      variant="pill"
      value={value}
      onChange={onChange}
      ariaLabel={tr(locale, 'Period', 'Период', 'Період')}
      menuMinWidth={164}
      options={[
        { value: '7d', label: tr(locale, 'Last 7 Days', 'Последние 7 дней', 'Останні 7 днів') },
        { value: '28d', label: tr(locale, 'Last 4 Weeks', 'Последние 4 недели', 'Останні 4 тижні') },
      ]}
    />
  )
);
PeriodSelect.displayName = 'PeriodSelect';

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

export const RadialDial: React.FC<{
  pct: number | null;
  tone?: 'default' | 'warn' | 'danger';
}> = memo(({ pct, tone = 'default' }) => {
  const amount = Math.min(100, Math.max(0, pct ?? 0));
  return (
    <span className="dial" data-dial-tone={tone}>
      <svg viewBox="0 0 240 124" fill="none" stroke="currentColor" aria-hidden="true">
        <path d="M6 123a114 114 0 0 1 228 0" opacity=".2" strokeWidth="3" />
        <path
          d="M13 123a107 107 0 0 1 214 0"
          opacity=".28"
          strokeWidth="5"
          pathLength="500"
          strokeDasharray=".8 4.2"
        />
        <path
          d="M6 123a114 114 0 0 1 228 0"
          strokeWidth="3"
          pathLength="100"
          strokeDasharray={`${amount} 100`}
          style={{ transition: 'stroke-dasharray .45s ease' }}
        />
        {pct !== null && (
          <path transform={`rotate(${amount * 1.8} 120 123)`} d="M1 123h18" strokeWidth="1.5" />
        )}
      </svg>
      <span>
        {pct === null ? (
          '—'
        ) : (
          <>
            {pct}
            <small>%</small>
          </>
        )}
      </span>
    </span>
  );
});
RadialDial.displayName = 'RadialDial';

export const QuickActionRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  hint: string;
  onClick: () => void;
}> = memo(({ icon, title, hint, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="bento-inner w-full min-h-[52px] grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5 px-3 py-2 text-left hover:bg-card transition-colors"
  >
    <span className="row-span-2 w-7 h-7 rounded-full border border-line bg-card flex items-center justify-center text-ink shrink-0">
      {icon}
    </span>
    <span className="self-end text-[12.5px] font-medium text-ink leading-tight truncate">{title}</span>
    <span className="self-start text-[11px] text-muted leading-tight truncate">{hint}</span>
  </button>
));
QuickActionRow.displayName = 'QuickActionRow';

export const UsageRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  pct: number;
  warn?: boolean;
  danger?: boolean;
  onClick: () => void;
}> = memo(({ icon, label, value, pct, warn, danger, onClick }) => (
  <button type="button" onClick={onClick} className="bento-row w-full px-2 py-1.5 text-left">
    <div className="flex items-center gap-2.5">
      <span className="w-8 h-8 rounded-full bento-inner flex items-center justify-center text-muted shrink-0">
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-[11.5px] text-muted leading-tight">{label}</div>
        <div className="text-[14.5px] font-medium text-ink tabular-nums truncate">{value}</div>
      </div>
    </div>
    <div className="mt-2 flex items-center gap-2.5">
      <span className="flex-1 h-1.5 rounded-full bg-inset overflow-hidden">
        <motion.span
          className={`block h-full rounded-full ${danger ? 'bg-danger' : warn ? 'bg-warn' : 'bg-accent'}`}
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        />
      </span>
      <span
        className={`text-[11px] tabular-nums ${danger ? 'text-danger' : warn ? 'text-warn' : 'text-muted'}`}
      >
        {pct}%
      </span>
    </div>
  </button>
));
UsageRow.displayName = 'UsageRow';

interface KpiCardProps {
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
