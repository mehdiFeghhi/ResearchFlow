# ResearchFlow — Authentication Experience Redesign Report

**Milestone:** M2-AUTH — Persian Turquoise Tilework Identity & Immersive Entry Experience
**Date:** 2026-12-17
**Starting commit:** `bc2c24a39598d2be7d5c9b64af2913d0a70ea222`
**Branch:** `feat/m2-auth-experience`
**Worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m2-auth-experience`
**Implementation commit:** `4b06718b3c07015b9554a103d60f224319b1d7c1`
**Evidence:** [`docs/reports/auth-visual-qa/`](./) — 18 PNG captures, `manifest.json`
**QA harness:** `apps/web/scripts/auth-visual-qa.ts`

## 1. Executive summary

**Final verdict: PASS WITH DOCUMENTED LIMITATIONS.**

The Sign in and Sign up experience has been redesigned as a Persianate architectural threshold into ResearchFlow.
Both routes now share a procedural turquoise-glazed tilework language — girih pattern, four-centred pointed arch with
muqarnas vault lines, radial rosette geometry, fine flowing turquoise veins, restrained antique-gold/lapis accents and
an integrated ResearchFlow identity — while the authentication form remains the immediate, primary interactive focus.

Sign in and Sign up have distinct compositions: Sign in presents an already-open, warm threshold with two door leaves
and a calm rosette; Sign up unfolds a larger radial composition around the arch with an ascending illuminated path.
The entrance is staged through CSS-only opacity/scale/stroke animation; the form is server-rendered and usable
immediately. Successful authentication plays a short 520 ms threshold transition only after confirmed success, and
navigates through the existing redirect contract. Reduced motion removes all entrance and ambient animation and skips
the transition delay.

All existing authentication routes, session/cookie behavior, validation, rate limiting, redirects, middleware,
security headers, schema and dependencies are unchanged. No OAuth provider flow exists in the current authentication
surface, so OAuth parity is not applicable.

Validation evidence includes 51 focused Vitest tests, the full web Vitest suite (220 files / 1,859 tests passed),
workspace typecheck, production build, Playwright auth/password-reset/auth-experience/product-milestone flows,
15 QA captures plus 3 entrance frames, 24 six-locale layout checks, 6 axe scans with 0 violations, keyboard/focus
checks, reduced-motion verification and local performance measurements.

Limitations are explicit: no manual screen-reader, physical touch-device or Firefox/WebKit session was performed;
performance was measured in local headless Chromium only; the Sign up mobile/tablet layouts require vertical scrolling;
the success-transition screenshot uses a QA-only timer hold to capture the 520 ms window, while production timing was
measured separately; and one expected 400 console entry appears in the QA manifest from the injected validation-error
fixture.

## 2. Before / after visual implementation

| Area | Before | After |
| --- | --- | --- |
| Sign in | Plain dark page with a small centered heading, two borderless-identity inputs, accent button and two links. | Full-viewport Persianate threshold with glazed tilework stage, warm open arch, brand lockup and a calm dark scholarly form panel. |
| Sign up | Plain dark page with a brand eyebrow, heading/subtitle and four default-styled fields. | Exploratory threshold with unfolding radial petals, ascending diamond path, cooler turquoise illumination, welcoming introduction and the same shared form language. |
| Identity | Generic SaaS-style form on the Midnight Atlas ground. | Procedural turquoise tilework, flowing veins, four-centred arch, muqarnas lines, radial geometry, restrained gold/lapis and integrated ResearchFlow wordmark. |
| Forms | Native inputs with minimal styling; sign-in used placeholders as labels; sign-up used basic controls. | Explicit labels, 48 px controls, focus rings, localized password visibility toggle, clear error/status panels, primary glazed-turquoise action and logical RTL layout. |
| Motion | None beyond global page transitions. | Staged CSS entrance (awakening → pattern formation → arch → identity → form), subtle threshold glow, 520 ms confirmed-success illumination. Reduced motion disables all motion. |
| Responsive | Centered single column; baseline mobile had horizontal overflow. | Desktop split architectural stage/panel; tablet/mobile stack with compact threshold banner and form-first readability; zero horizontal overflow at 390×844, 768×1024 and 1440×900. |

## 3. Sign in vs Sign up composition

### Sign in — returning to the research world

- Stage uses a **warm threshold glow** (`warm-glow`), two gold-outlined **open door leaves**, a settled 16-point
  rosette, calm symmetrical veins and a central threshold axis.
- Copy: eyebrow “Welcome back”, subtitle “Continue your research where you left off.” and stage tagline
  “Return to your research world”.
- Form is compact: email, password with inline forgot-password link and visibility toggle, primary Sign in action,
  and a clear “New to ResearchFlow? Create an account” path.
- Server notices for `?reset=done` and `?verified=1` appear as localized status panels; `?error=...` renders the
  localized alert with `aria-invalid` on both fields.

### Sign up — beginning a research journey

- Stage uses a **cooler turquoise glow**, an unfolding 16-petal radial star behind the arch, an ascending chain of
  illuminated diamonds through the threshold and additional ascending veins.
- Copy: eyebrow “Begin your research journey”, existing registration title/subtitle and stage tagline
  “A new chapter begins at the threshold”.
- Form preserves the registration contract: name, email, password with rule hint and visibility toggle, preferred
  language select (defaulting to the current UI locale when supported), primary Create account action and a clear
  “Already have an account? Sign in” path.
- No onboarding steps or new account fields were added.

## 4. Tilework and architectural composition

- **Procedural SVG** in `apps/web/components/auth/persian-threshold.tsx`; no raster background, external font, image
  request or Three.js dependency.
- **Girih tile field:** repeating overlapping-square 8-point star lattice with lapis/turquoise lines and gold diamond
  accents, masked radially so it recedes behind the architecture.
- **Tile bands:** repeating glazed diamond pattern used on the arch border, lintel and plinth, framed by gold rims.
- **Four-centred pointed arch:** outer stone fill, gold rim, dark glazing, tilework band, dashed light studs and inner
  gold/turquoise arch outline.
- **Muqarnas-inspired vault:** layered pointed arch lines and seven stepped niche cells around the apex, alternating
  turquoise/lapis fills with gold outlines.
- **Radial rosette:** 16-point star, inner 8-point star, concentric rings, radial ticks and central diamond.
- **Flowing turquoise veins:** deterministic cubic Bézier paths with soft wide glow strokes and brighter animated cores;
  fine branches and mirrored edge wisps; veins stay inside the decorative stage and never sit behind form controls.
- **Architectural framing:** side tile panels, lintel, two-step plinth, corner arabesque tracery, and small gold/turquoise
  mineral specks.
- **Material character:** layered gradients, glazed highlights, inset shadows, dark underlays behind labels/branding
  and restrained glow rather than flat fills or neon.

## 5. Entrance animation sequence

The visual stages are additive CSS animations; the base CSS is the complete final state, so unsupported or failed
animation never hides content or blocks the form.

1. **Awakening (0–300 ms):** dark architectural ground, side tile panels, lintel and first turquoise veins appear; the
   form is already interactive from first paint.
2. **Pattern formation (120–800 ms):** tile field fades in, veins draw along their paths and the rosette/arch group
   arrives with a slight scale settle.
3. **Architectural threshold (180–1100 ms):** the pointed arch, muqarnas lines, inner threshold glow and door/path
   details establish the portal.
4. **ResearchFlow identity (560–1360 ms):** the brand mark, wordmark and tagline rise into place over the threshold base.
5. **Authentication interaction (immediate):** the form panel is never opacity-gated or delayed; fields, labels,
   password toggle, links and submit action are usable during the entrance.

Sign up adds staggered petal unfolding (280 ms onward) and ascending diamond reveal (620 ms onward). After the
entrance, two lightweight SVG opacity glows breathe slowly; reduced motion disables them.

## 6. Successful authentication transition

- **Sign in:** the form still carries `method="post" action="/api/auth/login"` for native/no-JavaScript submission. With
  JavaScript, submit is intercepted and sent as `FormData` to the same route with same-origin credentials. The followed
  redirect body is cancelled before navigation. Failure redirects preserve `/login?error=invalid` and show the localized
  alert; HTTP 429 shows the localized rate-limit alert; network errors show the generic localized error. No navigation
  occurs before a confirmed success response. On success, `celebrate()` sets `data-auth-phase="granted"` (threshold
  brightens, success light veil and beam sweep, panel gently recedes), waits 520 ms, then `router.replace()` navigates
  to the server-provided destination (`/today` in the seeded QA fixture).
- **Sign up:** existing JSON `POST /api/auth/signup` contract is unchanged. Only after `response.ok` (202 accepted) does
  the threshold celebrate and then `router.push("/verify-email")` + `router.refresh()` run.
- **Reduced motion:** `celebrate()` resolves immediately; navigation is not delayed.
- **Presentation failure fallback:** `matchMedia` access and timers are guarded; if motion detection or timers fail, the
  promise resolves and navigation still runs in `finally`. The animation is decorative and never part of the security
  boundary.

## 7. Responsive and RTL behavior

- **Desktop 1440×900:** two-column composition; architectural stage on the start side, form panel on the end side.
- **Tablet 768×1024:** stacked stage banner (330 px) + form panel; login fits the viewport; signup scrolls vertically
  (1,132 px full-page height).
- **Mobile 390×844:** compact threshold banner (300 px) with full arch/lintel visible and form below; login fits
  exactly; signup scrolls vertically (1,061 px full-page height). No horizontal overflow.
- **RTL:** Persian and Arabic mirror the grid, borders, logical spacing, label rows, panel ornaments, success light and
  directional arrows. The architectural SVG is geometrically symmetrical; Arabic/Persian text receives zero
  letter-spacing override to preserve script joining. Email/password inputs remain `dir="ltr"` for technical entry,
  with RTL placeholder alignment. All six locales passed 24 layout checks (desktop + mobile, login + signup): correct
  `dir`, no horizontal overflow, no clipped heading, no raw translation keys, present threshold and labels.

## 8. Accessibility findings

- **axe-core 4.14.1** (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`): **0 violations** for login desktop EN,
  signup desktop EN, login desktop FA RTL, signup desktop FA RTL, login mobile EN and signup mobile EN.
- **Semantics:** single `<main>`; one `<h1>` per route; explicit `<label htmlFor>` associations; decorative SVG
  `aria-hidden="true"` and `focusable="false"`; brand/tagline remain readable text.
- **Keyboard:** observed tab order on login: email input → Forgot your password? link → password input → Show password
  button → Sign in button → Create an account link. Every stop had a visible `solid 2px` focus outline. Enter on the
  password toggle switches the input between `password` and `text` and updates its accessible name.
- **Status/errors:** server status panels use `role="status"` in an `aria-live="polite"` region; errors use
  `role="alert"` with `aria-invalid` and `aria-describedby` on affected inputs; busy buttons set `aria-busy` and
  localized “Signing in…” / “Creating account…” text.
- **Touch targets:** inputs 48 px, submit 50 px, password toggle 44×44 px; links have comfortable target height.
- **Reduced motion:** 0 active animations, vein `animation-name: none`, opacity 0.72, threshold visible, form visible and
  fillable immediately.
- **Limitations:** no human screen-reader session, forced-colors/high-contrast audit, or physical touch-device test was
  performed.

## 9. Performance measurements

Measured in local headless Chromium `159.0.8154.58` against the production build on the validation host (no GPU scene,
no WebGL, no external assets/fonts).

| Metric | Measured |
| --- | --- |
| Form visible/ready after navigation start | **115 ms** |
| Interactive during entrance animation | **Yes** (`interactiveDuringEntrance: true`) |
| DOMContentLoaded | 105.3 ms |
| Load | 106.7 ms |
| First Contentful Paint | 136 ms |
| DOM nodes | 295 |
| SVG nodes | 221 |
| Resources | 15 |
| Transfer size | 151,466 bytes (~148 KB) |
| JS transfer | 131,602 bytes (~129 KB) |
| CSS transfer | 18,130 bytes (~18 KB) |
| Active CSS animations at settle | 21 (finite entrance + two subtle glow loops) |

No render loop, timers, canvas, WebGL context, or animation-frame JavaScript runs on the auth pages. The stage is
server-rendered SVG/CSS, so there is no late-loading decorative layout shift. The QA harness confirms no console/page
errors in normal flows; the single manifest console entry is the intentionally injected HTTP 400 validation fixture.

## 10. Authentication regression tests

All commands were run in `/home/mehd/Researcher_Lab/worktrees/active/m2-auth-experience` against a disposable local
PostgreSQL database `m2_auth_qa` (local-only, later dropped) and production build.

| Check | Command | Result |
| --- | --- | --- |
| Workspace typecheck | `corepack pnpm -r lint` | Passed (4 workspace projects) |
| Full web unit suite | `corepack pnpm --filter @paper-viewer/web test` | **220 passed / 54 skipped files; 1,859 passed / 549 skipped tests** |
| Focused auth/visual suite | `corepack pnpm --filter @paper-viewer/web exec vitest run components/auth components/galaxy/galaxy-visual.test.ts app/messages.test.ts app/api/auth/login/route.test.ts lib/auth/rate-limit.test.ts` | **5 files / 51 tests passed** |
| Production build | `DATABASE_URL=… DIRECT_URL=… AUTH_SECRET=… INGEST_API_KEY=… APP_URL=http://127.0.0.1:3100 NEXT_TELEMETRY_DISABLED=1 corepack pnpm --filter @paper-viewer/web build` | Passed |
| Auth + password reset E2E | `E2E_BASE_URL=http://127.0.0.1:3100 E2E_CHROMIUM_PATH=/snap/bin/chromium corepack pnpm exec playwright test tests/auth.spec.ts tests/password-reset.spec.ts --reporter=line --workers=1` | **7 passed** |
| New auth experience E2E | `… playwright test tests/auth-experience.spec.ts --reporter=line --workers=1` | **6 passed** |
| Signup + verification flow | `… playwright test tests/product-milestone.spec.ts --grep "registers, verifies email" --reporter=line --workers=1` | **1 passed** |
| Visual/interaction QA harness | `AUTH_QA_DATABASE_URL=… AUTH_QA_BASE_URL=http://127.0.0.1:3100 AUTH_QA_CHROMIUM_PATH=/snap/bin/chromium AUTH_QA_OUTPUT_DIR=docs/reports/auth-visual-qa corepack pnpm --filter @paper-viewer/web exec tsx scripts/auth-visual-qa.ts` | **15 captures + 3 entrance frames; 24 locale checks / 0 failures; 6 axe scans / 0 violations; reduced motion 0 animations; success transition `/today`** |

### Browser QA evidence

- `login-desktop-en.png`, `signup-desktop-en.png`
- `login-desktop-fa.png`, `signup-desktop-fa.png` (RTL)
- `login-tablet-en.png`, `signup-tablet-en.png`
- `login-mobile-en.png`, `signup-mobile-en.png`
- `login-mobile-fa.png`, `signup-mobile-fa.png` (RTL mobile)
- `login-loading-desktop-en.png` (delayed request, busy button)
- `login-error-desktop-en.png` (`?error=invalid`), `signup-error-desktop-en.png` (injected HTTP 400)
- `login-reduced-motion-desktop-en.png`
- `login-success-transition-desktop-en.png` (QA-held capture of the granted phase)
- `login-entrance-awakening-desktop-en.png`, `login-entrance-arch-desktop-en.png`,
  `signup-entrance-forming-desktop-en.png`
- `manifest.json` records viewport, locale, direction, overflow, page height, axe results, locale matrix, keyboard
  order, reduced-motion state, performance metrics, success-transition timings and console entries.

## 11. Security invariants preserved

- No changes to `apps/web/app/api/auth/**`, `apps/web/lib/auth/**`, `apps/web/lib/auth.ts`, `apps/web/lib/session.ts`,
  `apps/web/middleware.ts`, Prisma schema/migrations, package manifests/lockfile, i18n configuration or navigation.
- No new authentication providers, methods, fields or migrations. No OAuth flow exists in the current auth surface.
- No credentials are written to `localStorage`, `sessionStorage` or cookies by the client; form values remain in React
  memory/native DOM only for the active page.
- Login still works without JavaScript through the original native POST; JavaScript only enhances submit handling
  around the same route and FormData contract.
- Success transition runs only after the server's successful response; failures never navigate; error messages remain
  generic and localized; server-side validation/rate limits/session cookies remain authoritative.
- The decorative animation cannot bypass authentication and resolves navigation even if motion APIs/timers fail.

## 12. Acceptance criteria matrix

| ID | Criterion | Verdict | Evidence / limitation |
| --- | --- | --- | --- |
| AUTH-01 | Turquoise Persian tilework clearly recognizable | PASS | Girih tile field, tile bands, arch and panels in all captures; browser review. |
| AUTH-02 | Fine flowing turquoise veins/streaks intentional | PASS | Deterministic soft-glow + bright-core Bézier veins, branches and entrance draw animation; visible in captures. |
| AUTH-03 | Architectural depth and material character | PASS | Four-centred arch layers, muqarnas cells, plinth/lintel, side panels, gradients/glaze, inner glow. |
| AUTH-04 | Entrance memorable but not obstructive | PASS | Staged CSS entrance; form ready 115 ms and interactive during entrance; reduced-motion static state. |
| AUTH-05 | Sign in and Sign up distinct compositions | PASS | Open warm doors/calm rosette vs unfolding radial petals/ascending path; distinct copy/taglines; browser + unit tests. |
| AUTH-06 | ResearchFlow identity integrated naturally | PASS | Brand mark/wordmark/tagline anchored in threshold architecture; localized nav brand; readable over scrim. |
| AUTH-07 | Forms clear and easy to use | PASS | Explicit labels, 48 px controls, focus rings, password toggle, clear errors/statuses; axe 0; browser tests. |
| AUTH-08 | Successful auth has coherent transition | PASS | 520 ms threshold illumination after confirmed success; login to `/today`, signup to `/verify-email`; immediate under reduced motion; failure does not navigate. |
| AUTH-09 | Existing auth behavior/security preserved | PASS | Diff scope confirms no API/session/schema/dependency changes; 7 auth/reset + 6 auth-experience + signup/verification E2E pass; 1,859 unit tests pass. |
| AUTH-10 | RTL and LTR layouts polished | PASS | EN/FA desktop/mobile captures; 24 six-locale layout checks 0 failures; logical spacing, mirrored light/arrow, no script letter-spacing. |
| AUTH-11 | Mobile presentation intentionally designed | PASS | Dedicated 300 px threshold banner + full-width form at 390×844; no overflow; signup scrolls vertically (1,061 px) for four fields. |
| AUTH-12 | Reduced-motion behavior complete | PASS | 0 active animations, `animation-name: none`, base composition visible, form fillable immediately; JS skips transition delay. |
| AUTH-13 | Accessibility checks pass | PASS | Axe 0 across 6 scans; semantic labels/roles, keyboard order, 2 px focus outline, 44 px toggle, password keyboard operation. Manual screen-reader/touch not performed (documented). |
| AUTH-14 | Performance appropriate for entry page | PASS | 115 ms form ready, 136 ms FCP, 295 DOM nodes, 151 KB transfer, no JS render loop or external assets; local headless Chromium only. |
| AUTH-15 | Feels like ResearchFlow, not generic template | PASS | Product-specific Persianate threshold/tilework/veins, integrated brand and scholarly form language; manual browser review across states/locales. |

## 13. Implementation decisions and presentation-only deviations

- Added a localized password visibility toggle (new UI affordance; no authentication contract change).
- Sign in uses progressive enhancement: native POST fallback remains; JavaScript confirms the same route's response,
  cancels the followed redirect body to avoid a busy network stream, plays the threshold phase, then uses
  `router.replace(destination)` without a redundant refresh.
- Sign up preserves its JSON API call and redirect; non-OK responses now display localized generic/rate-limit messages
  instead of raw English server text.
- Sign up preferred-language select initializes from the current UI locale when supported (payload/API unchanged).
- New auth copy keys were added in the same relative order to all six locale catalogs; `app/messages.test.ts` passes
  key/placeholder parity checks.
- No new dependency, asset, font, image, Three.js scene or database change was introduced.

## 14. Known limitations

1. **Manual accessibility sessions:** no human screen-reader, forced-colors/high-contrast or physical touch-device
   validation was performed; automated axe/keyboard checks passed.
2. **Cross-browser:** browser QA ran in Chromium `159.0.8154.58`; Firefox and WebKit were not executed locally.
3. **Performance scope:** measurements are from local headless Chromium against the production build; no broad device
   matrix or network-throttled benchmark is claimed.
4. **Vertical scroll on small screens:** Sign up full-page height is 1,061 px at 390×844 and 1,132 px at 768×1024 due
   to the four required fields; login fits 390×844 and 768×1024 without vertical scroll. No horizontal overflow.
5. **Success-transition screenshot hold:** `login-success-transition-desktop-en.png` uses a QA-only `setTimeout` hold
   (1,800 ms instead of 520 ms) to capture the transient granted phase; production timing was measured separately
   (`phaseGranted` 242 ms after click, destination `/today` at 798 ms).
6. **Expected QA console entry:** `manifest.json` contains one console 400 entry from the intentionally injected
   signup validation-error fixture; normal flows produced no console/page errors.
7. **Ambient glow:** two subtle SVG opacity glow loops remain after the entrance; both are disabled under
   `prefers-reduced-motion: reduce`. No JavaScript animation loop exists.
8. **OAuth:** no OAuth provider flow exists in the current authentication implementation, so no OAuth browser flow
   could be exercised.

## 15. Git, PR and preservation

- **Starting commit:** `bc2c24a39598d2be7d5c9b64af2913d0a70ea222` (verified `origin/main`)
- **Branch:** `feat/m2-auth-experience`
- **Implementation commit:** `4b06718b3c07015b9554a103d60f224319b1d7c1`
- **Report/docs commit:** `0e637c9906b6a85491bc3902ea34de46b568178e`
- **PR:** [#45](https://github.com/mehdiFeghhi/ResearchFlow/pull/45) — all required checks passed before merge:
  Static checks and standard tests, Production build, PostgreSQL migrations and DB-gated tests, Python service
  contract tests, Start the Compose stack and exercise first use, Build/SBOM/scan application image, CodeQL
  (JavaScript/TypeScript + Python) and GitGuardian Security Checks.
- **Final remote `main`:** verified after merge and required final-main checks (recorded in the delivery report)
- **Worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m2-auth-experience` — clean after delivery
- **Preservation:** primary worktree untouched; consolidation report hash unchanged; `wip-m2` (14 dirty entries) and
  `feat-m10c1` (5 dirty entries) untouched; no tags or releases created; disposable QA database dropped after runs.
