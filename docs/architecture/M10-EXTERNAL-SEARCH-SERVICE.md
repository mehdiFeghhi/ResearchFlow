# M10-B — External Search Service Architecture

**Status:** implemented infrastructure; no Hermes tools, no evidence persistence
**Date:** 2026-12-13
**Milestone:** M10-B
**Baseline:** `d4788453014b3c1f21b5094e5614744c7710720b` (M10-A merged main)
**SearXNG:** `2026.12.12-24d2ed53d` / commit `24d2ed53d4df3d2693700beae5c2db3a610e67e3`
**Companion documents:** `M10-EXTERNAL-SEARCH-SECURITY.md`, `M10-SEARXNG-DEPLOYMENT.md`, `M10-A-*`

---

## 1. What M10-B delivers

M10-B adds a **stateless, authenticated, internal search and page-retrieval
subsystem**. It discovers public web material and returns bounded, attributable
snapshots. It does not reason, synthesize answers, create evidence, persist
sources, mutate canonical data or expose a user-facing search route.

The subsystem has two runtime parts:

1. **`researchflow-external-search`** — a Node.js process in the ResearchFlow
   codebase. It validates requests, calls SearXNG, normalizes candidates, fetches
   approved pages through ResearchFlow's existing `safeFetchUrl`, extracts
   bounded text, hashes it and returns JSON.
2. **SearXNG** — an unmodified, pinned upstream deployment reachable only from
   the service, never from the browser or the public internet.

ResearchFlow remains authoritative for identity, workspace authorization,
approval policy, canonical sources, evidence, citations, artifacts and audit.
Hermes remains the only Agent loop. M10-C will connect the service to Hermes
through the existing Tool Gateway.

---

## 2. Architecture decision: Approach C′

M10-A recommended **Approach C** (a small patch on pinned Perplexica/Vane) and
explicitly named **Approach C′** as the escape hatch: a ResearchFlow-owned
search adapter over SearXNG with a hardened fetch layer, using Perplexica only
as a reference.

M10-B adopts **C′**, for concrete repository reasons:

- `apps/web/lib/safe-fetch-url.ts` is a mature, heavily tested SSRF-safe
  transport. Reusing it literally is required. Importing it into a Perplexica
  fork would either duplicate it or create an app-to-fork source dependency.
- Perplexica's useful surface is a SearXNG client and HTML extraction idea. Its
  agent, classifier, writer, provider registry, SQLite store and Playwright
  scraper are explicitly excluded by M10-A.
- A minimal ResearchFlow adapter is smaller than a maintained fork and keeps
  the security boundary in one reviewed implementation.
- The service is independently operable as its own process/container while
  sharing the existing image and outbound policy.

No Perplexica source, dependency, image or configuration is introduced.

### 2.1 Responsibility boundaries

| Component | Owns | Must not own |
|---|---|---|
| ResearchFlow app | Identity, workspace auth, approvals, canonical data, evidence, citations, audit | External provider internals |
| Hermes | Agent loop and tool selection | Direct SearXNG/page access; persistence |
| External search service | Request validation, SearXNG call, normalization, bounded page fetch, text snapshot, metrics | Identity, tenancy, persistence, LLM calls, approvals |
| SearXNG | Search-provider fan-out and JSON results | Agent runtime, canonical data, ResearchFlow credentials |
| PostgreSQL / Qdrant / MinIO | Unchanged canonical/derived stores | Any new M10-B table or collection |

The service has **no** database client, Prisma import, Qdrant client, S3 client,
embedding client, Hermes credential or LLM key.

---

## 3. Runtime topology

```text
Browser
  -> ResearchFlow app (unchanged public surface)
       -> [M10-C future] Tool Gateway
            -> external-search client (typed, authenticated)
                 -> researchflow-external-search (private HTTP, bearer auth)
                      -> SearXNG (private, no auth, network-isolated)
                           -> public search engines
                      -> safeFetchUrl -> public pages
```

Network expectations:

- `researchflow-external-search` binds `127.0.0.1` by default, or the container
  address inside a private Compose network.
- In Compose, the app joins `search_api` (internal, no egress) and the service
  joins both `search_api` and `search_egress`. SearXNG joins only
  `search_egress`. The app cannot reach SearXNG directly.
- No service publishes a host port. No service is exposed through a reverse
  proxy.

---

## 4. Implemented files

### 4.1 Service and client

| File | Role |
|---|---|
| `apps/web/lib/external-research/types.ts` | Public contracts and bounded defaults |
| `apps/web/lib/external-research/errors.ts` | Stable error codes, sanitized messages, HTTP status mapping |
| `apps/web/lib/external-research/config.ts` | Fail-closed service/client env resolution and pin metadata |
| `apps/web/lib/external-research/validation.ts` | Strict request parsing; unknown fields rejected |
| `apps/web/lib/external-research/normalize.ts` | SearXNG JSON → candidate contract; no fabrication |
| `apps/web/lib/external-research/html-text.ts` | Linear, non-executing HTML text extraction and charset decoding |
| `apps/web/lib/external-research/searxng.ts` | JSON-only SearXNG transport through `safeFetchUrl` |
| `apps/web/lib/external-research/page-fetch.ts` | Bounded page fetch, content-type policy, snapshot/hash |
| `apps/web/lib/external-research/service.ts` | Transport-agnostic service core, metrics, cancellation |
| `apps/web/lib/external-research/server.ts` | Internal HTTP listener, bearer auth, rate/concurrency limits, logs |
| `apps/web/lib/external-research/client.ts` | ResearchFlow-side typed client for M10-C |
| `apps/web/lib/external-research/metrics.ts` | Process-local counters and latency summaries |
| `apps/web/lib/external-research/index.ts` | Stable internal export surface |
| `apps/web/scripts/external-search-server.ts` | Standalone process entrypoint and graceful shutdown |
| `apps/web/lib/external-research/test-support.ts` | Test-only fixtures (not imported by production) |

### 4.2 Shared outbound transport (extended, not duplicated)

`apps/web/lib/safe-fetch-url.ts` gained three contained capabilities:

1. `allowedPorts` — an optional exact port allowlist for the destination of
   every hop. General web retrieval uses `[80, 443]`; the internal SearXNG call
   does not use the option.
2. `onRedirect` — validated redirect provenance for snapshots. It is called only
   after the destination has passed URL, port and DNS validation.
3. `capBody` is now pull-based. The previous eager pump locked the source stream,
   so a caller could not discard an unwanted response (for example an
   unsupported content type). Behaviour for normal streaming callers is
   unchanged.

No second SSRF implementation exists.

---

## 5. Service contract

All routes are internal JSON. Data routes require
`Authorization: Bearer <EXTERNAL_SEARCH_INTERNAL_TOKEN>`. Errors never contain
upstream bodies, stack traces, credentials or internal URLs.

### 5.1 `GET /healthz`

Unauthenticated liveness for an orchestrator. Returns:

```json
{ "status": "ok", "service": "external-search", "version": "1.0.0", "commit": "unknown" }
```

It performs no dependency call.

### 5.2 `GET /readyz`

Unauthenticated readiness. Calls SearXNG's `/healthz` with a short timeout.

```json
{ "status": "ready", "provider": "searxng", "providerOk": true }
```

`503` with `"status":"degraded"` when the provider is unreachable. No provider
body, URL or error detail is returned.

### 5.3 `POST /v1/search`

Request (only these fields are accepted; any other field is `invalid_request`):

```json
{
  "requestId": "optional-safe-id",
  "query": "retrieval augmented generation",
  "language": "en",
  "category": "general",
  "maxResults": 10,
  "safeSearch": true,
  "timeoutMs": 12000
}
```

Rules:

- `query`: 1–512 characters, no control characters.
- `language`: `auto`, `all`, or a BCP-47-ish tag such as `en`, `fa`, `en-US`.
- `category`: `general`, `science`, `news`.
- `maxResults`: 1..min(service cap, 20). The service cap defaults to 10.
- `safeSearch`: may be omitted or `true`; `false` is rejected.
- `timeoutMs`: 1–60 s, clamped by the service's configured search timeout.

The service sends the query to SearXNG in a `POST /search` form body, not in a
URL. This keeps research queries out of request lines and ordinary access logs.
The service itself never logs query text.

Response:

```json
{
  "requestId": "…",
  "provider": "searxng",
  "language": "en",
  "category": "general",
  "results": [
    {
      "rank": 1,
      "title": "Retrieval-augmented generation - Wikipedia",
      "url": "https://en.wikipedia.org/wiki/Retrieval-augmented_generation",
      "displayUrl": "en.wikipedia.org/wiki/Retrieval-augmented_generation",
      "snippet": "…",
      "engine": "duckduckgo",
      "engines": [],
      "category": "general",
      "publishedAt": null,
      "sourceType": "UNKNOWN",
      "unverified": true
    }
  ],
  "resultCount": 1,
  "degradedEngines": [],
  "searchedAt": "2026-12-13T00:00:00.000Z",
  "untrusted": true,
  "warnings": ["unverified_external_candidates"]
}
```

Normalization guarantees:

- Only fields actually supplied by SearXNG are copied. Missing title, snippet,
  engine, date or category stay `null`/empty.
- `sourceType` is always `UNKNOWN`; the service does **not** infer paper,
  journal, dataset or documentation status from a URL or title.
- Authors, DOI, arXiv ID, journal, credibility and scientific classification
  are never fabricated.
- `answers`, `infoboxes` and `suggestions` are discarded. They are not evidence
  and may be synthesized content.
- Unsafe result URLs (non-HTTP, credentials, malformed) are dropped.
- Results are de-duplicated by normalized URL (fragment removed) and ranked
  sequentially after filtering.
- Upstream engine failures are returned as names only in `degradedEngines`.
  Provider messages are never forwarded.

### 5.4 `POST /v1/fetch`

Request:

```json
{ "url": "https://example.org/article", "maxBytes": 1048576, "timeoutMs": 15000 }
```

Only an authenticated internal ResearchFlow caller can invoke this route. The
service still validates the URL independently; it never trusts the caller's
string. A future M10-C tool will pass a server-selected candidate URL, not a
model-invented one.

Response:

```json
{
  "requestId": "…",
  "provider": "direct",
  "source": {
    "requestedUrl": "https://example.org/article",
    "finalUrl": "https://example.org/article",
    "canonicalUrl": "https://example.org/article",
    "redirects": [],
    "httpStatus": 200,
    "contentType": "text/html; charset=utf-8",
    "title": "Example",
    "language": null,
    "fetchedAt": "2026-12-13T00:00:00.000Z"
  },
  "snapshot": {
    "contentHash": "sha256:…",
    "fetchedAt": "2026-12-13T00:00:00.000Z",
    "text": "…",
    "textFormat": "text/plain",
    "truncated": false,
    "extractor": "basic-html-text-v1",
    "extractorVersion": "1",
    "byteLength": 12345,
    "documentKind": "HTML"
  },
  "untrusted": true,
  "warnings": ["unverified_external_content"]
}
```

Content policy:

- HTTPS is required by default; `EXTERNAL_SEARCH_FETCH_REQUIRE_HTTPS` can be set
  to `false` only by an operator who accepts cleartext retrieval.
- Destinations are limited to ports `80` and `443` by default.
- Accepted media types: `text/html`, `application/xhtml+xml`, `text/plain`,
  `application/pdf`. Everything else is `unsupported_content`.
- Compressed response bodies are rejected (`content-encoding` must be
  `identity` or absent). The service never decompresses attacker content.
- PDFs return **metadata only** (`text: null`, `extractor: "none"`) with a
  `pdf_text_extraction_deferred` warning. ResearchFlow's existing Document
  Intelligence pipeline remains the only PDF text extractor.
- Raw HTML, scripts, binaries and page bytes are never returned.
- `contentHash` is SHA-256 over the extracted text (or over raw bytes for a PDF).
- `truncated` is true only when the text extractor hit its configured character
  cap; a byte-cap violation is an error, not silent truncation.

### 5.5 `GET /metrics`

Requires the bearer credential. Returns bounded, process-local counters and
latency summaries. It contains no query, URL, user, workspace or content data.

### 5.6 Error contract

| Code | HTTP | Meaning |
|---|---|---|
| `invalid_request` | 400 | Malformed/unknown/out-of-range request |
| `unauthorized` | 401 | Missing/wrong internal credential |
| `blocked_url` | 403 | Scheme, credentials, DNS, private/metadata range or port rejected |
| `redirect_blocked` | 403 | Redirect loop/limit/unsafe destination |
| `too_large` | 413 | Declared or streamed body exceeds the cap |
| `unsupported_content` | 415 | Non-JSON request or disallowed page media type/encoding |
| `cancelled` | 408 | Caller cancelled |
| `rate_limited` | 429 | Process rate limit |
| `busy` | 429 | Concurrency cap reached |
| `provider_unavailable` | 502 | SearXNG/network/page failure |
| `invalid_upstream_response` | 502 | Unusable SearXNG/page response |
| `provider_timeout` | 504 | Upstream/body deadline |
| `internal_error` | 500 | Unexpected service failure |

The response body is:

```json
{ "error": { "code": "blocked_url", "message": "The destination is not permitted.", "requestId": "…", "retryable": false } }
```

`detail` is retained server-side only.

---

## 6. Internal authentication and request policy

- Bearer token compared with `crypto.timingSafeEqual`; minimum 32 characters;
  startup fails when missing.
- The token is shared only by the app client and the service. It is never
  returned by an API, logged, or placed in a client bundle.
- JSON request bodies only; unknown fields rejected.
- Request body cap (default 64 KiB), per-process rate limit (default 120/min)
  and concurrency cap (default 4; excess returns `busy`, no unbounded queue).
- Per-operation timeouts for headers and bodies; caller cancellation propagates
  to the outbound request.
- `GET /healthz` and `GET /readyz` are unauthenticated but reveal only liveness
  and a boolean provider readiness.
- The service never executes JavaScript from a page and never interprets page
  text as instructions.

---

## 7. Configuration

Names only; no secret values are committed.

### 7.1 ResearchFlow client

| Variable | Default | Notes |
|---|---|---|
| `EXTERNAL_SEARCH_ENABLED` | `false` | Opt-in; everything else is ignored when false |
| `EXTERNAL_SEARCH_BASE_URL` | — | Internal service URL; required when enabled |
| `EXTERNAL_SEARCH_INTERNAL_TOKEN` | — | ≥32 chars; required when enabled |
| `EXTERNAL_SEARCH_ALLOW_PRIVATE_NETWORK` | `false` | Explicit private-endpoint policy |
| `EXTERNAL_SEARCH_TRUSTED_HOSTS` | — | Exact hostnames; comma-separated |
| `EXTERNAL_SEARCH_CLIENT_TIMEOUT_MS` | `20000` | 1–120 s |
| `EXTERNAL_SEARCH_CLIENT_MAX_RESPONSE_BYTES` | `4194304` | Client response cap |

### 7.2 Service

| Variable | Default | Notes |
|---|---|---|
| `EXTERNAL_SEARCH_SERVICE_HOST` | `127.0.0.1` | Loopback by default |
| `EXTERNAL_SEARCH_SERVICE_PORT` | `8090` | |
| `EXTERNAL_SEARCH_INTERNAL_TOKEN` | — | Required |
| `SEARXNG_URL` | — | Required; internal HTTP or HTTPS |
| `EXTERNAL_SEARCH_SEARXNG_ALLOW_HTTP` | `true` | Explicit cleartext opt-in for the internal provider |
| `SEARXNG_TIMEOUT_MS` | `12000` | Header timeout |
| `SEARXNG_MAX_RESPONSE_BYTES` | `2097152` | JSON response cap |
| `EXTERNAL_SEARCH_SEARCH_TIMEOUT_MS` | `12000` | Search cap |
| `EXTERNAL_SEARCH_FETCH_TIMEOUT_MS` | `15000` | Page cap |
| `EXTERNAL_SEARCH_FETCH_MAX_BYTES` | `1048576` | Page byte cap |
| `EXTERNAL_SEARCH_FETCH_MAX_TEXT_CHARS` | `200000` | Text cap |
| `EXTERNAL_SEARCH_FETCH_REQUIRE_HTTPS` | `true` | Page scheme policy |
| `EXTERNAL_SEARCH_ALLOWED_PORTS` | `80,443` | Page destination ports |
| `EXTERNAL_SEARCH_MAX_RESULTS` | `10` | Service result cap (hard max 20) |
| `EXTERNAL_SEARCH_MAX_REQUEST_BYTES` | `65536` | JSON body cap |
| `EXTERNAL_SEARCH_RATE_LIMIT_PER_MINUTE` | `120` | Process-wide |
| `EXTERNAL_SEARCH_MAX_CONCURRENCY` | `4` | In-flight operations |
| `EXTERNAL_SEARCH_USER_AGENT` | `ResearchFlow-ExternalSearch/1.0` | Single-line |
| `EXTERNAL_SEARCH_READINESS_TIMEOUT_MS` | `3000` | `/readyz` probe |
| `EXTERNAL_SEARCH_LOG_LEVEL` | `INFO` | Canonical logger level |
| `EXTERNAL_SEARCH_SERVICE_VERSION` | `1.0.0` | Health metadata |
| `EXTERNAL_SEARCH_SERVICE_COMMIT` | `unknown` | Deployment-supplied commit |

The service must not receive `DATABASE_URL`, `S3_*`, `QDRANT_*`,
`EMBEDDING_*`, `AGENT_*`, `AUTH_SECRET` or any LLM key. The Compose and systemd
definitions enforce a dedicated environment file for it.

---

## 8. Observability

The service uses the canonical structured logger
(`apps/web/lib/logging/logger.ts`) with category `EXTERNAL_INTEGRATIONS` and
subsystem `INTEGRATIONS`. It emits:

- `INTEGRATION_REQUEST_STARTED` / `INTEGRATION_REQUEST_COMPLETED` for search and
  fetch, with request id, operation, duration, result count, document kind,
  byte length and target **host** (never full URL, query or content);
- `INTEGRATION_REQUEST_FAILED` for failures with the stable code;
- `INTEGRATION_BLOCKED_REQUEST` for policy rejections;
- `INTEGRATION_RATE_LIMITED` for rate/busy responses.

Counters include search/fetch totals, success/failure, result counts, bytes,
provider degradation, timeouts, SSRF rejections, size/type rejections and
readiness. Latency is summarized as count/sum/max per operation.

Operational metrics are not written to user Activity or AuditEvent. M10-C will
decide which external-research events warrant a user-visible audit entry.

---

## 9. Explicit non-goals (not implemented)

- No Hermes tools and no Tool Gateway registration.
- No external source, snapshot, evidence or citation persistence.
- No Prisma schema change or migration.
- No Qdrant/MinIO page storage.
- No user-facing search API or UI.
- No Perplexica agent, classifier, writer, chat, uploads, provider API or
  SQLite store.
- No LLM call, embedding call or model key.
- No JavaScript rendering.
- No PDF text extraction.

---

## 10. M10-C dependencies

M10-C can now:

1. Resolve `resolveExternalSearchClientConfig` and construct the client.
2. Add `research.external_search` / `research.external_fetch` tools with an
   explicit external-egress policy, workspace opt-in and per-run budgets.
3. Map service error codes to bounded `AgentError` codes.
4. Store candidates in `AgentToolCall` output/run events (no canonical table).
5. Add the untrusted-content envelope and prompt-injection instructions.
6. Record audit `AGENT_TOOL_CALLED` with query hash/host, not content.

M10-C must not treat a candidate as evidence. Canonical external sources,
snapshots and evidence remain M10-D.

---

## 11. Test evidence

Commands and results are recorded in `docs/reports/M10-B-FINAL-REPORT.md` and
`docs/reports/M10-B-VALIDATION.json`. In summary:

- 178 unit/security/integration tests pass across the new module and the
  extended outbound transport; 4 opt-in live tests are skipped by default.
- The 4 live tests pass against a real pinned SearXNG instance, including
  English, Persian and science-category queries.
- Existing callers of `safeFetchUrl` (embedding, Qdrant, Docling, agent answer
  logic) pass their regression suites.
- A real service process was started against the pinned SearXNG and exercised
  with authenticated English/Persian search, a real page fetch, three SSRF
  rejections, `/healthz`, `/readyz` and `/metrics`.
