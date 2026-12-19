# Self-Hosted Installation

This guide is for a new operator installing ResearchFlow on their own infrastructure. It describes the supported deployment profiles, exact configuration requirements, and the verification evidence behind each instruction.

> **Status (v0.1.0 readiness):** core Profile A is exercised by the required GitHub Actions **Deployment smoke** workflow on every PR/main push (fresh disposable PostgreSQL 16, MinIO, pinned Qdrant with health/readiness gate, 83 migrations, first-use upload/extraction/private PDF, session revocation, metrics and restart persistence), and by the isolated real-world qualification staging deployment. The host-native Agent profile (Profile B) is **conditionally qualified** for host-native OCI deployment with documented prerequisites, a capable tool-calling model and provider-specific validation (see §5, [`AI-AND-AGENT-QUALIFICATION.md`](../reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md) and [`docs/agents/M1-HERMES-PRODUCTION-READINESS.md`](../agents/M1-HERMES-PRODUCTION-READINESS.md)). `AGENT_ENABLED=false` remains the default and Compose remains non-Agent. No `v0.1.0` tag, software release or public deployment exists yet; public release requires explicit authorization (`docs/release/V0.1.0-RELEASE-DECISION.md`), and public exposure requires the [`PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](./PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md).

## 1. Deployment profiles

| Profile | What runs | Support status |
| --- | --- | --- |
| **A — Core ResearchFlow** | Next.js web app, PostgreSQL 16, MinIO/S3-compatible storage, one-shot migrations, background worker. Qdrant is started by the Compose stack and optional to the app. | **Supported** (Compose CI smoke; local native rehearsal recorded below) |
| **B — With AI Agents** | Host-native only: OCI sandbox (`crun`, user namespaces, Landlock, cgroup delegation, `systemd-run --user --scope`), pinned Hermes runtime (`1.0.0-rf.4`, plugin 1.4.0/36 tools), capable tool-calling LLM provider with adequate context validated for the chosen provider. Compose explicitly does not support Agent. | **Supported conditionally for v0.1.0 — not universally production-qualified** — host-native OCI smoke/isolation/lifecycle/recovery/approval/tool runs and live turns with local vLLM Qwen3.5-4B passed; requires documented host prerequisites, pinned digest and provider-specific validation; hosted/larger models unvalidated; disabled by default (`AGENT_ENABLED=false`). See [`AI-AND-AGENT-QUALIFICATION.md`](../reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md) and [`docs/agents/M1-HERMES-PRODUCTION-READINESS.md`](../agents/M1-HERMES-PRODUCTION-READINESS.md). |
| **C — Extended** | Optional embedding service (BGE-M3), external-search service + SearXNG, Docling structured extraction sidecar (operator-provided), external scholarly providers, website browser renderer, email. | Optional; individual components are verified at the level recorded in `docs/integrations/V0.1.0-PROVIDER-VALIDATION.md`. Absence must never block Profile A. |

## 2. Prerequisites

- Linux x86_64 host; Docker Engine 24+ with Compose v2 for the Compose path (validated in CI on Ubuntu runners). Native process path requires Node.js 24 LTS (`>=24.15.0`; CI and production image runtime), pnpm 10.30.3, PostgreSQL 16, and an S3-compatible object store (MinIO is tested).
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

### Rehearsal evidence (M1 final candidate, 2026-12-17, `f94316a`)

- Clean frozen install, Prisma generate/validate, workspace lint, standard unit tests, production build and Python contract suites passed (see [`docs/release/M1-FINAL-REGRESSION-REPORT.md`](../release/M1-FINAL-REGRESSION-REPORT.md)).
- Fresh disposable PostgreSQL 16 databases applied **82 migrations** with 0 failed migrations, `prisma migrate status` up to date and `prisma migrate diff --exit-code` reporting no difference.
- The general upgrade rehearsal (`deploy/scripts/upgrade-rehearsal.sh`, baseline `pre-galaxy-main` at 80 migrations) upgraded 80 → 82, preserved the seeded canonical fixture, and reported no drift. The same script runs in the required CI database job. The upgraded disposable database also booted the production build with `/api/health` returning `{"status":"ok",...}`.
- Required CI **Deployment smoke** on final `main` `f94316a` built the production image (SBOM/Trivy policy PASS), built pinned MinIO and Qdrant images (Qdrant static musl asset with verified SHA-256 and a health/`readyz` gate), provisioned bucket-scoped MinIO identities, applied all 82 migrations, bootstrapped the first user, uploaded/extracted a sample PDF, verified the private PDF SHA-256 (`a0bf0837…b8894`), tested session revocation and metrics auth, restarted app/worker and verified persistence.
- Canonical 47-test Playwright Chromium suite passed **47/47** against a production build with a fresh disposable PostgreSQL database and private MinIO; browser rendering was enabled for the website renderer scenario.
- Manual browser QA covered English LTR, Persian RTL, 390 px mobile layouts, Library, Journey, Galaxy, Agent disabled/enabled states, empty/error states and keyboard/accessibility interactions (see final regression report).
- Historical context: an earlier native clean-install rehearsal (2026-12-16, prior `main` with 81 migrations) also exercised bootstrap, upload/extraction/private download, metrics and restart persistence; the final candidate evidence above supersedes it for v0.1.0 validation.

**Local limitation:** Docker was unavailable on the validation host, so the Compose stack was verified through the required CI Deployment smoke job rather than a local Docker run; local native tests used disposable databases/MinIO and did not modify the user's development data.

**Real-world qualification staging evidence (2026-12-19):** an isolated loopback production-topology deployment validated fresh 83 migrations + 80→83 upgrade, bucket-scoped MinIO, Qdrant v1.20.3, real BGE-M3 embedding, loopback Apache TLS proxy/headers/XFF overwrite, local TLS SMTP, restart/outage/cold-restart persistence, 12 concurrent synthetic researchers with 0 HTTP errors, 51/51 functional security/isolation checks, encrypted backup + isolated restore, and real local vLLM/OCI Agent validation. See [`FINAL-RELEASE-CANDIDATE-QUALIFICATION.md`](../reports/real-world-qualification/FINAL-RELEASE-CANDIDATE-QUALIFICATION.md). Public host/DNS/public-CA TLS/firewall/off-host backup/optional hosted credentials remain operator prerequisites and are not claimed as completed.

## 5. Optional profiles and Agent (host-native OCI)

- **Embedding**: `docker compose -f docker-compose.prod.yml --profile embedding up -d --build`, then set `EMBEDDING_SERVICE_URL=http://embedding:8001/v1` and a non-placeholder `EMBEDDING_SERVICE_API_KEY`; model files must be placed in the model volume. Without it, lexical retrieval operates and dense retrieval reports degradation.
- **External search**: `--profile external-search`, set `EXTERNAL_SEARCH_ENABLED=true`, `EXTERNAL_SEARCH_INTERNAL_TOKEN`, `SEARXNG_SECRET`. SearXNG has no published port. For host-native systemd installs, `install-systemd.sh` materializes `external-search.env` and installs the `researchflow-external-search` unit; enable it with `--with-external-search` after replacing the placeholder and configuring SearXNG.
- **Docling**: not bundled; requires an operator-deployed sidecar and `DOCUMENT_EXTRACTION_STRATEGY=STRUCTURED`. OCR/VLM are not supported.
- **Agent**: `AGENT_ENABLED=false` is the default. The Agent is **conditionally qualified, not universally production-qualified**, for **host-native OCI only** on hosts meeting the prerequisites in [`docs/architecture/HERMES-OCI-OPERATIONS.md`](../architecture/HERMES-OCI-OPERATIONS.md) and [`docs/deployment/PRODUCTION-DEPLOYMENT.md`](./PRODUCTION-DEPLOYMENT.md): `crun`, user namespaces, Landlock, cgroup delegation, systemd user scopes, pinned `researchflow/hermes-agent:1.0.0-rf.4` image digest `sha256:fe013fdb…514bc0` with plugin 1.4.0/36 tools, explicit `AGENT_INTERNAL_SECRET`, and a **capable tool-calling model with adequate served context and provider-specific validation** of tool behavior, latency/rate limits and timeouts. Isolated qualification passed live turns with local vLLM Qwen3.5-4B (16k context); hosted/larger models are unvalidated, and the prior 7B Ollama failure remains a model-selection warning. Host limits (CPU cgroup quota/AppArmor) are documented. Do not enable Agent in Compose or present it as universally production-qualified. `install-systemd.sh` materializes `minio.env`, `embedding.env`, `external-search.env` and `qdrant/config.yaml` from committed templates without overwriting existing files; review placeholders before starting units.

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
