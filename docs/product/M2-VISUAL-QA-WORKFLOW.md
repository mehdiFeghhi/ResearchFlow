# ResearchFlow — M2 Visual QA Workflow

**Status:** `M2-0 COMPLETE — REPRODUCIBLE BASELINE CAPTURE`
**Date:** 2026-12-17
**Design contract:** [`M2-VISUAL-DESIGN-CONTRACT.md`](./M2-VISUAL-DESIGN-CONTRACT.md)
**Persistent baseline:** [`docs/reports/m2-visual-qa/baseline/`](../reports/m2-visual-qa/baseline/) (25 PNGs + `manifest.json`)
**Baseline capture commit:** `ca744d6cd94f05485209dfc251ceb0e99aca2f03`

This document is the operator/developer runbook for capturing and comparing M2 visual evidence. The harness is development-only and never changes application behavior, schema, dependencies, or production data.

## 1. What the harness covers

`apps/web/scripts/m2-visual-qa.ts` seeds a disposable Workspace into a guarded local database and drives the real running ResearchFlow production build with Playwright Chromium. It captures both surfaces from the same canonical fixture:

- **Galaxy:** 20 canonical papers, 54 seeded relationships covering all eight relationship types, focal/direct/deep layout, provider provenance.
- **Research Journey:** 2 independent Journey containers, 4 researcher-owned paths (teal, rose, violet, amber), 29 unique canonical resources, 7 shared resources across paths, all six canonical resource families (TOPIC, PAPER, FINDING, REPORT, TASK, WEBSITE), and multiple statuses.

Required coverage dimensions (asserted by the script; it fails if any is missing):

| Dimension | Galaxy artifact(s) | Journey artifact(s) |
| --- | --- | --- |
| Initial state | `galaxy-initial-desktop-en.png`, `galaxy-mobile-initial-en.png`, `galaxy-mobile-panel-en.png` | `journey-initial-overview-desktop-en.png` |
| Overview | `galaxy-overview-dense-desktop-en.png`, `galaxy-reduced-motion-overview-desktop-en.png`, `galaxy-rtl-overview-desktop-fa.png` | `journey-initial-overview-desktop-en.png`, `journey-camera-top-overview-desktop-en.png`, `journey-camera-angled-overview-desktop-en.png`, `journey-reduced-motion-overview-desktop-en.png`, `journey-mobile-overview-en.png`, `journey-rtl-overview-desktop-fa.png` |
| Focused / selected | `galaxy-focused-selected-desktop-en.png`, `galaxy-camera-transition-desktop-en.png` | `journey-focused-selected-desktop-en.png`, `journey-mobile-focused-selected-en.png` |
| Dense environment | `galaxy-overview-dense-desktop-en.png` | `journey-initial-overview-desktop-en.png` |
| Camera transition | `galaxy-camera-transition-desktop-en.png` | `journey-camera-transition-desktop-en.png` |
| Desktop (1440×900) | All `*-desktop-*.png` Galaxy captures | All `*-desktop-*.png` Journey captures |
| Mobile (390×844) | `galaxy-mobile-initial-en.png`, `galaxy-mobile-panel-en.png` | `journey-mobile-overview-en.png`, `journey-mobile-focused-selected-en.png` |
| English LTR | All `*-en.png` Galaxy captures | All `*-en.png` Journey captures |
| Persian RTL | `galaxy-rtl-overview-desktop-fa.png` | `journey-rtl-overview-desktop-fa.png` |
| Loading | `galaxy-loading-desktop-en.png` | `journey-loading-desktop-en.png` |
| Empty | `galaxy-empty-desktop-en.png` | `journey-empty-desktop-en.png` |
| Error | `galaxy-error-desktop-en.png` | `journey-error-desktop-en.png` |
| Fallback | `galaxy-fallback-2d-desktop-en.png` | `journey-fallback-webgl-desktop-en.png` |
| Reduced motion (additional) | `galaxy-reduced-motion-overview-desktop-en.png` | `journey-reduced-motion-overview-desktop-en.png` |
| Camera perspectives (additional) | — | `journey-camera-top-overview-desktop-en.png`, `journey-camera-angled-overview-desktop-en.png` |

`manifest.json` records the authoritative per-file dimensions, viewport, locale, `dir`, URL, overflow measurements, fixture counts, Chromium/WebGL renderer information, and console/page errors. Screenshot files are persisted in the repository; `/tmp` is never used for evidence.

## 2. Prerequisites

- Node.js 24.15+ LTS (validated with Node 24.24.0), `corepack pnpm` 10.30.3, installed locked dependencies.
- PostgreSQL 16 reachable locally.
- A Chromium executable (validated with system Chromium 159 via Playwright).
- A production build of the current commit and a running server pointed at the same disposable database the harness seeds.
- No new dependencies: the harness uses existing `@playwright/test`, `@prisma/client`, `bcryptjs`, and `tsx`.

### Required and optional environment variables

| Variable | Required | Meaning |
| --- | --- | --- |
| `M2_VISUAL_QA_DATABASE_URL` | **Yes** (capture) | Local disposable PostgreSQL URL. Must be localhost/loopback and the database name must match `^m2_visual_qa_[a-z0-9_]+$`; the harness refuses any other target. Example: `postgresql://mehd@127.0.0.1:5432/m2_visual_qa_local`. |
| `M2_VISUAL_QA_BASE_URL` | Recommended (default `http://127.0.0.1:3100`, falls back to `E2E_BASE_URL`) | Running application origin. |
| `M2_VISUAL_QA_CHROMIUM_PATH` | Recommended (fallback `E2E_CHROMIUM_PATH`, `CHROMIUM_PATH`, then system candidates) | Chromium executable path, e.g. `/snap/bin/chromium`. |
| `M2_VISUAL_QA_OUTPUT_DIR` | Optional (default `docs/reports/m2-visual-qa/baseline`) | Capture destination. Relative paths resolve from the repository root. Use a separate candidate directory for M2 implementation evidence. |
| `M2_VISUAL_QA_MILESTONE` | Optional (default `M2-0`) | Value written to `manifest.json` `milestone` (for example `M2-1`). |
| `M2_VISUAL_QA_PURPOSE` | Optional | Value written to `manifest.json` `purpose` for candidate evidence runs. |
| `M2_VISUAL_QA_WRITE_DIFFS` | Optional (`1` enables) | Comparison script writes per-image diff PNGs under `<candidate>/diffs/`. |
| `M2_VISUAL_QA_MAX_CHANGED_RATIO` | Optional (`0..1`) | Comparison script exits non-zero when any compared image exceeds the changed-pixel ratio. |
| `M2_VISUAL_QA_BASELINE_DIR` / `M2_VISUAL_QA_CANDIDATE_DIR` | Optional for comparison | Alternative to positional directory arguments. |

The capture script never reads `.env`; pass variables explicitly so the database target is unambiguous. The running server's `DATABASE_URL` must match `M2_VISUAL_QA_DATABASE_URL`; the script verifies the fixture Workspace is visible through `/api/workspaces` after login and fails with an actionable message otherwise.

## 3. Exact capture commands

Run from the repository root (adjust user/paths for your host). The database name below is a safe disposable example.

### 3.1 Create and migrate a disposable database

```bash
DB_NAME="m2_visual_qa_local"
DB_URL="postgresql://$(whoami)@127.0.0.1:5432/${DB_NAME}"
dropdb -h 127.0.0.1 --if-exists "$DB_NAME"
createdb -h 127.0.0.1 "$DB_NAME"

DATABASE_URL="$DB_URL" DIRECT_URL="$DB_URL" \
  corepack pnpm --filter @paper-viewer/db exec prisma migrate deploy \
  --schema prisma/schema.prisma
```

### 3.2 Build and start the production application locally

Generate strong local-only secrets; `SESSION_COOKIE_SECURE=false` is only for this direct-HTTP local preview, never for a reachable deployment. Do not deploy this server publicly.

```bash
DB_URL="postgresql://$(whoami)@127.0.0.1:5432/m2_visual_qa_local"
export AUTH_SECRET="$(openssl rand -base64 48)"
export INGEST_API_KEY="$(openssl rand -hex 32)"

DATABASE_URL="$DB_URL" DIRECT_URL="$DB_URL" \
AUTH_SECRET="$AUTH_SECRET" INGEST_API_KEY="$INGEST_API_KEY" \
APP_URL="http://127.0.0.1:3100" NEXT_TELEMETRY_DISABLED=1 \
  corepack pnpm --filter @paper-viewer/web build

DATABASE_URL="$DB_URL" DIRECT_URL="$DB_URL" \
AUTH_SECRET="$AUTH_SECRET" INGEST_API_KEY="$INGEST_API_KEY" \
APP_URL="http://127.0.0.1:3100" SESSION_COOKIE_SECURE=false \
NEXT_TELEMETRY_DISABLED=1 \
GALAXY_OPENALEX_ENABLED=false GALAXY_CROSSREF_ENABLED=false \
GALAXY_ARXIV_ENABLED=false GALAXY_SEMANTIC_SCHOLAR_ENABLED=false \
  corepack pnpm --filter @paper-viewer/web exec next start -H 127.0.0.1 -p 3100
```

Wait for `http://127.0.0.1:3100/login` to return HTTP 200 in another shell.

### 3.3 Capture the matrix

Baseline/current run (default output `docs/reports/m2-visual-qa/baseline`):

```bash
M2_VISUAL_QA_DATABASE_URL="postgresql://$(whoami)@127.0.0.1:5432/m2_visual_qa_local" \
M2_VISUAL_QA_BASE_URL="http://127.0.0.1:3100" \
M2_VISUAL_QA_CHROMIUM_PATH="/snap/bin/chromium" \
  corepack pnpm --filter @paper-viewer/web exec tsx scripts/m2-visual-qa.ts
```

A later milestone candidate run (does not overwrite the baseline):

```bash
M2_VISUAL_QA_DATABASE_URL="postgresql://$(whoami)@127.0.0.1:5432/m2_visual_qa_local" \
M2_VISUAL_QA_BASE_URL="http://127.0.0.1:3100" \
M2_VISUAL_QA_CHROMIUM_PATH="/snap/bin/chromium" \
M2_VISUAL_QA_OUTPUT_DIR="docs/reports/m2-visual-qa/m2-1-candidate" \
  corepack pnpm --filter @paper-viewer/web exec tsx scripts/m2-visual-qa.ts
```

The script logs each capture, writes `<output>/manifest.json`, asserts every required dimension for both surfaces, and deletes its synthetic Workspace/users/papers in a `finally` block. If a run is killed before cleanup, drop and recreate the disposable database; never reuse it for non-QA work. Expected injected-error console entries are recorded in `manifest.json` (`galaxy-error`, `journey-error`, and the WebGL context warning in `journey-fallback`).

## 4. State reproduction

All states are produced by the committed harness; no manual fixture edits are required. The deterministic mechanisms are:

| State | Reproduction mechanism |
| --- | --- |
| Galaxy initial / overview / dense | Route `/w/{workspaceId}/galaxy?paperId={focalPaperId}&origin=library`; fixture has 20 canonical papers and 54 seeded relationships. Initial keeps focal selected; overview closes inspector (`Escape`) and resets camera. |
| Galaxy focused / camera transition | Click list node `PAPER p1`; click `galaxy-inspector-center`; capture transition at ~220 ms and settled state after ~900 ms. |
| Galaxy loading | Intercept `GET /api/w/{workspaceId}/galaxy?*` with a 2.5 s delay; capture the visible `role="status"` loading state. |
| Galaxy empty | Route `/w/{emptyWorkspaceId}/galaxy` (no focal paper, empty Workspace) and capture the search-guided empty state. |
| Galaxy error | Fulfill the neighborhood API with HTTP 500; capture the localized error/retry state. |
| Galaxy fallback | Init script makes `getContext("webgl"/"webgl2")` return null; capture the 2D SVG fallback and notice. |
| Journey initial / overview / dense | Route `/w/{workspaceId}/journey?journeyId={primaryJourneyId}&layout=shared`; elevated home camera with 4 paths, 29 resources, 7 shared resources. |
| Journey focused / camera transition | Click the hidden semantic node button for `PAPER:{focalPaperId}`; capture at ~300 ms and settled after ~1300 ms. |
| Journey camera perspectives | Fresh route load; click camera preset buttons `Top-down` then `Angled` (index 0/1 inside `camera-controls`), wait ~1.4 s each. |
| Journey loading | Init script delays client RSC fetches containing `/journey` by 3 s; navigate from `/today` via the shell Journey link and capture `loading.tsx` skeleton. |
| Journey empty | Route `/w/{emptyWorkspaceId}/journey`; capture `No research paths yet` overlay. |
| Journey error | Route `/w/{workspaceId}/journey?journeyId=missing-{run}`; capture route error boundary with retry. |
| Journey fallback | Init script disables WebGL; capture the localized notice and interactive 2D SVG carpet map (2D views remain available). |
| Mobile / RTL / reduced motion | New Playwright context at 390×844; `NEXT_LOCALE=fa` cookie + `html[dir=rtl]`; `reducedMotion: "reduce"` context option. |

## 5. Naming, storage and comparison

- **Location:** baseline artifacts live in `docs/reports/m2-visual-qa/baseline/`; the index/provenance note is [`docs/reports/m2-visual-qa/README.md`](../reports/m2-visual-qa/README.md). Candidate runs should use a milestone-specific directory under `docs/reports/m2-visual-qa/`.
- **Naming:** `[surface]-[state]-[viewport]-[locale].png`, lower-case kebab, e.g. `journey-camera-transition-desktop-en.png`, `galaxy-fallback-2d-desktop-en.png`. Additional state qualifiers may be appended before the viewport only when necessary; keep names stable across runs so comparisons pair automatically.
- **Manifest:** `manifest.json` is written with each capture directory and lists commit, timestamp, base URL, Chromium/WebGL renderer, viewport/locale/dir, overflow measurements, fixture counts, coverage mapping, and console/page errors.
- **Comparison command:**

```bash
M2_VISUAL_QA_CHROMIUM_PATH="/snap/bin/chromium" \
  corepack pnpm --filter @paper-viewer/web exec tsx scripts/compare-m2-visual-qa.ts \
  docs/reports/m2-visual-qa/baseline \
  docs/reports/m2-visual-qa/m2-1-candidate
```

The comparison script loads both images in Playwright Chromium, computes the fraction of pixels with any RGB channel delta > 8 and mean absolute difference, writes `<candidate>/comparison.json`, and reports missing files/dimension mismatches. Add `M2_VISUAL_QA_WRITE_DIFFS=1` for `diffs/*.png`; set `M2_VISUAL_QA_MAX_CHANGED_RATIO=0.15` (example) to fail on unexpected change. Comparing the baseline against itself is a useful tool smoke check and must report zero changed pixels.

## 6. Known nondeterministic rendering conditions

Record and account for these when reviewing comparison results:

1. **Software WebGL:** the validation host uses Chromium SwiftShader/llvmpipe (`ANGLE ... SwiftShader`). Frame timing, antialiasing, and transient camera-transition screenshots (`*-camera-transition-*`) vary between runs and hosts. Hardware-GPU rendering differs and must be validated separately.
2. **Journey dust positions (resolved in M2-2):** `apps/web/components/journey/journey-universe.ts` now uses a fixed-seed deterministic PRNG (`createSeededRandom`) for atmosphere dust. Placement is stable for a given quality tier; software-WebGL frame timing, timestamps and transition offsets remain nondeterministic as documented below.
3. **Timestamps:** the Journey path-rail footer renders `model.generatedAt` (snapshot time) in the current locale; this text changes between runs. The baseline fixture uses deterministic path creation timestamps for stable ordering, but snapshot generation time is runtime-derived.
4. **Transient animation frames:** camera-transition captures are taken at fixed time offsets after a trigger; easing progress depends on frame scheduling and software renderer speed. Use the settled states for structural comparisons and treat transition frames as qualitative evidence.
5. **Fonts/system rendering:** no web fonts are downloaded; system font rasterization and Chromium version affect pixel diffs. Keep the same Chromium executable and flags for before/after runs.
6. **Expected injected-error console entries:** error/fallback scenarios deliberately induce failures; `manifest.json` records those messages. Normal scenes should have no unexpected console/page errors.
7. **Random fixture identifiers:** Workspace/User/Paper IDs and URLs change per capture run and appear in `manifest.json`/URLs, not in visual composition; fixture titles and layout are stable.

## 7. Current baseline validation evidence

- Capture command completed with **25 PNGs**, all **13 required dimensions** for both Galaxy and Journey, `manifest.json` written, and fixture cleanup verified (`Workspace`/`Paper`/`User` counts returned to zero in the disposable database).
- Desktop captures are 1440×900, mobile captures are 390×844, device scale factor 1. Every capture reported `scrollWidth <= innerWidth` (no horizontal overflow).
- Chromium: `159.0.8154.58`; WebGL renderer: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)`.
- Baseline location: `docs/reports/m2-visual-qa/baseline/` (~11 MB total).
- Baseline commit: `ca744d6cd94f05485209dfc251ceb0e99aca2f03`.
- Comparison tool smoke check: copying the baseline to a separate directory and running `compare-m2-visual-qa.ts` compared 25/25 files, 0 changed pixels, 0 missing files, 0 dimension mismatches, and wrote `comparison.json`.
- Expected console/page errors recorded: 4 entries across the three injected failure scenarios (HTTP 500 Galaxy error, invalid Journey route error, disabled-WebGL context creation warning).
- Limitations: no hardware-GPU FPS claim; manual screen-reader sessions and physical touch devices were not available; loading skeleton/transition timing is host-dependent; runtime timestamp/transition-frame nondeterminism is documented above.

## 8. M2-2 Journey candidate extension

Setting `M2_VISUAL_QA_MILESTONE=M2-2` (or `M2_VISUAL_QA_JOURNEY_EXTENDED=1`) enables the M2-2 Journey evidence extension in
`apps/web/scripts/m2-visual-qa.ts`. It keeps the 25-image matrix and adds:

- `journey-path-focused-desktop-en.png` — focused researcher path with surrounding context and path-scope pill.
- `journey-shared-resource-selected-desktop-en.png` — shared canonical report with all participant paths in the inspector.
- `journey-context-loss-fallback-desktop-en.png` / `journey-context-restored-desktop-en.png` — real
  `WEBGL_lose_context` loss and restore over the interactive 2D fallback map.
- `journey-tablet-overview-en.png` / `journey-tablet-focused-selected-en.png` — 768×1024 tablet layouts.
- `journey-reduced-motion-focused-desktop-en.png` — reduced-motion focused landing.

`manifest.json` additionally records `journeyEvidence`: establishing/focused/path-focus/shared/tablet/reduced-motion
metrics from `data-journey-*` attributes (camera elevation/distance, visible node ratio, draw calls, triangles,
geometries, textures, scene init time, context state), 5-second local rAF frame statistics, Escape-return and
context-loss/restore measurements, and axe-core scans for desktop EN overview/focus, mobile EN, Persian RTL and
WebGL fallback. In extended mode the harness fails if establishing elevation is below 45°, fewer than 65% / 6 nodes are
visible, shared selection lists fewer than two participants, path focus does not use the eased transition, context
restore fails to re-render, or axe reports a violation. Performance numbers are local headless Chromium software WebGL
(SwiftShader/llvmpipe), never hardware-GPU claims.

M2-2 candidate output: `docs/reports/m2-visual-qa/m2-2-candidate/` (32 captures + `manifest.json` + `comparison.json`).

## 9. M2-3 Light/Dark/System theme matrix

Setting `M2_VISUAL_QA_MILESTONE=M2-3` runs the product-wide appearance matrix instead of the legacy 25-image
Galaxy/Journey baseline matrix. It keeps the same disposable fixture (`m2_visual_qa_local`) and production build, and
writes `manifest.json` with `themeEvidence`.

### 9.1 Capture command

```bash
M2_VISUAL_QA_DATABASE_URL="postgresql://$(whoami)@127.0.0.1:5432/m2_visual_qa_local" \
M2_VISUAL_QA_BASE_URL="http://127.0.0.1:3100" \
M2_VISUAL_QA_CHROMIUM_PATH="/snap/bin/chromium" \
M2_VISUAL_QA_OUTPUT_DIR="docs/reports/m2-visual-qa/m2-3-candidate" \
M2_VISUAL_QA_MILESTONE="M2-3" \
M2_VISUAL_QA_PURPOSE="Unified design system Light/Dark/System candidate" \
  corepack pnpm --filter @paper-viewer/web exec tsx scripts/m2-visual-qa.ts
```

The harness sets the `RF_THEME` cookie per context (and Playwright `colorScheme` for System/OS cases), seeds the canonical
fixture, captures both themes, and deletes the fixture in `finally`.

### 9.2 Matrix (43 captures)

- **Authentication:** `auth-signin-desktop-en-{light,dark}.png`, `auth-signup-desktop-en-{light,dark}.png` (unauthenticated).
- **Workstation/settings:** `workstation-overview-desktop-en-{light,dark}.png`,
  `command-dialog-desktop-en-{light,dark}.png` (Ctrl+K dialog), `settings-general-desktop-en-{light,dark}.png`
  (appearance control), `tasks-desktop-en-{light,dark}.png`, `library-desktop-en-{light,dark}.png`,
  `reports-desktop-en-{light,dark}.png`, `agent-desktop-en-{light,dark}.png`,
  `document-viewer-desktop-en-{light,dark}.png` (transient no-LLM toast dismissed before capture).
- **Galaxy:** `galaxy-overview-desktop-en-{light,dark}.png`, `galaxy-focused-selected-desktop-en-{light,dark}.png`.
- **Journey:** `journey-overview-desktop-en-{light,dark}.png`, `journey-focused-path-desktop-en-{light,dark}.png`,
  `journey-shared-resource-desktop-en-{light,dark}.png`, `journey-empty-desktop-en-{light,dark}.png`,
  `journey-error-desktop-en-{light,dark}.png`.
- **Responsive/RTL:** `mobile-navigation-mobile-en-{light,dark}.png` (390×844 slide-over),
  `workstation-rtl-desktop-fa-{light,dark}.png`, `journey-rtl-desktop-fa-{light,dark}.png`.
- **System:** `workstation-system-os-{light,dark}-desktop-en.png` (cookie `system` + OS light/dark),
  `journey-os-switch-dark-desktop-en.png` (OS light→dark change while System is active, preserving Journey selection and
  camera distance).

`manifest.json` records `theme`, `resolvedTheme`, overflow, URL, viewport, locale and description per capture, plus
`themeEvidence`:

- `themeSwitch`: measured latency and no-reload state for clicking Light/Dark in Settings → General.
- `osThemeSwitch`: Journey and Galaxy before/after OS preference changes while System is selected (camera distance,
  selected label, selected paper, inspector title, canvas visibility, theme/preference attributes).
- `axe`: six representative states per theme (`auth-signin`, `workstation`, `settings`, `galaxy`, `journey`,
  `journey-fallback`) scanned with axe-core WCAG 2 A/AA + 2.1/2.2 AA tags. Any violation fails the harness.
- `captures`: total/theme summary and Journey metrics per theme.

### 9.3 Theme comparison

```bash
M2_VISUAL_QA_CHROMIUM_PATH="/snap/bin/chromium" \
  corepack pnpm --filter @paper-viewer/web exec tsx scripts/compare-m2-3-themes.ts \
  docs/reports/m2-visual-qa/m2-3-candidate
```

`compare-m2-3-themes.ts` pairs every `*-light.png` with `*-dark.png` (plus the System OS pair), computes changed-pixel
ratio, mean absolute difference and mean luminance using Playwright Chromium canvas access, and writes
`theme-comparison.json`. High changed ratios are expected because Day and Night are intentionally distinct
art-directed environments; mean luminance confirms Day Mode is lighter for every paired surface.

### 9.4 Known M2-3 nondeterminism / expected console entries

- Software WebGL, fixture IDs, transition frames and runtime snapshot timestamps remain nondeterministic as documented in
  §6; settled-state pairs are compared, not transition frames.
- Expected console entries in M2-3 mode: 502 from the fixture's no-LLM on-demand paper analysis (document viewer, per
  theme), Server Components error boundary logs from the deliberate invalid Journey route (per theme), and the
  disabled-WebGL context warning in the two fallback axe scans. Normal surfaces produce none.


## Final M2-4 run record (2026-12-18)

The final candidate capture used production Next.js 16.5.3, Node 24.24.0, React 19.2.7 and a fresh disposable
PostgreSQL 16 database (`m2_visual_qa_m2_4_experience_demo`, 83 migrations) with `NEXT_PUBLIC_AUTO_GENERATE_INTRO=off`
and external providers/Agent disabled. Run the harness with `M2_VISUAL_QA_DATABASE_URL`, `M2_VISUAL_QA_BASE_URL` and
`M2_VISUAL_QA_CHROMIUM_PATH`; regenerate theme pairs with `scripts/compare-m2-3-themes.ts <candidate-dir>`; record the
walkthrough with `scripts/m2-4-walkthrough-video.ts` and convert to 1440×900 30 fps H.264/AAC MP4 with ffmpeg. Final
results: 134 captures, 27 axe scans with 0 violations, 0 horizontal-overflow captures, 0 unexpected console errors,
61/61 Light/Dark pairs compared, 6-locale/RTL checks, Journey→Galaxy→return context preserved, and a verified 86.038 s
walkthrough asset replacement. See [`M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`](../reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md)
for the full evidence and documented limitations (software WebGL only; no manual screen-reader/touch/Firefox/WebKit;
no local MinIO/Docker or live Agent OCI).
