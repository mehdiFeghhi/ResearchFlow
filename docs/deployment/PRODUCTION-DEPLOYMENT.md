# Production Deployment

This guide covers the supported production topology, security responsibilities, and operational constraints for ResearchFlow. Read [`SELF-HOSTED-INSTALLATION.md`](./SELF-HOSTED-INSTALLATION.md) first for installation commands.

## 1. Topology

- **Compose stack (`docker-compose.prod.yml`)** is the supported v0.1.0 production topology for **Profile A (core, `AGENT_ENABLED=false`)**: PostgreSQL 16, MinIO (built image), one-shot `minio-provision` for a bucket-scoped application identity, one-shot `migrate`, `app` (UID 1001, all capabilities dropped, `no-new-privileges`, loopback port binding `127.0.0.1:3000`), and `worker` (same image, no ports). Optional `embedding` and `external-search` profiles are operator-selected.
- **Host-native systemd** units under `deploy/systemd/` are the supported path for the host-native Agent/data-plane topology (Profile B) and remain documented for operators who do not use Compose. The app unit launches Next explicitly on `127.0.0.1:3000`. `deploy/scripts/install-systemd.sh` templates units and materializes missing service configs (`minio.env`, `embedding.env`, `external-search.env`, `qdrant/config.yaml`) from committed `deploy/env/*.example` templates without overwriting existing files; it always installs the `researchflow-external-search` unit and enables it when passed `--with-external-search`. Operators must review and replace placeholders in `deploy/env/production.env.example` and the generated service templates before starting services. See [`../architecture/PRODUCTION-DEPLOYMENT.md`](../architecture/PRODUCTION-DEPLOYMENT.md).
- The earlier Vercel/web-only path was retired for v0.1.0; `docs/DEPLOYMENT.md` is now a redirect index to the current deployment guides (legacy instructions remain only in Git history). Do not mix historical Vercel/Neon/Blob workflow with Compose instructions.
- **Agent runtime** is disabled by default (`AGENT_ENABLED=false`) and is **conditionally qualified — not universally production-qualified** — in the v0.1.0 profile only on host-native OCI deployments that satisfy the documented prerequisites and use the pinned `researchflow/hermes-agent:1.0.0-rf.4` image, plugin 1.4.0 (36 tools), and a capable tool-calling model validated for the chosen provider (adequate context, tool behavior, latency/rate limits, timeouts). Isolated live turns passed with local vLLM Qwen3.5-4B; hosted/larger models are unvalidated, and production enablement is not authorized by the release candidate. Compose remains a non-Agent topology. See [`../agents/M1-HERMES-PRODUCTION-READINESS.md`](../agents/M1-HERMES-PRODUCTION-READINESS.md), [`../reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md`](../reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md) and [`../architecture/HERMES-OCI-OPERATIONS.md`](../architecture/HERMES-OCI-OPERATIONS.md).

## 2. Network, TLS, and reverse proxy

- Compose publishes the app only on `127.0.0.1:3000`; Postgres (5432), MinIO (9000), Qdrant (6333) and SearXNG have no public host ports. Do not expose them directly.
- Terminate TLS at a reverse proxy and forward to `127.0.0.1:3000`; set `APP_URL` to the public HTTPS origin. Keep `SESSION_COOKIE_SECURE` at its production default (`true`); the `false` override is only for direct-HTTP local preview.
- Set `TRUST_PROXY=true` only if the proxy sets `X-Forwarded-For`; configure the proxy to **overwrite** client-supplied values (the app trusts the first entry for rate-limit IPs).
- Claim the initial `/bootstrap` owner before exposing the site publicly. Until claimed, an unauthenticated visitor can create the first `PLATFORM_ADMIN`/OWNER. This is a documented operator responsibility for v0.1.0.

## 3. Secrets and configuration

- Generate secrets with `openssl rand -hex`/`-base64`; never reuse `.env.example` placeholders. Production startup rejects placeholder/weak `AUTH_SECRET`, `INGEST_API_KEY`, `S3_*`, `QDRANT_API_KEY`, `LLM_KEY_ENCRYPTION_SECRET`, configured `CRON_SECRET`, and placeholder tokens for enabled embedding/external-search/Agent integrations.
- Optional integration secrets are validated only when their feature is configured. Keep them blank unless enabling that profile.
- Back up `LLM_KEY_ENCRYPTION_SECRET` separately from database backups. Losing it makes stored provider keys unrecoverable. Rotation uses versioned envelopes (`LLM_KEY_ENCRYPTION_VERSION`, historical `LLM_KEY_ENCRYPTION_SECRET_n`); see §3.1 below for the rotation and recovery runbook.
- `.env` is mode 0600 and never committed; `deploy/env/*.env` files are gitignored.
- `METRICS_TOKEN` enables `/api/metrics` (bearer, constant-time compare); unset/short tokens make the endpoint 404. `CRON_SECRET` (≥16 chars, non-placeholder) gates `/api/cron/*`; unset disables cron routes.
- Provider keys are encrypted with AES-256-GCM + HKDF and bound to the saved base URL destination. Changing a base URL without re-entering the key does not authorize the old key for the new destination; provider calls fail closed until the key is re-entered for that destination. A missing/short KEK fails closed instead of storing plaintext.
- Email delivery for signup verification, password reset and invitations is configured with `EMAIL_PROVIDER` (`smtp` with STARTTLS or implicit TLS, or `resend`), `EMAIL_FROM`, and the matching `SMTP_*` or `RESEND_API_KEY`/`RESEND_WEBHOOK_SECRET` values (present as blank/optional entries in `deploy/env/production.env.example`). The `file` outbox is non-production only. Configure and test delivery before public use.
- The optional embedding service is disabled by default in `deploy/env/production.env.example` (`EMBEDDING_SERVICE_URL=` blank). To enable it, set both the URL (e.g. `http://127.0.0.1:8001/v1`) and a non-placeholder `EMBEDDING_SERVICE_API_KEY`; production startup rejects a configured URL with a missing/placeholder key.

### 3.1 KEK rotation and credential recovery

**Migrating pre-existing plaintext legacy keys (if upgrading from an older schema):** after applying migrations, run once (idempotent; prints aggregate counts only, never key values):

```bash
pnpm llm:keys:migrate
```

**Rotating the KEK without downtime:** generate a new secret, keep the old secret under its version number, bump the active version, then re-encrypt LLM and embedding envelopes:

```bash
# production env/config
LLM_KEY_ENCRYPTION_SECRET="<new secret>"
LLM_KEY_ENCRYPTION_VERSION=2
LLM_KEY_ENCRYPTION_SECRET_1="<old secret>"    # retained for decryption
pnpm llm:keys:rotate                           # re-encrypts LLM + embedding envelopes whose kid != 2
```

The command prints LLM and embedding rotation summaries (`scanned`, `rotated`, `upToDate`, `conflicted`, `failed`) and rotation readiness. Rotation uses conditional updates on `id` + exact envelope so concurrent credential/destination changes are not overwritten; `apiKeyDestination` is not written by rotation. Remove the historical `LLM_KEY_ENCRYPTION_SECRET_<old>` only when **all** of these hold:

- `failed = 0` and `conflicted = 0` for both rotation summaries;
- `rotation readiness` reports `total = 0` (no envelope remains on a `kid` other than the active version);
- the command exited `0`.

Keep a secure backup of every KEK version. Losing a KEK makes envelopes encrypted under it unrecoverable (there is no plaintext fallback). If the old KEK is lost, set a new `LLM_KEY_ENCRYPTION_SECRET`, bump `LLM_KEY_ENCRYPTION_VERSION` to a new unused number, and re-enter a fresh provider key through the Workspace provider/settings API for each affected workspace; do not silently change the KEK while leaving old envelopes or the old version number in place. Do not paste provider keys or KEKs into logs, tickets or reports.

## 4. Resource guidance

These are planning estimates, not measured benchmarks: core stack 4 CPU / 8 GB RAM / ~40 GB disk; embedding profile adds roughly 2–4 GB RAM and ~2.3 GB model files (CPU inference is slow; GPU optional); browser rendering runs an additional Chromium process; local LLM inference needs its own model memory. Measure on your hardware before capacity commitments.

## 5. Reverse proxy / operations checklist

For a public deployment, use the complete, evidence-recording [`PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](./PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md) (host/DNS/public CA TLS/firewall/proxy, claim-before-exposure, external validation, monitoring and backup drills). **No public host/DNS/TLS/firewall validation exists for this release candidate.**

- [ ] `.env` populated with strong unique secrets; mode 0600; no placeholder in use.
- [ ] `docker compose -f docker-compose.prod.yml config --quiet` succeeds.
- [ ] `up -d --build`; `minio-provision` and `migrate` exited 0; app/worker healthy/running.
- [ ] `/api/health` returns `{"status":"ok",...}` through the app; optional services absent do not make it fail.
- [ ] `/bootstrap` claimed **before public exposure**; first owner can sign in; workspace visible; second bootstrap refused.
- [ ] Upload + worker extraction works; private PDF download works.
- [ ] `METRICS_TOKEN` set and metrics scrape verified; 404 without token.
- [ ] Backup timer/manual backup configured with an encryption passphrase; off-host encrypted destination configured with separate key custody; restore drill recorded (see `BACKUP-AND-RESTORE.md`).
- [ ] `LLM_KEY_ENCRYPTION_SECRET` backed up out-of-band.
- [ ] External monitoring/alerting configured for capacity/certificate/CPU-memory/queue/auth-failure/failed-migration/backup signals and production webhook/pager tested (see [`../operations/OPERATIONS-GUIDE.md`](../operations/OPERATIONS-GUIDE.md)); built-in alerts are missing for several of these signals.
- [ ] Container image scanned/SBOM reviewed (policy gate must pass; 0 CRITICAL, every HIGH owned/unexpired; see [`../security/M1-CONTAINER-SECURITY-REPORT.md`](../security/M1-CONTAINER-SECURITY-REPORT.md)); current ten HIGH exceptions require explicit release-manager acceptance (`docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`).
- [ ] Reverse proxy TLS, HSTS, `APP_URL`, `TRUST_PROXY` (proxy must overwrite `X-Forwarded-For`), request body limit, SSE timeout and firewall reviewed and externally validated.
- [ ] Production email delivery configured for invite/verification/reset (SMTP TLS or Resend); `file` outbox is non-production.
- [ ] `digest-trigger` GitHub workflow variables (`APP_URL`, `CRON_SECRET`) configured only if you use that deployment-specific scheduled digest; otherwise ignore/disable the workflow.
- [ ] Supervisor startup timeout/restart policy configured (invalid config refuses service but the Next.js process may remain alive until externally terminated).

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
| Agent/Hermes | **Conditionally qualified — host-native OCI only (not in Compose); not universally production-qualified** | Disabled by default (`AGENT_ENABLED=false`); requires host namespaces/Landlock/cgroup/crun/systemd user scopes, pinned `researchflow/hermes-agent:1.0.0-rf.4` image digest `sha256:fe013fdb…514bc0`, plugin 1.4.0/36 tools, explicit `AGENT_INTERNAL_SECRET`, and a **capable tool-calling model** with adequate served context and provider-specific validation (tool behavior, latency/rate limits/timeouts). Local vLLM Qwen3.5-4B live turns passed in isolated qualification; hosted/larger models unvalidated; local 7B Ollama remains a model-selection warning; host limits (CPU cgroup quota/AppArmor) documented. See [`AI-AND-AGENT-QUALIFICATION.md`](../reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md) and [`../agents/M1-HERMES-PRODUCTION-READINESS.md`](../agents/M1-HERMES-PRODUCTION-READINESS.md). |
| Email | Optional for core; required for real invites/resets | Resend or SMTP; `file` is non-production only |
| External scholarly providers | Optional | OpenAlex/Crossref/arXiv enabled by default when reachable; Semantic Scholar off by default with license acknowledgement |

## 7. Security responsibilities

The operator is responsible for host patching, TLS, reverse-proxy configuration, network exposure, backup encryption/passphrase custody, off-host backup and restore drills, external monitoring/alerting, outbound network policy, secret rotation, and reviewing provider terms. See [`../security/V0.1.0-SECURITY-REVIEW.md`](../security/V0.1.0-SECURITY-REVIEW.md) (historical pre-M1 code review), [`../security/M1-CONTAINER-SECURITY-REPORT.md`](../security/M1-CONTAINER-SECURITY-REPORT.md), [`../security/M1-DEPENDENCY-SECURITY-REPORT.md`](../security/M1-DEPENDENCY-SECURITY-REPORT.md) and [`../engineering/SECURITY_POSTURE.md`](../engineering/SECURITY_POSTURE.md) for current controls, accepted risks (bootstrap claim-before-expose; browser renderer `--no-sandbox` off by default; per-process rate limits + XFF overwrite duty; CSRF relies on SameSite=Lax), the 10 owned container HIGH exceptions (pending explicit release-manager acceptance in [`../release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](../release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md)) and Agent profile evidence. Current overall release decision: [`../release/V0.1.0-RELEASE-DECISION.md`](../release/V0.1.0-RELEASE-DECISION.md) (**READY WITH DOCUMENTED LIMITATIONS; public release not authorized**).
