import React, { memo, useId, useMemo, useState } from 'react';

export interface TrendPoint {
  label: string;
  value: number;
}

interface TrendAreaChartProps {
  data: TrendPoint[];
  deltaLabel?: string;
  positive?: boolean;
  height?: number | '100%';
}

const VIEW_W = 320;
const VIEW_H = 100;

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i === 0 ? 0 : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : points.length - 1];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    // Keep the curve between adjacent samples, including flat days around a spike.
    const clampY = (y: number) => Math.max(Math.min(p1.y, p2.y), Math.min(Math.max(p1.y, p2.y), y));
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export const TrendAreaChart: React.FC<TrendAreaChartProps> = memo(
  ({ data, deltaLabel, positive = true, height = 112 }) => {
    const fillId = useId().replace(/:/g, '');
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);

    const { linePath, areaPath, coords, padTop, baseLine } = useMemo(() => {
      const top = deltaLabel ? 22 : 10;
      const bottom = 8;
      const left = 4;
      const right = 4;
      const innerW = VIEW_W - left - right;
      const innerH = VIEW_H - top - bottom;
      const baseY = top + innerH;

      if (data.length === 0) {
        return {
          linePath: '',
          areaPath: '',
          coords: [] as Array<{ x: number; y: number }>,
          padTop: top,
          baseLine: baseY,
        };
      }

      let maxVal = 0;
      let minVal = 0;
      for (const pt of data) {
        if (pt.value > maxVal) maxVal = pt.value;
        if (pt.value < minVal) minVal = pt.value;
      }
      const span = maxVal - minVal || 1;
      const step = data.length > 1 ? innerW / (data.length - 1) : 0;

      const pts = data.map((pt, i) => ({
        x: data.length === 1 ? VIEW_W / 2 : left + i * step,
        y: top + innerH - ((pt.value - minVal) / span) * innerH,
      }));

      const line = buildSmoothPath(pts);
      const area =
        pts.length > 0
          ? `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
          : '';
      return { linePath: line, areaPath: area, coords: pts, padTop: top, baseLine: baseY };
    }, [data, deltaLabel]);

    const activePoint =
      hoverIdx !== null && data[hoverIdx] && coords[hoverIdx]
        ? { item: data[hoverIdx], pos: coords[hoverIdx] }
        : null;

    const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
      if (coords.length === 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * VIEW_W;
      let nearest = 0;
      let bestDist = Infinity;
      for (let i = 0; i < coords.length; i += 1) {
        const dist = Math.abs(coords[i].x - relX);
        if (dist < bestDist) {
          bestDist = dist;
          nearest = i;
        }
      }
      setHoverIdx(nearest);
    };

    return (
      <div className="relative w-full select-none" style={{ height }}>
        {deltaLabel && (
          <div className="pointer-events-none absolute top-0.5 left-1/2 -translate-x-1/2 z-10">
            <span className={`text-[11px] font-medium ${positive ? 'text-accent-ink' : 'text-danger'}`}>
              {deltaLabel}
            </span>
          </div>
        )}

        {activePoint && (
          <div
            className="pointer-events-none absolute z-20 w-max max-w-full [overflow-wrap:anywhere] px-2 py-1 rounded-lg bg-card border border-line shadow-pop text-[10.5px]"
            style={{
              left: `${(activePoint.pos.x / VIEW_W) * 100}%`,
              transform: `translateX(-${(activePoint.pos.x / VIEW_W) * 100}%)`,
              ...(activePoint.pos.y < VIEW_H / 2 ? { bottom: 0 } : { top: 0 }),
            }}
          >
            <span className="text-muted mr-1.5">{activePoint.item.label}</span>
            <span className="font-semibold text-ink tabular-nums">
              {Number.isInteger(activePoint.item.value)
                ? activePoint.item.value
                : activePoint.item.value.toFixed(1)}
            </span>
          </div>
        )}

        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio="none"
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverIdx(null)}
          className="absolute inset-0 w-full h-full overflow-visible"
          role="img"
          aria-label={deltaLabel || 'Trend sparkline'}
        >
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(var(--accent))" stopOpacity="0.42" />
              <stop offset="100%" stopColor="rgb(var(--accent))" stopOpacity="0" />
            </linearGradient>
          </defs>

          <line
            x1="0"
            y1={padTop}
            x2={VIEW_W}
            y2={padTop}
            stroke="rgb(var(--line))"
            strokeDasharray="3 4"
            strokeWidth="1"
          />
          <line
            x1="0"
            y1={(padTop + baseLine) / 2}
            x2={VIEW_W}
            y2={(padTop + baseLine) / 2}
            stroke="rgb(var(--line))"
            strokeDasharray="3 4"
            strokeWidth="1"
          />
          <line
            x1="0"
            y1={baseLine}
            x2={VIEW_W}
            y2={baseLine}
            stroke="rgb(var(--line))"
            strokeDasharray="3 4"
            strokeWidth="1"
          />

          {areaPath && <path d={areaPath} fill={`url(#${fillId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="rgb(var(--accent-ink))"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )}

          {activePoint && (
            <>
              <line
                x1={activePoint.pos.x}
                y1={padTop}
                x2={activePoint.pos.x}
                y2={baseLine}
                stroke="rgb(var(--accent))"
                strokeWidth="1"
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
              />
              <circle
                cx={activePoint.pos.x}
                cy={activePoint.pos.y}
                r="4"
                fill="rgb(var(--accent))"
                stroke="rgb(var(--card))"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </svg>
      </div>
    );
  }
);
TrendAreaChart.displayName = 'TrendAreaChart';
