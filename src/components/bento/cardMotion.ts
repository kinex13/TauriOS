const cards = '.bento-card, .bento-card-emerald';
const editing = 'input, textarea, select, [contenteditable]:not([contenteditable=false]), [data-soft-select]';

export function installCardMotion() {
  const media = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let active: HTMLElement | null = null;
  let frame = 0;

  function reset() {
    cancelAnimationFrame(frame);
    active?.style.removeProperty('--card-tilt');
    active?.style.removeProperty('--card-glow-x');
    active?.style.removeProperty('--card-glow-y');
    active?.removeAttribute('data-tilting');
    active = null;
  }

  function trackPointer(event: PointerEvent) {
    document.body.toggleAttribute('data-mouse', event.pointerType === 'mouse');
  }

  document.addEventListener('pointerover', trackPointer, options);
  document.addEventListener('pointerdown', trackPointer, options);

  function move(event: PointerEvent) {
    const target = event.target;
    if (!media.matches || event.pointerType !== 'mouse' || event.buttons || !(target instanceof Element))
      return reset();
    const card = target.closest<HTMLElement>(cards);
    if (card !== active) reset();
    if (
      !card ||
      card.hasAttribute('data-static-card') ||
      target.closest(editing) ||
      card.querySelector(':is(' + editing + '):focus, [aria-expanded=true], [aria-grabbed=true]')
    )
      return reset();

    active = card;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const rect = card.getBoundingClientRect();
      const fx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      const fy = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
      const x = 4 * fx - 2;
      const y = 4 * fy - 2;
      card.style.setProperty('--card-tilt', `rotateX(${-y}deg) rotateY(${x}deg)`);
      card.style.setProperty('--card-glow-x', `${Math.round(fx * 100)}%`);
      card.style.setProperty('--card-glow-y', `${Math.round(fy * 100)}%`);
      card.toggleAttribute('data-tilting', true);
    });
  }

  document.addEventListener('pointermove', move, options);
  for (const type of ['pointerdown', 'pointercancel', 'dragstart', 'focusin', 'scroll'])
    document.addEventListener(type, reset, options);
  document.documentElement.addEventListener('pointerleave', reset, options);
  window.addEventListener('blur', reset, options);
  media.addEventListener('change', reset, options);
  return () => {
    controller.abort();
    document.body.removeAttribute('data-mouse');
    reset();
  };
}
