import React, { memo } from 'react';
import { motion } from 'framer-motion';
import { Locale } from '../../../app/navigation';
import { tr } from '../../../app/i18n';
import { SoftSelect } from '../../../components/ui/SoftSelect';

export type Period = '7d' | '4w';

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
        { value: '4w', label: tr(locale, 'Last 4 Weeks', 'Последние 4 недели', 'Останні 4 тижні') },
      ]}
    />
  )
);
PeriodSelect.displayName = 'PeriodSelect';

export const StatCard: React.FC<{
  title: string;
  value: string;
  caption: string;
  onClick?: () => void;
}> = memo(({ title, value, caption, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full bento-card text-left p-5 md:p-6 flex flex-col min-h-[148px] transition-transform duration-150 hover:-translate-y-0.5"
  >
    <span className="text-[15px] text-muted">{title}</span>
    <span className="mt-2 text-[30px] md:text-[34px] leading-none font-normal tabular truncate max-w-full">
      {value}
    </span>
    <span className="mt-auto pt-4 text-[13px] text-muted">{caption}</span>
  </button>
));
StatCard.displayName = 'StatCard';

export const QuickAction: React.FC<{
  icon: React.ReactNode;
  title: string;
  hint: string;
  onClick: () => void;
}> = memo(({ icon, title, hint, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="bento-inner flex-1 min-h-[92px] flex flex-col items-center justify-center gap-1.5 px-3 py-4 text-center hover:bg-card transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.99]"
  >
    <span className="w-8 h-8 rounded-full border border-line bg-card flex items-center justify-center text-ink">
      {icon}
    </span>
    <span className="text-[14px]">{title}</span>
    <span className="text-[12px] text-muted">{hint}</span>
  </button>
));
QuickAction.displayName = 'QuickAction';

export const UsageRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  pct: number;
  danger?: boolean;
  onClick: () => void;
}> = memo(({ icon, label, value, pct, danger, onClick }) => (
  <button type="button" onClick={onClick} className="bento-row -mx-2 px-2 py-1.5 text-left">
    <div className="flex items-center gap-3">
      <span className="w-10 h-10 rounded-full bento-inner flex items-center justify-center text-muted shrink-0">
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-[13px] text-muted">{label}</div>
        <div className="text-[18px] tabular truncate">{value}</div>
      </div>
    </div>
    <div className="mt-2.5 flex items-center gap-3">
      <span className="flex-1 h-1.5 rounded-full bg-inset overflow-hidden">
        <motion.span
          className={`block h-full rounded-full ${danger ? 'bg-danger' : 'bg-accent'}`}
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(100, pct)}%` }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        />
      </span>
      <span className={`text-[12px] tabular ${danger ? 'text-danger' : 'text-muted'}`}>{pct}%</span>
    </div>
  </button>
));
UsageRow.displayName = 'UsageRow';
