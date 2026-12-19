import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useUIStore } from '../../stores';

export const ToastHost: React.FC = () => {
  const toasts = useUIStore((s) => s.toasts);
  const dismissToast = useUIStore((s) => s.dismissToast);

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-sm pointer-events-none"
    >
      <AnimatePresence>
        {toasts.map((toast) => {
          const borderCls =
            toast.tone === 'error'
              ? 'border-danger/50 text-danger'
              : toast.tone === 'success'
              ? 'border-accent/60 text-accent-ink'
              : 'border-line text-ink';
          const Icon =
            toast.tone === 'error'
              ? AlertCircle
              : toast.tone === 'success'
              ? CheckCircle2
              : Info;
          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              className={`pointer-events-auto glass-popover rounded-2xl border shadow-pop px-3.5 py-2.5 flex items-center gap-2.5 text-xs ${borderCls}`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="flex-1 min-w-0 text-ink break-words">{toast.message}</span>
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    dismissToast(toast.id);
                  }}
                  className="font-semibold text-accent-ink hover:underline shrink-0"
                >
                  {toast.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="text-muted hover:text-ink shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
