import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Book,
  Briefcase,
  Bus,
  Car,
  ChevronDown,
  ChevronUp,
  Coffee,
  CreditCard,
  Dumbbell,
  Film,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  Heart,
  Home,
  Landmark,
  Layers,
  Music,
  PawPrint,
  Phone,
  Pill,
  Plane,
  Receipt,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { getIntlLocale, tr } from '../app/i18n';
import type { Locale } from '../app/navigation';
import type { CategorySpendItem } from '../types/analytics';
import './SpendingCategoryWidget.css';

export type SpendingCategoryItem = Omit<CategorySpendItem, 'icon'> & {
  icon?: string;
};

export interface SpendingCategoryWidgetProps {
  items: SpendingCategoryItem[];
  currency: string;
  locale: Locale;
  selectedCategoryId?: string | null;
  onSelectCategory?: (id: string | null) => void;
  /** Optional callback for the empty-state CTA button (e.g. add transaction / import). */
  onEmptyAction?: () => void;
  /** Optional custom label for the empty-state CTA button. */
  emptyActionLabel?: string;
}

const OTHER_KEY = '__other__';
const CENTER = 100;
const RADIUS = 82;
const STROKE_DEFAULT = 12;
const STROKE_ACTIVE = 15;
const HIT_STROKE = 26;

const ICON_MAP: Record<string, LucideIcon> = {
  'shopping-cart': ShoppingCart,
  'shopping-bag': ShoppingBag,
  car: Car,
  coffee: Coffee,
  home: Home,
  heart: Heart,
  sparkles: Sparkles,
  briefcase: Briefcase,
  'trending-up': TrendingUp,
  tag: Tag,
  'credit-card': CreditCard,
  banknote: Banknote,
  landmark: Landmark,
  wallet: Wallet,
  utensils: Utensils,
  plane: Plane,
  film: Film,
  music: Music,
  book: Book,
  gift: Gift,
  zap: Zap,
  wifi: Wifi,
  phone: Phone,
  'gamepad-2': Gamepad2,
  dumbbell: Dumbbell,
  'graduation-cap': GraduationCap,
  pill: Pill,
  bus: Bus,
  fuel: Fuel,
  shirt: Shirt,
  'paw-print': PawPrint,
  receipt: Receipt,
  layers: Layers,
};

function sumAmounts(items: Array<{ amount: number }>): number {
  return items.reduce((acc, item) => acc + item.amount, 0);
}

function polarPoint(angle: number): string {
  const x = CENTER + RADIUS * Math.sin(angle);
  const y = CENTER - RADIUS * Math.cos(angle);
  return `${x.toFixed(2)} ${y.toFixed(2)}`;
}

function buildArcPath(startAngle: number, endAngle: number): string {
  const span = endAngle - startAngle;
  if (span <= 0.0001) return '';
  const largeArc = span > Math.PI ? 1 : 0;
  return `M ${polarPoint(startAngle)} A ${RADIUS} ${RADIUS} 0 ${largeArc} 1 ${polarPoint(endAngle)}`;
}

function renderCategoryIndicator(icon: string | undefined, color: string, isOther: boolean) {
  if (isOther) {
    return (
      <span
        className="spending-icon-badge"
        style={{
          color,
          backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
        }}
        aria-hidden="true"
      >
        <Layers className="w-3 h-3" strokeWidth={2} />
      </span>
    );
  }

  const trimmed = icon?.trim();
  if (trimmed) {
    const IconComponent = ICON_MAP[trimmed.toLowerCase()];
    if (IconComponent) {
      return (
        <span
          className="spending-icon-badge"
          style={{
            color,
            backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
          }}
          aria-hidden="true"
        >
          <IconComponent className="w-3 h-3" strokeWidth={2} />
        </span>
      );
    }
    // Render emoji or single short non-ASCII glyph if user customized icon with emoji
    if (/[^\x20-\x7E]/.test(trimmed) && trimmed.length <= 4) {
      return (
        <span
          className="spending-icon-badge spending-icon-emoji"
          style={{
            backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
          }}
          aria-hidden="true"
        >
          {trimmed}
        </span>
      );
    }
  }

  return (
    <span className="spending-dot-wrap" aria-hidden="true">
      <i className="spending-dot" style={{ backgroundColor: color }} />
    </span>
  );
}

interface InternalRow extends SpendingCategoryItem {
  key: string;
  isOther?: boolean;
  childCount?: number;
}

export function SpendingCategoryWidget({
  items,
  currency,
  locale,
  selectedCategoryId,
  onSelectCategory,
  onEmptyAction,
  emptyActionLabel,
}: SpendingCategoryWidgetProps) {
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState<string | undefined>(undefined);
  const [hover, setHover] = useState<string | undefined>(undefined);
  const [focus, setFocus] = useState<string | undefined>(undefined);
  const [scrollFade, setScrollFade] = useState<{ top: boolean; bottom: boolean }>({
    top: false,
    bottom: false,
  });

  const legendRef = useRef<HTMLDivElement | null>(null);
  const scrollingRef = useRef(false);
  const scrollTimerRef = useRef<number | null>(null);

  const sorted = useMemo(
    () => items.filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount),
    [items]
  );
  const total = useMemo(() => sumAmounts(sorted), [sorted]);

  const { money, percent } = useMemo(() => {
    const intlLocale = getIntlLocale(locale);
    let moneyFmt: Intl.NumberFormat;
    try {
      moneyFmt = new Intl.NumberFormat(intlLocale, {
        style: 'currency',
        currency,
        maximumFractionDigits: 2,
      });
    } catch {
      moneyFmt = new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 2 });
    }
    const percentFmt = new Intl.NumberFormat(intlLocale, {
      style: 'percent',
      maximumFractionDigits: 1,
    });
    return { money: moneyFmt, percent: percentFmt };
  }, [locale, currency]);

  const { segments, tail, rows } = useMemo(() => {
    const categories: InternalRow[] = sorted.map((item, idx) => ({
      ...item,
      key: item.categoryId !== null ? `cat:${item.categoryId}` : `uncat:${idx}`,
    }));
    const tailList = categories.slice(5);
    const segList = categories.slice(0, 5);
    if (tailList.length > 0) {
      segList.push({
        ...tailList[0],
        key: OTHER_KEY,
        isOther: true,
        childCount: tailList.length,
        categoryName: tr(locale, 'Other', 'Прочие', 'Інше'),
        color: '#64748b',
        icon: 'layers',
        amount: sumAmounts(tailList),
      });
    }
    return {
      segments: segList,
      tail: tailList,
      rows: expanded ? segList.concat(tailList) : segList,
    };
  }, [sorted, locale, expanded]);

  const updateScrollFade = useCallback(() => {
    const el = legendRef.current;
    if (!el) return;
    const hasOverflow = el.scrollHeight - el.clientHeight > 2;
    const nextTop = hasOverflow && el.scrollTop > 4;
    const nextBottom = hasOverflow && el.scrollTop + el.clientHeight < el.scrollHeight - 4;
    setScrollFade((prev) =>
      prev.top === nextTop && prev.bottom === nextBottom ? prev : { top: nextTop, bottom: nextBottom }
    );
  }, []);

  useEffect(() => {
    const el = legendRef.current;
    if (!el) return;
    if (typeof ResizeObserver === 'undefined') {
      updateScrollFade();
      return;
    }
    const observer = new ResizeObserver(updateScrollFade);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateScrollFade, rows.length]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const handleLegendScroll = useCallback(() => {
    scrollingRef.current = true;
    if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => {
      scrollingRef.current = false;
    }, 150);
    updateScrollFade();
  }, [updateScrollFade]);

  if (!total) {
    return (
      <div className="spending-category-widget spending-empty text-ink">
        <div className="spending-empty-ring" aria-hidden="true">
          <svg viewBox="0 0 200 200">
            <circle
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              fill="none"
              stroke="rgb(var(--hairline))"
              strokeWidth={STROKE_DEFAULT}
              strokeDasharray="6 8"
              strokeLinecap="round"
            />
          </svg>
          <span className="spending-empty-zero">0%</span>
        </div>
        <p className="spending-empty-text">
          {tr(
            locale,
            'No expenses this month',
            'Нет расходов за выбранный месяц',
            'Немає витрат за обраний місяць'
          )}
        </p>
        {onEmptyAction && (
          <button type="button" className="spending-empty-cta" onClick={onEmptyAction}>
            {emptyActionLabel ?? tr(locale, 'Add expense', 'Добавить расход', 'Додати витрату')}
          </button>
        )}
      </div>
    );
  }

  const selectedKey =
    selectedCategoryId === undefined
      ? undefined
      : rows.find((row) => row.key !== OTHER_KEY && row.categoryId === selectedCategoryId)?.key;
  const interactiveKey = hover ?? focus ?? selectedKey ?? pinned;
  const isInteracting = interactiveKey !== undefined;
  const active = rows.find((row) => row.key === interactiveKey) ?? rows[0];
  const activeSegment = segments.some((seg) => seg.key === active.key) ? active.key : OTHER_KEY;

  function activate(row: InternalRow) {
    if (row.key === OTHER_KEY) {
      setExpanded((prev) => {
        const next = !prev;
        if (!next && tail.some((item) => item.key === pinned)) {
          setPinned(undefined);
        }
        return next;
      });
    } else if (onSelectCategory) {
      onSelectCategory(row.categoryId);
    } else {
      setPinned((prev) => (prev === row.key ? undefined : row.key));
    }
  }

  let angleCursor = 0;
  const segmentGeometries = segments.map((row) => {
    const start = angleCursor;
    const sweep = (2 * Math.PI * row.amount) / total;
    angleCursor += sweep;
    const end = angleCursor;
    const gap = segments.length === 1 ? 0 : Math.min(0.085, sweep * 0.24);
    const visStart = start + gap;
    const visEnd = Math.max(visStart + 0.004, end - gap);
    return { row, start, end, visStart, visEnd };
  });

  return (
    <div className="spending-category-widget text-ink">
      <div className="spending-layout">
        {/* WHEEL STRICTLY ON TOP */}
        <div className="spending-ring">
          <svg
            viewBox="0 0 200 200"
            className="spending-svg"
            role="img"
            aria-label={tr(
              locale,
              'Spending by category chart',
              'Диаграмма расходов по категориям',
              'Діаграма витрат за категоріями'
            )}
          >
            {/* Subtle base ring track */}
            <circle
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              fill="none"
              stroke="rgb(var(--hairline) / 0.42)"
              strokeWidth={STROKE_DEFAULT}
            />

            {/* Visible arcs */}
            {segmentGeometries.map(({ row, visStart, visEnd }) => {
              const selected = row.key === activeSegment;
              const opacity = selected ? 1 : isInteracting ? 0.4 : 0.78;
              const strokeWidth = selected && isInteracting ? STROKE_ACTIVE : STROKE_DEFAULT;

              if (segments.length === 1) {
                return (
                  <circle
                    key={`vis-${row.key}`}
                    cx={CENTER}
                    cy={CENTER}
                    r={RADIUS}
                    fill="none"
                    stroke={row.color}
                    strokeWidth={strokeWidth}
                    opacity={opacity}
                    className="spending-arc"
                  />
                );
              }

              return (
                <path
                  key={`vis-${row.key}`}
                  d={buildArcPath(visStart, visEnd)}
                  fill="none"
                  stroke={row.color}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  opacity={opacity}
                  className="spending-arc"
                />
              );
            })}

            {/* Wide transparent hit-ring for effortless hover & click on thin slices */}
            {segmentGeometries.map(({ row, start, end }) => {
              const handlers = {
                onMouseEnter: () => setHover(row.key),
                onMouseLeave: () => setHover((prev) => (prev === row.key ? undefined : prev)),
                onClick: () => activate(row),
              };

              if (segments.length === 1) {
                return (
                  <circle
                    key={`hit-${row.key}`}
                    cx={CENTER}
                    cy={CENTER}
                    r={RADIUS}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={HIT_STROKE}
                    className="spending-hit-arc"
                    {...handlers}
                  />
                );
              }

              return (
                <path
                  key={`hit-${row.key}`}
                  d={buildArcPath(start, end)}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={HIT_STROKE}
                  strokeLinecap="butt"
                  className="spending-hit-arc"
                  {...handlers}
                />
              );
            })}
          </svg>

          <div className="spending-center" aria-hidden="true">
            <strong className="spending-center-pct">{percent.format(active.amount / total)}</strong>
            <span className="spending-center-name">{active.categoryName}</span>
            <span className="spending-center-amt">{money.format(active.amount)}</span>
          </div>
        </div>

        {/* LEGEND LIST BELOW — SINGLE SCROLL CONTAINER */}
        <div
          ref={legendRef}
          className="spending-legend"
          data-fade-top={scrollFade.top}
          data-fade-bottom={scrollFade.bottom}
          onScroll={handleLegendScroll}
          onMouseLeave={() => {
            if (!scrollingRef.current) setHover(undefined);
          }}
        >
          {rows.map((row, index) => {
            const isChild = index >= segments.length;
            const isRowActive = active.key === row.key;
            const isPinned = row.key !== OTHER_KEY && (onSelectCategory ? selectedKey : pinned) === row.key;
            return (
              <button
                key={row.key}
                type="button"
                className="spending-row"
                aria-expanded={row.key === OTHER_KEY ? expanded : undefined}
                aria-pressed={
                  row.key !== OTHER_KEY && (!onSelectCategory || selectedCategoryId !== undefined)
                    ? isPinned
                    : undefined
                }
                data-active={isRowActive}
                data-pinned={isPinned}
                data-child={isChild}
                onMouseEnter={() => {
                  if (!scrollingRef.current) setHover(row.key);
                }}
                onMouseLeave={() => {
                  if (!scrollingRef.current) {
                    setHover((prev) => (prev === row.key ? undefined : prev));
                  }
                }}
                onFocus={(event) => {
                  if (event.currentTarget.matches(':focus-visible')) {
                    setHover(undefined);
                    setFocus(row.key);
                  }
                }}
                onBlur={() => setFocus(undefined)}
                onClick={() => activate(row)}
              >
                {renderCategoryIndicator(row.icon, row.color, Boolean(row.isOther))}
                <span className="spending-row-name">
                  <span className="spending-row-label">{row.categoryName}</span>
                  {row.isOther && (
                    <span className="spending-row-other-meta">
                      {row.childCount ? `· ${row.childCount}` : null}
                      {expanded ? (
                        <ChevronUp className="w-3 h-3 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3 h-3 shrink-0" />
                      )}
                    </span>
                  )}
                </span>
                <span className="spending-row-amount">{money.format(row.amount)}</span>
                <span className="sr-only">{percent.format(row.amount / total)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
