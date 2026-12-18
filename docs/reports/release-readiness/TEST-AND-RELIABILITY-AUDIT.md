# ResearchFlow — Test and Reliability Audit

**Date:** 2026-12-18
**Milestone:** Main Stabilization & Publication Readiness — Phase 3
**Audited baseline:** `1a9ce7d858fc5877922507f6390c46eab85baa6a` (`main`)
**Stabilization code PR:** [#51](https://github.com/mehdiFeghhi/ResearchFlow/pull/51) — `fix: upgrade Next.js 16, certify Node 24 and gate browser E2E`
**Scope:** Existing automated test inventory, CI coverage, runtime/browser reliability defects, local re-validation evidence, and explicit gaps between automated checks and manual/runtime validation.
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — all executed local suites and the added Browser E2E gate pass on the stabilized production build; manual/device/live-provider coverage gaps remain explicitly unverified.

---

## 1. What was reviewed

- `apps/web` Vitest component/route/lib tests, `@paper-viewer/core`, `@paper-viewer/storage`, and `@paper-viewer/db` unit suites.
- DB-gated Vitest suites against disposable PostgreSQL 16 databases (packages/db migrations/upgrade/schema coverage and apps/web DB-backed libraries).
- Python contract tests for Hermes runtime/plugin, image policy and embedding service (retained evidence from this milestone; code unchanged by the stabilization PR).
- Playwright Chromium browser E2E, focused on the 25 release-critical specs now wired into the `Browser E2E` CI job plus repeated runs of the task-manager/task-draft-safety specs around the reported reliability defect.
- GitHub Actions workflow definitions (`ci.yml`, `codeql.yml`, `deploy-smoke.yml`, `release.yml`) and the active `main-protection` ruleset.
- Explicit distinction: **production build, lint, unit tests and mocked tests are not runtime or penetration coverage**, and software WebGL is not a hardware-GPU performance measurement.

## 2. Baseline and stabilization test results

### 2.1 Standard unit/component suites (re-run locally in this milestone)

| Suite | Command / environment | Result |
|---|---|---|
| Web lint/typecheck | `corepack pnpm --filter @paper-viewer/web lint` (`tsc --noEmit`), Node 24.24.0 | **PASS** |
| Web unit/component | `corepack pnpm --filter @paper-viewer/web test` (Vitest, no DB env; DB-gated and opt-in suites skipped) | **PASS** — 228 files passed / 54 skipped (282 total), 1,895 tests passed / 549 skipped (2,444 total), 11.05 s |
| Core | `corepack pnpm --filter @paper-viewer/core test` | **PASS** — 25 files / 246 tests |
| Storage | `corepack pnpm --filter @paper-viewer/storage test` | **PASS** — 2 files / 2 tests |
| Database unit (non-DB env) | `corepack pnpm --filter @paper-viewer/db test` | **PASS** — 17 files / 110 tests passed; 16 DB-gated files / 205 tests skipped |
| Python contract tests | Hermes plugin/runtime/image-policy + embedding service unit tests run earlier in this milestone | **PASS** (Hermes plugin 11 OK / 1 skipped; runtime manifest/initializer 8 OK; image policy 6 OK; embedding 25 OK / 4 skipped) |

Earlier in the stabilization audit, DB-gated suites were also executed against fresh disposable PostgreSQL 16 databases: `packages/db` 33 files / 315 tests passed and `apps/web` DB-backed suites passed (276 files / 2,423 tests passed, 6 files / 21 tests skipped in that run). Those database suites and the fresh-migration/upgrade-rehearsal path are required CI jobs on PR #51 and the final merged commit; their final run evidence is recorded in `FINAL-MAIN-STABILIZATION-REPORT.md`.

### 2.2 Release-critical browser E2E (production build)

The stabilization PR adds a `Browser E2E` CI job that applies fresh migrations to a disposable PostgreSQL 16 service, installs Playwright Chromium, builds the Next.js production server, starts it locally with external providers/Agent disabled, and runs the 25 release-critical specs serially. Locally, the same set was run against the production Next.js 16.5.3 build with Node 24.24.0:

**Result:** **115 passed / 0 failed (7.1 minutes)**, covering auth and auth-experience, theme System/Light/Dark persistence and OS changes, workspace isolation and authorization boundaries, Galaxy scenarios, Journey/Journey redesign/positioning-report, preview and PDF reader/zoom, task draft safety, task manager, task board, project manager/filing, activity journal, time tracking, members, researchers, profile/navigation, password change/reset, and topics/topics security.

Repeated stability runs around the task-manager regression:

- `task-manager.spec.ts` repeated 3× on the final Next.js 16.5.3 build: **6/6 passed each run (18/18 tests)**.
- `task-draft-safety.spec.ts` + `research-task-board.spec.ts` together: **12/12 passed**.

### 2.3 Reliability defect investigation and root cause

The milestone inherited an intermittent failure where task detail actions sometimes appeared to save (database state and server-rendered activity updated) while the visible status remained old. Investigation with browser network capture, DOM mutation observation, and temporary instrumented Next client builds produced the following evidence:

1. On Next.js 15.5.31, the RSC refresh request returned HTTP 200 with the updated server payload and the client logged `refresh success` / `handleResult`, yet React's committed UI remained stale; retrying navigation/refresh could eventually update, proving the failure was client commit/application, not a database or authorization error.
2. The race was narrowed to routes with a route-level `loading.tsx` Suspense boundary. A targeted browser probe reproducing the task refresh flow produced **4/10 stale refreshes** on Next.js 15.5.31 with `loading.tsx`, **0/10** with `loading.tsx` temporarily removed, and **0/10** on Next.js 16.5.3 with `loading.tsx` present. The same class of failure affected task-list link selection when list URL state was updated concurrently.
3. **Remediation:** upgraded Next.js to current stable `16.5.3` (which also includes the 15.5.31 security fixes), rather than deleting loading skeletons or weakening assertions. Task-list URL sync now passes `null` to `history.replaceState` so Next's patched history copies router state instead of treating the previous internal state as an early-return path.
4. Separately, Node.js 22.24.0 and Node 24.13.0 reproduced the `TransformStream` cancel/write race (`TypeError: controller[kState].transformAlgorithm is not a function`); Node 24.24.0 showed 0/50 failures in the dedicated reproduction. The supported runtime is now Node 24 LTS `>=24.15.0` with CI Node 24 and a pinned Node 24.24.0 Docker base.

### 2.4 Test reliability and accessibility fixes

- `apps/web/tests/researchers.spec.ts`: the spec now sets the `NEXT_LOCALE=zh` cookie explicitly and targets the current primary navigation landmark (`主导航`) instead of the removed legacy `header nav` selector, removing a false failure caused by shell changes and browser default locale.
- `apps/web/tests/task-draft-safety.spec.ts`: the A→B→A scenario now waits for the target URL and `data-task-id` before navigating back, eliminating a false-positive race where the assertion could run against the previous task.
- `apps/web/components/paper-label-picker.tsx`: added a permanent underline to the inline “manage labels” link, resolving the axe `link-in-text-block` violation found in the M2-4 harness (the accessibility result evidence records 0 violations after the fix).
- `apps/web/proxy.ts`: Next.js 16 migration of `middleware.ts`; the instrumentation boundary test now inspects `proxy.ts`.
- `apps/web/app/api/metrics/route.ts`: added the `turbopackIgnore` tracing annotation recommended by Next.js 16 Turbopack so the production build is warning-free and does not accidentally trace the whole project for a dynamic backup-status path.

## 3. CI coverage changes and gates

- `.github/workflows/ci.yml` adds the `browser-e2e` job (`name: Browser E2E`), running on pull requests and pushes to `main` with: Node 24, frozen pnpm install, Prisma generate, migrate deploy against disposable PostgreSQL 16, Playwright Chromium install, production Next build, local production server health wait, and the 25 release-critical Playwright specs serially.
- `.github/workflows/release.yml` now verifies **9** required check conclusions (including `Browser E2E`) before any publication path.
- The active `main-protection` ruleset (`29466749`) was updated to require the ninth context `Browser E2E` alongside the existing eight checks (verified after update via GitHub API; order: Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build; Browser E2E; Build, SBOM and scan the application image; Start the Compose stack and exercise first use; Analyze (javascript-typescript); Analyze (python)).
- Product/policy docs describing required checks and runtime prerequisites were updated in the same PR (`CI_CD_POLICY.md`, `RELEASE_PROCESS.md`, `SECURITY_POSTURE.md`, `CONTAINER_GOVERNANCE.md`, `DEPENDENCY_GOVERNANCE.md`, deployment/README docs).

## 4. Coverage gaps and limitations (not overclaimed)

- **Not runtime-tested locally in this milestone:** Docker image build/Compose first-use smoke, MinIO/S3-backed private PDF flows, host-native OCI Agent runtime and real Hermes sandbox runs. Docker/Compose and image scan are validated by required CI (`deploy-smoke.yml`); Agent/OCI evidence remains inherited from M1 and Agent is disabled by default/off in this milestone's captures.
- **Not live-tested:** paid LLM providers, real email delivery, live external scholarly/search providers (disabled), real embedding-model inference, and production TLS reverse proxy. Contract/mocked tests and prior provider evidence are not equivalent to live provider validation.
- **Manual/browser gaps:** no manual screen-reader session (NVDA/VoiceOver), no physical touch-device session, no forced-colors OS session, and no Firefox/WebKit certification. Automated checks run in Chromium; the M2-4 harness includes viewport, RTL, six-locale, reduced-motion and forced-colors emulation evidence but does not replace manual assistive technology testing.
- **Visual evidence:** the M2-4 automated captures cover 134 screenshots and 27 axe scans in Chromium; representative rather than exhaustive every-subpage coverage. Software WebGL (SwiftShader) results do not establish hardware-GPU frame rates.
- **Legacy suite boundary:** the required browser job intentionally runs the 25 release-critical specs; broader legacy specs and opt-in live/website-rendering tests remain outside it. Two stale legacy selectors were fixed in this milestone; other unexecuted legacy fixtures may still carry assumptions and are not claimed as validated.
- **Earlier DB-gated counts vs final commit:** standard unit suites and the 115-test browser set were re-run on the final stabilized code locally; the full DB-gated suites and Python contracts are verified by required CI on the PR and final merged commit (see final report for exact CI conclusions).

## 5. Reliability audit conclusion

The stabilization changes are supported by passing lint/typecheck, standard unit/component suites, the 25-spec/115-test production browser E2E suite, the new required `Browser E2E` CI gate, and targeted root-cause probes for both the Next.js 15 stale-UI race and the Node.js TransformStream race. The residual risk is concentrated in environment/manual coverage explicitly listed above; it is not represented as complete runtime, live-provider, hardware-GPU or assistive-technology certification.
