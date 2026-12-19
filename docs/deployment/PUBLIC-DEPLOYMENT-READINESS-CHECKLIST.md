# ResearchFlow v0.1.0 — Public Deployment Readiness & Operator Checklist

**Date:** 2026-12-19
**Applies to:** v0.1.0 release candidate (verified qualification baseline `bf882f92a7a3f74af0d99d9f588cdf43f3b95227` plus the release-governance package; exact release commit recorded at authorization)
**Supported profile:** Profile A self-hosted, single-node, non-Agent (`AGENT_ENABLED=false`); optional Profile B host-native OCI Agent requires separate validation/authorization.
**Companion governance documents:** [`EXTERNAL-INFRASTRUCTURE-READINESS.md`](../reports/release-governance/EXTERNAL-INFRASTRUCTURE-READINESS.md), [`DISASTER-RECOVERY-AND-MONITORING-PLAN.md`](../reports/release-governance/DISASTER-RECOVERY-AND-MONITORING-PLAN.md) and the formal [`RELEASE-AUTHORIZATION-CHECKLIST.md`](../reports/release-governance/RELEASE-AUTHORIZATION-CHECKLIST.md).

> **Current status: NOT VALIDATED FOR PUBLIC EXPOSURE.** No authorized public host, public DNS record, public CA certificate, firewall change, reverse-proxy deployment or external reachability scan exists for this release. The isolated staging validation was loopback-only with a local CA. This checklist is the operator procedure; checking an item is meaningful only when recorded with evidence from the authorized host. Never fabricate a completion record.

---

## 0. Authorization and evidence rules

- [ ] Written authorization exists for the target host, DNS changes, firewall changes, TLS issuance and public exposure.
- [ ] A named operator and rollback/incident contact are recorded.
- [ ] No production credentials are committed to Git, pasted into reports or placed in build args/image layers.
- [ ] Every checked item below has an attached command output/log/report reference and timestamp (do not record an item as passed without evidence).

**Do not expose the application before §3 (claim-before-exposure) is complete.**

---

## 1. Host, DNS, TLS, firewall and reverse proxy

### 1.1 Host and runtime

- [ ] Authorized Linux x86_64 host provisioned and patched; supported Docker Engine 24+ / Compose v2 (validated in CI) or documented native systemd path selected.
- [ ] Capacity reviewed against the tested scope: measured staging used 12 logical CPUs / 30 GiB RAM and supported up to 12 concurrent synthetic users at 20 s per level; the 4 CPU / 8 GB / ~40 GB disk core estimate is a planning estimate, not a benchmark, and CPU BGE-M3 embedding requires additional CPU/RAM or GPU/remote embedding. See [`PERFORMANCE-AND-CAPACITY-REPORT.md`](../reports/real-world-qualification/PERFORMANCE-AND-CAPACITY-REPORT.md).
- [ ] Host clock synchronized (NTP) — session/TLS/webhook timestamps depend on it.
- [ ] Host disk/inode capacity, log rotation and backup volume capacity monitored externally (see §5).
- [ ] Supervisor/container restart policy includes a startup timeout so an invalid-config startup cannot linger (observed Next.js process lifetime behavior).

### 1.2 DNS and TLS

- [ ] DNS A/AAAA record for the chosen hostname points to the authorized host and is verified from an external network.
- [ ] Public CA-issued TLS certificate (e.g. ACME) is issued, valid for the public hostname, and auto-renewal is verified before expiry. Local self-signed CA validation is **not** a public CA validation.
- [ ] TLS certificate expiry monitoring and renewal alerting are configured externally.
- [ ] TLS terminates at the reverse proxy; only the proxy is reachable publicly; the app remains bound to `127.0.0.1:3000`.
- [ ] HTTP→HTTPS redirect is configured and verified.
- [ ] TLS configuration verified externally (TLS 1.2/1.3; no insecure protocol/cipher; chain valid; HSTS observed as `max-age=31536000; includeSubDomains` from the app/proxy as configured).

### 1.3 Firewall and service isolation

- [ ] Default-deny inbound firewall; only TCP 443 (and 80 only if required for redirect/ACME) is publicly reachable.
- [ ] Direct public access to app port 3000, PostgreSQL 5432, MinIO 9000/9001, Qdrant 6333/6334/6335, embedding 8001, external-search/SearXNG, SMTP or metrics is blocked and proven by external port probes.
- [ ] Docker/Compose publishes only `127.0.0.1:3000` for the app; internal networks are not attached to external/public interfaces; no `network_mode: host` added.
- [ ] Service isolation verified: app/worker non-root UID 1001, `cap_drop: ALL`, `no-new-privileges`, read-only external-search rootfs, worker no ports (on a Docker host run `docker inspect`; otherwise record CI Deployment smoke reference and host Docker verification status).

### 1.4 Reverse proxy behavior

- [ ] Reverse proxy forwards to `127.0.0.1:3000` with the correct public Host/Origin.
- [ ] Proxy **overwrites** client-supplied `X-Forwarded-For` (does not trust/append untrusted values); `TRUST_PROXY=true` is set only behind this proxy and `false` otherwise. Test with rotating spoofed `X-Forwarded-For`/`X-Real-IP` headers against the IP rate-limit bucket.
- [ ] Proxy sets `X-Forwarded-Proto: https` and preserves/handles `Host` correctly.
- [ ] Proxy request body limit is compatible with `MAX_PDF_UPLOAD_MB` (default 50) while blocking oversized auth JSON; upstream staging used a 60 MB proxy limit.
- [ ] Proxy timeouts accommodate long-lived SSE/Agent streams if Agent/SSE is ever enabled (staging proxy 75 s was not soak-tested); keep timeouts bounded for untrusted clients.
- [ ] `APP_URL` is the public HTTPS origin; `SESSION_COOKIE_SECURE=true` (default production behavior) and not overridden to `false`.
- [ ] Security headers observed on public HTTPS responses: CSP with per-request nonce + `strict-dynamic`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production.
- [ ] No permissive CORS header is introduced by the proxy; no proxy caching of authenticated API responses.

---

## 2. Production environment variables and secrets

- [ ] `.env` / `production.env` mode `0600`, owned by the service account, excluded from Git and backups except the encrypted config archive.
- [ ] Unique high-entropy generated secrets (do not reuse `.env.example` placeholders): `AUTH_SECRET`, `INGEST_API_KEY`, `POSTGRES_PASSWORD`, MinIO root credentials, bucket-scoped `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`, `QDRANT_API_KEY`, `LLM_KEY_ENCRYPTION_SECRET` (KEK), `METRICS_TOKEN` (≥16 chars), `CRON_SECRET` if cron is enabled, and optional integration tokens only when that integration is enabled.
- [ ] `RESEARCHFLOW_DEPLOYMENT_MODE=production`.
- [ ] `AGENT_ENABLED=false` (default; leave Agent disabled unless separately authorized and host-native OCI prerequisites are validated).
- [ ] `LLM_KEY_ENCRYPTION_SECRET` backed up separately from database/object backups with documented custody; loss makes stored provider keys unrecoverable.
- [ ] MinIO root identity used only for provisioning/admin/backup; app identity is bucket-scoped; backup identity is read-only; never `minioadmin` for the app.
- [ ] `WEBSITE_BROWSER_RENDERING=off` unless explicitly accepted and isolated.
- [ ] Optional integration variables blank unless enabled; enabling embedding requires model files + `EMBEDDING_SERVICE_API_KEY`; enabling external search requires ≥32-char internal token + `SEARXNG_SECRET`; Semantic Scholar remains disabled unless license acknowledged.
- [ ] Email delivery configured (`EMAIL_PROVIDER=smtp` with verified TLS or `resend`) and tested; the `file` outbox is non-production only. Without it, signup verification/password reset/invitations cannot deliver mail.
- [ ] `RESEARCHFLOW_ALERT_WEBHOOK_URL` and optional token configured to a production-monitored destination; tested with a synthetic health/backup alert.
- [ ] `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE` points to a mode-0600 file outside the backup destination; passphrase stored separately from backups.
- [ ] Optional API provider keys configured only through workspace provider connections/legacy encrypted settings; no provider keys in client bundles, proxy logs or Agent sandboxes.

---

## 3. Bootstrap claim-before-exposure procedure (mandatory)

The first unauthenticated visitor to `/bootstrap` can create the initial `PLATFORM_ADMIN` and Workspace OWNER if the instance is reachable. Follow this order strictly:

1. [ ] Deploy the Compose stack (or native services) with the app bound to `127.0.0.1:3000`, with firewall/proxy still closed to the public and no public DNS point to the unclaimed instance.
2. [ ] Confirm `/api/health` returns `status: "ok"` locally.
3. [ ] Reach the app over a local browser or SSH port-forward (`ssh -L 8443:127.0.0.1:3000 host` or localhost proxy) and complete `/bootstrap` as the intended owner with a strong unique password.
4. [ ] Confirm bootstrap is closed: a second bootstrap attempt does not create another owner/workspace; `GET/POST /api/bootstrap` no longer permits owner creation (verify and record the response).
5. [ ] Sign in, confirm the Workspace and owner membership, create/verify a second account or invitation path as appropriate, and upload/extract a test PDF.
6. [ ] Only **after** steps 1–5 are recorded as passed, open the public reverse proxy/firewall/DNS path and perform §4 external validation.

If an instance is accidentally exposed unclaimed, close public access immediately and treat the initial owner as potentially attacker-controlled (reset/rotate secrets or rebuild from clean state).

---

## 4. Deployment and application verification on the authorized host

- [ ] `docker compose -f docker-compose.prod.yml config --quiet` succeeds (or native systemd config validated).
- [ ] `up -d --build` starts PostgreSQL, MinIO, `minio-provision` (exit 0), Qdrant healthy, `migrate` (exit 0), app and worker healthy/running; `docker compose ps` recorded.
- [ ] All 83 migrations applied, zero failed: query `_prisma_migrations` counts (`applied=83, failed=0`); `prisma migrate status` clean if run natively.
- [ ] `/api/health` returns 200 `status: "ok"` through the public HTTPS URL (and `/api/health` does not expose secrets or dependency URLs).
- [ ] `/api/metrics` without bearer token returns 404; with `METRICS_TOKEN` returns 200 bounded gauges including DB/backup age; output contains no secret-shaped data.
- [ ] Public root redirects/login works; secure cookie attributes observed (`Secure; HttpOnly; SameSite=Lax; Path=/`).
- [ ] Authentication: sign-up + email verification delivery works; sign-in/sign-out works; forgot-password email delivers and reset is single-use; session revocation works.
- [ ] Workspace isolation spot check: a second user/non-member cannot read another Workspace's API/private PDF (expect 404).
- [ ] Upload a real PDF in Library; worker completes `document.extract`/`document.chunk`; processing becomes `READY`; private PDF download matches upload SHA-256; no public object URL exists.
- [ ] If embedding/Qdrant enabled: real embedding generation succeeds, Qdrant collection points/dimensions verified, hybrid retrieval returns canonical citations; stop/restart test confirms lexical fallback and recovery.
- [ ] If external scholarly search enabled: live search/health works subject to provider availability and failure isolation; Semantic Scholar off unless licensed.
- [ ] If an AI provider is configured: provider test/model discovery and a small streaming/non-streaming request work; auth failure returns structured error without secret leakage; legacy paper-chat requires an HTTPS provider.
- [ ] If Agent is separately authorized/enabled: validate host-native OCI prerequisites, capable tool-calling model with adequate context, provider-specific tool/stream/timeout/rate-limit behavior, isolation and cleanup; keep Compose non-Agent.
- [ ] Backup: run `backup-run.sh` with passphrase file; 6 encrypted artifacts + manifest exist; freshness metric updates.
- [ ] Restore drill: run `restore-verify.sh` into isolated target DB/bucket/Qdrant/hermes; `ok: true`, hashes/counts match, guards refuse live targets; start restored app on a separate port and verify login/PDF/hybrid retrieval; record report path.
- [ ] Upgrade rehearsal/rollback expectation reviewed: migrations are forward-only; pre-upgrade backup + restore or forward fix is the rollback path.
- [ ] External validation from outside the host network: HTTPS reachability, certificate chain/expiry, HTTP redirect, HSTS/CSP/security headers, DNS resolution, only intended ports open, no internal services reachable, no mixed content console errors; capture command outputs and timestamp.
- [ ] Restart app/worker and (where authorized) host/container replacement; verify session/PDF/retrieval persistence. Confirm graceful shutdown logs and no orphan worker/Agent scopes.

---

## 5. Monitoring and alerting setup (operator-configured)

The application ships health/metrics and a webhook notifier; it does **not** ship built-in alerts for every operational signal. Configure external monitoring/alerting and test delivery for:

- [ ] Application health endpoint (`/api/health`) and external HTTPS availability.
- [ ] PostgreSQL health (`/api/health` database check, `researchflow_database_up`) and disk usage on database volume.
- [ ] MinIO/S3 availability and capacity; Qdrant availability if used; worker process/log freshness; embedding service health if used.
- [ ] Disk/filesystem capacity and inode usage on host and all named volumes; backup storage capacity/growth.
- [ ] CPU and memory usage / saturation thresholds (including embedding/BGE-M3 usage if enabled).
- [ ] TLS certificate expiry and renewal failures.
- [ ] Background queue depth/backlog thresholds using `researchflow_background_tasks{status}` metrics and/or Admin/DB inspection.
- [ ] Failed migrations / one-shot `migrate`/`minio-provision` non-zero exit and deploy failure.
- [ ] Repeated authentication failures/login rate-limit events from structured logs or proxy logs.
- [ ] Backup failures (`last-failure.json`, `backup-failed` webhook) and backup staleness (`last-success.json`, `researchflow_backup_age_seconds`, `backup-stale` webhook, `healthcheck-alert.sh`).
- [ ] Dependency health alert webhook (`health-failed`) and a test alert delivered to the production pager/SIEM/webhook destination.
- [ ] Audit-spool backlog/health `degraded` state and log/disk growth.
- [ ] Container/host/image vulnerability exception review by `2027-03-31` (or sooner).

See [`OPERATIONS-GUIDE.md`](../operations/OPERATIONS-GUIDE.md) for what is built-in vs webhook vs operator vs missing.

---

## 6. Backup and disaster-recovery operating procedure

- [ ] Backup schedule enabled (repository systemd timer is daily 02:30 UTC with `Persistent=true`; choose/record actual schedule). Nominal RPO is up to 24 hours with daily backups unless a more frequent schedule is chosen; this is **not** a guaranteed production SLA and no WAL/continuous archiving is implemented.
- [ ] Off-host encrypted backup destination configured and verified; backups encrypted with GPG AES-256 via mode-0600 passphrase file stored outside the backup destination; passphrase and KEK custody documented separately.
- [ ] Retention policy recorded (`--retain-days`, default wrapper 14 days); prune only after verified restore; confirm old backups are removed only after successful backup.
- [ ] Restore procedure and drill schedule recorded; run a restore into isolated targets and record measured time/dataset size. Staging measured ~3.3 s backup / ~9.2 s restore for a tiny loopback fixture (29 objects, 78 chunks/points); this is **not** a production sizing or RTO guarantee.
- [ ] Failure detection verified (failed backup, stale backup, dependency health) and storage capacity monitoring configured.
- [ ] Stop-writes/isolation/repoint procedure understood for production restore; no in-place schema rollback.

Detailed procedure: [`BACKUP-AND-RESTORE.md`](./BACKUP-AND-RESTORE.md).

---

## 7. Known limitations that this checklist does not resolve

- Public host/DNS/TLS/firewall was not validated during the release audit; this checklist must be executed and evidenced on the authorized host.
- Hosted/paid LLM, external embedding API, external SMTP/Resend relay, live SearXNG and keyed scholarly providers remain unvalidated until configured with real credentials and live-tested.
- Agent is conditionally qualified for host-native OCI only with a capable tool-calling model and provider-specific validation; keep `AGENT_ENABLED=false` unless separately authorized.
- WebKit/Safari and manual screen-reader/physical-touch/real forced-colors sessions are not certified; Chromium and Firefox automated coverage passed.
- Tested performance scope is up to 12 concurrent synthetic users on one 12-CPU/30 GiB host; no HA/multi-node/soak guarantee.
- Container HIGH exceptions (ACC-01) and operational risks (ACC-02) require explicit release-manager acceptance: [`V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](../release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md).

---

## 8. Completion record

| Item | Evidence reference / command output | Performed by | Date (UTC) |
|---|---|---|---|
| Authorized host & DNS | | | |
| TLS certificate & headers | | | |
| Firewall & isolation probes | | | |
| Reverse proxy/XFF test | | | |
| Bootstrap claim verification | | | |
| Migrations & health | | | |
| Workflow/PDF/SHA verification | | | |
| SMTP/email delivery | | | |
| Optional integrations | | | |
| Backup + isolated restore drill | | | |
| Monitoring/alert delivery | | | |
| External reachability scan | | | |
| Sign-off | | | |
