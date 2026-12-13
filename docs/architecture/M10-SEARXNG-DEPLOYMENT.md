# M10-B — SearXNG Deployment

**Status:** deployment definitions added; runtime container execution not
performed on this host
**Date:** 2026-12-13
**Milestone:** M10-B
**License:** SearXNG is AGPL-3.0-or-later

---

## 1. Pinned identity

| Item | Value |
|---|---|
| Upstream | <https://github.com/searxng/searxng> |
| Version tag | `2026.12.12-24d2ed53d` |
| Source commit | `24d2ed53d4df3d2693700beae5c2db3a610e67e3` |
| Commit date | 2026-12-12 |
| Image | `ghcr.io/searxng/searxng:2026.12.12-24d2ed53d` |
| Index digest | `sha256:2c7656ab9a5f6d50783c9345174d126c070de859ac784045b603b90db7effcd0` |
| amd64 manifest | `sha256:3ef88db494711025b27edfc1139f172ac0963b9672d4bd207420d929594146a8` |
| Python (upstream CI) | 3.14 |

The Compose file references the image by **tag and index digest**. The digest is
immutable and platform-independent; the tag is retained for operator
readability.

The tag and digest were resolved from GHCR on 2026-12-13. Docker Hub was not
reachable from the build environment (its token endpoint returned HTTP 403), so
the Docker Hub mirror was not used. GHCR is the pinned registry in the Compose
file.

**The image was not pulled or run in this environment.** Docker and Podman are
not installed. This distinction matters: the image identity is verified, but the
container's runtime hardening is configured and not runtime-tested here.

---

## 2. Deployment topology

### 2.1 Compose (preferred when a container runtime is available)

The services are behind the optional `external-search` profile in
`docker-compose.prod.yml`. They do not start in a normal deployment.

```bash
# .env (never commit it)
EXTERNAL_SEARCH_ENABLED=true
EXTERNAL_SEARCH_INTERNAL_TOKEN=$(openssl rand -hex 32)
SEARXNG_SECRET=$(openssl rand -hex 32)
SEARXNG_CONTACT_URL=https://researchflow.example.org/contact
SEARXNG_URL=http://searxng:8080
EXTERNAL_SEARCH_SEARXNG_ALLOW_HTTP=true

docker compose -f docker-compose.prod.yml --profile external-search up -d
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f external-search searxng
```

Networks:

| Network | Members | Egress |
|---|---|---|
| `default` | app, worker, PostgreSQL, MinIO, Qdrant, embedding | normal |
| `search_api` (`internal: true`) | app, external-search | none |
| `search_egress` | external-search, searxng | public internet |

The app cannot resolve or reach `searxng`. Only `external-search` is on both
search networks.

Published ports:

- `app`: `127.0.0.1:3000` (unchanged)
- `searxng`: **none**
- `external-search`: **none**

### 2.2 Host-native service (when SearXNG is provisioned separately)

`deploy/systemd/researchflow-external-search.service` runs the Node service as a
dedicated unprivileged user with `ProtectSystem=strict`, `ProtectHome`,
`PrivateTmp`, `RestrictNamespaces`, `RestrictAddressFamilies`, cgroup limits and
link-local/metadata `IPAddressDeny`.

It reads `deploy/env/external-search.env.example` installed as
`/var/lib/researchflow/config/external-search.env` (mode 0600). It must not read
`production.env`; that file contains database and provider secrets the service
does not need.

SearXNG itself is not started by this unit. Options:

- run the pinned image with the Compose definition (recommended); or
- install upstream SearXNG from the pinned commit using the official
  installation documentation, bind it to loopback/private only, and point
  `SEARXNG_URL` at it.

A host-native SearXNG installation is an operator responsibility and is not
automated by this repository.

---

## 3. Configuration

### 3.1 `deploy/searxng/settings.yml`

- `use_default_settings.engines.keep_only`: `duckduckgo`, `mojeek`, `wikipedia`,
  `arxiv`, `crossref`, `pubmed`, `semantic scholar`, `openalex`.
- `search.formats: [html, json]` — JSON is required by the adapter; HTML is
  retained only because SearXNG expects a UI format.
- `search.safe_search: 1`, empty autocomplete/favicon resolvers.
- `server.limiter: false`, `public_instance: false`, `image_proxy: false`.
- `server.secret_key` is a placeholder; `SEARXNG_SECRET` is authoritative.
- `general.contact_url` is supplied by `SEARXNG_CONTACT_URL`. Wikipedia refuses
  to load without it; other engines still load.
- Per-engine timeout 8 s, so one slow provider cannot consume the whole request
  budget.

Engine categories are SearXNG's own. The adapter exposes only `general`,
`science` and `news` request categories. Academic coverage is **not** claimed:
`arxiv`, `crossref`, `pubmed`, `semantic scholar` and `openalex` are separate
providers with independent availability.

### 3.2 `deploy/searxng/limiter.toml`

Upstream limiter schema, kept for completeness. The limiter is disabled because:

- the instance is private;
- the limiter expects Valkey and trusted-proxy headers for meaningful client
  identity;
- the internal service enforces its own request/auth limits.

An operator who exposes SearXNG to more than the internal service should enable
a limiter and a reverse proxy, and should not rely on this file alone.

### 3.3 `deploy/searxng/entrypoint.sh`

Fail-closed wrapper:

1. `SEARXNG_SECRET` must be non-empty and at least 32 characters.
2. It delegates to `/usr/local/searxng/entrypoint.sh` unchanged.

This prevents the pinned image's shipped `ultrasecretkey` from being used in the
Compose path.

### 3.4 Required environment

| Variable | Required | Purpose |
|---|---|---|
| `SEARXNG_SECRET` | yes | Cookie/CSRF signing; ≥32 chars |
| `SEARXNG_CONTACT_URL` | for Wikipedia | Operator contact URL |
| `SEARXNG_BIND_ADDRESS` | container: `0.0.0.0` | Interface inside the private network |
| `SEARXNG_PORT` | container: `8080` | |
| `SEARXNG_SETTINGS_PATH` | container: `/etc/searxng/settings.yml` | |
| `SEARXNG_LIMITER` | `false` | Private instance |
| `SEARXNG_PUBLIC_INSTANCE` | `false` | |
| `SEARXNG_IMAGE_PROXY` | `false` | |
| `SEARXNG_METHOD` | `GET` | SearXNG's browser form method; the internal adapter uses `POST /search` regardless, so query text stays out of request lines |
| `SEARXNG_URL` | service | Internal SearXNG base URL |
| `EXTERNAL_SEARCH_SEARXNG_ALLOW_HTTP` | `true` for internal HTTP | Explicit cleartext opt-in |

No secret is committed; `deploy/searxng/settings.yml` contains only a
placeholder that the environment overrides.

---

## 4. Container hardening in the Compose definition

| Control | Setting |
|---|---|
| User | `977:977` (upstream image user) |
| Root filesystem | `read_only: true` |
| Writable paths | `tmpfs` for `/tmp` and `/var/cache/searxng` |
| Capabilities | `cap_drop: [ALL]` |
| Privilege escalation | `security_opt: no-new-privileges:true` |
| Published ports | none |
| Health check | Python `urllib` against `127.0.0.1:8080/healthz` |
| Memory / CPU / PID | `512m`, `1.0` CPU, `pids_limit: 256` |
| Logs | `json-file`, 20 MB × 5 |
| Restart | `unless-stopped` |

For `external-search`:

| Control | Setting |
|---|---|
| User | image default `nextjs` (UID 1001) |
| Root filesystem | `read_only: true` with `/tmp` tmpfs |
| Capabilities | `cap_drop: [ALL]` |
| Privilege escalation | `no-new-privileges:true` |
| Published ports | none |
| Memory / CPU / PID | `512m`, `1.0` CPU, `pids_limit: 256` |
| Environment | dedicated list; no database/storage/Qdrant/embedding/Hermes/LLM secret |
| Stop grace | 15 s |
| Health check | Node `fetch` against `127.0.0.1:8090/healthz` |

These are configured, not runtime-verified in this environment.

---

## 5. Health and operations

```bash
# SearXNG liveness (inside its network)
docker compose -f docker-compose.prod.yml exec searxng \
  python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8080/healthz', timeout=3).status)"

# Service liveness/readiness/metrics
curl -fsS http://127.0.0.1:8090/healthz
curl -fsS http://127.0.0.1:8090/readyz
curl -fsS -H "Authorization: Bearer $EXTERNAL_SEARCH_INTERNAL_TOKEN" \
  http://127.0.0.1:8090/metrics

# Deployment-wide probe (reports external search as optional)
python3 deploy/scripts/healthcheck.py --env-file /var/lib/researchflow/config/production.env
```

`deploy/scripts/healthcheck.py` reports `external-search` only when
`EXTERNAL_SEARCH_ENABLED=true`. It is non-required because M10-B is
infrastructure only; M10-C makes it a product dependency.

---

## 6. Upgrade procedure

1. Pick a new upstream commit/tag.
2. Read the upstream changelog and security advisories.
3. Resolve both the GHCR tag and its index digest.
4. Update `deploy/searxng/settings.yml` header, this document, the Compose image
   reference and `apps/web/lib/external-research/config.ts` pin constants.
5. Re-run the contract/security suites and the live SearXNG test against the new
   instance.
6. Deploy to a canary, compare `degradedEngines` and latency, then roll out.
7. Roll back by digest, not by tag.

Do not use `latest`, `master` or an unpinned build. Do not clone a mutable
branch at container build time.

---

## 7. License and distribution

- SearXNG is **AGPL-3.0-or-later**.
- This repository does not copy SearXNG source; it runs the unmodified upstream
  image and supplies configuration.
- The upstream image carries its own `LICENSE` and notices. Preserve them.
- SearXNG's HTML UI is not exposed or proxied, but the program is still running
  as a separate service.
- If ResearchFlow is distributed as a combined appliance that includes the
  SearXNG image, AGPL-3.0 distribution obligations should be reviewed by counsel
  before distribution. This document does not provide a legal conclusion.
- Record the exact version, commit and digest in every release artifact (see
  `docs/reports/M10-B-VALIDATION.json`).

---

## 8. Validation performed for this milestone

| Check | Result |
|---|---|
| Pinned commit exists and matches the tag date | Verified via GitHub API |
| GHCR tag resolves and index digest is recorded | Verified via GHCR registry API |
| Upstream source runs at the pinned commit | Verified host-native with Python 3.14 + Granian |
| JSON search contract | Verified with real DuckDuckGo results |
| Persian query | Verified with `language=fa` |
| Science category | Verified with `pubmed` and `openalex`; `arxiv`/`crossref` timed out and `semantic scholar` returned access denied in this environment |
| `/healthz` | Verified |
| Pinned image pull/run | **Not performed** (no Docker/Podman) |
| Compose read-only/rootless/resource limits | Configured, not runtime-verified |
| systemd hardening | Configured, not runtime-verified |
| AGPL legal review | Not performed |

Engine availability is network- and provider-dependent. A successful local run
is not a guarantee that every engine will remain reachable in production.

---

## 9. Troubleshooting

| Symptom | Likely cause | Action |
|---|---|---|
| `SEARXNG_SECRET is required` / weak secret | Missing/short secret | Generate with `openssl rand -hex 32`; restart |
| `/readyz` degraded | SearXNG not up, wrong `SEARXNG_URL`, or network isolation error | Check SearXNG `/healthz`; check `search_egress` membership |
| Search returns 0 results with `degradedEngines` | Engines throttled/blocked | Inspect provider names; consider a different engine set or a paid provider |
| Wikipedia missing | `SEARXNG_CONTACT_URL` unset | Set a real operator contact URL and restart |
| `blocked_url` on a page that should work | HTTP-only URL, non-80/443 port, or private DNS | Use HTTPS on 80/443; do not weaken the policy casually |
| `unsupported_content` | PDF/JSON/binary or compressed body | PDFs are metadata-only in M10-B; other types are intentionally rejected |
| `busy` | Concurrency cap | Reduce Agent fan-out or raise `EXTERNAL_SEARCH_MAX_CONCURRENCY` after measuring |
| `rate_limited` | Per-process window | Reduce request rate or add a shared limiter |
