# ResearchFlow — Documentation Consistency Report

**Date:** 2026-12-19
**Milestone:** Final Production Readiness & Release Rehearsal
**Baseline:** `ca01676f0d074afab2ffb75ce07c202e731d94c5` (`main`, PR #55)
**Fix PR:** #56 (`fix/deployment-config-and-restore`), merged `main` `65591310825694befdf42d0865a6219f44429b44`

---

## 1. Method

1. Enumerated active operational/configuration/release documentation: `README.md`, `.env.example`, `deploy/env/production.env.example`, `docs/DEPLOYMENT.md`, `docs/DEPLOYMENT.zh-CN.md`, `docs/deployment/*.md`, `docs/operations/*.md`, `docs/engineering/*.md`, `docs/integrations/*.md`, `docs/security/*.md`, and current v0.1.0 release documents.
2. Verified every relative Markdown link target exists (268 links).
3. Cross-checked documented commands, env variables, script names, required check count, provider/Agent defaults, and release status against implementation and CI on `ca01676`.
4. Audited `.env.example`, `deploy/env/production.env.example`, deployment scripts and docs while executing the isolated rehearsal, updating any statement that diverged from the fixed implementation.
5. Preserved historical dated reports (M1/M2/qualification/acceptance) as historical evidence; did not rewrite them to look current. Only active guides/config templates were corrected.

---

## 2. Link integrity

| Scope | Links checked | Broken |
|---|---|---|
| Active README, env templates, deployment/operations/engineering/integrations/security docs, current v0.1.0 release docs (`ca01676`) | 268 | **0** |
| Same scope on PR #56 branch after docs edits | 268 | **0** |

---

## 3. Findings on `ca01676` and disposition

| ID | Finding | Location | Disposition |
|---|---|---|---|
| D-01 | Production env template enabled `EMBEDDING_SERVICE_URL=http://127.0.0.1:8001/v1` while key blank, contradicting its own "leave blank for lexical-only" comment and failing startup validation; template omitted explicit `RESEARCHFLOW_DEPLOYMENT_MODE=production`, Email/SMTP, `TRUST_PROXY`, and optional backup identity variables | `deploy/env/production.env.example` | **Fixed in PR #56**; regression test added to `apps/web/lib/env.test.ts` |
| D-02 | `.env.example` referenced stale `DEPLOYMENT.md` section numbers/paths for Compose and KEK guidance, had stale loopback-LLM wording, and several non-English comments in an English-only repository | `.env.example` | **Fixed in PR #56** |
| D-03 | Production deployment guide omitted explicit SMTP/email variable setup and documented `check-image-vulns` behavior only partially; operations guide did not describe auth-failure counters/metrics or backup age gauge clearly | `docs/deployment/PRODUCTION-DEPLOYMENT.md`, `docs/operations/OPERATIONS-GUIDE.md` | **Fixed in PR #56** |
| D-04 | Backup/restore guide did not state that the role in `DATABASE_URL` needs `CREATE/DROP DATABASE` permission for the isolated target restore DB, nor target restore identity/bucket requirements alongside the fixed connection behavior | `docs/deployment/BACKUP-AND-RESTORE.md` | **Fixed in PR #56** |
| D-05 | `restore-verify.sh` documented/expected env-derived PostgreSQL endpoint but used libpq defaults (code/doc mismatch) | `deploy/scripts/restore-verify.sh` + docs | **Fixed in PR #56** with tests and doc update |
| D-06 | `README.md` line 621 records historical status at `f94316a` saying "eight required checks" (with parenthetical noting Browser E2E was added as ninth in stabilization). This is a dated historical status line, not a current instruction; final readiness reports supersede it for v0.1.0 decision | `README.md` | **Preserved as historical**, noted for future refresh if desired |
| D-07 | Legacy Vercel/Neon/Blob guide and M9 host-native docs remain in repo for compatibility/historical context; already labeled redirect/historical/profile-specific in PR #55 | `docs/DEPLOYMENT.md`, `docs/DEPLOYMENT.zh-CN.md`, M9 docs | **Accepted as historical**, not active instructions |
| D-08 | Historical release/qualification reports contain dated commit IDs, check counts and run IDs from their own milestones | `docs/reports/**`, `docs/release/**` | **Preserved as dated evidence**; new final readiness reports record current state |

No other contradictions were found in active instructions: documented script names exist (`backup.sh`, `backup-run.sh`, `restore-verify.sh`, `healthcheck.py`, `healthcheck-alert.sh`, `notify.py`, `check-image-vulns.py`, `deploy/minio/provision.sh`), env names match `apps/web/lib/env.ts`, default `AGENT_ENABLED=false` matches Compose/app behavior, and provider-neutral terminology is consistent in current UI/release docs.

---

## 4. Security/policy documentation consistency

| Document | Consistency with implementation | Result |
|---|---|---|
| `deploy/security/image-scan-exceptions.json` | 10 HIGH entries unchanged; used by `check-image-vulns.py`; policy tests 6/6; CI artifact shows 0 CRITICAL / 10 HIGH matching exceptions, 0 blocking | **CONSISTENT** |
| `docs/engineering/CONTAINER_GOVERNANCE.md` | Policy gate, SBOM, digest pins, exception ownership/review-by match workflow/config | **CONSISTENT** (local Docker runtime not re-verified) |
| `docs/engineering/SECURITY_POSTURE.md` | Auth, tenant isolation, rate limits/proxy trust, CSRF, private PDFs, Agent off-by-default match rehearsal observations | **CONSISTENT** |
| `docs/deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md` | Bucket/MinIO, reverse proxy/XFF, TLS/headers, bootstrap claim-before-exposure still list required public steps; none claimed complete | **CONSISTENT (public steps pending)** |
| `docs/engineering/RELEASE_PROCESS.md` | Required 9 contexts, tag/release authorization gates match GitHub ruleset and this milestone's boundaries | **CONSISTENT** |
| `docs/operations/OPERATIONS-GUIDE.md` | Health, metrics auth, backup/alert scripts and systemd/cron timers; timer installation remains operator step | **CONSISTENT after PR #56 updates** |

---

## 5. Release documentation status

- `docs/release/V0.1.0-RELEASE-NOTES.md`, `V0.1.0-RELEASE-DECISION.md`, `V0.1.0-RELEASE-VALIDATION-REPORT.md`, `V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md` on `ca01676` record the candidate at `2a32176`/PR #55 package and state pending ACC acceptance.
- This milestone adds `docs/reports/final-production-readiness/` with seven evidence-backed deliverables covering the final rehearsal at `ca01676` plus PR #56. These new reports explicitly supersede earlier readiness statements for the final qualification decision, while historical reports remain in place as dated records.
- `V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md` still requires human signature for `ACC-01`/`ACC-02`; this milestone does not sign or alter the acceptance record, and no tag/release/publication was performed.
- Documentation is English-only for all artifacts produced by this milestone; pre-existing localized docs (`README.zh-CN.md`, `DEPLOYMENT.zh-CN.md`) remain as explicitly localized documents.

---

## 6. Documentation consistency verdict

**PASS WITH DOCUMENTED LIMITATIONS.** Active operational documentation is link-clean (268/268) and consistent with implementation after PR #56; the production env template, backup/restore scripts and operational guides no longer contradict runtime behavior. Remaining items are historical/dated records, explicitly scoped legacy docs, one optional README historical status refresh, and pending human acceptance/public-deployment records — none of which is a code/doc contradiction blocking the documented self-hosted scope.
