# Production Deployment

This guide covers the supported production topology, security responsibilities, and operational constraints for ResearchFlow. Read [`SELF-HOSTED-INSTALLATION.md`](./SELF-HOSTED-INSTALLATION.md) first for installation commands.

## 1. Topology

- **Compose stack (`docker-compose.prod.yml`)** is the supported v0.1.0 production topology for **Profile A (core, `AGENT_ENABLED=false`)**: PostgreSQL 16, MinIO (built image), one-shot `minio-provision` for a bucket-scoped application identity, one-shot `migrate`, `app` (UID 1001, all capabilities dropped, `no-new-privileges`, loopback port binding `127.0.0.1:3000`), and `worker` (same image, no ports). Optional `embedding` and `external-search` profiles are operator-selected.
- **Host-native systemd** units under `deploy/systemd/` remain documented for the long-term Agent/data-plane topology; they are not the primary v0.1.0 release path. The app unit now launches Next explicitly on `127.0.0.1:3000`. `deploy/scripts/install-systemd.sh` templates units, but operators must provision service config files (`minio.env`, `embedding.env`, Qdrant config) and review the operator environment template (`deploy/env/production.env.example`).
- **Legacy Vercel/web-only notes** in `docs/DEPLOYMENT.md` are historical and not exercised by v0.1.0 release validation. Do not mix them with Compose instructions.
- **Agent runtime** is disabled by default and excluded from the v0.1.0 supported production profile; see [`../agents/V0.1.0-AGENT-RELEASE-VALIDATION.md`](../agents/V0.1.0-AGENT-RELEASE-VALIDATION.md).

## 2. Network, TLS, and reverse proxy

- Compose publishes the app only on `127.0.0.1:3000`; Postgres (5432), MinIO (9000), Qdrant (6333) and SearXNG have no public host ports. Do not expose them directly.
- Terminate TLS at a reverse proxy and forward to `127.0.0.1:3000`; set `APP_URL` to the public HTTPS origin. Keep `SESSION_COOKIE_SECURE` at its production default (`true`); the `false` override is only for direct-HTTP local preview.
- Set `TRUST_PROXY=true` only if the proxy sets `X-Forwarded-For`; configure the proxy to **overwrite** client-supplied values (the app trusts the first entry for rate-limit IPs).
- Claim the initial `/bootstrap` owner before exposing the site publicly. Until claimed, an unauthenticated visitor can create the first `PLATFORM_ADMIN`/OWNER. This is a documented operator responsibility for v0.1.0.

## 3. Secrets and configuration

- Generate secrets with `openssl rand -hex`/`-base64`; never reuse `.env.example` placeholders. Production startup rejects placeholder/weak `AUTH_SECRET`, `INGEST_API_KEY`, `S3_*`, `QDRANT_API_KEY`, `LLM_KEY_ENCRYPTION_SECRET`, configured `CRON_SECRET`, and placeholder tokens for enabled embedding/external-search/Agent integrations.
- Optional integration secrets are validated only when their feature is configured. Keep them blank unless enabling that profile.
- Back up `LLM_KEY_ENCRYPTION_SECRET` separately from database backups. Losing it makes stored provider keys unrecoverable. Rotation uses versioned envelopes (`LLM_KEY_ENCRYPTION_VERSION`, historical `LLM_KEY_ENCRYPTION_SECRET_n`); see `docs/DEPLOYMENT.md` KEK runbook.
- `.env` is mode 0600 and never committed; `deploy/env/*.env` files are gitignored.
- `METRICS_TOKEN` enables `/api/metrics` (bearer, constant-time compare); unset/short tokens make the endpoint 404. `CRON_SECRET` (≥16 chars, non-placeholder) gates `/api/cron/*`; unset disables cron routes.

## 4. Resource guidance

These are planning estimates, not measured benchmarks: core stack 4 CPU / 8 GB RAM / ~40 GB disk; embedding profile adds roughly 2–4 GB RAM and ~2.3 GB model files (CPU inference is slow; GPU optional); browser rendering runs an additional Chromium process; local LLM inference needs its own model memory. Measure on your hardware before capacity commitments.

## 5. Reverse proxy / operations checklist

- [ ] `.env` populated with strong unique secrets; mode 0600; no placeholder in use.
- [ ] `docker compose -f docker-compose.prod.yml config --quiet` succeeds.
- [ ] `up -d --build`; `minio-provision` and `migrate` exited 0; app/worker healthy/running.
- [ ] `/api/health` returns `{"status":"ok",...}` through the app; optional services absent do not make it fail.
- [ ] `/bootstrap` claimed; first owner can sign in; workspace visible.
- [ ] Upload + worker extraction works; private PDF download works.
- [ ] `METRICS_TOKEN` set and metrics scrape verified; 404 without token.
- [ ] Backup timer/manual backup configured with an encryption passphrase; restore drill recorded (see `BACKUP-AND-RESTORE.md`).
- [ ] `LLM_KEY_ENCRYPTION_SECRET` backed up out-of-band.
- [ ] Container image scanned/SBOM reviewed (see release report for open image findings).
- [ ] Reverse proxy TLS, HSTS, `APP_URL`, `TRUST_PROXY` and firewall reviewed.
- [ ] `digest-trigger` GitHub workflow variables (`APP_URL`, `CRON_SECRET`) configured only if you use that deployment-specific scheduled digest; otherwise ignore/disable the workflow.

## 6. Supported vs optional components

| Component | Required? | Notes |
| --- | --- | --- |
| PostgreSQL 16 | Required | Source of truth; backup/restore required |
| MinIO / S3-compatible | Required for PDFs/files | Bucket-scoped app identity via `minio-provision`; private keys |
| App + worker | Required | Same image; worker must run for extraction/embeddings/Galaxy/Agent tasks |
| Qdrant | Started by Compose; optional to app behavior | Derived vector index; lexical retrieval works without dense retrieval |
| Embedding service | Optional | Requires model files + API key; must not be started without model |
| SearXNG + external-search | Optional | No public ports; requires internal token + SearXNG secret; workspace consent still required for Agent use |
| Docling sidecar | Optional, operator-provided | `STRUCTURED` only; OCR/VLM unsupported |
| Website Chromium renderer | Optional | `WEBSITE_BROWSER_RENDERING=auto|require`; review risk of unsandboxed browser execution in `docs/security/V0.1.0-SECURITY-REVIEW.md` |
| Agent/Hermes | **Not supported for v0.1.0 production** | Keep `AGENT_ENABLED=false`; host-native OCI path requires rebuild/revalidation |
| Email | Optional for core; required for real invites/resets | Resend or SMTP; `file` is non-production only |
| External scholarly providers | Optional | OpenAlex/Crossref/arXiv enabled by default when reachable; Semantic Scholar off by default with license acknowledgement |

## 7. Security responsibilities

The operator is responsible for host patching, TLS, reverse-proxy configuration, network exposure, backup encryption/passphrase custody, outbound network policy, secret rotation, and reviewing provider terms. See [`../security/V0.1.0-SECURITY-REVIEW.md`](../security/V0.1.0-SECURITY-REVIEW.md) for controls, residual risks (archived-workspace fixes merged; browser renderer `--no-sandbox`; per-process rate limits; CSRF relies on SameSite=Lax) and the OCI/Agent status.
