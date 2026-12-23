---
name: tauri-ui-audit
description: >-
  Repeatable visual and UX audit checklist for TauriOS desktop UI changes.
  Use when verifying UI overhaul PRs, checking Light/Dark and backdrop preset
  parity, auditing contrast, Cyrillic typography, viewport/DPI responsiveness,
  hover/scroll stability, or running the P8 QA matrix.
---

# TauriOS UI Audit Checklist

Run this audit to verify visual quality, UX ergonomics, and design-system compliance against [docs/UI-OVERHAUL-2.0-CONTRACT.md](../../../docs/UI-OVERHAUL-2.0-CONTRACT.md) and `.agents/rules/ui-design-system.md`.

## 1. Pre-flight Build & Automated Checks

Run in Windows PowerShell 5.1 from the repository root:

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run test:ui
```

All four commands must pass with zero console/page errors before visual sign-off.

## 2. Theme & Backdrop Matrix

Inspect every modified screen in **both** Light and Dark modes across the active backdrop presets:

- **Modes**: `Light` (`:root`) and `Dark` (`:root.dark`).
- **Presets**: `Minimal` (`solid`), `Mist` (`mist`), `Sunset` (`sunset`), `Night` (`night`), and default `Warm Dusk` (`dusk`).
- **Regression gate**: Confirm `Bloom` is absent from Settings/backdrop picker and no section uses full-card rainbow background tints.

## 3. Viewport & DPI Scaling Matrix

Verify layout integrity, truncation, and zero horizontal overflow at:

| Viewport | DPI Scales | Key Checks |
| --- | --- | --- |
| `1024×680` | `100%`, `125%`, `150%` | Compact desktop fit, no clipped modals/headers, navigation rail usable |
| `1440×880` | `100%`, `125%`, `150%` | Primary baseline (`tests/ui-smoke.mjs`), balanced Bento grid |
| `1920×1080` | `100%`, `125%` | Max-width / grid proportions stay calm without excessive stretching |

## 4. Typography, Contrast & Sharpness

- **Contrast**: Primary (`--ink`), secondary (`--muted`), and button/input text remain legible over glass surfaces in both Light and Dark modes (WCAG AA target: >= 4.5:1 body, >= 3:1 large text/UI icons).
- **Cyrillic parity**: Switch locales between `en`, `ru`, and `uk`; verify identical font metrics, line-height, and weights (SF Pro / Inter stack, no `Urbanist`, no split `unicode-range` fallback jitter).
- **Tabular numerals**: Verify KPIs, balances, amounts, dates, and table columns use `tabular-nums` and align vertically.
- **1:1 SVG & Recharts**: Confirm chart axes, tooltips, and icons render sharp with zero transform-induced blur.

## 5. Interaction, Scroll & Component Hygiene

- **Hover & focus**: Hovering cards, buttons, and rows produces zero layout shift, zero text blur, and clear focus rings (`--accent` / `--info`).
- **Motion**: Confirm zero 3D tilt on static (`data-static-card`) and scrollable cards.
- **Scroll hygiene**: Confirm no nested scroll containers compete with or trap main viewport scrolling.
- **Card nesting**: Confirm zero double-nested glass cards inside `BentoCard`.
- **Controls**: Confirm form inputs style cleanly without `!important` overrides, and category pickers provide search and icons (not plain unadapted `<SoftSelect>`).

## 6. Navigation & Locale Sweep

Walk all active sections (`overview`, `tasks`, `calendar`, `banking`, `notes`, `analytics`, `settings`) in `en`, `ru`, and `uk`:
- Exactly one active `aria-current="page"` nav button per view.
- No untranslated keys, broken plurals, or overflowing labels/buttons.
- Modals (`SoftModal`) and detail sheets open, scroll, and close cleanly via click and `Escape`.

## 7. Completion Criteria

An audit passes only when:
1. Automated checks (`typecheck`, `build`, `test`, `test:ui`) are green.
2. Every cell in the Theme/Backdrop and Viewport/DPI matrices is checked with zero P0/P1 visual defects.
3. Any remaining polish items are logged with exact file paths, preset/viewport/locale reproduction steps, and screenshots (e.g. `artifacts/ui-check/*.png`).
