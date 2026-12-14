# ResearchFlow

[![CI](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/ci.yml)
[![CodeQL](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/codeql.yml)
[![Deployment smoke](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/deploy-smoke.yml/badge.svg?branch=main)](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/deploy-smoke.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](./LICENSE)

**Status:** controlled private beta. `main` is protected and all required checks are green.
Security reports are handled through private vulnerability reporting; see [`SECURITY.md`](./SECURITY.md).

ResearchFlow is a self-hosted **collaborative research workstation**: a workspace for
reading papers, annotating PDFs, running research tasks, tracking time, retrieving evidence,
and using a sandboxed research agent. It is designed to run on a single Linux server with
Docker Compose, without a managed database, object store, or vector service.

This README is the installation and operations guide. It describes what the current code
actually does; features that exist but were not validated in the release environment are
called out in [Verification status and limitations](#verification-status-and-limitations).

---

## Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Requirements](#requirements)
- [Quick start (Docker Compose)](#quick-start-docker-compose)
- [Configuration](#configuration)
- [Generic LLM provider](#generic-llm-provider)
- [First use](#first-use)
- [Operations](#operations)
- [Development](#development)
- [Security model](#security-model)
- [Verification status and limitations](#verification-status-and-limitations)
- [Troubleshooting](#troubleshooting)
- [Project structure](#project-structure)
- [Contributing, attribution and license](#contributing-attribution-and-license)

---

## What it does

- **Workspaces and membership** — every record is scoped to a Workspace. The URL workspace
  is authoritative; membership is re-read on every request. Archived workspaces are
  read-only.
- **Paper library and reader** — upload PDFs, extract text, chunk documents, render a
  private PDF reader with text selection, highlights, area annotations, comments and labels.
- **Research tasks** — workspace task board/list/table, priorities, due dates, dependencies,
  assignees, deliverables and progress.
- **Retrieval** — PostgreSQL lexical search plus optional dense retrieval through Qdrant and
  a BGE-M3 embedding service, fused with reciprocal rank fusion and canonical citations.
- **Research agent** — a Hermes-based agent with a per-user runtime, a ResearchFlow tool
  gateway, exact-payload approvals, and a server-side LLM proxy. Provider keys never reach
  the browser or the sandbox.
- **External search** — an authenticated internal service in front of SearXNG, with
  workspace consent, per-run budgets, SSRF-safe fetching and untrusted-content labelling.
- **Operations** — structured JSON logs, append-only audit events, health endpoints, a
  background worker, PostgreSQL/Qdrant/MinIO persistence and backup scripts.

## Architecture

```
Browser
  │  HTTPS (reverse proxy recommended)
  ▼
ResearchFlow web  ──────────────┐
  │  Prisma                     │  authenticated internal calls
  ├── PostgreSQL (canonical)    ├── Qdrant (derived vector index)
  ├── MinIO / S3 (PDF bytes)    ├── Embedding service (BGE-M3, optional profile)
  └── Worker (extraction,      └── External-search service ── SearXNG
      embeddings, agent runs)
                                   Agent runtime (host-native)
                                     └── per-user Hermes sandbox
                                           ├── ResearchFlow LLM proxy
                                           └── ResearchFlow tool gateway
```

PostgreSQL is the source of truth. Qdrant and embeddings are derived and rebuildable.
MinIO stores private PDF objects; the application serves them only through authenticated
range endpoints.

### Which parts run in Compose?

| Component | Default Compose stack | Notes |
|---|---|---|
| Web application | Yes | `app` service, bound to `127.0.0.1:3000` |
| Background worker | Yes | `worker` service, same image |
| PostgreSQL | Yes | persistent volume, health check |
| MinIO | Yes | built from the pinned upstream source tag; persistent volume; `minio-provision` creates the bucket and a bucket-scoped app identity |
| Qdrant | Yes | API key required, persistent volume |
| Embedding service | Optional profile `embedding` | requires the BGE-M3 model directory |
| SearXNG + external search | Optional profile `external-search` | no public port |
| Hermes agent runtime | No (host-native) | `AGENT_ENABLED=true` requires the systemd/OCI host path |

The default stack is a complete first-user application with lexical retrieval and no Agent.
Enabling the Agent in Compose is deliberately unsupported: the validated OCI driver needs
host namespaces and the host user manager. Running a nested privileged container runtime
would weaken the isolation boundary.

## Requirements

- Linux x86_64 (tested on Ubuntu/Pop!_OS 22.04; any current Docker host should work).
- Docker Engine 24+ with the Compose v2 plugin.
- 4 CPU cores, 8 GB RAM and 40 GB free disk for the core stack. The optional embedding
  service needs roughly 4 GB more RAM and the BGE-M3 model files (about 2.3 GB).
- No GPU is required for the core application. The embedding service runs on CPU; a GPU is
  optional.
- Outbound HTTPS for image pulls and optional external search. The application itself does
  not need inbound access beyond the reverse proxy.
- A reverse proxy with TLS for any deployment reachable by other people. The Compose file
  publishes the app on loopback only.

## Quick start (Docker Compose)

These commands are the supported first install. Run them from the repository root.

### 1. Clone

```bash
git clone https://github.com/mehdiFeghhi/ResearchFlow.git
cd ResearchFlow
git log -1 --format='%H %s'
```

### 2. Create `.env`

```bash
cp .env.example .env
chmod 600 .env
```

Generate the required secrets and replace every `CHANGE_ME` value. Hex output avoids URL
encoding problems in database and MinIO connection strings:

```bash
AUTH_SECRET=$(openssl rand -hex 48)
INGEST_API_KEY=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 24)
MINIO_ROOT_USER="rf$(openssl rand -hex 6)"
MINIO_ROOT_PASSWORD=$(openssl rand -hex 24)
QDRANT_API_KEY=$(openssl rand -hex 32)
EMBEDDING_SERVICE_API_KEY=$(openssl rand -hex 32)
EXTERNAL_SEARCH_INTERNAL_TOKEN=$(openssl rand -hex 32)
SEARXNG_SECRET=$(openssl rand -hex 32)
LLM_KEY_ENCRYPTION_SECRET=$(openssl rand -hex 48)
```

Edit `.env` and set at least:

```dotenv
RESEARCHFLOW_DEPLOYMENT_MODE="production"
APP_URL="https://research.example.org"   # or http://127.0.0.1:3000 for a local preview
POSTGRES_USER="paper"
POSTGRES_PASSWORD="<generated>"
POSTGRES_DB="paper_viewer"
MINIO_ROOT_USER="<generated admin>"
MINIO_ROOT_PASSWORD="<generated admin secret>"
# The application identity, created by minio-provision. Must differ from root.
S3_ACCESS_KEY_ID="<generated app key>"
S3_SECRET_ACCESS_KEY="<generated app secret>"
# Optional read-only backup identity.
# BACKUP_ACCESS_KEY_ID="<generated backup key>"
# BACKUP_SECRET_ACCESS_KEY="<generated backup secret>"
S3_BUCKET="paper-pdfs"
AUTH_SECRET="<generated>"
INGEST_API_KEY="<generated>"
QDRANT_API_KEY="<generated>"
LLM_KEY_ENCRYPTION_SECRET="<generated>"
METRICS_TOKEN="<generated>"
AGENT_ENABLED="false"
```

`AUTH_SECRET` must be at least 32 characters with real entropy. In a production deployment
the server refuses to start if a required secret is missing, too short, or a known
placeholder such as `change-me` or `minioadmin`. Error messages name the variable, never the
value.

> **Losing `LLM_KEY_ENCRYPTION_SECRET` makes every stored provider key unrecoverable.**
> Back it up with the database, but not in the same place.

### 3. Start the stack

```bash
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --build
```

This builds the application image, starts PostgreSQL, MinIO and Qdrant, runs the one-shot
`minio-provision` service (bucket plus scoped identities), and runs `migrate` before the app
and worker start. Root MinIO credentials exist only in the MinIO server and that one-shot
provisioner; the app receives `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` only.

### 4. Verify health and migrations

```bash
docker compose -f docker-compose.prod.yml ps
curl -fsS http://127.0.0.1:3000/api/health
docker compose -f docker-compose.prod.yml run --rm migrate
```

`/api/health` returns `{"status":"ok","checks":{"env":"ok","database":"ok",...}}` when the
application can serve traffic. `migrate` is idempotent; running it again is safe.

### 5. Open the application

Visit `http://127.0.0.1:3000` (or your `APP_URL` through the reverse proxy). On a fresh
database the first visit redirects to `/bootstrap`, where the first account becomes the
Workspace owner. Disable or protect that route after the first account exists; the
application refuses a second bootstrap owner.

For a remote server, terminate TLS in a reverse proxy and forward to `127.0.0.1:3000`.
Keep `TRUST_PROXY=false` unless the proxy overwrites `X-Forwarded-For`; otherwise set it to
`true` so authentication rate limits see the real client address.

## Configuration

All configuration is environment-driven. The canonical list with comments is
[`.env.example`](./.env.example). The important groups are below.

### Core

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL`, `DIRECT_URL` | Yes | PostgreSQL connection (Compose overrides these to the internal service) |
| `AUTH_SECRET` | Yes | HMAC key for signed sessions; 32+ bytes |
| `INGEST_API_KEY` | Yes | Deployment-wide machine ingest credential; 32+ chars |
| `APP_URL` | Yes | Public URL used in invitation and reset links |
| `MAX_PDF_UPLOAD_MB` | No (50) | Per-file upload limit |
| `MAX_JSON_BODY_BYTES` | No (2 MiB) | Default JSON body cap; oversized bodies get HTTP 413 |
| `SESSION_COOKIE_SECURE` | No | Defaults to `true` in production. Set `false` only for a direct-HTTP local preview |
| `TRUST_PROXY` | No (false) | Trust `X-Forwarded-For` from a reverse proxy |
| `AUTH_RATE_LIMIT_*` | No | Login/forgot/reset/bootstrap limits; defaults are 50/IP and 10/account per 15 minutes |

### Storage

MinIO is the default S3-compatible store. Set `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`,
`S3_SECRET_ACCESS_KEY`, `S3_BUCKET` and `S3_FORCE_PATH_STYLE=true`. The `minio-provision`
service creates the bucket and a dedicated application identity whose policy is limited to
that bucket; the app cannot administer MinIO, create buckets, or read another bucket. PDFs
are private and served through authenticated range requests. A managed S3 bucket works with
the same variables.

If `BACKUP_ACCESS_KEY_ID`/`BACKUP_SECRET_ACCESS_KEY` are set, the same service creates a
read-only backup identity that cannot write or delete. `backup.sh` uses it automatically.
To rotate the application secret, remove the identity in MinIO, update `.env`, and re-run
`docker compose -f docker-compose.prod.yml run --rm minio-provision`.

### Operations and observability

`METRICS_TOKEN` enables `GET /api/metrics` (Prometheus text). Without it the route returns
404. The endpoint reports configuration/database health, audit-spool backlog, background
task and Agent run counts, authentication failures, and backup age; it never includes
credentials or user identifiers. Set `RESEARCHFLOW_ALERT_WEBHOOK_URL` to a tested webhook
and install the host-native timers for scheduled backups and freshness alerts (see
[Operations](#operations)).

### Qdrant and embeddings

Qdrant is required for dense retrieval and is enabled in Compose with an API key. Without a
reachable embedding service, uploads still succeed and retrieval falls back to PostgreSQL
lexical search; the response reports the degradation instead of silently returning nothing.

To enable the bundled BGE-M3 service:

1. Place the model files at `/models/bge-m3` (or in the `embedding_model` volume).
2. Set `EMBEDDING_SERVICE_API_KEY` to a strong key.
3. Set `EMBEDDING_SERVICE_URL=http://embedding:8001/v1`.
4. Start with `--profile embedding`:

```bash
docker compose -f docker-compose.prod.yml --profile embedding up -d --build
```

The Python service refuses to start without an API key (`EMBEDDING_SERVICE_REQUIRE_AUTH`
defaults to `true`) and rejects unauthenticated `/v1/embeddings` requests with 401. The
application sends the key as a Bearer token. A different OpenAI-compatible embedding
endpoint can be used instead by setting `EMBEDDING_SERVICE_URL` and the model identity
variables; it must produce 1024-dimensional BGE-M3-compatible vectors for an existing index.

### External search (SearXNG)

The external-search service is optional and has no public port:

```bash
docker compose -f docker-compose.prod.yml --profile external-search up -d --build
```

Set `EXTERNAL_SEARCH_ENABLED=true`, `EXTERNAL_SEARCH_BASE_URL=http://external-search:8090`,
`EXTERNAL_SEARCH_INTERNAL_TOKEN` (32+ chars) and `SEARXNG_SECRET`. The internal token is
required; the service fails closed without it. Workspace-level consent is still required
before an Agent can use external research.

### Agent and Hermes

The Agent is **disabled by default**. The supported production deployment is host-native:
the app and worker run under systemd and the OCI sandbox driver provisions one Hermes
sandbox per user with namespaces, a read-only root filesystem, seccomp and dropped
capabilities.

Enabling it requires:

```dotenv
AGENT_ENABLED=true
AGENT_SANDBOX_DRIVER=oci
AGENT_INTERNAL_SECRET=<at least 32 random characters>
AGENT_OCI_RUNTIME=/usr/local/bin/crun
AGENT_OCI_ROOTFS=/var/lib/researchflow/hermes/rootfs
AGENT_OCI_IMAGE_DIGEST=sha256:<validated image digest>
```

The process driver is a development harness only. It requires
`AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=true` and is refused when `NODE_ENV=production`; never
use it for a deployment reachable by other users. See
[`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) for the host layout and
[`docs/architecture/PRODUCTION-DEPLOYMENT.md`](./docs/architecture/PRODUCTION-DEPLOYMENT.md)
for the OCI operations guide.

## Generic LLM provider

ResearchFlow is provider-agnostic. Configure a provider in **Settings → LLM** (stored in the
database and encrypted at rest) or use the environment fallback:

```dotenv
LLM_BASE_URL="https://api.example.com/v1"
LLM_API_KEY="<provider key>"
LLM_MODEL="<exact model identifier>"
LLM_KEY_ENCRYPTION_SECRET="<32+ byte KEK>"
```

The same configuration supports:

- **Local OpenAI-compatible server** (for example vLLM or llama.cpp):

  ```dotenv
  LLM_BASE_URL="http://127.0.0.1:8000/v1"
  LLM_API_KEY="local-no-auth"        # most local servers still require a non-empty value
  LLM_MODEL="<served model id>"
  ```

  Loopback providers are allowed and are the only case where plain HTTP is accepted by the
  LLM proxy.

- **Self-hosted remote endpoint** — use HTTPS and the provider's key.
- **Commercial API** — set the vendor base URL, key and model. No vendor-specific code or
  configuration is required.

The key is decrypted only on the server and is bound to the destination it was saved with.
The Agent never receives the provider key: Hermes calls the ResearchFlow LLM proxy, which
attaches the key upstream. Streaming and non-streaming chat completions are supported.

## First use

1. **Create the owner account** at `/bootstrap`. You get a Workspace named “Research Team”.
2. **Invite or create members** from Workspace settings. Invitations require a configured
   mail provider (`RESEND_API_KEY`); without one the UI says mail is unavailable.
3. **Upload a paper** from the Library. The upload is deduplicated by content hash, stored in
   MinIO, and queued for extraction. The reader shows processing state and becomes available
   when extraction is ready.
4. **Annotate** by selecting text or dragging an area in the reader; add labels and comments.
5. **Create research tasks** from the workspace Tasks page, assign members, set priorities
   and due dates, and track progress.
6. **Search** from the Search page. With Qdrant and embeddings configured, results are
   hybrid and carry canonical page/chunk citations; otherwise lexical results are returned
   with an explicit degradation marker.
7. **Use the Agent** (host-native deployment) from the workspace Agent page. Configure an LLM
   provider first. External research additionally needs `EXTERNAL_SEARCH_*` and Workspace
   consent.
8. **Track time** with the activity timer and review reports from the Activity page.

## Operations

All commands use `docker compose -f docker-compose.prod.yml`.

### Start, stop, restart

```bash
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml stop
docker compose -f docker-compose.prod.yml restart app worker
docker compose -f docker-compose.prod.yml down          # keeps volumes
docker compose -f docker-compose.prod.yml down -v       # DELETES data; never in production
```

### Update

```bash
git fetch origin
git checkout <reviewed-tag-or-commit>
docker compose -f docker-compose.prod.yml build app
docker compose -f docker-compose.prod.yml run --rm migrate
docker compose -f docker-compose.prod.yml up -d app worker
```

Migrations are forward-only. Take a backup before an update; a rollback is a restore or a
new forward migration.

### Logs and health

```bash
docker compose -f docker-compose.prod.yml logs -f --tail=200 app worker
curl -fsS http://127.0.0.1:3000/api/health
docker compose -f docker-compose.prod.yml exec embedding python -c \
  "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8001/health').read().decode())"
```

Logs are JSON on stdout and, when `LOG_DIR` is set, rotated JSONL files under the `app_logs`
volume. Audit events are written to PostgreSQL; a failed insert is fsynced to the audit spool
and must be replayed with:

```bash
docker compose -f docker-compose.prod.yml exec app pnpm audit:spool:drain
```

### Backup

The repository includes `deploy/scripts/backup.sh`. A Docker-only host can use the following
equivalent procedure. It stops writes briefly to make the object-store copy consistent.

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "backups/$STAMP"
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "backups/$STAMP/postgres.dump"
docker compose -f docker-compose.prod.yml stop minio
docker run --rm -v researchflow_minio_data:/data -v "$PWD/backups/$STAMP:/backup" \
  alpine tar czf /backup/minio-data.tar.gz -C /data .
docker compose -f docker-compose.prod.yml start minio
docker run --rm -v researchflow_qdrant_data:/qdrant/storage \
  -v "$PWD/backups/$STAMP:/backup" alpine tar czf /backup/qdrant-data.tar.gz -C /qdrant/storage .
cp .env "backups/$STAMP/env.backup"    # contains secrets; protect it
```

Qdrant is derived: a PostgreSQL restore plus a reindex is sufficient if the Qdrant backup is
unavailable.

On the host-native path, `deploy/scripts/install-systemd.sh` installs
`researchflow-backup.timer` (daily 02:30 UTC, 20-minute jitter, 14-day retention) and
`researchflow-healthcheck.timer` (every 5 minutes). The health timer checks dependencies,
backup freshness (36 h) and sandbox posture, and sends a webhook alert on failure. A missing
webhook is reported as non-delivery, never success.

```bash
RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/etc/researchflow/backup.pass \
  deploy/scripts/backup.sh --env-file /var/lib/researchflow/config/production.env \
  --out /var/backups/researchflow --retain-days 14
systemctl --user list-timers 'researchflow-*'
```

### Restore

Restore into a **separate** database and object store first, verify, then switch. The
executable drill verifies every artifact hash, restores PostgreSQL into a new database,
restores every object into a new bucket, restores Qdrant snapshots and Hermes homes, and
writes `restore-report.json` under the backup directory.

```bash
deploy/scripts/restore-verify.sh \
  --env-file /var/lib/researchflow/config/production.env \
  --backup /var/backups/researchflow/<timestamp> \
  --target-db researchflow_restore_verify \
  --target-bucket paper-pdfs-restore \
  --target-qdrant-url http://127.0.0.1:6334 \
  --target-qdrant-api-key "$QDRANT_RESTORE_KEY" \
  --target-s3-access-key "$RESTORE_S3_KEY" \
  --target-s3-secret-key "$RESTORE_S3_SECRET" --recreate
```

Only after that verification should the production volumes be replaced. A backup command
without a successful restore drill is not a backup.

### Sealing the deployment

- Put a TLS reverse proxy in front of `127.0.0.1:3000`; set `APP_URL` to the public HTTPS URL.
- Set `TRUST_PROXY=true` only if the proxy sets `X-Forwarded-For`.
- Keep PostgreSQL, MinIO, Qdrant and SearXNG ports unpublished.
- GitHub protections are enabled on `main`: pull requests with eight required checks, strict
  up-to-date enforcement, secret scanning, push protection, Dependabot alerts and security
  updates, CodeQL, and private vulnerability reporting. Re-verify them after any ownership or
  plan change; the M12.2 report records the effective state.
- Schedule `backup.sh`, audit-spool draining, and a periodic restore drill.
- Monitor `/api/health`, `/api/metrics` (bearer token), container health, disk space, backup
  freshness and worker queue age. Configure `RESEARCHFLOW_ALERT_WEBHOOK_URL` and verify a
  test notification before relying on alerts.

## Development

Local development does not need Docker.

```bash
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env                       # set DATABASE_URL, AUTH_SECRET, INGEST_API_KEY,
                                           # S3_* and LLM_KEY_ENCRYPTION_SECRET
pnpm db:generate
pnpm db:migrate:deploy
pnpm dev
```

Useful commands:

```bash
pnpm -r lint                 # typecheck every package
pnpm -r test                 # default Vitest suite (DB-gated suites skip)
pnpm --filter @paper-viewer/web build
pnpm tasks:worker            # background worker in a second terminal
pnpm test:e2e                # Playwright (needs a running app and a browser)
```

DB-gated tests need a disposable PostgreSQL database and the gate variables documented in
`.github/workflows/ci.yml`. Never point them at production.

Playwright can target an already-running deployment:

```bash
E2E_BASE_URL=http://127.0.0.1:3000 \
E2E_CHROMIUM_PATH=/usr/bin/chromium \
pnpm --filter @paper-viewer/web exec playwright test tests/auth.spec.ts
```

The deployment smoke for a seeded real instance is gated:

```bash
M11_DEPLOYMENT_E2E=1 M11_EMAIL=owner@example.org M11_PASSWORD=... \
E2E_BASE_URL=http://127.0.0.1:3000 \
pnpm --filter @paper-viewer/web exec playwright test tests/deployment-first-user.spec.ts
```

## Security model

- **Tenancy** — `getWorkspaceContext()` is the only resolver. The URL Workspace is
  authoritative; a non-member gets 404. Memberships and Workspace status are re-read on every
  request. Archived Workspaces reject mutations.
- **Sessions** — M12 uses a canonical server-side `Session` row. The signed cookie carries
  only a session id; every request verifies the row, expiry, revocation and `disabledAt`.
  Logout revokes that session, a password change revokes every other session, a reset revokes
  all sessions, and an operator can disable an account or revoke sessions with
  `apps/web/scripts/admin-account.ts`. Revocation survives restarts.
- **Authentication abuse** — login, forgot-password, reset-password and bootstrap have
  per-IP and per-account fixed-window limits. Unknown accounts still perform a dummy bcrypt
  comparison, so the response does not reveal whether an account exists.
- **Request bounds** — JSON bodies are capped (2 MiB by default, 1 MiB for annotations,
  4 MiB for ingest) and every request-reachable array has an explicit maximum. Oversized
  bodies are rejected with 413 before parsing. Zod is upgraded to `4.6.7`, which contains the
  fix for the memory-exhaustion advisory.
- **SSRF** — outbound fetches use a single transport that rejects credentials-in-URL,
  non-HTTP(S) schemes, private/loopback/metadata addresses (except explicitly trusted
  loopback services), mixed DNS answers and cross-origin redirect credential leaks.
- **Agent isolation** — sandbox tokens are scoped HMACs; the Tool Gateway revalidates the
  user, Workspace and active run; the LLM proxy never exposes provider keys. Production uses
  the OCI driver with a read-only rootfs, no capabilities, seccomp, Landlock, separate
  namespaces and systemd resource scopes.
- **Secrets** — provider keys are AES-256-GCM envelopes bound to the saved destination.
  Startup validation rejects placeholders and short secrets. Secrets are never logged.
- **Browser hardening** — M12 sets a per-request nonce-based `script-src` with
  `strict-dynamic`; every Next.js script tag carries the nonce. Inline styles remain allowed
  for React style attributes. HSTS (production), `X-Content-Type-Options`, frame denial,
  Referrer-Policy and Permissions-Policy are also sent.
- **Approvals** — an exact-payload approval is claimed atomically (`EXECUTING`) before the
  canonical action runs. A concurrent request either loses the claim or receives the
  idempotent replay; exactly one canonical mutation and one `approval.executed` event occur.

## Verification status and limitations

This release was validated on a Linux host with a production Next.js build, fresh disposable
PostgreSQL databases, isolated MinIO and Qdrant instances, the real Hermes runtime, and two
real `crun` sandboxes.

| Capability | Status | Evidence |
|---|---|---|
| Typecheck, unit/component tests | **Verified** | All packages pass; 2,029 tests passed / 732 skipped (web 1,684 / 527 skipped) |
| Fresh database migrations | **Verified** | 74 migrations on disposable databases |
| Production build | **Verified** | `next build` succeeds |
| Browser first-user flow | **Verified** | 3/3 Playwright deployment checks: login, upload, extraction, reader, task creation, Agent page |
| Workspace isolation and private PDFs | **Verified** | 12/12 Playwright isolation checks |
| Annotation E2E | **Verified** | 3 annotations + 7 area-select/jump tests pass against real MinIO objects |
| Live dense retrieval | **Verified (M11)** | Qdrant + BGE-M3, `mode: hybrid`, full dense coverage |
| Live external search and fetch | **Verified (M11)** | SearXNG search and HTTPS page fetch with untrusted labelling |
| Live Agent model run | **Verified (process driver, M11)** | Hermes run `SUCCEEDED`, real model call and tool call |
| OCI sandbox isolation | **Verified** | 51/51 checks on two real `crun` sandboxes: namespaces, Landlock, seccomp, caps, filesystem, network, tool auth, kill/re-provision, fail-closed |
| OCI resource limits | **Verified** | 512 MiB `memory.max`, 256 `pids.max`, 1-CPU affinity (benchmark 1.0 vs 7.99 cores) |
| Session revocation | **Verified** | Live HTTP: password change revokes other sessions, logout revokes the row, disabled account returns 401 |
| MinIO least privilege | **Verified** | App put/get/delete on its bucket; admin, bucket creation and another bucket denied; backup identity read-only |
| CSP nonce | **Verified** | 17/17 script tags carry a fresh per-request nonce; no inline script without nonce |
| Approval concurrency | **Verified** | Real PostgreSQL concurrent test: one execution, one replay/conflict, one canonical mutation |
| Backup and restore | **Verified** | Encrypted backup (5 artifacts); restore into separate DB/bucket; app login and PDF SHA-256 match |
| Monitoring and alerting | **Verified** | Bearer-protected metrics; test alert and forced health/stale-backup alerts delivered to a local webhook |
| Docker image build and Compose stack | **Verified** | M12.2 deployment smoke `49275392404`: image build, SBOM/scan, full stack, scoped MinIO, migrations, first use, restart |
| Container image scan | **Verified, findings triaged** | 3 Critical / 94 High entries are pnpm/npm bundled tooling and Debian base packages, not the application request path; see M12.2 §5.5 |
| GitHub governance and scanning | **Verified (M12.2)** | `main` ruleset `29466749` with 8 required checks, secret scanning (0 alerts), push protection, Dependabot alerts/updates, CodeQL, and private vulnerability reporting |
| Full Playwright suite | **Partial** | Release-critical suites pass; the remaining broad suite still has pre-existing strict-locator and HTTP-PDF fixture defects |

Full evidence: [`M12 readiness`](./docs/audits/M12-PRIVATE-BETA-READINESS-REPORT.md),
[`M12.1 governance`](./docs/audits/M12.1-REPOSITORY-GOVERNANCE-REPORT.md), and
[`M12.2 final consolidation`](./docs/audits/M12.2-FINAL-GOVERNANCE-AND-CONSOLIDATION-REPORT.md).

Additional known limitations:

- The Agent is not part of the default Compose stack (by design). See the host-native guide.
- The CPU cgroup quota is inert when the `cpu` controller is not delegated; the 1-core
  affinity ceiling is still enforced and benchmarked. `memory.max` and `pids.max` are active.
- The full Playwright suite (not just the release-critical suites) contains unrelated
  responsive-locator strict-mode failures and three HTTP-PDF preview fixtures. These are test
  harness defects, not authorization regressions; they are listed in the M12 report.
- The container image still ships the pnpm/corepack tooling and the base image's npm; their
  bundled dependencies account for the scan's Critical/High entries. They are not invoked at
  runtime. A multi-stage image and a deliberate base-digest refresh are the next hardening
  step (M12.2 §5.5).
- Localization is complete for English and Chinese; other advertised locales fall back to
  English for most namespaces.
- No third-party APM, tracing or error-reporting integration ships in the repository.
  First-party `/api/metrics` (bearer-protected) and `RESEARCHFLOW_ALERT_WEBHOOK_URL` alerting
  are built in.
- OCR is not supported. Document extraction is direct-text only.
- Retrieval quality has not been benchmarked; service connectivity is not an accuracy claim.

## Troubleshooting

**The app exits immediately with “refuses to start with an insecure deployment
configuration”.** A secret is missing, shorter than required, or still a placeholder. The
message names the variable. Generate a new value with `openssl rand -hex 48`; do not reuse
the example values.

**The app is healthy but uploads fail with `storage_unavailable`.** Check `S3_ENDPOINT`,
credentials and the bucket. In Compose, `create-bucket` must have completed. Inspect
`docker compose logs create-bucket minio`.

**PDF processing stays queued.** The worker is not running or cannot reach the database.
Check `docker compose ps worker` and `docker compose logs worker`. The worker health check is
process liveness; job state is in the task table and logs.

**Retrieval says `lexical` with `dense-not-ready`.** Qdrant or the embedding service is not
configured/reachable, or the document has no completed embedding generation. Uploads still
succeed; configure `EMBEDDING_SERVICE_URL`, the API key and Qdrant, then reprocess/index.

**Login returns 429.** Authentication rate limiting is active. Wait for the
`Retry-After` window. Limits are configurable with `AUTH_RATE_LIMIT_*`. If every client
appears as `local`, set `TRUST_PROXY=true` only when a trusted proxy sets
`X-Forwarded-For`.

**Cookies are not set over plain HTTP.** Production sessions are `Secure` by default.
Terminate TLS at a reverse proxy, or set `SESSION_COOKIE_SECURE=false` for an isolated
direct-HTTP preview only.

**Docker build fails resolving the Node base image.** The Dockerfile pins the official
`node:22-bookworm-slim` digest. Ensure the host can reach a registry mirror that serves that
digest, or update the digest deliberately after reviewing the new image.

## Project structure

```
apps/web/                 Next.js application, API routes, Playwright specs
packages/core/            Domain logic, permissions, visibility, retrieval types
packages/db/              Prisma schema, migrations, data access
packages/storage/         S3/MinIO object storage
services/embedding-service/   Independent BGE-M3 HTTP service
services/hermes-plugin/       ResearchFlow tools and model provider for Hermes
services/hermes/              Pinned Hermes runtime assets
deploy/                   systemd units, SearXNG config, backup/restore scripts
docs/                     Architecture, deployment and audit records
.github/workflows/        CI, deployment smoke, digest trigger
Dockerfile                Production application image
docker-compose.prod.yml   Self-hosted production stack
.env.example              Every supported environment variable
```

## Contributing, attribution and license

- Read [`SECURITY.md`](./SECURITY.md) before reporting a vulnerability. Do not open a public
  issue for an unfixed security problem.
- Run `pnpm -r lint`, `pnpm -r test`, the production build and the relevant Playwright specs
  before opening a pull request.
- Keep commits focused and do not commit `.env`, credentials, generated databases or local
  audit artifacts.

ResearchFlow builds on open-source software. The Agent runtime is
[Hermes Agent](https://github.com/NousResearch/hermes-agent) (MIT), pinned and integrated
through the plugin in `services/hermes-plugin`; ResearchFlow does not vendor or rebrand
Hermes. Retrieval uses Qdrant (Apache-2.0), embeddings use BAAI BGE-M3, external search uses
SearXNG (AGPL-3.0), and the web stack is Next.js/React/Prisma/PostgreSQL. See
the dependency manifests for the complete list.

ResearchFlow is licensed under the GNU Affero General Public License v3.0. See
[`LICENSE`](./LICENSE).
