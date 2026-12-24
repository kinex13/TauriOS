---
description: TauriOS UI Overhaul 2.0 design system guardrails for CSS tokens, Soft Glass surfaces, typography, motion, and controls.
globs:
  - src/**/*.css
  - src/**/*.ts
  - src/**/*.tsx
---

# TauriOS UI Design System Guardrails

Follow these invariants on all UI changes under `src/`. Full token tables, `data-tone` mappings, and worker file boundaries live in [docs/UI-OVERHAUL-2.0-CONTRACT.md](../../docs/UI-OVERHAUL-2.0-CONTRACT.md).

## Calm Soft Glass & Presets
- Keep the `Bloom` backdrop preset and per-section rainbow card color overrides removed; never restore them.
- Render cards with calm, unified macOS Soft Glass across Light and Dark modes and active presets (`solid`, `ocean`, `sage`, `aurora`, `dusk`, `sunset`, `mist`, `night`, `custom`).
- Reserve semantic accent tokens (`--accent`, `--accent-ink`, `--danger`, `--warn`, `--info`) and `data-tone` strictly for KPI/status indicators, icons, badges, progress bars, chart series, and focus/selection rings — never full rainbow card fills.

## Tokens & Radii
- Use semantic tokens (`--canvas`, `--surface`, `--surface-elevated`, `--ink`, `--muted`, `--faint`, `--hairline`, `--accent`, `--accent-ink`, `--danger`, `--warn`, `--info`) with full Light (`:root`) and Dark (`:root.dark`) parity.
- Enforce the radius hierarchy: `20px` outer panels/cards, `12px` controls/inputs/rows, `999px` strictly for segmented controls and pill search inputs.

## Typography & Sharpness
- Use the unified macOS + Cyrillic font stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter Variable", "Inter", system-ui, sans-serif`). Do not introduce `Urbanist` or split `unicode-range` Cyrillic fallbacks.
- Apply `font-variant-numeric: tabular-nums` to all currency values, KPIs, percentages, dates, and numeric columns.
- Keep SVG icons and Recharts charts at crisp 1:1 scale without CSS `scale()` or 3D transforms on text/chart containers.

## Layout, Motion & Controls
- Keep hover transitions layout-stable (color/border/opacity only; no vertical jump or text blur) and avoid nested scroll containers that trap page scroll.
- Disable 3D tilt on static (`data-static-card`) and scrollable cards.
- Never double-nest a glass card or `BentoCard` inside another `BentoCard`; use flat `--surface-elevated` / `--hairline` inset rows instead.
- Never use `!important` on form inputs or DOM sibling selectors (such as `.bento-card-emerald + .bento-card`) for card styling.
- Category selectors must include search and category icons; do not use unadapted plain `<SoftSelect>` for categories.
- Preserve EN/RU/UA (`en`, `ru`, `uk`) localization, local-first SQLite storage, and DPAPI secret storage (`src-tauri/src/secure_store.rs`).
