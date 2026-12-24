import React, { memo, useId } from 'react';
import { motion } from 'framer-motion';
import {
  BarChart3,
  Calendar,
  CheckSquare,
  FileText,
  LayoutGrid,
  LucideIcon,
  Settings,
  Wallet,
} from 'lucide-react';
import { HotkeyActionId } from '../hotkeys';
import { useUIStore } from '../../stores';
import { NAV_ITEMS, NavSection } from '../navigation';

interface NavigationRailProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  variant?: 'segmented' | 'mobile-bar';
}

const ICONS: Record<NavSection, LucideIcon> = {
  overview: LayoutGrid,
  tasks: CheckSquare,
  calendar: Calendar,
  banking: Wallet,
  notes: FileText,
  analytics: BarChart3,
  settings: Settings,
};

export const NAV_HOTKEY_MAP: Record<NavSection, HotkeyActionId> = {
  overview: 'nav_overview',
  tasks: 'nav_tasks',
  calendar: 'nav_calendar',
  banking: 'nav_banking',
  notes: 'nav_notes',
  analytics: 'nav_analytics',
  settings: 'nav_settings',
};

/** Transparent-center 5-petal pinwheel brand mark. */
export const BrandMark: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => {
  const maskId = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect width="32" height="32" fill="white" />
          <circle cx="16" cy="16" r="2.6" fill="black" />
        </mask>
      </defs>
      <g mask={`url(#${maskId})`}>
        {[0, 72, 144, 216, 288].map((r) => (
          <path
            key={r}
            d="M16 16 C 14 9, 17 4, 22 4 C 22 10, 20 14, 16 16 Z"
            fill="currentColor"
            transform={`rotate(${r} 16 16)`}
          />
        ))}
      </g>
    </svg>
  );
};

export const NavigationRail: React.FC<NavigationRailProps> = memo(
  ({ activeSection, onNavigate, variant = 'segmented' }) => {
    const locale = useUIStore((s) => s.locale);
    const hotkeys = useUIStore((s) => s.hotkeys);
    const mainNav = NAV_ITEMS.filter((n) => n.id !== 'settings');

    const label = (id: NavSection) => {
      const item = NAV_ITEMS.find((n) => n.id === id)!;
      if (locale === 'ru') return item.labelRu;
      if (locale === 'uk') return item.labelUk;
      return item.labelEn;
    };

    if (variant === 'mobile-bar') {
      return (
        <nav
          aria-label="Primary navigation"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-card/90 backdrop-blur-xl px-1.5 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom))]"
        >
          <div className="grid grid-cols-6 max-[359px]:grid-cols-3 gap-0.5 max-w-md mx-auto">
            {mainNav.map((item) => {
              const Icon = ICONS[item.id];
              const active = item.id === activeSection;
              const text = label(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-label={text}
                  aria-current={active ? 'page' : undefined}
                  title={text}
                  className={`relative flex flex-col items-center justify-center gap-0.5 h-12 max-[359px]:flex-row max-[359px]:h-9 rounded-xl transition-colors ${
                    active ? 'text-canvas' : 'text-muted hover:text-ink hover:bg-inset/70'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-pill-active"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-0.5 rounded-xl bg-ink"
                    />
                  )}
                  <Icon className="relative z-10 w-[17px] h-[17px] shrink-0" strokeWidth={1.75} />
                  <span className="relative z-10 text-[10px] font-medium leading-[1.25] pb-0.5 max-[359px]:pb-0 truncate max-w-full px-0.5">
                    {text}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      );
    }

    return (
      <nav
        aria-label="Primary navigation"
        className="titlebar-no-drag flex items-center gap-0.5 rounded-full bg-inset/70 border border-line/60 p-1"
      >
        {mainNav.map((item) => {
          const Icon = ICONS[item.id];
          const active = item.id === activeSection;
          const text = label(item.id);
          const shortcutCombo = hotkeys.enabled ? hotkeys.bindings[NAV_HOTKEY_MAP[item.id]] : '';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              title={shortcutCombo ? `${text} (${shortcutCombo})` : text}
              aria-label={text}
              aria-current={active ? 'page' : undefined}
              className={`relative h-8 w-8 min-[960px]:w-auto min-[960px]:px-3 lg:px-3.5 rounded-full flex items-center justify-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                active ? 'text-canvas' : 'text-muted hover:text-ink hover:bg-card/60'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="nav-pill-active"
                  transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                  className="absolute inset-0 rounded-full bg-ink"
                />
              )}
              <Icon
                className="relative z-10 w-[15px] h-[15px] shrink-0 min-[960px]:hidden xl:block"
                strokeWidth={1.75}
              />
              <span className="relative z-10 hidden min-[960px]:inline">{text}</span>
            </button>
          );
        })}
      </nav>
    );
  }
);
NavigationRail.displayName = 'NavigationRail';
