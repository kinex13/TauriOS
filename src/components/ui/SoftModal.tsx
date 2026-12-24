import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import { tr } from '../../app/i18n';
import { useUIStore } from '../../stores';

interface SoftModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  placement?: 'center' | 'right';
  maxWidthClass?: string;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * GPU-friendly modal dialog rendered via Portal.
 * Avoids full-viewport backdrop-blur (which drops WebView2 framerates on HiDPI displays)
 * and provides consistent Escape / backdrop dismissal, focus trap, focus restoration,
 * and crisp 150ms transitions.
 */
const openModalStack: string[] = [];

export function hasOpenSoftModal(): boolean {
  return openModalStack.length > 0;
}

export const SoftModal: React.FC<SoftModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerRight,
  footer,
  placement = 'center',
  maxWidthClass = 'max-w-md',
  children,
}) => {
  const locale = useUIStore((s) => s.locale);
  const reduceMotion = useReducedMotion();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    openModalStack.push(titleId);
    const previousFocus = document.activeElement as HTMLElement | null;

    const focusTimer = window.setTimeout(() => {
      if (openModalStack[openModalStack.length - 1] !== titleId) return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (!dialog.contains(document.activeElement)) {
        const firstFocusable = dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        if (firstFocusable) firstFocusable.focus();
        else dialog.focus();
      }
    }, 0);

    const onKey = (e: KeyboardEvent) => {
      if (openModalStack[openModalStack.length - 1] !== titleId) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab') {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null
        );
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || !dialog.contains(active) || active === first) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || !dialog.contains(active) || active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      const idx = openModalStack.lastIndexOf(titleId);
      if (idx !== -1) openModalStack.splice(idx, 1);
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      }
    };
  }, [open, titleId]);

  if (typeof document === 'undefined' || (!open && reduceMotion)) return null;

  const isRight = placement === 'right';

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          data-modal-open="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: 'linear' }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className={
            isRight
              ? 'fixed inset-0 z-[70] bg-black/38 flex justify-end p-0 sm:p-3'
              : 'fixed inset-0 z-[70] bg-black/38 flex items-center justify-center p-4'
          }
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            tabIndex={-1}
            initial={isRight ? { opacity: 0, x: 36 } : { opacity: 0, scale: 0.97, y: 8 }}
            animate={isRight ? { opacity: 1, x: 0 } : { opacity: 1, scale: 1, y: 0 }}
            exit={isRight ? { opacity: 0, x: 28 } : { opacity: 0, scale: 0.98, y: 6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            style={{ willChange: 'transform, opacity' }}
            className={
              isRight
                ? 'w-full sm:w-[420px] h-full max-h-full flex flex-col rounded-none sm:rounded-modal glass-popover border overflow-hidden outline-none'
                : `w-full ${maxWidthClass} max-h-[88vh] flex flex-col rounded-modal glass-popover border overflow-hidden outline-none`
            }
          >
            {(title || headerRight) && (
              <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3 shrink-0 border-b border-hairline/60">
                <div className="min-w-0">
                  {title && (
                    <h2
                      id={titleId}
                      className="text-[17px] font-semibold tracking-[-0.015em] text-ink leading-snug truncate"
                    >
                      {title}
                    </h2>
                  )}
                  {subtitle && <p className="text-xs text-muted mt-0.5 truncate">{subtitle}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {headerRight}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label={tr(locale, 'Close', 'Закрыть', 'Закрити')}
                    className="w-8 h-8 rounded-control flex items-center justify-center text-muted hover:bg-surface-elevated hover:text-ink transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
            <div className="px-5 py-4 overflow-y-auto flex-1 min-h-0">{children}</div>
            {footer && (
              <div className="px-5 py-3.5 border-t border-hairline/70 shrink-0 bg-surface/40">{footer}</div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
