# ResearchFlow — Production Infrastructure Qualification Report

**Date:** 2026-12-19
**Milestone:** Final Production Readiness & Release Rehearsal
**Baseline commit:** `ca01676f0d074afab2ffb75ce07c202e731d94c5` (`main`, PR #55)
**Fix commit merged:** PR #56 — `65591310825694befdf42d0865a6219f44429b44` (`main`)
**Deployment profile qualified:** Profile A — self-hosted single-node, non-Agent default (`docker-compose.prod.yml`).

> **Authorization boundary:** no public host, DNS, firewall, public CA certificate, container registry publication, tag, GitHub Release or public deployment was created or modified. All checks below ran on loopback-only isolated staging or in GitHub Actions.

---

## 1. Scope and method

Two complementary lines of evidence are used:

1. **GitHub Actions on the exact main candidate** — authoritative Docker image build, SPDX SBOM, Trivy scan/policy gate, PostgreSQL 83-migration fresh/upgrade tests, Python service contract tests, Browser E2E, and the Compose stack first-use smoke (`docker-compose.prod.yml`).
2. **Isolated production rehearsal** — a host-native loopback stack with the same component versions (PostgreSQL 16.14, exact Node `v24.24.0`, Next.js `16.5.3`, Qdrant `v1.20.3`, MinIO local binary `RELEASE.2025-09-07T16-13-09Z` driving the repo's `deploy/minio/provision.sh`, real BGE-M3 embedding service, TLS SMTP, Apache TLS reverse proxy, alert webhook receiver). The host has **no Docker daemon**, so container-specific controls (image scan, Compose health/depends_on, container read-only rootfs/cap-drop, Compose network isolation) are verified by required CI and static configuration review, not re-run locally.

Exact artifacts and logs for the rehearsal are recorded in [`DEPLOYMENT-REHEARSAL-EVIDENCE.md`](./DEPLOYMENT-REHEARSAL-EVIDENCE.md).

---

## 2. Environment and version qualification

| Component | Expected (repo/Compose) | Rehearsal actual | Result |
|---|---|---|---|
| Node.js | `24.24.0` (`.nvmrc`/Dockerfile) | Official `node-v24.24.0-linux-x64`, tarball SHA-256 `e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17` | **PASS** |
| Next.js | `16.5.3` (lockfile) | Clean exact lockfile install in isolated worktree, `16.5.3`; production build and start succeeded | **PASS** |
| PostgreSQL | 16 (`postgres:16-*`) | PostgreSQL 16.14 on isolated port 25432 | **PASS** |
| Qdrant | `v1.20.3` digest-pinned in Compose | Exact `v1.20.3` binary, port 26333, API key required | **PASS** |
| MinIO | Compose pin `RELEASE.2025-10-15T17-29-55Z` | Local binary `RELEASE.2025-09-07T16-13-09Z`; bucket/policy provisioning executed with repo `deploy/minio/provision.sh`; CI Compose uses the pinned image | **PASS WITH LIMITATION** (minor local binary version delta; CI smoke authoritative for the pinned image) |
| Embedding | BGE-M3 `m5-v1`, 1024-d, L2 | Real BGE-M3 model, Python service, auth required, 1024-d vectors validated | **PASS** |
| SMTP | TLS/STARTTLS + auth | Local TLS STARTTLS + AUTH server, verification and reset emails observed | **PASS** |
| Reverse proxy | TLS termination, HSTS/CSP/headers, XFF overwrite | Apache TLS 1.3 local CA; HSTS/CSP/security headers present; plain HTTP → 400; proxy overrides client XFF | **PASS (local CA; public CA not validated)** |
| Alert delivery | `RESEARCHFLOW_ALERT_WEBHOOK_URL`/token | Local webhook receiver captured `rehearsal`, `backup-failed`, `backup-stale` alerts with bearer token | **PASS** |
| Worker | Long-running `task-worker` | Separate worker process consumed queued extraction and embeddings | **PASS** |

**Stale primary worktree warning:** the primary repo's pre-existing `node_modules` contained Next `15.5.29`. It was not used. The rehearsal and tests used the clean exact install in the isolated worktree; CI installs from the exact lockfile. Operators must not reuse a stale local `node_modules`; use `pnpm install --frozen-lockfile`.

---

## 3. Verified controls (rehearsal or CI)

### 3.1 Application deployment

| Control | Verification | Result |
|---|---|---|
| Fail-closed production config validation | Started app with copy of production env containing `AUTH_SECRET=CHANGE_ME_AUTH_SECRET`; startup emitted `CRITICAL APPLICATION_CONFIGURATION_INVALID` with explicit message and `/api/health` returned HTTP 500 | **PASS** |
| Production env template validity | **Pre-fix FAIL** on `ca01676`: template-derived env failed `validateDeploymentSecrets` with `EMBEDDING_SERVICE_API_KEY is required when EMBEDDING_SERVICE_URL is configured`. **Fixed in PR #56** (blank URL, explicit production mode, email/trust-proxy/backup vars) with regression test | **PASS after PR #56** |
| Health endpoint | `/api/health` 200 `{"status":"ok","checks":{"env":"ok","database":"ok","logSink":"ok","auditSpoolPending":0}}`; DB outage → 503 `{"status":"error","checks":{"database":"error"}}` while process stays up; recovers to 200 on DB restart | **PASS** |
| Metrics endpoint | `/api/metrics` 404 unauthenticated, 404 cookie-only, 200 with bearer token; gauges include `researchflow_up`, `database_up`, `audit_spool_pending`, `backup_age_seconds`, background task and auth counters | **PASS** |
| Platform admin endpoints | `/api/admin/overview|logs|audit|health|providers` 200 for platform owner; `/api/admin/health` 403 for non-platform member | **PASS** |
| Process restart persistence | Stop + restart app/worker: new login succeeds, existing session still resolves serving after restart (stored session valid), workspace list 200, PDF SHA-256 matches, hybrid retrieval works | **PASS** |
| Worker outage/backlog recovery | Stop worker, upload a PDF → state `QUEUED`; restart worker → extraction/processing reaches `READY` and retrieval returns 2 canonical items | **PASS** |

### 3.2 Database

| Control | Verification | Result |
|---|---|---|
| Fresh schema initialization | 83 migrations applied to empty isolated PostgreSQL 16.14 cluster | **PASS** |
| Upgrade path | 80-migration database upgraded to 83 migrations successfully | **PASS** |
| Standard tests / DB-gated tests | Required CI `PostgreSQL migrations and DB-gated tests` green (PR #56 head and merged main) | **PASS** |
| Restart durability | DB stop → health 503; start → health 200, sessions/PDF/retrieval intact | **PASS** |
| Restore connection correctness | **Pre-fix defect:** `restore-verify.sh` on `ca01676` used libpq default host/port (failed against non-default port 25432, and would risk the default local cluster). **Fixed in PR #56** with `DATABASE_URL`-derived connection URLs and target identifier validation; restore rehearsal then passed | **PASS after PR #56** |

### 3.3 Object storage, vector index, embedding

| Control | Verification | Result |
|---|---|---|
| MinIO bucket-scoped app identity | Provisioned via `deploy/minio/provision.sh`; app identity can list/read/write only its bucket; access to another bucket and admin API denied | **PASS** |
| Read-only backup identity | Separate policy identity can list/read objects; write/delete denied; backup used it via `BACKUP_ACCESS_KEY_ID`/`BACKUP_SECRET_ACCESS_KEY` | **PASS** |
| Private PDF access | Owner download 200 with matching SHA-256; unauthenticated 401; cross-tenant 404; Presigned/public URL not used; `S3_FORCE_PATH_STYLE=true` path verified | **PASS** |
| MinIO outage behavior | MinIO stopped → health still 200 but PDF download 503 with structured `STORAGE_DOWNLOAD_FAILED` error log (`ECONNREFUSED`, retryable infrastructure category); restart → PDF 200 | **PASS** |
| Qdrant auth and outage | Unauthorized request 401; Qdrant stopped → hybrid retrieval degrades to `mode=lexical` with `dense-unavailable` degradation; restart → `mode=hybrid`, `degraded=[]` | **PASS** |
| Embedding auth and outage | Unauthenticated `/embed` 401; embedding stopped → retrieval degrades to `mode=lexical` with `embedding-failed`; restart → `mode=hybrid`; worker re-embeds/recovers | **PASS** |
| Qdrant dimensional integrity | Collection points 14, dimensions 1024 in source and restored cluster | **PASS** |

### 3.4 Backup and restore

| Control | Verification | Result |
|---|---|---|
| Scheduled backup entrypoint | `backup-run.sh` executed with production env and backup passphrase file; **pre-fix FAIL** when `AGENT_SANDBOX_ROOT` existed with zero user homes (`FileNotFoundError .../hermes/homes-manifest.json`), delivering `backup-failed` alert. **Fixed in PR #56** and regression-tested | **PASS after PR #56** |
| Encrypted artifacts | 6 artifacts, all GPG symmetric AES-256: `postgres.dump.gpg`, `globals.sql.gpg`, `s3.tar.gpg`, `qdrant.tar.gpg`, `config.tar.gpg`, `hermes-homes.tar.gpg`; `manifest.json` records sizes and SHA-256 for each; raw artifacts not plaintext | **PASS** |
| Manifest fidelity | Backup manifest counts: users 2, workspaces 2, papers 2, documents 2, documentChunks 14, embeddings 14, embeddingGenerations 2; S3 2 objects / 31,001 bytes | **PASS** |
| Isolated restore | Into separate database `rf_prq_restore_verify`, separate bucket `rf-prq-restore` with restore-scoped S3 identity, separate Qdrant instance port 26343 with separate API key | **PASS** |
| Restore verification | DB counts equal expected; S3 2/2 objects hash-verified; Qdrant 14 points/1024-d; Hermes homes verified (0 files); `restore-report.json` `ok:true`, `failures:[]` | **PASS** |
| Restored app smoke | App started against restored DB/S3/Qdrant: health 200, workspace list 200, PDF SHA-256 `a0bf083757c3802677b00ac5c641a9afc8269bfa3d12cb3ed19d96f6b56b8894`, retrieval `mode=hybrid`, 5 items, no degradation | **PASS** |
| Safety guards | Restore refused live DB (exit 2), refused live bucket (exit 2), refused tampered ciphertext (`ciphertext hash mismatch: postgres.dump.gpg`, exit 1) | **PASS** |
| Restore role permission | Application role needed `CREATEDB` in the isolated rehearsal to create the target DB; documented in `BACKUP-AND-RESTORE.md` (use dedicated restore/admin role). Live-restore guard prevents pointing at the app DB | **PASS WITH OPERATIONAL REQUIREMENT** |
| Off-host schedule/destination | Not configured; only local loopback destination tested | **NOT VERIFIED / OPERATOR PREREQUISITE** |

### 3.5 Observability and alerting

| Control | Verification | Result |
|---|---|---|
| Structured JSON logs | App/worker logs are JSON with timestamp, level, category, subsystem, event, outcome, environment, service, error category/retryable; verified across auth failures, storage failures, config failure | **PASS** |
| Audit spool / log sink | Health reports `logSink:"ok"`, `auditSpoolPending:0`; metrics expose `researchflow_audit_spool_pending`; audit events persisted (2 audit events in rehearsal DB) | **PASS** |
| Healthcheck script | `deploy/scripts/healthcheck.py --app-url ... --skip-systemd` exit 0; all 10 checks `ok:true` including application, MinIO, Qdrant, embedding (even embedding is reported required in rehearsal config; for lexical-only deployments the cluster config disables URL/key), external-search disabled, sandboxes 0, sandbox posture 0 problems, Hermes homes 0 bound | **PASS (systemd unit check skipped on non-systemd host)** |
| Alert delivery | `notify.py` delivered rehearsal alert HTTP 200; `healthcheck-alert.sh` delivered `backup-stale` when backup status missing and when max age 0 h; `backup-run.sh` delivered `backup-failed` on pre-fix crash | **PASS** |
| Alert script behavior | Shell/Python scripts valid (`bash -n`); `healthcheck-alert.sh` is bash and must be invoked as `bash ...` or executable (documentation uses executable script) | **PASS** |
| Metrics backup age | After backup, `/api/metrics` exposed `researchflow_backup_age_seconds 187.047` | **PASS** |
| External pager/SIEM, disk/cert/CPU/memory/queue threshold alerts | Not built in; operator must configure external monitoring | **NOT VERIFIED / OPERATOR PREREQUISITE** |

### 3.6 Reverse proxy and transport

| Control | Verification | Result |
|---|---|---|
| TLS | Local CA certificate; TLS 1.3 negotiated on port 23443 | **PASS (local CA)** |
| Plain HTTP rejection | HTTP request to TLS port returned 400 | **PASS** |
| Security headers | HSTS, CSP, X-Content-Type-Options, Referrer-Policy, frame protections present on responses | **PASS** |
| Client IP trust | Proxy config overwrote client-supplied `X-Forwarded-For`; app `TRUST_PROXY=true`; single-node rate limiter tested with XFF boundary in prior qualification | **PASS (config-verified)** |
| Public CA / public DNS / external scan | Not performed (no authorized host) | **NOT VERIFIED / AUTHORIZATION GATE** |

---

## 4. Documented intentions vs verified controls

| Area | Documented in repo | Verified in this milestone | Status |
|---|---|---|---|
| Container governance | Digest-pinned images, non-root UID 1001, `cap_drop: ALL`, `no-new-privileges`, read-only rootfs/tmpfs where configured, resource limits (`docs/engineering/CONTAINER_GOVERNANCE.md`, `docker-compose.prod.yml`) | CI build/SBOM/Trivy policy gate and Compose smoke; static review of Compose/Dockerfile; no local Docker daemon for runtime inspection | **VERIFIED BY CI + STATIC; local runtime not re-verified** |
| Image vulnerability gate | 0 CRITICAL, HIGH only via owned/unexpired exceptions, no suppression/downgrade (`deploy/scripts/check-image-vulns.py`, `deploy/security/image-scan-exceptions.json`) | Current-main artifact re-inspected: policy PASS, 0 CRITICAL / 10 HIGH matching unchanged exceptions; 6/6 policy unit tests pass | **PASS** |
| Production deployment steps | `docs/deployment/PRODUCTION-DEPLOYMENT.md`, `docs/operations/OPERATIONS-GUIDE.md` | Steps executed in rehearsal; template/config defects found and fixed in PR #56; docs updated | **PASS after PR #56** |
| Backup/restore | Encrypted 6-artifact backup, isolated restore target, guardrails, report (`docs/deployment/BACKUP-AND-RESTORE.md`) | Executed end-to-end on loopback with separate bucket/DB/Qdrant/identity; script defects fixed | **PASS on loopback; off-host/schedule/key custody operator-owned** |
| Monitoring/alerting | `/api/health`, bearer `/api/metrics`, `healthcheck.py`, `healthcheck-alert.sh`, `notify.py`, proposed systemd timers/cron | All present; health, metrics auth, webhook delivery validated; timers not installed on host | **PARTIAL — operator setup required** |
| Agent containment | Host-native OCI, `AGENT_ENABLED=false` default, AppArmor/Landlock/seccomp guidance, no privileged runtime | Agent disabled verified in production rehearsal (404 `AGENT_DISABLED`); Agent enablement not exercised and not authorized | **DISABLED BY DEFAULT; production enablement NOT VERIFIED** |
| Rate limiting | Single-node in-process limits keyed by trusted client IP with proxy XFF overwrite duty (`SECURITY_POSTURE.md`, `.env.example`) | Config present (`AUTH_RATE_LIMIT_*`); prior qualification recorded; not load-tested in this rehearsal | **DOCUMENTED/QUALIFIED PREVIOUSLY; single-node design limit** |
| Email/SMTP | `SMTP_*`/`EMAIL_*` variables | Local TLS STARTTLS+AUTH email delivered; verification and reset flows passed; Compose has no SMTP service and requires operator config | **PASS on local TLS SMTP; external relay not validated** |
| Observability stack | External monitoring/log shipping left to operator; app exposes structured logs/health/metrics | Verified app-side outputs; no built-in Prometheus/Grafana/Loki stack or pager/SIEM destination | **APP-SIDE VERIFIED; external stack operator-owned** |
| LLM providers | Provider-neutral connections, user/workspace-owned encrypted credentials, local provider test | Ollama connection created/tested via workspace UI API; provider test returned 2 models; draft test succeeded; vault encryption and credential masking confirmed | **PASS for local Ollama** |
| External scholarly discovery | Galaxy providers with optional network access | Live OpenAlex scholarly search returned results; invalid/unknown provider rejected; optional providers disabled by config default where applicable | **PASS (OpenAlex live); other keyed providers not enabled** |

---

## 5. Defects discovered and resolved (PR #56)

1. **Production env template self-contradiction** — `EMBEDDING_SERVICE_URL` enabled with blank API key caused fail-closed startup refusal for a lexical-only deployment derived directly from the shipped template. Fixed template and added regression test.
2. **Backup crash on empty Hermes homes directory** — `backup.sh` wrote `homes-manifest.json` before creating `WORK/hermes`, failing when `AGENT_SANDBOX_ROOT` existed but was empty. Fixed with `dest.mkdir(parents=True, exist_ok=True)` and regression test.
3. **Restore script ignored configured PostgreSQL endpoint** — `restore-verify.sh` used bare libpq defaults for create/drop/restore/verify, failing on non-default PostgreSQL and risking the wrong local cluster. Fixed to derive explicit connection URLs from `DATABASE_URL`, validate target DB identifier, and document target role permission; added guard/regression tests.

All three are operational/deployment defects, not product-logic defects. Each was reproduced before the fix and re-verified after it.

---

## 6. Infrastructure verdict

**PASS WITH DOCUMENTED LIMITATIONS — isolated production rehearsal and CI evidence support the self-hosted, single-node, non-Agent Profile A scope after PR #56. Public-host deployment is NOT qualified/authorized.**

Limitations carried forward:

- Local Docker runtime unavailable; container runtime controls rely on required CI build/SBOM/Trivy + Compose smoke and static configuration, not local runtime inspection.
- Public host, public DNS, public CA TLS, firewall, external scanning and `/bootstrap` public claim-before-exposure are unvalidated (`REL-01`).
- Off-host backup destination, schedule installation, production key custody, restore drills and capacity monitoring are operator prerequisites (`REL-02`).
- Built-in alerts for disk, TLS expiry, CPU/memory, queue backlog, auth-failure spikes and failed migrations are not provided; external monitoring/pager/SIEM must be configured (`REL-03`).
- Hosted/paid LLM/embedding/external SMTP/SearXNG/keyed scholarly providers were not live-validated (`REL-04`).
- Agent remains disabled by default and production Agent enablement is not validated or authorized (`REL-05`).
