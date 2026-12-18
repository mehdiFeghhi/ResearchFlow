# ResearchFlow — Production Deployment Rehearsal Report

**Date:** 2026-12-19
**Milestone:** Production Deployment & Operational Acceptance — Phase G
**Baseline:** `b3ba7cac9a739809fcf7f40bfed4816ccbd37a9b`; operational fixes PR [#53](https://github.com/mehdiFeghhi/ResearchFlow/pull/53) code commit `6969805`
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — an isolated, non-public production rehearsal passed initial deployment, TLS-fronted authentication, core workflows, background processing, Agent-disabled behavior, restarts, database outage/recovery, upgrade path and failed-start recovery. Local Docker/Compose execution was not available; actual container Compose first-use smoke passed in required CI on the same fix commit.

---

## 1. Rehearsal environment (isolated, disposable, non-public)

- **Application:** repository production build (`next build`, Next.js 16.5.3 Turbopack warning-free) run with Node **24.24.0** (official tarball SHA-256 verified) from temporary worktree `/tmp/opencode/rf-acceptance`; app process on loopback `127.0.0.1:3300`, separate worker process via `tsx`.
- **TLS reverse proxy:** Apache 2.4.52 on loopback `127.0.0.1:18443`, self-signed local CA/server certificate (`localhost`/`127.0.0.1`), `ProxyPreserveHost On`, `X-Forwarded-Proto: https`, app `TRUST_PROXY=true`, `SESSION_COOKIE_SECURE=true`, `APP_URL=https://localhost:18443`. Not exposed publicly.
- **PostgreSQL:** isolated PostgreSQL 16.14 cluster in `/tmp/opencode/rf-prod-accept/pgdata` on `127.0.0.1:15432`; fresh database `rf_prod_accept_app`; separate upgrade/restore/restore-Hermes databases.
- **MinIO:** isolated data directory `/tmp/opencode/rf-prod-accept/minio-data` on `127.0.0.1:19000/19001`; bucket `rf-accept-pdfs`; bucket-scoped app key + read-only backup key (created with an equivalent madmin-go helper; local MinIO binary differs from Compose-pinned version — actual `minio-provision`/pinned image validated in CI Compose smoke).
- **Qdrant:** exact official v1.20.3 static-musl release asset, SHA-256 verified, isolated storage on ports 16333/16334; separate restore instance on 16343/16344.
- **Embedding service:** repository Python service with real model `/home/mehd/models/bge-m3` (BAAI/bge-m3 revision `5617a9f6…f181`, 1024 dims, CPU) on loopback 18001, bearer key required.
- **SMTP:** local loopback TLS test server (STARTTLS + AUTH PLAIN, CA-signed cert trusted by app via `NODE_EXTRA_CA_CERTS`) capturing messages to a disposable directory.
- **Ollama:** existing local loopback endpoint with `qwen2.5:7b-m1`; provider connection created through app API.
- **Secrets:** all generated into mode-0600 files under `/tmp/opencode/rf-prod-accept/env`; no secrets in repository, reports, logs or screenshots. No production credentials or real user data used.
- **Agent:** disabled by default for main rehearsal. A separate app instance on loopback 3000 with `AGENT_ENABLED=true` was used only for OCI smoke/isolation validation; not publicly exposed.

## 2. Required rehearsal checklist

| # | Step | Result | Evidence |
|---|---|---|---|
| 1 | Initial deployment | **PASS** | Fresh disposable resources provisioned, production build started on 3300, worker started; `/api/health` 200 `{"status":"ok",...}`. |
| 2 | Environment configuration | **PASS** | Generated production env mode 0600; `NODE_ENV=production`, `RESEARCHFLOW_DEPLOYMENT_MODE=production`; optional integration variables scoped. Startup validation refused root MinIO identity (fail-closed) and accepted bucket-scoped identity. |
| 3 | Secret injection | **PASS** | Auth/ingest/Kek/Metrics/SMTP/embedding/Qdrant/MinIO app+backup secrets sourced from protected env file; no secrets baked in image/build; config archive in backup encrypted. |
| 4 | Database initialization | **PASS** | Created `rf_prod_accept_app` on isolated PostgreSQL 16.14 cluster; connectivity checked. |
| 5 | Migration execution | **PASS** | `prisma migrate deploy`: **83 migrations** applied, 0 failed. Upgrade rehearsal separately passed 80→83. |
| 6 | Application startup | **PASS** | `next start` ready in ~86 ms; startup log `APPLICATION_STARTED`; production secrets validated; worker started and logged `WORKER_STARTED`. |
| 7 | Health checks | **PASS** | Direct `http://127.0.0.1:3300/api/health` and proxied `https://localhost:18443/api/health` → 200. Proxy response verified HSTS, CSP nonce + strict-dynamic, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy. |
| 8 | Authentication | **PASS** | `/api/bootstrap` → 303 created first owner; secure session cookie worked through TLS proxy; login UI works in Chromium/Firefox; logout revoked one session (401) while independent session stayed 200; password-reset/verification SMTP flows captured; email verification single-use. |
| 9 | Core researcher workflows | **PASS** | Browser flows: Today, Library catalogue, real PDF reader pages/text layer, Journey, Galaxy stage/zoom, Settings theme switch/persistence, RTL Persian Today/Journey, mobile layouts/tap, reduced motion, forced colors emulation. See `BROWSER-AND-ACCESSIBILITY-ACCEPTANCE.md`. |
| 10 | Document upload and retrieval | **PASS** | `POST /api/papers` upload sample PDF → `QUEUED` → worker extraction → `READY`; 2 chunks; embedding index completed; `GET /api/papers/:id/file` private download SHA-256 matched `a0bf0837…b8894` before and after restarts; MinIO object stored privately. |
| 11 | Journey functionality | **PASS** | `/w/:ws/journey` rendered `journey-experience` with canvas, heading “Research Journey”, no console errors/overflow in Chromium and Firefox; mobile 390×844 and Persian RTL layouts passed. |
| 12 | Galaxy functionality | **PASS** | `/w/:ws/galaxy?paperId=…` rendered explorer + stage, zoom-in control clicked, no fallback/overflow in Chromium/Firefox; live scholarly provider health/search calls passed via API (OpenAlex/Crossref/arXiv health ok; 6 OpenAlex + 6 Crossref results). |
| 13 | Background processing | **PASS** | Worker processed `document.extract`, `document.chunk`, `embedding.index` COMPLETED; embeddings rows 2; Qdrant 2 points/1024-dim; hybrid retrieval 10/10 checks; worker graceful SIGTERM logged `WORKER_SHUTDOWN_SIGNAL`. |
| 14 | Agent-disabled behavior | **PASS** | Main production app `AGENT_ENABLED=false`: `/api/w/:ws/agent` and conversation POST return 404 `AGENT_DISABLED`; Compose remains non-Agent; separate Agent OCI validation enabled only in isolated instance. |
| 15 | Service restart | **PASS** | SIGTERM app/worker clean exit (~207 ms each); restart served persisted session/PDF; MinIO and Qdrant restarts retained objects/points; CI Compose smoke also restarts app/worker and checks persistence. |
| 16 | Database restart | **PASS** | PostgreSQL stop → app health 503 `database:error`; fresh app started while DB down stayed alive with 503; DB restart → health 200, session/PDF/retrieval intact. |
| 17 | Application upgrade | **PASS WITH LIMITATION** | `deploy/scripts/upgrade-rehearsal.sh`: baseline 80 migrations → 83 total; `failedMigrations:0`, `drift:"none"`, fixture intact; current production app started against upgraded DB health 200. A rolling old-app-binary→new-app-binary deployment was not executed; restore/rollback path demonstrated separately. |
| 18 | Recovery from failed startup | **PASS** | Production startup refused MinIO root identity (clear validation error, no insecure serve); corrected scoped identity succeeded. App started while PostgreSQL unavailable and recovered when DB returned. MinIO/Qdrant outages degraded gracefully and recovered; restore startup from backup also verified. |

### Additional operational checks

- **Metrics/auth:** unauthenticated `/api/metrics` → 404; bearer-authenticated scrape returned `researchflow_database_up 1`, background-task metrics and `researchflow_backup_age_seconds` (~4,129 s); grep for password/secret/token-shaped content found none.
- **Backup/restore:** full encrypted backup and isolated restore in ~9–10 s (small fixture) with restored app health/login/PDF/retrieval and Hermes-home verification; see `BACKUP-AND-DISASTER-RECOVERY-REPORT.md`.
- **Agent OCI:** separate agent-enabled loopback app/worker; OCI smoke health true; isolation **51/51 PASS**; disabled routes 404 in default profile; local 7B conversational turn failed truthfully `empty_final_answer` (limitation).
- **CI Compose smoke on same code commit:** Deployment smoke run `50393176492` = **success** for both image/SBOM/Trivy policy and Compose first-use smoke (actual Docker build/Compose stack, migrations, health, bootstrap/upload/extraction/private PDF, session revocation, metrics, restart persistence).
- **Failed local container attempt:** Docker absent; Podman 6.2.1 rootless blocked by missing `newuidmap`; not a product failure, documented environment limitation.

## 3. Reproducible command outline (no secrets shown)

The rehearsal used temporary paths under `/tmp/opencode/rf-prod-accept`; substitute generated values in a protected env file (never commit them).

```bash
# 1. Node 24.24.0 + frozen install + production build
export PATH="/tmp/opencode/node24.24/bin:/home/mehd/.local/share/pnpm/bin:$PATH"
pnpm install --frozen-lockfile
set -a; . /path/to/protected/production.env; set +a
pnpm --filter @paper-viewer/db prisma:generate
pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma
pnpm --filter @paper-viewer/web build

# 2. Data plane (isolated native rehearsal; containers are the supported Compose path)
#    - PostgreSQL 16: initdb/pg_ctl on 127.0.0.1:15432
#    - MinIO: server <isolated-data-dir> --address 127.0.0.1:19000 --console-address 127.0.0.1:19001
#    - Qdrant v1.20.3 verified asset: QDRANT__SERVICE__* env; storage/snapshots dirs isolated
#    - Embedding service: EMBEDDING_MODEL_PATH=/models/bge-m3 EMBEDDING_SERVICE_API_KEY=... python -m embedding_service
#    - SMTP local test: STARTTLS + AUTH server, CA-signed cert in NODE_EXTRA_CA_CERTS

# 3. Application/worker behind TLS proxy
node apps/web/node_modules/next/dist/bin/next start apps/web -p 3300 -H 127.0.0.1
node apps/web/node_modules/tsx/dist/cli.mjs --tsconfig apps/web/tsconfig.json apps/web/scripts/task-worker.ts
# Apache TLS vhost: ProxyPass / http://127.0.0.1:3300/ ; RequestHeader set X-Forwarded-Proto "https"
curl --cacert ca.crt https://localhost:18443/api/health

# 4. Operational checks (examples)
curl --cacert ca.crt -c jar -b jar -X POST https://localhost:18443/api/bootstrap \
  --data-urlencode 'name=Acceptance Owner' --data-urlencode 'email=owner@accept.example.test' \
  --data-urlencode 'password=<generated>'
# upload: POST /api/papers -F pdf=@apps/web/tests/fixtures/sample-paper.pdf ; poll processing; download /api/papers/<id>/file
# metrics: curl -H "Authorization: Bearer $METRICS_TOKEN" https://localhost:18443/api/metrics
# backup/restore:
#   deploy/scripts/backup.sh --env-file <backup.env> --out <backup-dir>
#   deploy/scripts/restore-verify.sh --env-file <backup.env> --backup <dir> \
#     --target-db <isolated-restore-db> --target-bucket <isolated-bucket> --recreate ...
# upgrade rehearsal:
#   UPGRADE_BASELINE_DATABASE_URL=postgresql://.../rf_prod_accept_upgrade_test deploy/scripts/upgrade-rehearsal.sh
```

## 4. Limitations

1. Local Docker Compose was not executed; the required CI Deployment smoke provides actual image/SBOM/Trivy/Compose evidence. Local rehearsal used native processes with isolated services.
2. Local MinIO version differed from Compose-pinned MinIO; bucket identity creation used an equivalent madmin-go helper locally; CI validates actual `minio-provision`.
3. Upgrade was validated at schema + current-app level (80→83 + app boot) and backup restore rollback; no live old-version-to-new-version rolling deployment test.
4. External paid providers/hosted embedding/external SMTP relay/SearXNG were not live-validated; local real Ollama/BGE-M3/TLS SMTP/public scholarly providers were.
5. No public deployment, tag, registry push, or software GitHub Release was created; actual publishing remains a separate explicit authorization.

## 5. Conclusion

The isolated production rehearsal supports deploying the core non-Agent self-hosted stack: clean deployment, TLS/secure auth, uploads/private storage, extraction/embeddings/Qdrant/retrieval, Journey/Galaxy, background worker, disabled Agent, restart/outage recovery, encrypted backup/restore and upgrade path all succeeded with explicit limitations above. Verdict: **PASS WITH DOCUMENTED LIMITATIONS**.
