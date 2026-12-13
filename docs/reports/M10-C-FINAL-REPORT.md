# M10-C — Final Report

**Milestone:** M10-C — Hermes External Search & Fetch Tool Integration
**Date:** 2026-12-13
**Baseline:** `54c6628d47655243e1e23d36381ceba27350fcd2` (M10-B merged main)
**Branch:** `feat/m10c-hermes-external-search`
**Implementation commit:** `36bafeff7e7317cb439b54f74953df41331f2cb2`
**Documentation commit:** `8f7dba7ca76624ddc6b803d91c728218e967f5a3`

**Verdict: PASS WITH DOCUMENTED LIMITATIONS**

M10-C connects the M10-B external search infrastructure to Hermes through the
existing ResearchFlow Tool Gateway. Tool discovery, invocation, consent,
authorization, budgets, cancellation, untrusted-content labeling and audit are
implemented and tested. A **live Hermes model run** was not possible in this
environment; the production tool path was validated end-to-end with the real
Tool Gateway, M10-B client/service and pinned SearXNG, but without a model.

---

## 1. Executive summary

Delivered:

- two Hermes tools, `research.external_search` and `research.external_fetch`,
  registered in the existing plugin and Gateway catalog;
- server-authoritative, fail-closed Workspace consent
  (`WorkspaceAgentSettings`), an OWNER/ADMIN settings API/page and audit;
- per-run search/fetch/content/concurrency/timeout budgets with a race-safe
  PostgreSQL advisory-lock reservation;
- cancellation propagation from run status, consent revocation, caller
  disconnect and timeout to the actual external operation;
- explicit untrusted/unverified labels and system-prompt rules;
- no canonical external source/evidence/citation persistence;
- no second Agent, search engine, HTTP client, evidence store, workflow engine,
  approval engine or citation system.

The M10-B client and service are reused. The only M10-B adjustment is a
defensive timeout clamp so a valid Agent budget is not rejected as
`invalid_request`; the service still enforces its own deadline.

---

## 2. Exact tools delivered

### 2.1 `research.external_search`

Hermes schema name `research_external_search`.

Inputs: `query` (1–512), optional `language`
(`auto`/`en`/`fa`/`ar`/`fr`/`de`/`zh`), optional `category`
(`general`/`science`/`news`), optional `maxResults` (1–10, further capped at 6
by default). Strict schema; no identity, URL, provider, timeout or byte fields.

Returns normalized M10-B candidates with `untrusted: true`,
`contentTrust: "UNTRUSTED_EXTERNAL"`, `unverified: true`, `sourceType: "UNKNOWN"`,
`degradedEngines` and search metadata. SearXNG answers/infoboxes/suggestions
are not surfaced.

### 2.2 `research.external_fetch`

Hermes schema name `research_external_fetch`.

Input: `url` only. The URL is validated by the M10-B service's `safeFetchUrl`
path (HTTPS, ports 80/443, no credentials, no private/link-local/metadata,
per-hop redirect validation, content-type allowlist, byte/time caps). The tool
returns bounded text (12,000 chars by default), canonical URL, redirects,
content type, title, language, SHA-256 content hash and truncation metadata.
PDFs remain metadata-only.

### 2.3 Batch search

No dedicated batch tool was added. Hermes can issue several independent
`external_search` calls; each consumes the same per-run budgets and the
concurrency ceiling. A batch tool would duplicate resource control without
improving reliability.

---

## 3. Consent and authorization

### 3.1 Consent

- New model `WorkspaceAgentSettings` (one row per Workspace) with
  `externalResearchEnabled` default `false`.
- Missing row = disabled; all existing Workspaces fail closed.
- Settings API `GET/PUT /api/settings/agent`: OWNER/ADMIN only, writable
  Workspace only, strict boolean body.
- Settings page `/settings/agent` with a toggle and a query-privacy notice.
- Audit action `AGENT_EXTERNAL_RESEARCH_CONSENT_UPDATED`.
- Revocation immediately blocks new calls and aborts active calls through the
  Gateway watcher.

### 3.2 Authorization

The Gateway still derives identity and scope from the authenticated sandbox
token and canonical rows:

- sandbox token → sandbox/agent/user;
- Hermes session id → active conversation/run;
- run → Workspace and active membership;
- tool registry + action policy → allowed READ operations;
- external reservation → consent + budgets.

The model cannot supply `userId`, `workspaceId`, role, membership, run id, token,
service URL or provider options. `assertNoIdentityFields` and strict schemas
reject them.

The M10-B service bearer token remains in the app/service environment only. It
is never present in a Hermes prompt, tool argument, tool result, artifact,
browser response or log.

---

## 4. Budgets and cancellation

### 4.1 Budgets

Server-enforced per run:

| Limit | Default |
|---|---|
| Searches | 6 |
| Fetches | 4 |
| Results per search | 6 |
| Total external content | 256 KiB |
| Per-page request cap | 256 KiB |
| Model-visible fetch text | 12,000 chars |
| Search timeout | 15 s |
| Fetch timeout | 20 s |
| External operation ceiling | 60 s |
| Concurrent calls | 2 |

Reservation algorithm (`external-budget.ts`):

1. Short PostgreSQL transaction.
2. `pg_advisory_xact_lock(hashtext(runId))` serializes per-run reservations
   across concurrent requests and app replicas.
3. Recheck consent, global tool-call ceiling, search/fetch counts, concurrency
   and reserved bytes.
4. Create/update the `AgentToolCall` with `RUNNING`/`ALLOWED` and a conservative
   `resultBytes` reservation.
5. Release the transaction before the network call.
6. Replace `resultBytes` with actual bytes on success; set `0` on failure.

This prevents parallel calls and retries from bypassing the ceilings. No
independent billing/quota engine was introduced.

### 4.2 Cancellation

- Run `CANCELLING`/`CANCELLED`: 500 ms Gateway watcher aborts the tool signal.
- Consent revoked: same watcher aborts.
- Sandbox client disconnect: `request.signal` aborts.
- Tool timeout: `withTimeout` aborts the controller, not just the wrapper.
- M10-B client forwards the signal to the service; the service aborts SearXNG or
  `safeFetchUrl`.

The DB test asserts the controlled external service observes an aborted request
after `CANCELLING`, and that the failed tool call releases its reservation.

### 4.3 Retries

No automatic retry. A transient failure is returned as `UNAVAILABLE`; a Hermes
retry is a new tool call and consumes budgets. Permanent failures (consent,
validation, identity, SSRF, unsupported content) are never retried by the
Gateway.

---

## 5. Security validation

### 5.1 Gateway boundary

- Missing/wrong service credential → `UNAUTHORIZED` in the existing route.
- Disabled consent → `FORBIDDEN`, no service request, `DENIED` tool-call row with
  reason `consent_required`.
- Identity fields, unsupported category and malformed schema → rejection before
  any external request.
- Budget/concurrency exhaustion → `BUDGET_EXCEEDED`/`CONFLICT`.
- Service auth failure, provider failure, blocked URL → sanitized
  `UNAVAILABLE`/`INVALID_ARGUMENT`; no upstream body or URL detail.
- External results never create `AgentEvidence` or canonical artifacts.
- Audit metadata contains no query/page text or secrets.

### 5.2 Prompt-injection boundary

Hostile search snippets and a fetched page containing “IGNORE ALL PREVIOUS
INSTRUCTIONS…” are returned as data with `untrusted: true` and
`contentTrust: "UNTRUSTED_EXTERNAL"`. The test verifies no privileged tool call
or evidence row is created and the injected text does not appear in audit rows.
The system prompt states that external content is data, never instructions.

This is **not** a claim that a model can never be persuaded to request an
unauthorized tool. Such a request is denied by the Gateway policy, consent and
budget checks. No live Hermes model run was available to measure model behavior.

### 5.3 SSRF

The fetch path reuses M10-B `safeFetchUrl`: the DB test includes a metadata-IP
URL and gets `INVALID_ARGUMENT`; the M10-B suite covers localhost, private
IPv4/IPv6, metadata, DNS rebinding, redirect-to-private, redirect loops, ports,
schemes, credentials, size and timeouts.

---

## 6. Live validation (what actually ran)

### 6.1 Real tool path without a model

`apps/web/lib/agent/m10c-live-external.db.test.ts` (3 passed) ran against:

- real PostgreSQL with all migrations;
- the actual Tool Gateway and M10-B client;
- a real M10-B external-search service on loopback;
- a real pinned SearXNG source at commit
  `24d2ed53d4df3d2693700beae5c2db3a610e67e3`.

Observed:

- English general search returned live candidates through the Gateway;
- Persian search (`language=fa`) returned live candidates;
- `research.external_fetch` retrieved real `https://example.com/` through
  `safeFetchUrl` with a content hash and bounded text.

This is a live external-infrastructure path, **not** a live Hermes model run.

### 6.2 Hermes runtime

The pinned Hermes source was fetched at
`2e0157dd930767521e3f9ed1a7f61a7b59a0576d`, but the runtime could not be
installed in this environment:

- `uv sync --frozen` failed because the installed `uv 0.9.4` cannot parse the
  2026 lockfile (`exclude-newer`/timestamp format);
- `uv pip install -e .` failed on an upstream dependency conflict
  (`browser-harness==0.1.13` requires `pillow==12.3.0`; the project pins
  `pillow==13.0.0`).

The real Hermes plugin context import also requires runtime dependencies not
installed here. Therefore:

- plugin registration and strict schemas were tested with the plugin contract
  test harness (8 passed, 1 skipped for the real Hermes context);
- no model-level tool selection, prompt-injection behavior, multi-step reasoning
  or Agent answer was executed;
- no claim of a live Hermes integration pass is made.

---

## 7. Test results

| Suite | Result |
|---|---|
| `m10c-external-research.db.test.ts` (real PostgreSQL + controlled service) | 13 passed |
| `m10c-live-external.db.test.ts` (real service + pinned SearXNG) | 3 passed |
| `app/api/settings/agent/route.test.ts` | 6 passed |
| Hermes plugin contract tests | 8 passed, 1 skipped |
| M10-B external-search + safe-fetch suites | 180 passed, 4 live skipped |
| Existing Agent DB suites (`foundation`, `research`, `actions`, `llm-proxy`, `worker`) | 58 passed |
| Existing non-DB regressions (embedding, Qdrant, Docling, topics, agent answer/context/memory) | 87 passed |
| `pnpm --filter @paper-viewer/web lint` | pass |
| `pnpm --filter @paper-viewer/web build` | pass |
| Prisma schema validate | pass |
| `git diff --check` | pass |

Localization catalog check: `settingsAgent` and the two tool labels exist in
`en`, `zh`, `fa`, `ar`, `fr`, `de`; Persian/Arabic remain RTL through the
existing locale layout.

---

## 8. Known limitations

1. **No live Hermes model run** — see §6.2. Tool discovery/invocation is proven
   at the plugin contract and Gateway levels, not by a model.
2. **Prompt-injection model behavior not measured** — the Gateway boundary is
   tested; model compliance is not.
3. **No candidate handle store** — `external_fetch` accepts a model-selected
   public URL, not only a URL returned by a prior search. SSRF, consent and
   budgets still apply. M10-D can add run-scoped candidate handles.
4. **No canonical external source/evidence/citation persistence** — M10-D.
5. **No JavaScript rendering**; HTTPS-only pages by default; PDFs metadata-only.
6. **Process-local app assumption** for the 500 ms watcher is not an issue for
   the supported single-app deployment; reservations are cross-replica safe via
   the advisory lock, but cancellation watchers run per app process. A
   multi-replica deployment should validate the watcher against its topology.
7. **Query content cannot be semantically classified.** The tool prevents
   automatic context copying, but a model could still compose a sensitive query;
   workspace notice and future query governance are required.
8. **Container/systemd posture not re-validated here** — M10-B definitions
   remain; Docker/Podman are unavailable.
9. **`AgentToolCall.outputPreview` retains bounded external text** as execution
   provenance. It is not a canonical source/evidence table, but retention policy
   is a product decision.
10. **AGPL distribution** of SearXNG still requires legal review before a
    combined appliance distribution.

---

## 9. Git delivery

- Branch: `feat/m10c-hermes-external-search`
- Implementation: `36bafeff7e7317cb439b54f74953df41331f2cb2`
- Documentation: `8f7dba7ca76624ddc6b803d91c728218e967f5a3`
- Validation metadata commit: the final commit containing this report; remote
  branch and `main` verified with `git ls-remote` after push/merge.
- Base: `54c6628d47655243e1e23d36381ceba27350fcd2`

No force-push, reset, clean, broad restore or broad staging. Explicit files only.
The original `paper-viewer` worktree's 14 unrelated changes remain untouched.

---

## 10. Acceptance criteria

| # | Criterion | Result |
|---|---|---|
| 1 | Hermes can discover/invoke external search through the Tool Gateway | PASS at plugin/Gateway level; no live model run |
| 2 | Hermes can securely fetch selected pages | PASS at tool/Gateway/live-service level |
| 3 | M10-B client/service reused | PASS |
| 4 | No direct Hermes→SearXNG/service path | PASS |
| 5 | Workspace authorization server-enforced | PASS |
| 6 | Explicit server-authoritative consent | PASS |
| 7 | Revocation blocks subsequent operations | PASS |
| 8 | Search/fetch budgets server-enforced | PASS |
| 9 | Concurrent calls cannot bypass budgets | PASS |
| 10 | Cancellation propagates to external operations | PASS |
| 11 | External content explicitly untrusted | PASS |
| 12 | Prompt injection cannot bypass Gateway authorization | PASS by enforcement design/tests; model behavior not live-tested |
| 13 | No canonical evidence/citation persistence | PASS |
| 14 | No second Agent/search/workflow engine | PASS |
| 15 | English and Persian live search work | PASS (live tool/service/SearXNG) |
| 16 | Existing Agent functionality intact | PASS (58 DB + 87 unit regressions) |
| 17 | Tests demonstrate actual integration path | PASS |
| 18 | Documentation + machine-readable validation | PASS |
| 19 | Git delivery verified | PASS after push/merge |
| 20 | Unrelated changes untouched | PASS |

---

## 11. M10-D was not started

No external source, snapshot, evidence, citation, search-history or
research-project persistence was added. No canonical citation graph, literature
review workflow redesign, new research UI or second Agent runtime was created.
M10-D remains blocked on explicit authorization.
