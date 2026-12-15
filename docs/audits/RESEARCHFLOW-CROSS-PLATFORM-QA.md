# ResearchFlow — Cross-Platform QA, Responsive Precision, Accessibility and Performance

**Date:** 2026-12-15
**Scope:** complete-route responsive matrix, zoom emulation, axe-core accessibility audit, Firefox/WebKit availability, software-GPU performance investigation.

## 1. Responsive matrix (Chromium, Linux, production build)

**34 routes × 9 required viewports = 306 checks — 306 pass, 0 page overflow, 0 errors** (`docs/audits/validation/milestone-4/responsive.json`).

Viewports: 1920×1080, 1600×900, 1440×900, 1366×768, 1280×800, 1024×768, 768×1024, 390×844, 360×800.

Routes:
`/today`, `/library`, `/profile`, `/settings/general`, `/settings/labels`, `/settings/members`, `/settings/preferences`, `/settings/llm`, `/settings/embedding`, `/settings/agent`, `/settings/notifications`, `/settings/providers`, `/settings/usage`, `/workspaces/new`, `/admin`, `/admin/users`, `/admin/invitations`, `/admin/workspaces`, `/admin/monitor`, `/admin/logs`, `/admin/audit`, `/admin/health`, `/admin/providers`, `/w/:ws/websites`, `/w/:ws/journey`, `/w/:ws/work/tasks`, `/w/:ws/agent`, `/w/:ws/projects`, `/w/:ws/activity`, `/reports`, `/contributions`, `/conferences`, `/researchers`, `/search`.

Fixes applied after matrix found 7 overflows on legacy settings pages:

- `settings/layout.tsx`: added `min-w-0` to grid/wrapper so children honor the flexible column across md/lg breakpoints.
- `settings/general`: ProfileSettingsForm wraps email with `break-all`, form switches from non-shrinking flex row to `grid` on phones; inputs use `w-full min-w-0`; password inputs full-width/min-w-0.
- `settings/labels`: LabelSettings rows/forms wrap (`flex-wrap min-w-0`), swatch picker can shrink/wrap, add-label input has a bounded basis so it wraps on phones, row/section `min-w-0`.
- `settings/members`: page/form/card `min-w-0`; form controls full width on phones and stacked; wide two-column layout moved to `xl` so 1024px tablet doesn't squeeze the members card to 120px; member email wraps safely; buttons full-width on phone.

Re-run: **all 306 pass**. Milestone-3 117-check new-route matrix remains a subset.

## 2. Browser zoom emulation

40 checks across 10 representative routes at 80%, 100%, 125%, 150% (viewport 1440×900 / zoom as CSS-pixel viewport approximation): **40 pass, 0 overflow, 0 errors** (`zoom.json`). Note: this emulates layout width at zoom levels; it is not a test of Chrome/Safari zoom UI chrome or text-only scaling. Reduced-motion behavior was not exhaustively re-audited in this pass.

## 3. Accessibility (axe-core)

Installed `axe-core` as a dev dependency and ran WCAG 2.0/2.1/2.2 A/AA rules over **23 routes** (19 English routes including Profile, Providers, Usage, Create Workspace, Admin Overview/Users/Invitations/Monitor/Logs/Health/Providers, Journey, Websites, Tasks, Reports, Settings Members, Today, Library + 4 Persian RTL routes).

- Initial scan found 5 violations: avatar contrast in Profile/fa-Profile (Avatar text dark ink on translucent tint over dark surface), Journey muted text at `/70` opacity below 4.5:1, Library remove button and Journey path focus buttons failing label-in-name (accessible name didn't contain visible text).
- Fixes: Avatar uses a solid pastel disc (15% hue over white) with dark-ink initials; Journey muted text set to full `text-muted`; Library remove button `aria-label` now starts with visible action text (`"Remove from Library: <title>"`); Journey path button uses its visible content for accessible name (removed overriding aria-label). Unit test updated for the library button label.
- Re-run: **23 routes, 0 errors, 0 violations** (`axe.json`). Result is automated tool coverage, not a manual screen-reader certification.

Accessibility limitations:
- No manual NVDA/VoiceOver/TalkBack session, no physical touch-target measurement beyond visual/layout checks, no screen-reader announcement-order audit.
- Reader routes with loaded PDF/fixture and dialogs/popovers were not part of the automated axe scan; toolbar buttons have accessible names and keyboard shortcuts tested in Playwright, and earlier component tests cover dialog focus/Escape patterns.
- Color contrast audited for rendered routes; newly translated long strings could introduce wrapping issues not seen in representative localization pages.

## 4. Cross-browser validation

Installed Playwright browsers (download only; machine reported missing WebKit host dependency `libavif13`):

- **Firefox 151.0** (Playwright firefox-1532): launched successfully in headless mode; logged-in smoke passed **9/9 routes** at 1440×900 (`/today`, `/profile`, `/settings/providers`, `/settings/usage`, `/w/:ws/websites`, `/w/:ws/journey`, `/admin`, `/admin/monitor`, `/workspaces/new`) with correct H1, no overflow, no layout errors. One console error occurred when navigating away from `/admin/monitor` while its SSE connection was open (`The connection ... was interrupted while the page was loading`) — expected navigation-abort behavior; the monitor itself loaded. Evidence: `cross-browser.json`.
- **WebKit 26.5** download completed but launch **failed due to missing host system libraries** (`libavif13`; `sudo playwright install-deps` unavailable/non-interactive in this environment). WebKit/Safari behavior remains **UNVERIFIED**.
- No macOS/Windows browser, physical iOS/Android/tablet devices, touch hardware or platform font metrics were available: all remain **UNVERIFIED**.

## 5. Journey performance investigation

- Source audit (`apps/web/components/journey/journey-atlas.tsx`): renderer already detects software WebGL (`probeSoftwareWebGL`, `detectSoftwareRenderer`), chooses `low` effective quality for software, disables antialiasing/shadows on low, caps DPR (`0.82` software / `1.15` low non-software / `1.5` balanced / `2` high), uses `IntersectionObserver` + `visibilitychange` to stop work offscreen/hidden, throttles pointer hover raycasts (~45ms), uses instanced node/edge meshes, groups LOD by camera distance, and avoids recreating the WebGL context on resize.
- Host hardware: NVIDIA RTX 4050 exists and is used by Ollama, but headless Chromium in this environment falls back to SwiftShader software WebGL (previous measurement ~9 FPS); no hardware-GPU browser rendering measurement was possible. No claim of hardware performance validation is made.
- No new heavy dependency was added for Journey; `playwright-core`/`axe-core` are server/dev-only additions. Further GPU performance optimization is deferred to an actual hardware-browser validation window.

## 6. Final verification run (post localization merge and JS-render metadata fix)

- `pnpm -r lint`: all 4 packages pass (`tsc --noEmit`).
- `pnpm -r test`: 253 test files passed / 68 skipped; **2,102 tests passed / 735 skipped** (storage 2/2, core 246/246, db 110 passed/205 skipped, web 1,744 passed/530 skipped). DB-gated suites skipped without env remain skipped and are reported separately.
- Explicit DB-backed website Agent handler test: `lib/agent/tools/website-tools.db.test.ts` 2/2 pass with `WEBSITE_TOOLS_TEST_DATABASE_URL`.
- Real local Ollama provider test (`LIVE_OLLAMA_TEST=1`): 1/1 pass.
- Last run with `WEBSITE_BROWSER_RENDERING=require` / `WEBSITE_BROWSER_EXECUTABLE_PATH=/snap/bin/chromium`: unchanged refresh `httpStatus:304` + `UNCHANGED`, ETag/Last-Modified forwarding, and X-Frame-Options embed-blocked capture were verified in both website E2E suites.
- Production build (`pnpm --filter @paper-viewer/web build`) succeeds.
- Chromium E2E (10 specs, 28 tests): **28/28 passed** — `product-milestone.spec.ts` (4), `website-sync.spec.ts` (1), `website-session-render.spec.ts` (3), `pdf-reader-completion.spec.ts` (1), `preview-pdf.spec.ts` (4), `pdf-zoom.spec.ts` (2), `journey.spec.ts` (6), `activity-journal.spec.ts` (2), `journey-positioning-report.spec.ts` (3), `time-tracking-ux.spec.ts` (3). The time-tracking post-reload assertion now uses `.first()` because Next.js hydration briefly leaves the previous server-rendered table hidden in the DOM alongside the hydrated table; the test was made deterministic without weakening the canonical server check.
- Final evidence files: `docs/audits/validation/milestone-4/{axe,cross-browser,localization,responsive,zoom,console-errors}.json` — console errors 0; localization issues 0; responsive 306/306; zoom 40/40; axe 23 routes 0 violations; Firefox 9/9 + WebKit launch-failed (host libs).
- Screenshots refreshed: 24 images in `docs/audits/screenshots/milestone-4/` including authenticated six-locale profiles, fa/ar RTL admin, zh admin, admin/users/monitor/providers, provider settings, usage, website synchronization compare, websites library, PDF reader completion, mobile and tablet captures.

## 7. Artifacts and viewport coverage summary

- Responsive: 306/306 checks pass.
- Zoom: 40/40 checks pass.
- Accessibility: 23 routes, 0 axe violations.
- Firefox: 9/9 routes pass; WebKit launch blocked by host libs.
- Screenshots: `docs/audits/screenshots/milestone-4/` — admin overview/users/monitor/providers, providers, usage, website sync compare, websites library, PDF reader completion, six locale profile images, fa/ar RTL admin, zh admin, mobile (profile/providers/websites/admin), tablet (admin/websites). Earlier milestone-3 screenshots remain in `docs/audits/screenshots/milestone-3/`.


## 8. Milestone-5 final validation (product completion + integration candidate)

- Production build, lint, unit/integration, DB-gated tests, fresh migration deploy and canonical Chromium E2E re-run on the final product branch; exact counts are recorded in `RESEARCHFLOW-PRODUCT-COMPLETION-AUDIT.md` and `RESEARCHFLOW-FINAL-INTEGRATION-REPORT.md`.
- Milestone-5 evidence (`docs/audits/validation/milestone-5/`):
  - `responsive.json`: **37 routes × 9 viewports = 324/324 pass**, 0 overflow, 0 errors.
  - `zoom.json`: **12 routes × 4 zoom levels = 48/48 pass**.
  - `localization.json`: **13 routes × 6 locales = 78/78 checks**, 0 issues (correct lang/dir, no overflow/raw keys, localized headings).
  - `axe.json`: **27 routes** (22 English + 5 Persian RTL), **0 violations, 0 errors**.
  - `console-errors.json`: **0** browser console/response errors.
  - `cross-browser.json`: Firefox **11/11 routes** passed at 1440×900; one expected SSE navigation-abort console message when leaving `/admin/monitor`; WebKit launch still blocked by missing host `libavif13` (unverified).
- Screenshots: **31 PNGs** in `docs/audits/screenshots/milestone-5/`, adding members, workspace settings, admin workspace detail/invitations, Journey edit selector and mobile/tablet settings/members views while retaining admin/provider/usage/website/PDF/locale/RTL coverage.
- Live local Agent/Hermes validation evidence stored in `docs/audits/validation/agent-hermes-website-report.json` and `agent-hermes-cancellation.json`.

### Cross-platform limitations carried forward

- WebKit/Safari unverified (host missing `libavif13`).
- Firefox only smoke-tested across 11 routes (not full workflow E2E).
- Headless Chromium uses software WebGL (SwiftShader); hardware-GPU animation performance unmeasured.
- Physical iOS/Android/tablet devices, touch hardware and manual screen-reader certification (NVDA/VoiceOver/TalkBack) unavailable.
