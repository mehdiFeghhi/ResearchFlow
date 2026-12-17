# ResearchFlow — M2-3 Unified Design System & Day/Night Experience Brief

**Milestone:** M2-3 — Unified Design System & Day/Night Experience (roadmap **M2-C0** product-wide visual consistency integration)
**Date:** 2026-12-17
**Starting commit:** `e603c14200f44a30271190e0b75cb553404bc64c`
**Authoritative design contract:** [`M2-VISUAL-DESIGN-CONTRACT.md`](./M2-VISUAL-DESIGN-CONTRACT.md)
**Visual QA workflow:** [`M2-VISUAL-QA-WORKFLOW.md`](./M2-VISUAL-QA-WORKFLOW.md)
**Prior visual reports:** [`M2-1 Galaxy`](../reports/m2-visual-qa/M2-1-GALAXY-REDESIGN-REPORT.md),
[`M2-2 Journey`](../reports/m2-visual-qa/M2-2-JOURNEY-REDESIGN-REPORT.md),
[`M2-AUTH`](../reports/auth-visual-qa/AUTH-EXPERIENCE-REDESIGN-REPORT.md)
**Scope:** One centralized semantic design system with Light, Dark and System appearance modes across the entire product.
**Non-goals:** No Galaxy/Journey metaphor redesign, no authentication architecture/session change, no domain-model/schema
change except the minimal persisted appearance preference column, no navigation change, no new dependency.

## 1. Audit of the existing implementation

### 1.1 Existing shared primitives

- **Tailwind tokens:** `apps/web/tailwind.config.ts` defines one static dark palette (`canvas`, `surface`, `raised`,
  `raised-hover`, `shimmer`, `border`, `control`, `ink`, `muted`, `accent`, `accent-strong`, `accent-soft`, `lapis`,
  `lapis-soft`, `ivory`, `danger*`, `success*`, `warning*`), radius scale, shadow roles (`card`, `raised`, `overlay`,
  `focus`) and two background images. Colors are raw hex values, so they cannot respond to an appearance change.
- **Global CSS:** `apps/web/app/globals.css` defines `:root { color-scheme: dark; }`, `--rf-*` hex variables, body
  background gradients, an atmospheric lattice, selection/focus/scrollbars, a dark compatibility layer mapping raw
  `bg-white`/`text-amber-*`/etc. to tokens, `.rf-prose`, `.rf-glass`, `.rf-grid-floor`, skeleton shimmer, native control
  grounding, and large hardcoded dark sections for Galaxy, Authentication and Journey.
- **Shared components:** 158 components and 89 route files consume the Tailwind semantic tokens for the conventional
  workstation; shell/navigation (`components/shell/*`), cards, forms, tables, dialogs, toasts, PDF chrome, Library,
  Agent, tasks, reports and settings all rely on those tokens (plus a compatibility layer for legacy raw utilities).
- **Visualization-specific systems:** Galaxy (`components/galaxy/*`) has its own Three.js sky/star/light/paper palette
  and SVG fallback/portal/motif colors. Journey (`components/journey/*`) has its own carpet palettes, Three.js
  materials/node colors/thread shader and SVG fallback. Authentication (`components/auth/persian-threshold.tsx` plus
  the `.rf-auth-*` CSS block) has a fully hardcoded night tilework palette.

### 1.2 Existing theme architecture

- **None.** There is no theme provider, no `data-theme` attribute, no `prefers-color-scheme` handling, no appearance
  control, and no user theme preference. `color-scheme` is always `dark`.
- Locale has an analogous architecture worth reusing: browser cookie (`NEXT_LOCALE`) + persisted account field
  (`User.preferredLocale`) + login/profile synchronization + a Settings → General radio group. Appearance should follow
  the same established pattern.

### 1.3 Hardcoded visual values requiring migration

| Area | Location | Issue |
| --- | --- | --- |
| Global ground/chrome | `app/globals.css` | Body gradients, lattice, glass, prose, compatibility classes and native controls are hardcoded for dark. |
| Shell/admin surfaces | `shell-frame.tsx`, `admin/layout.tsx`, `today/page.tsx`, `researchers-view.tsx` | Raw `bg-[#08101c]`, gradient hexes, `text-[#04121a]`, tooltip `bg-ink text-white`, divider `#cfd7e3`. |
| Accent/warning contrast text | ~25 components | Raw `text-[#04121a]` on accent and `text-[#1a1204]` on warning; these must become semantic contrast tokens. |
| Legacy raw utilities | compatibility layer + a few components | `bg-white`, `bg-white/95`, `hover:bg-white/5`, `border-white`, `fill-white`, `bg-black/20`, raw status palette utilities. |
| Galaxy | `galaxy-environment.ts`, `galaxy-canvas.tsx`, `galaxy-paper.ts`, `galaxy-fallback.tsx`, `galaxy-portal.tsx`, `galaxy-explorer.tsx`, `galaxy-motif.tsx`, panels | Hardcoded dark sky/fog/lights/star colors, dark label/glyph plates, dark panel hexes and SVG fallback gradients. |
| Journey | `journey-universe.ts`, `journey-atlas.tsx`, `journey-fallback.tsx`, `journey-experience.tsx`, `journey-views.tsx`, `journey-concept-studio.tsx`, `.rf-journey-*` CSS | Hardcoded dark carpet palettes, node/status colors, thread underlay, selection glow, CSS shell surfaces, SVG fallback colors. |
| Authentication | `persian-threshold.tsx`, `.rf-auth-*` CSS | Hardcoded night tilework, stone, panel, input, alert and submit colors. |
| SVG/fallbacks | Galaxy portal/fallback/motif, Journey fallback/views, topic graph | Inline fills/strokes hardcoded to dark theme; SVG must respond to appearance changes. |

### 1.4 Persistence and hydration gaps

- No user-level appearance field exists. `User.preferredLocale` is the only persisted visual preference; there is no
  generic JSON preferences column. A minimal additive `User.preferredTheme String?` column is therefore justified and
  will be added through the established Prisma migration process (no new preference model).
- Without an early initialization script, setting the theme only in a client effect would flash the dark theme before
  hydration. The root server layout will read the appearance cookie and emit `data-theme` on `<html>`; a nonce-bearing
  inline script in `<head>` resolves System mode from `prefers-color-scheme` before first paint.
- Hydration must remain stable: the provider receives the server preference and a deterministic server-resolved theme,
  then synchronizes to the real OS preference after mount. CSS variables already applied by the head script keep the
  first paint correct.

### 1.5 Existing visual identities that must be preserved

- **Night Mode:** the existing deep lapis/navy scholarly workstation, Galaxy classical-paper celestial atlas, Journey
  living Persian carpet and authentication tilework threshold are the baseline. Refine them, do not redesign metaphors.
- **Day Mode:** a first-class Persianate daylight environment: warm ivory/parchment ground, pale limestone surfaces,
  deeper turquoise glazing, lapis ink, muted antique gold, soft jade, restrained terracotta; subtle geometric
  ornamentation; clear borders and controlled shadows instead of dark-surface glow.
- **Immersive surfaces:** Galaxy remains a classical folio/atlas (daylit vellum sky and ink/lapis/gold celestial
  cartography in Light; deep atlas sky in Dark). Journey remains a living Persian carpet (daylit garden/ivory carpet
  with turquoise/lapis/gold ornament in Light; deep lapis carpet in Dark), not a flat pale diagram.
- **Non-color semantics:** Journey path ownership colors/stitches, shared-resource ports, node family shapes, status
  seals/labels; Galaxy relationship color + dash + glyph + legend; all remain unchanged and readable in both themes.

## 2. Theme architecture

### 2.1 State model

- `ThemePreference = "system" | "light" | "dark"` — the user's persisted choice.
- `ResolvedTheme = "light" | "dark"` — the active visual environment.
- `resolveTheme(preference, systemPrefersLight)`: explicit `light`/`dark` wins; `system` resolves from
  `matchMedia("(prefers-color-scheme: light)")`.
- `ThemeProvider` exposes `preference`, `resolvedTheme`, `setPreference`. It listens to OS `change` events only while
  preference is `system`; explicit choices are never overridden. Changing theme updates `<html data-theme>`,
  `color-scheme`, the `theme-color` meta, cookie and persisted profile without reload or refetch.

### 2.2 Persistence and synchronization

- **Cookie:** `RF_THEME` (`light|dark|system`, 1-year, `SameSite=Lax`, non-httpOnly so the client can update it) is the
  local source for server-side initial paint and early head script.
- **Account:** additive `User.preferredTheme String?` (`null` = System) included in `getProfileOverview`/`updateProfile`,
  `/api/profile` PATCH validation and login/verification cookie synchronization. The existing profile/settings API is
  extended; no duplicate preference model is created.
- **Settings UI:** one authoritative control in **Settings → General** (Appearance: Light / Dark / System) beside
  Interface language. It uses the shared `ThemeProvider`, writes the cookie, PATCHes `/api/profile`, and shows the
  currently resolved theme when System is active. No competing per-surface theme selectors are added.
- **Unauthenticated pages:** login/signup/forgot/reset/verify use the cookie + early script; changing appearance there
  updates the local cookie and the profile PATCH is ignored if unauthenticated.
- **Default:** System for users without a saved choice.

### 2.3 Initialization / anti-flash

- Root layout reads `RF_THEME`, normalizes it, renders `<html data-theme={initialResolved}
  data-theme-preference={preference} suppressHydrationWarning>` and a nonce-bearing inline script in `<head>` that
  resolves System via `matchMedia` before first paint and sets `data-theme`, `color-scheme` and `theme-color`.
- `ThemeProvider` initializes with the same server values to avoid hydration mismatch, then synchronizes to the real OS
  preference in an effect. CSS variables make the first paint correct even before the provider effect runs.

## 3. Semantic token architecture

Tailwind colors become CSS-variable channel tokens (`rgb(var(--rf-*) / <alpha-value>)`) so every existing semantic
utility (`bg-surface/70`, `text-ink`, `border-accent/40`, etc.) responds to `data-theme` without per-component theme
logic. Raw hex values live only in the two theme token blocks in `globals.css` (plus well-defined visualization theme
adapters for Three.js/SVG).

### 3.1 Token groups

- **Surfaces:** `canvas`, `sunken`, `surface`, `raised`, `raised-hover`, `overlay`, `shimmer`, `inverse`.
- **Text:** `ink`, `heading`, `muted`, `meta`, `disabled`, `inverse-ink`, `link`, `ivory`.
- **Borders:** `border`, `divider`, `border-strong`, `control`, `focus`, `selected`.
- **Accent/brand:** `accent`, `accent-strong`, `accent-soft`, `accent-contrast`, `lapis`, `lapis-soft`, `jade`,
  `terracotta`, `gold`, `gold-bright`, `parchment`, `aged-leaf`, `ink-brown`, `cloth`.
- **Status:** `success`, `success-deep`, `success-surface`, `success-border`, `success-contrast`, `warning`,
  `warning-surface`, `warning-border`, `warning-contrast`, `danger`, `danger-deep`, `danger-surface`,
  `danger-border`, `danger-contrast`.
- **Interaction/elevation:** hover uses `raised-hover`/`surface`; focus uses `focus` (accent); selected uses
  `selected`/`accent-soft`; disabled uses `disabled` + opacity; scrim uses `scrim`; shadows are theme-specific CSS
  variables (`--rf-shadow-card`, `--rf-shadow-raised`, `--rf-shadow-overlay`, `--rf-shadow-focus`).
- **Path ownership:** canonical `PATH_COLORS` stay unchanged for model/tests; light theme adds deeper hue-matched
  `PATH_COLORS_LIGHT` + `--rf-path-*` CSS variables so ownership stays distinguishable on parchment surfaces while
  color still encodes ownership only and stitch patterns remain the non-color cue.
- **Typography:** existing Inter/Vazirmatn/Tahoma/CJK stack and serif stack unchanged; no external fonts. Light theme
  keeps the same scale/weights; headings use ink/heading tokens, metadata uses muted/meta tokens.
- **RTL/locales:** all new labels go to all six catalogs with key parity; logical properties and existing RTL rules
  remain; no letter-spacing on Persian/Arabic headings.

### 3.2 Night Mode refinement

- Keep deep lapis/navy ground (`#070c15` canvas, `#0c1524` surface, `#101b2e` raised), warm ivory ink, turquoise/lapis
  illumination, gold scholarly material, controlled glass/elevation and existing Galaxy/Journey/auth identities.
- Fix status contrast semantics (`success-contrast`, `warning-contrast`, `danger-contrast`, `accent-contrast`) so
  filled status/accent buttons consistently use accessible text colors.

### 3.3 Day Mode art direction

- Ground: warm ivory/parchment (`#f2ecdf` canvas), pale limestone/surface (`#ede5d3`), raised ivory paper
  (`#fbf7ed`), floating `#fffcf5`, subtle borders (`#d8cdb7`), strong control borders (`#7d6c51`).
- Type: deep slate/ink (`#1f2a33`), heading `#18222b`, secondary `#556270`, metadata `#5d6b78`.
- Accent: deep glazed turquoise `#0f766e` (with near-white contrast text), lapis `#1f5f9e`, jade `#2f7d5c`, muted
  antique gold `#9a7738`, restrained terracotta `#a34d55`.
- Status: deep green `#166534` on pale jade surface, amber-brown `#92400e` on pale sand surface, deep rose `#b4233c`
  on pale rose surface, each with matching border/surface and contrast text.
- Atmosphere: soft daylight radial washes (turquoise/lapis/gold at low alpha), a delicate gold/lapis girih-like lattice
  at low opacity, subtle paper-like elevation shadows, no neon/glow dominance, no pure-white flatness.
- Ornament: restrained gold hairline rules, Journey/Galaxy/auth keep their full craft vocabulary; conventional
  workstation surfaces use only subtle borders/section markers.

## 4. Visualization theme integration

### 4.1 Galaxy

- New `galaxy-theme.ts` adapter defines Night/Day visualization palettes: sky plate gradient/washes/cartography,
  fog/clear color, star layer colors/opacity/blending, lighting colors/intensities, exposure, label/glyph plate colors,
  vignette and theme-specific relationship colors (same eight hues/dash/glyph/label semantics, deeper in Day Mode).
- `galaxy-canvas.tsx` applies theme changes in place: updates renderer clear color/exposure, fog, sky texture, star
  layers, lights, glyph sprites, edge materials, arrows, label plates/textures and selection frames without disposing
  the renderer/controls or resetting camera position, focal/selected paper, hover state or camera history.
- `galaxy-fallback.tsx`, `galaxy-portal.tsx`, `galaxy-motif.tsx` and Galaxy chrome consume the theme palette / semantic
  tokens so a Day shell never contains a Night fallback or vice versa.

### 4.2 Research Journey

- `journey-theme.ts` defines Night/Day palettes for the three art directions (Tabriz/Isfahan/Kashan), node/status/
  family/selection colors, thread underlay, and theme path-ownership colors.
- `journey-universe.ts` builds the carpet environment from the active theme palette: Day Mode uses a luminous
  parchment/limestone woven field, deep turquoise/lapis medallion and border, muted gold cartouches, glazed muqarnas
  crown and warm daylight lighting; it keeps woven relief, border hierarchy, medallion, ornaments and depth rather than
  becoming a flat diagram.
- `journey-atlas.tsx` rebuilds the environment group and data layer in place on theme change while preserving the
  renderer, camera pose, selection, focused path, layout/filter state and context-loss recovery. Selection visuals
  switch blending/colors for light backgrounds; thread rendering uses theme ownership colors over a dark cloth
  underlay.
- `journey-fallback.tsx`, `journey-views.tsx`, `journey-experience.tsx` and Journey CSS consume theme tokens/palette;
  path swatches keep ownership color + stitch pattern + owner/status text in both themes.

### 4.3 Authentication

- `persian-threshold.tsx` renders from a Night/Day threshold palette (same architecture/geometry/motion): Day Mode
  becomes a sunlit limestone threshold with turquoise/lapis glazed tilework, gold illumination and ink detail; Night
  keeps the deep glazed threshold. `.rf-auth-*` CSS variables are theme-aware (panel, inputs, labels, links, alerts,
  submit, brand lockup, ambient glows). Auth behavior/security/accessibility are untouched.

### 4.4 SVG, canvas and fallbacks

- Theme-dependent SVG fills/strokes in Galaxy/Journey/auth use theme palette values or CSS variables/classes; decorative
  SVGs remain `aria-hidden`; RTL mirroring and ownership/status semantics are preserved. 2D fallbacks use the same
  resolved theme as their surrounding shell.

## 5. Product-wide migration plan

1. **Foundation:** Tailwind CSS-variable tokens, dark/light token blocks, globals CSS (body/atmosphere, glass, prose,
   controls, compatibility layer), shadows, path vars, component theme provider, root layout init script.
2. **Preference/persistence:** Prisma migration + profile/login/verify routes + Settings → General appearance control +
   six-locale copy.
3. **Shared components:** replace raw contrast/background utilities with semantic tokens; theme-aware status/accent
   buttons, dialogs, forms, navigation, tables, alerts, loading/empty/error states. Existing workflows unchanged.
4. **Shell & workspace surfaces:** sidebar/header/command palette/inspector, Today overview, Library, tasks, projects,
   reports, activity, websites, settings, admin, document viewer chrome, Agent. PDF source pages keep their own
   rendered appearance; surrounding viewer chrome follows the theme.
5. **Authentication:** palette + CSS theme blocks, preserving architecture and motion.
6. **Galaxy:** adapter + in-place scene updates + fallback/portal/chrome tokens.
7. **Journey:** palette + in-place environment/data updates + fallback/views/shell tokens.
8. **Accessibility/localization/RTL:** axe scans independently in Light and Dark; keyboard/focus/reduced-motion;
   six-locale parity; RTL captures.
9. **Tests & visual QA:** theme state/persistence/init tests, component theme tests, visualization theme tests,
   product-wide regression, production build, M2-3 candidate captures in both themes + manifest + theme comparison +
   axe results + performance/lifecycle measurements.

## 6. Acceptance criteria (M2-3)

- Light, Dark and System modes work correctly; System follows OS changes; explicit choices stay stable.
- Preference persists locally (cookie, no flash) and at user level (`preferredTheme` via existing profile API) across
  login/device; Settings → General is the single accessible control; all labels localized in six languages.
- Light Mode is an art-directed Persianate daylight environment; Night Mode retains and refines the existing identity;
  both share one semantic token system, typography, geometry and interaction grammar.
- Galaxy, Journey and Authentication preserve their metaphors and respond coherently to theme changes; Three.js scenes
  update without resetting camera/selection/focus state; SVG fallbacks and 2D views match the active theme.
- Shared components, shell, workspace, Library, Document viewer chrome, Agent, tasks, reports, settings and admin all
  render correctly in both themes with no horizontal overflow.
- Accessibility validated independently in both themes (contrast, non-text contrast, focus, keyboard, status
  distinguishability, reduced motion, forced-colors where supported); axe scans recorded with any remaining
  limitations documented honestly.
- Relevant unit/component/browser regression tests and production build pass; historical evidence unchanged; candidate
  visual QA evidence (Light/Dark pairs, manifest, theme comparison, axe, performance) captured and reviewed.
- PR merged only after all required checks pass; final remote `main` and clean worktree verified; unrelated worktrees
  and user files preserved.
