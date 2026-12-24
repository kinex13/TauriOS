import React, { memo, useEffect, useId, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BarChart3,
  Calendar,
  CheckSquare,
  FileText,
  LayoutGrid,
  LucideIcon,
  Moon,
  Settings,
  Sun,
  Wallet,
} from 'lucide-react';
import { HotkeyActionId } from '../hotkeys';
import { tr } from '../i18n';
import { useUIStore } from '../../stores';
import { NAV_ITEMS, NavSection } from '../navigation';

interface NavigationRailProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  variant?: 'segmented' | 'mobile-bar' | 'sidebar-autohide' | 'sidebar-pinned';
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
  ({ activeSection, onNavigate, theme = 'light', onToggleTheme, variant = 'segmented' }) => {
    const locale = useUIStore((s) => s.locale);
    const hotkeys = useUIStore((s) => s.hotkeys);
    const mainNav = NAV_ITEMS.filter((n) => n.id !== 'settings');
    const [railExpanded, setRailExpanded] = useState(false);
    const leaveTimerRef = useRef<number | null>(null);

    useEffect(() => {
      return () => {
        if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
      };
    }, []);

    const openRail = () => {
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
      setRailExpanded(true);
    };

    const scheduleCloseRail = () => {
      if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = window.setTimeout(() => {
        setRailExpanded(false);
        leaveTimerRef.current = null;
      }, 140);
    };

    const handleBlur = (e: React.FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        scheduleCloseRail();
      }
    };

    const label = (id: NavSection) => {
      const item = NAV_ITEMS.find((n) => n.id === id)!;
      if (locale === 'ru') return item.labelRu;
      if (locale === 'uk') return item.labelUk;
      return item.labelEn;
    };

    const themeLabel =
      theme === 'dark'
        ? tr(locale, 'Light theme', 'Светлая тема', 'Світла тема')
        : tr(locale, 'Dark theme', 'Тёмная тема', 'Темна тема');
    const themeAriaLabel =
      theme === 'dark'
        ? tr(locale, 'Switch to light theme', 'Переключить на светлую тему', 'Перемкнути на світлу тему')
        : tr(locale, 'Switch to dark theme', 'Переключить на тёмную тему', 'Перемкнути на темну тему');

    if (variant === 'sidebar-autohide') {
      const renderSidebarButton = (id: NavSection) => {
        const Icon = ICONS[id];
        const active = id === activeSection;
        const text = label(id);
        const shortcutCombo = hotkeys.enabled ? hotkeys.bindings[NAV_HOTKEY_MAP[id]] : '';
        return (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            title={shortcutCombo ? `${text} (${shortcutCombo})` : text}
            aria-label={text}
            aria-current={active ? 'page' : undefined}
            className={`relative rounded-xl flex items-center transition-colors shrink-0 ${
              railExpanded ? 'w-full h-9 px-2.5 justify-start gap-2.5' : 'w-9 h-9 justify-center ml-auto'
            } ${
              active
                ? 'text-[rgb(var(--pill-active-ink))] font-medium'
                : 'text-muted hover:text-ink hover:bg-inset/60'
            }`}
          >
            {active && (
              <motion.span
                layoutId="rail-active"
                transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                className="absolute inset-0 rounded-xl glass-pill-active"
              />
            )}
            <Icon className="relative z-10 w-[17px] h-[17px] shrink-0" strokeWidth={1.75} />
            {railExpanded && <span className="relative z-10 text-[13px] leading-none truncate">{text}</span>}
          </button>
        );
      };

      return (
        <aside
          data-sidebar-mode="autohide"
          data-expanded={railExpanded ? 'true' : 'false'}
          onMouseEnter={openRail}
          onMouseLeave={scheduleCloseRail}
          onFocus={openRail}
          onBlur={handleBlur}
          className={`app-rail-autohide glass-bar md:fixed md:left-0 md:top-[calc(50%+26px)] md:-translate-y-1/2 z-30 md:max-h-[calc(100dvh-76px)] md:overflow-y-auto overflow-x-hidden md:rounded-r-2xl md:border md:border-l-0 flex flex-col transition-[width,transform,opacity,box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            railExpanded
              ? 'md:w-[184px] md:translate-x-0 md:opacity-100 md:shadow-pop md:items-stretch md:px-2.5 md:py-3 md:gap-1.5'
              : 'md:w-[50px] md:-translate-x-[8px] md:opacity-75 md:items-end md:pr-[5px] md:py-2.5 md:gap-1.5'
          }`}
        >
          {!railExpanded && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-[1px] top-1/2 -translate-y-1/2 w-1 h-7 rounded-full bg-focus/45"
            />
          )}

          <nav aria-label="Primary navigation" className="flex flex-col gap-1 w-full">
            {mainNav.map((item) => renderSidebarButton(item.id))}
          </nav>

          <div className="bento-divider my-0.5 shrink-0" />

          <div className="flex flex-col gap-1 w-full">
            {renderSidebarButton('settings')}
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={themeAriaLabel}
                title={themeAriaLabel}
                className={`relative rounded-xl flex items-center text-muted hover:text-ink hover:bg-inset/60 transition-colors shrink-0 ${
                  railExpanded ? 'w-full h-9 px-2.5 justify-start gap-2.5' : 'w-9 h-9 justify-center ml-auto'
                }`}
              >
                {theme === 'dark' ? (
                  <Sun className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} />
                ) : (
                  <Moon className="w-[17px] h-[17px] shrink-0" strokeWidth={1.75} />
                )}
                {railExpanded && <span className="text-[13px] leading-none truncate">{themeLabel}</span>}
              </button>
            )}
          </div>
        </aside>
      );
    }

    if (variant === 'sidebar-pinned') {
      const renderPinnedButton = (id: NavSection) => {
        const Icon = ICONS[id];
        const active = id === activeSection;
        const text = label(id);
        const shortcutCombo = hotkeys.enabled ? hotkeys.bindings[NAV_HOTKEY_MAP[id]] : '';
        return (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            title={shortcutCombo ? `${text} (${shortcutCombo})` : text}
            aria-label={text}
            aria-current={active ? 'page' : undefined}
            className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
              active ? 'text-[rgb(var(--pill-active-ink))]' : 'text-muted hover:text-ink hover:bg-inset/60'
            }`}
          >
            {active && (
              <motion.span
                layoutId="rail-active"
                transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                className="absolute inset-0 rounded-xl glass-pill-active"
              />
            )}
            <Icon className="relative z-10 w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
          </button>
        );
      };

      return (
        <aside
          data-sidebar-mode="pinned"
          className="app-rail glass-bar relative z-20 shrink-0 w-[64px] h-full flex flex-col items-center py-4 gap-3 border-r"
        >
          <nav aria-label="Primary navigation" className="flex flex-col items-center gap-1.5">
            {mainNav.map((item) => renderPinnedButton(item.id))}
          </nav>

          <div className="flex-1" />

          <div className="flex flex-col items-center gap-1.5">
            {renderPinnedButton('settings')}
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={themeAriaLabel}
                title={themeAriaLabel}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-muted hover:text-ink hover:bg-inset/60 transition-colors shrink-0"
              >
                {theme === 'dark' ? (
                  <Sun className="w-[18px] h-[18px]" strokeWidth={1.75} />
                ) : (
                  <Moon className="w-[18px] h-[18px]" strokeWidth={1.75} />
                )}
              </button>
            )}
          </div>
        </aside>
      );
    }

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
                    active
                      ? 'text-[rgb(var(--pill-active-ink))] font-medium'
                      : 'text-muted hover:text-ink hover:bg-inset/70'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-pill-active"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-0.5 rounded-xl glass-pill-active"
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
                active ? 'text-[rgb(var(--pill-active-ink))]' : 'text-muted hover:text-ink hover:bg-card/60'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="nav-pill-active"
                  transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                  className="absolute inset-0 rounded-full glass-pill-active"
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
