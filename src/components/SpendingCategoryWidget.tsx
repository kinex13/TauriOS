import { useState } from 'react';
import { getIntlLocale, tr } from '../app/i18n';
import type { Locale } from '../app/navigation';
import type { CategorySpendItem } from '../types/analytics';
import './SpendingCategoryWidget.css';

interface Props {
  items: CategorySpendItem[];
  currency: string;
  locale: Locale;
  onSelectCategory?: (id: string | null) => void;
}

const OTHER = 'other';
const sum = (items: CategorySpendItem[]) => items.reduce((n, item) => n + item.amount, 0);
const point = (angle: number) => [60 + 52 * Math.sin(angle), 60 - 52 * Math.cos(angle)].join(' ');

export function SpendingCategoryWidget({ items, currency, locale, onSelectCategory }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState<string>();
  const [hover, setHover] = useState<string>();
  const [focus, setFocus] = useState<string>();
  const sorted = items.filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = sum(sorted);
  if (!total)
    return (
      <div className="spending-category-widget flex items-center justify-center text-xs text-muted">
        {tr(
          locale,
          'No expenses this month',
          'Нет расходов за выбранный месяц',
          'Немає витрат за обраний місяць'
        )}
      </div>
    );

  const money = new Intl.NumberFormat(getIntlLocale(locale), { style: 'currency', currency });
  const percent = new Intl.NumberFormat(getIntlLocale(locale), {
    style: 'percent',
    maximumFractionDigits: 1,
  });
  const categories = sorted.map((item) => ({ ...item, key: JSON.stringify(item.categoryId) }));
  const tail = categories.slice(5);
  const segments = categories.slice(0, 5);
  if (tail.length)
    segments.push({
      ...tail[0],
      key: OTHER,
      categoryName: tr(locale, 'Other', 'Прочее', 'Інше'),
      color: '#80adff',
      amount: sum(tail),
    });
  const rows = expanded ? segments.concat(tail) : segments;
  const active = rows.find((row) => row.key === (hover ?? focus ?? pinned)) ?? rows[0];
  const activeSegment = segments.includes(active) ? active.key : OTHER;

  function activate(row: typeof active) {
    if (row.key === OTHER) {
      setExpanded(!expanded);
      if (expanded && tail.some((item) => item.key === pinned)) setPinned(undefined);
    } else if (onSelectCategory) onSelectCategory(row.categoryId);
    else setPinned(pinned === row.key ? undefined : row.key);
  }

  let angle = 0;
  return (
    <div className="spending-category-widget text-ink">
      <div className="spending-layout">
        <div className="spending-ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            {segments.map((row) => {
              const start = angle;
              angle += (2 * Math.PI * row.amount) / total;
              const gap = Math.min(0.108, (angle - start) * 0.38);
              const selected = row.key === activeSegment;
              const props = {
                stroke: row.color,
                fill: 'none',
                opacity: selected ? 1 : 0.73,
                strokeWidth: Math.min(selected ? 10 : 7, gap * 96),
                onMouseEnter: () => setHover(row.key),
                onMouseLeave: () => setHover(undefined),
                onClick: () => activate(row),
              };
              return segments.length === 1 ? (
                <circle key={row.key} cx="60" cy="60" r="52" {...props} />
              ) : (
                <path
                  key={row.key}
                  {...props}
                  strokeLinecap="round"
                  d={`M${point(start + gap)} A52 52 0 ${angle - start - 2 * gap > Math.PI ? 1 : 0} 1 ${point(angle - gap)}`}
                />
              );
            })}
          </svg>
          <div aria-hidden="true">
            <strong>{percent.format(active.amount / total)}</strong>
            <span>{active.categoryName}</span>
          </div>
        </div>
        <div className="spending-legend">
          {rows.map((row, index) => (
            <button
              key={row.key}
              type="button"
              aria-expanded={row.key === OTHER ? expanded : undefined}
              aria-pressed={row.key !== OTHER && !onSelectCategory ? pinned === row.key : undefined}
              data-active={active === row}
              data-child={index >= segments.length}
              onMouseEnter={() => setHover(row.key)}
              onMouseLeave={() => setHover(undefined)}
              onFocus={(event) => {
                if (event.currentTarget.matches(':focus-visible')) {
                  setHover(undefined);
                  setFocus(row.key);
                }
              }}
              onBlur={() => setFocus(undefined)}
              onClick={() => activate(row)}
            >
              <i style={{ backgroundColor: row.color }} />
              <span>
                {row.categoryName}
                {row.key === OTHER && (expanded ? ' ▴' : ' ▾')}
              </span>
              <span>{money.format(row.amount)}</span>
              <span className="sr-only">{percent.format(row.amount / total)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
