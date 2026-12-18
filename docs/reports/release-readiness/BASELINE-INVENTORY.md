# ResearchFlow — Release-Readiness Baseline Inventory

**Date:** 2026-12-18
**Milestone:** Main Stabilization & Publication Readiness — Phase 0
**Canonical repository:** `/home/mehd/Researcher_Lab/ResearchFlow`
**Baseline SHA:** `1a9ce7d858fc5877922507f6390c46eab85baa6a` (`main` = `origin/main`, verified after `git fetch --all --prune`)
**Verdict:** Baseline captured; canonical repository is clean and single-worktree.

---

## 1. Repository and worktree state

| Check | Observed at baseline |
|---|---|
| Local `main` SHA | `1a9ce7d858fc5877922507f6390c46eab85baa6a` |
| `origin/main` SHA | `1a9ce7d858fc5877922507f6390c46eab85baa6a` (equal to local `main`) |
| `git status --short --branch` | `## main...origin/main` — clean working tree |
| Registered worktrees (`git worktree list`) | **1** — `/home/mehd/Researcher_Lab/ResearchFlow` on `main` |
| Local branches | **1** — `main` |
| Origin branches | **1** — `main` (upstream fork ref `upstream/main` is historical and not part of the canonical repository) |
| Tags | **16** — 11 `archive/*` preservation tags plus historical product tags (`carpet-spatial-evolution-v1`, `docs-walkthrough-2026-12`, `experience-transformation-v1`, `living-persian-carpet-v1`, `persian-cosmic-carpet-v1`) |
| Stashes | **1** — `stash@{0}` at `56147d3799c3712b3f56a606e859bb7870da1a98` (preserved pre-consolidation WIP) |
| Local `.env` | Present, mode `0600`, ignored by Git; never read into tracked artifacts |
| Repository storage | 175,457,737 tracked bytes (167.33 MiB) before M2-4 candidate evidence; 2,185 tracked files |
| Database schema | 83 Prisma migrations under `packages/db/prisma/migrations` |
| Package manager / runtime | `packageManager: pnpm@10.30.3`; baseline CI/Docker Node.js 22; local host Node `v24.13.0`, pnpm `12.21.0` (Corepack resolves the pinned `10.30.3`) |

The canonical working tree was clean at baseline and remained untouched during audit work; implementation and evidence work is isolated in a temporary worktree `/tmp/opencode/rf-stabilization` created from `origin/main`.

### Baseline commit context

Recent history on `main`:

- `1a9ce7d` — Merge PR #50: local worktree cleanup inventory and report
- `58b0d73` — Merge PR #49: final consolidation report and runtime support limits
- `6843533` — Merge PR #48: repository consolidation and release readiness
- `54e0cbe` — Merge PR #47: M2-3 unified Day/Night/System design system
- `e603c14` — Merge PR #46: M2-2 living Persian Research Journey redesign
- `d84a934` — Merge PR #45: M2 authentication experience redesign
- `bc2c24a` — Merge PR #44: M2-1 classical scholarly Galaxy redesign
- `ddf76b4` — Merge PR #43: M2 visual design contract, QA baseline and Galaxy brief
- `ca744d6` — Merge PR #42: M1 baseline audit and M2 initialization
- `8eba835` — Merge PR #41: M1 final evidence and operator docs

## 2. Pull requests, reviews, and open inventory

| Inventory | Observed |
|---|---|
| Open PRs (`mehdiFeghhi/ResearchFlow`) | **0** |
| Open issues | **0** |
| Unresolved review comments | None on merged PRs #48–#50; required conversation resolution enabled in ruleset |
| Open Dependabot alerts | **0** |
| Open code-scanning alerts | **0** |
| Open secret-scanning alerts | **0** |
| Repository visibility / default branch | Public / `main` |
| Ruleset | `main-protection` (`29466749`, active): deletion + non-fast-forward blocked, PR required, merge/squash allowed, strict up-to-date required, 8 required status checks |
| Security settings | Dependabot security updates enabled; secret scanning + push protection enabled; private vulnerability reporting enabled; non-provider patterns and validity checks disabled (optional hardening) |

**Required checks at baseline (ruleset `29466749`):**

1. `Static checks and standard tests`
2. `PostgreSQL migrations and DB-gated tests`
3. `Python service contract tests`
4. `Production build`
5. `Build, SBOM and scan the application image`
6. `Start the Compose stack and exercise first use`
7. `Analyze (javascript-typescript)`
8. `Analyze (python)`

> Note: the legacy branch-protection endpoint returns 404 because protection is enforced through the active repository ruleset, not the legacy branch-protection API. The ruleset was verified directly via the GitHub API.

## 3. Baseline CI and merge evidence

| Change / commit | Evidence at baseline |
|---|---|
| PR #50 (`1a9ce7d`, merged 2026-12-17T22:44:45Z) | Required checks passed on PR: CodeQL (JS/TS + Python), GitGuardian, image build/scan policy, PostgreSQL/migrations, production build, Python contracts, Compose first-use smoke, static checks/tests. Post-merge `main`: CI run `50176004862`, CodeQL run `50176005007`, Deployment smoke run `50176005112` all **success**. |
| PR #49 (`58b0d73`, merged 2026-12-17T22:24:23Z) | All required PR checks passed; post-merge CI/CodeQL/Deployment smoke all **success**. |
| PR #48 (`6843533`, merged 2026-12-17T22:08:04Z) | All required PR checks passed; post-merge CI/CodeQL/Deployment smoke all **success**. |
| PR #47 (`54e0cbe`, merged 2026-12-17T20:11:34Z) | M2-3 design system; PR check `test` passed; CodeQL/Deployment smoke green on main. |

### Workflow inventory (at baseline)

| Workflow | Trigger | Purpose |
|---|---|---|
| `.github/workflows/ci.yml` | push `main`, pull request | Static checks/tests (Node 22), PostgreSQL migrations + DB-gated tests + upgrade rehearsal, production build, Python service contracts |
| `.github/workflows/codeql.yml` | push/PR `main`, weekly schedule | CodeQL JS/TS + Python |
| `.github/workflows/deploy-smoke.yml` | push `main`, pull request, manual | App image build/SBOM/Trivy policy gate; Compose stack first-use smoke |
| `.github/workflows/release.yml` | manual `workflow_dispatch` only | Prepared non-publishing release workflow (existing-tag verification, required-check verification, SBOM/scan, optional publish) |
| `.github/workflows/digest-trigger.yml` | weekday schedule/manual | Optional operator daily-digest trigger (requires repository variables; not a required check) |

**Baseline testing gap identified for Phase 3:** `ci.yml` does not run browser Playwright E2E tests; browser suites are currently local/manual evidence only (prior M1/M2 reports and release-readiness report).

## 4. Existing known limitations and accepted risks (as documented at baseline)

From `docs/reports/repository-consolidation/FINAL-CONSOLIDATION-REPORT.md`, `RELEASE-READINESS-REPORT.md`, `docs/engineering/SECURITY_POSTURE.md`, `docs/engineering/RELEASE_PROCESS.md`, and `docs/agents/M1-HERMES-PRODUCTION-READINESS.md`:

1. **Runtime compatibility (P1 in prior report):** prior local production-server E2E observed intermittent RSC navigation/routing failures with `TypeError: controller[kState].transformAlgorithm is not a function` on Node 24.13; CI and Docker used Node 22. The prior report required Node 22/24 compatibility verification or an explicit supported-runtime policy.
2. **Accepted inherited container findings:** app image scan had **0 CRITICAL / 10 accepted HIGH Debian bookworm findings**, each in `deploy/security/image-scan-exceptions.json` with owner `release-manager` and `reviewBy: 2027-03-31`; policy rejects CRITICAL exceptions and expired/invalid exceptions.
3. **Accepted operational/security risks:** first-run `/bootstrap` claim-before-public-exposure operator duty; optional website Chromium rendering can use `--no-sandbox` when explicitly enabled (off by default); in-process single-node rate limits with `TRUST_PROXY` XFF trust requirement; CSRF relies on `SameSite=Lax`; legacy `/api/settings/*` session-default workspace ambiguity; Agent production profile is host-native OCI only, disabled by default (`AGENT_ENABLED=false`), excluded from Compose.
4. **Manual/coverage limitations:** no manual screen-reader session (NVDA/VoiceOver), physical touch-device, forced-colors OS session, Firefox/WebKit session; representative rather than exhaustive per-page visual captures; some legacy Playwright specs outside the canonical suite relied on stale fixtures.
5. **Environment limitations of local validation:** no local Docker; no local MinIO/S3 during M2 visual QA; live paid providers/live LLM/real email/real embedding inference not exercised; all WebGL evidence is software SwiftShader (no hardware-GPU FPS claim).
6. **M2-4 not started at baseline:** M2-1 (Galaxy), M2-2 (Journey), M2-3 (design system), M2-AUTH (auth) complete; M2-4 final product walkthrough + full regression acceptance and M2-C walkthrough video/GitHub asset replacement remained open in `docs/release/ROADMAP.md`.
7. **Documentation drift observed:** README/release-notes still cite 82 migrations while `main` has 83; README status references M1 snapshot; ROADMAP/RELEASE_PROCESS still describe M2 as planned/not started; root `package.json` had no `engines` field enforcing the supported Node runtime.

## 5. Existing release tags, release metadata, and deliverables

| Item | State at baseline |
|---|---|
| Semantic version tag / GitHub Release | **None** — no `v0.1.0` tag or release exists |
| Prepared release notes | `docs/release/V0.1.0-RELEASE-NOTES.md` (prepared draft) |
| Changelog | `CHANGELOG.md` — `[0.1.0] — untagged release candidate` section |
| Release process / gates | `docs/engineering/RELEASE_PROCESS.md` — active policy, publication not authorized |
| Release workflow | `.github/workflows/release.yml` — manual, non-publishing by default; requires existing tag + required checks when `publish: true` |
| Versioning / governance | `docs/engineering/VERSIONING_POLICY.md`, `BRANCH_POLICY.md`, `CI_CD_POLICY.md`, `CONTAINER_GOVERNANCE.md`, `DEPENDENCY_GOVERNANCE.md`, `SECURITY_POSTURE.md`, `REPOSITORY_GOVERNANCE.md` |
| Documentation walkthrough release | Pre-release tag `docs-walkthrough-2026-12` — docs asset only, containing `researchflow-walkthrough.mp4` (2 min 19.6 s) from the pre-M2 integrated product; not a software release |
| Local preservation archives | `/home/mehd/Researcher_Lab/archive/verification/preservation-2026-12-14/`, `/home/mehd/Researcher_Lab/archive/reports/`, `/home/mehd/Researcher_Lab/env/` — untouched by this milestone |
| Release/security reports | M1 final regression, blocker resolution, container/dependency/security reports, repository consolidation reports; existing `docs/reports/release-readiness/` did not yet exist at baseline |

## 6. Current deployment assumptions (documented baseline)

- **Supported default topology — Profile A (core):** `docker-compose.prod.yml` with PostgreSQL 16, MinIO (built image + one-shot `minio-provision` creating a bucket-scoped app identity), one-shot `migrate`, `app` (UID 1001, cap drop ALL, no-new-privileges, loopback port `127.0.0.1:3000`), and `worker` (no published port). Optional profiles: embedding service, SearXNG + authenticated external-search proxy, Qdrant.
- **Conditional Profile B (Agent):** host-native OCI deployment only (`AGENT_ENABLED=false` default; Compose remains non-Agent). Requires host namespaces/Landlock/cgroup/crun, pinned `researchflow/hermes-agent:1.0.0-rf.4` image/plugin 1.4.0 (36 tools), explicit `AGENT_INTERNAL_SECRET`, tool-capable model with sufficient context (16k verified; 4k default failed truthfully).
- **Network/TLS:** app bound to loopback; reverse proxy terminates TLS and forwards to app; `APP_URL` set to public HTTPS origin; `TRUST_PROXY=true` only if proxy overwrites `X-Forwarded-For`; `SESSION_COOKIE_SECURE` defaults true in production.
- **Data/operations:** PostgreSQL source of truth; S3-compatible storage required for private PDFs/files; Qdrant/embedding/external search optional and degradable; encrypted backup/restore scripts under `deploy/scripts/` with isolated-target guards; `LLM_KEY_ENCRYPTION_SECRET` backed up separately; operator claims `/bootstrap` before public exposure; health at `/api/health`; metrics `/api/metrics` requires `METRICS_TOKEN` (404 otherwise); cron routes require `CRON_SECRET`.
- **No public deployment or release tag exists** and none is performed by this milestone without explicit release-manager authorization.

## 7. Phase 0 conclusion

The baseline is clean, reproducible, and matches the previously verified consolidation state at `1a9ce7d`. All Phase 0 checks pass. The audit and stabilization work now proceeds from this baseline; findings and remediation are tracked in `ISSUE-REGISTER.md` and the companion audit reports.
