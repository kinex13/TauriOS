import React, { useId } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from 'recharts';

export interface TrendPoint {
  label: string;
  value: number;
}

interface TrendAreaChartProps {
  data: TrendPoint[];
  deltaLabel?: string;
  positive?: boolean;
  height?: number;
}

export const TrendAreaChart: React.FC<TrendAreaChartProps> = ({ data, deltaLabel, positive = true, height = 112 }) => {
  const fillId = useId().replace(/:/g, '');
  return (
    <div className="relative w-full" style={{ height }}>
      {deltaLabel && (
        <div className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 z-10">
          <span className={`text-[11px] font-medium ${positive ? 'text-accent-ink' : 'text-danger'}`}>{deltaLabel}</span>
        </div>
      )}
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: deltaLabel ? 18 : 6, right: 6, left: 6, bottom: 2 }}>
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(var(--accent))" stopOpacity={0.45} />
              <stop offset="100%" stopColor="rgb(var(--accent))" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgb(var(--line))" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="label" hide />
          <Tooltip
            contentStyle={{
              backgroundColor: 'rgb(var(--card))',
              border: '1px solid rgb(var(--line))',
              borderRadius: '12px',
              fontSize: '11.5px',
              color: 'rgb(var(--ink))',
              boxShadow: '0 12px 32px -12px rgb(0 0 0 / 0.35)',
            }}
            itemStyle={{ color: 'rgb(var(--ink))' }}
            labelStyle={{ color: 'rgb(var(--muted))' }}
            cursor={{ stroke: 'rgb(var(--accent))', strokeWidth: 1, strokeDasharray: '3 3' }}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke="rgb(var(--accent-ink))"
            strokeWidth={2}
            fill={`url(#${fillId})`}
            isAnimationActive={false}
            activeDot={{ r: 4, fill: 'rgb(var(--accent))', stroke: 'rgb(var(--card))', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};
