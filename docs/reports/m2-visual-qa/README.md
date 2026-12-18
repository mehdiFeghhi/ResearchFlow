# M2 Visual QA — Baseline Evidence

**Milestone:** M2-0 Visual Design Contract and QA Baseline
**Captured from:** commit `ca744d6cd94f05485209dfc251ceb0e99aca2f03` (M1 authoritative baseline `8eba83571cc8d1f8638f15b381ab33190095e048`)
**Date:** 2026-12-17
**Harness:** `apps/web/scripts/m2-visual-qa.ts`; comparison helper: `apps/web/scripts/compare-m2-visual-qa.ts`
**Runbook:** [`docs/product/M2-VISUAL-QA-WORKFLOW.md`](../../product/M2-VISUAL-QA-WORKFLOW.md)
**Contract:** [`docs/product/M2-VISUAL-DESIGN-CONTRACT.md`](../../product/M2-VISUAL-DESIGN-CONTRACT.md)

This directory retains the persistent before-state visual QA baseline for the M2 redesign. The images are real captures from the running M1 application against a disposable seeded PostgreSQL Workspace, not mockups. They document the current M1 visual baseline and are not a claim that the M2 visual redesign has been implemented.

## Baseline contents

- `baseline/` — 25 PNG captures (desktop 1440×900, mobile 390×844, device scale factor 1) plus `manifest.json`.
- The manifest records each capture's surface, state, dimensions, viewport, locale, `dir`, URL, horizontal-overflow measurement, fixture counts, Chromium version, WebGL renderer, coverage mapping and observed console/page errors.

| File | Surface | State / purpose |
| --- | --- | --- |
| `galaxy-initial-desktop-en.png` | Galaxy | Initial dense neighborhood (20 papers), focal selected, inspector/list open |
| `galaxy-camera-transition-desktop-en.png` | Galaxy | Transient mid-transition while approaching selected neighbor |
| `galaxy-focused-selected-desktop-en.png` | Galaxy | Selected neighbor after camera settle with inspector metadata/provenance |
| `galaxy-overview-dense-desktop-en.png` | Galaxy | Overview with inspector closed and camera reset; dense relationship field |
| `galaxy-loading-desktop-en.png` | Galaxy | Loading state with delayed neighborhood request |
| `galaxy-empty-desktop-en.png` | Galaxy | Empty Workspace direct-entry state with search panel |
| `galaxy-error-desktop-en.png` | Galaxy | Localized error/retry state after injected HTTP 500 |
| `galaxy-fallback-2d-desktop-en.png` | Galaxy | 2D SVG fallback when WebGL is unavailable |
| `galaxy-reduced-motion-overview-desktop-en.png` | Galaxy | Overview under `prefers-reduced-motion: reduce` |
| `galaxy-mobile-initial-en.png` | Galaxy | Mobile 390×844 initial view |
| `galaxy-mobile-panel-en.png` | Galaxy | Mobile paper-list panel open |
| `galaxy-rtl-overview-desktop-fa.png` | Galaxy | Persian RTL overview |
| `journey-initial-overview-desktop-en.png` | Journey | Elevated overview: 2 Journeys, 4 paths, 29 resources, 7 shared resources |
| `journey-camera-transition-desktop-en.png` | Journey | Transient approach after selecting shared focal paper |
| `journey-focused-selected-desktop-en.png` | Journey | Focused shared paper with details and Galaxy portal |
| `journey-camera-top-overview-desktop-en.png` | Journey | Top-down camera preset |
| `journey-camera-angled-overview-desktop-en.png` | Journey | Angled camera preset |
| `journey-loading-desktop-en.png` | Journey | Route loading skeleton during delayed client navigation |
| `journey-empty-desktop-en.png` | Journey | Empty Workspace with no research paths |
| `journey-error-desktop-en.png` | Journey | Route error boundary for deliberately invalid Journey id |
| `journey-fallback-webgl-desktop-en.png` | Journey | WebGL-unavailable fallback message (2D views remain available) |
| `journey-reduced-motion-overview-desktop-en.png` | Journey | Overview under `prefers-reduced-motion: reduce` |
| `journey-mobile-overview-en.png` | Journey | Mobile 390×844 overview |
| `journey-mobile-focused-selected-en.png` | Journey | Mobile selected shared paper with details sheet |
| `journey-rtl-overview-desktop-fa.png` | Journey | Persian RTL overview |

## Capture environment and provenance

- **Application:** production Next.js build of the current commit, started locally against a disposable PostgreSQL database named `m2_visual_qa_local` (82 migrations applied).
- **Fixture:** synthetic `M2 Visual QA Research Collective` Workspace (20 canonical papers, 54 seeded Galaxy relationships across all eight types, 2 independent Journeys, 4 researcher-owned Journey paths, 29 unique canonical resources, 7 shared resources) and `M2 Visual QA Empty Workspace`; synthetic users and fixture data were deleted after capture.
- **Browser:** system Chromium `159.0.8154.58` driven headless by Playwright with `--use-gl=swiftshader --enable-webgl --ignore-gpu-blocklist`; WebGL renderer reported `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)`. No hardware-GPU performance is claimed.
- **External providers:** disabled for deterministic internal-Library exploration.
- **Errors:** `manifest.json` records four expected console/page messages from the injected failure scenarios (`galaxy-error`, `journey-error`, and the disabled-WebGL warning in `journey-fallback`); normal scenes produced none.

## M2-0 validation record

- `corepack pnpm --filter @paper-viewer/web lint` (`tsc -p tsconfig.json --noEmit`) — passed.
- `corepack pnpm --filter @paper-viewer/web exec vitest run components/galaxy/galaxy-explorer.test.tsx components/galaxy/galaxy-portal.test.tsx components/journey/journey-model.test.ts lib/galaxy/relationships.test.ts lib/galaxy/providers.test.ts lib/galaxy/semantic.test.ts lib/galaxy/cache-config.test.ts` — 7 files / 69 tests passed.
- `corepack pnpm --filter @paper-viewer/web exec vitest run app/messages.test.ts` — 13 tests passed (six-locale key/placeholder parity unchanged).
- Playwright against the disposable database/production build: `tests/galaxy.spec.ts tests/journey.spec.ts --grep-invert "Visual QA screenshots"` — 10 passed; `tests/journey-positioning-report.spec.ts` — 3 passed. The existing Galaxy visual-screenshot test was intentionally not run so tracked M1 screenshots were not rewritten.
- Production build (`corepack pnpm --filter @paper-viewer/web build`) — passed on the disposable database configuration.
- `m2-visual-qa.ts` capture — 25 captures, all 13 required dimensions covered, manifest written, fixture cleanup verified; all captures reported `scrollWidth <= innerWidth`.
- `compare-m2-visual-qa.ts` baseline-vs-copy self-check — 25/25 compared, 0 changed, 0 missing, 0 dimension mismatches.

## M2-1 candidate evidence

The M2-1 Galaxy redesign candidate captures are stored in [`m2-1-candidate/`](./m2-1-candidate/) with `manifest.json`
and `comparison.json`. The full M2-1 capture run used the same 25-image matrix and fixture as the baseline; **12 Galaxy
redesign PNGs are retained**, while the 13 Journey captures from that run (the surface M2-1 did not redesign) were
pruned during the 2026-12-18 repository consolidation as intermediate evidence. `manifest.json` and `comparison.json`
remain intact as the machine-readable record of the complete 25-capture run. The implementation report is
[`M2-1-GALAXY-REDESIGN-REPORT.md`](./M2-1-GALAXY-REDESIGN-REPORT.md). The baseline directory remains unchanged as the
before-state reference.

## M2-2 Journey candidate evidence

The M2-2 Research Journey redesign candidate is stored in [`m2-2-candidate/`](./m2-2-candidate/) with `manifest.json`
and `comparison.json`. The full M2-2 capture run preserved the same canonical fixture and 25-image matrix and added
seven Journey-focused captures (path focus, shared-resource selection, tablet overview/focused, reduced-motion focused,
context-loss fallback and context-restored scene). **20 Journey redesign PNGs are retained**, while the 12 Galaxy
captures from that run (the surface M2-2 did not redesign) were pruned during the 2026-12-18 repository consolidation
as intermediate evidence; `manifest.json`, `comparison.json`, `comparison-vs-baseline.json` and
`comparison-vs-m2-1.json` remain intact as the machine-readable record of the complete 32-capture run. The manifest
adds `journeyEvidence` metrics, frame statistics, axe scans and context-loss/restore results. The implementation report
is [`M2-2-JOURNEY-REDESIGN-REPORT.md`](./M2-2-JOURNEY-REDESIGN-REPORT.md). The M2-0 baseline, M2-1 Galaxy candidate
and authentication evidence remain unchanged as historical references.

## M2-3 design-system theme candidate evidence

The M2-3 unified design-system candidate is stored in [`m2-3-candidate/`](./m2-3-candidate/) with `manifest.json`,
`theme-comparison.json` and 43 Light/Dark/System captures (authentication, workstation, settings/appearance, tasks,
library, reports, Agent, document viewer, Galaxy, Journey, mobile navigation, Persian RTL, empty/error and System mode).
The manifest includes `themeEvidence` (theme-switch latency, OS-change state preservation, per-theme Journey metrics and
12 axe scans). Implementation report: [`M2-3-DESIGN-SYSTEM-REPORT.md`](./M2-3-DESIGN-SYSTEM-REPORT.md). Historical
M2-0 baseline, retained M2-1 Galaxy candidate, retained M2-2 Journey candidate and authentication evidence remain
unchanged apart from the documented pruning of non-milestone intermediate captures.

## M2-4 final product walkthrough candidate evidence

The final M2-4 product candidate is stored in [`m2-4-candidate/`](./m2-4-candidate/) and was captured on
`2026-12-18T03:50:23Z` from the final code merge commit `a38f9e2384e73b93a42ecbebe7770728754416b0` using
`apps/web/scripts/m2-4-visual-qa.ts` against production Next.js 16.5.3, Node 24.24.0 and a fresh disposable
PostgreSQL 16 demo database with all 83 migrations. It contains 134 PNG captures across 21 surfaces/52 states
(desktop 1440×900, tablet 768×1024, mobile 390×844; Light/Dark/System; six locales and Persian/Arabic RTL), plus
`manifest.json`, `coverage-matrix.json`, `responsive-results.json`, `accessibility-results.json` (27 axe scans,
0 violation types) and `theme-comparison.json` (61/61 pairs compared, 0 dimension mismatches, lighter Day Mode for
every pair). The manifest records 0 horizontal-overflow captures, 0 unexpected console errors (6 expected injected
errors), theme persistence/OS-change state preservation, Journey→Galaxy→return context preservation, keyboard,
reduced-motion and forced-colors evidence, and software-WebGL performance statistics (no hardware-GPU claim).
The replacement walkthrough video was recorded with `apps/web/scripts/m2-4-walkthrough-video.ts` and published to
the existing `docs-walkthrough-2026-12` asset (`researchflow-walkthrough.mp4`). Report:
[`M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`](./M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md); media provenance:
[`docs/media/README.md`](../../media/README.md).

## Comparison and limitations

- Run a later milestone capture into a separate directory (for example `docs/reports/m2-visual-qa/m2-1-candidate/`) and use `scripts/compare-m2-visual-qa.ts` to produce `comparison.json`; optional diff PNGs are written under `<candidate>/diffs/`.
- Nondeterministic conditions are documented in the workflow guide: software WebGL frame timing, Journey dust positions using `Math.random()`, runtime `generatedAt` timestamps, system font rasterization, and fixed-offset camera-transition captures.
- Historical M1 visual evidence in `docs/reports/galaxy-visual-qa/` and historical M1-era audit captures remain preserved in Git history/archives. The M2-4 final capture replaced the current product screenshots in `docs/media/screenshots/` (20 refreshed captures) and the `docs-walkthrough-2026-12` primary walkthrough asset; two subjects not produced by the local M2-4 fixture (`09-document-intelligence.png`, `15-agent-conversation.png`) are retained historical captures and are marked in `docs/media/README.md`.
