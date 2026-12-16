# Self-Hosted Installation

This guide is for a new operator installing ResearchFlow on their own infrastructure. It describes the supported deployment profiles, exact configuration requirements, and the verification evidence behind each instruction.

> **Status (v0.1.0 readiness):** core Profile A was rehearsed locally on a native Linux process + fresh PostgreSQL 16 + fresh MinIO using the commands below, and the Docker Compose profile is exercised by the required GitHub Actions **Deployment smoke** workflow on every PR/main push. The host-native Agent profile (Profile B) is **not yet supported for v0.1.0 production** (see §5). No semantic-version release has been tagged yet.

## 1. Deployment profiles

| Profile | What runs | Support status |
| --- | --- | --- |
| **A — Core ResearchFlow** | Next.js web app, PostgreSQL 16, MinIO/S3-compatible storage, one-shot migrations, background worker. Qdrant is started by the Compose stack and optional to the app. | **Supported** (Compose CI smoke; local native rehearsal recorded below) |
| **B — With AI Agents** | Host-native only: OCI sandbox (`crun`, user namespaces, Landlock, cgroup delegation, `systemd-run --user --scope`), pinned Hermes runtime, LLM provider. Compose explicitly does not support Agent. | **Excluded from the v0.1.0 supported profile** — pinned image/plugin mismatch and OCI re-validation remain open (see `docs/agents/V0.1.0-AGENT-RELEASE-VALIDATION.md`). Keep `AGENT_ENABLED=false`. |
| **C — Extended** | Optional embedding service (BGE-M3), external-search service + SearXNG, Docling structured extraction sidecar (operator-provided), external scholarly providers, website browser renderer, email. | Optional; individual components are verified at the level recorded in `docs/integrations/V0.1.0-PROVIDER-VALIDATION.md`. Absence must never block Profile A. |

## 2. Prerequisites

- Linux x86_64 host; Docker Engine 24+ with Compose v2 for the Compose path (validated in CI on Ubuntu runners). Native process path requires Node.js 22+ (24.13 used locally), pnpm 10.30.3, PostgreSQL 16, and an S3-compatible object store (MinIO is tested).
- 4 CPU cores, 8 GB RAM and ~40 GB free disk are reasonable starting estimates for the core stack (not a benchmark); the embedding profile adds model files (~2.3 GB) and memory.
- Outbound HTTPS for image pulls, DNS, and any enabled external provider. Publish only through a TLS-terminating reverse proxy.

## 3. Docker Compose installation (Profile A)

These are the commands documented in the root README and validated by the CI Deployment smoke workflow (which builds the image, starts the stack on a fresh runner, applies migrations, performs bootstrap/upload/extraction/private-file download, checks session revocation and metrics, then restarts and verifies persistence).

```bash
git clone https://github.com/mehdiFeghhi/ResearchFlow.git
cd ResearchFlow
cp .env.example .env
chmod 600 .env
```

Generate strong secrets and edit `.env` with at least the required core values (`README.md` §Self-hosted deployment): `RESEARCHFLOW_DEPLOYMENT_MODE=production`, `APP_URL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `S3_ACCESS_KEY_ID` (must differ from MinIO root), `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `AUTH_SECRET`, `INGEST_API_KEY`, `QDRANT_API_KEY`, `LLM_KEY_ENCRYPTION_SECRET`. Use strong generated hex values; production startup rejects placeholders and low-entropy secrets.

Optional integration secrets (`EMBEDDING_SERVICE_API_KEY`, `EXTERNAL_SEARCH_INTERNAL_TOKEN`, `SEARXNG_SECRET`) ship blank. Generate/set them **only** if you enable the corresponding profile.

```bash
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
curl -fsS http://127.0.0.1:3000/api/health
```

The app publishes `127.0.0.1:3000` only. Place your reverse proxy in front of it, set `APP_URL` to the public HTTPS origin, and set `TRUST_PROXY=true` only if the proxy sets `X-Forwarded-For` (the proxy should overwrite, not append to, that header).

> **Claim the deployment before exposing it.** On a fresh database, the first visitor to `/bootstrap` becomes the initial `PLATFORM_ADMIN` and Workspace OWNER. Complete first use locally or behind access control before pointing public DNS/reverse proxy at the instance.

## 4. Native process installation (Profile A, no Docker)

Use this path when you do not use Docker, or for local validation. It is not a substitute for container isolation hardening.

1. Install dependencies and generate Prisma Client:
   ```bash
   pnpm install --frozen-lockfile
   pnpm db:generate
   ```
2. Provision PostgreSQL 16 and an S3-compatible bucket (for a local MinIO, run MinIO with generated root/access credentials and create the bucket with `packages/storage/scripts/create-bucket.mjs` or the Compose `minio-provision` service in production Compose). Keep S3 credentials bucket-scoped in production.
3. Create a root `.env` (mode 0600) with the required core variables. For a native process you do not need the Compose-only `MINIO_ROOT_*` variables in the app environment. Example minimal variables: `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `INGEST_API_KEY`, `APP_URL=http://127.0.0.1:3300`, `SESSION_COOKIE_SECURE=false` only for direct-HTTP local preview, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_FORCE_PATH_STYLE=true`, `LLM_KEY_ENCRYPTION_SECRET`, optional `METRICS_TOKEN`, `AGENT_ENABLED=false`.
4. Apply migrations, build, and start:
   ```bash
   set -a; . ./.env; set +a
   pnpm db:migrate:deploy
   pnpm --filter @paper-viewer/web build
   node apps/web/node_modules/next/dist/bin/next start apps/web -p 3300 -H 127.0.0.1
   # second terminal (same env loaded):
   pnpm --filter @paper-viewer/db exec tsx --tsconfig ../../apps/web/tsconfig.json ../../apps/web/scripts/task-worker.ts
   ```
   Both the app and worker perform production placeholder/entropy validation at startup. Optional integrations (Qdrant, embedding, external search, Agent) may be left unconfigured; core startup must not require them.

### Rehearsal evidence (2026-12-16, `main` after PR #29/#30)

A fresh disposable PostgreSQL database (`rf_release_install_rehearsal`), fresh MinIO data directory/bucket, clean worktree `.env` built only from documented required values (optional tokens blank), production build, app and worker were used:

- `pnpm install --frozen-lockfile` + `pnpm db:generate` succeeded.
- `prisma migrate deploy` applied **81 migrations**; `prisma migrate status` reported up to date; `prisma migrate diff --exit-code` reported **no difference**.
- Production `next build` succeeded; `/api/health` returned `{"status":"ok","checks":{"env":"ok","database":"ok",...}}` within 2 s while Qdrant/embedding/external-search were absent.
- API flow: `POST /api/bootstrap` (303), workspace discovery, `POST /api/papers` with the sample PDF, background worker processed `document.extract` and `document.chunk` to `COMPLETED` (processing state `READY` after 3 polls; 2 chunks), private file download matched the source SHA-256 `a0bf083757c3802677b00ac5c641a9afc8269bfa3d12cb3ed19d96f6b56b8894`.
- Metrics: unauthenticated `/api/metrics` → 404; bearer `METRICS_TOKEN` → 200 (`researchflow_database_up 1`), no secret-shaped output.
- Restart: killed and restarted app and worker; `/api/health` returned ok in 2 s; existing session cookie still accessed the same workspace; the downloaded PDF hash was identical. Database retained 1 user, 1 workspace, 1 paper, 1 file record, 2 document chunks.

**Local limitation:** Docker and Podman were unavailable on the validation host (Podman lacks `conmon`), so the Compose stack rehearsal was not repeated locally; it is covered by the required CI Deployment smoke job on every push/PR. MinIO in the local native rehearsal used a single generated identity rather than the Compose bucket-scoped identity; the latter is verified by CI Deployment smoke.

## 5. Optional profiles and Agent exclusion

- **Embedding**: `docker compose -f docker-compose.prod.yml --profile embedding up -d --build`, then set `EMBEDDING_SERVICE_URL=http://embedding:8001/v1` and a non-placeholder `EMBEDDING_SERVICE_API_KEY`; model files must be placed in the model volume. Without it, lexical retrieval operates and dense retrieval reports degradation.
- **External search**: `--profile external-search`, set `EXTERNAL_SEARCH_ENABLED=true`, `EXTERNAL_SEARCH_INTERNAL_TOKEN`, `SEARXNG_SECRET`. SearXNG has no published port.
- **Docling**: not bundled; requires an operator-deployed sidecar and `DOCUMENT_EXTRACTION_STRATEGY=STRUCTURED`. OCR/VLM are not supported.
- **Agent**: keep `AGENT_ENABLED=false` for v0.1.0. The host-native OCI instructions in `docs/architecture/PRODUCTION-DEPLOYMENT.md` and `docs/architecture/HERMES-OCI-OPERATIONS.md` are future-profile engineering notes, not a verified v0.1.0 production path (pinned image/plugin mismatch; see agent validation report). Do not enable Agent in Compose.

## 6. First use checks

1. Open the app (through proxy or `http://127.0.0.1:3000` for local Compose). Complete `/bootstrap`, then sign in.
2. Confirm `GET /api/health` returns HTTP 200 and `status: "ok"`.
3. Upload a PDF in Library; watch the worker log for extraction/chunk completion and verify processing becomes `READY`.
4. Restart app and worker and confirm the workspace, paper, and private file download persist.
5. Optional: set `METRICS_TOKEN` and scrape `GET /api/metrics` with `Authorization: Bearer <token>`.

## 7. Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| Server exits with `refuses to start with an insecure deployment configuration` | A required secret is still a placeholder/short, or `EMBEDDING_SERVICE_API_KEY` is blank while `EMBEDDING_SERVICE_URL` is set. The message names the variable, never the value. Generate a strong secret or blank the optional URL. |
| `EMBEDDING_SERVICE_API_KEY` / `EXTERNAL_SEARCH_INTERNAL_TOKEN` errors at startup | Set a real generated value for enabled integrations or leave both token and enabling URL/flag unset. |
| `/api/health` 503 with `database: "error"` | PostgreSQL unreachable from app; check `DATABASE_URL`/`DIRECT_URL` and Compose health. |
| `/api/health` 503 with `env: "error"` | Invalid environment schema (e.g. malformed URL or missing required `DATABASE_URL`/`AUTH_SECRET`). |
| Worker starts then exits | Worker performs the same production secret validation; inspect its first JSON log line. |
| PDF stays queued | Ensure worker is running and DB reachable; check worker logs and `BackgroundTask` rows. |
| `/api/metrics` 404 | `METRICS_TOKEN` is unset or shorter than 16 characters (fail closed by design). |
| Agent/embedding/external-search features absent | Optional integrations are disabled/unconfigured; core continues by design. |

See the operator set: [`PRODUCTION-DEPLOYMENT.md`](./PRODUCTION-DEPLOYMENT.md), [`UPGRADING.md`](./UPGRADING.md), [`BACKUP-AND-RESTORE.md`](./BACKUP-AND-RESTORE.md), and [`../operations/OPERATIONS-GUIDE.md`](../operations/OPERATIONS-GUIDE.md).
