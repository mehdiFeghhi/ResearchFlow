# Release Process

**Status:** Active policy — `v0.1.0` **CONDITIONAL GO for documented self-hosted Profile A; tag/publication not authorised (ACC-01/ACC-02 human acceptance and REL-10 authorization pending)**
**Owner:** Release manager
**Last reviewed:** 2026-12-19
**Baseline:** verified `main` `bf882f92a7a3f74af0d99d9f588cdf43f3b95227` plus release-governance authorization package (`docs/reports/release-governance/RELEASE-GOVERNANCE-EXECUTIVE-REPORT.md`)
**Related:** [`VERSIONING_POLICY.md`](./VERSIONING_POLICY.md), [`CI_CD_POLICY.md`](./CI_CD_POLICY.md),
[`M1-BLOCKER-RESOLUTION-PLAN.md`](../release/M1-BLOCKER-RESOLUTION-PLAN.md),
[`V0.1.0-RELEASE-NOTES.md`](../release/V0.1.0-RELEASE-NOTES.md).

This document defines how ResearchFlow is released. A green workflow is necessary but never sufficient: the release
manager records that every gate passed on the release commit before a tag or GitHub Release is created.

## 1. Roles

| Role | Responsibility |
|---|---|
| Release manager | Owns checklist, version/tag, release notes, go/no-go and risk acceptance dispositions |
| Engineering reviewer | Confirms code, tests, migrations, upgrade rehearsal, compatibility and rollback |
| Security reviewer | Confirms dependency audit, CodeQL, container scan policy/exception ownership, secret hygiene |
| Operator | Confirms clean install prerequisites, backup/restore drill and operational documentation |

For a small project one person may hold multiple roles, but evidence must be recorded in the release PR/commit.

## 2. Current release status

- The Release Governance & Controlled Launch Preparation milestone (2026-12-19) revalidated baseline `bf882f92a7a3f74af0d99d9f588cdf43f3b95227` (clean worktree, all 9 required checks green, container scan policy PASS with 0 CRITICAL / 10 unchanged owned HIGH exceptions, dependency audit clean, 0 open security alerts) and added the formal authorization package under `docs/reports/release-governance/`: risk-acceptance register, external infrastructure readiness, DR/monitoring plan, Agent/integration governance, accessibility/scalability scope, proposed v0.1.0 manifest and authorization checklist. Verdict: **CONDITIONAL GO** for the documented self-hosted Profile A scope pending explicit human acceptance of ACC-01/ACC-02 and separate REL-10 publication/deployment authorization. No `v0.1.0` tag, GitHub Release, registry publication or public deployment was created.
- The first planned version is **`v0.1.0`** (`0.x` line).
- **No `v0.1.0` tag or GitHub Release exists** at the time of this policy review. M1 created only a prepared,
  manual release workflow and release notes draft.
- M1 release blockers are resolved and the final integrated candidate (`f94316aaa232cdd917182b211509acb603f787a1`) passed
  final-candidate validation; evidence is in `docs/release/M1-BLOCKER-RESOLUTION-REPORT.md` and
  `docs/release/M1-FINAL-REGRESSION-REPORT.md`. Creating the tag/publishing the release remains a separate explicit
  release-manager go/no-go action after all release gates pass.
- The M2 visual redesign/walkthrough workstream (M2-0, M2-A/Galaxy, M2-AUTH, M2-B/Journey, M2-C0 design system, M2-C
  walkthrough re-record and M2-D final acceptance) is complete with documented limitations; evidence is recorded in
  `docs/reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md` and `docs/release/ROADMAP.md`. No `v0.1.0` tag,
  GitHub Release or public deployment has been created by M2; publication remains an explicit release-manager decision.
- The Production Deployment & Operational Acceptance milestone (2026-12-19) completed independent production-oriented validation and
  two operational fixes (SMTP STARTTLS, Compose external-search command) in PR #53. Verdict remains **READY WITH DOCUMENTED
  LIMITATIONS**; evidence and explicit conditions are recorded in
  `docs/reports/production-acceptance/FINAL-OPERATIONAL-ACCEPTANCE-REPORT.md`. No `v0.1.0` tag, GitHub Release, registry
  push or public deployment was created; publication still requires explicit release-manager go/no-go authorization.
- The Real-World Deployment & Release Candidate Qualification milestone (PR #54 at `2a32176`) validated isolated Profile A
  staging, 12-user concurrency, security/isolation, backup/restore, real local vLLM/BGE-M3/SMTP/scholarly APIs and
  conditional host-native OCI Agent turns; verdict **READY WITH DOCUMENTED LIMITATIONS**. The 2026-12-19 Release
  Authorization & Public Deployment Readiness milestone verified current `main` (9/9 required checks green, current scan
  0 CRITICAL/10 unchanged owned HIGH exceptions/0 blocking, dependency audit clean, 0 open alerts) and prepared the release
  package: [`V0.1.0-RELEASE-VALIDATION-REPORT.md`](../release/V0.1.0-RELEASE-VALIDATION-REPORT.md),
  [`V0.1.0-RELEASE-DECISION.md`](../release/V0.1.0-RELEASE-DECISION.md),
  [`V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](../release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md) (ACC-01/ACC-02 **pending
  explicit acceptance**) and [`PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](../deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md).
  Public release/public deployment remains **not authorized**; no tag, GitHub Release, registry push or public deployment
  was created.

## 3. Release gates (all required)

### 3.1 Product and scope
- [ ] Release scope and supported deployment profile recorded in release notes/report.
- [ ] No unfinished feature/redesign is presented as complete; completed M2 visual work is recorded with its documented limitations.
- [ ] Breaking changes are identified per `VERSIONING_POLICY.md`; supported topology/limitations are explicit.

### 3.2 Code quality
- [ ] `pnpm install --frozen-lockfile` from a clean checkout.
- [ ] Prisma schema validation and `pnpm db:generate` pass.
- [ ] `pnpm -r lint`, `pnpm -r test` and production build pass.
- [ ] Database-gated tests pass against disposable PostgreSQL 16 databases.
- [ ] Python Hermes-plugin/runtime and embedding contract tests pass (and image policy script tests).
- [ ] All 9 required checks on `main` are green on the release commit (ruleset `main-protection` `29466749`,
  strict up-to-date): Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract
  tests; Production build; Browser E2E; Build, SBOM and scan the application image; Start the Compose stack and exercise
  first use; Analyze (javascript-typescript); Analyze (python).

### 3.3 Database
- [ ] All migrations apply to a fresh disposable database; `migrate status` clear, zero failed, `migrate diff --exit-code`
  zero drift.
- [ ] General upgrade rehearsal passes from the checked-in supported baseline (`packages/db/upgrade-baselines.json`
  + `deploy/scripts/upgrade-rehearsal.sh`): baseline migrations, fixture seed, remaining migrations, fixture preserved,
  status/drift clean. CI `database` job runs this in a dedicated `ci_upgrade_baseline_test` database.
- [ ] Backup/restore verified on current scripts (encrypted backup + isolated restore target with count/hash checks).
- [ ] Forward-only migration/rollback expectation documented; destructive changes have explicit runbook/approval.

### 3.4 Security
- [ ] No unresolved CRITICAL container finding. HIGH findings are fixed or have finding-specific, owned, justified,
  unexpired exceptions in `deploy/security/image-scan-exceptions.json`; critical exceptions are rejected by the policy.
- [ ] Trivy JSON report, policy summary, SPDX SBOM and image ID are retained as CI artifacts; publication records the GHCR
  digest. No scanner suppression or broad package-family hiding.
- [ ] `pnpm audit --prod --audit-level high` is clean or documented with explicit risk acceptance.
- [ ] CodeQL (JS/TS and Python) is green; secret scanning/push protection/private vulnerability reporting are enabled.
- [ ] No credentials in build args, image layers, Compose/env examples, release notes or logs.
- [ ] Accepted security risks (e.g. bootstrap claim-before-expose, optional Chromium rendering, single-node rate limits,
  CSRF SameSite design) are recorded with operator responsibilities.
- [ ] Release manager records explicit acceptance/rejection of container HIGH exceptions and operational risks in
  [`V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](../release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md); prior reports/exceptions are
  not treated as acceptance by themselves.

### 3.5 Containers and deployment
- [ ] Every production image has an explicit version and, for rollout/release, an immutable digest.
- [ ] Base/service images are pinned per `CONTAINER_GOVERNANCE.md` (digest where required; tag gaps documented).
- [ ] `docker compose -f docker-compose.prod.yml config --quiet` succeeds; Compose production stack is non-Agent and only
  publishes the app on loopback behind a TLS proxy.
- [ ] Migrations run as an explicit one-shot step, not implicitly in app build/start.
- [ ] First-use CI smoke passes (bootstrap, upload/extraction/private PDF, session revocation, metrics auth, restart
  persistence).
- [ ] Agent production deployment (host-native OCI only) meets documented prerequisites and uses the pinned
  `1.0.0-rf.4` image/plugin 1.4.0 if included; `AGENT_ENABLED=false` remains default and Compose stays non-Agent.
- [ ] Release publication is manual and never deploys to production.

### 3.6 Documentation
- [ ] `CHANGELOG.md` has the prepared `0.1.0` section and `docs/release/V0.1.0-RELEASE-NOTES.md` is finalized for the
  authorized release commit (currently prepared draft; publication not authorized).
- [ ] Release notes list changes, breaking changes, known issues, support scope, component pins and verification
  references, distinguishing validated capabilities, limitations, conditional functionality, defaults-off features,
  external infrastructure requirements and operational risks.
- [ ] `.env.example`, `deploy/env/production.env.example`, README and operator docs reflect current required/optional
  variables, commands, pins and limitations.
- [ ] All commands are tested or explicitly labeled illustrative; relative links valid.

## 4. Version source, image identity, and release artifacts

- Source of truth and image-tag plan are defined in `VERSIONING_POLICY.md` and `M1-RELEASE-ENGINEERING.md`.
- App image publication target: `ghcr.io/<owner>/researchflow-app:<version>` with resolved digest recorded in
  `image-digest.txt`; no `latest`-only production reference. Current local/Compose RC tag is
  `researchflow-app:0.1.0-rc.1` until the final release cut.
- Hermes image pin: `researchflow/hermes-agent:1.0.0-rf.4`, manifest digest
  `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0`, plugin 1.4.0/36 tools, recorded in
  `services/hermes/runtime-manifest.json` + `runtime-image.lock.json`.
- Artifact retention: Git tag/release notes/source archives permanent; app image by version+digest for the support line;
  SBOM/digests permanent with release; scan reports/build logs ≥1 year; validation/audit/operator docs tracked in repo.

## 5. Release workflow sequence

1. **Prepare release PR/commit on `main`** with version/changelog/release-notes/policy/docs updates; no application
   behavior changes. All 9 required checks must pass on that commit.
2. **Run final-candidate validation** and record evidence (see [`V0.1.0-RELEASE-VALIDATION-REPORT.md`](../release/V0.1.0-RELEASE-VALIDATION-REPORT.md), M1 regression and real-world qualification reports): clean worktree install,
   Prisma validate/generate, fresh migration, upgrade rehearsal/drift, full unit/DB/Python suites, production build,
   required 25-spec/115-test release-critical browser suite (plus fresh qualification browser runs where required),
   manual/automated browser EN LTR/FA RTL/responsive/core workflows/error states/keyboard/accessibility interactions
   within documented limits, backup/restore as applicable.
3. **Inspect release image artifacts:** build with `docker build --pull --iidfile image-id.txt`; generate SPDX SBOM; scan
   CRITICAL/HIGH JSON; run `deploy/scripts/check_image_vulns.py`; verify scanned tag resolves to built image ID.
4. **Release manager go/no-go:** confirm every gate, explicit dispositions for any accepted risk in
   [`V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](../release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md), final release notes,
   public-deployment prerequisites if applicable, and final remote `main` commit. Do not tag before this record exists.
5. **Tag manually:** annotated `vX.Y.Z` on the validated `main` commit (`git tag -a v0.1.0 -m "ResearchFlow v0.1.0"` then
   push). Never move/reuse/delete a published tag.
6. **Publish via prepared manual workflow:** run `.github/workflows/release.yml` on the tag with `version` and
   `publish: true` (default is false). It requires the exact tag at HEAD and all required checks green, builds/scans the
   same image identity, pushes to GHCR, records `image-digest.txt`, creates the GitHub Release from the prepared notes and
   uploads SBOM/scan/summary/image ID/digest assets. It never creates a tag or deploys.
7. **Post-release verification:** tag/release point at intended commit; GHCR digest resolves; release assets accessible;
   clean environment can pull/start documented configuration; health/migrations idempotent; backup/restore still works;
   rollback to previous digest is possible where applicable.

Production deployment remains a separate operator action under the deployment guides.

## 6. Rollback

1. Stop new work/declare incident.
2. Redeploy previous immutable image digest (not a floating tag).
3. Do not auto-roll back database migrations (forward-only); restore verified pre-migration backup into isolated target or
   ship a forward fix; record impact/timeline.
4. Fix forward in a new patch/pre-release; never move a published tag.
5. For Hermes runtime, restore previous rootfs/digest and restart worker; never fall back to the development process driver.

## 7. Reproducibility and testing expectations

- `pnpm-lock.yaml` committed and installed with `--frozen-lockfile`; base image digest pinned in `Dockerfile`; OS packages
  refreshed at build; runtime excludes devDependencies/npm/corepack/pnpm.
- Hermes OCI artifact built with `services/hermes/build-oci-image.py` from manifest/pinned source/locked venv/plugin;
  reproducible lock/digests verified twice; `services/hermes/tests` enforce manifest/plugin/env/docs/Dockerfile alignment.
- Python embedding service requirements remain ranges; image base tags for some external services (MinIO builder, embedding
  Python, Postgres) remain tag-pinned; Qdrant builds from a SHA-256-pinned official release asset — documented gaps to
  tighten in future releases.
- Local validation host lacks Docker; Compose image/stack verification is through required CI Deployment smoke, not fabricated locally.
  Production acceptance and real-world qualification additionally exercised native isolated PostgreSQL 16.14, MinIO,
  Qdrant v1.20.3, real BGE-M3 embedding service, TLS reverse proxy, SMTP TLS, local vLLM/Ollama, live public scholarly
  providers, encrypted backup/restore, multi-user load and Agent OCI smoke/isolation/live turns; local container
  execution remains a documented gap covered by required CI on current main.

## 8. Evidence attached to every release

Release commit/tag object; CI run URLs/conclusions for 9 required checks; final regression report; migration counts, fresh
and upgrade rehearsal/drift output; image ID, GHCR digest and scan/SBOM artifacts; backup/restore evidence; Agent/provider
validation references; production acceptance reports and final operational verdict; known issues/accepted risks with owners/review
  dates; release manager go/no-go timestamp.
