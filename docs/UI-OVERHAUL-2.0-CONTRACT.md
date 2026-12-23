# TauriOS UI Overhaul 2.0 — Design & Parallel-Work Contract

This contract is the single source of truth for UI Overhaul 2.0 (`P0`–`P8`). All workers MUST stay within their file boundaries and obey the visual, token, and architecture invariants below.

---

## 1. Repository & Branch Baseline

| Location / Ref | Commit | Status | Notes |
| --- | --- | --- | --- |
| `C:/Users/kinex/orca/projects/Home/TauriOS-main` | `dd8d50f` | **Frozen / Do not touch** | Pre-PR #1–#4 checkout; lags behind `origin/main`. Leave untouched pending owner decision. |
| `C:/Users/kinex/orca/projects/Home/TauriOS` (`origin/main`) | `cbcbe51` | Mainline | Includes PR #2 (`integration/tos03-tos05`), PR #3 (`finlo/glass-themes`), PR #4 (`RETRO-01..08`). |
| `kinex13/w6-neon-text-clarity` | `bf29c7e` | **UI Baseline** | Includes `w1`–`w5`, `3f2402d` (sharp card text), and `bf29c7e` (removal of `Bloom` preset and per-section rainbow overrides). |
| Tag `ui-overhaul-2.0-base` | `bf29c7e4121c6e998bead9060e2bd0840dc583ccefcd0849e9e940ffcf5f917a` | **Immutable start point** | All UI Overhaul 2.0 branches derive from this tag. |

---

## 2. Calm Soft Glass Policy (No `Bloom`, No Rainbow Cards)

- **`Bloom` remains removed**: The `Bloom` backdrop preset and per-section rainbow card color overrides (`--balance`, `--income`, `--expense`, etc. tinting full card backgrounds) were removed in `bf29c7e` and **must not be restored** by any worker (`P1`–`P8`).
- **Unified surface language**: Use calm, unified macOS Soft Glass across Light and Dark modes for all active backdrop presets defined in `src/app/backdrop.ts`:
  - `solid` (Minimal), `ocean` (Ocean), `sage` (Sage Mist), `aurora` (Aurora), `dusk` (Warm Dusk), `sunset` (Sunset), `mist` (Mist), `night` (Night), `custom` (Custom).
- **Accent discipline**: Semantic accent tokens (`--accent`, `--accent-ink`, `--danger`, `--warn`, `--info`) are restricted to status/KPI indicators, icons, badges, progress bars, chart series, and focus/selection rings — never full rainbow card fills.
- **QA matrix**: Visual verification (`P8` and `.agents/skills/tauri-ui-audit/SKILL.md`) tests **Light**, **Dark**, **Mist**, **Sunset**, and **Night** (never `Bloom`).

---

## 3. Semantic CSS Tokens

Token values are stored as space-separated RGB channels (`r g b`) so Tailwind and `rgb(var(--token) / alpha)` compose cleanly across Light and Dark themes.

| Canonical Token | Legacy Alias (`src/styles/tokens.css`) | Role |
| --- | --- | --- |
| `--canvas` | `--canvas` | Base window/app canvas behind glass layers |
| `--surface` | `--card` | Primary glass/solid card surface |
| `--surface-elevated` | `--inset` | Elevated/inset sub-surface, inputs, popovers, rows |
| `--ink` | `--ink` | Primary text & high-emphasis icons |
| `--muted` | `--muted` | Secondary text, labels, metadata |
| `--faint` | `--faint` | Tertiary hints, placeholders, disabled glyphs |
| `--hairline` | `--line` | `1px` borders, dividers, subtle separators |
| `--accent` | `--accent` | Primary brand/positive highlight (fills, badges, progress) |
| `--accent-ink` | `--accent-ink` | High-contrast text/icon color paired with `--accent` |
| `--danger` | `--danger` | Destructive actions, negative deltas, errors |
| `--warn` | `--warn` | Warnings, due-soon indicators, pending states |
| `--info` | `--info` | Informational badges, links, secondary chart series |

Glass material tokens (`src/styles/materials.css` & `src/app/backdrop.ts`):
- `--soft-glass-border`, `--soft-glass-field`, `--soft-glass-hover`, `--glass-blur`, `--card-alpha`, `--inset-alpha`, `--rail-alpha`, `--rail-blur`.

---

## 4. Semantic `data-tone` Contract

`data-tone` identifies domain semantics on indicators, icon containers, badges, progress bars, and focus rings — **never** full-card rainbow background tints.

| `data-tone` Value | Domain | Allowed Accent Mapping | Card Surface Rule |
| --- | --- | --- | --- |
| `balance` | Net worth / balances | `--accent` / `--accent-ink` | Unified calm `--surface` |
| `income` | Inflows / positive delta | `--accent` / `--accent-ink` | Unified calm `--surface` |
| `expense` | Outflows / budget spend | `--danger` | Unified calm `--surface` |
| `tasks` | Tasks / schedule | `--info` or `--warn` (due) | Unified calm `--surface` |
| `notes` | Notes / knowledge | `--muted` / `--accent-ink` | Unified calm `--surface` |
| `analytics` | Charts / insights | `--info` / `--accent` / `--warn` | Unified calm `--surface` |
| `settings` | System / preferences | `--muted` / `--ink` | Unified calm `--surface` |

---

## 5. Radius Hierarchy

| Tier | Value | Applies To |
| --- | --- | --- |
| Outer panels | `20px` | `BentoCard`, primary workspace panels, sidebars, sheets |
| Controls & rows | `12px` | Inputs, buttons, selects, list rows, table rows, badges/chips, inset blocks |
| Pill | `999px` | **Only** segmented controls and pill search bars |

*(Modal dialogs `[role="dialog"][aria-modal="true"]` may use `20px`–`24px` to frame outer panels cleanly without exceeding visual weight.)*

---

## 6. Typography & Numeric Clarity

- **Unified macOS + Cyrillic stack**:
  ```css
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter Variable", "Inter", system-ui, sans-serif;
  ```
- **Removals (P1)**: Remove `@fontsource-variable/urbanist` and remove split `unicode-range` Cyrillic fallback (`Manrope Cyrillic` in `src/styles/fonts.css`) so Latin and Cyrillic share identical metrics, weight ramp, and baseline.
- **Tabular numerals**: Apply `font-variant-numeric: tabular-nums` to all KPIs, balances, transaction amounts, percentages, dates, and table columns.
- **1:1 crisp rendering**: Keep SVG icons and Recharts charts at integer/1:1 scale; avoid CSS `scale()` or 3D transforms on containers holding text or charts.

---

## 7. Hard CSS & UX Guardrails

1. **No `!important` on form fields**: Fix selector specificity via cascade layers (`@layer base/components`) instead of `!important` on `<input>`, `<textarea>`, or `<select>`.
2. **No DOM sibling selectors**: Never style cards by DOM adjacency (e.g. `.bento-card-emerald + .bento-card`). Use explicit props or `data-*` attributes.
3. **No 3D tilt on static or scrollable cards**: Disable perspective/tilt transforms (`cardMotion.ts`) on `data-static-card` and any scrollable container. Hover feedback must not shift layout or blur text.
4. **No double-nested glass cards**: Never place a `BentoCard` or `.glass-card` inside another `BentoCard`. Use flat `--surface-elevated` / `--hairline` inset rows inside cards.
5. **Category pickers**: Category selection controls must provide search and category icons; do not use unadapted plain `<SoftSelect>` for category picking.
6. **Light & Dark parity**: Every new or updated surface, border, chart, and focus ring must be verified in both `:root` (Light) and `:root.dark` (Dark).

---

## 8. Navigation, Locales & Local-First Invariants

- **Navigation sections**: `overview`, `tasks`, `calendar`, `banking`, `notes`, `analytics`, `settings`.
  - *Current state at `bf29c7e`*: `src/app/navigation.ts` defines 6 sections (`overview | tasks | banking | notes | analytics | settings`); `src/features/calendar/CalendarPage.tsx` already exists in the tree. When integrating `calendar` into `NavSection`, preserve keyboard shortcuts and `aria-current="page"` uniqueness.
- **Locales**: Full parity across `en` (EN), `ru` (RU), and `uk` (UA) in `src/app/i18n.ts` and `src/app/navigation.ts`.
- **Local-first & security invariants** (non-negotiable):
  - SQLite remains the primary store (`src/db/client.ts`, `src/db/migrations/001..005`).
  - Offline attachments remain cached in `app_data_dir/attachments/` and synced to `TauriOS/{sync,backups,attachments}` in Google Drive (`src/services/sync/`).
  - Secrets (OAuth tokens, bank tokens, Drive AES-256-GCM key) stay strictly in the Rust DPAPI vault (`src-tauri/src/secure_store.rs`), never in plaintext `localStorage`.

---

## 9. Parallel Worker File Ownership (`P0`–`P8`)

To prevent merge conflicts, each phase owns a disjoint slice of the repository:

| Phase | Scope | Owned Paths |
| --- | --- | --- |
| **P0** | Branch baseline, design contract, `.agents` guardrails | `docs/UI-OVERHAUL-2.0-CONTRACT.md`, `.agents/rules/ui-design-system.md`, `.agents/skills/tauri-ui-audit/SKILL.md` |
| **P1** | Design tokens, unified SF Pro/Inter typography, radii, materials cleanup | `src/styles/**`, `src/index.css`, `src/app/backdrop.ts`, `tailwind.config.js`, `package.json` (font deps only) |
| **P2** | Shared primitives (`BentoCard`, `SoftSelect`, `SoftModal`, `ToastHost`, `cardMotion`, charts) | `src/components/bento/**`, `src/components/ui/**`, `src/components/SpendingCategoryWidget.*` |
| **P3** | App shell, `NavigationRail`, `Layout`, `GlobalSearch`, `RemindersPopover`, `calendar` nav wiring | `src/app/Layout.tsx`, `src/app/App.tsx`, `src/app/navigation.ts`, `src/app/components/**`, `src/components/layout/**` |
| **P4** | Overview & Analytics screens | `src/features/overview/**`, `src/features/analytics/**` |
| **P5** | Finance / Banking & Category picker flows | `src/features/finance/**` |
| **P6** | Tasks, Calendar, Notes & Settings screens | `src/features/journal/**`, `src/features/calendar/**`, `src/features/notes/**`, `src/features/settings/**` |
| **P7** | i18n sweep (EN/RU/UA) & cross-screen polish | `src/app/i18n.ts` (additive/alignment edits coordinated after P3–P6) |
| **P8** | Visual & UX QA matrix (`Light`, `Dark`, `Mist`, `Sunset`, `Night`) | `tests/ui-smoke.mjs`, `tests/visual.mjs`, `tests/baselines/**`, `scripts/ui.mjs` |

> **Shared-file rule**: Do not edit files outside your phase's owned paths without coordinator approval. Never touch `src-tauri/src/secure_store.rs` or `src/db/migrations/**` during UI overhaul tasks.
