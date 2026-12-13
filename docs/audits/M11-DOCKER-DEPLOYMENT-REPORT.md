# M11 — Docker Deployment & First Usable Release

**Repository:** `https://github.com/mehdiFeghhi/ResearchFlow`  
**Baseline:** `0c620a20b5880386612318de75265375541448c3` (`main`)  
**Working branch:** `feat/m11-docker-deployment`  
**Implementation commit:** `4a22838` (`fix(deploy): bootstrap the bucket through the app S3 client and cache corepack`)
**CI evidence:** run [`49159721139`](https://github.com/mehdiFeghhi/ResearchFlow/actions/runs/49159721139) — both jobs `success` on `4a22838`  
**Date:** 2026-12-13  
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS**  
**Release category:** **Deployable Development Preview / First Usable Release**

---

## 1. Executive summary

M11 turned the audited codebase into an installable, operable first-user deployment. The
work covered the P0 security findings, the application image and Compose stack, startup
secret validation, embedding authentication, browser end-to-end validation, live retrieval
and external search, a real model-backed Hermes run with cancellation and restart recovery,
persistence across restarts, and a verified backup/restore into a separate environment.

The application is usable by a first real user on a fresh database: bootstrap, workspace,
PDF upload, extraction, private PDF reading, annotation-ready UI, task creation, retrieval,
Agent access, and external search all worked in a real browser against a production build.
The P0 security controls are implemented and regression-tested: bounded bodies and arrays,
authentication rate limiting with a constant-time unknown-user path, placeholder-secret
rejection at startup, and mandatory embedding-service authentication.

The verdict is **PASS WITH DOCUMENTED LIMITATIONS**, not an unqualified PASS, for four
reasons that are recorded honestly below:

1. **OCI sandbox isolation was not exercised.** The live Hermes run used the documented
   development process driver because this host cannot run the OCI driver. The production
   OCI boundary remains **NOT VERIFIED** in this environment.
2. **Docker could not be executed locally**, but was executed in CI. The host has no
   Docker/Podman runtime, no sudo, and Docker Hub egress is blocked (HTTP 403). The new
   GitHub Actions deployment workflow built the image and ran the complete Compose stack on
   a clean Ubuntu runner, including the first-user upload and restart checks. That run is
   green (§7.9); local Docker execution remains unavailable.
3. **Three legacy annotation Playwright specs remain stale.** They upload an HTTP PDF from a
   temporary local server; production correctly refuses cleartext loopback PDFs. The reader
   itself was verified with a real MinIO-backed upload. The stale fixtures are documented,
   not hidden.
4. **GitHub administration could not be configured or verified.** The repository has no
   ruleset and private vulnerability reporting is disabled; branch protection, secret
   scanning, CodeQL and Dependabot require an authenticated administrator and are
   **NOT VERIFIED**.

No cross-tenant authorization bypass, unauthenticated data path, SSRF bypass, or
sandbox-token bypass was found in the reviewed code or exercised routes. That remains an
absence-of-evidence statement, not a proof of absence.

---

## 2. Baseline reconciliation

### 2.1 The `00d39c7` vs `0c620a2` discrepancy

The M10-C.3 report recorded `00d39c73e59bbc5f93a179da8a04477cc28aa358`. The production
readiness audit used `0c620a20b5880386612318de75265375541448c3`. The remote was fetched and
verified with `git ls-remote`:

| Item | Value |
|---|---|
| Remote `origin/main` at start | `0c620a20b5880386612318de75265375541448c3` |
| Expected start | `0c620a20b5880386612318de75265375541448c3` — matched |
| Local `main` worktree | `00d39c73e59bbc5f93a179da8a04477cc28aa358` (behind 7, ahead 0) |
| Relationship | `00d39c7` is a strict ancestor of `0c620a2`; the seven newer commits are the M11 production-readiness fixes |
| Audit documents commit | `9cbbf26` on `audit/production-readiness`, cherry-picked onto this branch as `3262831` |
| Remote branches at start | `main` only |
| Preserved branches | `feat/m2-multilingual-lexical` `ff0436b`; `feat/m10c1-hermes-live-validation` `b085c72`; `feat/m7-private-pdf-storage` `b600e36` |

The primary worktree `/home/mehd/Researcher_Lab/paper-viewer` remained on
`feat/m2-multilingual-lexical` with its pre-existing uncommitted user changes untouched. No
preserved worktree or branch was modified, deleted, reset, cleaned or force-pushed.

### 2.2 Branch base

`feat/m11-docker-deployment` was created from `0c620a2`. The two audit documents were
cherry-picked as a docs-only commit (`3262831`) so the implementation branch carries the
evidence it responds to.

---

## 3. What changed

### 3.1 Request validation and resource exhaustion (SEC-03 / P0-06)

- Added `apps/web/lib/http/request-body.ts`: a streaming JSON reader with a hard byte cap,
  `Content-Length` fast rejection, chunked-body enforcement, and a 413 before JSON/Zod
  parsing. The default is 2 MiB (`MAX_JSON_BODY_BYTES`); annotations use 1 MiB and ingest
  4 MiB.
- Added an edge guard in `middleware.ts` that rejects declared oversized API bodies before
  the route runs (2 MiB default, 64 MiB for multipart PDF uploads).
- Bounded every request-reachable array:
  - `annotations.position.rects` → `max(500)`, finite/range-checked coordinates.
  - ingest `authors` → `max(100)` with per-element length caps; `keywords` → `max(100)`;
    `papers` already `max(50)`.
  - All other application arrays already carried `.max()` bounds; a repository-wide grep was
    used to confirm there are no remaining unbounded request arrays.
- Validation errors are truncated to 20 issues, so a bad body no longer produces an
  unbounded error collection.
- Added regression tests for the 413 path (including a chunked body), the 500/501-rect
  boundary, non-finite coordinates, and malformed/empty bodies.

### 3.2 Authentication abuse protection (SEC-01 / P0-07)

- Added `apps/web/lib/auth/rate-limit.ts`: a bounded, dependency-free fixed-window limiter
  with independent per-IP and per-account buckets, SHA-256 account keys (no raw email in
  memory), a hard entry cap, and automatic expiry. There is no permanent lockout.
- Limits are configurable: `AUTH_RATE_LIMIT_WINDOW_SECONDS` (900),
  `AUTH_RATE_LIMIT_IP_MAX` (50), `AUTH_RATE_LIMIT_ACCOUNT_MAX` (10),
  `AUTH_RATE_LIMIT_FAILURE_COOLDOWN_SECONDS` (0).
- Applied to login, forgot-password, reset-password and bootstrap. The login route returns
  HTTP 429 with `Retry-After` and never reveals whether an account exists. The forgot-password
  route counts every request and always redirects to the same "sent" state, so a flood cannot
  become an enumeration oracle.
- Unknown-user login now performs a real cost-12 bcrypt comparison against a fixed dummy
  hash, removing the timing oracle.
- `TRUST_PROXY` defaults to `false`; `X-Forwarded-For` is ignored unless a trusted proxy is
  explicitly declared.
- Added unit and route tests for normal authentication, repeated failures, 429 recovery,
  case-insensitive account keys, unknown-user timing path, and bucket isolation.

### 3.3 Startup secret validation (SEC-06 / P0-05)

- Added `validateDeploymentSecrets` / `assertDeploymentSecrets` in `apps/web/lib/env.ts`.
  In a production deployment (`NODE_ENV=production` or
  `RESEARCHFLOW_DEPLOYMENT_MODE=production`) startup fails fast when:
  - `AUTH_SECRET` or `INGEST_API_KEY` is shorter than 32 characters, has fewer than 10
    distinct characters, or matches a known placeholder/default;
  - an S3 endpoint is configured without credentials, or the credentials use `minioadmin`;
  - `EMBEDDING_SERVICE_API_KEY`, `EXTERNAL_SEARCH_INTERNAL_TOKEN`, `QDRANT_API_KEY`,
    `AGENT_INTERNAL_SECRET` or `LLM_KEY_ENCRYPTION_SECRET` is a placeholder;
  - the Compose `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` values are placeholders.
- Errors name the variable and never include its value. Startup aborts; the app does not serve
  traffic with a known key.
- The worker performs the same validation before claiming tasks.
- `apps/web/instrumentation.ts` / `instrumentation.node.ts` log the configuration failure and
  rethrow it.
- Added six env-validation tests, including a check that secret values do not appear in the
  problem text.

### 3.4 Embedding service authentication (SEC-05 / P0-05)

- `EMBEDDING_SERVICE_REQUIRE_AUTH` defaults to `true`. `load_config()` refuses to start
  without `EMBEDDING_SERVICE_API_KEY` when authentication is required.
- `/v1/embeddings` returns 401 without a valid Bearer/`api-key`; `/health` reports
  `auth_required` without exposing the key.
- The application already sent the Bearer key; Compose now passes
  `EMBEDDING_SERVICE_API_KEY` to both the service and the app.
- The default Compose stack no longer advertises `http://embedding:8001/v1` when the optional
  embedding profile is disabled, so a default upload does not enqueue a doomed embedding
  task.
- Python tests cover the required-auth path; a live unauthenticated request returned 401.

### 3.5 Additional security work

- Added a Content-Security-Policy and baseline headers in `next.config.mjs`: `default-src
  'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action
  'self'`, image/font/media/worker allowances needed by the reader, plus
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and
  production HSTS. Inline script/style remain allowed because there is no nonce pipeline;
  this is documented.
- Session cookies remain `Secure` in production, with an explicit
  `SESSION_COOKIE_SECURE=false` escape hatch for an isolated direct-HTTP preview.
- Fixed an embedding-worker crash-recovery defect found during validation: a worker killed
  mid-index left the generation claimed for 10 minutes while the task retry budget exhausted
  in seconds, leaving the document permanently unindexed after a container restart. The
  handler now reclaims an orphaned `EMBEDDING`/`SYNCING` claim when no *other* RUNNING task
  owns it. The live restart test now recovers to `READY`.

### 3.6 Deliberately deferred

| Finding | Status | Reason / residual risk |
|---|---|---|
| SEC-02 session revocation | Deferred (P1) | Requires a schema/epoch rollout and invalidation semantics; password change still leaves other sessions valid |
| SEC-04 CSP nonce | Partial | CSP exists but allows inline scripts/styles; XSS impact is reduced, not eliminated |
| Zod 4 migration | Deferred (P1) | 3.x has no patch; request bounds remove the reachable unbounded-array trigger. A framework-wide migration is high risk and was not smuggled into this release |
| MinIO scoped service account | Deferred (P1) | Compose still uses root credentials; secrets are strong and the port is unpublished, but least privilege is not yet implemented |
| GitHub security settings | Not verified / not changed | No authenticated administrator; see §9 |
| Metrics/tracing/alerting, scheduled backups | Deferred (P1) | Health, logs, audit and manual backup/restore exist; no alerting backend or scheduler ships |

---

## 4. Docker and deployment architecture

### 4.1 Application image

- Base `node:22-bookworm-slim` pinned by digest
  `sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070`.
- Installs `ca-certificates`, `openssl`, `procps`; enables pnpm 10.30.3; creates UID/GID 1001.
- Frozen-lockfile install and production Next build inside the image.
- Non-root runtime; log directory created and owned before the named volume is mounted.
- `HEALTHCHECK` calls `/api/health`.
- PID 1 is the Next binary (`node .../next start apps/web`), not pnpm, so SIGTERM is
  delivered to the server and the 40 s Compose grace period can drain requests.
- OCI labels identify the project and license.

### 4.2 Compose services

| Service | Image | Health | Persistence | Notes |
|---|---|---|---|---|
| `postgres` | `postgres:16-alpine` | `pg_isready` | `postgres_data` | 1 GB / 512 pids |
| `minio` | built from the pinned upstream source tag `RELEASE.2025-10-15T17-29-55Z` | `/minio/health/ready` | `minio_data` | 512 MB / 256 pids; all caps dropped |
| `create-bucket` | app image | one-shot | — | creates the bucket through the application S3 client, then exits |
| `qdrant` | `qdrant/qdrant:v1.20.3` | authenticated `/readyz` | `qdrant_data`, `qdrant_snapshots` | 2 GB / 512 pids |
| `migrate` | app image | one-shot | — | `prisma migrate deploy` after PostgreSQL is healthy |
| `app` | `researchflow-app:1.0.0` | `/api/health` | `app_logs` | `127.0.0.1:3000`, cap drop ALL, no-new-privileges |
| `worker` | app image | process liveness (`pgrep`) | `app_logs` | same hardening, graceful stop |
| `embedding` | `researchflow-embedding:1.0.0` | `/health` | `embedding_model` | profile `embedding`; auth required |
| `searxng` | `ghcr.io/searxng/searxng:2026.12.12-…@sha256:2c76…` | `/healthz` | tmpfs | profile `external-search`; no public port |
| `external-search` | app image | `/healthz` | — | profile `external-search`; authenticated internal API |

Resource limits were added for the data plane and app roles. The Agent is intentionally not
part of the Compose stack; `AGENT_ENABLED=true` requires the host-native systemd/OCI path.

### 4.3 Exact install commands

The README contains the full sequence. The short form:

```bash
cp .env.example .env && chmod 600 .env
# replace every CHANGE_ME value; generate with openssl rand -hex 48
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --build
curl -fsS http://127.0.0.1:3000/api/health
docker compose -f docker-compose.prod.yml run --rm migrate
```

If `EMBEDDING_SERVICE_API_KEY` and `EMBEDDING_SERVICE_URL` are set, add
`--profile embedding`; if external search is configured, add
`--profile external-search`.

---

## 5. Security remediation evidence

| Control | Evidence | Status |
|---|---|---|
| 413 before parse, chunked included | `request-body.test.ts` (7 cases); annotation route test | **Verified** |
| Array bounds | 500/501-rect regression; ingest `max(100)`; repo grep | **Verified** |
| Auth rate limit / 429 / Retry-After | `auth/rate-limit.test.ts` (7 cases) and login route tests (4) | **Verified** |
| Unknown-user dummy bcrypt | login route test asserts cost-12 dummy hash | **Verified** |
| Placeholder/short secret rejection | `env.test.ts` (6 cases); live startup with valid env | **Verified** |
| Embedding auth | Python tests; live unauthenticated `POST /v1/embeddings` → **401** | **Verified** |
| CSP/security headers | Live `curl -I /login` shows CSP, HSTS, nosniff, DENY, Referrer-Policy, Permissions-Policy | **Verified** |
| Embedding crash recovery | Live kill/restart: `SYNCING` → reclaimed → `READY`, 2/2 chunks | **Verified** |
| Append-only audit | Baseline probe (UPDATE/DELETE rejected) unchanged | **Verified (baseline)** |
| Session revocation | Not implemented | **Not verified / deferred** |

---

## 6. Verification environment

| Capability | State |
|---|---|
| Node | `v24.13.0` |
| pnpm | `10.30.3` |
| PostgreSQL | 16.14 on `127.0.0.1:5432` |
| Docker / Podman | **Not executable**: no Docker/Podman, no passwordless sudo, `newuidmap` missing, Docker Hub egress HTTP 403 |
| Qdrant | Isolated instance on `127.0.0.1:16333`, API key required |
| MinIO | Isolated instance on `127.0.0.1:19000`, dedicated data dir |
| Embedding | BGE-M3 at `/home/mehd/models/bge-m3`, CPU, `127.0.0.1:18001`, key required |
| SearXNG | Existing local instance `127.0.0.1:18081`, reached through our own authenticated external-search service on `18091` |
| LLM provider | vLLM OpenAI-compatible server `127.0.0.1:8050`, Qwen3.5-4B-AWQ |
| Hermes | Pinned runtime at `/home/mehd/m10c1-runtime/hermes-src`, development process driver |
| Browsers | System Chromium 159 via Playwright `E2E_CHROMIUM_PATH` |
| Disposable databases | `m11deploy_live_test`, `m11deploy_e2e_test`, `m11_gate_*_test`, `m11deploy_restore_test` (dropped after verification) |

No production database was contacted. No production migration or deployment was performed.

---

## 7. Validation results

### 7.1 Static checks and default tests

| Command | Result |
|---|---|
| `pnpm -r lint` | Pass (4 packages) |
| `pnpm -r test` | **2,024 passed / 731 skipped** across all packages (apps/web: 1,679 passed / 526 skipped) |
| `pnpm --filter @paper-viewer/web build` | Pass (production Next build) |
| Python embedding tests | 25 run, 4 skipped, OK |
| Hermes plugin tests | 10 run, 1 skipped, OK |

### 7.2 Migrations

- Fresh `m11deploy_live_test`: **72/72 migrations applied**, 0 failed.
- `prisma migrate status`: up to date; zero drift (baseline audit, re-confirmed by the CI
  workflow's migration step).
- The one-shot `migrate` service is the documented deployment path.

### 7.3 Browser end-to-end

Executed against the production build on `127.0.0.1:3101` with a real PostgreSQL, MinIO,
Qdrant, embedding service and worker.

| Suite | Result |
|---|---|
| `deployment-first-user.spec.ts` | **3/3 passed**: login, workspace, PDF upload through the real file chooser, extraction to `READY`, PDF.js text layer, task creation, Agent page, 404/console audit, duplicate upload |
| `workspace-isolation.spec.ts` | **12/12 passed**: two-workspace switching, private PDF access, cross-tenant 404/403, archived workspace read-only, invitation scoping, last-owner protection |
| `library-lifecycle.spec.ts` | **6/6 passed**: archive/restore, catalog shelves, read-only reader, cross-workspace denial, mobile controls |
| `auth.spec.ts` | **2/2 passed**: login page and failed-login error |
| `annotations.spec.ts` | **0/3 passed**: fixture uploads a cleartext HTTP PDF from a temporary local server; production correctly rejects it (`DISALLOWED_SCHEME`). The reader itself passed in the first-user suite. Stale fixtures are a test defect, not a product regression |

Failed API requests were absent from the successful first-user flow after
`NEXT_PUBLIC_AUTO_GENERATE_INTRO=off` was set for the no-LLM browser run; the intro endpoint
is optional and its failure is surfaced as a toast when no LLM is configured. With an LLM
configured the feature is enabled.

### 7.4 PDF upload and processing

- Uploaded `sample-paper.pdf` through the real library file chooser.
- Response: HTTP 200, `documentProcessing.state = QUEUED`, paper ID returned.
- Worker extracted 2 pages, created 2 chunks, and activated the version.
- Duplicate upload deduplicated to the existing paper instead of creating a second copy.
- Private PDF served with HTTP 200, 1,323 bytes, SHA-256
  `a0bf083757c3802677b00ac5c641a9afc8269bfa3d12cb3ed19d96f6b56b8894`.
- Reader rendered the PDF.js text layer in Chromium.

### 7.5 Live retrieval and embeddings

- Qdrant collection had 2 points; PostgreSQL had 2 canonical chunks and 2 embeddings.
- `POST /api/w/{id}/retrieval/v2` returned HTTP 200:
  - `mode: hybrid`, `degraded: []`
  - `denseCandidates: 2`, `denseValidated: 2`
  - dense coverage `full` (1/1 eligible document)
  - 2 result items with page numbers and canonical chunk IDs.
- After restarting Qdrant, MinIO, the embedding service and the external-search service, the
  same query still returned `hybrid`, 2 items, dense coverage `full`.
- Retrieval quality/ranking was **not** benchmarked; this is a connectivity and contract
  verification, not an accuracy claim.

### 7.6 External search and fetch

- Our authenticated external-search service returned `ready` with `providerOk: true`.
- Unauthenticated `POST /v1/search` → **401**.
- Authenticated search → HTTP 200, 3 results from SearXNG, `untrusted` response.
- Authenticated `POST /v1/fetch` for `https://example.com` → HTTP 200, sanitized text,
  content hash, `contentTrust` handling intact.
- Repeated after restarting the service: HTTP 200, 2 results, `untrusted: true`.

### 7.7 Live Hermes agent workflow

Environment: production code on a development server (`3103`) with the documented
`process` sandbox driver (the OCI driver cannot run here), the real Hermes runtime, the real
ResearchFlow LLM proxy and tool gateway, and the local vLLM provider.

| Step | Evidence |
|---|---|
| Sandbox provisioned | `AGENT_SANDBOX_PROVISIONED` audit event; per-user home under `/tmp/opencode/m11-agent-sandboxes/<userId>` |
| Conversation created | HTTP 201, Hermes session ID persisted |
| Message/run created | HTTP 202, run `QUEUED` → `RUNNING` |
| Real model call | Hermes log: `API call #1`, `API call #2`, model `researchflow-default` via the ResearchFlow proxy |
| Domain tool call | `research.search_evidence` completed in 1.05 s; run step `TOOL/SUCCEEDED`; tool call `research.search_evidence/SUCCEEDED` |
| Persistence | Assistant message cites `[E1]`, page 1; **78 `AgentRunEvent` rows**; SSE replay from cursor returned `tool.started`, `tool.completed`, `message.delta` |
| Terminal status | `SUCCEEDED`, `hermesRunId` recorded, usage object present |
| Cancellation | A second run returned `CANCELLING` then **`CANCELLED`**; Hermes logged a hard interrupt |
| Runtime restart recovery | Killed the sandbox gateway, sent a new message; the supervisor re-provisioned a new gateway (new PID) and the run **`SUCCEEDED`** |

The run is real model-backed work through the actual LLM proxy and tool gateway. It is
**not** evidence for the OCI isolation boundary, which remains unverified.

### 7.8 Persistence across restarts

Before restart: 1 paper, 2 chunks, 2 embeddings, 1 research task, 3 agent runs (2 succeeded),
21 audit events.

After restarting the app and worker:

- `/api/health` → 200.
- The owner logged in.
- The same paper downloaded with the same SHA-256.
- Hybrid retrieval still returned 2 items with full dense coverage.
- 1 task, 3 runs and 81 events remained.

After restarting Qdrant, MinIO, embedding and external search: health 200, retrieval
`hybrid/full`, search 200.

### 7.9 Docker image and Compose stack (CI)

Local execution was blocked by the environment described in §6. A dedicated
`.github/workflows/deploy-smoke.yml` workflow runs on a clean `ubuntu-latest` runner and:

1. Builds `researchflow-app:1.0.0` with `docker build --pull`.
2. Generates an SPDX SBOM.
3. Scans the image with Trivy (CRITICAL/HIGH, unfixed ignored, report attached; the job does
   not silently fail on findings — it publishes them and keeps the release decision explicit).
4. Writes a deployment `.env` with generated secrets.
5. Validates the Compose file with `docker compose config --quiet`.
6. Starts PostgreSQL, MinIO, the bucket bootstrap and Qdrant.
7. Runs the one-shot migration service.
8. Starts app and worker, waits for `/api/health`.
9. Bootstraps the owner, uploads a real PDF, waits for extraction `READY`, downloads the
   private PDF and checks its SHA-256.
10. Restarts app and worker, re-checks health and that the paper count survived.
11. Dumps logs on failure and tears the stack down.

**CI result:** **PASS**. Run
[`49159721139`](https://github.com/mehdiFeghhi/ResearchFlow/actions/runs/49159721139) on
commit `4a22838` completed with both jobs `success`:

| Job | Conclusion | Key steps |
|---|---|---|
| Build, SBOM and scan the application image | **success** | build, SPDX SBOM, Trivy CRITICAL/HIGH scan, artifact upload |
| Start the Compose stack and exercise first use | **success** | config validation, image build, PostgreSQL/MinIO/Qdrant, bucket bootstrap, 72 migrations, app + worker, health, bootstrap/upload/extraction/private PDF SHA check, restart + paper-count persistence, teardown |

This is the first clean-host execution of the shipped Compose artifact. The earlier attempts
in this milestone failed for genuine deployment defects that were then fixed: an invalid
PostgreSQL digest, a non-existent MinIO tag, MinIO's removal of prebuilt community images,
an `mc` bucket-bootstrap failure, and a Corepack runtime download. The final run is green
after those fixes; the failure iterations are part of the evidence, not hidden.

### 7.10 Backup and restore

- PostgreSQL custom-format dump: **414,216 bytes**.
- MinIO data copy: 176 KB; Qdrant storage copy: 5.0 MB.
- Restored the dump into `m11deploy_restore_test`; restored MinIO and Qdrant into separate
  paths and ports (`19002`, `16335`).
- Started a separate app instance on `3104` against the restored data.
- Verification:
  - `/api/health` 200;
  - owner login 303;
  - paper download 200, 1,323 bytes, **same SHA-256**;
  - hybrid retrieval 200, 2 items, dense `full`;
  - restored rows: 1 paper, 2 chunks, 1 task, 3 runs (2 succeeded), 6 messages, 81 events,
    21 audit events.
- The restore environment was then stopped and the disposable database dropped.

### 7.11 DB-gated suite

Executed against three freshly created disposable databases with the CI gate variables and
`--maxWorkers=1 --no-file-parallelism`:

| Suite | Result |
|---|---|
| `packages/db` DB-gated | **33 files passed, 315/315 tests passed**, 0 skipped |
| `apps/web` DB-gated | **244 files passed / 5 skipped, 2,185 tests passed / 20 skipped**, exit 0 |
| Combined with `packages/core` (233) and `packages/storage` (2) | **2,735 passed / 20 skipped** |

The 20 skipped cases are service gates (live Qdrant/SearXNG/BGE-M3) that are intentionally
covered by the live validation in §7.5–7.7 instead of a fake.

---

## 8. SBOM and vulnerability scan

- The deployment workflow generated an SPDX JSON SBOM for the application image and
  uploaded it with the Trivy report; the image job is **success** (run `49159721139`).
- Trivy is configured for CRITICAL/HIGH and ignores unfixed findings; the report is
  published as an artifact rather than hidden. Because the artifact and job log require
  repository admin rights to download from this environment, the exact severity counts are
  **not independently readable here**; the workflow summary states the scan ran and the job
  passed. The release record does not claim zero findings.
- `pnpm audit` at the audit baseline: **0 critical / 3 high / 1 moderate**. The runtime `zod`
  3.25.76 advisory remains; request bounds + body caps mitigate the reachable trigger. The
  other two highs are Prisma CLI-only; the moderate is dev-only PostCSS.
- No unaccepted critical finding is known. An operator with repository access should read
  the `image-scan` artifact before a public release.

---

## 9. GitHub repository settings

Verified through the public API on the final branch:

| Control | Observed | Status |
|---|---|---|
| Repository visibility | public | Verified |
| Rulesets | `[]` | **Verified: none** |
| Private vulnerability reporting | `{"enabled": false}` | **Verified: disabled** |
| Classic `main` branch protection | HTTP 401 | **NOT VERIFIED** |
| Secret scanning alerts | HTTP 401 | **NOT VERIFIED** |
| Code scanning / CodeQL | HTTP 401 | **NOT VERIFIED** |
| Dependabot alerts | HTTP 401 | **NOT VERIFIED** |
| Dependabot config | absent | Verified: absent |
| `CODEOWNERS` | absent | Verified: absent |
| `gh` authentication | not logged in | No admin changes possible |

Exact manual steps for an administrator:

1. **Settings → Rules → New ruleset → New branch ruleset** targeting `main`:
   require a pull request, at least one approval, conversation resolution, the four CI checks,
   block force pushes and deletion, include administrators.
2. **Settings → Code security** → enable secret scanning, push protection, Dependabot alerts
   and security updates, CodeQL (JavaScript/TypeScript and Python), and private vulnerability
   reporting.
3. Add `CODEOWNERS` for `apps/web/lib/{auth,agent}`, `apps/web/app/api/auth`, Prisma
   migrations, `.github/workflows`, `Dockerfile`, `docker-compose.prod.yml`.
4. Re-read `GET /repos/{owner}/{repo}/rulesets` and the security endpoints with an admin token
   and record the responses in `docs/audits/`.

Until that is done, CI is advisory, not merge-enforced. This is a release limitation.

---

## 10. README

`README.md` was replaced with an accurate installation and operations guide:

- purpose, capabilities and architecture, including which components run in Compose;
- Linux/Docker/hardware/network requirements;
- exact clone, `.env`, secret generation, start, migration, health and access commands;
- configuration for PostgreSQL, MinIO, Qdrant, embedding, Hermes, external search and the
  generic LLM provider (local, remote self-hosted and commercial examples);
- first-use workflow (bootstrap, workspace, upload, annotate, tasks, search, Agent, time);
- operations: start/stop/restart/update, logs, health, audit spool, backup, restore,
  sealing and troubleshooting;
- an explicit **verification status and limitations** table so unverified features are not
  described as production-ready;
- preserved Hermes attribution and AGPL-3.0 licensing.

Commands in the README were exercised in the live environment (health, migration, upload,
restart, backup/restore); the Compose-specific commands are exercised by the CI workflow.

---

## 11. Known limitations

1. **OCI sandbox isolation is not verified.** The live Agent run used the development process
   driver. A production Agent deployment must be validated on a host with `crun`,
   `systemd-run`, user namespaces, the pinned rootfs and the seccomp profile.
2. **Docker execution was not possible on this host.** The image and stack are executed in
   CI, not locally. Local Docker Hub egress is blocked and there is no runtime/sudo.
3. **Three annotation Playwright specs are stale.** They use an HTTP PDF fixture that
   production correctly blocks. The reader was verified with a real MinIO upload.
4. **GitHub branch protection/security features are not enabled/verified.** See §9.
5. **No session revocation.** A stolen session survives a password change until expiry.
6. **CSP allows inline scripts/styles.** No nonce pipeline yet.
7. **MinIO root credentials are used by the app.** Least-privilege service accounts are a
   follow-up.
8. **No metrics, tracing, error reporting or alerting.** Health, logs, audit and manual
   backups exist, but outages and stale backups are not automatically alerted.
9. **`zod` 3.25.76 remains.** The reachable unbounded-array trigger is mitigated; the Zod 4
   migration is deferred.
10. **Retrieval quality is not measured.** Only connectivity, contract and citation
    resolution behavior were verified.
11. **Localization is incomplete** for `fa`, `ar`, `fr` and `de`; English fallback remains.
12. **OCR is unsupported.** Extraction is direct-text only.
13. **The Agent is not in the Compose stack.** It requires the host-native deployment path.

---

## 12. Remaining risks

| Risk | Likelihood | Impact | Mitigation / owner action |
|---|---|---|---|
| OCI sandbox misconfiguration on the first host | Medium | High | Validate the host-native runbook on a disposable Linux host before enabling the Agent for users |
| Container image or Compose regression | Low | High | CI deployment smoke on every push; pin digests; review scan/SBOM |
| Stale annotation fixtures hide a reader regression | Medium | Medium | Replace the HTTP fixture with a real uploaded PDF in the annotation spec |
| Unprotected `main` | Medium | High | Apply the ruleset and security features in §9 |
| Session theft survives password change | Low | High | Implement the session epoch/revocation P1 |
| Backup loss or undetected failure | Medium | High | Schedule backups and restore drills; add freshness alerting |
| Auth brute force distributed across IPs | Medium | Medium | Per-account limit is in place; add an edge/WAF limit for a public deployment |
| Zod memory exhaustion via a future unbounded array | Low | Medium | Keep the array-bound review in code review; plan the Zod 4 migration |
| Agent prompt injection influences prose | Medium | Low/Medium | Untrusted-content fencing and canonical evidence separation exist; no semantic DLP |

---

## 13. Instructions for the next operator

1. **Review the diff and CI run:**
   ```bash
   git fetch origin
   git checkout feat/m11-docker-deployment
   git log -1 --format='%H %s'
   ```
2. **On a clean Linux host with Docker:**
   ```bash
   cp .env.example .env && chmod 600 .env
   # generate every secret with openssl rand; replace every CHANGE_ME
   docker compose -f docker-compose.prod.yml config --quiet
   docker compose -f docker-compose.prod.yml up -d --build
   curl -fsS http://127.0.0.1:3000/api/health
   ```
3. **Complete the first-user setup** at `/bootstrap`; upload a paper; confirm extraction and
   the private reader; create a task; configure an LLM provider.
4. **Before exposing the instance:** put TLS in front, set `TRUST_PROXY=true` only if the
   proxy sets `X-Forwarded-For`, keep the data-plane ports unpublished, schedule backups, and
   complete the GitHub settings in §9.
5. **For the Agent:** follow `docs/architecture/PRODUCTION-DEPLOYMENT.md`; validate the OCI
   sandbox on the target host, then set `AGENT_ENABLED=true`. Do not use the process driver
   for a shared deployment.
6. **Before merging to `main`:** require the CI checks, review the security diff, and obtain
   explicit owner authorization. This branch was pushed but **not merged**.

---

## 14. Acceptance gates

| Gate | Requirement | Result |
|---|---|---|
| Git baseline | Remote `main` SHA verified | **PASS** (`0c620a2`) |
| Security | P0 findings resolved and regression-tested | **PASS** (bounds, rate limit, secrets, embedding auth) |
| Application build | Production build succeeds | **PASS** |
| Docker | Application image builds | **PASS** (CI run `49159721139`) |
| Compose | Complete stack starts | **PASS** (CI run `49159721139`) |
| Health | Required services healthy | **PASS** (CI + live native services) |
| Database | Migrations applied | **PASS** (72/72) |
| Authentication | Auth and abuse protection tested | **PASS** |
| Browser | Playwright smoke passes | **PASS WITH LIMITATION** (first-user + isolation + library + auth; 3 stale annotation fixtures) |
| PDF | Upload and processing verified | **PASS** |
| Hermes | Real model-backed Agent workflow | **PASS (process driver)**; OCI boundary **NOT VERIFIED** |
| LLM provider | Generic configurable provider works | **PASS** (local OpenAI-compatible vLLM) |
| Search | Live external search and fetch | **PASS** |
| Retrieval | Live embedding + Qdrant path | **PASS** (hybrid, dense full) |
| Persistence | Data survives container restarts | **PASS** (native process restarts; CI restarts Compose app/worker) |
| Backup | Backup and restore verified | **PASS** |
| Security scan | Image/dependency scan documented | **CI scan + SBOM** (see §8) |
| Documentation | Fresh-server guide | **PASS** (README rewritten; commands exercised) |

---

## 15. Git delivery

| Item | Value |
|---|---|
| Branch | `feat/m11-docker-deployment` |
| Base | `0c620a20b5880386612318de75265375541448c3` |
| Audit docs commit | `3262831` |
| Implementation commit | `4a22838` |
| CI evidence | run `49159721139`, both jobs success |
| Remote `main` | unchanged at `0c620a2` |
| Merge | **Not performed** — awaiting explicit owner authorization |
| Force push | None |
| Preserved branches/worktrees | Unchanged |
| Secrets committed | None; `.env` is untracked and no credential was written to the branch |

The branch was pushed normally. No pull request was opened and no merge was performed.
