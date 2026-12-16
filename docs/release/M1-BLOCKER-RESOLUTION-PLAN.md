# ResearchFlow — M1 Release Blocker Resolution Plan

**Repository:** `https://github.com/mehdiFeghhi/ResearchFlow`
**Plan date:** 2026-12-16
**Verified starting `main`:** `0a851074e673417e9ddec9b6dcd8e323b263cc` (PR #33)
**Plan worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m1-release-hardening`
**Companion audit:** [`V0.1.0-RELEASE-AUDIT.md`](./V0.1.0-RELEASE-AUDIT.md)
**Companion readiness report:** [`V0.1.0-RELEASE-REPORT.md`](./V0.1.0-RELEASE-REPORT.md)

## Mission and rules

Resolve the remaining technical, security, operational, and release-engineering blockers identified by the
v0.1.0 audit and prepare the repository for final candidate validation. Do **not** create a `v0.1.0` tag or
publish a software release in M1. Do not mark a blocker resolved on documentation alone.

- Preserve the primary worktree, its untracked
  `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` (SHA-256
  `8fca43e77f8adc351f3658eae3d9fbb61acb7949118fbf544dad4f2cf5ade87a`), and the dirty WIP worktrees
  (`wip-m2`, `feat-m10c1`).
- Stage files explicitly; no `git add -A`, force-push, reset, `git clean`, or unmerged branch deletion.
- Use normal PRs against `main`, wait for the 8 required checks (`main-protection` ruleset `29466749`,
  strict up-to-date), and revalidate remote `main` after each merge.
- Preserve canonical product architecture: one `Paper` model, Workspace-authoritative routing, multi-Journey
  Persian carpet, six locales/RTL, and one unified Galaxy implementation.
- Keep the Agent production profile gated behind `AGENT_ENABLED=false` unless the real production OCI path
  passes validation; a development process-driver test is not production evidence.
- Do not suppress scanner findings to force a green result. Exceptions, if any, must be finding-specific with
  justification, owner, and review/expiry condition; Critical findings are never excepted.

## Workstreams

| PR workstream | Scope | Primary deliverables |
|---|---|---|
| **A. Worker reliability and audit spool** | Lease fencing/token, poison-task terminal state, bounded retries, safe audit-spool drain with idempotency and operator observability | Code, additive migration, unit/DB tests, [`docs/operations/M1-WORKER-RELIABILITY.md`](../operations/M1-WORKER-RELIABILITY.md) |
| **B. Container and dependency security** | Multi-stage runtime image with production-only dependencies and no npm/corepack/pnpm in runtime, refreshed OS packages, non-gating→policy-gated Trivy scan, SBOM/image digest artifacts, Prisma tooling advisory remediation | `Dockerfile`, Compose commands, workflows, scan policy, [`docs/security/M1-CONTAINER-SECURITY-REPORT.md`](../security/M1-CONTAINER-SECURITY-REPORT.md), [`docs/security/M1-DEPENDENCY-SECURITY-REPORT.md`](../security/M1-DEPENDENCY-SECURITY-REPORT.md) |
| **C. Hermes production image and runtime** | Canonical version manifest, rebuild/pin OCI rootfs/image with repository plugin 1.4.0/36 tools, real OCI smoke/isolation/runtime validation, production profile include-or-exclude decision | `services/hermes` build/version assets, docs/env pins, [`docs/agents/M1-HERMES-PRODUCTION-READINESS.md`](../agents/M1-HERMES-PRODUCTION-READINESS.md) |
| **D. Release engineering and upgrade CI** | General upgrade rehearsal in CI, release workflow prepared without publishing, metadata/policy refresh, changelog/release notes, tracked M2 visual follow-up | `.github/workflows`, `CHANGELOG.md`, engineering/release docs, [`docs/release/M1-RELEASE-ENGINEERING.md`](./M1-RELEASE-ENGINEERING.md) |
| **E. Final regression and resolution audit** | Re-run full suites and browser validation on final integrated candidate, reconcile every audit item, final verdict report | [`docs/release/M1-FINAL-REGRESSION-REPORT.md`](./M1-FINAL-REGRESSION-REPORT.md), [`docs/release/M1-BLOCKER-RESOLUTION-REPORT.md`](./M1-BLOCKER-RESOLUTION-REPORT.md) |

## Outstanding blocker mapping

The statuses below are the **initial plan status** at the start of M1. Final status is recorded against
implementation/PR/test evidence in `M1-BLOCKER-RESOLUTION-REPORT.md`; a document-only change cannot close a row.

### Release blockers (audit RB-01–RB-08)

| ID | Root cause | Required implementation in M1 | Acceptance criteria | Tests / evidence | Dependencies | Initial status |
|---|---|---|---|---|---|---|
| **RB-01** | Production startup rejected non-empty placeholder secrets for optional integrations while README omitted them from the quick-start required list | Already fixed in PR #29 (`9e43569`): optional tokens blank in `.env.example`, validation scoped to enabled integrations, embedding key required when URL set, README instructions updated | Copying `.env.example` + documented required values boots production; optional disabled integrations do not fail startup; enabled integrations validate | `apps/web/lib/env.test.ts` (10 passed on PR #29); clean native install rehearsal on resulting `main`; CI Deployment smoke | None | **RESOLVED (prior PR #29; re-verify in final candidate)** |
| **RB-02** | Agent finalization mapped empty completion output or Hermes' fallback "No reply" diagnostic to `SUCCEEDED` + `COMPLETE` | Already fixed in PR #32 (`6871657`): `classifyFinalAnswer`, failure codes `empty_final_answer`/`missing_final_answer`, streamed delta preservation, worker defensive invariant | Empty/fallback final output never reports success; streamed text preserved; regression tests exist | `worker.db.test.ts` + `llm-proxy.db.test.ts` 21 passed on disposable PG; re-run in final regression and ensure real OCI run cannot violate invariant | C (Agent E2E) | **RESOLVED IN CODE (PR #32); production validation pending C** |
| **RB-03** | Staging an approval moved the run to `WAITING_APPROVAL`, but the LLM proxy only resolved `RUNNING` runs, causing `403 No active run` on the next model call | Already fixed in PR #32 (`6871657`): LLM proxy accepts `RUNNING` and `WAITING_APPROVAL`; Tool Gateway already accepted it; DB test added | A run that stages a sensitive approval can make subsequent model calls and complete after approval; cross-user approval remains denied | `llm-proxy.db.test.ts` WAITING_APPROVAL case (part of 21 passed); approval action DB tests; final OCI/E2E approval flow if Agent is included | C (Agent E2E) | **RESOLVED IN CODE (PR #32); production validation pending C** |
| **RB-04** | Pinned OCI image `1.0.0-rf.3` contained plugin 1.1.0/13 read-only tools, while repository plugin is 1.4.0/36 tools including writes/approvals/external research | **C**: create canonical version manifest; make build script read/validate versions; rebuild reproducible OCI rootfs/image with plugin 1.4.0; record digest/build metadata/SBOM/scan; re-pin env/docs; run real OCI smoke + isolation + runtime lifecycle validation; decide profile support | Either (a) real production OCI path passes all required Agent scenarios and docs/env pin the new digest with plugin 1.4.0/36 tools, or (b) Agent production profile stays explicitly excluded with `AGENT_ENABLED=false` and the rebuilt artifact/digest is documented as future-profile evidence; no mismatch remains between repo plugin and deployed image | Build script output, `image-meta.json`, plugin doctor/tool test, `m9b4-oci-smoke.ts`, `m12-oci-isolation.ts`, lifecycle/final-answer/approval/cancel/recovery evidence, env/docs pins | B only if image build shares hardened tooling; C independent of B | **OPEN** |
| **RB-05** | Single-stage Dockerfile shipped devDependencies, npm/corepack/pnpm tooling (`opt/corepack`, `usr/local/lib/node_modules/npm`); 3 CRITICAL/94 HIGH findings scanned non-gating (`exit-code: "0"`); stale base OS packages | **B**: multi-stage build; production-only dependency install in runtime; remove npm/corepack/pnpm from runtime base; refresh/patch OS packages and pin current base digest; change Compose commands to run Node/Prisma/tsx directly without pnpm; enforce scanner policy gate with JSON output, artifact retention, image ID/digest association, and documented exception schema (empty/unused if clean); update CI artifacts/SBOM | Actual production image contains no npm/corepack/pnpm and no devDependencies; clean scan after rebuild reports **0 CRITICAL** and **0 unreviewed HIGH** (or only specific, justified, owned, expiring HIGH exceptions); CI fails on policy violation; SBOM, scan JSON, and image ID/digest retained; Deployment smoke builds/starts/scans the same Dockerfile | Dockerfile/Compose diff; CI Deployment smoke image job (scan JSON, policy output, SBOM, image ID), Compose stack/first-use job, dependency audit, local lint/unit/build; before/after scan comparison | Prisma/tsx runtime changes must preserve migration/worker commands and existing Compose smoke | **OPEN** |
| **RB-06** | Restore script could drop/recreate live DB; no current drill evidence; encrypted backup handling/globals unclear | Already partially/fully remediated by PR #31 (`e37ba0a`): live DB/bucket refusal, isolated-name requirement, encryption/passphrase check, optional `--restore-globals`, `tsx`/unset-Qdrant fixes, healthcheck fix; real encrypted backup→restore drill passed in previous milestone | Restore refuses live DB/bucket and non-isolated target by default; encrypted backup without passphrase fails clearly; current scripts complete encrypted backup + isolated restore with matching counts/hashes; docs match behavior | Guard checks (exit 2), real drill report (`ok:true`, counts and S3 hash match); re-verify scripts in final regression as feasible. Residual: no automated CI test for shell scripts | None | **RESOLVED (PR #31 + drill); verify final** |
| **RB-07** | Host-native profile bound `0.0.0.0`, accepted placeholder `CRON_SECRET`, lacked operational env variables/templates and installed timer requiring passphrase | PR #29 (`9e43569`) fixed loopback start command, env template operations vars/Agent default off, CRON_SECRET validation; supported v0.1.0 production topology is Compose (non-Agent). Host-native installer config templates gap remains under H-09 | Host app unit binds `127.0.0.1:3000`; configured placeholder/short `CRON_SECRET` fails production validation; env template contains metric/alert/backup vars; README/docs clearly scope supported v0.1.0 deployment | `env.test.ts`; systemd unit diff; static syntax checks; docs alignment. H-09 handled separately (narrow supported profile or provide templates) | D (docs/scope) | **PARTIAL — PR #29 fixed core; H-09 / supported-profile scope in D** |
| **RB-08** | Release metadata/policies stale (no v0.1.0 changelog, old baseline facts/counts, image tag `1.0.0`, no release workflow, no version/digest plan) | **D**: define canonical version source (Git tag + release metadata), release candidate naming, immutable refs, commit/image digest association, changelog/security/CI gate/artifact inventory/rollback; update `CHANGELOG.md`, release/versioning/CI/security/container/dependency docs to actual state; add prepared non-publishing release workflow; replace `researchflow-app:1.0.0` tag drift; add draft v0.1.0 release notes | All policy docs agree with actual workflows/counts/plugin/versions; changelog has v0.1.0 release notes + known issues; Compose image reference is explicit and consistent; prepared release workflow builds/scans/records SBOM/digests with publish job gated (no tag/release created/published in M1); no stale “no branch protection/no scan” claims remain | Policy doc diff; workflow YAML review; `docker-compose.prod.yml` reference check; `gh` tags/releases verification (still only old docs pre-release; no `v0.1.0`); CI green on PR | A/B/C outcomes (versions/digests/security gate) | **OPEN** |

### High findings (H-01–H-12)

| ID | Root cause / remaining gap | Required implementation in M1 | Acceptance criteria | Tests / evidence | Dependencies | Initial status |
|---|---|---|---|---|---|---|
| **H-01** | Agent cancel during lost stream left DB `CANCELLING`; stale `WAITING_APPROVAL` skipped/no heartbeat | PR #32 fixed reconciliation/catch convergence to `CANCELLED`, heartbeat includes `WAITING_APPROVAL`, recovered approval with no pending approval pauses `approval_unavailable`; tests added | Cancel/recovery terminal states converge and no stuck rows for tested paths | Worker DB tests (`worker.db.test.ts` part of 21 passed); final OCI/recovery validation if Agent included | C | **RESOLVED IN CODE (PR #32); production validation pending C** |
| **H-02** | Bridge replay read oldest 20k events and empty completion erased streamed answer | PR #32 reads latest 20k then chronological order; empty output does not reset streamed text; DB test added | Replay preserves latest streamed/delivered answer | `worker.db.test.ts` replay test (part of 21 passed); final regression | C | **RESOLVED IN CODE (PR #32); production validation pending C** |
| **H-03** | OCI sandbox entrypoint hardcodes loopback `127.0.0.1:3000`, while proxy URL derives from `APP_URL`/config without validation; `AGENT_EGRESS_ALLOWLIST` naming vs actual path-prefix enforcement | **C**: validate OCI proxy/tool-gateway URLs are loopback relay-compatible (or derive relay/port from config and Landlock consistently); add unit test for rejecting incompatible host/port/protocol; update docs explaining path-prefix relay and egress allowlist semantics | Incompatible Agent proxy URL fails closed with clear UNAVAILABLE/misconfiguration before provisioning; compatible config works in real OCI smoke; docs accurate | `config.test.ts` or `oci-driver.test.ts` new validation test; real OCI smoke; docs diff | C | **OPEN** |
| **H-04** | Galaxy workspace row could re-enable env-disabled provider (incl. Semantic Scholar) | PR #30 fixed env master-disable precedence + regression test | Workspace cannot override operator master-disable; S2 licensing env-off respected | `cache-config.test.ts` + `config.test.ts` + provider route tests (20 passed on PR #30) | None | **RESOLVED (PR #30; re-run final)** |
| **H-05** | Backup/healthcheck defects; restore globals; docs retention contradiction; no automated tests for scripts | Restore guards/encryption/globals-opt-in + healthcheck unset-root fix + retention docs merged PR #31; dirty drill completed; add any needed regression checks in final validation. Automated shell-script test suite remains a documented limitation unless added | Healthcheck no longer scans CWD when root unset; restore safety guards pass; backup/restore drill passes; docs match retention behavior | Guard checks exit 2, backup/restore drill `ok:true`, syntax checks; final report notes lack of persistent script CI tests | None | **RESOLVED EXCEPT automated script-test limitation (PR #31 + drill)** |
| **H-06** | CI only migrates fresh empty DBs; no previous-baseline upgrade rehearsal; weak migration-count assertion | **D**: add a generic upgrade rehearsal to CI `database` job using a checked-in baseline pointer/migration cut and seeded pre-migration fixture: apply baseline migrations to disposable DB, seed legacy data, apply remaining migrations, verify data preservation, migration status, and zero drift; tighten migration count assertion; document baseline update procedure for future releases | CI job fails if migration at/after baseline breaks upgrade or drifts; fresh + upgrade + drift checks both pass on candidate; baseline pointer documented | Local execution against disposable PG 16 + CI `PostgreSQL migrations and DB-gated tests` job logs; test SQL/fixture output; `prisma migrate status/diff` exit codes | D | **OPEN** |
| **H-07** | Broken/nonexistent docs commands (`verify-oci-sandbox.sh`, `create-bucket`, hardcoded tsx path, worker digest scope, axe claim) | PR #29/#31 fixed README missing script, worker scope, accessibility claim, tsx path resolution. **D**: sweep remaining `create-bucket` references in `docs/DEPLOYMENT.md`/`PRODUCTION-DEPLOYMENT.md`, reconcile verification claims with actual runnable commands, link new operator guides; ensure all commands are tested or explicitly illustrative | Repository markdown references no nonexistent Compose service/script; README/operator docs accurately separate tested vs illustrative/unverified; link check clean | `rg` sweep for broken strings; markdown relative-link check; review against actual Compose scripts/package scripts | D | **PARTIAL (PR #29/#31; final sweep in D)** |
| **H-08** | Worker completion/failure had no lease-owner fencing; stale requeue ignored `maxAttempts` (poison tasks infinite); shutdown did not abort handlers; audit spool drain manual-only | **A**: add per-claim `lockToken` fencing column + migration; conditional complete/fail/retry/progress/heartbeat/release updates requiring matching token/owner; stale recovery marks rows with `attempts >= maxAttempts` terminal `FAILED` with diagnostic instead of requeuing forever; worker detects lost-lease result discard without activity/completion; configurable bounded retry behavior documented; add safe audit spool drain mechanism (dedupe id via idempotent key/`spoolId`, file lock, failure recovery, worker periodic drain + CLI, observability/health/metrics) | Stale worker cannot commit/report/retry over a task reclaimed by another worker; repeated stale/poison task stops at terminal FAILED with useful lastError after max attempts; concurrent worker race preserves single completion; spool drain is single-writer, dedupes ambiguous commits, keeps failures, emits result logs, is authorized as operator/system process; tests demonstrate all | Unit tests in `store.test.ts`, `worker.test.ts`; new DB/concurrency integration test if feasible; migration via fresh + upgrade CI; lint/build; operator docs | None (migration adds columns; coordinate with D baseline) | **OPEN** |
| **H-09** | Host-native installer lacked templates for minio.env/embedding.env/qdrant config and omitted external-search unit | **D/A**: either add committed templates/installer generation for host-native units or explicitly narrow v0.1.0 supported deployment to Compose non-Agent and mark host-native installer as future profile with documented gaps; update installer `UNITS`/templates as feasible | No documented supported path requires missing config templates; if templates added, syntax/install dry-run checks pass; operator docs clearly state supported topology | Static installer/unit review, `bash -n`, docs links; final report classification | D | **OPEN** |
| **H-10** | Live integrations mock-only; provider retry gaps; some endpoints unauthenticated/query key exposure | Previous milestone verified live OpenAlex/Crossref/arXiv and running-app Galaxy scholarly search; paid LLM/email/SearXNG/real embedding smoke not exercised. In M1: keep S2 disabled; document live-vs-mock matrix/licensing in provider validation; optionally improve retry gaps if low-risk, otherwise classify as accepted non-blocking limitation with operator guidance | Provider validation report states exact live vs mock vs not-exercised evidence; licensing/S2 controls verified; no claim of live testing without evidence. Remaining integrations explicitly accepted/documented for v0.1.0 | Existing live probe/evidence records; config tests; docs (`docs/integrations/V0.1.0-PROVIDER-VALIDATION.md` + final resolution report) | A/B not required | **PARTIAL / ACCEPTED LIMITATION (documented in final audit)** |
| **H-11** | `pnpm audit --prod` reported 2 high Prisma-tooling advisories (`deepmerge-ts` 7.1.5, `effect` 3.21.0) and single-stage image included dev tooling | **B**: test supported patched override/upgrade (e.g., `deepmerge-ts` >=8, `effect` >=3.22.1 via pnpm overrides or newer compatible Prisma), verify `prisma validate/generate/migrate deploy`, production build, tests, and `pnpm audit --prod`; prune devDependencies/tooling from production image; if any advisory remains in runtime, document exact impact and get explicit risk acceptance | No high/critical advisories in production runtime graph/image without accepted exception; schema generation/validation/migrations/build work on exact patched versions; dependency report records before/after | Lockfile diff, `pnpm audit --prod`, `prisma validate`, `prisma generate`, fresh migration, DB tests, build, CI scan artifact | B | **OPEN** |
| **H-12** | README verification/model claims needed reconciliation with commands/evidence | PR #29/#33 partially corrected; **D/E**: final README update after M1 evidence: verification snapshot dates/commit semantics, tested vs illustrative commands, Agent production profile status, link operator docs, remove obsolete claims, add M2 visual roadmap reference | README statements match actual executed validation and repo state at final candidate; no unverifiable "passed" claim; relative links valid | Diff review against final regression report/CI runs; markdown link check | D/E | **PARTIAL (final update in D/E)** |

### Security findings (S-01–S-09)

| ID | Finding | Prior mitigation / M1 requirement | Acceptance / evidence | Initial status |
|---|---|---|---|---|
| **S-01** | Archived workspace mutation routes omitted `writable` | PR #30 enforced `{writable:true}` on Galaxy session/search, website progress, activity presence; Agent cancel intentionally allowed as safety action; regression tests added | `cache-config.test.ts`/route access tests, lint/test suite; final regression | **RESOLVED (PR #30)** |
| **S-02** | Unverified signup could use `/api/providers/test` loopback probing | PR #30 requires non-disabled + verified email + active OWNER/ADMIN workspace membership before provider test; route tests added | `app/api/providers/test/route.test.ts` (tests passed in 20-test batch); final suite | **RESOLVED (PR #30)** |
| **S-03** | External sandbox driver implicit production default / not isolation-validated | PR #30 production defaults to `oci`, `.env.example` ships `oci`; explicit `external` remains operator-trust; Agent production excluded unless C validates | `config.test.ts` driver tests; env diff; docs; final Agent decision in C | **RESOLVED DEFAULT (PR #30); profile decision pending C** |
| **S-04** | Unauthenticated `/api/bootstrap` can create initial platform admin if exposed before claim | Prior phase documented mandatory claim-before-public-exposure in install/production guides; **optional** bootstrap gate not implemented | Docs require claim locally/behind access control and production checklist includes it; final report records operator responsibility. If a safe gate is implemented/tested, upgrade to resolved; otherwise accepted operator risk for v0.1.0 | **ACCEPTED OPERATOR CONTROL (documented); re-verify docs** |
| **S-05** | Optional website Chromium rendering uses `--no-sandbox` | Off by default (`WEBSITE_BROWSER_RENDERING=off`); prior docs accept risk and require isolated host/container if enabled | Config default test/docs; final report accepted limitation with deployment isolation guidance | **ACCEPTED LIMITATION (off by default)** |
| **S-06** | In-process rate limiters/XFF trust/reset limitations | Single-node v0.1.0 limitation documented; reverse proxy must overwrite XFF; forgot-password/verify/proxy map notes | Docs/production guide; final report accepted limitation | **ACCEPTED LIMITATION (single-node)** |
| **S-07** | Legacy `/api/settings/*` resolve session-default workspace not route workspace | Low-severity same-user ambiguity documented for compatibility | Final report accepted limitation/roadmap note | **ACCEPTED LIMITATION (low, documented)** |
| **S-08** | CSRF relies on SameSite=Lax; dependency advisories | SameSite=Lax accepted design documented; dependency advisories handled by H-11/B | `SECURITY_REVIEW`/posture docs; `pnpm audit` evidence in B | **CSRF ACCEPTED; dependency advisory OPEN until B** |
| **S-09** | Restore production drop risk, placeholder CRON_SECRET, host bind 0.0.0.0 | Fixed PR #29/#31: restore guards/isolation/encryption/globals; cron placeholder/entropy validation; app unit loopback `127.0.0.1:3000` | `env.test.ts`, guard exit-2 checks, systemd diff, backup/restore drill; final regression | **RESOLVED (PR #29/#31)** |

### New M1 acceptance items and deferred work

| ID | Item | Implementation / evidence requirement | Initial status |
|---|---|---|---|
| **M1-IMG-GATE** | Enforceable image scan gate | Critical blocks; High blocks unless specific expiring exception entry; JSON retained; SBOM/image ID/digest association; actual production runtime image passes policy | **OPEN** — B |
| **M1-DEP-PRISMA** | Dependency security analysis and remediation | Investigate Prisma advisory origin, patched versions, compatibility, schema/client/migration/build/scanners; report | **OPEN** — B |
| **M1-HERMES-VERSION** | Canonical Hermes/plugin/image/tool manifest version source | Single authoritative manifest/version validation, no drift between repo plugin 1.4.0/36 tools and pinned image, build provenance | **OPEN** — C |
| **M1-HERMES-VALIDATE** | Real production OCI validation | Build new rootfs/image, run real OCI smoke/isolation/lifecycle/tool/final-answer/approval/cancel/recovery/failure/cleanup; include or exclude production profile based on evidence | **OPEN** — C |
| **M1-UPGRADE-CI** | General upgrade rehearsal in CI | Baseline migration set + seeded data + upgrade + drift/status assertions in required CI check | **OPEN** — D |
| **M1-FINAL-REG** | Final candidate full regression | Clean worktree lint/unit, Prisma validate/generate, fresh + upgrade migrations/drift, full DB-gated tests, Python plugin + embedding tests, production build, canonical Playwright 47/47 (or verified replacement), manual browser English LTR/Persian RTL/responsive/core workflows/empty-error states/keyboard/a11y interactions | **OPEN** — E |
| **M1-MANUAL-QA** | Manual browser validation | English LTR, Persian RTL, responsive layouts, auth/workspace isolation, Library/PDF upload/extraction, Journey, Galaxy, Time Tracking, Agent if enabled, Website Research, navigation/context preservation, error/empty states, keyboard, critical accessibility interactions; do not claim full accessibility certification from automation | **OPEN** — E |
| **M1-M2-VISUAL** | Outstanding visual workstream must remain tracked | Create/update tracked roadmap follow-up **M2 — Galaxy & Journey Visual Redesign and Walkthrough Production** covering classical scholarly papers in 3D interstellar Galaxy (not planets), elevated Research Journey carpet overview/nodes/paths, coherent workflow, full re-recorded walkthrough replacing prior GitHub video asset, updated screenshots/docs. Do not mark complete or remove from plan. | **OPEN — tracked for M2** (not part of M1 blocker code) |

## Required validation commands (planned evidence)

Commands are run in a disposable environment against the final integrated candidate; any command not executed is
reported as not executed rather than implied passed.

```bash
# Static/application
pnpm install --frozen-lockfile
pnpm db:generate
pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma
pnpm -r lint
pnpm -r test
pnpm --filter @paper-viewer/web build

# Python contract services
python3 -m unittest discover -s services/hermes-plugin/tests -v
(cd services/embedding-service && python3 -m unittest discover -s tests -v)

# Database: fresh, upgrade, full DB-gated suites, drift
# CI .github/workflows/ci.yml database job (and local disposable PG rehearsal)

# Browser E2E + manual browser validation
# Canonical 47-test Playwright subset from README against production build + fresh disposable PG/MinIO
```

## Initial gate snapshot

| Gate | Initial status |
|---|---|
| Container image Critical/High resolved or individually accepted; enforceable gate | **OPEN** — B |
| Prisma tooling advisories disposition | **OPEN** — B |
| Hermes production image matches plugin; OCI path validated or explicitly excluded | **OPEN** — C |
| Worker fencing/poison handling/audit-spool operations | **OPEN** — A |
| General upgrade CI job | **OPEN** — D |
| Release metadata/policies/changelog/workflow prepared without publishing | **OPEN** — D |
| Final candidate full regression + manual browser QA | **OPEN** — E |
| Visual redesign / walkthrough video (M2) | **TRACKED FOLLOW-UP — M2**, not complete |

**Expected M1 outcome:** `RELEASE BLOCKERS RESOLVED` or `PASS WITH DOCUMENTED LIMITATIONS` only after
implementation, test, CI, and final-candidate evidence exists for every row. No `v0.1.0` tag or release is
created in M1.
