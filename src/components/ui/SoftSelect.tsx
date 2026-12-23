import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Clock } from 'lucide-react';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  dotColor?: string;
  disabled?: boolean;
}

interface SoftSelectProps<T extends string = string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  variant?: 'field' | 'pill' | 'compact';
  fullWidth?: boolean;
  leadingIcon?: React.ReactNode;
  className?: string;
  menuMinWidth?: number;
}

interface MenuPos {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  openUp: boolean;
}

function findNextEnabledIndex<T extends string>(
  options: SelectOption<T>[],
  start: number,
  direction: 1 | -1
): number {
  const len = options.length;
  if (len === 0) return 0;
  for (let step = 0; step < len; step++) {
    const idx = (start + direction * step + len) % len;
    if (!options[idx]?.disabled) return idx;
  }
  return start;
}

export function SoftSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = 'Select…',
  ariaLabel,
  disabled = false,
  variant = 'field',
  fullWidth,
  leadingIcon,
  className = '',
  menuMinWidth = 176,
}: SoftSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const kbNavRef = useRef(false);
  const listId = useId();

  const selectedIdx = options.findIndex((o) => o.value === value);
  const selected = selectedIdx >= 0 ? options[selectedIdx] : undefined;

  const computeMenuPos = useCallback((): MenuPos | null => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 200 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(280, openUp ? spaceAbove - gap : spaceBelow - gap));
    const width = Math.min(vw - 24, Math.max(rect.width, menuMinWidth));
    const left = Math.max(12, Math.min(rect.left, vw - width - 12));

    return openUp
      ? { bottom: vh - rect.top + gap, left, width, maxHeight, openUp: true }
      : { top: rect.bottom + gap, left, width, maxHeight, openUp: false };
  }, [menuMinWidth]);

  const openMenu = useCallback(() => {
    if (disabled || options.length === 0) return;
    const nextPos = computeMenuPos();
    if (nextPos) setPos(nextPos);
    kbNavRef.current = false;
    const initialIdx =
      selectedIdx >= 0 && !options[selectedIdx]?.disabled
        ? selectedIdx
        : findNextEnabledIndex(options, 0, 1);
    setActiveIndex(initialIdx);
    setOpen(true);
  }, [computeMenuPos, disabled, options, selectedIdx]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => {
      const nextPos = computeMenuPos();
      if (nextPos) setPos(nextPos);
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && (e.target === menuRef.current || menuRef.current.contains(e.target as Node))) {
        return;
      }
      const nextPos = computeMenuPos();
      if (nextPos) setPos(nextPos);
    };
    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && triggerRef.current) {
      ro = new ResizeObserver(onResize);
      ro.observe(triggerRef.current);
    }
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyCapture, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyCapture, true);
    };
  }, [open, computeMenuPos]);

  useEffect(() => {
    if (!open || !kbNavRef.current) return;
    kbNavRef.current = false;
    const item = menuRef.current?.querySelector<HTMLElement>(`[data-opt-idx="${activeIndex}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const commit = (idx: number) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      kbNavRef.current = true;
      setActiveIndex((i) => findNextEnabledIndex(options, (i + 1) % options.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      kbNavRef.current = true;
      setActiveIndex((i) => findNextEnabledIndex(options, (i - 1 + options.length) % options.length, -1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      kbNavRef.current = true;
      setActiveIndex(findNextEnabledIndex(options, 0, 1));
    } else if (e.key === 'End') {
      e.preventDefault();
      kbNavRef.current = true;
      setActiveIndex(findNextEnabledIndex(options, options.length - 1, -1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      commit(activeIndex);
    }
  };

  const shouldFill = fullWidth ?? (variant === 'field' && !/\bw-/.test(className));

  const variantClasses =
    variant === 'pill'
      ? 'h-8 px-3 rounded-control text-[12px] font-medium text-muted hover:text-ink'
      : variant === 'compact'
        ? 'h-7 px-2.5 rounded-control text-[12px] font-medium text-ink'
        : 'h-10 px-3 rounded-control text-[13px] font-normal text-ink';

  return (
    <>
      <button
        data-soft-select=""
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-opt-${activeIndex}` : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        className={`inline-flex items-center justify-between gap-2 text-left transition-colors select-none ${
          shouldFill ? 'w-full' : ''
        } ${open ? 'border-focus/65 text-ink' : ''} ${variantClasses} ${className}`}
      >
        <span className="inline-flex items-center gap-2 min-w-0 truncate">
          {leadingIcon && <span className="shrink-0 text-muted">{leadingIcon}</span>}
          {selected?.dotColor && (
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: selected.dotColor }} />
          )}
          <span className={`truncate ${selected ? '' : 'text-faint'}`}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-muted transition-transform duration-150 ${
            open ? 'rotate-180 text-ink' : ''
          }`}
          strokeWidth={1.75}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menuRef}
                id={listId}
                role="listbox"
                aria-label={ariaLabel}
                initial={{ opacity: 0, scale: 0.97, y: pos.openUp ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98, y: pos.openUp ? 3 : -3 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  bottom: pos.bottom,
                  left: pos.left,
                  width: pos.width,
                  maxHeight: pos.maxHeight,
                  transformOrigin: pos.openUp ? 'bottom center' : 'top center',
                  willChange: 'transform, opacity',
                }}
                className="z-[120] overflow-y-auto rounded-[16px] glass-popover border p-1.5"
              >
                {options.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      id={`${listId}-opt-${idx}`}
                      type="button"
                      role="option"
                      data-opt-idx={idx}
                      disabled={opt.disabled}
                      aria-selected={isSelected}
                      onMouseEnter={() => {
                        if (opt.disabled) return;
                        kbNavRef.current = false;
                        setActiveIndex(idx);
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commit(idx)}
                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-control text-left text-[13px] transition-colors ${
                        isActive
                          ? 'bg-surface-elevated text-ink'
                          : isSelected
                            ? 'text-ink font-medium'
                            : 'text-ink/85'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        {opt.dotColor && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: opt.dotColor }}
                          />
                        )}
                        <span className="truncate">{opt.label}</span>
                        {opt.hint && <span className="text-[11px] text-muted truncate">{opt.hint}</span>}
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-focus shrink-0" strokeWidth={2.4} />
                      )}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}

const TIME_SLOTS: string[] = (() => {
  const slots: string[] = [];
  for (let h = 0; h <= 23; h++) {
    const hh = String(h).padStart(2, '0');
    slots.push(`${hh}:00`, `${hh}:30`);
  }
  return slots;
})();

interface SoftTimeSelectProps {
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  emptyLabel?: string;
  variant?: 'field' | 'pill' | 'compact';
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
}

export const SoftTimeSelect: React.FC<SoftTimeSelectProps> = ({
  value,
  onChange,
  ariaLabel = 'Time',
  emptyLabel = 'No time',
  variant = 'compact',
  fullWidth = false,
  disabled = false,
  className = '',
}) => {
  const options = useMemo<SelectOption<string>[]>(() => {
    const base: SelectOption<string>[] = [
      { value: '', label: emptyLabel },
      ...TIME_SLOTS.map((t) => ({ value: t, label: t })),
    ];
    if (value && !TIME_SLOTS.includes(value)) {
      base.splice(1, 0, { value, label: value });
    }
    return base;
  }, [emptyLabel, value]);

  return (
    <SoftSelect
      value={value}
      onChange={onChange}
      ariaLabel={ariaLabel}
      variant={variant}
      fullWidth={fullWidth}
      disabled={disabled}
      leadingIcon={<Clock className="w-3.5 h-3.5" />}
      menuMinWidth={136}
      className={`tabular ${className}`}
      options={options}
    />
  );
};
