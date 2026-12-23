import React, { memo } from 'react';
import type { Locale } from '../../app/navigation';
import { CrispAreaChart, type ChartTone } from '../charts/CrispAreaChart';

export interface TrendPoint {
  label: string;
  value: number;
  tooltipLabel?: string;
}

export interface TrendAreaChartProps {
  data: TrendPoint[];
  deltaLabel?: string;
  positive?: boolean;
  height?: number | '100%';
  tone?: ChartTone;
  currency?: string;
  locale?: Locale;
  seriesLabel?: string;
  showXAxis?: boolean;
  showYAxis?: boolean;
  showGrid?: boolean;
  formatValue?: (value: number) => string;
  emptyLabel?: string;
  ariaLabel?: string;
}

export const TrendAreaChart: React.FC<TrendAreaChartProps> = memo(
  ({
    data,
    deltaLabel,
    positive = true,
    height = 112,
    tone = 'accent',
    currency,
    locale = 'en',
    seriesLabel,
    showXAxis,
    showYAxis,
    showGrid = true,
    formatValue,
    emptyLabel,
    ariaLabel,
  }) => {
    const isCompact = typeof height === 'number' && height <= 88;

    return (
      <CrispAreaChart
        data={data}
        height={height}
        tone={tone}
        currency={currency}
        locale={locale}
        seriesLabel={seriesLabel}
        deltaLabel={deltaLabel}
        positive={positive}
        showXAxis={showXAxis ?? !isCompact}
        showYAxis={showYAxis ?? !isCompact}
        showGrid={showGrid}
        formatValue={formatValue}
        emptyLabel={emptyLabel}
        ariaLabel={ariaLabel ?? deltaLabel ?? 'Trend chart'}
      />
    );
  }
);
TrendAreaChart.displayName = 'TrendAreaChart';
