# ResearchFlow — Unified Design System

**Status:** Implemented in M2-3 (roadmap **M2-C0**)
**Scope:** Product-wide visual foundation, Light/Dark/System appearance, semantic tokens, shared component guidance and
visualization theme adapters.
**Related:** [`M2-3-DESIGN-SYSTEM-BRIEF.md`](./M2-3-DESIGN-SYSTEM-BRIEF.md),
[`M2-VISUAL-DESIGN-CONTRACT.md`](./M2-VISUAL-DESIGN-CONTRACT.md), [`M2-VISUAL-QA-WORKFLOW.md`](./M2-VISUAL-QA-WORKFLOW.md).

## 1. Product identity: one system, two environments

ResearchFlow is one scholarly research workstation experienced in two art-directed atmospheres:

- **Night Mode** — deep lapis/navy ground, warm ivory type, turquoise/lapis illumination, restrained antique gold and
  the existing Galaxy celestial atlas, Journey living carpet and authentication tilework threshold.
- **Day Mode** — warm ivory/parchment ground, pale limestone surfaces, deep turquoise glazing, lapis ink, muted antique
  gold and soft jade, with subtle daylight atmosphere and geometric ornament.

Both themes share typography, spacing, component geometry, iconography, interaction patterns, semantic color roles,
ownership/status semantics, accessibility rules, responsive behavior and RTL behavior. Only surface materials,
atmosphere, elevation/shadows, border visibility and ambient illumination differ.

## 2. Theme architecture

| Module | Responsibility |
| --- | --- |
| `apps/web/lib/theme.ts` | Framework-free types (`ThemePreference = "system" \| "light" \| "dark"`, `ResolvedTheme = "light" \| "dark"`), normalization, resolution, cookie constants, `THEME_INIT_SCRIPT`. |
| `apps/web/components/theme/theme-provider.tsx` | Client context: separates preference from resolved theme, follows `matchMedia("(prefers-color-scheme: light)")` only while System is selected, updates `<html data-theme>`, `color-scheme` and `theme-color`, writes the `RF_THEME` cookie and PATCHes `/api/profile`. |
| `apps/web/app/layout.tsx` | Reads the `RF_THEME` cookie server-side, stamps `data-theme` / `data-theme-preference` on `<html>` for first paint, emits a nonce-bearing head script that resolves System before paint, and wraps the app in `ThemeProvider`. |
| `apps/web/components/appearance-settings-form.tsx` | Single authoritative accessible radiogroup in **Settings → General** (System / Light / Dark) with localized labels and resolved-theme status. |
| `apps/web/app/globals.css` | Dark (`:root`, `[data-theme="dark"]`) and Light (`[data-theme="light"]`) token definitions, atmosphere, compatibility layer, native controls and surface-specific theme blocks. |
| `apps/web/tailwind.config.ts` | Maps semantic Tailwind colors to `rgb(var(--rf-*) / <alpha-value>)`, theme-aware shadow roles and grid/halo backgrounds. |
| `apps/web/components/galaxy/galaxy-theme.ts` | Galaxy visualization palette adapter (night atlas / daylit vellum atlas). |
| `apps/web/components/journey/journey-theme.ts` | Journey visualization palette adapter (night lapis carpet / daylight garden carpet), node/status/selection theme and light ownership palette. |

### 2.1 State and persistence

1. **Preference** is the user's choice (`system`, `light`, `dark`); **resolved theme** is the active environment
   (`light` or `dark`). System is a preference mode, not a third theme.
2. Explicit Light/Dark is never overridden by OS changes. System updates immediately when `prefers-color-scheme` changes.
3. **Cookie:** `RF_THEME` (1 year, `SameSite=Lax`, non-httpOnly) is the local first-paint mirror read by the root layout.
4. **Account:** `User.preferredTheme String?` (nullable; `null` = System), added by migration
   `20261217090000_m2_3_theme_preference`. It is returned by `getProfileOverview`, validated/updated by
   `updateProfile` and `/api/profile`, and copied to the cookie on login/verification when explicit.
5. **Default:** System for accounts without a saved choice.
6. **Initialization:** the root layout stamps the server theme and a nonce-bearing head script resolves System before
   first paint; `ThemeProvider` starts from the same server values (hydration-safe) and synchronizes to the real OS
   preference after mount. No full reload, data refetch or layout shift occurs on theme change.

### 2.2 Appearance control

One control only: **Settings → General → Appearance**. Options: System (follow device), Light (daylight parchment,
turquoise glazing, lapis ink), Dark (deep lapis night, warm ivory, restrained illumination). It shows the resolved theme
and is localized in all six catalogs (`en`, `zh`, `fa`, `ar`, `fr`, `de`).

## 3. Semantic tokens

Tokens are RGB channel variables in `globals.css`, consumed through Tailwind semantic utilities
(`bg-raised/70`, `text-ink`, `border-border/60`, `text-accent-contrast`, etc.). Raw palette values belong only in the
token blocks and visualization adapters.

### 3.1 Surfaces

| Token | Night | Day | Role |
| --- | --- | --- | --- |
| `canvas` | `#070c15` | `#f2ecdf` | Page ground |
| `sunken` | `#050910` | `#e9e1cf` | Inset / recessed area |
| `surface` | `#0c1524` | `#ede5d3` | Insets inside cards, controls, chips |
| `raised` | `#101b2e` | `#fbf7ed` | Cards, panels, dialogs |
| `raised-hover` | `#16243b` | `#f6efe2` | Hovered row/control |
| `overlay` | `#0a1423` | `#fffcf5` | Floating surface |
| `shimmer` | `#1a2942` | `#e4dac5` | Loading placeholder |
| `inverse` / `inverse-ink` | `#eef4fb` / `#070c15` | `#1f2a33` / `#fffcf5` | Inverse tooltip/chip pair |
| `scrim` | `#02060e` | `#282014` | Modal/overlay backdrop |

### 3.2 Text

| Token | Night | Day | Role |
| --- | --- | --- | --- |
| `ink` | `#eef4fb` | `#1f2a33` | Primary body text |
| `heading` | `#f8fbff` | `#18222b` | Headings |
| `muted` | `#9aabc4` | `#556270` | Secondary / metadata text |
| `meta` | `#9aabc4` | `#556270` | Compact metadata |
| `disabled` | `#6b7a91` | `#8f99a4` | Disabled labels |
| `link` | `#5eead4` | `#0c6b64` | Inline links |
| `ivory` | `#f6f0e2` | `#2a2520` | Primary contrast type / scholarly material role (flips to ink-brown in Day) |

### 3.3 Borders, interaction and elevation

| Token | Night | Day | Role |
| --- | --- | --- | --- |
| `border` | `#24324a` | `#d8cdb7` | Subtle/default separators |
| `divider` | `#1c2940` | `#cfc2a8` | Section dividers |
| `border-strong` | `#3a4d6e` | `#a89779` | Strong outlines |
| `control` | `#617795` | `#7d6c51` | Form-control borders (≥3:1) |
| `focus` | `#5eead4` | `#0c6b64` | 2 px focus outline |
| `selected` | `#1b3350` | `#dcebe7` | Selected row/control background |

Elevation uses theme-specific `--rf-shadow-card`, `--rf-shadow-raised`, `--rf-shadow-overlay`, `--rf-shadow-focus`.
Night uses restrained inner highlights and deep dark shadows; Day uses soft warm shadows, paper-like inset highlights
and border separation.

### 3.4 Brand, materials and status

| Token | Night | Day | Role |
| --- | --- | --- | --- |
| `accent` | `#5eead4` | `#0c6b64` | Turquoise illumination / primary controls |
| `accent-strong` | `#2dd4bf` | `#0a5c56` | Stronger accent / focus support |
| `accent-soft` | `#134e4a` | `#d7ece7` | Accent wash |
| `accent-contrast` | `#04121a` | `#f8fffd` | Text/icons on `accent` |
| `lapis` / `lapis-soft` | `#60a5fa` / `#1e3a8a` | `#1f5f9e` / `#dbe7f5` | Lapis blue identity |
| `jade` | `#6ee7b7` | `#2f7d5c` | Soft jade |
| `terracotta` | `#e8a08c` | `#a34d55` | Restrained rose/terracotta |
| `gold` / `gold-bright` | `#b8955a` / `#e6c98f` | `#9a7738` / `#7a5c28` | Antique gold craft/illumination |
| `parchment` / `aged-leaf` / `ink-brown` / `cloth` | `#e7dcc0` / `#d8c8a4` / `#2a2520` / `#24344a` | `#f4ead2` / `#e7d8b8` / `#3a2f24` / `#3b4a5f` | Scholarly materials |
| `danger` / `surface` / `border` / `contrast` | `#fda4af` / `#3a1220` / `#7f1d3a` / `#04121a` | `#b4233c` / `#fbe6e8` / `#d98a96` / `#fff7f7` | Error/destructive |
| `success` / `surface` / `border` / `contrast` | `#86efac` / `#0b2b1d` / `#166534` / `#04121a` | `#166534` / `#e3f3e8` / `#86c79a` / `#f8fffa` | Success/completed |
| `warning` / `surface` / `border` / `contrast` | `#fcd34d` / `#33240a` / `#78350f` / `#1a1204` | `#92400e` / `#fbf0d4` / `#d9b25e` / `#fffaf0` | Warning/pending |

Status is always paired with text/icon/pattern; color is never the sole signal. `lib/theme-tokens.test.ts` asserts token
set parity and WCAG AA contrast independently in both themes.

### 3.5 Path ownership

Canonical dark ownership colors remain `PATH_COLORS` (indigo `#8ea8ff`, teal `#42d6c8`, rose `#f29bb0`, amber
`#e9bf7e`, violet `#c3a6f5`, cyan `#80d7f0`, olive `#9fd3a8`, slate `#a9b6c9`). Day Mode uses hue-matched deeper tones
(`PATH_COLORS_LIGHT`: `#3b5bdb`, `#0d7a70`, `#b4235a`, `#a55a0a`, `#6d3fc0`, `#0b6f8a`, `#4d7c0f`, `#475569`) and
`--rf-path-*` CSS variables for swatches. Color still encodes researcher/path ownership only; stitch patterns, dashes,
labels and owner names remain the non-color channel.

## 4. Visualization integration

### 4.1 Galaxy

- `galaxy-theme.ts` defines `GALAXY_THEMES.dark` (deep interstellar atlas) and `.light` (daylit vellum atlas with
  warm parchment sky, lapis/gold cartography, deeper ink/lapis/gold relationship colors, normal-blended ink star specks
  and dark ink glyph plaques).
- `galaxy-canvas.tsx` updates the scene in place on theme change: renderer clear color/exposure, fog, sky texture, star
  layers, lights, glyph textures/materials, edge/arrow colors and selection frames. The graph layer rebuilds only its
  materials/labels; renderer, camera position, controls, focal/selected paper, inspector and history are preserved.
- `galaxy-fallback.tsx`, `galaxy-portal.tsx`, `galaxy-motif.tsx`, `galaxy-legend.tsx`, panels and chrome use the same
  palette/semantic tokens.

### 4.2 Research Journey

- `journey-theme.ts` defines Night/Day palettes for Tabriz/Isfahan/Kashan, plus `journeyNodeTheme` (node frames, status
  accents, plinth halos, thread underlay, selection colors/blending) and `journeyPathColor`.
- `journey-universe.ts` builds the carpet from the active palette: Night keeps the deep lapis carpet; Day renders a
  daylight garden carpet with warm parchment/limestone woven field, pale turquoise/cream medallion, deep turquoise/lapis
  ornament, muted gold border cartouches, glazed muqarnas crown, normal-blended atmosphere/dust and warm daylight
  lighting.
- `journey-atlas.tsx` rebuilds only the environment group and data-layer materials in place on theme change; renderer,
  camera pose, selection, focused path, layout/filter state and context-loss recovery are preserved. Selection visuals
  switch from additive glow to normal blending on light backgrounds.
- `journey-fallback.tsx`, `journey-views.tsx`, `journey-experience.tsx`, `journey-concept-studio.tsx` and the
  `.rf-journey-*` CSS blocks consume theme tokens/palette.

### 4.3 Authentication

`persian-threshold.tsx` consumes `--rf-auth-c-*` CSS channel variables for all SVG tilework, stone, glow, vein, gold,
muqarnas and rosette colors; `.rf-auth-*` CSS has Day Mode overrides for the panel, inputs, labels, links, alerts,
submit, brand lockup and ambient glows. The threshold keeps its architecture, geometry, motion, security and
accessibility behavior.

### 4.4 Document and fallback surfaces

PDF source pages remain the external document's own rendered appearance. Viewer chrome, annotation panels, reading
surfaces, reports, code/markdown and agent outputs use semantic tokens. Galaxy and Journey SVG/canvas fallbacks use the
same resolved theme as their surrounding shell.

## 5. Component guidance

- Use semantic Tailwind roles (`bg-canvas`, `bg-surface`, `bg-raised`, `text-ink`, `text-muted`, `border-border`,
  `text-accent-contrast`, `bg-danger text-danger-contrast`, etc.); do not add raw hex/rgba values in components.
- Use `text-accent-contrast` / `text-danger-contrast` / `text-success-contrast` / `text-warning-contrast` for text on
  filled accent/status buttons. `text-white` is only appropriate when paired with an accent/status background through the
  compatibility layer or on a permanently dark material.
- Use logical properties (`ms-*`, `me-*`, `start-*`, `end-*`, `border-s/e`) and existing RTL directional-glyph rules.
- Use theme-aware shadow roles (`shadow-card`, `shadow-raised`, `shadow-overlay`, `shadow-focus`), not raw shadow stacks.
- Focus: global 2 px accent/focus outline with 2 px offset; never remove `:focus-visible` indicators.
- Reduced motion: all ambient/transition motion respects `prefers-reduced-motion: reduce`; theme changes themselves are
  immediate and do not animate the whole page.
- Native controls are grounded globally (`input`, `select`, `textarea`, checkbox/radio accent, date indicator filter).
- Shared dialog/overlay scrims use `bg-scrim/35`; do not use `bg-black/20`.

## 6. Accessibility and verification

- Both themes are validated independently with axe-core (M2-3 harness runs 6 representative states × 2 themes).
- `lib/theme-tokens.test.ts` verifies token parity and contrast ratios; `theme-provider.test.tsx` verifies System
  resolution, OS-change handling, explicit stability, cookie/profile persistence and the appearance control.
- `tests/theme-system.spec.ts` verifies SSR cookie theme, System/OS behavior, persistence/reload/login sync and in-place
  Journey/Galaxy theme updates preserving selection/camera/inspector state.
- Forced-colors fallback keeps focus and panel borders meaningful; reduced motion disables ambient animation.
- Known limits are recorded in the M2-3 report (software-WebGL-only visualization evidence, no manual screen-reader or
  physical touch-device session, no Firefox/WebKit session, visual captures cover EN/FA with six-locale parity automated).
