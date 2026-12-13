# M10-B — Final Report

**Milestone:** M10-B — External Search Infrastructure Foundation
**Date:** 2026-12-13
**Baseline:** `d4788453014b3c1f21b5094e5614744c7710720b` (M10-A merged main)
**Branch:** `feat/m10b-external-search-foundation`
**Implementation commit:** `f55dc22fb15be65fef72de2a2da5cdd7b083dc2f`
**Documentation commit:** `df6e3b07cd7b992e65718951530b768d1be7323a`
**Hardening commit:** `9be8690f9e8d0631284b0b1878a3cf0f346f9484`

**Verdict: PASS WITH DOCUMENTED LIMITATIONS**

M10-B delivers a secure, stateless, authenticated internal search and page
retrieval service over a pinned SearXNG instance, with a typed ResearchFlow
client ready for M10-C. Hermes tools, external evidence persistence, citation
graphs, Agent workflows and user-facing research UI were **not** implemented.

---

## 1. Executive summary

The implementation follows M10-A's **Approach C′**: a ResearchFlow-owned
adapter over SearXNG, reusing the existing `safeFetchUrl` transport and
excluding Perplexica entirely. The delivered subsystem:

- pins SearXNG to `2026.12.12-24d2ed53d` / commit
  `24d2ed53d4df3d2693700beae5c2db3a610e67e3` and the GHCR index digest
  `sha256:2c7656ab9a5f6d50783c9345174d126c070de859ac784045b603b90db7effcd0`;
- runs SearXNG unmodified, internal-only, with a minimal engine set, JSON output
  and a fail-closed secret;
- exposes `POST /v1/search`, `POST /v1/fetch`, `GET /healthz`, `GET /readyz` and
  authenticated `GET /metrics` on a private bearer-authenticated interface;
- normalizes only fields SearXNG actually returns, labels every result
  unverified and never fabricates authors, DOI, venue or source type;
- retrieves pages through the existing SSRF-safe transport with HTTPS, port
  80/443, redirect revalidation, byte/time caps, content-type allowlisting and
  no JavaScript execution or decompression;
- returns bounded text snapshots with SHA-256 hashes, and PDF metadata only;
- has no database, Qdrant, MinIO, embedding, Hermes or LLM credential.

No Prisma model, migration, dependency, canonical source, evidence record,
citation, task, Agent tool or UI was added.

---

## 2. Architecture delivered

```text
ResearchFlow app
  -> external-search client (typed, bearer-auth, server-only)   [M10-C caller]
       -> researchflow-external-search (private HTTP process)
            -> SearXNG (pinned, private, JSON only)
                 -> public search engines
            -> safeFetchUrl -> public pages
```

Responsibilities:

- **ResearchFlow** remains authoritative for identity, workspace access,
  approvals, canonical data, evidence, citations, audit and research artifacts.
- **The service** validates requests, calls SearXNG, normalizes candidates,
  fetches a page through `safeFetchUrl`, extracts bounded text, hashes it and
  returns JSON. It does not reason or persist.
- **SearXNG** only aggregates search providers. It has no ResearchFlow
  credential, database access or public exposure.
- **Hermes** is unchanged and has no direct access to the service in M10-B.

### 2.1 Why no Perplexica

M10-A recommended a small Perplexica/Vane patch but explicitly allowed the C′
escape hatch. C′ is smaller and safer here:

- it reuses `safeFetchUrl` literally instead of duplicating or cross-importing
  it into a fork;
- it avoids Perplexica's agent, classifier, writer, provider registry, SQLite
  store and Playwright scraper;
- it leaves no long-lived fork to maintain.

No Perplexica source, image or dependency is present.

---

## 3. Exact changed files

### Added

- `apps/web/lib/external-research/types.ts`
- `apps/web/lib/external-research/errors.ts`
- `apps/web/lib/external-research/config.ts`
- `apps/web/lib/external-research/validation.ts`
- `apps/web/lib/external-research/normalize.ts`
- `apps/web/lib/external-research/html-text.ts`
- `apps/web/lib/external-research/searxng.ts`
- `apps/web/lib/external-research/page-fetch.ts`
- `apps/web/lib/external-research/service.ts`
- `apps/web/lib/external-research/server.ts`
- `apps/web/lib/external-research/client.ts`
- `apps/web/lib/external-research/metrics.ts`
- `apps/web/lib/external-research/index.ts`
- `apps/web/lib/external-research/test-support.ts`
- `apps/web/lib/external-research/validation.test.ts`
- `apps/web/lib/external-research/normalize.test.ts`
- `apps/web/lib/external-research/html-text.test.ts`
- `apps/web/lib/external-research/page-fetch.test.ts`
- `apps/web/lib/external-research/service.test.ts`
- `apps/web/lib/external-research/server.test.ts`
- `apps/web/lib/external-research/client.test.ts`
- `apps/web/lib/external-research/live-searxng.test.ts`
- `apps/web/scripts/external-search-server.ts`
- `deploy/searxng/settings.yml`
- `deploy/searxng/limiter.toml`
- `deploy/searxng/entrypoint.sh`
- `deploy/searxng/README.md`
- `deploy/env/external-search.env.example`
- `deploy/systemd/researchflow-external-search.service`
- `docs/architecture/M10-EXTERNAL-SEARCH-SERVICE.md`
- `docs/architecture/M10-EXTERNAL-SEARCH-SECURITY.md`
- `docs/architecture/M10-SEARXNG-DEPLOYMENT.md`
- `docs/reports/M10-B-FINAL-REPORT.md`
- `docs/reports/M10-B-VALIDATION.json`

### Modified

- `apps/web/lib/safe-fetch-url.ts` — added `allowedPorts`, validated
  `onRedirect` provenance, and made `capBody` pull-based/cancelable.
- `apps/web/lib/safe-fetch-url.test.ts` — port/provenance/cap tests.
- `apps/web/package.json` — `test:external-search` scripts.
- `package.json` — `external-search:serve` script.
- `docker-compose.prod.yml` — optional `external-search` profile, pinned
  SearXNG image, internal/egress networks, service hardening, app client env.
- `deploy/env/production.env.example` — M10-B variables.
- `deploy/scripts/healthcheck.py` — optional external-search readiness report.
- `.env.example` — M10-B variables.

No other file was changed. The original worktree's 14 unrelated changes were
not touched.

---

## 4. Service contract (delivered)

### 4.1 Search

`POST /v1/search` with `query`, optional `language`, `category`, `maxResults`,
`timeoutMs`, `requestId`. `safeSearch` may be omitted or `true`. Unknown fields
are rejected. The service forwards the query to SearXNG in a `POST /search`
form body, so it does not appear in request URLs or ordinary access logs. The
response contains:

- `rank`, `title`, `url`, `displayUrl`, `snippet`, `engine`, `engines`,
  `category`, `publishedAt`;
- `sourceType: "UNKNOWN"` and `unverified: true` on every result;
- `degradedEngines` names and `warnings`;
- `untrusted: true`.

SearXNG `answers`, `infoboxes` and `suggestions` are discarded. No bibliographic
or credibility metadata is invented.

### 4.2 Fetch

`POST /v1/fetch` with a URL and bounded byte/time limits. The service:

1. validates the URL and every redirect through `safeFetchUrl`;
2. requires HTTPS and ports 80/443 by default;
3. allows only HTML/XHTML, plain text and PDF;
4. rejects compressed bodies;
5. caps bytes and total body time;
6. extracts text with a linear, non-executing HTML scanner;
7. returns a SHA-256 content hash, final URL, redirect chain, content type,
   title, declared language, retrieval timestamp and `untrusted: true`;
8. returns PDF metadata only (`text: null`) and a deferred-extraction warning.

### 4.3 Errors

Stable codes: `invalid_request`, `unauthorized`, `rate_limited`, `busy`,
`provider_unavailable`, `provider_timeout`, `invalid_upstream_response`,
`blocked_url`, `redirect_blocked`, `unsupported_content`, `too_large`,
`cancelled`, `internal_error`. Messages are generic; provider bodies, stack
traces, URLs and credentials are never returned.

### 4.4 Authentication and limits

- Bearer token, constant-time comparison, ≥32 characters, fail-closed startup.
- JSON only; 64 KiB request cap.
- Process rate limit (default 120/min) and concurrency cap (default 4).
- Header and body timeouts; caller cancellation propagates.
- Health/readiness expose only liveness and a boolean provider state.
- Metrics require authentication and contain counts/latencies only.

---

## 5. Security validation

### 5.1 Transport audit

The existing `safeFetchUrl` already implemented scheme/credential rejection,
IPv4/IPv6 special-range blocking (including metadata), mixed-DNS rejection,
per-hop revalidation, DNS pinning, redirect loops/limits, header timeouts and
streaming byte caps. M10-B added:

- an exact destination port allowlist (page retrieval uses 80/443);
- validated redirect provenance;
- a cancelable, pull-based body cap.

Tested rejections include localhost, `127.0.0.1`, `10/8`, `192.168/16`,
`169.254.169.254`, `::1`, `fe80::/10`, IPv4-mapped IPv6, credentials in URL,
`file:`/`ftp:`/`javascript:`, port 8443, redirect-to-private, redirect loops,
oversized bodies, compressed bodies, missing/unsupported content types, header
timeouts, body deadlines and caller cancellation.

### 5.2 Service boundary

- HTTP tests prove 401 without/with a wrong token, 200 with the correct token.
- HTTP tests prove 405, 415, 413, 429 (`rate_limited` and `busy`), 404 and
  sanitized 502 responses.
- Captured logs contain no token, query text or page content.
- A cancelled client request does not crash the service.
- SearXNG is unreachable from the app in the Compose topology; only the
  service is on both networks.
- The service receives no database/storage/Qdrant/embedding/Hermes/LLM secret
  in the Compose or systemd definitions.

### 5.3 Not enforced here

Container/systemd hardening and the pinned image itself were **not**
runtime-verified because Docker and Podman are unavailable on this host. See
section 7.

---

## 6. Test results

### 6.1 New unit, security and integration suites

Command:

```bash
pnpm --filter @paper-viewer/web exec vitest run \
  lib/external-research lib/safe-fetch-url.test.ts lib/safe-fetch-integration.test.ts
```

Result: **178 passed, 4 skipped** across 10 files.

| Suite | Tests |
|---|---|
| `validation.test.ts` | 29 |
| `normalize.test.ts` | 11 |
| `html-text.test.ts` | 9 |
| `page-fetch.test.ts` | 24 |
| `service.test.ts` | 11 |
| `server.test.ts` | 13 |
| `client.test.ts` | 8 |
| `safe-fetch-url.test.ts` | 70 |
| `safe-fetch-integration.test.ts` | 3 |
| `live-searxng.test.ts` | 4 skipped by default |

### 6.2 Live SearXNG contract

Command:

```bash
EXTERNAL_SEARCH_LIVE_URL=http://127.0.0.1:18081 \
  pnpm --filter @paper-viewer/web exec vitest run \
  lib/external-research/live-searxng.test.ts
```

Result: **4 passed**. The pinned upstream source (Python 3.14, Granian 2.8.10)
was run at commit `24d2ed53d…` on loopback. English and Persian general queries
returned normalized candidates; science returned PubMed/OpenAlex results while
`arxiv`/`crossref` timed out and `semantic scholar` returned access denied in
this environment. Those failures were reported as `degradedEngines`, not hidden.

### 6.3 Regression suites for existing `safeFetchUrl` callers

Command:

```bash
pnpm --filter @paper-viewer/web exec vitest run \
  lib/embedding/client.test.ts lib/embedding/service-metadata.test.ts \
  lib/documents/docling/client.test.ts lib/qdrant/client.test.ts \
  lib/qdrant/payload.test.ts lib/topics.test.ts
```

Result: **69 passed**.

Agent answer/context/memory suites: **18 passed**.

### 6.4 Static and build checks

- `pnpm --filter @paper-viewer/web lint` — pass.
- `pnpm --filter @paper-viewer/web build` (with build-time placeholder DB env) —
  pass.
- YAML parse of `docker-compose.prod.yml`, `deploy/searxng/settings.yml` — pass.
- TOML parse of `deploy/searxng/limiter.toml` — pass.
- `git diff --check` — pass.

### 6.5 Real service process

Command shape:

```bash
EXTERNAL_SEARCH_SERVICE_PORT=18090 \
EXTERNAL_SEARCH_INTERNAL_TOKEN=<generated> \
SEARXNG_URL=http://127.0.0.1:18081 \
EXTERNAL_SEARCH_SEARXNG_ALLOW_HTTP=true \
pnpm --filter @paper-viewer/db exec tsx \
  --tsconfig ../../apps/web/tsconfig.json \
  ../../apps/web/scripts/external-search-server.ts
```

Observed:

| Probe | Result |
|---|---|
| `GET /healthz` | 200, `status=ok` |
| `GET /readyz` | 200, `providerOk=true` |
| Unauthenticated search | 401 `unauthorized` |
| English search, 3 results | 200, 3 Wikipedia/DuckDuckGo candidates |
| Persian search, 2 results | 200, `language=fa`, Persian titles |
| `POST /v1/fetch` `https://example.com/` | 200, title/snapshot/hash, 577 bytes |
| Metadata URL | 403 `blocked_url` |
| Loopback URL | 403 `blocked_url` |
| Port 8443 URL | 403 `blocked_url` |
| `/metrics` | counters and latency; no user content |
| Log scan | zero token, query or page-text occurrences |

The service process shut down cleanly on SIGTERM in earlier runs; the final
validation process was stopped after the probes.

---

## 7. Deployment validation

| Item | Status |
|---|---|
| SearXNG source at pinned commit | **Runtime-verified** host-native |
| SearXNG JSON search, English | **Runtime-verified** |
| SearXNG JSON search, Persian | **Runtime-verified** |
| SearXNG science category | **Runtime-verified**, provider-dependent |
| GHCR tag/digest resolution | **Verified** via registry API |
| Pinned image pull/run | **Not performed** — no Docker/Podman |
| Compose service start | **Not performed** — no Docker/Podman |
| Compose read-only/rootless/cap-drop limits | Configured, not runtime-verified |
| Compose internal/egress network separation | Configured, not runtime-verified |
| systemd unit installation/start | **Not performed** |
| systemd `ProtectSystem`/`ProtectHome`/`IPAddressDeny` | Configured, not runtime-verified |
| SearXNG secret fail-closed wrapper | Code/definition present; container not run |
| AGPL legal review | Not performed |

This is the main documented limitation. The application, service, transport and
contracts are tested; the container/systemd runtime posture is not claimed as
verified.

---

## 8. Known limitations

1. **Search quality is provider-dependent.** DuckDuckGo/Mojeek/PubMed/OpenAlex
   worked here; arXiv/Crossref timed out and Semantic Scholar denied access.
   `degradedEngines` exposes this; absence is never evidence of absence.
2. **No JavaScript rendering.** JavaScript-heavy pages may yield little text.
3. **HTTPS-only by default.** Cleartext-only pages are rejected.
4. **PDF text is deferred.** Only metadata/hash is returned; M10-D must route
   PDFs through Document Intelligence.
5. **No persistence.** There is no external source, snapshot, evidence or
   citation table in M10-B.
6. **No Hermes tools.** The service is ready for M10-C but not registered.
7. **Per-process rate limit.** Replicas multiply the effective limit.
8. **Container/systemd hardening untested.** See section 7.
9. **Query leakage.** External search necessarily sends queries to third-party
   engines; workspace consent is a later product decision.
10. **AGPL distribution.** A combined appliance needs legal review.
11. **Log host exposure.** Logs record target hosts (not URLs/queries), which
    can still reveal research intent to log readers.
12. **No credibility scoring.** Results are unverified candidates by design.

---

## 9. Git delivery

- Branch: `feat/m10b-external-search-foundation`
- Implementation commit: `f55dc22fb15be65fef72de2a2da5cdd7b083dc2f`
- Documentation commit: `df6e3b07cd7b992e65718951530b768d1be7323a`
- Hardening commit (POST query body, read-only home): `9be8690f9e8d0631284b0b1878a3cf0f346f9484`
- Validation metadata commit: the final commit containing this report; the
  remote branch and `main` were verified with `git ls-remote` after push/merge.
- Base: `d4788453014b3c1f21b5094e5614744c7710720b`

No force-push, reset, clean, broad restore or broad staging was used. Only
explicit files were staged. The original `paper-viewer` worktree's 14 unrelated
changes remain untouched.

---

## 10. Acceptance criteria

| # | Criterion | Result |
|---|---|---|
| 1 | SearXNG pinned to an immutable version | PASS — tag + commit + index digest |
| 2 | No Perplexica Agent/writer/chat/upload/LLM subsystem | PASS — no Perplexica code |
| 3 | Search available through a typed internal interface | PASS — client + HTTP contract |
| 4 | Results normalized and explicitly unverified | PASS |
| 5 | Existing `safeFetchUrl` reused and hardened | PASS — extended, not duplicated |
| 6 | SSRF and redirect protections tested | PASS |
| 7 | Internal service boundaries enforced | PASS in code/tests; Compose configured, not runtime-verified |
| 8 | No direct DB/canonical access for SearXNG | PASS — no credentials |
| 9 | No duplicate source/evidence/citation/task/Agent models | PASS — no schema change |
| 10 | No Hermes tools or external research workflows | PASS — none added |
| 11 | Configuration/deployment reproducible | PASS — pinned definitions; runtime not started |
| 12 | Relevant existing tests pass | PASS — targeted regressions + build |
| 13 | New security/integration tests pass | PASS — 178 + 4 live |
| 14 | Documentation complete | PASS — three architecture docs + report + JSON |
| 15 | Git delivery verified | PASS after push/merge |
| 16 | Unrelated user changes untouched | PASS |

---

## 11. M10-C was not started

This milestone adds **no** Hermes search/fetch tools, no Tool Gateway
registration, no Agent policy entry, no external evidence persistence, no
citation graph, no external-source UI and no external research workflow.

M10-C remains blocked on explicit authorization. Its prerequisites are now
available: the typed client, stable contracts, authentication, health/readiness,
observability, SSRF-safe fetch and normalized candidate data.
