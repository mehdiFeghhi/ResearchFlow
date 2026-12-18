<h1 align="center">Deployment Guide</h1>

<p align="center">
  <strong>English</strong> · <a href="DEPLOYMENT.zh-CN.md">简体中文</a> &nbsp;&nbsp;|&nbsp;&nbsp; <a href="../README.md">← Back to README</a>
</p>

---

> **Scope:** this guide covers both the legacy web-only Vercel path and the current self-hosted
> stack. The Vercel path runs only the Next.js app (no worker, Document Intelligence, Qdrant, or
> Agent). For the complete production architecture, use
> [`architecture/PRODUCTION-DEPLOYMENT.md`](architecture/PRODUCTION-DEPLOYMENT.md) and
> [`architecture/PRODUCTION-READINESS-CHECKLIST.md`](architecture/PRODUCTION-READINESS-CHECKLIST.md).

The web-only path is designed to run on free tiers: **Vercel Hobby** for the app and cron, **Neon**
for Postgres, and **Vercel Blob** for stored PDFs. The self-hosted path below uses PostgreSQL,
MinIO/S3, a background worker, and optional Qdrant/embedding and Agent services.

**Contents**

1. [Prerequisites](#prerequisites)
2. [Fork the repository](#1-fork-the-repository)
3. [Create the database on Neon](#2-create-the-database-on-neon)
4. [Import the project into Vercel](#3-import-the-project-into-vercel)
5. [Environment variables](#4-environment-variables)
6. [Create a Blob store for PDFs](#5-create-a-blob-store-for-pdfs)
7. [Apply migrations, then deploy](#6-apply-migrations-then-deploy)
8. [Configure the workspace in-app](#7-configure-the-workspace-in-app)
9. [Make the daily push punctual](#8-make-the-daily-push-punctual-optional)
10. [Custom domain and updates](#9-custom-domain-and-updates)
11. [Self-hosting without Vercel](#self-hosting-without-vercel)
12. [Troubleshooting](#troubleshooting)

---

## Prerequisites

| What | Why |
|---|---|
| A GitHub account | Vercel deploys from your fork |
| A [Vercel](https://vercel.com) account | Hosting + cron |
| A [Neon](https://neon.tech) account | Serverless Postgres |
| An LLM API key | Any OpenAI-compatible endpoint (Kimi/Moonshot, DeepSeek, OpenAI…) |
| A Feishu (Lark) group webhook | Optional — only if you want the daily push |

---

## 1. Fork the repository

Fork this repo to your own GitHub account. Deploying from a fork is what lets you pull upstream updates later, and it is required for the optional GitHub Actions trigger in step 8.

## 2. Create the database on Neon

1. Create a Neon project. Pick a region close to the Vercel region you will use (`vercel.json` defaults to `sin1`, Singapore — change it if your team is elsewhere).
2. From the project dashboard, copy **two** connection strings:

   | Neon calls it | Set it as | Why |
   |---|---|---|
   | Pooled connection | `DATABASE_URL` | Serverless functions open many short-lived connections |
   | Direct connection | `DIRECT_URL` | Prisma migrations cannot run through the pooler |

## 3. Import the project into Vercel

1. **Add New → Project**, import your fork.
2. Leave the build settings alone — `vercel.json` at the repo root already sets the install command, build command, output directory, region and cron schedules. The build generates Prisma Client and builds Next.js only; it never runs migrations.
3. Add the environment variables below. Apply migrations explicitly (step 6) before the first deployment or whenever a release adds one, then deploy.

## 4. Environment variables

Set these in **Vercel → Settings → Environment Variables** (Production, and Preview if you use it):

| Variable | Required | What it is |
|---|:---:|---|
| `DATABASE_URL` | ✅ | Neon pooled connection string |
| `DIRECT_URL` | ✅ | Neon direct connection string (migrations) |
| `AUTH_SECRET` | ✅ | Session-cookie signing key, ≥16 chars — `openssl rand -base64 32` |
| `INGEST_API_KEY` | ✅ | Auth for the external ingest endpoint, ≥16 chars |
| `APP_URL` | ✅ | Absolute base URL, e.g. `https://your-app.vercel.app`. Feishu card links break without it |
| `CRON_SECRET` | ✅ | Auth for `/api/cron/*`. **Without it the daily digest never runs** |
| `BLOB_READ_WRITE_TOKEN` | ✅ | Injected automatically when you create a Blob store — see step 5 |
| `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` | optional | Fallback model config. Prefer the in-app per-workspace setting |
| `LLM_KEY_ENCRYPTION_SECRET` | ✅ | KEK for encrypting in-app API keys at rest (AES-256-GCM). ≥32 bytes, e.g. `openssl rand -base64 32`. **Back it up — losing it makes stored keys unrecoverable.** Must be identical on every instance |
| `LLM_KEY_ENCRYPTION_VERSION` | optional | Active KEK version written to new envelopes (default `1`). Increment when rotating |
| `LLM_KEY_ENCRYPTION_SECRET_<N>` | optional | Historical KEK for version `N`; keep old values after rotating so old envelopes remain readable |
| `RESEND_API_KEY` | optional | Sends invitation e-mails. Without it, invite links are copied manually |
| `CONFERENCE_SOURCE_URL` | optional | Point the conference catalog at a different GitHub repo |
| `MAX_PDF_UPLOAD_MB` | optional | Upload size cap (default 50) |
| `S3_*` | optional | S3/MinIO private storage. The web-only Vercel path may use `BLOB_READ_WRITE_TOKEN` instead; Document Intelligence requires S3 |

## 5. Create a Blob store for PDFs

In **Vercel → Storage → Create → Blob**, create a store and connect it to the project. Vercel injects `BLOB_READ_WRITE_TOKEN` for you.

This is not optional in practice: serverless functions have no persistent disk, and pinned PDF snapshots are what keeps annotation anchors stable when a preprint is revised.

## 6. Apply migrations, then deploy

Production builds do **not** run migrations. This prevents an ordinary build, preview deployment, or Git push from mutating the production database. Apply schema changes explicitly from a trusted machine or deployment job whose `DIRECT_URL` points at the direct (non-pooled) connection:

```bash
pnpm install --frozen-lockfile
pnpm db:migrate:deploy
```

`prisma migrate deploy` is forward-only and idempotent; it records applied migrations in `_prisma_migrations`. Verify the target database, take a backup when the release changes data, and retain the command output. Do not run migrations from a Vercel build, a preview deployment, or a local development command.

Then deploy the application (push to the connected branch or run `vercel deploy --prod`) and open `https://your-app.vercel.app/bootstrap` to create the first account (password ≥8 characters). It becomes the workspace **owner**. The bootstrap POST is refused the moment an owner exists, so it cannot be used twice.

## 7. Configure the workspace in-app

Everything else is configured in the UI, not in environment variables:

| Where | What to set |
|---|---|
| **Settings → LLM** | Your API key, base URL and model, plus the AI output language for paper intros and the daily overview. Stored per workspace, changeable any time |
| **Settings → Preferences** | Research topics and keywords — these drive the daily digest |
| **Settings → Notifications** | Feishu webhook and the push hour (Beijing time, 0–23) |
| **Settings → Members** | Invite the rest of the group |
| **Settings → Labels** | Your shared label vocabulary |
| **Conferences → Sync** | First catalog sync (a few thousand papers; takes a minute) |

<table>
  <tr>
    <td width="33%"><img src="assets/screenshots/settings2.png" alt="Settings, LLM: base URL, model, API key and the AI output language" /></td>
    <td width="33%"><img src="assets/screenshots/settings1.png" alt="Settings, Preferences: research topics, keywords, arXiv categories and papers per day" /></td>
    <td width="33%"><img src="assets/screenshots/settings3.png" alt="Settings, Notifications: the Feishu webhook and the daily push hour" /></td>
  </tr>
</table>

> **Model concurrency matters.** The digest analyses papers one after another and the same key serves in-app chat. On a plan limited to one concurrent request, a running digest will make chat fail until it finishes.

### LLM key encryption runbook

API keys entered in **Settings → LLM** are encrypted with AES-256-GCM before they reach Postgres; only a masked value (`sk-***abcd`) is ever returned to the browser. `LLM_KEY_ENCRYPTION_SECRET` is required for saving or resolving a stored key — if it is missing or too short, the operation fails closed instead of writing plaintext.

A stored key is also bound to the base URL that was submitted with it. Changing the base URL while leaving the API key field blank preserves the key but does **not** authorize it for the new destination: connectivity tests and LLM requests reject it until the key is explicitly re-entered with the new base URL. Rows that predate this binding (including keys backfilled from plaintext) have no destination on record and fail closed until re-entered.

**Migrating pre-existing plaintext keys.** After deploying the migration that adds `LlmConfig.apiKeyEnvelope`, run the explicit, idempotent data migration once:

```bash
pnpm llm:keys:migrate      # prints aggregate counts only, never key values
```

It selects only rows with `apiKeyEnvelope IS NULL AND apiKey <> ''`, encrypts each value, and clears the old column in a conditional update. Re-running is a no-op, concurrent runs cannot double-encrypt, and any row whose encryption fails is left untouched for a later retry. The app keeps reading legacy plaintext rows until they are migrated, so there is no downtime window. To roll back the schema change before running the data migration, drop the `apiKeyEnvelope` column; legacy rows are unaffected.

**Rotating the KEK.** Generate a new secret, keep the old one under its version number, bump the active version, then re-encrypt:

```bash
# .env / Vercel:
LLM_KEY_ENCRYPTION_SECRET="<new secret>"      LLM_KEY_ENCRYPTION_VERSION=2
LLM_KEY_ENCRYPTION_SECRET_1="<old secret>"    # retained for decryption
pnpm llm:keys:rotate                          # re-encrypts LLM + embedding envelopes whose kid != 2
```

The command prints three lines: `llm key rotation`, `embedding key rotation` (each with `scanned`, `rotated`, `upToDate`, `conflicted`, `failed`) and `rotation readiness`. Both tables are rotated with conditional updates on `id` + exact envelope, so a concurrent credential or destination change is never overwritten; `apiKeyDestination` is never written by rotation. Only after **all three** conditions hold may the historical variable be removed:

- `failed = 0` and `conflicted = 0` for both rotation summaries;
- `rotation readiness` reports `total = 0` (it counts every LLM or embedding envelope still on a `kid` other than the active version);
- the command exited `0`. A non-zero exit is an explicit signal that a historical KEK is still required.

Keep at least one backup of every KEK version.

**Recovering from a lost or replaced KEK.** Each stored key is an AES-256-GCM envelope whose data key is derived from the KEK that wrote it; decryption must verify the stored auth tag, and the application deliberately has no plaintext fallback. A key encrypted under a lost KEK therefore **cannot be recovered from the database** — get a fresh key from the provider and replace it. Do **not** simply change `LLM_KEY_ENCRYPTION_SECRET` and leave the old envelopes in place: every row encrypted with the old KEK becomes unreadable (LLM calls and the settings page fail closed), and if you also leave `LLM_KEY_ENCRYPTION_VERSION` unchanged, `pnpm llm:keys:rotate` will treat those envelopes as up to date because their `kid` still matches, and skip them. If the old KEK is still available, prefer the rotation procedure above instead: keep it as `LLM_KEY_ENCRYPTION_SECRET_<old version>`, bump `LLM_KEY_ENCRYPTION_VERSION`, and run `pnpm llm:keys:rotate`.

When the old KEK is genuinely unavailable, recover each affected workspace as follows:

1. Set a **new** `LLM_KEY_ENCRYPTION_SECRET` (≥32 bytes, e.g. `openssl rand -base64 32`) and bump `LLM_KEY_ENCRYPTION_VERSION` to a new number (for example `2`). Do not keep the old version number. Restart/redeploy so every instance uses the same values. Do not set a historical `LLM_KEY_ENCRYPTION_SECRET_<N>` for a KEK you no longer have.
2. Sign in as an **owner or admin** of the affected workspace (`canManageWorkspaceSettings` allows `owner` and `admin` only). Copy the `paper_viewer_session` cookie from the signed-in browser session (DevTools → Application → Cookies). `GET /api/settings/llm` currently fails while the unreadable envelope is still stored — the Settings → LLM page shows a load error instead of the form — but signing in itself still works, and recovery does not need that page.
3. Replace the workspace configuration with `PUT`. Supply a **non-empty** `apiKey`: leaving it blank preserves the existing (unreadable) envelope. The request body takes `baseUrl` (a URL), `model` (1–100 characters) and an optional `apiKey` (≤200 characters, required here); `workspaceId` is taken from the session, not the request.

   ```bash
   curl -sS -X PUT https://<host>/api/settings/llm \
     -H 'Content-Type: application/json' \
     -H 'Cookie: paper_viewer_session=<session-cookie-value>' \
     -d '{
       "baseUrl": "https://api.moonshot.ai/v1",
       "model": "kimi-k2.5",
       "apiKey": "<fresh-provider-api-key>"
     }'
   ```

   A successful response contains `source: "db"`, the new `baseUrl`/`model` and a masked `apiKeyMasked`; the plaintext key is never returned. `PUT` overwrites the old envelope without decrypting it, which is why it works even when the original KEK is gone.
4. Verify decryption with `GET` using the same cookie:

   ```bash
   curl -sS https://<host>/api/settings/llm \
     -H 'Cookie: paper_viewer_session=<session-cookie-value>'
   ```

   A `200` response whose `apiKeyMasked` matches the prefix/suffix of the freshly entered key confirms the new envelope is readable. A `500` most likely means the new KEK/version is not configured consistently on all instances (other server errors are also possible); the crypto error message is generic and never contains the key.
5. Repeat steps 2–4 for every workspace with an unreadable envelope — each workspace has its own `LlmConfig` row. After all keys are re-entered, old KEK variables can be removed from the deployment configuration.

### Embedding provider (optional, API-only)

P1-T06 can send paper text to an external OpenAI-compatible `/embeddings` endpoint. ResearchFlow can
also run the optional BGE-M3 embedding service. Embeddings are persisted as `EmbeddingGeneration`
rows and indexed in optional Qdrant; PostgreSQL remains canonical. See
[`EMBEDDING_ARCHITECTURE.md`](EMBEDDING_ARCHITECTURE.md) and
[`architecture/EMBEDDING-QDRANT-OPERATIONS-RUNBOOK.md`](architecture/EMBEDDING-QDRANT-OPERATIONS-RUNBOOK.md).
Configure the provider with the authenticated API as an owner/admin:

```bash
# Save (the key is encrypted before it reaches Postgres)
curl -sS -X PUT https://<host>/api/settings/embedding \
  -H 'Content-Type: application/json' \
  -H 'Cookie: paper_viewer_session=<session-cookie-value>' \
  -d '{
    "baseUrl": "https://api.openai.com/v1",
    "model": "text-embedding-3-small",
    "dimensions": 1536,
    "apiKey": "<provider-api-key>"
  }'

# Verify connectivity; reports the model and vector size the provider returns
curl -sS -X POST https://<host>/api/settings/embedding \
  -H 'Content-Type: application/json' \
  -H 'Cookie: paper_viewer_session=<session-cookie-value>' \
  -d '{}'

# Queue a job for one paper (owner/admin only)
curl -sS -X POST https://<host>/api/tasks \
  -H 'Content-Type: application/json' \
  -H 'Cookie: paper_viewer_session=<session-cookie-value>' \
  -d '{ "type": "embedding.generate", "paperId": "<paper-id>" }'
```

The endpoint must be public HTTPS and must not contain a query string or fragment; private/localhost addresses are blocked by the SSRF policy. Embedding keys reuse the same KEK variables as LLM keys (`LLM_KEY_ENCRYPTION_SECRET` and historical versions) — no additional environment variable is required, and `pnpm llm:keys:rotate` rotates both LLM and embedding envelopes (see the KEK rotation runbook above). A stored key is bound to the base URL that was submitted with it: changing `baseUrl` without re-entering the key returns `400`. Sending back the `apiKeyMasked` value from `GET` is treated as "keep the current key"; a different mask-shaped value is rejected. `dimensions` must match the provider model; the connectivity probe prints the observed value (≤8,192). Because the worker is at-least-once, the handler is idempotent and only returns metadata plus a checksum — inspect failures with `GET /api/tasks?status=FAILED`.

**Rolling back the additive embedding migration.** Migration `20261122090505_embedding_provider_config` only *adds* the `EmbeddingConfig` table, its unique index `EmbeddingConfig_workspaceId_key`, and the foreign key to `Workspace`; it does not alter or remove any existing table or column. To roll back:

1. Stop **all** web instances and task workers first. They query `EmbeddingConfig` on every embedding settings request and every `embedding.generate` job; leaving any instance running against a dropped table turns those requests into errors and can fail jobs.
2. Take a database backup. `DROP TABLE "EmbeddingConfig";` removes **every stored embedding credential** (encrypted envelopes and their destination bindings) along with the configuration itself. There is no plaintext copy to recover; restoring the table later requires re-entering each workspace's key through `PUT /api/settings/embedding`.
3. Remove the `embeddingConfig` relation field from the `Workspace` model and the `EmbeddingConfig` model from `packages/db/prisma/schema.prisma`, then regenerate the Prisma client. (This is a manual schema edit; do not apply it while any deployed build still references the model.)
4. The migration remains recorded in `_prisma_migrations`. Re-applying it to the same database will fail unless its row is removed; a fresh database will recreate the table. If the rollback is intended to be permanent, add a new forward migration that drops the table rather than editing history.

Do not execute a rollback as part of a routine deploy. It is destructive for embedding credentials and is only appropriate when retiring the feature.

### Outbound URL security (SSRF protection)

Every server-side HTTP request in the app goes through the centralized helper in `apps/web/lib/safe-fetch-url.ts` (`safeFetchUrl`). It parses URLs with `new URL()` (never string-prefix checks), resolves DNS, classifies every returned IP, and pins the TCP/TLS connection to a **validated** IP while keeping the original hostname for SNI, certificate verification and the `Host` header. No second, uncontrolled DNS lookup happens when the socket is opened. There is no per-route URL validator and no environment variable to configure or weaken this policy.

**Allowed and blocked destinations**

- Only `https://` URLs are accepted (plain `http://` is rejected everywhere, including LLM base URLs). URLs with embedded `user:password` credentials, malformed URLs, unsupported schemes (`file:`, `ftp:`, `gopher:`, `data:`, `javascript:`, …), IPv6 zone identifiers and localhost aliases (`localhost`, `*.localhost`, `ip6-loopback`, …) are rejected.
- Blocked IPv4: `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16` (cloud metadata), `172.16/12`, `192.0.0/24`, `192.0.2/24`, `192.31.196/24`, `192.52.193/24`, `192.88.99/24`, `192.168/16`, `192.175.48/24`, `198.18/15`, `198.51.100/24`, `203.0.113/24`, `224/4`, `240/4`.
- Blocked IPv6: unspecified `::`, loopback `::1`, IPv4-compatible `::/96`, NAT64 `64:ff9b::/96` and `64:ff9b:1::/48`, discard-only `100::/64`, IETF protocol assignments `2001::/23`, documentation `2001:db8::/32` and `3fff::/20`, 6to4 `2002::/16`, segment routing `5f00::/16`, discard-only `2620:4f:8000::/48`, unique-local `fc00::/7`, deprecated site-local `fec0::/10`, link-local `fe80::/10`, multicast `ff00::/8`. IPv4-mapped (`::ffff:a.b.c.d`) and NAT64-embedded addresses are blocked when the embedded IPv4 address is non-global. Anything that cannot be parsed fails closed.
- For hostname URLs **all** A/AAAA answers are fetched (`dns.lookup` with `all: true`) and the hostname is rejected if **any** answer is blocked or the answer set is empty (max 20 addresses). All answers are validated, then the first is pinned for the connection; a DNS answer that changes between validation and the next redirect hop is re-validated, which defeats DNS rebinding and mixed public/private DNS responses.

**Redirects**

Redirects are never followed by the platform automatically. Up to 3 hops are allowed for uncredentialed downloads/webhooks; every hop is parsed, resolved, classified and re-pinned. Loops and exceeding the cap are rejected. `Authorization`, `Cookie`, `X-Api-Key` and similar sensitive headers are stripped when a redirect changes origin. Requests that carry an LLM API key (chat, topics, PDF metadata extraction, connectivity test) reject **every** redirect — no 3xx response ever receives the key.

**Limits and streaming**

A per-hop header/connection timeout applies (15 s default; 120 s for LLM calls, 180 s for the daily overview, 30 s for chat-completion streams, 60 s for PDF downloads, 15–30 s for feed/arXiv fetches), plus a 5 s TCP connect timeout. PDF URL imports cap the response body at `MAX_PDF_UPLOAD_MB`; other bodies are streamed unmodified, so chat completions, PDF proxies and viewer downloads keep their streaming behavior. Aborted or oversized requests tear down their sockets.

**Imports and self-hosted limitations**

LLM chat/topics/metadata/connectivity tests, external embedding requests, Feishu webhooks, arXiv metadata/feeds, PDF URL imports, snapshot downloads, the PDF proxy routes, and the conference/researcher catalog fetches all use this helper. The only server-side network clients that do **not** are third-party SDKs with endpoints fixed by deployment configuration (Resend for e-mail, `@aws-sdk/client-s3` for MinIO/S3, and `@vercel/blob` for snapshots) — their destinations are not user-controlled, so they cannot be redirected at an internal service by a workspace member. Browser `fetch()` calls only target the app's own `/api/*` routes and are out of scope.

Because loopback/private destinations are blocked by design, an LLM provider running on `localhost` or inside the private network (for example a local Ollama or LM Studio server) is **not supported** for LLM base URLs or PDF URLs; use a public HTTPS endpoint. There is no allowlist/override environment variable. A rejected request fails with a `SafeFetchError` whose message contains only a generic reason code — never the URL's credentials, an API key, or an `Authorization` header.

## 8. Make the daily push punctual (optional)

`vercel.json` ships two weekday digest entries (05:00 and 05:30 UTC = 13:00 and 13:30 Beijing) plus four daily maintenance entries (researcher sync, PDF snapshots, embedding reconciliation, and document backfill). **On Vercel Hobby, cron precision is per-hour — a job scheduled for 13:00 may fire any time before 14:00.** If your group expects the card at a fixed time, add the included GitHub Actions trigger:

1. In your fork: **Settings → Secrets and variables → Actions**
   - New **secret** `CRON_SECRET` — the same value as the Vercel variable
   - New **variable** `APP_URL` — your deployment URL
2. Enable Actions on the fork. `.github/workflows/digest-trigger.yml` then calls the cron endpoint at the top of every weekday hour.

Running it alongside the Vercel crons is safe. The endpoint gates on each workspace's configured push hour and is idempotent at three levels — a run lock, a completion marker, and a claim-before-send on the Feishu card — so extra calls are no-ops and the card is still sent at most once a day.

> The same pipeline runs when someone clicks **Discover papers** manually, including the Feishu push if the day's card has not gone out yet.

## 9. Custom domain and updates

- Adding a custom domain? Update `APP_URL` (and the Actions `APP_URL` variable) or Feishu card links will still point at the old host.
- To update: pull upstream into your fork, run `pnpm db:migrate:deploy` with the production `DIRECT_URL` if the release includes migrations, then let Vercel redeploy.

---

## Self-hosting without Vercel

ResearchFlow has **no mandatory managed-service dependency**. Authentication is a signed cookie
(bcrypt + HMAC, no external identity provider), background work uses the PostgreSQL-backed
`BackgroundTask` worker plus authenticated cron routes, and PDF storage works with any S3-compatible
object store such as MinIO. Redis appears in the development compose file only because it was
historically planned; **no application code uses it**, so the production stack omits it.

| Component | Self-hosted choice | Notes |
|---|---|---|
| App | Node 24 LTS + Next.js 16 server (`pnpm --filter @paper-viewer/web start`) | Built into the image; no Vercel runtime features required |
| Database | PostgreSQL 16 (Compose service or your own server) | Only truly required external service; `DATABASE_URL` + `DIRECT_URL` |
| Files | MinIO / any S3-compatible bucket via `S3_*` | No managed blob store needed; Vercel Blob is optional |
| Auth/sessions | Built-in credentials + HMAC cookie | `AUTH_SECRET`; no OAuth provider |
| Jobs | Cron routes + host scheduler **and** an optional PostgreSQL-backed task worker (`worker` service / `pnpm tasks:worker`) | `CRON_SECRET`; the worker needs no queue or broker |
| Proxy/TLS | Your nginx/Caddy/traefik | App listens on `127.0.0.1:3000` by default in Compose |
| Redis | Not used | Omitted from the production stack |

### A. Docker Compose (data plane and non-Agent app plane)

> **Research Copilot deployments:** with `AGENT_ENABLED=true`, run the app and
> worker as the host-native systemd units in `deploy/systemd/`, not as Compose
> containers. The OCI sandbox driver needs `systemd-run --user`, `unshare` and
> `crun` on the host; a container would need a privileged nested runtime, which
> is rejected. See `docs/architecture/PRODUCTION-DEPLOYMENT.md`. The Compose
> `app`/`worker` services remain supported with `AGENT_ENABLED=false`.
>
> **Personal memory and skills:** M9-C enables Hermes' native `MEMORY.md`/
> `USER.md` and `SKILL.md` systems in the per-user sandbox home. They require
> `AGENT_MEMORY_*`/`AGENT_SKILLS_*` and a persistent `AGENT_SANDBOX_ROOT`;
> writes are approval-gated. See `docs/architecture/M9-C-MEMORY-SKILLS.md`.

`Dockerfile` and `docker-compose.prod.yml` are included at the repository root. The image contains **no secrets** — the build uses placeholder database URLs only to satisfy Prisma's schema validation; real values are injected at runtime from `.env`. The production stack also defines version-pinned Qdrant storage (`v1.20.3`; pin the reviewed digest for a reproducible release) and an optional BGE-M3 embedding service (`--profile embedding`).

1. **Prerequisites:** Linux host with Docker Engine + Compose plugin, ~2 GB free RAM, DNS pointing at the host, and a reverse proxy with TLS (ports 80/443). No Docker-in-Docker or buildx plugin is required.
2. **Configure:**

   ```bash
   git clone <your-fork-url> researchflow && cd researchflow
   cp .env.example .env
   ```

   Edit `.env` and set every **REQUIRED** value: `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD`, `MINIO_ROOT_USER`/`S3_ACCESS_KEY_ID` and `MINIO_ROOT_PASSWORD`/`S3_SECRET_ACCESS_KEY` (must match), `AUTH_SECRET`, `INGEST_API_KEY`, `APP_URL`, `CRON_SECRET`, and `LLM_KEY_ENCRYPTION_SECRET` (≥32 bytes, e.g. `openssl rand -base64 32`). Keep `BLOB_READ_WRITE_TOKEN` empty for a fully self-hosted deployment. Use URL-safe credentials (letters/digits) — other characters must be percent-encoded in the Compose connection URLs. **Back up the KEK** (see below): it is not stored in the database.

3. **Start:**

   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```

   Startup ordering is automatic: Postgres healthy → MinIO bucket created → `prisma migrate deploy` (idempotent) → app + worker. The worker is an independent process in the same image; it publishes no ports and claims tasks from PostgreSQL. Database files and PDF objects live in the named volumes `postgres_data` and `minio_data`, so they survive restarts and image rebuilds.

4. **Verify:**

   ```bash
   docker compose -f docker-compose.prod.yml ps
   curl -i http://127.0.0.1:3000/api/health          # {"status":"ok",...}, HTTP 200
   docker compose -f docker-compose.prod.yml logs -f app
   ```

   `/api/health` checks environment validation and a live `SELECT 1`; it returns HTTP 503 with generic flags (never credentials) when the app cannot serve requests. It needs no authentication and is what the image's Docker `HEALTHCHECK` uses.

5. **Create the owner:** open `https://<your-host>/bootstrap` through the proxy and create the first account. Because `NODE_ENV=production` makes the session cookie `secure`, use HTTPS from the browser.

6. **Reverse proxy (example nginx):** terminate TLS at the proxy and forward to the loopback-bound app. Raise the body limit above `MAX_PDF_UPLOAD_MB` (default 50):

   ```nginx
   server {
       listen 443 ssl http2;
       server_name research.example.org;
       ssl_certificate     /etc/letsencrypt/live/research.example.org/fullchain.pem;
       ssl_certificate_key /etc/letsencrypt/live/research.example.org/privkey.pem;
       client_max_body_size 60m;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto https;
           proxy_read_timeout 300s;   # digest/chat streams
       }
   }
   ```

   The app itself exposes only `127.0.0.1:3000`; Postgres and MinIO publish no host ports at all. Do not change these defaults unless you have a specific network-isolation reason.

### B. Bare-metal / existing PostgreSQL

Node 24 LTS (`>=24.15.0`) and pnpm 10 (`corepack enable`) are required. Provide the variables in `.env` through your process manager's `EnvironmentFile` — Next.js itself does **not** load the repository-root `.env` (only the root `dotenv-cli` scripts do).

```bash
pnpm install --frozen-lockfile
pnpm --filter @paper-viewer/db prisma:generate
DATABASE_URL=... DIRECT_URL=... \
  pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma
pnpm --filter @paper-viewer/web build
NODE_ENV=production pnpm --filter @paper-viewer/web start     # http://0.0.0.0:3000
```

Put the last command under systemd (or equivalent) with `Restart=on-failure` (the shipped units use `on-failure`), and terminate TLS at a reverse proxy. `S3_ENDPOINT` + `S3_ACCESS_KEY_ID` + `S3_SECRET_ACCESS_KEY` enable the MinIO/S3 backend; leaving them unset disables PDF persistence.

### C. Updates

```bash
git pull
docker compose -f docker-compose.prod.yml up -d --build
```

`prisma migrate deploy` runs on every restart and applies only new migrations; it is safe to re-run. Keep the **same KEK** across upgrades. For bare-metal, repeat the build commands above. Check `/api/health` and the app logs after every update.

### D. Backups and restore

Back up three independent things; a database dump alone is not sufficient. Run these from the repository root so `.env` values are available to the shell:

```bash
set -a; . ./.env; set +a          # load credentials into this shell
mkdir -p backups

# 1. PostgreSQL (logical dump, safe while running)
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "${POSTGRES_DB:-paper_viewer}" -Fc > db-backup.dump

# 2. PDF objects (MinIO bucket) — mount a host directory so the copy persists
docker compose -f docker-compose.prod.yml run --rm -v "$PWD/backups:/backup" \
  --entrypoint /bin/sh minio \
  -c "mc alias set b http://minio:9000 \"$MINIO_ROOT_USER\" \"$MINIO_ROOT_PASSWORD\" && mc mirror b/${S3_BUCKET:-paper-pdfs} /backup/pdfs"

# 3. KEK and AUTH_SECRET: copy the relevant values from .env into an encrypted
#    secret store. Without the KEK, stored LLM API keys cannot be decrypted.
```

Restore: stop the app (`docker compose -f docker-compose.prod.yml stop app`), load `.env` into the shell (`set -a; . ./.env; set +a`), create a fresh database if needed, then

```bash
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_restore -U "$POSTGRES_USER" -d "${POSTGRES_DB:-paper_viewer}" --clean --if-exists < db-backup.dump
docker compose -f docker-compose.prod.yml run --rm -v "$PWD/backups:/backup" \
  --entrypoint /bin/sh minio \
  -c "mc alias set b http://minio:9000 \"$MINIO_ROOT_USER\" \"$MINIO_ROOT_PASSWORD\" && mc mirror /backup/pdfs b/${S3_BUCKET:-paper-pdfs}"
docker compose -f docker-compose.prod.yml up -d app
```

Verify `/api/health`, sign in, and confirm a stored LLM key still resolves (Settings → LLM). Restore the **same** KEK before starting the app, or follow the KEK-loss runbook earlier in this document to re-enter keys. Test restores periodically.

### E. Scheduled tasks without Vercel

The digest is driven by an authenticated request; any host scheduler works. Keep `CRON_SECRET` set, then for example in a host crontab:

```cron
10 * * * 1-5 curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://research.example.org/api/cron/daily-digest >/dev/null
0 0 * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://research.example.org/api/cron/researchers >/dev/null
```

The digest gates itself on each workspace's configured push hour, so an hourly caller is sufficient — multiple calls in the same hour are no-ops. The included GitHub Actions workflow (`digest-trigger.yml`) is an alternative: set repo secret `CRON_SECRET` and variable `APP_URL`. `POST /api/papers/discover` by a signed-in user also runs the pipeline on demand.

### F. Self-hosting notes and limitations

- Snapshot pruning (`/api/cron/pdf-snapshots`) only works with Vercel Blob; with S3/MinIO only it reports `skipped` — uploaded PDFs and per-paper snapshots still persist in the bucket. A Blob-free pruning job is a follow-up recommendation.
- Annotation area images are stored as base64 in PostgreSQL (`Annotation.areaImage`), not in object storage; they are included in the database dump.
- There is no local-filesystem PDF backend in the application; use MinIO/S3. Adding one would require application storage-selection changes and is out of scope here.
- Private/localhost LLM endpoints remain blocked by the centralized SSRF policy; use a public HTTPS provider.
- Secrets are supplied only via environment/secret files, never baked into the image; `.dockerignore` excludes `.env*`. Postgres/MinIO credentials are required Compose variables with no fallback defaults.

### G. Background tasks and activity events

ResearchFlow can run durable asynchronous work with no additional service: a `BackgroundTask` table in the same PostgreSQL database, an independent worker process, and workspace-scoped task/activity APIs. Full architecture, lifecycle, schema and retention notes are in **[BACKGROUND_TASKS.md](BACKGROUND_TASKS.md)**.

- The Compose stack starts the `worker` service automatically (same image, command override, no ports). For bare-metal, run `pnpm tasks:worker` under systemd with the same environment file as the app; it handles SIGTERM/SIGINT gracefully.
- No task handlers are automatically scheduled — the shipped `infrastructure.noop` handler exists for smoke tests, and future features register their own handlers. Creating a task via `POST /api/tasks` with an unregistered type is rejected.
- Monitor with `docker compose -f docker-compose.prod.yml logs -f worker`: JSON lines include `worker_started`, `task_completed`, `task_failed`, `task_retry_scheduled`, `poll_failed`, `heartbeat_failed`, `stale_recovery_failed` and `worker_stopped`. `GET /api/tasks?status=FAILED` shows sanitized errors.
- Crashed workers are recovered automatically: `RUNNING` rows whose lock is older than `TASK_STALE_AFTER_MS` (default 2 min) are requeued. Execution is at-least-once, so handlers must be idempotent.
- Tuning is optional via `TASK_WORKER_CONCURRENCY`, `TASK_POLL_INTERVAL_MS`, `TASK_STALE_AFTER_MS`, `TASK_HEARTBEAT_MS`, `TASK_SHUTDOWN_GRACE_MS` and `TASK_MAX_ATTEMPTS` (documented in `.env.example`). Scale with `docker compose up -d --scale worker=3`.
- Task and activity rows are ordinary PostgreSQL data and are included in the `pg_dump` backup above; no separate backup is needed. Retention is manual (see BACKGROUND_TASKS.md § Operations).

---

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| The digest never runs | `CRON_SECRET` is unset, or research preferences were never saved |
| The digest runs but nothing reaches Feishu | No webhook configured, or today's card was already claimed by an earlier run |
| Feishu card links point at `localhost` | `APP_URL` is unset or still holds the old domain |
| "Failed to get a reply" in chat | The model rejected the request — most often concurrency limits while a digest is running, or an invalid key in Settings → LLM |
| PDFs open from the catalog but not after upload | No Blob store connected, so there is nowhere to persist the bytes |
| Importing a `dl.acm.org` / `ieeexplore.ieee.org` link is refused | Those hosts block automated PDF fetches. Download the PDF and upload the file instead |
| The app reports missing tables or columns after a deploy | Migrations were not applied before the deployment. Run `pnpm db:migrate:deploy` with the production `DIRECT_URL`, then redeploy |
| `pnpm db:migrate:deploy` fails | `DIRECT_URL` is missing or points at the pooled endpoint |
