# ResearchFlow v0.1.0 — Disaster Recovery and Monitoring Plan

**Date:** 2026-12-19
**Milestone:** Release Governance & Controlled Launch Preparation
**Verified main baseline:** `bf882f92a7a3f74af0d99d9f588cdf43f3b95227`
**Conditions addressed:** REL-02 (backup/DR operations) and REL-03 (external monitoring/alerting)
**Applies to:** Profile A — self-hosted, single-node, non-Agent (`AGENT_ENABLED=false`)
**Document status:** **IMPLEMENTED TOOLING + EXTERNAL PROVISIONING PLAN — NOT OPERATIONAL UNTIL OPERATOR PROVISIONING AND DRILLS**

> **Authority boundary:** no off-host storage, external monitoring, pager/SIEM, production keys or schedules were provisioned by this milestone. Nothing in this plan changes application code or claims production DR readiness. The plan separates repository-implemented tooling from externally required infrastructure and defines human approval/sign-off points.

---

## 1. Status legend

- **VERIFIED** — demonstrated by repository code/tests or isolated rehearsal.
- **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** — script/endpoint/timer exists in repo but external infrastructure or host installation is absent.
- **PENDING HUMAN APPROVAL** — proposed objective/policy/decision requiring named human sign-off.
- **NOT VERIFIED** — no evidence on production-scale or real external infrastructure.
- **DEFERRED TO FUTURE RELEASE** — planned improvement.

---

## 2. Implemented and verified capability inventory

| Capability | Implementation | Evidence (dated) | Status |
|---|---|---|---|
| Encrypted backup creation | `deploy/scripts/backup.sh`; `backup-run.sh` wrapper; GPG symmetric AES-256; artifacts `postgres.dump.gpg`, `globals.sql.gpg`, `s3.tar.gpg`, `qdrant.tar.gpg`, `config.tar.gpg`, `hermes-homes.tar.gpg`; `manifest.json` with SHA-256/sizes/counts | Isolated rehearsal 2026-12-19 (after PR #56): backup-run `exit 0`, 6 artifacts, S3 2 objects/31,001 bytes, manifest hashes; `backup-run.sh` delivered `backup-failed` alert on pre-fix empty-Hermes crash | **VERIFIED (fixture)** |
| Backup schedule definitions | `deploy/systemd/researchflow-backup.timer` daily 02:30 UTC + randomized 20 min, `Persistent=true`; `.service` invokes `backup-run.sh --retain-days 14` with `OnFailure=researchflow-alert@%n.service` | Static unit files in repo; not installed system-wide in validation | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Backup freshness health checks | `researchflow-healthcheck.timer` every 5 min after 5 min boot; `.service` runs `healthcheck-alert.sh --max-backup-age-hours 36`; writes state dir, alerts on failure/staleness | Static unit files; `healthcheck-alert.sh` verified: missing status → exit 1 + `backup-stale` webhook; `--max-backup-age-hours 0` → `backup-stale`; `healthcheck.py --skip-systemd` 10/10 checks exit 0 | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED (timers)** |
| Encrypted isolated restore + verification | `deploy/scripts/restore-verify.sh`; verifies ciphertext hashes before touching targets; restores into isolated target DB/bucket/Qdrant/Hermes; reports counts/S3 hashes/Qdrant points/dimensions/Hermes hashes; refuses live DB/bucket and invalid target identifiers; uses `DATABASE_URL`-derived PostgreSQL endpoint (PR #56) | Isolated rehearsal and merged-main re-run: `ok: true`, counts equal, S3 2/2, Qdrant 14 points/1024-d, failures `[]`; guards exit 2 (`live DB`), 2 (`live bucket`), 1 (tampered ciphertext); restored app health/workspace/PDF SHA/hybrid retrieval passed | **VERIFIED (fixture)** |
| Backup identity permission separation | `deploy/minio/provision.sh` + `BACKUP_ACCESS_KEY_ID`/`BACKUP_SECRET_ACCESS_KEY`; read-only bucket policy; app identity bucket-scoped; restore identity bucket-scoped | Rehearsal verified backup identity read-only, app identity bucket-scoped, forbidden bucket/admin denied | **VERIFIED** |
| Alert delivery | `deploy/scripts/notify.py` posts JSON (`source`, `kind`, `message`, `at`) with optional bearer token; `backup-run.sh`/`healthcheck-alert.sh` invoke it; `researchflow-alert@.service` OnFailure handler | Local authenticated receiver captured `rehearsal`, `backup-failed`, `backup-stale` alerts with expected bearer token; production pager/SIEM not configured | **IMPLEMENTED — LOCAL VERIFIED; PRODUCTION DESTINATION NOT EXTERNALLY PROVISIONED** |
| App health endpoint | `GET /api/health` checks env, PostgreSQL `SELECT 1`, log sink, audit spool; HTTP 503 on env/DB failure; optional dependencies never required | Rehearsal verified 200 healthy, 503 DB outage, 200 recovery; no secrets in body | **VERIFIED** |
| App metrics endpoint | `GET /api/metrics` bearer `METRICS_TOKEN` constant-time compare; 404 unauthenticated / cookie-only; gauges `researchflow_up`, `researchflow_database_up`, `researchflow_audit_spool_pending`, `researchflow_backup_age_seconds`, `researchflow_background_tasks{status}`, `researchflow_agent_runs{status}`, auth counters, HTTP counters | Rehearsal verified 404/404/200; backup age 187.047 after backup; DB up 1; audit spool 0 | **VERIFIED** |
| Structured logs / audit spool | JSON structured logs with redaction; append-only audit events; fsynced local audit spool with drain by worker/CLI; health/metrics expose spool backlog | Rehearsal logs structured across auth denial/storage/config failure; health `logSink: "ok"`, `auditSpoolPending: 0`; no secrets in logs/evidence scan | **VERIFIED** |
| Component healthcheck script | `deploy/scripts/healthcheck.py` checks app, MinIO, Qdrant (if configured), embedding (if configured), external-search (if configured), optional systemd worker/log freshness, sandboxes/Hermes posture | Rehearsal 10/10 checks `ok: true`, exit 0 with `--skip-systemd`; systemd check not validated on non-systemd host | **VERIFIED (except systemd worker check)** |
| Backup retry/failure status | `backup-run.sh` writes `last-failure.json`, exits non-zero, calls `notify.py`; only successful backup updates `last-success.json` | Verified pre-fix failure wrote failure/alert; successful backup wrote `last-success.json` `{"ok":true,"backup":"...","completedAt":"...","retentionDays":14}` | **VERIFIED** |

---

## 3. Disaster recovery specification (REL-02)

### 3.1 Protection model and backup contents

Backups protect PostgreSQL (canonical data), S3/MinIO private objects, Qdrant snapshots (derived index), configuration archive (includes env/KEK material encrypted under the backup passphrase) and Hermes homes when Agent is configured (Agent is disabled in v0.1.0 default; empty root handled after PR #56). All backup artifacts are GPG symmetric AES-256 encrypted; `manifest.json` records ciphertext byte sizes and SHA-256 checksums and non-secret counts. `config.tar.gpg` contains sensitive env/KEK material by design and must be protected accordingly.

### 3.2 Off-host encrypted backup requirement (operator-provisioned)

- **Status:** **IMPLEMENTED — NOT EXTERNALLY PROVISIONED; NOT VERIFIED**. Existing scripts write to a local `--out` directory (or an operator-mounted/attached path). No off-host copy exists in validation.
- [ ] Provision an off-host encrypted destination separated from the application host (different host/server/cloud account/region or equivalent failure domain; operator selects provider; **no provider/credentials invented here**).
- [ ] Transport/sync only the already GPG-encrypted timestamped directory (`<timestamp>/*.gpg` + `manifest.json`) to the off-host destination using an encrypted, authenticated channel (for example, mount a restricted object-store/SFTP path or run the backup command with `--out` explicitly directed to a verified off-host mount with restricted write-only credentials).
- [ ] Use dedicated least-privilege credentials for backup upload/read; do not reuse MinIO root, app credentials, SSH root or production admin credentials. The app's backup identity (`BACKUP_ACCESS_KEY_ID`) is read-only for object data; off-host credentials must likewise be scoped to the backup path.
- [ ] Application credentials must not be able to delete or alter previous off-host backups (immutability/object-lock/versioning is recommended if available; configure retention explicitly and avoid silent overwrite).
- [ ] Verify off-host copy integrity after upload (compare manifest SHA-256 of artifacts, or run `sha256sum` against manifest) and decryptability (GPG decrypt at least one test artifact in a temp location without leaving plaintext).
- [ ] Ensure `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE` (mode 0600) and a secure recovery copy are **never** stored inside the backup destination or on the same failure domain as the only backup copy; store `LLM_KEY_ENCRYPTION_SECRET` (KEK) separately from database/backups as well because losing KEK makes stored provider keys unrecoverable.
- [ ] Configure capacity/growth monitoring and alerts for both local and off-host backup storage; prune only after a verified restore.
- [ ] Document the exact off-host location, access owner, credential rotation, retention period and tested restore path in the operator runbook/authorization record (values are operator-provided; none are assumed here).

### 3.3 Backup schedule, retention, RPO and RTO

| Parameter | Current repository default | Proposed v0.1.0 operating policy (PENDING HUMAN APPROVAL) |
|---|---|---|
| Backup schedule | Daily 02:30 UTC + randomized delay up to 20 min, `Persistent=true` (systemd timer not installed in validation) | Keep at least daily; consider 2–4× daily if data-loss tolerance is tighter. Operator records actual schedule and ensures timer/job is enabled and monitored. |
| Local retention | Wrapper default `--retain-days 14`; deletes only timestamp-named directories older than N days after a successful backup | Choose retention meeting operator policy; suggested baseline 14 days local (keep at least one recent restore-verified copy) and 30–90 days off-host; prune only after verified restore. Proposed values require operator approval. |
| RPO (Recovery Point Objective) | Nominal daily schedule implies **up to ~24 h** potential data loss; no WAL/continuous archiving exists | **Proposed planning target: RPO ≤ 24 h** for the v0.1.0 single-node profile; if a smaller RPO is required, increase backup frequency/off-host cadence or add PostgreSQL WAL archiving (deferred future architecture). Not an SLA until operator approves and verifies. |
| RTO (Recovery Time Objective) | Measured restore ~9.2 s on a tiny loopback fixture (29 objects/78 chunks/78 embeddings) in earlier dated rehearsal; not a production benchmark | **Proposed planning target: RTO ≤ 4 h** for documented small/medium single-node scope, assuming pre-provisioned replacement host/network/credentials, available off-host backup copy, and an operator drill on representative data. Actual RTO depends on dataset size, object count, network throughput, Qdrant snapshot size/key custody/cutover; operator must measure and approve. |
| Backup window/isolation | Online dump via `pg_dump`; application remains running during validation backup | Document consistency assumptions; for large datasets or schema upgrade, take a pre-upgrade backup and verify restore before migration; stop writes for production restore/cutover as needed. |
| Restore drill cadence | Scripts exist; no scheduled drill job | **Proposed: before initial public launch, after every schema/upgrade change, and at least quarterly (every 3 months)**; at least one drill per cycle must restore from the off-host copy into isolated targets and record size/duration/report path. Proposed cadence requires approval. |
| Backup integrity verification | GPG ciphertext hash checks in `restore-verify.sh`; manifest SHA-256; DB counts, S3 hashes, Qdrant points/dimensions, Hermes hashes; restored app smoke (health/login/PDF SHA/retrieval) | Every scheduled backup verifies exit status/manifest; every restore drill runs full `restore-verify.sh` + restored app smoke and records `restore-report.json`; operator reviews `last-success.json`/`last-failure.json` freshness. |

### 3.4 Restore and cutover runbook (operator action)

1. **Detect/declare incident:** confirm scope (DB host/volume loss, MinIO loss, Qdrant loss, accidental deletion, upgrade failure); stop writes / preserve evidence / isolate affected host. If compromise is suspected, preserve evidence and plan credential rotation.
2. **Prepare isolated restore target:** provision PostgreSQL 16 / MinIO or S3-compatible target / optional Qdrant / Hermes root in a separate namespace or host; use a dedicated restore/admin DB role with permission to create/drop the isolated target database (application role does not have `CREATEDB` by default) or pre-create the target DB; pre-provision an isolated target bucket and bucket-scoped restore identity (`--target-s3-access-key`/`--target-s3-secret-key`); use an isolated Qdrant URL/API key.
3. **Execute restore verification:**
   ```bash
   RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/secure/backup.pass \
   deploy/scripts/restore-verify.sh \
     --env-file /path/to/production.env \
     --backup /offhost/backups/<timestamp> \
     --target-db researchflow_restore_verify \
     --target-bucket paper-pdfs-restore \
     --target-qdrant-url http://<isolated-qdrant>:16343 \
     --target-qdrant-api-key <isolated-key> \
     --target-s3-access-key <restore-identity-key> \
     --target-s3-secret-key <restore-identity-secret> \
     --recreate
   ```
   Confirm `restore-report.json` has `ok: true`, `failures: []`, expected counts == restored counts, S3 all hashes verified, Qdrant points/dimensions match, Hermes hashes match (if applicable). Never restore over live DB/bucket; guards refuse this.
4. **Validate restored application:** start app/worker against restored DB/S3/Qdrant on a separate port/host with restored config (including `AUTH_SECRET`, KEK, Qdrant/S3 creds); verify `/api/health` 200, login, workspace, private PDF download SHA, retrieval (hybrid if embedding enabled, lexical fallback otherwise), upload/worker processing. Record duration/dataset size/report path.
5. **Cutover:** stop writes to old environment (if still reachable), repoint production app/worker/config to restored targets, verify health/auth/PDF/retrieval, re-enable traffic; preserve pre-restore state isolated until validation complete. Roll back by switching back only if safe and consistent; migrations are forward-only—do not edit/rollback applied migrations in place. Rotate credentials if compromise suspected; invalidate sessions via `AUTH_SECRET` rotation/password resets/admin.
6. **Post-incident:** record timeline, RPO/RTO actuals, drift/gaps, update backup schedule/retention/monitoring, preserve logs/audit events.

**Notes/gaps:** `globals.sql` extracted for inspection; cluster roles applied only with `--restore-globals` (or pre-provision matching roles). Qdrant is a derived index and can be rebuilt if snapshot unavailable, but snapshot restore is verified when configured. Off-host copy restore is **NOT VERIFIED** until operator performs it. Hermes/Agent homes are not part of the v0.1.0 enabled profile (empty-home backup bug fixed in PR #56).

### 3.5 REL-02 human approval / operator completion record

| Item | Status | Evidence / decision | Owner | Date (UTC) |
|---|---|---|---|---|
| Off-host encrypted destination provisioned & verified | `[ ]` Pending operator | | | |
| Backup timer/scheduler installed and monitored | `[ ]` Pending operator | | | |
| Passphrase/KEK custody separated & tested | `[ ]` Pending operator | | | |
| Retention policy approved (`____` local / `____` off-host days) | `[ ]` Pending human approval | | | |
| RPO target approved (`____`) / RTO target approved (`____`) | `[ ]` Pending human approval | | | |
| Restore drill from off-host copy (date/duration/report) | `[ ]` Pending operator | | | |
| Restored app smoke on drill | `[ ]` Pending operator | | | |
| Capacity monitoring for backup storage | `[ ]` Pending operator | | | |
| Operator/release-manager acceptance | `[ ]` Pending human approval | | | |

---

## 4. External monitoring and alerting plan (REL-03)

### 4.1 Signal matrix: built-in vs external provisioning

| Signal | Built-in in ResearchFlow | External monitoring/alerting to provision | Recommended alert condition / threshold (proposal; tune & approve) | Status |
|---|---|---|---|---|
| Public HTTPS uptime | None beyond app health endpoint | External blackbox/uptime probe against `https://<public-hostname>/api/health` (or public root) | Non-200/TLS failure for 2 consecutive checks; **P1** if user traffic impacted | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Application health | `/api/health` checks env+DB+logSink+audit spool; 503 on env/DB failure | Scrape/probe on internal/public path; log alert on degraded/503 | `/api/health` non-200 or `status!="ok"` for 2 min; **P1** | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Component/dependency health | `healthcheck.py` probes app, MinIO, Qdrant (if configured), embedding, external-search, worker/systemd/log freshness, sandbox posture; `healthcheck-alert.sh` sends `health-failed` webhook on failed required check | Run on host timer/cron; configure receiver; alert on failure/timeout | Any required check failed or script non-zero; **P1/P2** by component | **IMPLEMENTED (script) — NOT EXTERNALLY PROVISIONED (timer/destination)** |
| Database availability/perf/capacity | `/api/health` DB check, `researchflow_database_up`; structured logs; DB container healthcheck | External monitor metrics/health; DB disk/inode/IOPS/connections/latency; replication not applicable single-node | `researchflow_database_up == 0` for 1–2 min (**P1**); DB volume >80% used or <15% free (**P2**, <10% **P1**); connection count >80% max (if measured) | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Storage (MinIO/S3) | `healthcheck.py` MinIO readiness; app returns 503 on storage failure while health stays 200 (by design); structured error logs | External monitoring of MinIO/S3 health, capacity/growth, object delete failures; log alert on `STORAGE_*` errors | Health probe failure >2 min; storage error-rate spike; capacity >80% (**P2**) | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Qdrant (if dense retrieval used) | `healthcheck.py` Qdrant check; retrieval degrades to lexical on outage with structured `dense-unavailable` | Monitor Qdrant readiness/disk/snapshot jobs; alert on degradation log/metrics | Qdrant down >5 min (**P2**; core works lexical but dense unavailable); disk >80% | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Embedding service (if enabled) | `healthcheck.py` embedding readiness; retrieval degrades with `embedding-failed`; worker queues embeddings | Monitor embedding `/health` readiness, CPU/memory/GPU, queue backlog; alert | Embedding unhealthy >5 min (**P2** since lexical fallback works; **P1** if dense retrieval required by operator); CPU saturation | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Host/container resources | `/api/metrics` process metrics; Compose mem/pids limits; no built-in host capacity alert | Node exporter/host metrics/container metrics; alert on CPU, memory/swap, disk usage/inodes, filesystem latency, OOM/restarts, load | Disk/inodes >80% warn / >90% critical (or predicted full <24h); memory >90% for 5 min; CPU >85% for 10 min; swap active; container restarts/OOM; **P2→P1** escalation | **IMPLEMENTED (limits/metrics) — NOT EXTERNALLY PROVISIONED** |
| Worker liveness/queue backlog | `researchflow_background_tasks{status}` gauge; worker logs; systemd/Compose process health; `healthcheck.py` worker checks | Monitor worker process/container restarts, gauge/DB query for pending oldest task, log error rates | Worker down >2 min (**P2**; **P1** if processing required); QUEUED/RUNNING backlog count/time over operator threshold (e.g., >50 tasks or oldest pending >15 min) | **IMPLEMENTED (metrics/health) — NOT EXTERNALLY PROVISIONED** |
| Audit spool/log sink | `/api/health` `auditSpoolPending`, `logSink`; metrics `researchflow_audit_spool_pending`; worker drain; CLI drain | Monitor spool pending/degraded, log volume/disk, worker drain failures; ship structured logs to SIEM/log store | `auditSpoolPending > 0` or health `degraded` for 5 min (**P2**); disk pressure on log volume; drain failures | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| TLS certificate expiry/renewal | App emits HSTS; no built-in cert probe | External certificate expiry/chain monitor + ACME renewal failure alert | Expiry <30 days warn, <14 days **P1/P2**, <7 days **P1**; renewal failure **P1**; chain/hostname error **P1** | **NOT VERIFIED / EXTERNALLY PROVISIONED** |
| Backup failure | `backup-run.sh` writes `last-failure.json`, non-zero exit, `backup-failed` webhook via `notify.py` | Configure production receiver; monitor timer/job failure, log/cron; alert on failure; test delivery | Any failed backup job or `backup-failed` event (**P1/P2** depending data protection policy; recommended **P1** if two consecutive failures) | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED (destination)** |
| Backup staleness/freshness | `last-success.json`, `/api/metrics` `researchflow_backup_age_seconds`, `healthcheck-alert.sh --max-backup-age-hours`, `backup-stale` webhook | Configure destination; external freshness monitor including off-host copy age (local metric alone does not verify off-host copy) | No successful backup for >26 h (daily schedule + delay; warning) or >36 h (script default; **P1**); off-host copy missing/stale beyond approved window; **test alert delivery** | **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Failed migrations / deploy failures | One-shot migrate exits non-zero; CI fresh/upgrade/drift checks; logs | Deployment runner/orchestrator alert on migrate/minio-provision exit !=0; post-deploy migration count check (83 applied, 0 failed) | Any failed migrate/provision (**P1**); schema drift/status failure (**P1**) | **IMPLEMENTED (process) — NOT EXTERNALLY PROVISIONED (runner)** |
| Security events/auth failures | Structured logs with `AUTHORIZATION_SECURITY`/auth failure/rate-limit events; process-local counters `researchflow_auth_failures_total`, `researchflow_auth_rate_limited_total`; audit events; proxy logs | Ship app/proxy logs to SIEM; alert on repeated 401/403/429 per IP/account, login failures, admin actions, config/secret errors, SSRF/disallowed-fetch attempts, privilege changes; monitor GitHub security alerts; review audit events | Rate-limit failures >threshold/IP in 5 min; auth failure surge; new admin user/suspicious privilege change; security alert review daily; credential rotation events | **IMPLEMENTED (logs/audit/metrics) — NOT EXTERNALLY PROVISIONED (SIEM)** |
| Container/OS vulnerability & exception review | CI image policy gate, Trivy JSON/SBOM artifacts, exception file reviewBy `2027-03-31` | Review each release/rebuild; monitor Debian advisories; update exceptions/rebuild when fixed; host patch monitoring | New CRITICAL/HIGH unexcepted blocks build; exception nearing/after expiry fails policy; host updates flagged | **IMPLEMENTED (CI gate) — REVIEW OWNER ACTION** |
| Provider/external integration health | Structured integration failure logs; provider health/connection tests; Galaxy `providerErrors`; retrieval degradation signals | External monitors for chosen providers/email/webhook paths; alert on repeated provider failures | Provider error rate >threshold/5–15 min; email delivery failures; alert webhook non-delivery | **IMPLEMENTED (logs/tests) — NOT EXTERNALLY PROVISIONED** |

### 4.2 Monitoring infrastructure requirements (operator-provisioned)

- [ ] **Uptime/blackbox probe** from at least two external locations (if available) checking public HTTPS `/api/health` (or root), TLS chain/expiry, HTTP→HTTPS redirect and response latency; store results and alert on failure. Endpoint must not reveal secrets (verified health body has only checks/status).
- [ ] **Metrics scraping/collection:** scrape `/api/metrics` with `Authorization: Bearer <METRICS_TOKEN>` from trusted monitoring network (or authenticated proxy path); collect host/container metrics (CPU, memory, swap, disk/inodes, network, container restarts/OOM) with an operator-selected agent; store time series and define retention (recommended ≥30 days; longer for audit/security logs per policy).
- [ ] **Log/audit/SIEM collection:** ship structured JSON logs from app/worker (stdout/log volume) and reverse proxy to operator-selected log store/SIEM; protect logs (may contain user metadata), restrict access, define retention (log defaults: `LOG_RETENTION_DAYS=14`, `LOG_SECURITY_RETENTION_DAYS=90`; adjust per policy); include audit events export/review procedure.
- [ ] **Synthetic/alert tests:** test each alert path end-to-end (health failure, dependency check failure, backup failure/staleness, disk/memory/TLS/SIEM notification) and record results; `notify.py` local delivery is verified, production receiver is not.
- [ ] **Backup monitoring:** monitor backup job exit, `last-failure.json`, `last-success.json`, `researchflow_backup_age_seconds`, off-host copy age/integrity, storage capacity; note `/api/metrics` backup age reads only local `BACKUP_STATUS_FILE` and does **not** verify off-host copy.
- [ ] **Certificate monitoring:** ACME renewal client status + external cert expiry/chain monitor with alerts at 30/14/7 days and renewal failures.
- [ ] **GitHub/repository monitoring:** security alerts (code scanning/Dependabot/secret scanning), required-check failures, release workflow failures, exception expiry; route to release manager/security reviewer.

### 4.3 Incident notification and escalation (operator-defined roles; proposed targets pending approval)

| Severity | Examples | Initial notification | Escalation / response target (proposed) | Evidence/actions |
|---|---|---|---|---|
| **P1 Critical** | Public HTTPS down; app `/api/health` failing; DB unavailable; data loss/corruption; backup failing repeatedly; suspected compromise/secret leak; certificate expired/expiring <7 days; public bootstrap exposed unclaimed | Primary on-call pager/phone + incident channel + security/release manager | Acknowledge ≤15 min; mitigation/cutover begun ≤1 h; status update ≤30 min until restored; post-incident report ≤5 business days | Preserve logs/audit; rotate credentials/KEK if compromise; use DR runbook; record timeline/RPO/RTO |
| **P2 High** | Storage/Qdrant/embedding unavailable with degraded functionality; worker backlog above threshold; disk >80%/predicted full <24 h; backup stale >26 h/off-host copy stale; auth-failure spike; failed migration during maintenance | Pager/chat/email to on-call + engineering owner | Acknowledge ≤30 min during business/on-call coverage; workaround/mitigation ≤4 h; update per incident | Check health/metrics/logs; restart/scale worker or service; preserve evidence; escalate to P1 if customer/data impact |
| **P3 Medium** | Certificate expiry 14–30 days; resource trending toward limit; repeated provider errors; single backup failure (with later success); exception nearing review date | Ticket/chat/email to operator/maintainer | Handle within 1–3 business days | Remediate, update runbook, schedule drill |
| **P4 Low** | Cosmetic doc/monitoring gap; non-urgent hardening; expired optional integration review | Backlog/release planning | Next maintenance/release | Track owner/due date |

- **Notification channels:** operator must configure primary/secondary pager or on-call channel, security contact, release manager contact, and a non-paging audit/SIEM destination. No specific vendor/credentials are assumed.
- **Escalation path:** on-call operator → engineering/maintainer → security reviewer → release manager/owner; for suspected compromise include security reviewer immediately; for public-facing outage include incident commander/communications owner as defined by operator.
- **Runbooks:** health check failure, DB outage/restore, MinIO/Qdrant/embedding failure, worker backlog, TLS renewal, backup/restore failure, disk full, credential/secret leak/rotation (see `docs/deployment/BACKUP-AND-RESTORE.md`, `docs/operations/OPERATIONS-GUIDE.md`, `PRODUCTION-DEPLOYMENT.md` §3.1).
- **Alert delivery validation:** `/api/health`/metrics local verified; `notify.py` local webhook delivery verified (including bearer auth); **production pager/SIEM escalation NOT VERIFIED**.

### 4.4 REL-03 human approval / operator completion record

| Item | Status | Evidence / decision | Owner | Date (UTC) |
|---|---|---|---|---|
| External uptime/TLS probes configured & tested | `[ ]` Pending operator | | | |
| Host/container metrics & resource alerts configured | `[ ]` Pending operator | | | |
| Log/SIEM collection, retention & access controls | `[ ]` Pending operator | | | |
| Backup failure/staleness/off-host monitoring | `[ ]` Pending operator | | | |
| Certificate expiry/renewal alerts | `[ ]` Pending operator | | | |
| Security-event alerts/escalation | `[ ]` Pending operator | | | |
| Pager/on-call/escalation contacts & alert tests | `[ ]` Pending operator | | | |
| Proposed thresholds/RPO/RTO/incident targets approved | `[ ]` Pending human approval | | | |
| Operator/release-manager acceptance | `[ ]` Pending human approval | | | |

---

## 5. Status summary and non-claims

- **Verified (dated fixture only):** backup encryption/artifact generation, restore into isolated target with count/hash/point verification, restored app smoke, local alert delivery, health/metrics auth, structured logs/audit spool, guardrails.
- **Implemented but not externally provisioned:** systemd timers/schedules, off-host backup copy, production webhook/pager/SIEM, external uptime/resources/TLS/cert/disk/queue/auth monitoring, production key custody, restore-role/credential provisioning.
- **Pending human approval:** retention policy, RPO/RTO targets, restore drill cadence, alert thresholds, incident response targets, operator/release-manager sign-off.
- **Not verified:** production-scale backup/restore/RTO benchmark, disk exhaustion, real off-host restore, production pager/SIEM delivery, timer installation on target host, systemd worker check on non-systemd host.
- **Deferred:** PostgreSQL WAL continuous archiving/point-in-time recovery, built-in disk/TLS/CPU/memory/queue/auth/migration alert engine, HA/load-balanced deployment, KMS/HSM integration, automated off-host replication/verification.

**REL-02 / REL-03 status: NOT OPERATIONAL/VERIFIED IN PRODUCTION — requires operator provisioning and human acceptance before relying on production disaster recovery or production operational assurance.**
