# ResearchFlow — Final v0.1.0 Release Recommendation

**Date:** 2026-12-19
**Milestone:** Final Production Readiness, Release Rehearsal & Go/No-Go Recommendation
**Starting commit:** `ca01676f0d074afab2ffb75ce07c202e731d94c5` (`main`, PR #55)
**Fix PR:** #56 (`fix/deployment-config-and-restore`, commit `3f9db53fd96c08a8f2d799be87a4d2d8fcc6e9d3`)
**Final main after merge:** `65591310825694befdf42d0865a6219f44429b44`; all 9 required checks green on PR #56 head and on the merged commit.

> **Decision scope:** this recommendation is not publication, deployment or tagging. No `v0.1.0` tag, GitHub Release, registry image publication, public DNS/firewall/TLS change, production credential, or public deployment was created. **REL-10 remains an explicit human authorization gate.**

---

## 1. Evidence base

| Deliverable | File |
|---|---|
| Final Repository Health Report | [`FINAL-REPOSITORY-HEALTH-REPORT.md`](./FINAL-REPOSITORY-HEALTH-REPORT.md) |
| Production Infrastructure Qualification Report | [`PRODUCTION-INFRASTRUCTURE-QUALIFICATION-REPORT.md`](./PRODUCTION-INFRASTRUCTURE-QUALIFICATION-REPORT.md) |
| Deployment Rehearsal Evidence | [`DEPLOYMENT-REHEARSAL-EVIDENCE.md`](./DEPLOYMENT-REHEARSAL-EVIDENCE.md) |
| Security and Residual Risk Assessment | [`SECURITY-AND-RESIDUAL-RISK-ASSESSMENT.md`](./SECURITY-AND-RESIDUAL-RISK-ASSESSMENT.md) |
| Documentation Consistency Report | [`DOCUMENTATION-CONSISTENCY-REPORT.md`](./DOCUMENTATION-CONSISTENCY-REPORT.md) |
| Outstanding Issues Register | [`OUTSTANDING-ISSUES-REGISTER.md`](./OUTSTANDING-ISSUES-REGISTER.md) |
| This recommendation | `FINAL-V0.1.0-RELEASE-RECOMMENDATION.md` |

---

## 2. Qualification matrix

Status values: **PASS** / **PASS WITH LIMITATIONS** / **FAIL** / **NOT VERIFIED** / **NOT APPLICABLE**.

| Dimension | Status | Evidence | Residual limitations / conditions |
|---|---|---|---|
| Remote/local repository state, worktree cleanliness, preserved user state | **PASS** | Local/remote main `ca01676f…`; clean primary worktree; pre-existing stash preserved; no user artifacts deleted; isolated worktrees only | None |
| Branch protection / ruleset / required checks | **PASS** | Ruleset `main-protection` (`29466749`) active, 9 required contexts, strict up-to-date, PR required; unchanged. All 9 green on `ca01676` and on PR #56 merge gate | None |
| Recent PR history / documentation-implementation consistency | **PASS WITH LIMITATIONS** | Recent PRs #51–#55 reviewed; 268/268 active links; 4 doc/template inconsistencies fixed in PR #56 | DOC-01 historical README line; historical dated reports preserved |
| Dependency, code-scanning, secret-scanning and Dependabot alert state | **PASS** | 0 open across all four; `pnpm audit --prod --audit-level high` clean; 0 secret leaks in rehearsal logs/evidence; GitGuardian pass | Historical dismissed/fixed alerts remain in inventory for transparency |
| Container image build, SBOM, vulnerability policy gate | **PASS WITH LIMITATIONS** | Current-main (`ca01676`), PR #56 head (`3f9db53`) and merged-main (`6559131`) artifacts: policy PASS, 0 CRITICAL / 10 HIGH matching unchanged exceptions, 0 blocking, SPDX SBOM retained; 6/6 policy tests; exceptions blob unchanged | Ten HIGH exceptions require explicit release-manager acceptance (`ACC-01`); local Docker daemon unavailable (CI authoritative) |
| Fresh production configuration/secrets validation | **PASS** | Weak-secret fail-closed verified (`CRITICAL APPLICATION_CONFIGURATION_INVALID`, health 500); template defect fixed in PR #56 with regression test | Operators must generate real secrets per guide |
| Database fresh init and upgrade migrations | **PASS** | 83 migrations fresh init; 80→83 upgrade passed; CI DB-gated tests green | None |
| Application startup and health | **PASS** | Production build/start on Node 24.24.0 / Next.js 16.5.3 exact lockfile; health 200 with all checks ok; DB outage 503 and recovery 200 | Supervisor restart timeout advised for invalid-config lingering (`REL-08`) |
| Core authentication/workspace/session workflows | **PASS** | 47/47 rehearsal checks: bootstrap single-owner, login/logout scope, signup+SMTP verification+single-use token, workspace create, password reset + session revocation, workspace isolation 404, admin 403/200 | External SMTP relay not validated (`REL-04`); single-node rate limits/proxy XFF duty (`ACC-02`) |
| PDF upload, worker processing, private download | **PASS** | Upload 200, worker READY (2 pages), private download SHA `a0bf0837…b8894`, unauth 401, cross-tenant 404, worker outage queue → READY recovery | MinIO local binary minor version delta vs Compose pin; CI Compose authoritative (REL-08) |
| Hybrid retrieval, Qdrant, real BGE-M3 embedding | **PASS** | `mode=hybrid` 2 canonical items; Qdrant v1.20.3 auth 401; embedding auth 401, 1024-d; outages degrade to lexical with structured reasons and recover to hybrid | None for tested scope |
| Journey, tasks, Galaxy internal/scholarly discovery | **PASS** | Journey/path/task node/paper node/snapshot 201/200; task created 201; Galaxy internal search 200; live OpenAlex scholarly search returned results; unknown provider 400 | Keyed scholarly providers and SearXNG not enabled/validated (`REL-04`) |
| LLM provider connectivity | **PASS** | Workspace Ollama connection created 201, tested 200 (2 models healthy), draft test 200 | Hosted/paid LLM APIs unvalidated (`REL-04`); local provider validated |
| Agent (where applicable) | **PASS WITH LIMITATIONS** | Disabled by default verified: 404 `AGENT_DISABLED` on conversation create; Compose non-Agent; prior dated host-native OCI qualification exists | Production Agent enablement not authorized/validated (`REL-05`) |
| Restart, outage and recovery behavior | **PASS** | App/worker restart persists session/PDF/retrieval; worker backlog recovers; MinIO 503 structured error + recovery; Qdrant/embedding graceful lexical degradation + recovery; PostgreSQL 503 + recovery; app process stays alive | MinIO outage does not change health status (health 200 while PDF 503) — monitor storage separately (`REL-03`) |
| Backup creation and encryption | **PASS** | After FIX-02: 6 encrypted GPG AES-256 artifacts, manifest SHA-256/sizes, counts/S3 metadata, `last-success.json`, backup-age metric 187 s | Pre-fix backup crashed on empty Hermes root (fixed PR #56); off-host destination/schedule/key custody not operational (`REL-02`) |
| Isolated restore and verification | **PASS** | After FIX-03: isolated DB/bucket/Qdrant/identity restore; DB counts equal, S3 2/2 hashes, Qdrant 14 points/1024-d, report `ok:true`; restored app health/workspace/PDF SHA/hybrid retrieval passed; guards refused live DB/bucket/corrupt backup (exit 2/2/1) | Requires restore DB role with create/drop permission (documented); production-scale restore drill and off-host custody pending (`REL-02`) |
| Healthcheck, metrics and alerting | **PASS WITH LIMITATIONS** | `/api/health`; `/api/metrics` 404/404/200 bearer; `healthcheck.py` 10/10 checks ok exit 0; `notify.py` 200; `healthcheck-alert.sh` backup-stale exit 1 + webhook; `backup-failed` alert delivered on pre-fix crash | systemd unit check skipped on non-systemd host; external pager/SIEM/disk/cert/CPU/memory/queue/auth-failure/migration alerts not built in (`REL-03`) |
| TLS reverse proxy and security headers | **PASS WITH LIMITATIONS** | Local CA TLS 1.3 port 23443; plain HTTP 400; HSTS/CSP/security headers; XFF overwrite configured | Public CA/DNS/firewall/external scan not validated (`REL-01`) |
| Secret non-leakage in logs/evidence | **PASS** | Scan for 20 generated secrets across rehearsal logs/evidence found 0 hits; tracked files contain only env templates | Local generated rehearsal secrets remain only in isolated `/tmp` staging env files (not committed) |
| Documentation consistency | **PASS WITH LIMITATIONS** | 268/268 active relative links; active guides/templates aligned after PR #56; English-only new artifacts | Historical dated reports unchanged; DOC-01 low-severity historical README line |
| Public deployment readiness | **NOT VERIFIED** | No authorized public host/DNS/public CA/firewall; checklist not executed on a real host | REL-01 blocks public exposure |
| Production operations (off-host DR, external monitoring, key custody, drills) | **NOT VERIFIED** | Only loopback backup destination and local alert receiver exercised | REL-02/REL-03 operator prerequisites |
| Hosted/paid optional integrations and Agent production enablement | **NOT APPLICABLE / NOT VERIFIED** | Core Profile A excludes them; keep disabled until separately live-validated and authorized | REL-04/REL-05 |
| Browser/accessibility and >12-user/HA/soak breadth | **NOT VERIFIED** (carried from prior qualification) | Chromium 159 + Firefox 151 previously passed; WebKit/manual assistive/touch/forced-colors and >12-user/HA/soak not tested; not re-run this milestone | REL-06/REL-07 limitations; no universal claims |

---

## 3. What changed during this milestone

Starting from `ca01676`, the isolated production rehearsal exposed three real deployment defects and two documentation gaps:

1. production env template enabled embedding URL with blank key (fail-closed startup rejection for the documented lexical-only configuration);
2. scheduled backup crashed on an existing-but-empty Hermes home root;
3. restore verification ignored `DATABASE_URL` endpoint, breaking non-default PostgreSQL and risking wrong-cluster connections.

All three were reproduced before the fix and corrected in focused PR #56 with regression tests:
- `apps/web/lib/env.test.ts` — 11 tests pass (template/production validation);
- `deploy/scripts/test_backup_script.py` — empty-root manifest destination;
- `deploy/scripts/test_restore_script.py` — env-derived connection URLs, invalid identifier refusal, live-DB refusal;
- `python3 -m unittest discover -s deploy/scripts -p 'test_*.py' -v` — 10 tests OK;
- `bash -n` on all deployment shell scripts passed; 268/268 active doc links intact.
- Rehearsal re-verification: backup 6 artifacts succeeded; restore verified DB/S3/Qdrant and restored app; guards exited 2/2/1 as expected.

PR #56 required checks and merged-main required checks: **all 9 green** (recorded in the release handoff; CI, CodeQL and Deployment smoke runs cited in Final Repository Health Report). No policy, ruleset, exception or historical report was modified.

---

## 4. Remaining blockers and conditions

| Type | Items | Effect on recommendation |
|---|---|---|
| Code blockers | None open in tested core Profile A scope | Does not block |
| Security acceptance | `ACC-01` (10 HIGH exceptions explicit acceptance), `ACC-02` (operational/security risk acknowledgment) | Blocks public release authorization until signed; not a self-hosted artifact blocker |
| Public deployment prerequisite | `REL-01` public host/DNS/public CA TLS/firewall/external validation/bootstrap claim | Blocks public exposure/deployment |
| Operational prerequisites | `REL-02` off-host backup/DR schedule/key custody/drills; `REL-03` external monitoring/pager/SIEM | Blocks relying on production DR/assurance; operator-owned |
| Integration/feature gates | `REL-04` optional hosted providers; `REL-05` Agent production enablement | Keep disabled until separately validated/authorized |
| Coverage/hardening | `REL-06` WebKit/manual accessibility; `REL-07` >12-user/HA/soak; `REL-08` local Docker parity/startup supervision/pinning; `REL-09` legacy hygiene; `DOC-01` README historical line | Documented limitations/optional follow-ups; no block for documented scope |
| Governance | `REL-10` explicit human authorization for tag/release/registry/public deployment/production credentials/Agent enablement | Required process gate; none performed |

---

## 5. Final verdict

# **CONDITIONAL GO**

**Recommendation:** Approve ResearchFlow `v0.1.0` as **release-candidate-ready for the documented self-hosted, single-node, non-Agent Profile A scope** after PR #56 is merged and final `main` required checks are green, **subject to explicit human acceptance and authorization conditions below**. Do **not** publish a tag, GitHub Release, container image or public deployment from this audit.

**Why CONDITIONAL GO (not unconditional GO):**

- **Positive:** clean synchronized repository; active 9-check ruleset; all required checks green; 0 open security alerts; clean production dependency audit; policy PASS with 0 CRITICAL / 10 unchanged owned HIGH exceptions (0 blocking); documentation link-clean and consistent after fixes; 47/47 workflow checks passing; exact-version production stack; fail-closed config; auth/tenant/isolation/session/reset/verification controls verified; PDF/worker/private-download/hybrid retrieval verified; outages degrade gracefully and recover; encrypted backup and isolated restore fully verified after fixes; restored app verified; health/metrics/alerting app-side verified; secret non-leakage verified; no public release action performed.
- **Conditions remaining:** explicit release-manager acceptance of `ACC-01`/`ACC-02`; public deployment prerequisites `REL-01`; operational DR/monitoring prerequisites `REL-02`/`REL-03`; keep optional integrations (`REL-04`) and Agent (`REL-05`) disabled until separately validated/authorized; documented coverage limits (`REL-06`/`REL-07`); explicit human authorization (`REL-10`). These conditions are security/operational/authorization gates and documented scope limits, not open code defects in the tested core scope.

**Why not NO-GO:** no unresolved code-level blocker was found in the tested Profile A scope; the three real defects discovered were deployment-configuration/operational-script defects, each fixed with regression tests and re-verified end-to-end (including full restore and restored-app smoke). The remaining conditions are explicit human acceptance and operator/public-exposure prerequisites that the audit is not authorized to invent or self-certify.

---

## 6. Exact next human authorization actions

1. **Release manager:** review [`SECURITY-AND-RESIDUAL-RISK-ASSESSMENT.md`](./SECURITY-AND-RESIDUAL-RISK-ASSESSMENT.md) and sign/record explicit decisions for **ACC-01** (ten HIGH exceptions; owner `release-manager`, reviewBy `2027-03-31`) and **ACC-02** in [`V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](../../release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md).
2. **Maintainer/release engineer:** if not already merged, merge PR #56 only after all 9 required checks are green; confirm final `main` required checks and image-scan policy PASS on the merged commit.
3. **If public deployment is intended — operator:** obtain explicit authorization for a host/DNS/firewall/TLS, execute and evidence [`PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](../../deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md), including claim-before-exposure `/bootstrap`, public-CA TLS, reverse-proxy XFF overwrite, external scan.
4. **If production DR/operations are intended — operator:** configure off-host encrypted backup destination and separate key custody, install and enable backup/health timers, perform/record a restore drill, configure external monitoring/pager/SIEM for disk/TLS/CPU/memory/queue/auth-failure/migration/backup signals, and use a restore role with target-DB create/drop permission.
5. **Release manager (separate authorization):** decide separately on creating `v0.1.0` tag, GitHub Release, container registry publication, and public deployment. Keep `AGENT_ENABLED=false` and optional paid/hosted integrations disabled until separately validated and authorized.

**Final explicit statement:** This audit does **not** grant release, publication, or deployment authorization. It recommends **CONDITIONAL GO** for the documented self-hosted Profile A release candidate, pending the human acceptance and authorization actions above.
