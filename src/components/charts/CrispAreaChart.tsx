import React, { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getIntlLocale } from '../../app/i18n';
import type { Locale } from '../../app/navigation';

export interface CrispAreaPoint {
  label: string;
  value: number;
  /** Optional full date or subtitle displayed in the floating tooltip (defaults to `label`). */
  tooltipLabel?: string;
}

export interface CrispAreaSecondarySeries {
  data: CrispAreaPoint[];
  label?: string;
  stroke?: string;
  fill?: string;
  formatValue?: (value: number) => string;
}

export type ChartTone = 'accent' | 'info' | 'danger' | 'warn';

interface CrispAreaChartProps {
  data: CrispAreaPoint[];
  /** Optional secondary series (e.g. Planned vs Completed) plotted on the same Y-axis underneath the primary series. */
  secondarySeries?: CrispAreaSecondarySeries;
  /** Fixed CSS pixel height or `'100%'` to fill a flex/grid parent. Defaults to `180`. */
  height?: number | '100%';
  /** Semantic color tone mapped to P1 CSS tokens. Defaults to `'accent'`. */
  tone?: ChartTone;
  /** Optional ISO currency code (e.g. `'USD'`, `'UAH'`) for automatic value formatting. */
  currency?: string;
  /** Active UI locale for `Intl.NumberFormat`. Defaults to `'en'`. */
  locale?: Locale;
  /** Optional series name rendered in the tooltip. */
  seriesLabel?: string;
  /** Optional delta badge rendered at the top of the chart. */
  deltaLabel?: string;
  /** Controls positive/negative color of `deltaLabel`. Defaults to `true`. */
  positive?: boolean;
  /** Custom value formatter for the tooltip. */
  formatValue?: (value: number) => string;
  /** Custom compact formatter for Y-axis tick labels. */
  formatAxisValue?: (value: number) => string;
  /** Optional explicit upper bound for the Y axis (e.g. `100` for percentages). */
  yDomainMax?: number;
  /** Show X-axis labels (auto-hidden when container height < 90px unless explicitly set). */
  showXAxis?: boolean;
  /** Show Y-axis labels (auto-hidden when container height < 90px unless explicitly set). */
  showYAxis?: boolean;
  /** Show crisp 1px horizontal gridlines. Defaults to `true`. */
  showGrid?: boolean;
  /** Message rendered when `data` is empty. */
  emptyLabel?: string;
  /** Accessible description for the SVG chart. */
  ariaLabel?: string;
  /** Optional className applied to the outer container. */
  className?: string;
}

interface Coord {
  x: number;
  y: number;
}

const TONE_VARS: Record<ChartTone, { stroke: string; fill: string }> = {
  accent: { stroke: 'rgb(var(--accent-ink))', fill: 'rgb(var(--accent))' },
  info: { stroke: 'rgb(var(--info))', fill: 'rgb(var(--info))' },
  danger: { stroke: 'rgb(var(--danger))', fill: 'rgb(var(--danger))' },
  warn: { stroke: 'rgb(var(--warn))', fill: 'rgb(var(--warn))' },
};

/**
 * Compute a clean human-friendly upper bound for Y-axis scaling using 1 / 2 / 2.5 / 5 steps.
 */
function computeNiceMax(rawMax: number): number {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  let niceNormalized: number;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 5) niceNormalized = 5;
  else niceNormalized = 10;
  return niceNormalized * magnitude;
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline.
 * Produces smooth curves that strictly preserve monotonicity (no dip below baseline around spikes).
 */
function buildMonotonePath(points: Coord[]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }

  const dx: number[] = new Array(n - 1);
  const dy: number[] = new Array(n - 1);
  const slopes: number[] = new Array(n - 1);

  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = points[i + 1].x - points[i].x;
    dy[i] = points[i + 1].y - points[i].y;
    slopes[i] = dx[i] === 0 ? 0 : dy[i] / dx[i];
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    const sPrev = slopes[i - 1];
    const sNext = slopes[i];
    if (sPrev * sNext <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / sPrev + w2 / sNext);
    }
  }

  // Clamp tangents to prevent any overshoot
  for (let i = 0; i < n - 1; i += 1) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const alpha = tangents[i] / slopes[i];
      const beta = tangents[i + 1] / slopes[i];
      const norm = Math.hypot(alpha, beta);
      if (norm > 3) {
        const scale = 3 / norm;
        tangents[i] = scale * alpha * slopes[i];
        tangents[i + 1] = scale * beta * slopes[i];
      }
    }
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const segDx = dx[i] / 3;
    const p1 = points[i];
    const p2 = points[i + 1];
    const cp1x = p1.x + segDx;
    const cp1y = p1.y + tangents[i] * segDx;
    const cp2x = p2.x - segDx;
    const cp2y = p2.y - tangents[i + 1] * segDx;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  return d;
}

function createValueFormatters(locale: Locale, currency?: string) {
  const intlLocale = getIntlLocale(locale);
  let fullFmt: Intl.NumberFormat;
  let compactFmt: Intl.NumberFormat;

  if (currency) {
    try {
      fullFmt = new Intl.NumberFormat(intlLocale, {
        style: 'currency',
        currency,
        maximumFractionDigits: 2,
      });
      compactFmt = new Intl.NumberFormat(intlLocale, {
        style: 'currency',
        currency,
        notation: 'compact',
        maximumFractionDigits: 1,
      });
    } catch {
      fullFmt = new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 2 });
      compactFmt = new Intl.NumberFormat(intlLocale, {
        notation: 'compact',
        maximumFractionDigits: 1,
      });
    }
  } else {
    fullFmt = new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 });
    compactFmt = new Intl.NumberFormat(intlLocale, {
      notation: 'compact',
      maximumFractionDigits: 1,
    });
  }

  return {
    formatFull: (v: number) => fullFmt.format(v),
    formatCompact: (v: number) => (v === 0 ? '0' : compactFmt.format(v)),
  };
}

export const CrispAreaChart: React.FC<CrispAreaChartProps> = memo(
  ({
    data,
    secondarySeries,
    height = 180,
    tone = 'accent',
    currency,
    locale = 'en',
    seriesLabel,
    deltaLabel,
    positive = true,
    formatValue,
    formatAxisValue,
    yDomainMax,
    showXAxis,
    showYAxis,
    showGrid = true,
    emptyLabel,
    ariaLabel,
    className = '',
  }) => {
    const gradientId = useId().replace(/:/g, '');
    const secondaryGradientId = `${gradientId}-sec`;
    const hasSecondary = Boolean(secondarySeries && secondarySeries.data.length === data.length);
    const secondaryStroke = secondarySeries?.stroke ?? 'rgb(var(--chart-planned, 255 255 255) / 0.92)';
    const secondaryFill = secondarySeries?.fill ?? 'rgb(var(--chart-planned, 255 255 255))';
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [size, setSize] = useState<{ width: number; height: number }>({
      width: 0,
      height: typeof height === 'number' ? height : 0,
    });
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);

    useLayoutEffect(() => {
      const node = containerRef.current;
      if (!node) return;

      const measure = () => {
        const rect = node.getBoundingClientRect();
        const nextW = Math.max(0, Math.round(rect.width));
        const nextH = Math.max(0, Math.round(rect.height || (typeof height === 'number' ? height : 0)));
        setSize((prev) =>
          prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
        );
      };

      measure();

      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const nextW = Math.max(0, Math.round(entry.contentRect.width));
        const nextH = Math.max(
          0,
          Math.round(entry.contentRect.height || (typeof height === 'number' ? height : 0))
        );
        setSize((prev) =>
          prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
        );
      });
      observer.observe(node);
      return () => observer.disconnect();
    }, [height]);

    const formatters = useMemo(() => createValueFormatters(locale, currency), [locale, currency]);
    const renderTooltipValue = useCallback(
      (v: number) => (formatValue ? formatValue(v) : formatters.formatFull(v)),
      [formatValue, formatters]
    );
    const renderSecondaryTooltipValue = useCallback(
      (v: number) => (secondarySeries?.formatValue ? secondarySeries.formatValue(v) : renderTooltipValue(v)),
      [secondarySeries, renderTooltipValue]
    );
    const renderAxisValue = useCallback(
      (v: number) => (formatAxisValue ? formatAxisValue(v) : formatters.formatCompact(v)),
      [formatAxisValue, formatters]
    );

    const w = size.width;
    const h = size.height || (typeof height === 'number' ? height : 140);
    const isCompactHeight = h < 92;
    const effectiveShowX = showXAxis ?? !isCompactHeight;
    const effectiveShowY = showYAxis ?? (!isCompactHeight && w >= 180);

    const geometry = useMemo(() => {
      if (w <= 0 || h <= 0 || data.length === 0) return null;

      let rawMax = 0;
      let rawMin = 0;
      for (const pt of data) {
        if (pt.value > rawMax) rawMax = pt.value;
        if (pt.value < rawMin) rawMin = pt.value;
      }
      if (hasSecondary && secondarySeries) {
        for (const pt of secondarySeries.data) {
          if (pt.value > rawMax) rawMax = pt.value;
          if (pt.value < rawMin) rawMin = pt.value;
        }
      }

      const hasFixedMax = typeof yDomainMax === 'number' && Number.isFinite(yDomainMax) && yDomainMax > 0;
      const allZero = !hasFixedMax && rawMax === 0 && rawMin === 0;
      const yMax = hasFixedMax ? Math.max(yDomainMax, rawMax) : allZero ? 1 : computeNiceMax(rawMax);
      const yMin = rawMin < 0 ? -computeNiceMax(Math.abs(rawMin)) : 0;
      const ySpan = yMax - yMin || 1;

      const tickCount = allZero ? 1 : hasFixedMax ? 4 : h >= 148 ? 3 : 2;
      let yTicks: Array<{ value: number; label: string }> = [];
      for (let i = 0; i <= tickCount; i += 1) {
        const val = yMin + (ySpan * i) / tickCount;
        yTicks.push({ value: val, label: renderAxisValue(val) });
      }
      if (!allZero && !hasFixedMax && formatAxisValue && yTicks.length > 2) {
        const deduped: Array<{ value: number; label: string }> = [yTicks[0]];
        const lastTick = yTicks[yTicks.length - 1];
        for (let i = 1; i < yTicks.length - 1; i += 1) {
          const tick = yTicks[i];
          const prevLabel = deduped[deduped.length - 1].label;
          if (tick.label !== prevLabel && tick.label !== lastTick.label) {
            deduped.push(tick);
          }
        }
        if (lastTick.label !== deduped[deduped.length - 1].label) {
          deduped.push(lastTick);
        }
        yTicks = deduped;
      }

      const longestYLabel = effectiveShowY
        ? yTicks.reduce((maxLen, t) => Math.max(maxLen, t.label.length), 0)
        : 0;
      const padLeft = effectiveShowY ? Math.min(64, Math.max(32, longestYLabel * 6.5 + 10)) : 8;
      const padRight = 10;
      const padTop = deltaLabel ? 24 : 10;
      const padBottom = effectiveShowX ? 22 : 8;

      const innerW = Math.max(1, w - padLeft - padRight);
      const innerH = Math.max(1, h - padTop - padBottom);
      const baseY = padTop + innerH;

      const gridLines = yTicks.map((t) => {
        const rawY = padTop + innerH - ((t.value - yMin) / ySpan) * innerH;
        return {
          ...t,
          y: Math.round(rawY) + 0.5,
        };
      });

      const step = data.length > 1 ? innerW / (data.length - 1) : 0;
      const coords: Coord[] = data.map((pt, i) => {
        const x = data.length === 1 ? padLeft + innerW / 2 : padLeft + i * step;
        const y = allZero ? Math.round(baseY - 1) : padTop + innerH - ((pt.value - yMin) / ySpan) * innerH;
        return { x, y };
      });

      const linePath = buildMonotonePath(coords);
      const areaPath =
        coords.length > 1 && !allZero
          ? `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${baseY.toFixed(2)} L ${coords[0].x.toFixed(2)} ${baseY.toFixed(2)} Z`
          : '';

      const secondaryCoords: Coord[] | null =
        hasSecondary && secondarySeries
          ? secondarySeries.data.map((pt, i) => {
              const x = data.length === 1 ? padLeft + innerW / 2 : padLeft + i * step;
              const y = allZero
                ? Math.round(baseY - 1)
                : padTop + innerH - ((pt.value - yMin) / ySpan) * innerH;
              return { x, y };
            })
          : null;
      const secondaryLinePath = secondaryCoords ? buildMonotonePath(secondaryCoords) : '';
      const secondaryAreaPath =
        secondaryCoords && secondaryCoords.length > 1 && !allZero
          ? `${secondaryLinePath} L ${secondaryCoords[secondaryCoords.length - 1].x.toFixed(2)} ${baseY.toFixed(2)} L ${secondaryCoords[0].x.toFixed(2)} ${baseY.toFixed(2)} Z`
          : '';

      // Choose evenly spaced X-axis indices so labels never collide
      const xTickIndices: number[] = [];
      if (effectiveShowX && data.length > 0) {
        // End labels extend inward, so reserve an extra half label at each edge.
        const labelWidth = data.reduce((max, point) => Math.max(max, point.label.length * 7), 32);
        const last = data.length - 1;
        xTickIndices.push(0);
        if (last > 0 && innerW >= labelWidth * 2 + 6) {
          let right = coords[0].x + labelWidth;
          for (let i = 1; i < last; i += 1) {
            const left = coords[i].x - labelWidth / 2;
            if (left < right + 6 || left + labelWidth + 6 > coords[last].x - labelWidth) continue;
            xTickIndices.push(i);
            right = left + labelWidth;
          }
          xTickIndices.push(last);
        }
      }

      return {
        padLeft,
        padRight,
        padTop,
        padBottom,
        innerW,
        innerH,
        baseY,
        gridLines,
        coords,
        linePath,
        areaPath,
        secondaryCoords,
        secondaryLinePath,
        secondaryAreaPath,
        xTickIndices,
        allZero,
      };
    }, [
      w,
      h,
      data,
      hasSecondary,
      secondarySeries,
      deltaLabel,
      effectiveShowX,
      effectiveShowY,
      renderAxisValue,
      formatAxisValue,
      yDomainMax,
    ]);

    const handlePointerMove = useCallback(
      (event: React.MouseEvent<SVGSVGElement>) => {
        if (!geometry || geometry.coords.length === 0) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const relX = event.clientX - rect.left;
        let nearest = 0;
        let bestDist = Infinity;
        for (let i = 0; i < geometry.coords.length; i += 1) {
          const dist = Math.abs(geometry.coords[i].x - relX);
          if (dist < bestDist) {
            bestDist = dist;
            nearest = i;
          }
        }
        setHoverIdx(nearest);
      },
      [geometry]
    );

    const handlePointerLeave = useCallback(() => {
      setHoverIdx(null);
    }, []);

    const active =
      geometry && hoverIdx !== null && data[hoverIdx] && geometry.coords[hoverIdx]
        ? {
            item: data[hoverIdx],
            pos: geometry.coords[hoverIdx],
            secondaryItem: hasSecondary && secondarySeries ? secondarySeries.data[hoverIdx] : undefined,
            secondaryPos:
              hasSecondary && geometry.secondaryCoords ? geometry.secondaryCoords[hoverIdx] : undefined,
            index: hoverIdx,
          }
        : null;

    const palette = TONE_VARS[tone];

    // Clamp tooltip horizontally inside the chart box so it never clips off-edge
    const tooltipStyle = useMemo<React.CSSProperties | undefined>(() => {
      if (!active || !geometry || w <= 0) return undefined;
      const margin = 8;
      const anchorY = active.secondaryPos ? Math.min(active.pos.y, active.secondaryPos.y) : active.pos.y;
      const placeBelow = anchorY < Math.max(46, geometry.padTop + 34);
      const pct = Math.max(0, Math.min(1, active.pos.x / w));
      const clampedLeft = Math.max(margin, Math.min(w - margin, active.pos.x));
      return {
        left: `${clampedLeft}px`,
        top: placeBelow ? `${Math.min(h - 32, anchorY + 12)}px` : `${Math.max(4, anchorY - 12)}px`,
        transform: placeBelow
          ? `translate(${-Math.round(pct * 100)}%, 0)`
          : `translate(${-Math.round(pct * 100)}%, -100%)`,
      };
    }, [active, geometry, w, h]);

    return (
      <div
        ref={containerRef}
        className={`relative w-full select-none ${className}`}
        style={{ height, minHeight: typeof height === 'number' ? height : 72 }}
      >
        {deltaLabel && (
          <div className="pointer-events-none absolute top-0.5 right-2 z-10">
            <span
              className={`text-[11px] font-medium tabular-nums ${
                positive ? 'text-accent-ink' : 'text-danger'
              }`}
            >
              {deltaLabel}
            </span>
          </div>
        )}

        {data.length === 0 ? (
          <div className="flex h-full w-full items-center justify-center text-xs text-muted">
            {emptyLabel ?? '—'}
          </div>
        ) : (
          <>
            {active && tooltipStyle && (
              <div
                className="pointer-events-none absolute z-30 w-max max-w-[240px] rounded-xl glass-popover border px-2.5 py-1.5 text-[11px] text-ink"
                style={tooltipStyle}
              >
                {hasSecondary && active.secondaryItem ? (
                  <>
                    <div className="text-[10.5px] text-muted leading-tight truncate">
                      {active.item.tooltipLabel ?? active.item.label}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-3 leading-tight">
                      <span className="inline-flex items-center gap-1.5 text-[10.5px] text-muted">
                        <span
                          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: secondaryStroke,
                            boxShadow: '0 0 0 1px rgb(var(--hairline))',
                          }}
                        />
                        <span>{secondarySeries?.label ?? 'Planned'}</span>
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {renderSecondaryTooltipValue(active.secondaryItem.value)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-3 leading-tight">
                      <span className="inline-flex items-center gap-1.5 text-[10.5px] text-muted">
                        <span
                          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: palette.stroke }}
                        />
                        <span>{seriesLabel ?? 'Completed'}</span>
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {renderTooltipValue(active.item.value)}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 text-[10.5px] text-muted leading-tight">
                      <span
                        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: palette.stroke }}
                      />
                      <span className="truncate">{active.item.tooltipLabel ?? active.item.label}</span>
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-1.5 leading-tight">
                      {seriesLabel && <span className="text-[10.5px] text-muted">{seriesLabel}</span>}
                      <span className="font-semibold text-ink tabular-nums">
                        {renderTooltipValue(active.item.value)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}

            {geometry && w > 0 && h > 0 && (
              <svg
                width={w}
                height={h}
                viewBox={`0 0 ${w} ${h}`}
                onMouseMove={handlePointerMove}
                onMouseLeave={handlePointerLeave}
                className="block overflow-visible"
                role="img"
                aria-label={ariaLabel || deltaLabel || 'Trend chart'}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={palette.fill} stopOpacity="0.16" />
                    <stop offset="100%" stopColor={palette.fill} stopOpacity="0" />
                  </linearGradient>
                  {hasSecondary && (
                    <linearGradient id={secondaryGradientId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={secondaryFill} stopOpacity="0.09" />
                      <stop offset="100%" stopColor={secondaryFill} stopOpacity="0" />
                    </linearGradient>
                  )}
                </defs>

                {/* Crisp 1px horizontal gridlines aligned on half-pixels */}
                {showGrid &&
                  geometry.gridLines.map((line, idx) => (
                    <line
                      key={`grid-${idx}`}
                      x1={Math.round(geometry.padLeft)}
                      y1={line.y}
                      x2={Math.round(w - geometry.padRight)}
                      y2={line.y}
                      stroke="rgb(var(--hairline) / 0.8)"
                      strokeWidth={1}
                      shapeRendering="crispEdges"
                    />
                  ))}

                {/* Y-axis labels */}
                {effectiveShowY &&
                  geometry.gridLines.map((line, idx) => (
                    <text
                      key={`ylab-${idx}`}
                      x={Math.round(geometry.padLeft - 8)}
                      y={line.y}
                      dy="0.32em"
                      textAnchor="end"
                      fill="rgb(var(--muted))"
                      fontSize={11}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {line.label}
                    </text>
                  ))}

                {/* X-axis labels */}
                {effectiveShowX &&
                  geometry.xTickIndices.map((idx) => {
                    const coord = geometry.coords[idx];
                    const isFirst = idx === 0;
                    const isLast = idx === data.length - 1;
                    const anchor =
                      data.length === 1 ? 'middle' : isFirst ? 'start' : isLast ? 'end' : 'middle';
                    return (
                      <text
                        key={`xlab-${idx}`}
                        x={Math.round(coord.x)}
                        y={Math.round(h - 5)}
                        textAnchor={anchor}
                        fill="rgb(var(--muted))"
                        fontSize={11}
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {data[idx].label}
                      </text>
                    );
                  })}

                {/* Secondary (Planned) area fill & curve rendered under primary */}
                {hasSecondary && geometry.secondaryAreaPath && (
                  <path d={geometry.secondaryAreaPath} fill={`url(#${secondaryGradientId})`} />
                )}
                {hasSecondary &&
                  geometry.secondaryLinePath &&
                  geometry.secondaryCoords &&
                  geometry.secondaryCoords.length > 1 && (
                    <path
                      data-series="planned"
                      d={geometry.secondaryLinePath}
                      fill="none"
                      stroke={secondaryStroke}
                      strokeOpacity={geometry.allZero ? 0.55 : 1}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                {/* Soft area fill under monotone curve */}
                {geometry.areaPath && <path d={geometry.areaPath} fill={`url(#${gradientId})`} />}

                {/* Crisp monotone curve */}
                {geometry.linePath && geometry.coords.length > 1 && (
                  <path
                    data-series={hasSecondary ? 'completed' : undefined}
                    d={geometry.linePath}
                    fill="none"
                    stroke={
                      hasSecondary
                        ? palette.stroke
                        : geometry.allZero
                          ? 'rgb(var(--muted) / 0.45)'
                          : palette.stroke
                    }
                    strokeOpacity={hasSecondary && geometry.allZero ? 0.7 : 1}
                    strokeWidth={hasSecondary ? 2.15 : geometry.allZero ? 1.5 : 2.15}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Single-point marker when only 1 sample exists */}
                {geometry.coords.length === 1 && (
                  <>
                    {hasSecondary && geometry.secondaryCoords && geometry.secondaryCoords.length === 1 && (
                      <circle
                        data-series="planned"
                        cx={geometry.secondaryCoords[0].x}
                        cy={geometry.secondaryCoords[0].y}
                        r={4.25}
                        fill={secondaryStroke}
                        stroke="rgb(var(--surface))"
                        strokeWidth={2}
                      />
                    )}
                    <circle
                      data-series={hasSecondary ? 'completed' : undefined}
                      cx={geometry.coords[0].x}
                      cy={geometry.coords[0].y}
                      r={4.5}
                      fill={palette.stroke}
                      stroke="rgb(var(--surface))"
                      strokeWidth={2}
                    />
                  </>
                )}

                {/* Active hover crosshair and true circular markers */}
                {active && (
                  <>
                    <line
                      x1={Math.round(active.pos.x) + 0.5}
                      y1={Math.round(geometry.padTop)}
                      x2={Math.round(active.pos.x) + 0.5}
                      y2={Math.round(geometry.baseY)}
                      stroke={palette.stroke}
                      strokeOpacity={0.35}
                      strokeWidth={1}
                      shapeRendering="crispEdges"
                    />
                    {active.secondaryPos && (
                      <>
                        <circle
                          cx={active.secondaryPos.x}
                          cy={active.secondaryPos.y}
                          r={7.5}
                          fill={secondaryFill}
                          fillOpacity={0.14}
                        />
                        <circle
                          cx={active.secondaryPos.x}
                          cy={active.secondaryPos.y}
                          r={4}
                          fill={secondaryStroke}
                          stroke="rgb(var(--surface))"
                          strokeWidth={2}
                        />
                      </>
                    )}
                    <circle
                      cx={active.pos.x}
                      cy={active.pos.y}
                      r={8}
                      fill={palette.fill}
                      fillOpacity={0.18}
                    />
                    <circle
                      cx={active.pos.x}
                      cy={active.pos.y}
                      r={4.25}
                      fill={palette.stroke}
                      stroke="rgb(var(--surface))"
                      strokeWidth={2}
                    />
                  </>
                )}
              </svg>
            )}
          </>
        )}
      </div>
    );
  }
);
CrispAreaChart.displayName = 'CrispAreaChart';
