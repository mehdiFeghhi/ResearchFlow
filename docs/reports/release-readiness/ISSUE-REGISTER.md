# ResearchFlow — Stabilization Issue Register

**Date:** 2026-12-18
**Milestone:** Main Stabilization & Publication Readiness
**Baseline:** `1a9ce7d858fc5877922507f6390c46eab85baa6a`
**Scope:** Evidence-based findings from baseline inventory, security/infrastructure audit, test/reliability audit, performance/operations audit and M2-4 final product walkthrough/visual QA. This register records dispositions; no product feature or redesign work was added.

---

## 1. Resolved in the stabilization code PR (#51)

| ID | Severity | Finding (evidence) | Resolution / verification |
|---|---|---|---|
| **ISSUE-01** | **P1** | **Next.js 15.5.29 security advisories.** Release notes for 15.5.31 (2026-12-15) list 5 HIGH / 3 MODERATE fixes affecting the 15.5 line; `pnpm audit` did not surface them. | Upgraded `next` to current stable **16.5.3** (includes 15.5.31 fixes and current release line) in root/`apps/web`/`pnpm-lock.yaml`; pinned React 19.2.7; `pnpm audit --prod` clean; production build and browser E2E required in CI. |
| **ISSUE-02** | **P1** | **Node.js 22/24.13 `TransformStream` race.** `TypeError: controller[kState].transformAlgorithm is not a function`; dedicated reproduction failed 50/50 on Node 22.24.0 and 24.13.0, 0/50 on Node 24.24.0. | Moved supported runtime to **Node 24 LTS `>=24.15.0`**: root `engines`, CI `setup-node` 24, pinned Docker base `node:24-bookworm-slim@sha256:115c0283…d27b8` (24.24.0), deployment/operator docs. |
| **ISSUE-03** | **P1** | **Next.js 15.5.31 stale UI on routes with `loading.tsx`.** Production refresh/navigation returned HTTP 200 with updated RSC payload and reducer/action success, but visible UI remained stale; targeted probe reproduced 4/10 stale task refreshes with `loading.tsx`, 0/10 with `loading.tsx` removed, task-manager/link failures ~20–30%. | Upgraded to **Next.js 16.5.3**; same probe passed 10/10 with `loading.tsx` present and task-manager 3×6/6; full 115-test release-critical browser E2E passed locally on final build; `Browser E2E` added as ninth required CI check. |
| **ISSUE-04** | **P1** | **Browser E2E absent from required CI.** Baseline `ci.yml` had no Playwright browser job; authorization/UI regressions could merge without browser verification. | Added `Browser E2E` CI job (Node 24, disposable PostgreSQL 16, Chromium, production build + server, 25 release-critical specs) and required-check verification in `release.yml`; updated `main-protection` ruleset `29466749` to 9 required checks (verified via API). |
| **ISSUE-05** | P2 | **axe `link-in-text-block` accessibility violation** on paper label picker inline link (M2-4 harness). | Added permanent underline to the link (`paper-label-picker.tsx`); M2-4 harness rerun records 0 axe violation types across 27 scans. |
| **ISSUE-06** | P2 | **Task list URL state skipped Next history synchronization.** `research-task-panel.tsx` called `history.replaceState(window.history.state, …)`, which carries Next's internal markers and takes Next's early-return path, leaving router canonical/search state stale. | Changed to `replaceState(null, …)`; verified by research-task-board/task-manager/task-draft-safety E2E and full release-critical suite on Next.js 16.5.3. |
| **ISSUE-07** | P2 | **Stale/flaky browser test assertions.** `researchers.spec.ts` targeted removed `header nav` selector and relied on context locale; `task-draft-safety.spec.ts` clicked back before target URL/detail settled (false-positive race). | Updated spec to primary `主导航` navigation + explicit `NEXT_LOCALE=zh` cookie; added URL and `data-task-id` waits before back-navigation. All 115 release-critical tests pass. |
| **ISSUE-08** | P2 | **Next.js 16 build hygiene / middleware deprecation.** `middleware.ts` produced a Next.js 16 deprecation warning; Turbopack warned that dynamic `readFile` path tracing could include the whole project. | Migrated `middleware.ts` → `proxy.ts` (test boundary updated; CSP/body-limit behavior exercised by security/isolation E2E), added `turbopackIgnore` annotation to metrics `readFile`; production build completes warning-free. |
| **ISSUE-11** | **P1** | **Docker runtime image missing Next 16 Turbopack external-module alias symlinks.** Required Deployment smoke Compose container failed `/api/health` with `Cannot find module '@prisma/client-4e554655281e05c3'`; Next 16 Turbopack writes `@prisma/client-<hash>`/`playwright-core-<hash>` symlinks under `apps/web/.next/node_modules`, and the Dockerfile `--exclude='*/node_modules'` tar pattern removed them. | Fixed in Dockerfile (exclude only workspace `node_modules` trees; retain `.next/node_modules`); verified tar listing includes `.next/node_modules` aliases, local production server and full E2E pass, and required Deployment smoke `Build, SBOM and scan the application image` + `Start the Compose stack and exercise first use` both **PASS** on PR #51 head `873dd1c` (run `50216084842`). |
| **ISSUE-09** | P3 | **Documentation drift.** Baseline README/release notes/ROADMAP/CI docs cited Next.js 15, Node 22, 8 checks, 82 migrations and M2 as planned/not started; `.env`/runtime docs lacked `engines` contract. | Runtime/CI/Next/Node docs updated in PR #51; release notes/ROADMAP/README/media/M2-4 evidence status reconciled in the final docs/evidence PR (see final stabilization report for merged commit). |

## 2. Resolved by the M2-4 final evidence / publication documentation PR

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| **ISSUE-10** | P2 | **M2-4 final walkthrough/visual QA and media were not yet produced at baseline.** Existing `m2-4-candidate` was an earlier capture; product walkthrough video asset/README media references were pre-M2 and M2-C/M2-D remained open in roadmap. | Re-captured final M2-4 evidence on the merged product commit, recorded the final walkthrough video, replaced the existing `docs-walkthrough-2026-12` asset, refreshed Galaxy/Journey product media, and recorded report/roadmap/README/release-note status. See `M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`. |

## 3. Accepted risks and open limitations (must be acknowledged at publication)

| ID | Priority | Item | Owner / review | Disposition |
|---|---|---|---|---|
| **ACC-01** | P2 (accepted) | Inherited container HIGH findings in the Debian bookworm base (baseline 10 findings; policy CRITICAL=0, HIGH requires finding-specific unexpired exceptions; owner `release-manager`, review-by `2027-03-31`). Node 24 base image scan result is recorded from required Deployment smoke on the final PR/merge commit. | `release-manager`, review-by 2027-03-31 | Accepted by policy exception only; any new HIGH requires explicit owned exception or fix; never silently suppressed. |
| **ACC-02** | P2 (accepted) | Operational/security accepted risks: `/bootstrap` claim-before-exposure duty; optional website Chromium `--no-sandbox` when enabled (off by default); in-process single-node rate limiting + `TRUST_PROXY` XFF overwrite requirement; CSRF relies on `SameSite=Lax`; legacy `/api/settings/*` session-default workspace; no automated shell-script backup CI; Agent host-native OCI operational prerequisites. | Product/release owner | Documented in `SECURITY_POSTURE.md`, deployment/operator docs, `V0.1.0-SECURITY-REVIEW.md`; publication requires explicit release-manager acknowledgment. |
| **LIM-01** | P2 | **No local Docker/MinIO or host-native Agent OCI re-run in this milestone.** Compose first-use smoke and image scan are validated by required CI; Agent remains disabled by default and M1 OCI evidence is inherited. | Release manager | Documented limitation. |
| **LIM-02** | P2 | **Live provider boundaries:** paid LLMs, real email/SMTP, external scholarly/search providers (disabled), real embedding inference and production TLS reverse proxy were not live-validated locally. | Release manager | Contract/mocked evidence + prior provider evidence; not live certification. |
| **LIM-03** | P2 | **Manual/assistive/cross-browser QA not performed:** no manual screen-reader session (NVDA/VoiceOver), physical touch device, Firefox/WebKit or OS forced-colors session; M2-4 automated Chromium captures/scans are representative, not exhaustive. | Release manager | Documented limitation in audit reports and publication report. |
| **LIM-04** | P3 | **Performance scope:** all WebGL measurements are SwiftShader software-rendered local headless Chromium with small demo fixtures; no hardware-GPU FPS/p95 claim, no production-scale load/soak/HA benchmark. | Release manager | Documented limitation; software numbers only. |
| **LIM-05** | P3 | Optional governance hardening not enabled: secret scanning non-provider patterns/validity checks, committed `dependabot.yml`; legacy Playwright specs outside the 25-spec required subset remain outside the release-critical gate. | Maintainers | Follow-up candidates; not release blockers for this beta. |

## 4. Status summary

- **P0 open:** none identified in tested scope.
- **P1 open:** none after PR #51 merge and required checks (final CI evidence in `FINAL-MAIN-STABILIZATION-REPORT.md`).
- **Resolved issues:** ISSUE-01 through ISSUE-10 (subject to final docs/evidence PR merge verification).
- **Accepted/documented limitations:** ACC-01, ACC-02, LIM-01 through LIM-05. These prevent an unconditional “PUBLICATION READY” claim and are the basis for the final verdict **READY WITH DOCUMENTED LIMITATIONS**.
