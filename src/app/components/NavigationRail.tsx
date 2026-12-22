import React, { memo, useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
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
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const ICONS: Record<NavSection, LucideIcon> = {
  overview: LayoutGrid,
  tasks: CheckSquare,
  banking: Wallet,
  notes: FileText,
  analytics: BarChart3,
  settings: Settings,
};

const NAV_HOTKEY_MAP: Record<NavSection, HotkeyActionId> = {
  overview: 'nav_overview',
  tasks: 'nav_tasks',
  banking: 'nav_banking',
  notes: 'nav_notes',
  analytics: 'nav_analytics',
  settings: 'nav_settings',
};

/** Transparent-center 5-petal pinwheel brand mark. */
const BrandMark: React.FC = () => {
  const maskId = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 32 32" className="w-6 h-6 shrink-0" aria-hidden="true">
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
  ({ activeSection, onNavigate, theme, onToggleTheme }) => {
    const locale = useUIStore((s) => s.locale);
    const autoHide = useUIStore((s) => s.backdrop.autoHideRail);
    const hotkeys = useUIStore((s) => s.hotkeys);
    const [railExpanded, setRailExpanded] = useState(false);
    const leaveTimerRef = useRef<number | null>(null);
    const isExpanded = autoHide && railExpanded;
    const mainNav = NAV_ITEMS.filter((n) => n.id !== 'settings');

    const label = (id: NavSection) => {
      const item = NAV_ITEMS.find((n) => n.id === id)!;
      if (locale === 'ru') return item.labelRu;
      if (locale === 'uk') return item.labelUk;
      return item.labelEn;
    };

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
      if (autoHide) setRailExpanded(true);
    };

    const scheduleCloseRail = () => {
      if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = window.setTimeout(() => {
        setRailExpanded(false);
        leaveTimerRef.current = null;
      }, 130);
    };

    const railButton = (id: NavSection) => {
      const Icon = ICONS[id];
      const active = id === activeSection;
      const shortcutCombo = hotkeys.enabled ? hotkeys.bindings[NAV_HOTKEY_MAP[id]] : '';
      return (
        <button
          key={id}
          type="button"
          onClick={() => onNavigate(id)}
          title={shortcutCombo ? `${label(id)} (${shortcutCombo})` : label(id)}
          aria-label={label(id)}
          aria-current={active ? 'page' : undefined}
          className={`relative rounded-xl flex items-center transition-colors ${
            isExpanded ? 'w-full h-9 justify-start px-2.5 gap-2.5' : 'w-9 h-9 justify-center'
          } ${active ? 'text-canvas' : 'text-muted hover:text-ink hover:bg-inset'}`}
        >
          {active && (
            <motion.span
              layoutId="rail-active"
              transition={{ type: 'spring', stiffness: 540, damping: 38 }}
              className="absolute inset-0 rounded-xl bg-ink"
            />
          )}
          <Icon className="relative z-10 w-[17px] h-[17px] shrink-0" strokeWidth={1.65} />
          {isExpanded && (
            <span className="rail-label relative z-10 text-[12.5px] font-medium truncate">{label(id)}</span>
          )}
        </button>
      );
    };

    const railClasses = autoHide
      ? `app-rail glass-bar relative z-30 shrink-0 flex flex-col transition-[width,transform,opacity,box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] md:absolute md:left-0 md:top-1/2 md:-translate-y-1/2 md:h-auto md:max-h-[calc(100dvh-48px)] md:overflow-y-auto md:rounded-r-2xl md:border md:border-l-0 ${
          isExpanded
            ? 'md:w-[168px] lg:w-[176px] md:translate-x-0 md:opacity-100 md:shadow-pop md:items-stretch md:px-2.5 md:py-3 md:gap-2'
            : 'md:w-[54px] md:-translate-x-[10px] md:opacity-55 md:items-end md:pr-[4px] md:py-2.5 md:gap-2'
        }`
      : 'app-rail glass-bar relative z-10 shrink-0 w-[64px] h-full flex flex-col items-center py-4 gap-4 border-r';

    return (
      <aside
        onMouseEnter={openRail}
        onMouseLeave={scheduleCloseRail}
        onFocus={openRail}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) scheduleCloseRail();
        }}
        className={railClasses}
      >
        {autoHide && !isExpanded && (
          <span
            aria-hidden="true"
            className="hidden md:block absolute right-1 top-1/2 -translate-y-1/2 w-1 h-8 rounded-full bg-accent-ink/40 pointer-events-none"
          />
        )}
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className={`rail-logo text-ink flex items-center shrink-0 ${
            isExpanded ? 'px-2 py-0.5 gap-2.5' : 'w-9 h-9 justify-center'
          }`}
          aria-label="Tauri OS"
        >
          <BrandMark />
          {isExpanded && (
            <span className="rail-label text-[14px] font-semibold tracking-tight">Tauri OS</span>
          )}
        </button>
        {!autoHide && <div className="rail-spacer flex-1" />}
        <nav
          aria-label="Primary navigation"
          className={`flex flex-col gap-1 ${
            autoHide ? 'border-t border-line/60 pt-2' : ''
          } ${isExpanded ? 'items-stretch' : 'items-center'}`}
        >
          {mainNav.map((n) => railButton(n.id))}
        </nav>
        {!autoHide && <div className="rail-spacer flex-1" />}
        <div
          className={`rail-bottom flex flex-col gap-1 pt-2 border-t border-line/60 ${
            isExpanded ? 'items-stretch' : 'items-center'
          }`}
        >
          {railButton('settings')}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === 'dark'
                ? tr(
                    locale,
                    'Switch to light theme',
                    'Переключить на светлую тему',
                    'Перемкнути на світлу тему'
                  )
                : tr(locale, 'Switch to dark theme', 'Переключить на тёмную тему', 'Перемкнути на темну тему')
            }
            title={
              theme === 'dark'
                ? tr(locale, 'Light mode', 'Светлая тема', 'Світла тема')
                : tr(locale, 'Dark mode', 'Тёмная тема', 'Темна тема')
            }
            className={`rounded-xl flex items-center text-muted hover:text-ink hover:bg-inset transition-colors ${
              isExpanded ? 'w-full h-9 justify-start px-2.5 gap-2.5' : 'w-9 h-9 justify-center'
            }`}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={theme}
                initial={{ rotate: -60, opacity: 0 }}
                animate={{ rotate: 0, opacity: 1 }}
                exit={{ rotate: 60, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="shrink-0"
              >
                {theme === 'dark' ? (
                  <Sun className="w-[17px] h-[17px]" strokeWidth={1.65} />
                ) : (
                  <Moon className="w-[17px] h-[17px]" strokeWidth={1.65} />
                )}
              </motion.span>
            </AnimatePresence>
            {isExpanded && (
              <span className="rail-label text-[12.5px] font-medium truncate">
                {theme === 'dark'
                  ? tr(locale, 'Light mode', 'Светлая тема', 'Світла тема')
                  : tr(locale, 'Dark mode', 'Тёмная тема', 'Темна тема')}
              </span>
            )}
          </button>
        </div>
      </aside>
    );
  }
);
NavigationRail.displayName = 'NavigationRail';
