const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusDialog(dialog: HTMLElement) {
  const target =
    dialog.querySelector<HTMLElement>('[data-modal-autofocus]:not(:disabled)') ??
    dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
  (target ?? dialog).focus();
}

export function trapDialogTab(dialog: HTMLElement, e: KeyboardEvent) {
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
