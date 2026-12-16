# Operations Guide

Operator guide for running ResearchFlow Profile A (core) in production. Agent production deployment is excluded from the v0.1.0 supported profile (see `docs/agents/V0.1.0-AGENT-RELEASE-VALIDATION.md`).

## 1. Health and observability

- **`GET /api/health`** — unauthenticated liveness/readiness: validates env schema (`env`), database (`SELECT 1`), log sink status and audit-spool backlog. HTTP 503 only when env or DB fails; optional dependencies (Qdrant, embedding, external search, LLM, Agent, S3) are never required for health. A non-empty audit spool reports `status:"degraded"` but HTTP 200. No secrets/paths are leaked.
- **`GET /api/metrics`** — requires `Authorization: Bearer <METRICS_TOKEN>` with constant-time compare; returns 404 when token unset/short. Exposes app/db up, task/run counts, audit spool, backup freshness (`BACKUP_STATUS_FILE`) and process metrics; never includes secrets. Smoke tests verify 404 unauthenticated and no secret-shaped output.
- **Logs** — structured JSON to stdout and optional `LOG_DIR` files (`LOG_LEVEL`, retention variables). Secrets are redacted; correlations via `x-request-id`/`traceparent`. Worker logs task lifecycle/errors.
- **Healthcheck probe** — `python3 deploy/scripts/healthcheck.py --env-file <production.env>` checks app `/api/health`, MinIO readiness, Qdrant (if `QDRANT_URL`), embedding service (if configured), worker systemd unit (or `--skip-systemd`), worker log freshness and Hermes sandbox posture. An unset `AGENT_SANDBOX_ROOT` now skips the Hermes home scan instead of scanning the current directory.
- **Alerting** — `deploy/scripts/notify.py` posts JSON to `RESEARCHFLOW_ALERT_WEBHOOK_URL` (optional `RESEARCHFLOW_ALERT_WEBHOOK_TOKEN`); `healthcheck-alert.sh` / `backup-run.sh` invoke it and write failure status for alerting. Configure these variables when using the systemd timers.

## 2. Background worker

- Run one or more `worker` processes (Compose service or `pnpm tasks:worker`). Same image/code as web; startup validates production secrets.
- Handles: `document.extract`, `document.chunk`, `document.backfill`, `embedding.generate`, `embedding.index`, `embedding.reconcile`, `galaxy.expand`, `agent.run`, `infrastructure.noop`. Scheduled digests and website sync run through their own HTTP/routes, not the worker.
- Tasks are claimed atomically from PostgreSQL `BackgroundTask` rows with leases/heartbeats (`lockedAt`), retries with backoff up to `maxAttempts`, stale recovery, workspace validation, and sanitized logs. `SIGTERM`/`SIGINT` stop claiming and requeue unfinished work after grace period (`TASK_SHUTDOWN_GRACE_MS`).
- **Known engine limitations** (audit H-08): no lock-owner fencing predicate on completion/failure; stale requeue ignores `maxAttempts` (poison-pill tasks can requeue indefinitely); shutdown does not abort in-flight handlers and may requeue work still running after grace (at-least-once semantics). Monitor repeated failures/poison tasks; scale replicas and inspect `BackgroundTask` states. A bug/regression in a job does not corrupt canonical records beyond its own transaction; retry/recovery via re-upload/reprocess.
- Worker crash recovery: restart worker; stale `RUNNING` tasks are requeued after `staleAfterMs` (120s default). Agent runs are paused on uncertain loss and require explicit recovery.

## 3. Database operations

- PostgreSQL is canonical. Apply migrations via one-shot `migrate`/`pnpm db:migrate:deploy`; never `migrate dev`/`db push` in production. See `docs/deployment/UPGRADING.md`.
- Verify migration status:
  ```bash
  docker compose -f docker-compose.prod.yml exec -T postgres \
    psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc \
    'select count(*) filter (where finished_at is not null) as applied, count(*) filter (where finished_at is null) as failed from "_prisma_migrations";'
  ```
- Prisma uses its default connection pool; no PgBouncer configuration is shipped. Use direct URLs for migrations and a pooler only with review.
- Common recovery: if DB unavailable, audit events spool locally (`AUDIT_SPOOL_DIR`, fsynced JSONL) and can be drained when DB returns with `pnpm audit:spool:drain` (manual; no automatic timer — add cron/systemd unit if desired). The drain is at-least-once.

## 4. Storage operations

- Private PDFs/files live in S3-compatible storage under workspace-prefixed keys; downloads stream through authenticated app routes (no public/signed URLs). Compose provisions a bucket-scoped app identity via `minio-provision`; keep MinIO root credentials only for provisioning/backup; back up objects and test restore.
- Restart persistence is verified in the CI Deployment smoke and native rehearsal. Missing/unreachable storage breaks uploads/downloads, not app health (health only checks env+DB by design); monitor logs/metrics and storage availability separately.

## 5. Backup, restore, upgrade

- Follow `docs/deployment/BACKUP-AND-RESTORE.md`. Record every drill result; do not claim a backup works without a verified restore. Keep the backup passphrase and `LLM_KEY_ENCRYPTION_SECRET` out-of-band.
- Scheduled systemd timers install with `deploy/scripts/install-systemd.sh`; make sure `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE` is set and readable by the service account, and configure `RESEARCHFLOW_ALERT_WEBHOOK_URL` for alerts.
- Upgrades are forward-only with a pre-upgrade backup (see `UPGRADING.md`).

## 6. Resource and capacity notes

Measured validation environment: 12 CPU / 30 GB RAM host; core app+worker+Postgres+MinIO comfortable in a few GB. Production planning estimate for core: 4 CPU / 8 GB / ~40 GB disk. Optional embedding/BGE-M3 needs ~2.3 GB models and several GB RAM; browser rendering and local LLM inference need additional capacity. Measure before capacity guarantees.

## 7. Troubleshooting matrix

| Area | Check | Action |
| --- | --- | --- |
| App 503 | `/api/health` body `checks.env`/`database` | Fix env validation or DB connectivity; check container logs. |
| Worker not processing | Compose `ps worker`, worker logs, `BackgroundTask` status/attempts | Restart worker; check DB/storage; requeue stale tasks after fixing cause. |
| Uploads fail but app healthy | Storage credentials/bucket; worker logs | Verify bucket-scoped credentials, MinIO health, object prefix permissions. |
| Extractions stuck | `BackgroundTask` payload/status, extraction logs | Check document worker handlers, PDF validity, optional embedding outage (should degrade to lexical). |
| Login fails with valid credentials | Reverse-proxy TLS/`APP_URL`/cookies; logs | Ensure HTTPS or consistent local HTTP cookie setting, clock sync, rate limits. |
| 404 on optional features | Env flags/config | Optional integrations disabled; check provider settings/env. |
| Metrics 404 | `METRICS_TOKEN` length/config | Set ≥16-char token and restart app. |
| Audit spool grows | `/api/health` degraded, metrics counter | Restore DB then run `pnpm audit:spool:drain`; monitor disk. |
| Disk usage high | Docker volumes, backups, logs, embeddings model | Prune old backups only after verified restore; rotate logs per retention. |

## 8. Security operations

- Keep host and base images patched; review container scan/SBOM (tracked by release process).
- Rotate `AUTH_SECRET` (invalidates sessions), provider KEKs (versioned envelope rotation), storage credentials, `CRON_SECRET`, `METRICS_TOKEN`; keep old KEK until envelopes are migrated.
- Reverse proxy should overwrite `X-Forwarded-For`; limit `/bootstrap` exposure until claimed; keep `AGENT_ENABLED=false` for v0.1.0 production; keep browser rendering off unless isolated by host/container policy.
- Report vulnerabilities privately per `SECURITY.md`.
