import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';

interface SoftModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerRight?: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
}

/**
 * GPU-friendly modal dialog rendered via Portal.
 * Avoids full-viewport backdrop-blur (which drops WebView2 framerates on HiDPI displays)
 * and provides consistent Escape / backdrop dismissal and crisp 150ms transitions.
 */
export const SoftModal: React.FC<SoftModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerRight,
  maxWidthClass = 'max-w-md',
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: 'linear' }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[70] bg-black/38 flex items-center justify-center p-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            style={{ willChange: 'transform, opacity' }}
            className={`w-full ${maxWidthClass} max-h-[88vh] flex flex-col rounded-[22px] glass-popover border border-line shadow-pop overflow-hidden`}
          >
            {(title || headerRight) && (
              <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  {title && <h2 className="text-[17px] font-medium text-ink leading-snug">{title}</h2>}
                  {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {headerRight}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-muted hover:bg-inset hover:text-ink transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
            <div className="px-5 pb-5 overflow-y-auto flex-1">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
