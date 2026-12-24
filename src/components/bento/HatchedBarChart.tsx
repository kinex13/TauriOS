import React, {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';

interface HatchedBarDetail {
  label: string;
  value: string | number;
  swatch?: 'accent' | 'hatch';
}

export interface HatchedBarItem {
  label: string;
  /** Filled (accent) height, 0..100 of the chart. */
  percent: number;
  /** Optional hatched cap height, 0..100 (e.g. planned vs done). Defaults to the full track. */
  cap?: number;
  highlight?: boolean;
  tooltip?: string;
  details?: HatchedBarDetail[];
}

interface HatchedBarChartProps {
  items: HatchedBarItem[];
  /** Y-axis tick labels from bottom to top, e.g. [0, 10, 20, 30, 40]. Defaults to [0, 25, 50, 75, 100]. */
  ticks?: (string | number)[] | false;
  height?: number;
  /** Kept for compatibility with older screens. */
  thresholdLabel?: string;
  thresholdPercent?: number;
  showValues?: boolean;
}

interface TooltipAnchor {
  x: number;
  y: number;
  flipBelow: boolean;
}

interface NormalizedBar extends HatchedBarItem {
  pct: number;
  capPct: number;
  roundedPct: number;
  ariaText: string;
}

const DEFAULT_TICKS = [0, 25, 50, 75, 100];
const BAR_EASE = [0.16, 1, 0.3, 1] as const;

export const HatchedBarChart: React.FC<HatchedBarChartProps> = memo(
  ({ items, ticks = DEFAULT_TICKS, height = 168, showValues = false }) => {
    const hatchId = useId().replace(/:/g, '');
    const [hover, setHover] = useState<number | null>(null);
    const [anchor, setAnchor] = useState<TooltipAnchor | null>(null);
    const [tipWidth, setTipWidth] = useState<number>(160);
    const [containerWidth, setContainerWidth] = useState<number>(0);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const trackRefs = useRef<(HTMLDivElement | null)[]>([]);
    const tooltipRef = useRef<HTMLDivElement | null>(null);

    const bars = useMemo<NormalizedBar[]>(
      () =>
        items.slice(0, 12).map((item) => {
          const pct = Math.max(0, Math.min(100, item.percent));
          const capPct = Math.max(pct, Math.min(100, item.cap ?? 100));
          const roundedPct = Math.round(item.percent);
          return {
            ...item,
            pct,
            capPct,
            roundedPct,
            ariaText: item.tooltip ?? `${item.label}: ${roundedPct}%`,
          };
        }),
      [items]
    );

    const measureAnchor = useCallback((idx: number, cap: number) => {
      const el = trackRefs.current[idx];
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const capTopY = rect.bottom - (cap / 100) * rect.height;
      const flipBelow = capTopY < 80;
      const nextX = Math.round(rect.left + rect.width / 2);
      const nextY = Math.round(flipBelow ? rect.bottom + 8 : capTopY - 10);
      setAnchor((prev) =>
        prev && prev.x === nextX && prev.y === nextY && prev.flipBelow === flipBelow
          ? prev
          : { x: nextX, y: nextY, flipBelow }
      );
    }, []);

    const clearHover = useCallback(() => {
      setHover(null);
      setAnchor(null);
    }, []);

    // Debounced ResizeObserver so bar density adapts smoothly on window/grid resize without thrashing
    useEffect(() => {
      const node = containerRef.current;
      if (!node || typeof ResizeObserver === 'undefined') return;
      let timer: number | null = null;
      const observer = new ResizeObserver((entries) => {
        const nextWidth = Math.round(entries[0]?.contentRect.width ?? node.clientWidth);
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          setContainerWidth((prev) => (Math.abs(prev - nextWidth) >= 4 ? nextWidth : prev));
        }, 80);
      });
      observer.observe(node);
      setContainerWidth(node.clientWidth);
      return () => {
        if (timer !== null) window.clearTimeout(timer);
        observer.disconnect();
      };
    }, []);

    useLayoutEffect(() => {
      if (hover === null || !tooltipRef.current) return;
      const measured = Math.round(tooltipRef.current.getBoundingClientRect().width);
      if (measured > 0 && Math.abs(measured - tipWidth) > 1) {
        setTipWidth(measured);
      }
    }, [hover, anchor, tipWidth]);

    useEffect(() => {
      if (hover === null) return;
      const handleClear = () => clearHover();
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') clearHover();
      };
      window.addEventListener('scroll', handleClear, true);
      window.addEventListener('resize', handleClear);
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        window.removeEventListener('scroll', handleClear, true);
        window.removeEventListener('resize', handleClear);
        window.removeEventListener('keydown', handleKeyDown);
      };
    }, [hover, clearHover]);

    const isCompact = containerWidth > 0 && containerWidth < 320;
    const activeItem = hover !== null ? bars[hover] : undefined;

    const { clampedLeft, arrowLeft } = useMemo(() => {
      if (!anchor) return { clampedLeft: 0, arrowLeft: 0 };
      const pad = 12;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const left = Math.max(pad, Math.min(vw - tipWidth - pad, Math.round(anchor.x - tipWidth / 2)));
      return {
        clampedLeft: left,
        arrowLeft: Math.max(14, Math.min(tipWidth - 14, Math.round(anchor.x - left))),
      };
    }, [anchor, tipWidth]);

    return (
      <div
        ref={containerRef}
        className={`relative flex ${isCompact ? 'gap-2' : 'gap-3'} select-none`}
        style={{ height: height + 26 }}
      >
        {/* Shared DPI-crisp diagonal hatch SVG pattern definition */}
        <svg width={0} height={0} className="absolute pointer-events-none" aria-hidden="true">
          <defs>
            <pattern
              id={`hatch-${hatchId}`}
              width={7}
              height={7}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-45)"
            >
              <line
                x1={0}
                y1={0}
                x2={0}
                y2={7}
                stroke="rgb(var(--hatch) / var(--hatch-alpha, 0.14))"
                strokeWidth={1.35}
              />
            </pattern>
          </defs>
        </svg>

        {ticks && (
          <div className="flex flex-col-reverse justify-between text-[11px] text-faint tabular-nums pb-[26px] -mt-1.5 -mb-1.5">
            {ticks.map((t, i) => (
              <span key={i} className="leading-3 text-right">
                {t}
              </span>
            ))}
          </div>
        )}

        <div
          className={`relative flex-1 flex items-end ${isCompact ? 'gap-1.5' : 'gap-2 sm:gap-3'}`}
          onMouseLeave={clearHover}
        >
          {bars.map((item, idx) => {
            const active = hover === idx;
            return (
              <div
                key={`${item.label}-${idx}`}
                className="relative flex-1 h-full flex flex-col items-center min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/60"
                onMouseEnter={() => {
                  setHover(idx);
                  measureAnchor(idx, item.capPct);
                }}
                onFocus={() => {
                  setHover(idx);
                  measureAnchor(idx, item.capPct);
                }}
                onBlur={clearHover}
                tabIndex={0}
                aria-label={item.ariaText}
              >
                <div
                  ref={(el) => {
                    trackRefs.current[idx] = el;
                  }}
                  className={`relative w-full ${
                    isCompact ? 'max-w-[34px]' : 'max-w-[46px]'
                  } flex-1 flex flex-col justify-end`}
                >
                  {/* Hatched cap (remaining / planned) using DPI-sharp SVG pattern */}
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${item.capPct}%` }}
                    transition={{ duration: 0.36, delay: idx * 0.02, ease: BAR_EASE }}
                    className={`absolute bottom-0 inset-x-0 rounded-[10px] overflow-hidden border transition-colors duration-150 ${
                      active ? 'border-[var(--soft-glass-border-hover)]' : 'border-[var(--soft-glass-border)]'
                    }`}
                  >
                    <svg className="block w-full h-full pointer-events-none" aria-hidden="true">
                      <rect width="100%" height="100%" fill={`url(#hatch-${hatchId})`} />
                    </svg>
                  </motion.div>

                  {/* Filled value */}
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${item.pct}%` }}
                    transition={{ duration: 0.4, delay: idx * 0.02 + 0.02, ease: BAR_EASE }}
                    className={`relative rounded-[10px] transition-colors duration-150 ${
                      active || item.highlight ? 'bg-accent' : 'bg-accent/80'
                    } flex items-start justify-center`}
                  >
                    {showValues && !isCompact && item.pct >= 14 && (
                      <span className="pt-1.5 text-[10px] font-medium text-ink/75 tabular-nums">
                        {item.roundedPct}%
                      </span>
                    )}
                  </motion.div>
                </div>
                <span
                  className={`h-[26px] pt-2 transition-colors duration-150 ${
                    isCompact ? 'text-[10.5px]' : 'text-[11.5px]'
                  } truncate max-w-full ${active || item.highlight ? 'text-ink font-medium' : 'text-muted'}`}
                >
                  {item.label}
                </span>
              </div>
            );
          })}
        </div>

        {typeof document !== 'undefined' &&
          createPortal(
            <AnimatePresence>
              {activeItem && anchor && (
                <div
                  key={`hatch-tip-${hover}`}
                  ref={tooltipRef}
                  data-hatch-tooltip=""
                  className="pointer-events-none fixed z-[60] whitespace-nowrap"
                  style={{
                    left: clampedLeft,
                    top: anchor.y,
                    transform: anchor.flipBelow ? 'translate3d(0, 0, 0)' : 'translate3d(0, -100%, 0)',
                  }}
                >
                  <motion.div
                    initial={{ opacity: 0, y: anchor.flipBelow ? -3 : 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: anchor.flipBelow ? -3 : 3 }}
                    transition={{ duration: 0.13, ease: BAR_EASE }}
                    className="relative rounded-xl px-3 py-2 text-[11.5px] glass-popover border text-ink"
                    style={{ willChange: 'transform, opacity' }}
                  >
                    {activeItem.details?.length ? (
                      <div className="space-y-1">
                        {activeItem.details.map((d) => (
                          <div key={d.label} className="flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-2">
                              <span
                                className={`w-2.5 h-2.5 rounded-[3px] shrink-0 ${
                                  d.swatch === 'hatch'
                                    ? 'border border-[var(--soft-glass-border)] opacity-85'
                                    : 'bg-accent'
                                }`}
                                style={
                                  d.swatch === 'hatch'
                                    ? {
                                        backgroundImage:
                                          'repeating-linear-gradient(-45deg, transparent 0 2px, currentColor 2px 3px)',
                                      }
                                    : undefined
                                }
                              />
                              <span className="text-muted">{d.label}</span>
                            </span>
                            <span className="font-medium tabular-nums text-ink">{d.value}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="text-ink tabular-nums">{activeItem.ariaText}</span>
                    )}
                    <span
                      className={`absolute w-2.5 h-2.5 bg-[rgb(var(--surface)/0.94)] border-[var(--soft-glass-border)] ${
                        anchor.flipBelow ? '-top-1.5 border-l border-t' : '-bottom-1.5 border-r border-b'
                      }`}
                      style={{
                        left: arrowLeft,
                        transform: 'translateX(-50%) rotate(45deg)',
                      }}
                    />
                  </motion.div>
                </div>
              )}
            </AnimatePresence>,
            document.body
          )}
      </div>
    );
  }
);
HatchedBarChart.displayName = 'HatchedBarChart';
