# M1 — Release Blocker Resolution Report

**Report date:** 2026-12-17
**Final integrated code candidate:** `f94316aaa232cdd917182b211509acb603f787a1` (`main` after PR #40; application code identical to `062aae44af4a05e8c7eda91f6d234eb656378bdb`; the final documentation/report PR follows on top)
**Plan baseline:** [`M1-BLOCKER-RESOLUTION-PLAN.md`](./M1-BLOCKER-RESOLUTION-PLAN.md) (initial status snapshot; this report is authoritative for final dispositions)
**Companion reports:** [`M1-FINAL-REGRESSION-REPORT.md`](./M1-FINAL-REGRESSION-REPORT.md), [`M1-CONTAINER-SECURITY-REPORT.md`](../security/M1-CONTAINER-SECURITY-REPORT.md), [`M1-DEPENDENCY-SECURITY-REPORT.md`](../security/M1-DEPENDENCY-SECURITY-REPORT.md), [`M1-HERMES-PRODUCTION-READINESS.md`](../agents/M1-HERMES-PRODUCTION-READINESS.md), [`M1-WORKER-RELIABILITY.md`](../operations/M1-WORKER-RELIABILITY.md)

## 1. Final verdict

**RELEASE BLOCKERS RESOLVED — READY FOR FINAL CANDIDATE VALIDATION**

All M1 release blockers in the audit and plan are resolved or explicitly classified as accepted risks with documented evidence. The final integrated candidate was validated end-to-end (clean install/static/unit/Python suites, fresh 82-migration database, 80 → 82 upgrade rehearsal and post-upgrade app startup, complete DB-gated suites, 47/47 canonical Playwright E2E, manual browser EN LTR/FA RTL/responsive/keyboard/accessibility checks, real production OCI Agent validation, container scan policy and dependency audit, and required CI/CodeQL/Deployment smoke). **No `v0.1.0` tag or software release was created; no public production deployment occurred.** Remaining accepted risks and the separately tracked M2 visual workstream are listed below and do not leave an M1 release blocker open.

## 2. Released PRs and repository state

Merged to `main` for M1 (all normal PR merges after required checks):

| PR | Merge commit | Summary |
|---|---|---|
| #34 | `1cb3ca0261d9208d43767a42bafd564d8fea8dbd` | M1 release blocker resolution plan |
| #35 | `9e086b8dd6c39e5bd6affaac6c2079469bc93986` | Worker lease fencing, poison-task bounds, durable/idempotent audit-spool drain |
| #36 | `91e0590a585a528bed60e39fc2b42f6a96aef67a` | Multi-stage hardened image, vulnerability policy gate/SBOM, Prisma overrides, public ECR mirrors |
| #37 | `99475b53823be82a8693b33290ed51fd8d2009b2` | Hermes manifest/lock, rebuilt `1.0.0-rf.4` plugin 1.4.0/36 tools, real OCI validation |
| #38 | `605ad8925414e50995ba7949dc60914237621fd6` | Prepared release workflow, upgrade rehearsal CI, changelog/release notes/policy refresh, M2 tracking |
| #39 | `062aae44af4a05e8c7eda91f6d234eb656378bdb` | Test-harness fix: strip Prisma-only URL query for `psql` migration rehearsals |
| #40 | `f94316aaa232cdd917182b211509acb603f787a1` | Qdrant static-pie musl release asset (SHA-256 verified) + explicit Qdrant health/`readyz` gate in Compose smoke |

Final integrated code candidate `f94316a`: CI `49934194602`, CodeQL `49934194520`, Deployment smoke `49934194604` all succeeded; all eight required checks green; no open PRs at the time of this report. No `v0.1.0` tag or GitHub Release exists (only the existing documentation pre-release tag `docs-walkthrough-2026-12`).

## 3. Per-finding classification

Classification is exactly one of **RESOLVED**, **ACCEPTED RISK**, **OPEN**, or **NOT APPLICABLE**. Evidence references implementation/tests/CI/decisions; a documentation-only change is not treated as resolution.

### 3.1 Release blockers (RB-01–RB-08)

| ID | Classification | Evidence and rationale |
|---|---|---|
| **RB-01** | **RESOLVED** | PR #29 scoped optional integration secret validation to enabled features and fixed README quick start; re-verified by `apps/web/lib/env.test.ts` in final suite, production builds booted from documented required values in final validation/Compose smoke (`/api/health` env/db ok) and CI Deployment smoke `49934194604`. |
| **RB-02** | **RESOLVED** | PR #32 final-answer invariant (empty/fallback output fails with `empty_final_answer`/`missing_final_answer`, streamed deltas preserved); regression tests in final DB suites (`worker`/`llm-proxy`), and final production OCI 4096-context run `cmxqt2qnn0018i0gs6gufwves` truthfully ended **FAILED `empty_final_answer`** with empty assistant content, while valid runs succeed. |
| **RB-03** | **RESOLVED** | PR #32 LLM proxy accepts `WAITING_APPROVAL`; final approval lifecycle live OCI draft → `approval_required` → owner decision HTTP 200 `APPROVED` → artifact `EXECUTED` and canonical report `PUBLISHED`; DB tests in final suites (`agent-actions.db.test.ts`, `llm-proxy.db.test.ts`). |
| **RB-04** | **RESOLVED** | Canonical `services/hermes/runtime-manifest.json` + `runtime-image.lock.json`; image `researchflow/hermes-agent:1.0.0-rf.4` manifest digest `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0`, plugin 1.4.0/36 tools, Hermes v1.0.0 pinned commit; two independent builds + committed lock byte-identical; final-candidate production OCI revalidation passed (smoke, 51/51 isolation, tool runs, approval/lifecycle/recovery/persistence/cleanup). See `docs/agents/M1-HERMES-PRODUCTION-READINESS.md`. |
| **RB-05** | **RESOLVED** | PR #36 multi-stage runtime, production-only deps, npm/corepack/pnpm/yarn removed, OS patched/zlib purged, non-root UID 1001/cap_drop ALL; final main CI image scan `49934194604` Trivy 0.70.0 PASS: **0 CRITICAL**, 10 individually owned/justified/unexpired HIGH exceptions (`reviewBy` 2027-03-31), 0 blocking; SBOM/Trivy JSON/summary/image ID retained; policy unit tests 6 passed; CI fails closed on CRITICAL/unreviewed/expired HIGH. See container report. |
| **RB-06** | **RESOLVED** | PR #31 restore guards (live DB/bucket refusal, isolated target name, encryption passphrase requirement, `--restore-globals` opt-in), backup/healthcheck fixes and prior encrypted backup → isolated restore drill (`ok:true`, counts/hash matched) remain; `bash -n` passed for all scripts on final candidate. Residual lack of automated CI shell-script tests is classified under H-05 as accepted risk. |
| **RB-07** | **RESOLVED** | PR #29 app unit binds `127.0.0.1:3000`, production env template includes operations/backup/metrics variables and Agent default off, `CRON_SECRET` placeholder/short validation tested; H-09 templates/installer gap closed in final docs/ops PR (installer materializes minio/embedding/external-search/qdrant templates without overwriting, installs external-search unit, `--with-external-search` opt-in tested with stubbed systemctl). Supported topology documented in deployment guides. |
| **RB-08** | **RESOLVED** | PR #38 + final docs PR: `CHANGELOG.md` untagged 0.1.0 section, `V0.1.0-RELEASE-NOTES.md` draft, `.github/workflows/release.yml` manual/non-publishing default (`workflow_dispatch`, `publish=false`, requires exact existing tag + 8 green checks when publishing, records immutable GHCR digest/SBOM/scan, never tags/deploys), RC tag `researchflow-app:0.1.0-rc.1` aligned in Compose/workflows/docs, 82 migration count/pins/policies reconciled. No `v0.1.0` tag/release exists; publication remains explicit future action. |

### 3.2 High findings (H-01–H-12)

| ID | Classification | Evidence and rationale |
|---|---|---|
| **H-01** | **RESOLVED** | PR #32 cancel/recovery reconciliation convergence; final OCI lifecycle cancellation run `cmxqt42ry002fi0gso6lofqzu` (saw RUNNING, cancel HTTP 200, final `CANCELLED`) and recovery run (killed sandbox → `PAUSED`, then re-provisioned and `SUCCEEDED`), plus DB tests in final suites. |
| **H-02** | **RESOLVED** | PR #32 latest-event replay window and streamed-text preservation; final DB suites passed and live SSE replay `m9b3-lifecycle.ts` on run `cmxqt2vu0001ki0gs036v7k9e`: 15 events, resumed from seq 5 with 9 contiguous events, 0 duplicates, pass true. |
| **H-03** | **RESOLVED** | PR #37 manifest-driven config + `assertOciProxyUrl` fail-closed validation for loopback relay origin (unit tests in `config.test.ts`/`oci-driver.test.ts`, 30 targeted tests passed in PR #37; final full suites passed) and configured `AGENT_OCI_UNSHARE`; real OCI smoke/isolation 51/51 on final candidate used loopback relay paths (401/403/auth/egress checks). Docs updated. |
| **H-04** | **RESOLVED** | PR #30 env master-disable precedence + regression tests (`cache-config.test.ts`, provider tests) included in final standard suite (`pnpm -r test` 2,189 passed); Semantic Scholar still disabled by default per provider validation. |
| **H-05** | **ACCEPTED RISK** | Backup/healthcheck defects, restore blast-radius guards, retention docs and encrypted isolated drill were fixed/verified (PR #31; prior drill `ok:true`; `bash -n` passed on final candidate). **Residual accepted risk:** no persistent automated CI shell-script test suite for backup/restore scripts; documented limitation. No release blocker remains because the drill and guards passed; automated script CI tests are a future hardening item. |
| **H-06** | **RESOLVED** | PR #38 added `packages/db/upgrade-baselines.json` (`pre-galaxy-main` = `20261216090000_admin_session_revocation`, 80), `deploy/scripts/upgrade-rehearsal.sh`, `packages/db/scripts/upgrade-fixture.ts`, and required CI database job execution. Final local rehearsal **80 → 82** (`ok:true`, fixture preserved, failed 0, drift none) and final main CI `49934194602` passed the same job; post-upgrade production app `/api/health` ok. |
| **H-07** | **RESOLVED** | Final docs PR fixes `create-bucket` references (`PRODUCTION-DEPLOYMENT`/`docs/DEPLOYMENT.md`), hardcoded `tsx@4.22.4` paths replaced with `pnpm --filter @paper-viewer/db exec tsx --tsconfig ../../apps/web/tsconfig.json ...` / storage bootstrap script; README/operator guides reconciled to actual commands/evidence; relative markdown links checked. Historical docs retain historical commands only where labeled historical. |
| **H-08** | **RESOLVED** | PR #35 added additive `BackgroundTask.lockToken` migration (82nd migration), fenced complete/fail/retry/progress/heartbeat/release predicates, stale worker result discard, poison terminal FAILED at maxAttempts, bounded retries, graceful shutdown semantics, audit spool UUID `spoolId`/P2002 dedupe, file/global locks, fsynced rewrites, corrupt-line preservation, worker periodic drain + CLI + health/metrics observability. Final targeted tests 34 passed (31 unit + 3 real PostgreSQL) and full DB suites/upgrade CI pass; see `docs/operations/M1-WORKER-RELIABILITY.md`. |
| **H-09** | **RESOLVED** | Final docs/ops PR adds committed `deploy/env/minio.env.example`, `embedding.env.example`, `qdrant.yaml.example` (plus existing `external-search.env.example`), updates `deploy/scripts/install-systemd.sh` to materialize missing templates mode 0600 without overwriting, installs `researchflow-external-search.service` (enable with `--with-external-search`), with `bash -n` and stubbed-systemctl installer tests (files created, `@DATA_ROOT@` substituted, existing file preserved, external unit installed/opt-in enabled). Operator docs updated accordingly. |
| **H-10** | **ACCEPTED RISK** | Provider validation documents exact live-vs-mock matrix: OpenAlex/Crossref/arXiv read-only live probes succeeded previously, Governance/local model live OCI run verified with `num_ctx=16384` (and truthful 4096 failure). Paid hosted LLM APIs, live email delivery, SearXNG/external search and real BGE-M3 inference were not live-exercised; Semantic Scholar remains disabled by default with license controls. Accepted documented limitation for v0.1.0 (`docs/integrations/V0.1.0-PROVIDER-VALIDATION.md`). |
| **H-11** | **RESOLVED** | PR #36 overrides `deepmerge-ts` 8.0.2 and `effect` 3.22.1 (actual merged lockfile verified; 3.22.1, not 3.22.2) remove prior two High Prisma tooling advisories. Final `pnpm audit --prod --audit-level high` clean (353 prod deps, 0 advisories); Prisma validate/generate/fresh 82 migrations/80→82 upgrade/no drift/DB suites/build all passed; runtime image prunes dev deps/npm/corepack/pnpm. See dependency report. |
| **H-12** | **RESOLVED** | Final docs/README update records final candidate `f94316a`, actual executed counts/commands, 82 migrations, 80→82 CI upgrade, Hermes rf.4/plugin 1.4.0/Agent conditional support, container/dependency reports, accepted limitations and M2 roadmap link; verification snapshot distinguishes tested vs unverified; relative links checked. |

### 3.3 Security findings (S-01–S-09)

| ID | Classification | Evidence and rationale |
|---|---|---|
| **S-01** | **RESOLVED** | PR #30 enforces `{writable:true}` on archived-workspace Galaxy session/search, website progress and activity presence (Agent cancel intentionally allowed as safety stop); route/access tests passed in final standard suite. |
| **S-02** | **RESOLVED** | PR #30 requires non-disabled + verified email + active OWNER/ADMIN membership before provider loopback test; route tests passed in final suite (`app/api/providers/test/route.test.ts`). |
| **S-03** | **RESOLVED** | PR #30 production default `oci` (process refused in production, `.env.example`/production template ship `oci`); PR #37 rebuilt/revalidated real production OCI path; final candidate OCI smoke/isolation/lifecycle/live tool/cleanup evidence passed; Agent profile included conditionally host-native only with `AGENT_ENABLED=false` default and Compose non-Agent. |
| **S-04** | **ACCEPTED RISK** | Unauthenticated `/api/bootstrap` claim-before-public-exposure remains an operator responsibility; install/production/operations docs require claiming locally/behind access control before public exposure. No setup-secret gate was added; accepted operator control for single-tenant v0.1.0 self-hosted deployments. |
| **S-05** | **ACCEPTED RISK** | Optional website Chromium rendering remains off by default (`WEBSITE_BROWSER_RENDERING=off`) and uses `--no-sandbox` when enabled; docs require host/container isolation if enabled. Manual/E2E testing enabled it only in the disposable validation environment for the website-render scenario. |
| **S-06** | **ACCEPTED RISK** | In-process single-node rate limiters/forgot-password/verify/XFF trust limitations remain documented; reverse proxy must overwrite `X-Forwarded-For`. Multi-replica shared limiter is deferred follow-up; single-node v0.1.0 limitation accepted/documented. |
| **S-07** | **ACCEPTED RISK** | Legacy `/api/settings/*` routes resolve session-default workspace rather than route workspace; low-risk same-user ambiguity accepted for compatibility and documented for future migration. |
| **S-08** | **ACCEPTED RISK** | CSRF relies on SameSite=Lax session cookie design (accepted; documented in security posture/release notes). Dependency advisory portion of S-08 is resolved by H-11 (`pnpm audit --prod` clean, overrides verified); the CSRF design limitation remains accepted. |
| **S-09** | **RESOLVED** | PR #29/#31 fixed restore production-target guards, CRON_SECRET entropy/placeholder validation and host app unit loopback bind `127.0.0.1:3000`; env tests and `bash -n`/guard checks passed; final candidate upgrade/app health and restore-drill evidence referenced. |

### 3.4 M1 acceptance items

| ID | Classification | Evidence and rationale |
|---|---|---|
| **M1-IMG-GATE** | **RESOLVED** | Enforceable `check_image_vulns.py` gate in Deployment smoke and release workflow; CRITICAL always blocks/cannot be excepted; HIGH requires finding-specific owner/justification/unexpired review; SBOM/Trivy JSON/summary/image ID artifacts retained; final main scan `49934194604` PASS 0 CRITICAL/10 accepted owned HIGH/0 blocking; policy tests 6 passed. See container report. |
| **M1-DEP-PRISMA** | **RESOLVED** | Overrides `deepmerge-ts` 8.0.2 / `effect` 3.22.1 verified in merged lockfile; prior two High Prisma tooling advisories dispositioned; final prod audit 0 advisories/353 deps; Prisma schema/generate/fresh+upgrade migration/build/DB tests verified. See dependency report. |
| **M1-HERMES-VERSION** | **RESOLVED** | Canonical manifest/lock image `1.0.0-rf.4`, plugin 1.4.0/36 tools, Hermes commit pinned, env/docs pins aligned, manifest/runtime tests 8 passed, two builds + committed lock byte-identical. |
| **M1-HERMES-VALIDATE** | **RESOLVED** | Final revalidation: OCI smoke, isolation 51/51, cross-user 15/15, live tool runs A/B, 4096 failure reproduction + 16384 resolution, SSE replay/cancel, crash recovery, approval lifecycle, restart persistence, cleanup (no scopes/containers/processes). Profile included conditionally host-native only; Compose non-Agent. See readiness report. |
| **M1-UPGRADE-CI** | **RESOLVED** | Baseline file `packages/db/upgrade-baselines.json`, `upgrade-rehearsal.sh`, `upgrade-fixture.ts` run in required CI database job; local final 80→82 rehearsal `ok:true`, fixture preserved, 0 failed, drift none; final main CI `49934194602` passed. |
| **M1-FINAL-REG** | **RESOLVED** | Final-candidate clean frozen install/generate/validate/lint/standard tests/Python/build, fresh 82 migrations/no drift, complete packages/db 315 + apps/web 2,359 passed/21 skipped, 47/47 Playwright, manual browser QA, CI/CodeQL/Deploy smoke all green on `f94316a`; recorded in final regression report. |
| **M1-MANUAL-QA** | **RESOLVED** | Real Chromium manual inspection of EN LTR, FA RTL, 390 px mobile, Library, Journey, Galaxy (portal/search/exploration/return), Agent disabled/enabled interface, empty/error states, keyboard focus/command palette, accessibility interactions; screenshots inspected; no release-blocking defect found (see regression report §5). Not a screen-reader/WebKit certification. |
| **M1-M2-VISUAL** | **OPEN** | **Deferred/tracked M2 follow-up (not an M1 release blocker).** `docs/release/ROADMAP.md` retains M2 — Galaxy classical scholarly-paper 3D redesign (not planets/spheres/cards), elevated/isometric Journey carpet overview with multiple researcher paths/nodes, full walkthrough re-record and replacement of the GitHub walkthrough asset. M2 is planned/not started and not claimed complete. |

## 4. Accepted risks summary (not resolved)

1. **Container HIGH exceptions:** 10 unfixed Debian base-package HIGH findings (`dpkg`, `gzip`, `libacl1`, ncurses family, `libsystemd0`/`libudev1`, `perl-base`), individually owned by `release-manager`, justified and expiring `2027-03-31`; CRITICAL=0; no scanner suppression.
2. **Operator security controls/limitations:** bootstrap claim-before-public-exposure (S-04); optional Chromium renderer `--no-sandbox` off by default (S-05); single-node in-process rate limiting/XFF trust (S-06); CSRF SameSite=Lax (S-08); legacy `/api/settings/*` workspace ambiguity (S-07).
3. **Live integration coverage:** paid hosted LLM APIs, live email delivery, SearXNG/external search, real BGE-M3 inference and third-party scholarly provider changes beyond recorded read-only probes remain operator/environment-dependent (H-10). Local Ollama production OCI tool runs were exercised with `num_ctx=16384`; default 4096 context fails truthfully.
4. **Supply-chain / testing gaps:** embedding Python requirements ranges and some service base-image tag-pinning gaps; no committed `dependabot.yml` (server-side Dependabot security updates enabled); no automated CI shell-script backup/restore suite (H-05); no WebKit/Firefox/physical mobile/manual screen-reader certification; broad legacy Playwright specs outside canonical 47-test subset remain stale.
5. **Agent host limitations:** AppArmor not enforced on the validation host (Landlock ABI 7 enforced); cgroup CPU quota requires controller delegation (affinity ceiling enforced regardless); local model quality/context requirements; sandbox homes persist until operator cleanup.
6. **M2 visual workstream:** intentionally not implemented in M1; tracked open in roadmap.

## 5. Tag, release, deployment and preservation confirmation

- **No `v0.1.0` tag and no GitHub Release was created.** Only the pre-existing documentation pre-release `docs-walkthrough-2026-12` exists; remote tags were checked via `git ls-remote` and releases via `gh release list`.
- **No public production deployment occurred.** Validation used local disposable PostgreSQL/MinIO/OCI sandbox resources and CI ephemeral runners; all local validation services were stopped/cleaned and no Agent scopes/containers/processes remained.
- **User work preserved:** primary worktree `/home/mehd/Researcher_Lab/ResearchFlow` and its untracked `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` remain untouched (SHA-256 `8fca43e77f8adc351f3658eae3d9fbb61acb7949118fbf544dad4f2cf5ade87a`); dirty WIP worktrees `wip-m2` (14 dirty entries) and `feat-m10c1` (5 dirty entries) remain untouched. No destructive Git operations or broad staging were used.
- **Final documentation PR** merges these reports and operator-doc reconciliation on top of `f94316a`; final remote `main` and its CI runs are verified after merge.
