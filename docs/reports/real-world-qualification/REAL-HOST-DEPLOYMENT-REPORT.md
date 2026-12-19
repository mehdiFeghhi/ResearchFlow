# ResearchFlow — Real-Host Deployment Report

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification — Phase B
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Environment:** Isolated local staging deployment on the validation host (loopback-only, non-public); no authorized Docker/remote host was available.
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — clean deployment, migrations, TLS/security headers, secret validation, auth, upload/processing/retrieval, restart/upgrade, dependency outage recovery, and full-stack cold restart passed on the staging topology. Actual Docker container execution and public DNS/TLS/firewall remain CI-/operator-verified/limited.

---

## 1. Deployment topology actually exercised

| Component | Staging implementation | Bind / port |
|---|---|---|
| Application | Next.js 16.5.3 production build, Node 24.24.0 | `127.0.0.1:3300` |
| Background worker | `task-worker.ts` via workspace tsx, concurrency 2 (unless stated) | loopback only, no listener |
| PostgreSQL | Isolated cluster PostgreSQL 16.14, password (SCRAM) auth | `127.0.0.1:15432` |
| MinIO | Isolated server `RELEASE.2025-09-07T16-13-09Z`, bucket `rf-rwq-pdfs` | `127.0.0.1:19000` API, `127.0.0.1:19001` console |
| Qdrant | v1.20.3 static binary, API key, CORS off, telemetry off | `127.0.0.1:16333` / `16334` |
| Embedding | Repository BGE-M3 service, CPU, pinned revision, bearer auth | `127.0.0.1:18001` |
| SMTP | Local STARTTLS + AUTH PLAIN TLS server, CA-signed cert | `127.0.0.1:12525` |
| Reverse proxy | Apache 2.4.52 TLS 1.3, local CA cert (30-day), HSTS, XFF overwrite | `127.0.0.1:18443` |
| Alert receiver | Local webhook receiver for staging alert validation | `127.0.0.1:18091` |
| LLM (Phase G) | vLLM 0.32.0 `Qwen3.5-4B-AWQ-4bit`, 16k context, loopback | `127.0.0.1:18050` |

Ports exposed beyond loopback: **none**. LAN probes to the host interface on staging ports `3300/18443/19000/16333/18001/15432` all failed (connection refused). Pre-existing user services were not modified.

Credentials were separately generated into mode-0600 files under `/tmp/opencode/rf-rwq-stage/env` with bucket-scoped MinIO app/backup/restore identities; app startup validation rejected MinIO root identity and weak/placeholder secrets. No credentials are recorded in this report or committed to Git.

---

## 2. Deployment checklist validation

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Initial deployment | **PASS** | Fresh isolated PostgreSQL/MinIO/Qdrant/embedding/SMTP/proxy/app/worker provisioned; production build started with Node 24.24.0 and Next.js 16.5.3; `/api/health` direct and via TLS proxy returned HTTP 200 `{"status":"ok"}`. |
| 2 | Environment configuration | **PASS** | Production env (mode 0600), `NODE_ENV=production`, `APP_URL=https://localhost:18443`, `TRUST_PROXY=true`, `SESSION_COOKIE_SECURE=true`; optional integrations scoped. Startup refused invalid root-identity and weak-secret configurations (see §4). |
| 3 | Secret injection | **PASS** | Generated AUTH/INGEST/CRON/KEK/QDRANT/S3 app+backup/embedding/metrics/SMTP/alert secrets stored only in protected staging files; no `.env` or key files tracked in Git (`git ls-files` check clean); no secret values in reports or logs. |
| 4 | Database initialization | **PASS** | Isolated PostgreSQL 16.14 cluster initialized with SCRAM password auth; `rf_rwq_app` created. Wrong password connection rejected with `password authentication failed`. |
| 5 | Migration execution | **PASS** | Fresh `prisma migrate deploy`: all **83 migrations** applied, 0 failed. |
| 6 | Upgrade path | **PASS** | `deploy/scripts/upgrade-rehearsal.sh` on isolated db `rf_rwq_upgrade_test`: baseline `20261216090000_admin_session_revocation` (80 migrations) → 83 applied, `failedMigrations: 0`, `drift: "none"`, seeded fixture verified intact; elapsed ~10 s. |
| 7 | Bucket provisioning | **PASS** | Bucket `rf-rwq-pdfs` created; app identity scoped to bucket; backup identity read-only; restore identity scoped to restore bucket; verified via S3 policy probes (Phase D). |
| 8 | Vector database initialization | **PASS** | Qdrant started with API key; unauthenticated/wrong-key requests 401; collection created on first embedding index with 1024-dimension vectors. |
| 9 | Embedding service | **PASS** | Real BGE-M3 service `/health` 200 ready with pinned revision; authorized embedding returned 3×1024 dims; unauth/wrong key 401, model mismatch 422, empty input 400. |
| 10 | Application startup | **PASS** | `next start` ready in 88 ms; structured `APPLICATION_STARTED` log with Node 24.24.0; worker logged `WORKER_STARTED`. |
| 11 | Worker startup | **PASS** | Worker connected, claimed tasks, processed extraction/chunk/embedding jobs. |
| 12 | Health checks | **PASS** | Direct health 200; TLS proxy health 200. `healthcheck.py` returned `ok: true` with application, MinIO, Qdrant, embedding, sandbox checks true; `/api/health` intentionally checks env+DB only. |
| 13 | TLS connectivity | **PASS (local CA)** | `openssl s_client` verified certificate chain against local CA (`Verify return code: 0`), TLSv1.3 `TLS_AES_256_GCM_SHA384`; plain HTTP sent to TLS port returned HTTP 400. Public CA/issuance not available locally. |
| 14 | Authentication | **PASS** | `/api/bootstrap` created first owner (303) and secure session cookie; login/logout/signup/verification/password reset validated end-to-end with local TLS SMTP (Phase D). |
| 15 | Session persistence | **PASS** | Session cookie remained valid across app restart, DB restart, and full-stack cold restart; `/api/workspaces` 200 and protected data accessible. |
| 16 | File upload and retrieval | **PASS** | `sample-paper.pdf` (1,323 bytes, SHA-256 `a0bf083757c3802677b00ac5c641a9afc8269bfa3d12cb3ed19d96f6b56b8894`) uploaded → `QUEUED` → extraction `READY` in ~2 s; private download SHA matched before and after restarts; MinIO object stored privately. |
| 17 | Background processing | **PASS** | Worker completed `document.extract`, `document.chunk`, `embedding.index`; 2 chunks/2 embeddings stored; Qdrant collection 2 points / 1024-dim; hybrid retrieval check passed **11/11** checks. |
| 18 | Application restart | **PASS** | SIGTERM app stop measured 105 ms; health unavailable while down; restart returned health 200, session 200, PDF SHA matched. |
| 19 | Worker restart | **PASS** | SIGTERM worker stop measured 108 ms with no orphan worker process; restarted worker processed queued work. |
| 20 | Container recreation | **PASS WITH LIMITATION** | Local container engine unavailable; required CI `Deployment smoke` on baseline `main` (run `50398949947`) includes Compose stack startup/restart persistence; no local Docker recreation executed. |
| 21 | Host restart | **PASS (simulated)** | Actual workstation OS reboot was not performed on a shared host. Full staging stack stop (653 ms) and cold start (10,921 ms, including BGE-M3 model load) closed all staging ports then restored health 200, persisted session cookie 200, PDF download SHA exact, and hybrid retrieval **11/11**. |
| 22 | Recovery after dependency failure | **PASS** | See §3 outage matrix; all recovered without data corruption. |
| 23 | Failed-startup safety | **PASS WITH OBSERVATION** | Production startup with MinIO root identity and with placeholder AUTH_SECRET both logged explicit `refuses to start with an insecure deployment configuration` errors and did not serve normal traffic. Observation: the Next 16 process remained alive after logging `Failed to prepare server` until the 20 s timeout terminated it (requires supervisor timeout/kill on fatal startup failure). |

---

## 3. Dependency outage and recovery matrix

| Dependency event | Observed behavior | Recovery |
|---|---|---|
| PostgreSQL stopped (910 ms) | `/api/health` → **503** `database:error`; app stayed alive | Restart PostgreSQL → health 200; session 200; private PDF 200 with SHA match |
| MinIO stopped | `/api/health` stayed **200** (by design); private PDF download → **503** `PDF storage is temporarily unavailable` | MinIO restart → health 200; private PDF 200, SHA match |
| Qdrant stopped | `/api/health` 200; retrieval degraded to **lexical** with `dense-unavailable` | Qdrant restart → retrieval returned **hybrid**, 2 items, dense candidates 2 |
| Embedding service stopped | `/api/health` 200; retrieval degraded to **lexical** with `embedding-failed` | Embedding restart → hybrid recovered, no degradation |
| Worker stopped | Uploaded PDF stayed **QUEUED** for >3 s; background task `document.extract` PENDING | Worker restart → processing `READY` in 2,186 ms; embedding queue drained to 0 active; no orphan process |
| Whole stack stopped | All staging listeners closed; stop 653 ms | Cold start 10,921 ms; app health 200, session 200, PDF SHA match, retrieval 11/11 |

---

## 4. Reverse proxy and network security validation

| Control | Result | Evidence |
|---|---|---|
| HTTPS enforcement / TLS | **PASS (local CA)** | TLSv1.3 handshake verified against local CA, certificate valid for `localhost`/`127.0.0.1`; HTTP on TLS port rejected 400. Public CA/domain not available. |
| HSTS | **PASS** | `Strict-Transport-Security: max-age=31536000; includeSubDomains` present on responses through proxy. |
| CSP | **PASS** | `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; … connect-src 'self'` observed on responses. |
| Secure cookies | **PASS** | Session cookie `Secure; HttpOnly; SameSite=lax; Path=/`, 30-day max-age; verified over TLS proxy and browser E2E. |
| Forwarded-header handling / client IP | **PASS (staging proxy)** | Proxy overwrites `X-Forwarded-For: 127.0.0.1` and sets `X-Forwarded-Proto: https`. Rate-limit spray with rotating client-supplied `X-Forwarded-For`/`X-Real-IP` still hit the single proxy IP bucket (first 429 at attempt 51), proving spoofed headers did not bypass rate limiting. Operator must configure this overwrite in production. |
| Other security headers | **PASS** | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`; no permissive CORS `Access-Control-Allow-Origin` on preflight. |
| Request body limits / upload limits | **PASS** | Oversized auth JSON (20,000-char field) → 413; invalid/non-PDF and missing PDF uploads → 400; Apache request limit 60 MB and app `MAX_PDF_UPLOAD_MB=50`; upload validation enforced. |
| Internal service isolation | **PASS** | `ss -ltn` confirmed PostgreSQL/MinIO/Qdrant/embedding/SMTP/alert/Apache/app all bound to `127.0.0.1` (MinIO also `::1`); LAN interface probes refused. MinIO anonymous access 403; Qdrant 401; embedding auth 401; PostgreSQL password auth required. |
| WebSocket / SSE compatibility | **PASS WITH LIMITATION** | Agent SSE event streaming and replay worked end-to-end on the loopback app endpoint; paper-chat SSE through the proxy was blocked by the legacy LLM path's HTTPS-only outbound policy for local HTTP upstream (not a proxy failure). Long-lived SSE through the staging Apache proxy was not soak-tested; operator reverse proxy idle timeout must accommodate long SSE streams (staging proxy had `ProxyTimeout 75`). |
| Reverse-proxy trust | **PASS WITH OPERATOR DUTY** | App only trusts `X-Forwarded-For` because `TRUST_PROXY=true`; production operators must overwrite the header at the edge. In-process single-node rate limiting remains accepted limitation `ACC-02`. |

---

## 5. Limitations and operator duties

1. **No local Docker** — actual image/Compose packaging is validated by required CI Deployment smoke (`b82c541` run `50398949947`, success); local MinIO binary version differs from pinned Compose image.
2. **No public host/DNS/public CA/firewall** — this was an isolated loopback staging deployment, not a public production deployment; public TLS issuance/scanning, DNS, firewall, and external reachability remain operator/release-manager actions.
3. **Host restart was simulated** by full-stack stop/start; no OS reboot of the workstation was performed.
4. **Invalid-config startup process lifetime** — fatal startup validation logs an explicit error and refuses service, but the Next 16 process may not self-exit promptly under all invalid configs; process supervisors should use startup timeouts/restart policies. No insecure listener was observed.
5. **Proxy SSE timeout** — long Agent/SSE streams require operator proxy timeout configuration; staging proxy timeout was 75 s and was not soak-tested with long streams.
6. **Public production deployment is NOT authorized by this report.**

---

## 6. Conclusion

The supported self-hosted Profile A topology deployed cleanly in an isolated staging environment with Node 24.24.0, Next.js 16.5.3, 83 migrations, protected secrets, bucket-scoped MinIO identities, authenticated Qdrant/embedding services, loopback-only service exposure, TLS-terminated proxy headers, secure sessions, private PDF lifecycle, background processing, hybrid retrieval, upgrade path, and restart/outage recovery. Remaining limitations are environmental/operator-owned and consistent with the prior milestone's documented conditions.
