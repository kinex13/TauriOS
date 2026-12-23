const INTERACTIVE_SELECTOR = '[data-interactive-card="true"]';

/**
 * Lightweight pointer sheen strictly for explicitly interactive tiles/cards (`data-interactive-card="true"`).
 * Static and scrollable BentoCards never receive 3D tilt, perspective transforms, or scroll-reset listeners,
 * keeping WebView2 compositing crisp and flicker-free.
 */
export function installCardMotion() {
  const media = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let active: HTMLElement | null = null;
  let frame = 0;

  function reset() {
    cancelAnimationFrame(frame);
    if (active) {
      active.style.removeProperty('--sheen-x');
      active.style.removeProperty('--sheen-y');
      active.removeAttribute('data-sheen');
      active = null;
    }
  }

  function trackPointer(event: PointerEvent) {
    document.body.toggleAttribute('data-mouse', event.pointerType === 'mouse');
  }

  document.addEventListener('pointerover', trackPointer, options);
  document.addEventListener('pointerdown', trackPointer, options);

  function move(event: PointerEvent) {
    const target = event.target;
    if (!media.matches || event.pointerType !== 'mouse' || event.buttons || !(target instanceof Element)) {
      if (active) reset();
      return;
    }

    const tile = target.closest<HTMLElement>(INTERACTIVE_SELECTOR);
    if (tile !== active) reset();
    if (!tile || tile.hasAttribute('disabled') || tile.getAttribute('aria-disabled') === 'true') {
      return;
    }

    active = tile;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (active !== tile) return;
      const rect = tile.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const fx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      const fy = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
      tile.style.setProperty('--sheen-x', `${Math.round(fx * 100)}%`);
      tile.style.setProperty('--sheen-y', `${Math.round(fy * 100)}%`);
      tile.setAttribute('data-sheen', 'true');
    });
  }

  document.addEventListener('pointermove', move, options);
  for (const type of ['pointerdown', 'pointercancel', 'dragstart']) {
    document.addEventListener(type, reset, options);
  }
  document.documentElement.addEventListener('pointerleave', reset, options);
  window.addEventListener('blur', reset, options);
  media.addEventListener('change', reset, options);

  return () => {
    controller.abort();
    document.body.removeAttribute('data-mouse');
    reset();
  };
}
