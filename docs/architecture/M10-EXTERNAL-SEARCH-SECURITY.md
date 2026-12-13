# M10-B — External Search Security

**Status:** implemented controls with documented residual risk
**Date:** 2026-12-13
**Milestone:** M10-B
**Scope:** the internal external-search service, its SearXNG dependency, the
ResearchFlow client, and the shared `safeFetchUrl` transport.

This document describes what the implementation actually enforces. A setting in
a deployment file is not proof of enforcement; runtime validation is reported
separately in `M10-B-FINAL-REPORT.md` and `M10-B-VALIDATION.json`.

---

## 1. Assets and trust boundaries

| Asset | Where it lives | Who may read it |
|---|---|---|
| ResearchFlow canonical data | PostgreSQL | app/worker only |
| Private PDF bytes | MinIO | app/worker only |
| Derived vectors | Qdrant | app/worker only |
| Workspace LLM/embedding keys | encrypted DB envelopes | app/worker only |
| Hermes sandbox credential | app/worker/Hermes | app/worker/Hermes |
| External-search bearer token | app + service env | app and service only |
| SearXNG secret | SearXNG env | SearXNG only |
| Search queries / page text | transient in service memory | service only |

Trust boundaries:

1. **Browser → ResearchFlow app.** Unchanged; the service has no public route.
2. **ResearchFlow app → external-search service.** Authenticated private HTTP.
3. **Service → SearXNG.** Private network; SearXNG has no auth and is not
   reachable by the app or a browser.
4. **Service → public internet.** SSRF-policed through `safeFetchUrl`.
5. **External content → Agent.** Not crossed in M10-B. M10-C adds the untrusted
   content envelope.

`EXTERNAL_SEARCH_INTERNAL_TOKEN` is shared only across boundary 2.
`SEARXNG_SECRET` never leaves SearXNG.

---

## 2. Threat model and controls

### 2.1 SSRF and destination policy

The service delegates destination policy to `apps/web/lib/safe-fetch-url.ts`
and does not implement a parallel transport.

| Threat | Control | Where |
|---|---|---|
| `localhost` aliases | Exact-name rejection, including `.localhost` | `validateOutboundUrl` |
| Loopback/private IPv4 | CIDR blocklist (`0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16`, `172.16/12`, `192.168/16`, …) | `BLOCKED_V4` |
| Private/link-local IPv6 | CIDR blocklist (`::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`, …) | `BLOCKED_V6` |
| IPv4-mapped/NAT64 IPv6 | Embedded IPv4 reclassified; mapping never bypasses the policy | `classifyIpAddress` |
| Cloud metadata | `169.254.0.0/16` always blocked, even for a trusted private host | `ALWAYS_BLOCKED_V4` |
| Mixed public/private DNS | A hostname is rejected if **any** resolved address is blocked | `resolveValidatedAddresses` |
| DNS rebinding | Every hop re-resolves and re-validates; the socket is pinned to the validated IP; the hostname is kept only for SNI/Host | `PinnedHttpsAgent` / `PinnedHttpAgent` |
| Redirect-based SSRF | Every hop revalidates; unsafe redirects fail before a request | `safeFetchUrl` loop |
| Redirect loops | Visited-set detection | `safeFetchUrl` loop |
| Redirect limits | Default 3; page fetches use 3 | `maxRedirects` |
| Credentials in URL | Rejected | `validateOutboundUrl` |
| Non-HTTP schemes | `file:`, `ftp:`, `data:`, `javascript:` rejected | `validateOutboundUrl` |
| Non-standard ports | Page retrieval sets `allowedPorts: [80, 443]`; rejection happens before DNS/connect | `resolveTarget` (M10-B addition) |
| Oversized response | Streaming byte cap; a cap violation errors the body | `maxResponseBytes` + `capBody` |
| Slow headers | Per-hop header timeout | `safeFetchUrl` |
| Slow body | Service-level body deadline | `searxng.ts`, `page-fetch.ts` |
| Compressed bombs | `accept-encoding: identity`; any non-identity `content-encoding` is rejected | `searxng.ts`, `page-fetch.ts` |
| Unsupported content | Explicit media-type allowlist | `page-fetch.ts` |
| Malformed content | Bounded scanners; invalid JSON/HTML never becomes instructions | `normalize.ts`, `html-text.ts` |
| Cancellation | Caller signal propagates to the outbound request and body | service + server |

Important nuance: `safeFetchUrl` pins the TCP connection to a validated IP but
still sends the original `Host` header. A hostile resolver cannot redirect the
connection after validation. TLS certificate identity is checked against the
hostname, not the IP.

### 2.2 Service authentication and abuse limits

| Control | Implementation |
|---|---|
| Internal authentication | `Authorization: Bearer` with `timingSafeEqual`; ≥32 characters; startup fails closed |
| Request authorization | No user identity in M10-B; only the authenticated ResearchFlow client may call data routes |
| Request size | Default 64 KiB JSON cap; `Content-Length` and streamed bytes both checked |
| Response size | SearXNG JSON cap 2 MiB; page cap 1 MiB (max 2 MiB) |
| Rate limiting | Process-wide sliding window, default 120/min, returns `rate_limited` |
| Concurrency | Default 4 in-flight; excess returns `busy` immediately |
| Timeouts | Header and body deadlines per operation |
| Error sanitization | Stable codes and generic messages only; `detail` is server-side |
| Structured logging | Canonical logger; no query, page text, token or upstream body |
| Graceful shutdown | SIGTERM/SIGINT stop accepting and drain; force-close only in tests |

Per-process rate limiting is not a distributed quota. With multiple service
replicas, the effective limit multiplies. M10-C's Agent budgets and the
deployment's provider quota remain the end-to-end controls.

### 2.3 Secret handling

- No hardcoded credential in source or settings.
- `SEARXNG_SECRET` is required by the container entrypoint and must be ≥32
  characters. SearXNG's shipped default is never accepted in the Compose path.
- `EXTERNAL_SEARCH_INTERNAL_TOKEN` is required by the service; the client
  refuses to enable without it.
- The service environment is a dedicated file; it does not inherit
  `DATABASE_URL`, `S3_*`, `QDRANT_*`, `EMBEDDING_*`, `AGENT_*`, `AUTH_SECRET` or
  provider keys.
- The logger redacts keys matching token/secret/authorization/cookie/content
  patterns. Tests assert the token, query and page text never appear in captured
  log records.
- URLs with embedded credentials are rejected before a request.
- Redirects are rejected for the authenticated client call, so the bearer token
  cannot be forwarded to a second origin.

### 2.4 Untrusted external content

All search results and page snapshots are labelled:

- `untrusted: true`
- `unverified: true` on every candidate
- `sourceType: "UNKNOWN"`
- `warnings` includes `unverified_external_candidates` or
  `unverified_external_content`

The service:

- does not execute page JavaScript;
- strips scripts, styles, iframes, SVG and embedded objects from extracted text;
- never returns raw HTML or binaries;
- never interprets page text as a system/tool instruction;
- never invokes ResearchFlow tools, writes to a database, creates evidence or
  triggers approvals.

Prompt-injection defense at the model boundary (delimiters, instruction
hierarchy, refusal rules) belongs to M10-C and is not claimed here.

### 2.5 Cross-tenant and canonical-data isolation

- The service has no user/workspace identity and no database access, so it
  cannot leak canonical rows.
- It is stateless; no query or page content is persisted.
- The client is server-only and is not exposed to the browser.
- M10-C must still enforce workspace authorization before calling the client.
  M10-B does not grant a model direct access to the service.

---

## 3. SearXNG-specific findings from M10-A, re-checked

M10-A flagged Perplexica endpoints such as `/api/config`, `/api/chats`,
`/api/providers`, `/api/uploads` and a Playwright `--no-sandbox` scraper. M10-B
does **not** deploy Perplexica. Therefore:

- none of those routes exist;
- there is no chat store, upload path, provider registry or LLM key;
- there is no browser/scraper process;
- SearXNG's own HTML UI and `/config` route exist but are unreachable: the
  service calls only `POST /search` (JSON format, query in the form body) and
  `GET /healthz`, and no host port is published. Network isolation is the
  control; the service does not proxy or expose SearXNG routes.

SearXNG has no authentication. The deployment compensates with:

- no published port;
- a dedicated egress-only network for SearXNG;
- an internal-only network between the app and the service;
- the service's bearer authentication and request limits.

This is a network boundary, not application authentication on SearXNG. It is
documented as such.

---

## 4. What is enforced vs what is only configured

| Property | Status |
|---|---|
| SSRF scheme/host/DNS/redirect/size/time policy | Enforced in code and covered by tests |
| Port allowlist for page retrieval | Enforced in code and covered by tests |
| Internal bearer authentication | Enforced in code and covered by HTTP tests |
| Request/response caps, rate and concurrency limits | Enforced in code and covered by tests |
| No DB/storage/Qdrant/LLM credential in service config | Enforced by the dedicated config resolver and deployment files |
| Container read-only rootfs, `cap_drop`, `no-new-privileges`, resource limits | Configured in Compose; **not runtime-verified here** because Docker/Podman is unavailable on this host |
| systemd hardening (`ProtectSystem`, `ProtectHome`, `IPAddressDeny`, cgroup limits) | Configured in the unit; **not runtime-verified here** because the host-native unit was not installed/started |
| Pinned SearXNG image digest | Resolved from GHCR and recorded; the **image itself was not pulled/run** here |
| Pinned SearXNG source behavior | Verified by running the upstream source at the pinned commit |
| Engine availability/quality | Observed in this environment; provider-dependent, not guaranteed |

---

## 5. Residual risks

1. **SearXNG unreliability.** Public engines throttle, captcha or change markup.
   A partial result set is returned with `degradedEngines`; the Agent must not
   treat absence as evidence of absence.
2. **Query leakage to third parties.** Any external search sends the query to
   search engines. Workspace consent and query minimization are M10-C/M10-F
   product decisions.
3. **No JavaScript rendering.** Many modern pages return little static text.
   M10-B does not add a browser; a hardened renderer is a later decision.
4. **HTTPS-only pages.** By default, cleartext-only pages cannot be fetched.
   This is intentional; an operator can relax it, but should not.
5. **PDF text is deferred.** Only metadata/hash is returned. M10-D must route
   PDFs through the existing Document Intelligence pipeline with its own limits.
6. **Per-process limits.** Distributed deployments need a shared limiter or
   per-workspace budgets (M10-C).
7. **Log host exposure.** Operational logs record the target host, not the full
   URL or query. A host can still reveal research intent to someone with log
   access; log access must be restricted like any other research metadata.
8. **No content reputation.** A syntactically valid page may be malicious,
   low-quality or AI-generated. The service labels it unverified; it does not
   score credibility.
9. **AGPL distribution.** Running an unmodified SearXNG over HTTP is the
   deployment model; distribution obligations for a combined appliance need
   legal review.

---

## 6. Security test coverage

`apps/web/lib/external-research/page-fetch.test.ts` and
`apps/web/lib/safe-fetch-url.test.ts` cover:

- localhost, private IPv4/IPv6, link-local, metadata and mapped addresses;
- mixed/private DNS answers and DNS rebinding on redirect;
- redirect to a private address, redirect loops and limits;
- credentials in URL, unsupported schemes and non-standard ports;
- oversized bodies, compressed bodies, unsupported media types and missing
  content type;
- header and body timeouts, caller cancellation;
- no raw script/style/iframe content in extracted text;
- no secret/query/page content in captured logs;
- authentication failure, request-size cap, content-type rejection, rate limit,
  concurrency cap, error sanitization and readiness failure.

The exact pass counts are in the validation record.

---

## 7. Hardening checklist for M10-C/M10-F

- [ ] Enforce workspace opt-in and per-run query/fetch budgets in the Tool
      Gateway.
- [ ] Add the untrusted-content envelope and prompt-injection instructions to
      the Agent context.
- [ ] Decide whether queries may be logged as hashes, and for how long.
- [ ] Add a shared/distributed rate limiter if the service is replicated.
- [ ] Runtime-verify the Compose read-only/rootless posture and systemd
      `IPAddressDeny` on the production host.
- [ ] Runtime-verify the pinned image digest (not just the tag).
- [ ] Add a live SSRF/prompt-injection corpus to the M10-E evaluation.
- [ ] Obtain legal review before distributing a combined SearXNG appliance.
