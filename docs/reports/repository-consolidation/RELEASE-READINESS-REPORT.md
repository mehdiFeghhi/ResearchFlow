# ResearchFlow — Final Product Regression and Release Readiness Report

**Date:** 2026-12-18
**Integrated baseline under test:** `54e0cbe08cfc26352665494c924f7a71ad397528` (`origin/main`) + branch `feat/repository-consolidation-release-readiness` changes
**Environment:** Linux host (12 logical CPUs), Node.js `v24.13.0`, pnpm `10.30.3`, PostgreSQL 16 (local disposable databases), Chromium `159.0.8154.58` (system snap, headless)

This report distinguishes automated validation from manual validation. No product feature or redesign was introduced; the only product-code changes are two small release-quality fixes described in §4.

---

## 1. Test inventory and results

### 1.1 Static checks, schema and migrations

| Check | Command | Result |
|---|---|---|
| Workspace typecheck/lint | `pnpm -r lint` (`tsc --noEmit` for core, storage, db, web) | **PASS** (exit 0) |
| Prisma generate | `pnpm --filter @paper-viewer/db prisma:generate` | **PASS** |
| Prisma validate | `pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma` | **PASS** (“schema is valid”) |
| Fresh migrations (disposable DBs) | `prisma migrate deploy` on 3 disposable DBs | **PASS** — 83 migrations, 83 applied, 0 failed |
| Migration status / drift | `prisma migrate status`; `prisma migrate diff --exit-code` | **PASS** — up to date; “No difference detected.” |
| Production build | `pnpm --filter @paper-viewer/web build` | **PASS** (exit 0) |
| Formatting / diff whitespace | `git diff --check`; no formatter script is configured in the repo | **PASS** (no whitespace errors) |

### 1.2 Unit, component, DB-gated and Python suites

| Suite | Command / scope | Result |
|---|---|---|
| Standard unit/component (all workspaces) | `pnpm -r test` | **PASS** — packages/storage 2 files / 2 tests; packages/core 25 files / 246 tests; packages/db 17 files / 110 tests passed (205 skipped without DB env); apps/web 228 files / 1,895 tests passed (549 skipped without DB env). Totals: **272 files / 2,253 tests passed, 754 skipped**. |
| DB-gated `packages/db` | `vitest run --maxWorkers=1 --no-file-parallelism` with disposable DB env | **PASS** — 32 files / 314 tests passed; upgrade suite separately with correctly named disposable DB (`rf_consolidation_p3t01_upgrade_test`): 1 file / 1 test passed → **33 files / 315 tests passed**. |
| DB-gated `apps/web` | `vitest run --maxWorkers=1 --no-file-parallelism` with disposable DB env | **PASS** — **274 files / 2,412 tests passed**, 8 files / 32 skipped (explicit opt-in/integration skips). |
| Python Hermes plugin contract | `python3 -m unittest discover -s services/hermes-plugin/tests -v` | **PASS** — 11 tests, 1 skipped. |
| Python embedding service contract | `cd services/embedding-service && python3 -m unittest discover -s tests -v` | **PASS** — 25 tests, 4 skipped. |
| Container policy evaluator | `python3 -m unittest discover -s deploy/scripts -p 'test_*.py' -v` | **PASS** — 6 tests. |

The standard run's skipped tests are the DB-gated/opt-in suites; the DB-gated run above exercised them against fresh migrated databases. Opt-in live external-provider/paid-service tests remain skipped by design.

### 1.3 Playwright E2E

All runs used the production `next start` build against disposable PostgreSQL databases, Chromium `159.0.8154.58`, with external scholarly providers disabled. Total `tests/*.spec.ts` inventory: **65 spec files** (many are opt-in/live or legacy).

| Suite | Command | Result |
|---|---|---|
| M2 auth/theme/Galaxy/Journey core | `playwright test tests/auth-experience.spec.ts tests/auth.spec.ts tests/theme-system.spec.ts tests/galaxy.spec.ts tests/journey.spec.ts tests/journey-redesign.spec.ts tests/journey-positioning-report.spec.ts --grep-invert "Visual QA screenshots" --workers=1` | **PASS — 32/32** (auth experience 6, auth 2, theme-system 3, Galaxy 5, Journey bounded 5, Journey redesign 8, Journey positioning/report 3). Re-run on the final consolidated tree after the task-panel/theme-provider fixes: **32 passed (3.2 min)**. |
| Real PDF rendering + workspace isolation | `playwright test tests/preview-pdf.spec.ts tests/pdf-reader-completion.spec.ts tests/pdf-zoom.spec.ts tests/workspace-isolation.spec.ts --workers=1` | **PASS — 19/19** (PDF preview/zoom/completion 7 tests; workspace isolation/authorization 12 tests). |
| Activity/time/members/projects/researchers/topics/tasks batch | `playwright test tests/activity-journal.spec.ts tests/time-tracking-ux.spec.ts tests/members-page.spec.ts tests/task-draft-safety.spec.ts tests/project-manager.spec.ts tests/project-filing.spec.ts tests/researchers.spec.ts tests/topics.spec.ts tests/topics-security.spec.ts --workers=1` | **33 passed; 3 failed; 6 did not run** (serial abort). See findings §3. After the task-panel fix, the task/project surface was rerun: `task-manager.spec.ts` **6/6 passed** and `research-task-board.spec.ts` passed; `task-draft-safety.spec.ts` passed 8/8 in one run and later repeated `A -> B -> A` passed 2/5 (intermittent Node 24 runtime issue, §3). |

#### M2-3 visual QA harness (product-wide theme/RTL/a11y capture)

Command: `M2_VISUAL_QA_MILESTONE=M2-3 ... tsx scripts/m2-visual-qa.ts` against a fresh migrated disposable database and production build (output written only to `/tmp/opencode/rf-m2-capture`, not committed; discarded as a temporary run artifact).

| Check | Result |
|---|---|
| Captures | **43 PNGs** (20 Light, 20 Dark, 3 System) across authentication, workstation/overview, command dialog, appearance settings, tasks, library, reports, Agent, document viewer, Galaxy, Journey, mobile navigation, Persian RTL, empty/error and System OS captures |
| Axe scans | **12 scans (6 Light + 6 Dark) — 0 violations** |
| Horizontal overflow | **0 captures** with `scrollWidth > innerWidth` (desktop 1440×900, tablet 768×1024, mobile 390×844) |
| Theme switching | Light→Dark 50 ms, Dark→Light 51 ms, `reloaded: false`, preference/current status updated in place |
| OS change in System mode | Journey camera distance preserved 34.0, selected label opacity 1, theme changed light→dark; Galaxy paper/inspector/canvas preserved, theme changed dark→light |
| Console/page errors | 8 expected entries only (on-demand paper-analysis 502 in document viewer per theme ×2, deliberate invalid Journey route error boundary per theme ×2, disabled-WebGL warnings in fallback axe scans ×2; total 8 as documented in M2-3 report); no unexpected normal-flow errors |
| Browser / WebGL | Chromium 159 headless; renderer `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)` — software only |

**Real stored PDF fixtures:** `apps/web/tests/fixtures/sample-paper.pdf` and `multipage-paper.pdf` are real PDF fixtures. `preview-pdf`, `pdf-reader-completion`, and `pdf-zoom` exercise real pdf.js page rendering, zooming and navigation using these stored bytes (test-only route interception of the authenticated PDF routes); this is real PDF rendering coverage, not metadata-only. S3/MinIO-backed private PDF storage/annotation workflows were **not** run locally because no MinIO/S3 server was available.

---

## 2. Product surface coverage review

| Area | Automated / visual evidence in this milestone | Notes |
|---|---|---|
| Authentication | auth.spec (2), auth-experience.spec (6), theme-system SSR/theme, auth Light/Dark screenshots, axe | Includes password/sign-in/sign-up threshold, keyboard order/focus, reduced motion, RTL mobile/desktop. |
| Workspace navigation | M2 capture workstation/mobile/RTL; workspace-isolation (12); unit/component suites | Mobile navigation Light/Dark captured; workspace isolation/authorization verified. |
| Today / Workstation | M2 capture Light/Dark/System/RTL; unit tests; `today-save` not separately run | Main overview covered. |
| Projects and tasks | project-manager (7), project-filing (5), task-manager (6 after fix), task-draft-safety (8 targeted; intermittent under Node 24), research-task-board, task-manager/tasks Light/Dark captures | Task panel URL sync race fixed. |
| Library | M2 capture Light/Dark + RTL/mobile; full unit/DB suites; Galaxy/library specs; PDF reader specs | Library filters suites not all rerun; unit/DB coverage passed. |
| Galaxy | Galaxy E2E 5/5 (Library/Journey entry, portal, providers-off, identity), Galaxy theme tests, M2 Light/Dark captures, axe, fallback | Software WebGL only; 2D SVG fallback verified. |
| Research Journey | Journey bounded 5/5, Journey redesign 8/8, Journey positioning/report 3/3, RTL/mobile/tablet/reduced-motion/context-loss/WebGL-unavailable tests, Light/Dark captures, axe | Scene lifecycle 10-cycle mount/unmount test passed; no hardware-GPU FPS claim. |
| Document Viewer / PDF | preview-pdf + pdf-reader-completion + pdf-zoom (7/7) using real stored PDF fixtures; Light/Dark document-viewer capture; unit/DB suites | Source PDF pages intentionally not re-themed; not S3-backed locally. |
| Agents | Agent Light/Dark captures, axe; unit suites; Agent E2E specs are opt-in/runtime-gated (`M9B*`/`M9D*`) and not run | No live LLM/Hermes runtime claimed. |
| Reports and deliverables | M2 capture Light/Dark; unit/DB suites; task deliverable/discussion in task-manager checks | — |
| Time tracking | activity-journal (2) + time-tracking-ux (3) passed in batch; unit/DB suites; timer bar tokens | — |
| Settings | Appearance Light/Dark capture + theme-system E2E; unit suites | Other settings subpages share semantic tokens; not each individually screenshot-captured. |
| Administration | Unit/route suites; admin pages inherit semantic tokens; no individual screenshots | M2-3 documented representative coverage limitation; admin E2E not separately run in this batch. |
| Researchers | researchers.spec 2 legacy failures (stale selectors) + remaining tests pass | See remaining issues §3; not caused by this milestone's code changes. |
| Topics / websites | topics + topics-security (7 passed in batch); unit/DB suites; website specs not rerun (MinIO/browser rendering env needed) | Website surfaces covered by existing suites/CI, not locally re-run end-to-end. |
| Activity and profile | activity-journal passed; M2 tokens; unit/DB suites; profile language switching in earlier M1 evidence | — |
| Forms/dialogs/menus/empty/loading/error | M2 command-dialog, settings, Galaxy/Journey loading/empty/error captures; axe; component tests | Reduced motion, keyboard focus and theme tokens tested in unit + auth/theme E2E. |
| Light/Dark/System themes | 43 captures, 12 axe scans, theme-system E2E, token contrast tests, OS-change state preservation | No forced-colors manual OS session; CSS forced-colors fallback exists. |
| RTL/LTR and locales | Persian RTL captures and E2E; six catalog key/placeholder parity tests (13 tests) | Screenshots cover English LTR + Persian RTL; Arabic/Chinese/French/German covered by catalog parity, not separate theme screenshots. |

---

## 3. Regression findings, remaining issues and limitations

### 3.1 Fixed during this milestone

1. **Task panel URL/state race (`apps/web/components/research-task-panel.tsx`)** — The list URL sync ran in a passive effect after filter/view changes (`history.replaceState`), which could overwrite a task-selection navigation started immediately after a filter clear/search. This caused `task-manager.spec.ts` to fail with URL `?view=table` (losing `task=`) and intermittent task-selection/draft failures. Fixed by syncing the list URL synchronously from the view/filter event handlers with the current `task` query preserved, and never rewriting the URL during initial hydration. After the fix, `task-manager.spec.ts` **6/6 passed** and `research-task-board.spec.ts` passed.
2. **Hydration testability/fixture hardening** — Added `data-rf-hydrated="true"` on `<html>` when the root client theme provider commits hydration (`theme-provider.tsx`), and `tests/stable-test.ts` waits for that marker after document navigations. This removes the fixed-timeout guess for production hydration and prevents false strict-mode duplicate-tree failures. It does not change visual behavior.
3. **Artifact retention** — 25 redundant intermediate M2 candidate PNGs removed and reports/README updated (see `ARTIFACT-AUDIT.md`); no product behavior change.

No other product regressions were introduced; all pre-existing product code was preserved except the task-panel fix and hydration marker above.

### 3.2 Remaining issues / pre-existing failures

- **P1 — Node.js 24 production-server RSC/navigation instability (environment/runtime finding).** During local production E2E on Node `v24.13.0`, `task-draft-safety.spec.ts` (`A -> B -> A does not carry the draft back`) is intermittent (2/5 passes in a repeat run; 1 failure in the combined batch; 8/8 passed once after the task-panel fix). The failing repetition shows the target RSC request issued but no `history.pushState`/route commit; the local `next start` server logs `TypeError: controller[kState].transformAlgorithm is not a function` (digest `1243880641`) after login/page streaming. CI and the production Docker image use Node 22; local `pnpm` typecheck, unit, DB-gated, build and M2 visual capture all pass on Node 24.13. This needs a Node 22 vs Node 24 compatibility check or a documented Node 22 requirement before claiming Node 24 production-server support.
- **P3 — Pre-existing stale legacy E2E selectors (`tests/researchers.spec.ts`)**: 2 failures in the non-canonical researchers spec: (a) expects a link “研究者” in `header nav`, while the current shell renders navigation in the sidebar/“主导航”; (b) expects a button named “返回” on a paper opened in a new tab from Researchers. Product behavior and authorization are covered by unit/API suites; these stale tests were not modified in this consolidation milestone (product code is unchanged from `origin/main` for Researchers).
- **P3 — Remaining `task-draft-safety` flake** as above (Node 24 runtime).
- **Coverage limitations (not failures):**
  - No manual screen-reader, physical touch-device, forced-colors OS, Firefox or WebKit session was performed. Automated axe (12 scans, 0 violations), token contrast tests, keyboard/focus, reduced-motion and RTL checks passed on Chromium.
  - M2 visual evidence is representative (43 Light/Dark/System captures), not every admin/website/researcher/topic/settings subpage individually captured; those surfaces inherit semantic tokens and are covered by unit/DB suites.
  - Local run had no Docker and no MinIO/S3; container/Compose behavior relies on CI Deployment smoke and M1 evidence. Private S3 PDF storage E2E not locally rerun; PDF rendering used real stored fixtures with test-only route interception.
  - Full M1 canonical 47-test suite (which also includes website rendering/MinIO scenarios) was not rerun locally in one command; the M2 core 32, PDF/isolation 19, and batch suites above cover the release-critical surfaces. Website-browser rendering specifically requires `WEBSITE_BROWSER_RENDERING=on` and MinIO in the canonical harness.
  - No hardware-GPU performance claim: all WebGL measurements are headless Chromium SwiftShader software renderer; no FPS/frame-time claim on real GPUs.
  - External providers (OpenAlex/Crossref/arXiv/Semantic Scholar), live LLM, live email and real embedding inference were not live-tested in this milestone; deterministic adapter/contract/unit tests passed.

---

## 4. Security and dependency findings

- `pnpm audit --prod --audit-level high` → **exit 0, “No known vulnerabilities found.”** No dependency changes were introduced.
- GitHub API checks at audit time: **0 open Dependabot alerts**, **0 open code-scanning alerts**, **0 open issues**, **0 open PRs** (before this PR).
- Inherited M1 container scan disposition: app image **0 CRITICAL / 10 accepted HIGH Debian findings**, each with owner `release-manager` and review-by `2027-03-31` in `deploy/security/image-scan-exceptions.json` (not resolved; accepted risk with expiry). Qdrant v1.20.3 built from SHA-256-pinned static musl asset (PR #40). CI Deployment smoke builds/scans the image and runs the policy gate on this PR.
- Existing accepted security/operations risks (documented in M1 reports, not new): bootstrap claim-before-exposure operator duty; optional website Chromium `--no-sandbox` off by default; in-process single-node rate limits / proxy XFF trust; legacy settings workspace ambiguity; Agent production excluded for v0.1.0 and OCI image mismatch note.
- No secrets, `.env`, tokens, private keys, or local environment files were committed or included in reports.

---

## 5. Accessibility limitations

- Automated: 12 axe scans in Light and Dark across auth, workstation, settings, Galaxy, Journey and Journey fallback: **0 violations**; theme-token WCAG AA contrast tests; auth keyboard order/focus visibility; reduced-motion assertions; RTL no-overflow captures; theme/System preferences persistence tests.
- Not performed: manual screen-reader (NVDA/VoiceOver) session, physical mobile/touch testing, forced-colors OS session, Firefox/WebKit accessibility validation, and a formal multi-hour usability/fatigue study. These remain documented limitations in the M2-3 report and are not claimed resolved.

---

## 6. Browser and device coverage

| Dimension | Covered | Not covered |
|---|---|---|
| Browser engine | Chromium `159.0.8154.58` headless (Playwright) | Firefox, WebKit/Safari, real Safari/iOS |
| Viewports | Desktop 1440×900, tablet 768×1024, mobile 390×844 (plus 360 px in historical evidence) | Physical devices; intermediate widths beyond tested specs |
| Locales/direction | English LTR, Persian RTL in visual/E2E; six catalogs (`ar`, `de`, `en`, `fa`, `fr`, `zh`) key/placeholder parity | Individual theme screenshots for ar/zh/fr/de (automated parity only) |
| Themes | Light, Dark, System (OS light/dark), persistence cookie+DB, no-reload switching, OS-change state preservation | Forced-colors OS mode manual session |
| Hardware GPU | None claimed | Hardware-GPU FPS/frame timing; all WebGL is SwiftShader software |

---

## 7. Performance measurement methodology

- M2-3 capture harness runs Chromium headless with `--use-gl=swiftshader --enable-webgl --ignore-gpu-blocklist` against a production Next.js build on a disposable PostgreSQL database. Reported renderer: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)`.
- Theme switch timing (50 ms Light→Dark, 51 ms Dark→Light) includes Playwright click/poll overhead and is not a micro-benchmark; `reloaded: false` verifies in-place change without reload.
- OS theme change check verifies state preservation (Journey camera distance 34.0/opacity 1; Galaxy paper/inspector/canvas) rather than FPS.
- No hardware-GPU performance, thermal, memory-soak or long-session claims are made. Historical M2 reports similarly document SwiftShader-only evidence.

---

## 8. Explicit release blockers and readiness recommendation

**P0 issues:** none found in the tested scope.

**P1 issues:**
1. **Node.js 24 production-server RSC/navigation instability** (intermittent route commit hang + `controller[kState].transformAlgorithm is not a function` server error under Node 24.13, observed in `task-draft-safety` repeat; CI/Docker use Node 22). Resolve before advertising Node 24 production support, or explicitly restrict supported native runtime to Node 22 LTS with documented verification. Owner: release engineering/runtime maintainers.
2. Accepted-risk sign-off remains required for the 10 Debian HIGH container findings (owner `release-manager`, review-by `2027-03-31`) and the documented M1 accepted operational risks (bootstrap claim-before-expose, optional browser renderer `--no-sandbox`, single-node rate limiting); these are documented, not silently resolved.

**P2/P3:** stale non-canonical Researchers E2E selectors; missing manual screen-reader/WebKit/Firefox/tablet-device QA; representative-not-exhaustive per-page visual capture; local S3/MinIO/website-rendering coverage limitation.

**Recommendation:** Repository consolidation and release-preparation checks are green for the supported CI/Docker Node 22 path, but do **not** declare a public release or create a `v0.1.0` tag from this milestone. Keep the Node 24 runtime finding and accepted risks tracked with owners before publication.
