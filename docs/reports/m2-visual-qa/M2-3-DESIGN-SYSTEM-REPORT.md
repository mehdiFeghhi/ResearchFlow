# ResearchFlow — M2-3 Unified Design System & Day/Night Experience Report

**Milestone:** M2-3 — Unified Design System & Day/Night Experience (roadmap **M2-C0** product-wide visual consistency integration)
**Date:** 2026-12-17
**Starting commit:** `e603c14200f44a30271190e0b75cb553404bc64c`
**Implementation commit / candidate capture commit:** `e445cf188f27499208481f0b187d4cab910d2ecd`
**Branch:** `feat/m2-3-unified-design-system`
**Worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m2-3-design-system`
**Implementation brief:** [`docs/product/M2-3-DESIGN-SYSTEM-BRIEF.md`](../../product/M2-3-DESIGN-SYSTEM-BRIEF.md)
**Architecture / token reference:** [`docs/product/DESIGN-SYSTEM.md`](../../product/DESIGN-SYSTEM.md)
**Candidate evidence:** [`m2-3-candidate/`](./m2-3-candidate/) — 43 PNG captures (20 Light, 20 Dark, 3 System), `manifest.json`,
`theme-comparison.json` (22 MB)

## 1. Executive summary

**Final verdict: PASS WITH DOCUMENTED LIMITATIONS.**

ResearchFlow now has one centralized semantic design system with two complete, art-directed visual environments and a
System preference mode:

- **Night Mode** keeps and refines the existing ResearchFlow identity: deep lapis/navy ground, warm ivory type,
  turquoise/lapis illumination, antique gold, the classical-paper Galaxy celestial atlas, the living Persian Journey
  carpet and the authentication tilework threshold.
- **Day Mode** is a first-class Persianate daylight environment: warm ivory/parchment ground, pale limestone surfaces,
  deep turquoise glazing, lapis ink, muted antique gold, soft jade and restrained terracotta, with subtle daylight
  atmosphere, delicate geometric ornament, soft warm shadows and clear border separation. It is not a color inversion.
- **System Mode** follows the operating system light/dark preference, updates live on OS changes and never overrides an
  explicit Light/Dark choice.

The theme preference is stored locally in the `RF_THEME` cookie for anti-flash first paint (server-rendered
`data-theme` + nonce-bearing head script + hydration-safe provider) and at account level in the additive
`User.preferredTheme` column through the existing profile API. One accessible appearance control lives in
**Settings → General**, localized in all six catalogs.

The migration is product-wide at the token/component layer: every Tailwind semantic role resolves through CSS
variables, and raw dark-only values were removed from shared chrome, forms, dialogs, alerts, tables, status surfaces,
authentication SVG/CSS, Galaxy Three.js/SVG, Journey Three.js/SVG and fallbacks. Galaxy and Journey update in place on
theme changes while preserving camera pose, selection, focused path, inspector content and canvas context.

Validation included 21 new theme/visualization/contrast tests, the full web Vitest suite (228 passed / 54 skipped files;
1,895 passed / 549 skipped tests), 30 browser regression tests (3 new theme-system + existing Journey/Galaxy/auth
suites), production build, a 43-capture Light/Dark/System matrix, 12 axe scans with **0 violations**, 21/21 paired theme
comparisons with measured luminance, measured theme-switch latency (60–91 ms, no reload) and OS-change state
preservation checks.

Remaining limitations are documented in §12: software-WebGL-only visualization evidence (no hardware-GPU FPS claim),
no manual screen-reader/touch/Firefox/WebKit session, representative rather than exhaustive per-page screenshot coverage
(admin/websites/conferences/researchers/topics/activity/profile/settings subpages inherit semantic tokens and existing
tests but were not each individually captured), and document viewer evidence uses the fixture's metadata/preview surface
without a stored PDF (source PDF pages remain intentionally unchanged).

## 2. Theme architecture

| Module | Implementation |
| --- | --- |
| `apps/web/lib/theme.ts` | Framework-free preference/resolution types, normalization, `resolveThemePreference`, `resolveServerTheme`, `THEME_INIT_SCRIPT`, cookie constants, `themeColorFor`. |
| `apps/web/components/theme/theme-provider.tsx` | Client provider separating `preference` from `resolvedTheme`; listens to `prefers-color-scheme` only while System; updates `<html data-theme>`, `data-theme-preference`, `color-scheme`, `theme-color`, cookie and `/api/profile`. |
| `apps/web/app/layout.tsx` | Reads `RF_THEME` server-side, renders deterministic `data-theme`/`data-theme-preference` on `<html>` with `suppressHydrationWarning`, emits a nonce-bearing inline head script resolving System before first paint, and wraps the app in `ThemeProvider`. |
| `apps/web/components/appearance-settings-form.tsx` | Single accessible radiogroup (System / Light / Dark) with icons, localized labels/descriptions and resolved-theme status; immediate update without reload. |
| `apps/web/app/globals.css` | Complete Dark (`:root`, `[data-theme="dark"]`) and Light (`[data-theme="light"]`) token sets, atmosphere, compatibility layer, native controls, surface theme blocks (Galaxy/auth/Journey) and forced-colors fallback. |
| `apps/web/tailwind.config.ts` | Semantic color roles mapped to `rgb(var(--rf-*) / <alpha-value>)`, theme-aware shadows, grid/halo backgrounds. |
| `apps/web/components/galaxy/galaxy-theme.ts` | Night atlas / daylit vellum atlas visualization adapter and theme relationship colors. |
| `apps/web/components/journey/journey-theme.ts` | Night/Day carpet palettes for Tabriz/Isfahan/Kashan, node/status/selection theme, thread underlay and light ownership palette. |

### 2.1 State model

- `ThemePreference = "system" | "light" | "dark"` is the user's persisted choice.
- `ResolvedTheme = "light" | "dark"` is the active visual environment.
- Explicit Light/Dark resolves regardless of OS preference and is never overridden by OS changes. System resolves from
  `matchMedia("(prefers-color-scheme: light)")` and updates immediately when the OS changes.
- System is a preference mode, not a third visual theme.

### 2.2 Persistence and synchronization

- **Local:** `RF_THEME` cookie (`light|dark|system`, 1 year, `SameSite=Lax`, non-httpOnly) is read by the root layout
  and early head script for first paint; `ThemeProvider` updates it on change.
- **Account:** additive migration `20261217090000_m2_3_theme_preference` adds nullable `User.preferredTheme` (`null` =
  System). `getProfileOverview`/`updateProfile`, `/api/profile` PATCH, and login/verification cookie synchronization
  support the field through the existing preference architecture; no duplicate preference model was introduced.
- **Default:** System for users without a saved choice.
- **Unauthenticated pages:** cookie + early script drive appearance; the profile PATCH is ignored if unauthenticated.
- **No reload:** theme changes update CSS variables, provider state, cookie and profile in place; no refetch, remount of
  the route, or layout shift.

### 2.3 Initialization / hydration

- Server HTML carries the cookie preference and a deterministic resolved theme; the nonce-bearing head script resolves
  System from the OS before first paint and updates `theme-color`/`color-scheme`.
- `ThemeProvider` initializes with the same server values (hydration-safe), then synchronizes to the real OS preference
  in an effect. CSS variables make the first paint correct before hydration completes.
- Browser test verifies SSR HTML contains `data-theme="light"`, `data-theme-preference="light"` and the
  `prefers-color-scheme: light` init script when `RF_THEME=light` is sent.

## 3. Design tokens introduced

Full values and usage rules are in [`docs/product/DESIGN-SYSTEM.md`](../../product/DESIGN-SYSTEM.md). Summary:

- **Surfaces:** `canvas`, `sunken`, `surface`, `raised`, `raised-hover`, `overlay`, `shimmer`, `inverse`,
  `inverse-ink`, `scrim`.
- **Text:** `ink`, `heading`, `muted`, `meta`, `disabled`, `link`, `ivory` (flips from warm ivory in Night to
  ink-brown in Day for contrast-on-panel semantics).
- **Borders/interaction:** `border`, `divider`, `border-strong`, `control` (≥3:1), `focus`, `selected`.
- **Brand/material:** `accent`, `accent-strong`, `accent-soft`, `accent-contrast`, `lapis`, `lapis-soft`, `jade`,
  `terracotta`, `gold`, `gold-bright`, `parchment`, `aged-leaf`, `ink-brown`, `cloth`.
- **Status:** `danger`, `danger-deep`, `danger-surface`, `danger-border`, `danger-contrast`; `success*` and `warning*`
  equivalents (each theme has its own text/surface/border/contrast set).
- **Elevation:** theme-specific `--rf-shadow-card`, `--rf-shadow-raised`, `--rf-shadow-overlay`, `--rf-shadow-focus`.
- **Path ownership:** canonical dark `PATH_COLORS` retained; Day uses hue-matched deeper `PATH_COLORS_LIGHT` and
  `--rf-path-*` CSS variables for swatches, while stitch patterns/dashes/labels remain the non-color ownership channel.
- **Typography:** existing Inter/Vazirmatn/Tahoma/CJK sans and Georgia scholarly serif stacks unchanged; no external
  font dependency.

Token parity and WCAG AA contrast are asserted in `apps/web/lib/theme-tokens.test.ts` for both themes independently.

## 4. Product surfaces migrated

| Surface | What changed | Evidence |
| --- | --- | --- |
| Global ground & atmosphere | Body daylight/night gradients, subtle girih-like lattice, selection, scrollbars, focus rings, glass, prose, grid, skeleton, native inputs/selects/checkboxes/date indicators, forced-colors fallback. | Token tests; screenshots across all surfaces |
| Shell / navigation | Canvas/surface semantic chrome, active nav marker with logical RTL shadow, header/search/command button tokens, accent-glow tokens, mobile slide-over. | `workstation-overview-*`, `mobile-navigation-*`, `workstation-rtl-*`, `command-dialog-*` |
| Workspace overview & Today | Hero panel theme-aware (`rf-hero-panel`), metrics/stat surfaces, buttons/links, digest card, activity/timer controls. | `workstation-overview-*`, `workstation-system-*` |
| Settings / appearance | Single Appearance control (System/Light/Dark), localized labels/status; general/profile/password/language forms and nav tokens. | `settings-general-*`; theme-system browser spec |
| Tasks / projects | Shared form, filter, table, progress, status, modal scrim and empty-inspector tokens. | `tasks-*` |
| Library | Search/filters/list/actions/metadata/portal chrome tokens; Day/Night paper metadata hierarchy. | `library-*` |
| Reports / deliverables | Forms, editors, status badges, visibility pills, report/finding cards and reading typography tokens. | `reports-*` |
| Agent | Disabled/deployment notice, language select, console/composer, approvals, artifacts, memory, activity timeline, sources/evidence; added `.bg-background` compatibility. | `agent-*` |
| Document viewer / research content | Paper workspace, preview, PDF chrome/annotations/outline/sidebar, markdown editor, chat bubbles, comments; source PDF pages intentionally unchanged. | `document-viewer-*` |
| Websites, conferences, researchers, topics, activity, profile, admin, remaining settings | Migrated automatically via semantic Tailwind tokens; raw dark hexes removed from admin header, researchers tooltip/chart, topic graph canvas, website browser, activity dialogs, etc. | Shared token migration + existing suites (not each individually screenshot-captured — see limitations) |
| Authentication | Sunlit limestone Day threshold / deep glazed Night threshold; SVG colors via `--rf-auth-c-*` channel variables; panel/inputs/links/alerts/submit/brand theme CSS; architecture/motion/security unchanged. | `auth-signin-*`, `auth-signup-*`, auth E2E 6 passed |
| Galaxy | Night/Day sky, fog, lights, stars, relationship colors, label plates, dark ink glyph plaques, selection frames, portal/legend/panels/fallback. | `galaxy-overview-*`, `galaxy-focused-selected-*`; galaxy-theme tests; 5 Galaxy E2E |
| Research Journey | Night/Day carpet palettes, border/medallion/ornament, muqarnas crown, node/status/selection themes, thread ownership colors/underlay, fallback/views/rail/inspector/studio; error/loading token scope fixed for standalone boundaries. | `journey-overview-*`, `journey-focused-path-*`, `journey-shared-resource-*`, `journey-empty/error-*`, `journey-rtl-*`, `journey-os-switch-*`; Journey E2E 16 passed |
| Shared components | Buttons/links use `accent-contrast`/status contrast tokens; dialogs/overlays use `bg-scrim`; tables/forms/alerts/toasts/empty/loading/error states consume semantic roles; compatibility layer handles legacy `bg-white`/status palette utilities. | Theme component tests; axe scans; screenshots |

### 4.1 Surfaces not individually redesigned

- No surface was left on a separate dark-only token system at the CSS level. However, the following pages inherit the
  semantic migration and existing tests but were **not individually screenshot-captured** in the 43-image matrix:
  admin console pages, websites/website reader, conferences, researchers, topics/hierarchy/graph views, activity
  workspace/timers/reports, profile page, onboarding/invite, bootstrap/forgot/reset/verify auth variants, and individual
  settings subpages (providers, usage, labels, preferences, LLM, embedding, agent, notifications, members). Their
  components use the same semantic tokens and compatibility layer; this is an evidence limitation, not a claim that they
  were visually reviewed one by one.
- PDF source pages keep their own rendered appearance by design; only viewer chrome/panels are themed.
- Galaxy/Journey metaphors, layout algorithms, domain models, APIs, authorization, session/auth behavior and navigation
  architecture were not redesigned.

## 5. Galaxy and Journey theme integration

### 5.1 Galaxy

- **Night:** deep interstellar atlas sky, additive ivory/lapis stars, warm key/cool fill/teal rim lights, pastel
  relationship colors, dark label plates and dark glyph plaques.
- **Day:** daylit vellum atlas sky (warm parchment stops, turquoise/lapis/gold washes, engraved gold/lapis cartography),
  normal-blended ink/lapis/gold star specks, warm daylight lighting, deeper ink/lapis/gold relationship colors with the
  same eight dash/glyph/label semantics, parchment label plates with ink text and dark ink glyph plaques (avoiding
  material-color tinting of light plates into saturated blobs).
- **In-place updates:** theme change updates renderer clear color/exposure, fog, sky texture, star materials, lights,
  glyph textures/materials, edge/arrow colors and frame materials; the graph layer rebuilds its node labels/materials.
  Renderer, controls, camera pose, focal/selected paper, inspector title and canvas survive unchanged.
- **Fallback/portal/legend/panels:** resolve the same theme palette/tokens; no Night fallback inside a Day shell.

### 5.2 Research Journey

- **Night:** preserves the M2-2 deep lapis carpet with warm ivory/gold/turquoise ornament and additive glow.
- **Day:** daylight garden carpet with warm parchment/limestone woven field, pale turquoise/cream medallion, deep
  turquoise/lapis ornament, muted antique-gold main border/cartouches, glazed muqarnas crown, normal-blended
  atmosphere/dust, warm daylight lighting and deeper hue-matched ownership threads over a sepia cloth underlay. Woven
  relief, medallion, border hierarchy, cartouches, crown and depth remain; it is not a flat pale diagram.
- **In-place updates:** theme change rebuilds only the environment group and data-layer materials in place; renderer,
  camera pose, selection, focused path, layout/filter state and context-loss recovery are preserved. Selection visuals
  switch from additive glow to normal blending on light backgrounds.
- **Fallback/2D views/rail/inspector/studio:** themed backgrounds, node plinths, selection rings, ownership swatches and
  text; ownership colors + stitch patterns + labels remain intact.

## 6. Responsive, RTL and localization

- **Desktop 1440×900:** all Light/Dark captures reviewed; stage/rail/inspector/controls maintain hierarchy in both
  themes.
- **Mobile 390×844:** mobile navigation slide-over captured in both themes; no horizontal overflow (43/43 captures
  `scrollWidth <= innerWidth`). Existing Journey mobile spec passed.
- **Tablet:** Journey/Galaxy responsive behavior unchanged from M2-1/M2-2; responsive classes use semantic tokens.
- **RTL:** Persian workstation overview and Journey overview captured in both themes; logical properties and
  `[dir="rtl"]` directional glyph rules preserved; new appearance labels have zero letter-spacing in RTL through
  existing heading/eyebrow rules.
- **Locales:** all new appearance strings added to `en`, `zh`, `fa`, `ar`, `fr`, `de` with key parity
  (`app/messages.test.ts` 13 passed). Visual captures cover EN and FA RTL; other four locales are covered by automated
  key/placeholder parity, not separate screenshots.
- **Fonts:** no external font added; existing script-aware stacks retained.

## 7. Accessibility results

- **axe-core 4.14.1** (WCAG 2 A/AA, 2.1 A/AA, 2.2 AA tags) in both themes independently across six representative states
  (`auth-signin`, `workstation`, `settings`, `galaxy`, `journey`, `journey-fallback`): **12/12 scans, 0 violations**.
- **Token contrast:** `lib/theme-tokens.test.ts` checks 19 text/contrast pairs (≥4.5:1) and control-border contrast
  (≥3:1) independently in Night and Day; all pass. During validation, light accent/surface and gold-bright/surface were
  deepened to meet AA on the settings page.
- **Focus:** global 2 px accent/focus outline with 2 px offset; Journey-specific focus outline; existing
  `focus-visible` controls retained; forced-colors fallback sets system highlight/focus and panel borders.
- **Keyboard:** existing auth keyboard-order spec passed; Journey semantic node list/2D views and Galaxy lists/fallbacks
  remain keyboard operable; appearance control is a native radio group.
- **Non-color semantics:** Journey ownership colors + stitch patterns/dashes + labels; node family shapes + status seals
  + labels; Galaxy relationship color + dash + glyph + legend; status text/icons alongside color.
- **Reduced motion:** theme changes are immediate; auth/Journey/Galaxy reduced-motion behavior preserved; no new ambient
  animation introduced in conventional surfaces.
- **Screen readers / touch / other browsers:** no manual screen-reader session, physical touch-device test, Firefox or
  WebKit run was available; automated axe/keyboard/Chromium checks passed. Documented limitation.

## 8. Performance and lifecycle measurements

Local production build, headless Chromium `159.0.8154.58`, software WebGL (`SwiftShader`), 1440×900, device scale factor
1. **Software-WebGL only; not a hardware-GPU benchmark.**

| Metric | Measured |
| --- | --- |
| Theme switch latency via Settings → General (Light→Dark / Dark→Light) | **91 ms / 60 ms** click → `data-theme` updated; `navigationEntries=1`, `reloaded=false` both directions |
| Journey scene initialization (renderer effect start → first frame) | **332 ms** Night / **422 ms** Day |
| Journey overview draw calls / triangles / geometries / textures | 114 / 174,558 / 106 / 10 in both themes |
| Journey establishing camera / visible nodes | 50° / 154.6 distance / 29 of 29 nodes (100%) in both themes |
| OS preference change while System active | Journey `data-theme` light→dark; camera distance **34.0 → 34.0**; selected label opacity **1 → 1**; context `ok`; Galaxy selected paper ID and inspector title unchanged; canvas visible |
| Auth → Settings profile PATCH | Preference persisted (`preferredTheme` light/dark/null) without route reload |
| WebGL context/state | Existing Journey context-loss/restore and 10-cycle mount/unmount specs passed (22 contexts created/released, 0 leaked) |

Theme switching does not recreate the renderer or reset camera/selection; Journey rebuilds only its environment group
and data layer, Galaxy rebuilds only graph labels/materials while updating environment objects in place. No data refetch
occurs on appearance change.

## 9. Visual QA evidence

Candidate directory: [`docs/reports/m2-visual-qa/m2-3-candidate/`](./m2-3-candidate/) — 43 PNGs (20 Light, 20 Dark,
3 System) + `manifest.json` + `theme-comparison.json`, captured from `e445cf188f27499208481f0b187d4cab910d2ecd` with the
disposable `m2_visual_qa_local` fixture (2 Journeys, 4 paths, 29 resources, 7 shared, 6 families, 5 statuses) and
Chromium 159.

### 9.1 Matrix

- **Auth:** sign-in and sign-up desktop EN Light/Dark (4).
- **Workstation/settings:** overview, command dialog, settings/appearance, tasks, library, reports, Agent, document
  viewer Light/Dark (16).
- **Galaxy:** overview and focused selection Light/Dark (4).
- **Journey:** overview, focused path, shared-resource intersection, empty and error Light/Dark (10).
- **Responsive/RTL:** mobile navigation slide-over EN Light/Dark (2), workstation RTL FA Light/Dark (2), Journey RTL FA
  Light/Dark (2).
- **System:** OS-light and OS-dark resolved workstation captures (2), Journey OS light→dark in-place switch (1).

Manual review confirmed: Day Mode is coherent and complete across conventional, immersive and authentication surfaces;
Night Mode preserves the existing identity; Galaxy reads as a daylit vellum atlas by day and deep atlas by night;
Journey reads as a daylight Persian garden carpet by day and deep lapis carpet by night; forms/dialogs/tables/empty/error
states are legible; no horizontal overflow in any capture (43/43).

### 9.2 Theme comparison

`theme-comparison.json`: **21/21 Light/Dark pairs compared**, 0 dimension mismatches, all pairs changed >99.2% (expected:
intentionally different art-directed environments), and Day mean luminance is higher than Night for every pair:

- Auth sign-in: light 224.34 vs dark 29.95; sign-up 221.17 vs 31.50.
- Workstation 233.21 vs 23.37; command dialog 238.01 vs 16.32; settings 232.26 vs 17.92; tasks 234.88 vs 21.95;
  library 236.85 vs 27.05; reports 234.85 vs 25.55; Agent 233.27 vs 16.46; document viewer 237.37 vs 25.33.
- Galaxy overview 215.15 vs 28.36; focused 213.34 vs 31.89.
- Journey overview 220.61 vs 28.84; focused path 220.04 vs 29.16; shared resource 219.24 vs 29.95; empty 223.77 vs 26.69;
  error 231.68 vs 16.88; RTL 221.50 vs 27.75.
- Mobile navigation 239.32 vs 22.55; workstation RTL 233.91 vs 22.31; System OS pair 233.21 vs 23.37.

No historical M2-0, M2-1, M2-2 or authentication evidence was modified.

## 10. Tests executed and results

| Check | Command | Result |
| --- | --- | --- |
| Workspace typecheck | `corepack pnpm -r lint` | Passed (4 projects) |
| Full web Vitest | `corepack pnpm --filter @paper-viewer/web test` | **228 passed / 54 skipped files; 1,895 passed / 549 skipped tests** |
| Focused theme/visualization/locale tests | `vitest run lib/theme.test.ts lib/theme-tokens.test.ts components/theme components/galaxy/galaxy-theme.test.ts components/journey/journey-theme.test.ts components/journey/journey-fallback.test.tsx components/journey/journey-model.test.ts app/messages.test.ts` | **8 files / 51 tests passed** |
| Browser theme-system spec | `playwright test tests/theme-system.spec.ts --workers=1` | **3 passed** (SSR theme/System OS, appearance persistence/reload/login sync, Journey/Galaxy OS-change state preservation) |
| Journey redesign spec | `playwright test tests/journey-redesign.spec.ts --workers=1` | **8 passed** (includes 10-cycle lifecycle) |
| Journey bounded-read + positioning/report specs | `playwright test tests/journey.spec.ts tests/journey-positioning-report.spec.ts --workers=1` | **8 passed** |
| Galaxy context/return spec | `playwright test tests/galaxy.spec.ts --grep-invert "Visual QA screenshots" --workers=1` | **5 passed** |
| Auth experience spec | `playwright test tests/auth-experience.spec.ts --workers=1` | **6 passed** |
| Combined relevant browser regression run | 6 spec files, `--grep-invert "Visual QA screenshots" --workers=1` | **30 passed** |
| Production build | `DATABASE_URL=… DIRECT_URL=… AUTH_SECRET=… INGEST_API_KEY=… APP_URL=http://127.0.0.1:3100 NEXT_TELEMETRY_DISABLED=1 corepack pnpm --filter @paper-viewer/web build` | Passed |
| M2-3 candidate QA harness | `M2_VISUAL_QA_MILESTONE=M2-3 … tsx scripts/m2-visual-qa.ts` | **43 captures, 12 axe scans 0 violations, 0 overflow, assertions passed** |
| Theme comparison | `… tsx scripts/compare-m2-3-themes.ts docs/reports/m2-visual-qa/m2-3-candidate` | **21/21 pairs compared**, written |

**Skipped/unavailable/manual:** Vitest skipped files/tests are pre-existing DB-gated/unconfigured suites (54 files / 549
tests) covered by PR CI DB-gated jobs. No hardware-GPU, Firefox, WebKit, physical touch-device or manual screen-reader
runs were available. Galaxy's historical visual-screenshot spec was excluded locally to preserve
`docs/reports/galaxy-visual-qa/`.

## 11. Security, permissions and scope invariants

- **Unchanged:** domain models (Paper/Task/Document/Report/Finding/Journey), Workspace-authoritative routing,
  authorization/permissions, authentication/session/cookies/CSRF/rate limits, navigation architecture, dependency
  manifests/lockfile, CI workflows, Galaxy/Journey metaphors and layout algorithms, PDF source content.
- **Additive persistence only:** `User.preferredTheme String?` via migration
  `20261217090000_m2_3_theme_preference`; existing profile API extended with `preferredTheme` validation/cookie sync;
  login/verification copy explicit account theme to the local cookie; no new preference model.
- **New non-component asset:** `apps/web/app/favicon.ico` generated from the existing `icon.svg` to eliminate a browser
  `/favicon.ico` 404 during repeated client navigation (console-clean lifecycle test).
- **No new dependencies, fonts, external requests or duplicate domain models.** All repository artifacts are English;
  user-facing copy added to all six message catalogs.

## 12. Known limitations

1. **Software WebGL only:** visualization performance/init metrics are local headless Chromium SwiftShader results; no
   hardware-GPU FPS or frame-time claim is made. Theme switch latency (60–91 ms) includes Playwright click/poll
   overhead and is not a micro-benchmark.
2. **Manual accessibility/browser coverage:** no human screen-reader, physical touch-device, forced-colors OS session,
   Firefox or WebKit run; automated axe/keyboard/token-contrast checks passed.
3. **Representative visual coverage:** 43 captures cover the required representative surfaces in Light/Dark/System,
   but not every individual page (see §4.1). Remaining pages share the migrated semantic token system and existing
   regression suites.
4. **Locale visual coverage:** screenshots cover English LTR and Persian RTL; Chinese, Arabic, French and German are
   covered by automated key/placeholder parity, not separate theme screenshots.
5. **Document viewer evidence:** fixture has no stored PDF, so the document-viewer capture exercises the paper
   workspace/preview/chrome surface rather than a rendered PDF page; source PDF pages are intentionally not re-themed.
6. **Expected QA console entries:** 8 entries in the candidate manifest are intentional/expected: no-LLM on-demand paper
   analysis 502 (document viewer, per theme), deliberate invalid Journey route error-boundary logs (per theme), and
   disabled-WebGL warnings in the two fallback axe scans. Normal surfaces produced none.
7. **Visual QA nondeterminism:** fixture IDs, transition frames, runtime timestamps and software-WebGL rasterization vary
   between runs as documented in the QA workflow; settled Light/Dark pairs are compared.
8. **Long-session ergonomics:** contrast and density were validated with token ratios, axe and manual screenshot review;
   no formal multi-hour researcher fatigue study was performed.

## 13. Acceptance criteria matrix

| Criterion | Verdict | Evidence |
| --- | --- | --- |
| Light, Dark, System modes work | **PASS** | Provider/theme tests; 43 captures; theme-system E2E; 12 axe scans |
| Preference persisted via existing user-preference architecture | **PASS** | `RF_THEME` cookie + `User.preferredTheme` migration/profile API/login sync; browser spec verifies DB/cookie/reload/login |
| Initialization avoids incorrect-theme flash | **PASS** | SSR cookie `data-theme` + nonce head script + hydration-safe provider; SSR HTML test |
| OS changes respected in System; explicit choices stable | **PASS** | Provider tests + browser spec; OS switch captures |
| Light Mode is a designed environment, not inversion | **PASS** | Day tokens/atmosphere/ornament; auth/Galaxy/Journey/screens reviewed; luminance evidence |
| Night Mode retains/refines identity | **PASS** | Night captures match existing identity; Galaxy/Journey/auth metaphors intact |
| Both modes share one semantic design system | **PASS** | Tailwind CSS-variable tokens; token parity test; product-wide migration |
| Shared components work in both modes | **PASS** | Token/component tests; 12 axe scans; screenshots across forms/dialogs/tables/alerts/states |
| Auth preserves Persianate architectural identity | **PASS** | Sunlit limestone/turquoise Day + glazed Night; auth spec 6 passed |
| Galaxy preserves folio/atlas identity | **PASS** | Night atlas / Day vellum atlas; galaxy-theme tests; 5 E2E passed |
| Journey preserves living carpet identity | **PASS** | Night lapis / Day garden carpet; journey-theme tests; 16 Journey E2E passed |
| Three.js/SVG/fallback respond to theme | **PASS** | In-place adapters; fallback test; OS switch state preservation; captures |
| Theme switching preserves state | **PASS** | Journey camera 34.0→34.0 + selection opacity 1; Galaxy paper/inspector preserved; no reload/refetch |
| All six locales supported | **PASS** | Six-catalog key parity 13 tests; appearance strings localized |
| RTL/LTR correct | **PASS** | RTL captures both themes; logical properties; existing RTL specs passed |
| Accessibility validated independently | **PASS WITH LIMITATION** | 12 axe scans 0 violations + token contrast tests; no manual screen-reader session |
| Responsive validated | **PASS** | Desktop/mobile captures, 0 overflow; mobile Journey/nav specs passed |
| Relevant tests and production build pass | **PASS** | 228 Vitest files, 30 browser tests, workspace typecheck, production build |
| Visual QA coherent product-wide | **PASS WITH LIMITATION** | 43 Light/Dark/System captures, 21/21 theme pairs, manifest/axe/performance; not every subpage individually captured |
| Limitations documented honestly | **PASS** | §12 |
| PR merged only after required checks | **PASS** | PR checks recorded in PR; merge performed after all green |
| Final remote main and repository state verified | **PASS** | Verified after merge; clean worktree; preservation checks |

## 14. Git, PR, CI and preservation

- **Starting commit:** `e603c14200f44a30271190e0b75cb553404bc64c` (verified `origin/main`; remote had not advanced)
- **Branch:** `feat/m2-3-unified-design-system`
- **Implementation commit / candidate capture commit:** `e445cf188f27499208481f0b187d4cab910d2ecd`
- **Evidence/report commit:** `6c572e0` (full SHA recorded in PR #47)
- **PR:** [#47](https://github.com/mehdiFeghhi/ResearchFlow/pull/47) — all required checks passed before merge:
  Static checks and standard tests, Production build, PostgreSQL migrations and DB-gated tests, Python service contract
  tests, Start the Compose stack and exercise first use, Build/SBOM/scan application image, CodeQL
  (JavaScript/TypeScript + Python) and GitGuardian Security Checks.
- **Final remote `main` / final-main checks:** verified after merge (recorded in the delivery follow-up)
- **Worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m2-3-design-system` — clean after delivery
- **Preservation:** primary worktree untouched; consolidation report SHA-256 unchanged
  (`8fca43e77f8adc351f3658eae3d9fbb61acb7949118fbf544dad4f2cf5ade87a`); `wip-m2` 14 dirty entries and `feat-m10c1`
  5 dirty entries untouched; no tags or releases created; disposable QA database dropped after delivery.
