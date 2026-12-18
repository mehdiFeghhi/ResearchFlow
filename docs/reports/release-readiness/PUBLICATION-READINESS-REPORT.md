# ResearchFlow — Publication Readiness Report

**Date:** 2026-12-18
**Milestone:** Main Stabilization & Publication Readiness — Phase 5
**Baseline:** `1a9ce7d858fc5877922507f6390c46eab85baa6a` (`main`)
**Stabilization code PR:** [#51](https://github.com/mehdiFeghhi/ResearchFlow/pull/51) — merged commit `a38f9e2384e73b93a42ecbebe7770728754416b0` (head `873dd1c`)
**Final verified remote `main`:** `a38f9e2384e73b93a42ecbebe7770728754416b0` (stabilization code merge; M2-4 evidence/reports are added by docs-only PR #52)
**Final verdict:** **READY WITH DOCUMENTED LIMITATIONS**

---

## 1. Executive summary

ResearchFlow's main-stabilization milestone completed baseline inventory, security/infrastructure audit, test/reliability audit, performance/operations audit, remediation through verified PRs, and the M2-4 final product walkthrough/visual QA. All required checks (9 contexts including the new Browser E2E job) were verified on the merged code commit and final `main`; M2-4 final evidence, replacement walkthrough media, roadmap/release docs and audit reports are recorded in a docs/evidence PR that is also verified by the same required checks.

This report does **not** declare unconditional public release readiness. It is **READY WITH DOCUMENTED LIMITATIONS** because inherited accepted security/container exceptions, unexecuted live-provider/host-native-Agent/manual assistive-technology/cross-browser sessions, software-WebGL-only visual performance evidence and legacy-suite boundaries remain explicitly documented and require release-manager acknowledgment before any `v0.1.0` tag/public deployment. No `v0.1.0` tag, GitHub Release or public deployment was created by this milestone.

## 2. Release gates and evidence

| Gate | Status | Evidence / notes |
|---|---|---|
| Baseline inventory and clean start | **PASS** | `BASELINE-INVENTORY.md`; canonical repo clean at `1a9ce7d`; 1 worktree, 1 branch, 16 tags, 1 stash untouched; no `.env` tracked. |
| Security & infrastructure audit | **PASS WITH DOCUMENTED LIMITATIONS** | `SECURITY-AND-INFRASTRUCTURE-AUDIT.md`; no open P0; P1 findings remediated (Next.js security patch line → 16.5.3; Node 24.15+ runtime; Next 15.5 `loading.tsx` stale-UI race; Browser E2E required). `pnpm audit --prod` clean; required image scan PASS (CRITICAL=0, HIGH=10 matching owned unexpired exceptions). Accepted risks/owner review dates remain explicit. |
| Test & reliability audit | **PASS WITH DOCUMENTED LIMITATIONS** | `TEST-AND-RELIABILITY-AUDIT.md`; local lint/typecheck, unit/component suites, production build and 115-test release-critical browser E2E pass on final code; CI required checks pass including DB-gated migrations/upgrade, Python contracts and Browser E2E. Manual/live/device gaps remain documented. |
| Performance & operations audit | **PASS WITH DOCUMENTED LIMITATIONS** | `PERFORMANCE-AND-OPERATIONS-AUDIT.md`; measured local web-UI timings, 0 axe violations in M2-4 27 scans, 0 horizontal overflow, theme persistence/OS state preservation, software-WebGL only (no hardware GPU claim); operations runbooks/backup/health/metrics/runtime support documented; no production-scale load/HA benchmark. |
| M2-4 final product walkthrough & visual QA | **PASS WITH DOCUMENTED LIMITATIONS** | `docs/reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`; final 134-capture evidence under `docs/reports/m2-visual-qa/m2-4-candidate/`; six locales/RTL, light/dark/system pairs, keyboard/reduced-motion/forced-colors checks, context preservation; replacement walkthrough MP4 uploaded to existing `docs-walkthrough-2026-12` release asset `researchflow-walkthrough.mp4` and verified. Visual acceptance was browser-based in headless Chromium; no manual screen-reader/touch/Firefox/WebKit certification. |
| Documentation/media reconciliation | **PASS** | ROADMAP M2 statuses, README status/snapshot, release notes (83 migrations, M2 completion, runtime pins), CHANGELOG, media provenance/storyboard/screenshots, M2 QA README and release-readiness reports updated; historical reports/archives/tags/stashes preserved. |
| Required checks on final `main` | **PASS** | All 9 required contexts + CodeQL completed `success` on `a38f9e2384e73b93a42ecbebe7770728754416b0` (CI run `50217425465`, Deployment smoke `50217425422`, CodeQL `50217425531`): Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build; Browser E2E; Build, SBOM and scan the application image; Start the Compose stack and exercise first use; Analyze (javascript-typescript); Analyze (python). Ruleset `main-protection` `29466749` active with 9 required contexts verified via API. |
| Publication actions (tag/release/deploy) | **Not performed (by design)** | No `v0.1.0` tag, software GitHub Release, GHCR publish or public deployment created; existing docs-walkthrough pre-release updated only as permitted by M2-C. Requires explicit release-manager authorization. |

## 3. Remediation highlights

- **Next.js 16.5.3** (from 15.5.29): closes the published 15.5.31 security fixes and fixes a Next.js 15.5 App Router stale-render race on `loading.tsx` routes; React pinned 19.2.7; `middleware.ts` → `proxy.ts`; Turbopack build warning-free; Docker runtime archive includes `.next/node_modules` external-module aliases required by Next 16.
- **Node.js 24 LTS (`>=24.15.0`)**: avoids the Node 22/24.13 `TransformStream` cancel/write race; pinned Docker base Node 24.24.0 digest, CI Node 24, `engines`, deployment runtime docs.
- **Browser E2E required gate**: new CI job runs 25 release-critical Playwright specs against a production build with disposable PostgreSQL 16; ruleset updated to 9 required checks and `release.yml` verifies all 9.
- **Correctness/accessibility fixes**: task list URL history state preserving Next router state; paper-label link underline (axe); stale researcher/task test assertions corrected; M2-4 final visual/journey/galaxy evidence confirms no axe/overflow/unexpected-console regressions.

## 4. Explicit limitations and publication conditions

Before actual `v0.1.0` publication, the release manager must explicitly review/accept:

1. **ACC-01 container exceptions:** 0 CRITICAL / 10 HIGH Debian bookworm findings on the Node 24.24.0 base image, all matching existing owned, unexpired exceptions (`release-manager`, review-by `2027-03-31`). No new HIGH findings were introduced; policy gate passed in required CI.
2. **ACC-02 accepted operational risks:** `/bootstrap` claim-before-public-exposure; optional website Chromium `--no-sandbox` when enabled; single-node in-process rate limits + `TRUST_PROXY` XFF overwrite requirement; SameSite=Lax CSRF posture; legacy `/api/settings/*` session-default workspace; backup/restore drill operator duty; Agent host-native OCI prerequisites.
3. **LIM-01 inherited-only Agent validation:** Docker/Compose first-use smoke and image scan were verified in required CI on the final code commit; host-native OCI Agent runtime and M1 OCI isolation evidence were not re-run locally in this milestone (Agent disabled by default/Compose excluded).
4. **LIM-02 live integrations not exercised:** paid LLMs, real email/SMTP delivery, external scholarly/search providers (disabled in deterministic runs), real embedding-model inference and production TLS reverse proxy were not live-validated locally; contract/mocked/prior evidence is not live certification.
5. **LIM-03 manual/assistive/cross-browser QA not performed:** no manual screen-reader session (NVDA/VoiceOver), physical touch device, forced-colors OS, Firefox or WebKit certification; automated Chromium evidence is representative rather than exhaustive.
6. **LIM-04 performance scope:** all WebGL evidence is SwiftShader software rendering in local headless Chromium on a demo fixture; no hardware-GPU FPS/p95, production-scale load/soak or high-availability SLA is claimed.
7. **LIM-05 governance/legacy:** optional secret-scanning non-provider patterns/validity checks and committed `dependabot.yml` remain follow-ups; legacy Playwright specs outside the 25-spec release-critical required set are not claimed validated.

## 5. Final verdict

**READY WITH DOCUMENTED LIMITATIONS**
