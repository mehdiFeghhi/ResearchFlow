# Operations Guide

Operator guide for running ResearchFlow Profile A (core, `AGENT_ENABLED=false`) in production. Profile B (Agent) is **conditionally qualified**, not universally production-qualified, on host-native OCI deployments with documented prerequisites, a capable tool-calling model and provider-specific validation; `AGENT_ENABLED=false` remains the default and Compose is non-Agent (see [`AI-AND-AGENT-QUALIFICATION.md`](../reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md), [`docs/agents/M1-HERMES-PRODUCTION-READINESS.md`](../agents/M1-HERMES-PRODUCTION-READINESS.md) and [`docs/architecture/HERMES-OCI-OPERATIONS.md`](../architecture/HERMES-OCI-OPERATIONS.md)).

## 1. Health and observability

- **`GET /api/health`** — unauthenticated liveness/readiness: validates env schema (`env`), database (`SELECT 1`), log sink status and audit-spool backlog. HTTP 503 only when env or DB fails; optional dependencies (Qdrant, embedding, external search, LLM, Agent, S3) are never required for health. A non-empty audit spool reports `status:"degraded"` but HTTP 200. No secrets/paths are leaked.
- **`GET /api/metrics`** — requires `Authorization: Bearer <METRICS_TOKEN>` with constant-time compare; returns 404 when token unset/short. Exposes app/db up, task/run counts, audit spool, backup freshness (`BACKUP_STATUS_FILE`) and process metrics, including `researchflow_up`, `researchflow_database_up`, `researchflow_audit_spool_pending`, `researchflow_backup_age_seconds`, `researchflow_http_requests_total`, `researchflow_background_tasks{status}` and `researchflow_agent_runs{status}`; never includes secrets. Smoke tests verify 404 unauthenticated and no secret-shaped output.
- **Logs** — structured JSON to stdout and optional `LOG_DIR` files (`LOG_LEVEL`, retention variables). Secrets are redacted; correlations via `x-request-id`/`traceparent`. Worker logs task lifecycle/errors.
- **Healthcheck probe** — `python3 deploy/scripts/healthcheck.py --env-file <production.env>` checks app `/api/health`, S3-compatible object storage via an authenticated bucket-scoped `HeadBucket` using the existing `S3_*` configuration (works with AWS S3, MinIO, Moto and other S3-compatible services), Qdrant (if `QDRANT_URL`), embedding service (if configured), worker systemd unit (or `--skip-systemd`), worker log freshness and Hermes sandbox posture. MinIO's `/minio/health/ready` endpoint is probed only when explicitly requested with `--minio-readiness` or `MINIO_HEALTHCHECK=true`. Health probes never follow HTTP redirects (3xx responses are classified as misconfigured so credentials are not forwarded); IPv6 S3 endpoints use bracketed path-style addressing and virtual-hosted style is rejected for IPv6 literals. An unset `AGENT_SANDBOX_ROOT` skips the Hermes home scan instead of scanning the current directory.
- **Alerting** — `deploy/scripts/notify.py` posts JSON (`source`, `kind`, `message`, `at`) to `RESEARCHFLOW_ALERT_WEBHOOK_URL` (optional `RESEARCHFLOW_ALERT_WEBHOOK_TOKEN`); `healthcheck-alert.sh` / `backup-run.sh` invoke it and write failure status for alerting. Configure these variables when using the systemd timers. Alert delivery was validated only against a local authenticated loopback receiver; a production webhook/pager/SIEM destination has not been validated.

## 2. Monitoring and alerting capability matrix

Legend: **Built-in** = implemented and exercised in the repository/application; **Webhook/script** = available notification script path; **Operator** = must be configured externally by the operator; **Missing** = no built-in implementation exists yet.

| Required signal | 1. Existing application capability | 2. Available webhook integrations | 3. Monitoring that must be configured by operator | 4. Missing functionality requiring implementation |
|---|---|---|---|---|
| **Application health** | `/api/health` validates env + DB + log sink + audit-spool status; `healthcheck.py` probes app HTTP health and component readiness; structured logs. | `healthcheck-alert.sh` sends `health-failed` on healthcheck failure (validated with local receiver). | External HTTPS availability/uptime probe for public deployment; proxy/TLS errors; log/SIEM alerting. | No built-in long-term SLO/uptime dashboard or production pager transport. |
| **Database health** | `/api/health` `checks.database` returns 503 on DB failure; `researchflow_database_up` metric; DB outage recovery validated. | Included in `healthcheck.py`/`health-failed` path. | External monitor `/api/health` and metrics; DB disk/connection/latency monitoring. | No built-in DB connection-saturation/latency threshold alert. |
| **Disk capacity** | Metrics/logs volume exists; `healthcheck.py` does not check host/volume free space; backup write failure via `ulimit` was simulated/detected. | `backup-failed` webhook on failed backup write. | **Required:** host filesystem/inode/volume capacity monitoring (DB, MinIO, Qdrant, logs, audit spool, backups, models) and alert thresholds. | **No built-in disk-capacity alert.** |
| **CPU and memory** | Process/system metrics available (`/api/metrics`); Compose has memory/PID limits; staging measured resource use. | None dedicated. | **Required:** host/container CPU, memory, swap and process saturation monitoring/alerts (especially BGE-M3 embedding). | **No built-in CPU/memory threshold alert.** |
| **TLS certificate expiry** | App emits HSTS behind TLS proxy; no certificate expiry probe. | None dedicated. | **Required:** ACME renewal monitoring + external certificate expiry/chain scan alerts. | **No built-in certificate-expiry check/alert.** |
| **Queue depth** | `researchflow_background_tasks{status}` gauge and DB task rows/logs; worker liveness checked by `healthcheck.py` (systemd). | `health-failed` if worker/log freshness check fails. | **Required:** threshold alerting on queue depth/oldest pending task via metrics/DB queries. | **No built-in queue-backlog threshold alert.** |
| **Failed migrations** | One-shot `migrate` exits non-zero on failure; CI fresh/upgrade/drift checks; deploy logs. | Hookable through deployment runner/platform; no built-in notifier call. | **Required:** deployment pipeline/orchestrator alert on migrate job exit + post-deploy migration count query. | **No dedicated built-in failed-migration alert/runbook automation.** |
| **Repeated authentication failures** | Login/signup/reset rate limits enforced; structured logs (rate-limit codes) and audit events; process-local counters `researchflow_auth_failures_total`/`researchflow_auth_rate_limited_total` on metrics (reset on restart); spoofed-XFF test passed behind overwriting proxy. | None dedicated. | **Required:** log/SIEM/proxy or metrics alert on repeated 401/403/rate-limit events per IP/account. | **No built-in repeated-auth-failure alert webhook/threshold.** |
| **Backup failures** | `backup-run.sh` writes `last-failure.json`, exits non-zero; `last-success.json` not overwritten by failed backup. | `backup-failed` webhook (validated local receiver HTTP 200, bearer token). | Configure production webhook destination and monitor backup timer/unit failures; test alert delivery. | No built-in pager/SIEM forwarding; no automated scheduling install beyond systemd units. |
| **Backup staleness** | `/api/metrics` `researchflow_backup_age_seconds`; `healthcheck-alert.sh --max-backup-age-hours` checks `last-success.json` (also alerts if missing). | `backup-stale` webhook (validated local receiver). | Configure threshold, external alert channel and off-host backup freshness check. | No built-in external pager; age metric covers local `BACKUP_STATUS_FILE` only (not off-host copy verification). |

**Monitoring summary:** application health, DB health, component healthcheck, backup freshness metric and webhook alert delivery exist. Disk capacity, CPU/memory thresholds, TLS certificate expiry, queue backlog thresholds, repeated auth failures and failed-migration alerts are **not built in** and must be covered by external operator monitoring; production pager/SIEM delivery and off-host backup monitoring are operator duties. No new monitoring infrastructure or dependency is introduced by this guide.

## 3. Background worker

- Run one or more `worker` processes (Compose service or `pnpm tasks:worker`). Same image/code as web; startup validates production secrets.
- Handles: `document.extract`, `document.chunk`, `document.backfill`, `embedding.generate`, `embedding.index`, `embedding.reconcile`, `galaxy.expand`, `agent.run`, `infrastructure.noop`. Scheduled digests and website sync run through their own HTTP/routes, not the worker.
- Tasks are claimed atomically from PostgreSQL `BackgroundTask` rows with leases/heartbeats and a per-claim UUID `lockToken`; completion/failure/retry/progress transitions require the matching token/owner, so a stale worker cannot overwrite a reclaimed task. Retries use capped exponential backoff up to `maxAttempts`; stale recovery marks tasks at/over `maxAttempts` terminal `FAILED` with a diagnostic instead of requeueing forever. `SIGTERM`/`SIGINT` stop claiming and release unfinished work after grace (`TASK_SHUTDOWN_GRACE_MS`, default 25s), preserving at-least-once semantics; handlers must remain idempotent.
- Late results/failures from a fenced-out worker are discarded (`task_result_discarded`) without activity/completion records. Inspect `BackgroundTask` rows (`FAILED`, `lastError`, `attempts`, `maxAttempts`) and worker logs; a terminal poison task needs a fix plus a new task/reprocess. Agent runs are paused on uncertain loss and require explicit recovery. Full implementation/test evidence: [`M1-WORKER-RELIABILITY.md`](./M1-WORKER-RELIABILITY.md).

## 4. Database operations

- PostgreSQL is canonical. Apply migrations via one-shot `migrate`/`pnpm db:migrate:deploy`; never `migrate dev`/`db push` in production. See `docs/deployment/UPGRADING.md`.
- Verify migration status:
  ```bash
  docker compose -f docker-compose.prod.yml exec -T postgres \
    psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc \
    'select count(*) filter (where finished_at is not null) as applied, count(*) filter (where finished_at is null) as failed from "_prisma_migrations";'
  ```
  Current schema has 83 migrations; fresh and 80→83 upgrade rehearsals passed.
- Prisma uses its default connection pool; no PgBouncer configuration is shipped. Use direct URLs for migrations and a pooler only with review.
- Common recovery: if PostgreSQL is unavailable, audit events spool locally (`AUDIT_SPOOL_DIR`, fsynced JSONL with per-entry `spoolId`). The task worker drains on startup and periodically (`AUDIT_SPOOL_DRAIN_INTERVAL_MS`, default 60,000 ms; minimum enabled 5,000; `0` disables) with file/global locks, P2002 deduplication and corrupt/failed-line preservation; operators can also run `pnpm audit:spool:drain` as the same service account. `/api/health` reports `auditSpoolPending`/`degraded`, and `/api/metrics` exposes the backlog. Legacy spool lines without `spoolId` retain at-least-once semantics; new entries are effectively once.

## 5. Storage operations

- Private PDFs/files live in S3-compatible storage under workspace-prefixed keys; downloads stream through authenticated app routes (no public/signed URLs). Compose provisions a bucket-scoped app identity via `minio-provision`; keep MinIO root credentials only for provisioning/backup; back up objects and test restore.
- Restart persistence is verified in the CI Deployment smoke and native rehearsal. Missing/unreachable storage breaks uploads/downloads, not app health (health only checks env+DB by design); monitor logs/metrics and storage availability separately. MinIO outage returns controlled 503 on downloads and recovers on restart.

## 6. Backup, restore, upgrade

- Follow `docs/deployment/BACKUP-AND-RESTORE.md`. Record every drill result; do not claim a backup works without a verified restore. Keep the backup passphrase and `LLM_KEY_ENCRYPTION_SECRET` out-of-band.
- **Backup schedule:** repository systemd timer is daily 02:30 UTC (randomized up to 20 min, `Persistent=true`); operator must install/enable and monitor it on the host. Nominal RPO with daily backups is up to ~24 h (not a production SLA; no WAL/continuous archiving).
- **Off-host storage:** encrypted backup copy to an off-host destination is **not configured/verified** by the release validation; operator must set it up and verify restore from it.
- **Retention:** wrapper default `--retain-days 14`; prune only after a verified restore; choose/document retention and storage capacity monitoring.
- **Failure detection/staleness:** `last-failure.json` + `backup-failed` webhook; `last-success.json`/`researchflow_backup_age_seconds` + `backup-stale` webhook; configure production alert destination and test.
- **Restore drills:** run `restore-verify.sh` into isolated DB/bucket/Qdrant/Hermes targets on a schedule and after schema/upgrade changes; record duration/dataset size. Measured ~9.2 s restore is a tiny-fixture procedure demonstration, not a production RTO guarantee.
- **Remaining verification:** see `docs/deployment/BACKUP-AND-RESTORE.md` §5 for schedule/off-host/key-management/retention/RPO/RTO/failure-detection/storage-capacity status.
- Upgrades are forward-only with a pre-upgrade backup (see `UPGRADING.md`); stop writes/isolate before restoring production.

## 6.1 Scheduled HTTP tasks (cron routes)

With `CRON_SECRET` configured (≥16 chars, non-placeholder; unset disables routes), an operator scheduler can call authenticated routes with `Authorization: Bearer $CRON_SECRET`:

- `GET/POST /api/cron/daily-digest` — weekday daily digest/Feishu pipeline (idempotent per workspace/push hour).
- `/api/cron/researchers` — researcher profile/feed maintenance.
- `/api/cron/pdf-snapshots` — PDF snapshot maintenance (note S3/MinIO-only deployments may report `skipped` for Vercel-Blob snapshot pruning; uploaded PDFs persist in the bucket).
- `/api/cron/embedding-reconcile` — embedding reconciliation when embedding/Qdrant configured.
- `/api/cron/document-backfill` — document backfill when needed.

The repository's optional `.github/workflows/digest-trigger.yml` calls daily-digest on a weekday schedule and requires repository secret `CRON_SECRET` and variable `APP_URL`; it fails scheduled runs until configured and is not a required check. Use a host scheduler/cron equivalent for self-hosted deployments, monitor HTTP status/logs, and do not expose `CRON_SECRET` in client code.

## 7. Resource and capacity notes

Measured validation environment: 12 CPU / 30 GB RAM host; 12 concurrent synthetic users / 3 workspaces at 4/8/12 levels (20 s each) produced 0 HTTP errors; staged RSS max ~5.12 GB; CPU BGE-M3 averaged ~5.3 cores during load and was the dominant bottleneck. Core non-embedding planning estimate: 4 CPU / 8 GB / ~40 GB disk; optional BGE-M3 needs ~2.3 GB models and several GB RAM, and CPU embedding benefits from ≥6–8 cores or GPU/remote embedding. Browser rendering and local LLM inference need additional capacity. Do not claim capacity beyond the tested 12-user single-node scope; measure before production commitments.

## 8. Troubleshooting matrix

| Area | Check | Action |
|---|---|---|
| App 503 | `/api/health` body `checks.env`/`database` | Fix env validation or DB connectivity; check container logs. |
| Worker not processing | Compose `ps worker`, worker logs, `BackgroundTask` status/attempts | Restart worker; check DB/storage; requeue stale tasks after fixing cause. |
| Uploads fail but app healthy | Storage credentials/bucket; worker logs | Verify bucket-scoped credentials, MinIO health, object prefix permissions. |
| Extractions stuck | `BackgroundTask` payload/status, extraction logs | Check document worker handlers, PDF validity, optional embedding outage (should degrade to lexical). |
| Login fails with valid credentials | Reverse-proxy TLS/`APP_URL`/cookies; logs | Ensure HTTPS or consistent local HTTP cookie setting, clock sync, rate limits. |
| 404 on optional features | Env flags/config | Optional integrations disabled; check provider settings/env. |
| Metrics 404 | `METRICS_TOKEN` length/config | Set ≥16-char token and restart app. |
| Audit spool grows | `/api/health` degraded, metrics counter, worker drain logs | Restore DB; the worker drains automatically each interval (or run `pnpm audit:spool:drain` as the service account). A stale drain lock clears automatically (≤120s). Monitor disk. |
| Disk usage high | Docker volumes, backups, logs, embeddings model | Prune old backups only after verified restore; rotate logs per retention; configure external capacity alerts. |
| Certificate near expiry / HTTPS failure | External TLS scan/renewal logs | Renew certificate, verify chain/redirect/HSTS; monitor expiry externally. |
| Queue backlog / failed migration | Metrics `researchflow_background_tasks`, migrate exit/logs | Scale/restart worker after fixing cause; inspect `_prisma_migrations`; restore pre-upgrade backup or ship forward fix. |

## 9. Security operations

- Keep host and base images patched; review container scan/SBOM (tracked by release process). Ten existing Debian HIGH exceptions (`ACC-01`, review-by `2027-03-31`) require explicit release-manager acceptance before public release; do not suppress findings or weaken scanner policy.
- Rotate `AUTH_SECRET` (invalidates sessions), provider KEKs (versioned envelope rotation; full procedure in [`docs/deployment/PRODUCTION-DEPLOYMENT.md`](../deployment/PRODUCTION-DEPLOYMENT.md) §3.1), storage credentials, `CRON_SECRET`, `METRICS_TOKEN`; keep old KEK until envelopes are migrated. Rotate backup passphrase by creating a new encrypted backup with a new passphrase and retaining old until replacement verified.
- Reverse proxy must overwrite `X-Forwarded-For`; set `TRUST_PROXY=true` only behind it. Limit `/bootstrap` exposure and claim before public exposure (`ACC-02.1`). Keep `AGENT_ENABLED=false` unless the host satisfies the host-native OCI prerequisites, uses the pinned Agent image/digest, and a capable model/provider has been validated (separate authorization). Keep browser rendering off unless isolated by host/container policy.
- Production release and authorization status: [`docs/release/V0.1.0-RELEASE-DECISION.md`](../release/V0.1.0-RELEASE-DECISION.md), acceptance record: [`docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](../release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md), public deployment checklist: [`docs/deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](../deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md).
- Report vulnerabilities privately per `SECURITY.md`.
