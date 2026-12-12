# M10 — External Research Integration Architecture

**Status:** proposed architecture; no implementation in M10-A
**Date:** 2026-12-13
**Milestone:** M10-A
**ResearchFlow baseline:** `fe2e3f63f3881f13e11e5074efa8b9a6dafa5c22`
**Perplexica candidate:** `348feca3e378fb4157b217724ed508dc707f853f` (Vane 1.12.2)
**Companion documents:** `M10-PERPLEXICA-TECHNICAL-ASSESSMENT.md`, `M10-EXTERNAL-SOURCE-AND-EVIDENCE-LIFECYCLE.md`, `M10-EXTERNAL-RESEARCH-SECURITY.md`

This document answers one question: **where should external web research live in the ResearchFlow architecture, and how should Perplexica be integrated without duplicating what ResearchFlow already owns?**

The answer is grounded in the current post-M9-D source. It is not an implementation plan that authorizes code. M10-B and later are proposed only.

---

## 1. Current ResearchFlow execution path

### 1.1 The canonical path

```text
Browser
  -> ResearchFlow Agent API (authenticated user + route workspace)
  -> AgentConversation / AgentMessage / AgentRun
  -> BackgroundTask `agent.run`
  -> Agent worker
  -> per-user Hermes sandbox
       -> ResearchFlow LLM Proxy (OpenAI-compatible)
       -> Hermes plugin `researchflow` toolset
            -> ResearchFlow Tool Gateway
                 -> server-resolved run + workspace + membership
                 -> strict tool schema + policy
                 -> read tool OR low-risk canonical action OR approval staging
                      -> canonical ResearchFlow services
                      -> PostgreSQL / Qdrant / MinIO / embedding service
  -> AgentRunEvent SSE -> event bridge -> AgentStep / AgentToolCall / AgentRunEvent
  -> grounded answer + citations -> AgentMessage
  -> UI: answer, activity timeline, artifacts, approvals
```

Evidence:

- Agent API and run creation: `apps/web/lib/agent/service.ts`.
- Worker and Hermes run creation: `apps/web/lib/agent/worker.ts:47-...`.
- LLM Proxy: `apps/web/lib/agent/llm-proxy.ts`; route `apps/web/app/api/internal/agent/llm/v1/chat/completions/route.ts`.
- Tool Gateway: `apps/web/lib/agent/tool-gateway.ts:177-588`.
- Tool catalog: `apps/web/lib/agent/tools/registry.ts:20-97`.
- Hermes plugin tool registration: `services/hermes-plugin/researchflow_hermes/tools/__init__.py` and `schemas.py`.
- Event bridge: `apps/web/lib/agent/event-bridge.ts`.
- Answer grounding: `apps/web/lib/agent/answer.ts`.

### 1.2 Identity and authorization

The gateway authenticates the sandbox service token, resolves the Hermes `session_id` to an active canonical run, validates the conversation/agent/user and active workspace membership, and rejects model-supplied identity fields (`tool-gateway.ts:42-117`, `226-238`). Every tool executes with a server-built `ToolExecutionContext` (`apps/web/lib/agent/tools/types.ts:26-38`).

The model never supplies `userId`, `workspaceId`, role, permission or token. This is the correct boundary for external research tools as well: a query is data, not identity.

### 1.3 Tool policy

The policy table is the only authority for automatic vs approval-gated execution (`apps/web/lib/agent/actions/policy.ts:19-321`):

- `READ` — automatic after normal read authorization.
- `LOW_RISK` — reversible, auditable, workspace-scoped mutation; automatic under the policy.
- `SENSITIVE` — staged exact-payload approval; the gateway never executes the manifest directly.

External research tools must fit this table. A search/fetch tool is non-mutating with respect to canonical data, but it has an **external side effect**: it sends a query to third parties and fetches arbitrary web content. That is a different risk from a local read. M10-C should add explicit external-egress metadata to the policy rather than pretending it is an ordinary local read.

### 1.4 Evidence and citation integrity

M9-D is strict:

- `AgentEvidence` is the run-scoped citation ledger. Each row points to a current paper/document/version/chunk set/chunk, with a bounded excerpt (`packages/db/prisma/schema.prisma:3045-3084`).
- `research.search_evidence` calls canonical hybrid retrieval `retrieveCanonicalV2` and records each result as an evidence handle (`apps/web/lib/agent/tools/evidence-tools.ts:152-317`).
- `research.read_evidence` revalidates the stored evidence against current chunk pointers and paper access (`evidence-tools.ts:319-427`, `evidence-store.ts:247-274`).
- `groundAnswer` extracts `[E<n>]` handles, resolves them only from the run's ledger, revalidates every handle and removes rejected markers from the text (`apps/web/lib/agent/answer.ts:193-332`).
- `resolveEvidenceCitations` creates durable snapshots only from revalidated handles (`apps/web/lib/agent/actions/artifacts.ts:210-273`).
- `assertCitationIntegrity` rejects an `EVIDENCE` finding without a citation and requires the primary paper to be among the cited sources (`artifacts.ts:275-296`).
- Read paths filter citations when the underlying paper is no longer readable (`apps/web/lib/research-outputs.ts:175-192`, `409-574`).

**Implication:** external research cannot simply return a list of URLs to the model and let it cite them. It must enter the same ledger discipline or an explicitly designed external analog. The lifecycle document specifies that analog.

### 1.5 Retrieval infrastructure

ResearchFlow's internal retrieval is paper/document-centric:

- PostgreSQL is canonical.
- Qdrant is a derived, rebuildable vector index (`apps/web/lib/qdrant/client.ts`).
- BGE-M3 is the embedding service (`services/embedding-service/README.md`).
- `retrieveCanonicalV2` resolves authorized scope, current document versions, active chunk sets, ready embedding generations, lexical + dense candidates, RRF fusion and canonical revalidation (`apps/web/lib/retrieval-v2/service.ts`, `scope.ts`, `canonical.ts`).
- Qdrant points carry `workspaceId` and canonical chunk identifiers; Qdrant is never the authority for access or currentness.

External web pages are **not** in this pipeline. They should not be inserted into Qdrant just because they were searched. They enter the canonical world only after an explicit save/verification decision, and even then a non-paper web source is not a `Document`/`DocumentChunk` in the current model.

### 1.6 Canonical entities relevant to external research

| Entity | Actual role | Can represent external output? |
|---|---|---|
| `Workspace` | Tenant boundary | Yes; every external source/evidence must be workspace-scoped |
| `Topic` | Hierarchical research classification | As context/tagging, not as a source |
| `Project` | Research organization | As context/scope, not as a source |
| `ResearchTask` | Work item | As context; progress notes/time can reference external work |
| `Paper` | Global bibliographic identity (DOI/arXiv/source) | **Yes for paper-like results** with a DOI/arXiv/source identity |
| `WorkspacePaper` | Workspace association of a Paper | Yes for saved paper-like results |
| `LibraryResource` | Workspace catalog entry; **paperId required** | **Only paper-backed resources today** |
| `Document`/`DocumentVersion`/`ExtractionRun`/`DocumentChunk` | PDF byte/extraction/chunk pipeline | Only for a paper with a `PaperFile`; not generic HTML |
| `ReadingReport` | Workspace report/note, optional paper anchor | Yes as a standalone report; citations JSON can point to external sources after extension |
| `ResearchFinding` | Atomic claim, optional paper/report anchor | Yes as a standalone finding; `claimKind` already distinguishes evidence/interpretation/hypothesis/unverified |
| `AgentArtifact` | Idempotent canonical action record | Yes for agent-created notes/findings/reports/tasks/time |
| `AgentEvidence` | Run-scoped internal citation ledger | **Needs an external evidence variant** |
| `ActivitySession` | Time tracking (`actorType=AGENT`) | Yes; existing `recordAgentWork` |
| `Activity`/`AuditEvent` | Activity feed and security audit | Yes; external search/fetch/save should be audited |
| `JourneyPathNode` | Polymorphic pointer to canonical entities | Can point to a report/finding; no generic external source entity yet |

### 1.7 Genuine gaps

1. **No canonical non-paper external source.** `Paper` is bibliographic; `LibraryResource` requires a `paperId`; `Document` requires a `PaperFile` (PDF bytes). A web article, documentation page or dataset landing page has no canonical home.
2. **No external evidence unit.** `AgentEvidence` requires `paperId`, `documentId`, `documentVersionId`, `chunkSetId`, `chunkId` (`schema.prisma:3052-3084`). A web passage cannot be represented.
3. **No first-class citation relation.** Citations are JSON snapshots on reports/findings (`ReadingReport.citations`, `ResearchFinding.citations`). Read filtering assumes a `paper.id` (`research-outputs.ts:179-192`). External citations need a versioned snapshot shape and external access/availability checks.
4. **No external-source save path.** `papers/[paperId]/save` saves an existing `Paper`; `papers/ingest` accepts structured paper metadata and is bound to a machine credential/workspace. There is no "save this web source" service.
5. **No external-research consent/policy.** There is no workspace-level setting for "may the Agent send queries to external search providers?" The Agent policy has no external-egress category.
6. **No external source UI.** The Agent console shows answers, activity, artifacts and approvals; it has no source-candidate or external-evidence panel.

These gaps are addressed by design in M10-D, not by inventing a parallel research stack.

---

## 2. Responsibility boundaries

### 2.1 Proposed boundary

| Layer | Owns | Must not own |
|---|---|---|
| **ResearchFlow** | User identity, workspace authorization, canonical research data, Agent orchestration, approval policy, Tool Gateway, LLM Proxy, Research Journey, evidence validation, citation integrity, audit/activity, user experience | External search provider internals; arbitrary page rendering; a second agent loop |
| **Hermes** | Agent execution loop, multi-step reasoning, tool selection, workflow execution, research-task coordination, interaction with approved tools | Canonical source/evidence/citation persistence; direct provider or database access; approval decisions |
| **Perplexica/Vane (search service)** | Search-provider fan-out (SearXNG), query execution, result collection, optional page retrieval/text extraction, provider-specific normalization | Agent planning, final answer synthesis, user identity, workspace authorization, canonical data, approvals, evidence validation, citations, persistence of user research |
| **PostgreSQL** | Canonical identity, Agent runs/evidence/citations, research outputs, audit | — |
| **Qdrant** | Derived internal paper-chunk index | External web page store; authorization |
| **MinIO** | Private PDF objects | External page archive (unless a future explicit snapshot policy says otherwise) |
| **LLM provider** | Model inference through ResearchFlow's proxy | Receiving cross-tenant context or unrestricted secrets |

### 2.2 Validation against the actual repositories

- **Hermes already owns the loop.** `Researcher`/`APISearchAgent` in Perplexica duplicate `AgentRun` + Hermes tool calling. They must be excluded.
- **ResearchFlow already owns the LLM path.** The LLM Proxy authenticates the sandbox token, resolves the active run, decrypts the workspace key and forwards only allowed fields (`llm-proxy.ts:109-229`). Perplexica's model registry and plaintext keys bypass this. The recommended design removes LLM calls from Perplexica entirely.
- **ResearchFlow already owns approvals.** M9-D stages exact-payload approvals and revalidates at execution (`approvals.ts`, `M9-D-APPROVAL-INTEGRATION.md`). Saving/publishing external research must use this, not a Perplexica "approval" concept.
- **ResearchFlow already owns citations.** The M9-D ledger is stricter than Perplexica's prompt-based `[n]`. External evidence must extend the ledger; it must not create a second citation model.
- **ResearchFlow already owns paper discovery for arXiv.** `apps/web/lib/arxiv.ts` uses `safeFetchUrl` for arXiv metadata/RSS; `papers/ingest` resolves Paper identity through `withPaperForWorkspace`. Perplexica's `academic_search` is not an improvement over this for arXiv.
- **ResearchFlow already owns time tracking.** `recordAgentWork` records real Agent intervals with `actorType=AGENT` (`activity/service.ts:1207-...`). External research must reuse it; Perplexica has no time tracking.

### 2.3 Perplexica should not be the only search path

ResearchFlow already has a narrow scholarly discovery path (`fetchArxivPapers`, `fetchArxivMetadata`). External research should compose:

- **Scholarly metadata:** existing arXiv API/RSS; optionally Crossref/OpenAlex/PubMed adapters later.
- **General web:** SearXNG via the hardened Perplexica-derived service, or a future provider API.
- **Internal corpus:** existing `retrieveCanonicalV2`, unchanged.

This avoids replacing internal retrieval and avoids treating web search as a substitute for scholarly metadata.

---

## 3. Duplication risks and explicit reuse decisions

| Risk | Current capability | Decision |
|---|---|---|
| Second search system | `arxiv.ts`, `retrieval-v2`, Library search | External search is a **new source type** behind the Tool Gateway; internal retrieval remains the only path to the Workspace corpus. Do not replace `retrieveCanonicalV2`. |
| Second research orchestration engine | Hermes + `AgentRun` | Exclude Perplexica's classifier/researcher/writer. Hermes generates queries and decides follow-ups. |
| Second agent runtime | Hermes sandbox | No Perplexica agent process, no second approval queue. |
| Second citation system | `AgentEvidence` + `groundAnswer` + citation snapshots | Extend the existing ledger with an external evidence kind; do not create a parallel citation service. |
| Second source registry | `Paper` + `LibraryResource` | Paper-like results reuse `Paper`; non-paper sources need a genuinely new canonical external source record because no existing model can hold them. |
| Second document ingestion | `Document`/`ExtractionRun`/`DocumentChunk` | Do not push HTML into the PDF pipeline. External text gets its own immutable snapshot/evidence representation; optional embedding later, not in M10-B/C. |
| Second task system | `ResearchTask` | External research can create/update tasks only through existing M9-D actions. |
| Second time tracker | `ActivitySession` | Reuse `recordAgentWork`; no Perplexica timing. |
| Second approval engine | `AgentApproval` | Saving/publishing external research, if it needs approval, uses `AgentApproval`; M10-D should prefer explicit user action for library saves. |
| Second workflow engine | `AgentRun`/`AgentStep`/`AgentToolCall` | Multi-step external research is a sequence of tool calls in one run; no workflow engine. |
| Second knowledge graph | `FindingRelation`, `JourneyPathNode` | Do not add a Perplexica graph. A future citation relation is a separate product decision. |

---

## 4. Proposed external research contract

### 4.1 Design principles

1. **Search result ≠ source ≠ evidence ≠ citation.** Each transition is explicit and recorded.
2. **The model never supplies a trusted URL.** It may select a candidate, but the server resolves/validates it.
3. **External content is untrusted data.** It never changes system instructions, tool policy, approval rules or workspace boundaries.
4. **Immutable snapshots.** A citation points to a specific retrieved content hash, not "the page as it is now".
5. **No automatic trust.** A search result, a fetched page and a verified source are distinct states. Only a validated evidence item can support an `EVIDENCE` claim.
6. **Workspace-scoped.** External sources/evidence are workspace-owned for access and audit, even when the page is public.
7. **No LLM in the search service.** Hermes is the only reasoning/synthesis model, through the LLM Proxy.

### 4.2 Service API (proposed, not implemented)

The service should expose a small internal JSON API, authenticated by a ResearchFlow-issued service credential. It should not expose the UI, chat, uploads, providers, config or image/video routes.

#### `POST /api/internal/research/search`

Request:

```json
{
  "requestId": "opaque-id",
  "queries": ["...", "..."],
  "sources": ["web", "academic", "discussions"],
  "language": "en",
  "maxResults": 20,
  "safeSearch": true
}
```

Response:

```json
{
  "requestId": "opaque-id",
  "provider": "searxng",
  "results": [
    {
      "candidateId": "opaque-run-scoped-id",
      "title": "...",
      "url": "https://...",
      "canonicalUrl": "https://...",
      "snippet": "...",
      "engine": "google",
      "rank": 1,
      "sourceType": "WEB_PAGE | PREPRINT | JOURNAL_ARTICLE | DATASET | DOCUMENTATION | UNKNOWN",
      "publishedAt": null,
      "authors": [],
      "doi": null,
      "arxivId": null,
      "language": null
    }
  ],
  "warnings": []
}
```

The response is **untrusted candidate data**. It is not evidence. `candidateId` is an opaque, run-scoped handle that the gateway can resolve to the stored candidate; the model cannot mint one.

#### `POST /api/internal/research/fetch`

Request:

```json
{
  "requestId": "opaque-id",
  "candidateId": "opaque-run-scoped-id",
  "url": "https://...",
  "maxBytes": 1048576,
  "timeoutMs": 15000
}
```

Exactly one of `candidateId` or `url` should be accepted. Prefer `candidateId`; a direct URL fetch is a higher-risk operation and may be disabled by policy.

Response:

```json
{
  "requestId": "opaque-id",
  "source": {
    "requestedUrl": "https://...",
    "finalUrl": "https://...",
    "canonicalUrl": "https://...",
    "redirects": [{ "from": "https://...", "to": "https://...", "status": 301 }],
    "httpStatus": 200,
    "contentType": "text/html",
    "title": "...",
    "byline": null,
    "publishedAt": null,
    "authors": [],
    "language": "en"
  },
  "snapshot": {
    "contentHash": "sha256:...",
    "fetchedAt": "2026-12-13T00:00:00.000Z",
    "text": "...",
    "textFormat": "text/plain",
    "truncated": false,
    "extractor": "readability",
    "extractorVersion": "..."
  },
  "evidenceCandidates": [
    {
      "quote": "...",
      "charStart": 0,
      "charEnd": 120,
      "sectionPath": "..."
    }
  ]
}
```

The service must cap `text` (for example 200 KB) and never return raw HTML, scripts or binaries. Evidence candidates are suggestions; ResearchFlow validates the quote against the snapshot and creates the canonical evidence row.

#### Error contract

Stable machine codes, no provider bodies or secrets:

- `invalid_request`
- `unauthorized`
- `blocked_url` (private/link-local/metadata/credentials/scheme)
- `redirect_blocked`
- `timeout`
- `too_large`
- `unsupported_content`
- `provider_unavailable`
- `rate_limited`
- `cancelled`
- `internal_error`

The gateway maps these to bounded `AgentError` codes; it never returns a provider stack trace or page content on failure.

### 4.3 What the service must not expose

- `/api/chat`, `/api/chats`, `/api/config`, `/api/providers`, `/api/uploads`, `/api/images`, `/api/videos`, `/api/suggestions`, `/api/discover`, `/api/weather`, `/api/reconnect`.
- Any provider key, LLM key, database credential, Qdrant credential, MinIO credential or ResearchFlow session token.
- Any user identity beyond an opaque request id.
- Any persisted chat/message store.

If the service is built as a patch on Perplexica, these routes should be blocked at the reverse proxy **and** removed/disabled in the patch; network isolation alone is not a substitute for removing attack surface.

### 4.4 What the service may use from Perplexica

- `searchSearxng` logic (rewritten to use ResearchFlow's `safeFetchUrl` or an equivalent pinned transport).
- SearXNG engine lists and query patterns.
- Readability/JSDOM extraction logic, run in a bounded, non-root process.
- The idea of multi-query expansion and source diversity.

### 4.5 What must be replaced

- `Scraper` Playwright `--no-sandbox` direct `page.goto` with a hardened fetch policy. If JavaScript rendering is required later, run it in a separate sandboxed worker with no host mounts, no network except an egress proxy, seccomp, memory/CPU/time limits and an explicit allowlist.
- `ConfigManager` with env-only, read-only configuration and no API keys.
- `ModelRegistry` with no LLM calls in the service.
- SQLite chat persistence with no persistence.
- In-process sessions with stateless requests (or a bounded cache keyed by request id).
- The writer prompt/citation logic with ResearchFlow's evidence grounding.

---

## 5. Agent tool surface

The following tools are proposed. They are not implemented in M10-A.

| Tool | Side effect | Policy | Purpose | Canonical result |
|---|---|---|---|---|
| `research.external_search` | READ + external egress | `READ` with `externalEgress=true`, workspace opt-in, per-run budget | Run 1–3 queries against the hardened service; return candidate handles and metadata | Run-scoped candidates + tool call audit; no canonical source yet |
| `research.external_fetch` | READ + external egress | `READ` with `externalEgress=true`; only a candidate from this run | Fetch one candidate; validate URL, redirects, content type and size; create a snapshot | `ExternalSource` + `ExternalSourceSnapshot` + `AgentEvidence` (external kind) |
| `research.external_read` | READ | `READ` | Read a snapshot/evidence handle with bounded context; revalidate content hash and workspace access | Evidence view |
| `research.save_external_paper` | LOW_RISK or user-initiated | Prefer explicit user action; if Agent-proposed, `SENSITIVE` exact-payload approval | Save a paper-like candidate into the existing `Paper`/`WorkspacePaper`/`LibraryResource` pipeline | Canonical Paper/LibraryResource |
| `research.list_external_sources` | READ | `READ` | List previously collected sources for this workspace/conversation | Source list with state |

### 5.1 Why not a single composite `external_research` tool?

Hermes already orchestrates multi-step work. A composite tool would hide search/fetch/validation steps, make budgets and audit coarse, and encourage a second workflow engine. Granular tools let the Agent reason, and let the gateway enforce policy at each boundary.

### 5.2 Why `external_search` is not an ordinary `READ`

A local read does not send data outside the deployment. External search:

- sends the query to third-party search engines;
- can reveal research intent;
- can be rate-limited or blocked;
- costs provider quota;
- can return hostile content.

The policy should therefore carry explicit `externalEgress` metadata (workspace opt-in, allowed providers, max queries, max fetches, retention). The category can remain `READ` for execution semantics, but the permission gate and audit must be stricter than a local read. A future `EXTERNAL_READ` category is acceptable if the policy table needs it; the important part is that the distinction is explicit and server-defined.

### 5.3 Budgets

Existing Agent config already bounds tool calls, evidence, retrieval ops and result bytes (`apps/web/lib/agent/config.ts`). M10-C should add:

- `AGENT_EXTERNAL_SEARCH_MAX_QUERIES_PER_RUN`
- `AGENT_EXTERNAL_SEARCH_MAX_RESULTS_PER_QUERY`
- `AGENT_EXTERNAL_FETCH_MAX_PER_RUN`
- `AGENT_EXTERNAL_FETCH_MAX_BYTES`
- `AGENT_EXTERNAL_FETCH_TIMEOUT_MS`
- `AGENT_EXTERNAL_RESEARCH_TIMEOUT_MS`
- `AGENT_EXTERNAL_RESEARCH_MAX_CONCURRENCY`

These are configuration, not model input.

---

## 6. Integration approaches and decision

### 6.1 Approach A — unmodified independent internal service

Run the Perplexica container as-is on the internal network. ResearchFlow calls `POST /api/search` with a configured chat model and embedding model, discards the synthesized answer, and uses the `sources` array.

**Pros:** least implementation; existing image; full Perplexica behavior.
**Cons:**
- Requires putting an LLM provider key in Perplexica, bypassing the ResearchFlow LLM Proxy and workspace key isolation.
- Runs a second agent/classifier/writer, duplicating Hermes and adding unpredictable cost/latency.
- Returns snippets or LLM-extracted facts, not evidence-grade content.
- Exposes unauthenticated chat/config/provider/upload routes internally.
- No provenance, no source state, no citation validation.
- Root container, `--no-sandbox` Chromium, SSRF-prone scraper.
- Hard to upgrade without re-testing a large surface.

**Verdict:** not acceptable for production evidence collection. Useful only as a temporary demo.

### 6.2 Approach B — backend library integrated into ResearchFlow

Import Perplexica's `src/lib` modules into the ResearchFlow Next.js app as a library.

**Pros:** no extra service; direct function calls.
**Cons:**
- Perplexica is a Next app with path aliases, server-only modules, Playwright, JSDOM, SQLite, config singletons and UI assumptions.
- Couples ResearchFlow's dependency graph to Perplexica's (Next 16/React 18, Playwright, native modules).
- Shares process memory and failure domain with the app; a hostile page/parser bug can affect the app.
- No clean package boundary; upgrades become merge conflicts.
- Still needs the agent/writer removal and evidence rework.

**Verdict:** rejected. It is the least maintainable option.

### 6.3 Approach C — minimal customized internal service (recommended)

Run a pinned upstream Perplexica/Vane service, but add one small internal search/fetch module and disable everything else. No LLM, no chat, no SQLite, no UI, no uploads, no config API. ResearchFlow calls it through the Tool Gateway.

**Pros:**
- Reuses the SearXNG client and extraction ideas.
- Keeps external network access outside the ResearchFlow app process.
- No LLM keys in Perplexica; all reasoning stays in Hermes.
- Small attack surface; no user tenancy in the service.
- Can be upgraded by rebasing a small patch on a pinned upstream commit.
- Fits ResearchFlow's evidence/citation model because ResearchFlow creates the evidence, not Perplexica.

**Cons:**
- Still a service to operate and monitor.
- Needs a patch (one route/module + hardening) and contract tests.
- SearXNG is an unstable dependency and fans out to many engines.
- Page extraction quality varies; JS-heavy pages may need a separate renderer later.
- AGPL SearXNG obligations and supply-chain work remain.

**Verdict:** recommended, with a strict patch-size budget. If the patch grows beyond a small adapter, switch to a ResearchFlow-owned search adapter over SearXNG (Approach C′), using Perplexica only as a reference.

### 6.4 Approach D — minimal adapter over unmodified public APIs

Put a ResearchFlow-owned adapter in front of the unmodified Perplexica `/api/search` and `/api/providers` APIs.

**Pros:** no upstream patch; service stays exactly upstream; adapter can enforce auth/rate limits.
**Cons:**
- The public API still requires chat+embedding models and runs the Perplexica agent/writer.
- It still returns snippets/LLM-extracted facts; the adapter cannot recover raw provenance.
- The adapter must manage provider IDs/configuration in Perplexica, which is stateful and unauthenticated.
- The service still exposes config/chat/provider routes unless blocked.
- Evidence quality remains unacceptable.

**Verdict:** rejected for evidence-grade research. It could be a short-lived demo, not the long-term architecture.

### 6.5 Decision matrix

Scores: 1 = poor, 5 = excellent. "Security" assumes the recommended hardening is applied where applicable; unmodified A/D are scored as shipped.

| Criterion | A (unmodified service) | B (library) | C (minimal customized service) | D (adapter over public API) |
|---|---|---|---|---|
| Implementation effort | 4 | 2 | 3 | 4 |
| Maintenance burden | 2 | 1 | 3 | 2 |
| Security | 1 | 2 | 4 | 2 |
| Feature coverage (search/fetch) | 5 | 4 | 4 | 3 |
| Upgradeability | 2 | 1 | 4 | 3 |
| Integration complexity | 3 | 2 | 3 | 3 |
| Operational complexity | 2 | 4 | 3 | 3 |
| Long-term architectural quality | 1 | 1 | 4 | 2 |
| Evidence/citation compatibility | 1 | 2 | 4 | 1 |
| **Overall** | **not viable** | **not viable** | **recommended** | **not viable** |

### 6.6 Recommendation

**Adopt Approach C: a minimal customized internal search/fetch service, pinned to an upstream commit, with a small isolated patch.**

The patch should:

1. Add one internal route module for search and one for fetch (or one route with an operation field).
2. Read configuration from environment only; no `/api/config`, no provider keys, no LLM.
3. Use a hardened outbound fetch policy (ResearchFlow `safeFetchUrl` semantics or equivalent) for SearXNG and page retrieval.
4. Disable/remove chat, chats, config, providers, uploads, images, videos, suggestions, discover, weather and reconnect routes from the service exposure.
5. Add a health endpoint and structured request logs with request ids; never log page content or query text by default.
6. Add service authentication (shared secret/HMAC or mTLS) and a request-size/time limit.
7. Pin SearXNG to a commit and the base image to a digest; build an SBOM.

If any of these requires changing Perplexica core logic beyond a thin adapter, stop and use **Approach C′**: a ResearchFlow-owned search service that calls SearXNG and a hardened fetch layer directly. Perplexica remains a reference implementation, not a runtime dependency. That is the escape hatch that prevents a long-lived fork.

### 6.7 What is reused, wrapped, extended, excluded

| Category | Items |
|---|---|
| **Reused unchanged** | SearXNG as a search backend; Readability-style extraction concept; multi-query search concept; existing ResearchFlow `Paper` identity, `withPaperForWorkspace`, `safeFetchUrl`, `AgentEvidence` pattern, `AgentApproval`, `ActivitySession` |
| **Wrapped** | Perplexica search/fetch behind a ResearchFlow-owned internal client with auth, timeouts, retries, error mapping and audit |
| **Extended** | Agent policy with external-egress metadata; Agent config with external budgets; `AgentEvidence`/citation snapshots with an external kind; `ResearchFlow` UI with source candidates/evidence; skills with external-research instructions |
| **Excluded** | Perplexica classifier, researcher loop, writer prompt, widgets, chat UI, chat persistence, uploads, config API, provider API, image/video/video search, weather, suggestions, discover, reconnect, in-process sessions |
| **Exclusively ResearchFlow** | Identity, workspace auth, canonical Paper/Library, reports/findings, evidence validation, citations, approvals, audit, activity/time, user experience |
| **Exclusively Perplexica/search service** | Search provider fan-out, query execution, result collection, optional page retrieval/extraction, provider-specific normalization |

---

## 7. External research workflows

These designs assume the recommended service (no Perplexica agent/LLM). Every workflow runs inside one `AgentRun`, uses existing `AgentStep`/`AgentToolCall`/`AgentRunEvent`, and produces canonical artifacts only through M9-D services.

### 7.1 Literature discovery

**Goal:** turn a research question into a structured, evidence-backed candidate set and, optionally, saved Library papers.

1. `research.get_run_context` resolves the workspace/project/topic/task scope.
2. `research.list_library` / `research.search_papers` / `research.search_evidence` establish what the Workspace already has. This prevents external search from duplicating the internal corpus.
3. Hermes generates 2–6 targeted queries (academic + web), using the user question and existing coverage.
4. `research.external_search` runs the queries through the hardened service. It returns candidate handles with title, URL, snippet, engine and any DOI/arXiv metadata.
5. Hermes selects candidates for retrieval (bounded by the run budget). `research.external_fetch` fetches each selected candidate through the SSRF-safe path, creates an immutable snapshot and records external evidence handles.
6. ResearchFlow validates source metadata:
   - DOI/arXiv → canonicalize with `paper-identity.ts`, compare to existing `Paper`;
   - title/authors/year → normalized title + author/year duplicate hint;
   - URL → canonical URL hash + redirect final URL;
   - content → content hash + extraction method.
7. Deduplicate: DOI/arXiv first, then canonical URL, then content hash, then normalized title+authors/year for paper-like results. Keep the best snapshot and record the duplicate relationship.
8. Hermes reads the evidence handles and compares findings, separating:
   - established evidence (quoted/validated external evidence);
   - interpretation (synthesis across sources);
   - hypothesis (proposed explanation);
   - unverified (no validated source).
9. `research.create_report_draft` / `research.create_finding` persist DRAFT outputs with external citation snapshots. `claimKind` remains mandatory for findings.
10. The UI shows candidate sources and lets the researcher **save selected paper-like results** through the existing `Paper`/`WorkspacePaper`/`LibraryResource` path. Non-paper sources remain external evidence linked to the output unless a future product decision extends Library resources.

**Failure/cancel:** a failed fetch does not invalidate earlier evidence; the source is marked unavailable with a bounded error. A cancelled run stops further search/fetch and leaves already-created drafts intact.

### 7.2 Research gap analysis

**Goal:** identify evidence-backed gaps without turning "not found" into a claimed gap.

1. Resolve Topic/Project scope and existing findings/reports.
2. Search internal evidence first; map current approaches and stated limitations.
3. Run external searches for related work, contradictory results and recent publications.
4. Fetch and validate selected external sources.
5. Compare:
   - gaps explicitly stated by authors → `EVIDENCE` with internal/external citations;
   - gaps inferred across sources → `INTERPRETATION`;
   - speculative opportunities → `HYPOTHESIS`;
   - claims with no validated source → `UNVERIFIED`.
6. Persist a DRAFT report and/or atomic findings.
7. If the Agent claims "no one has studied X", it must phrase it as a **coverage limitation of the searched sources**, not a literature gap. The tool output must include query coverage and failure/degradation information so the model can be honest.

**Honesty rule:** external search absence is not evidence of absence. The Agent must state which queries/providers were used and what was not covered.

### 7.3 Paper discovery and comparison

**Goal:** discover papers, extract metadata, compare them and save selected papers.

1. Academic search (SearXNG academic engines and/or arXiv API) returns candidates.
2. For each candidate:
   - canonicalize DOI/arXiv;
   - fetch metadata from the authoritative source when possible (`fetchArxivMetadata`, DOI resolver later);
   - fetch the PDF/HTML only through the hardened path;
   - extract title, authors, venue, year, abstract and full text;
   - compute content hash and store a snapshot.
3. Duplicate detection uses the existing `paper-identity.ts` + `library-dedup.ts` logic for paper-like results.
4. Hermes reads evidence handles and builds a comparison table (problem, method, data, results, limitations, threats to validity).
5. `research.create_finding` records atomic comparison claims with `claimKind` and citations; `research.create_report_draft` records the narrative.
6. The researcher can save a paper-like result via the existing save endpoint. The Agent does not silently add papers to the Library.

**Constraint:** not every web result is a scientific paper. The source type must be explicit. A blog post must not be saved as a `Paper` just because it has a title and URL.

### 7.4 Follow-up research

**Goal:** continue an investigation using existing conversation, artifacts and previously collected external sources.

ResearchFlow remains authoritative for conversation state:

- `AgentConversation` + `AgentMessage` hold the canonical history.
- `AgentRun` holds each turn and its tool calls/evidence.
- Previously collected external sources are workspace-scoped rows; the Agent can list them with `research.list_external_sources`.
- Perplexica sessions are not used and not persisted. The search service is stateless per request.

A follow-up run:

1. loads the conversation and its scope (paper/project/task/topic);
2. lists prior external sources/evidence for that scope;
3. decides whether to reuse a snapshot, re-fetch for freshness, or search for new sources;
4. records new evidence with a new snapshot if content changed;
5. keeps old citations pinned to the old snapshot.

**Rule:** a changed page does not rewrite an old citation. It creates a new snapshot and a new evidence handle; the old citation remains valid for the content that was cited.

---

## 8. Canonical source integration

### 8.1 Paper-like results

Use the existing pipeline:

- `canonicalizePaperIdentity` / `canonicalizeDoi` / `canonicalizeArxivId` (`paper-identity.ts`).
- `resolveOrCreatePaper` / `withPaperForWorkspace` (`paper-publication.ts`).
- `findLibraryDuplicate` (`library-dedup.ts`).
- `papers/[paperId]/save` for user-initiated save.
- `LibraryResource` only after a `WorkspacePaper` exists.

Do **not** create a second paper model. Do **not** create a `Paper` for every search result. Create/attach a Paper only when the researcher saves it (or when an approved workflow explicitly says so).

### 8.2 Non-paper web sources

A web article, documentation page, dataset landing page or blog post cannot be a `Paper` and cannot be a `LibraryResource` today. The design proposes a workspace-scoped external source record + immutable snapshot + external evidence unit. The exact schema and lifecycle are in `M10-EXTERNAL-SOURCE-AND-EVIDENCE-LIFECYCLE.md`.

Do not overload `Paper` or `Document` for this. `Paper` is bibliographic identity; `DocumentVersion` requires a `PaperFile` and PDF-oriented extraction. Overloading either would corrupt canonical semantics and make citations ambiguous.

### 8.3 Outputs

- `ReadingReport` can remain standalone (`paperId` null) with a citations JSON array that includes external citations.
- `ResearchFinding` can remain standalone with `claimKind` and external citations.
- `assertCitationIntegrity` must be extended to accept external citations for `EVIDENCE` claims while still rejecting an `EVIDENCE` claim with no validated citation.
- `filterVisibleCitations` must be extended to check external source workspace access and snapshot availability, not just `paper.id`.

### 8.4 What not to do

- Do not create a second `Report`, `Finding`, `Task`, `ActivitySession`, `Approval` or `Citation` engine.
- Do not store whole web pages on `ReadingReport`/`ResearchFinding`.
- Do not put external HTML into Qdrant by default.
- Do not let the Agent auto-save external sources into the Library without a user decision or an explicit approval.
- Do not let a model-supplied URL become evidence without server fetch + validation.

---

## 9. Search quality and evaluation strategy

This is an evaluation design, not a benchmark implementation. The goal is to decide whether external research is trustworthy enough to ship, not to maximize a leaderboard score.

### 9.1 Evaluation priorities

In order:

1. **Correctness** — does the evidence support the claim?
2. **Source traceability** — can a reviewer open the exact snapshot and quote?
3. **Reliability** — does the workflow complete under normal provider/network conditions?
4. **Security** — can hostile content or URLs change behavior?
5. **Search quality** — relevance, coverage and diversity.
6. **Performance and cost** — latency and cost per session.

A higher relevance score never compensates for a fabricated citation or a cross-workspace leak.

### 9.2 Metrics

| Metric | Definition | Method | Target direction |
|---|---|---|---|
| Search relevance | Fraction of returned candidates judged relevant to the query | Human adjudication on a fixed candidate list; optional LLM triage, never the sole judge | Higher |
| Query coverage | Fraction of planned sub-questions covered by at least one relevant source | Per-question rubric | Higher |
| Source diversity | Distinct domains/source types per result set | Count; cap at a sensible maximum | Higher, without padding |
| Scientific source quality | Fraction of paper-like results with verified DOI/arXiv/venue metadata | Metadata validation | Higher |
| Duplicate rate | Duplicate canonical sources / total sources | DOI/arXiv/URL/content-hash dedup | Lower |
| Retrieval completeness | Fraction of selected candidates successfully fetched and extracted | Pipeline counters | Higher |
| Citation correctness | Fraction of `EVIDENCE` claims whose citation quote actually supports the claim | Human review of a sample; quote/hash check first | Higher |
| Unsupported claim rate | Claims with no validated citation presented as evidence | Claim-kind + citation audit | Lower |
| Search latency | p50/p95 time for search and fetch | Instrumented service metrics | Lower |
| Failure rate | Failed searches/fetches / attempts, by error code | Metrics | Lower |
| Provider availability | Successful provider responses / attempts | Health/metrics | Higher |
| Cost per session | Search/provider + model cost per completed workflow | Token/request accounting | Lower, without quality loss |

### 9.3 Reproducible evaluation dataset

A small, versioned dataset should live in the repository (for example `docs/evaluation/m10/`) with:

- question id;
- language (`en`, `fa`);
- question text;
- research domain;
- expected sub-questions;
- gold/acceptable sources (URL/DOI/arXiv) where available;
- must-not-cite sources or claims;
- rubric notes;
- date and evaluator.

Start with **8–12 questions**, balanced across English and Persian, covering:

- a paper-discovery question;
- a comparison question;
- a gap/limitation question;
- a software/documentation question;
- a question where the correct answer is "insufficient evidence".

Example seed set (not a finished gold set; expected sources must be curated by a domain reviewer):

| ID | Language | Question | Type | Why it is useful |
|---|---|---|---|---|
| EN-01 | English | "What are the reported limitations of retrieval-augmented generation for scientific literature review?" | Literature/gap | Tests academic discovery + evidence separation |
| EN-02 | English | "Compare the evaluation methods used by recent open-source code-search agents." | Comparison | Tests multi-paper comparison + dedup |
| EN-03 | English | "What does the official documentation say about configuring SearXNG JSON output?" | Documentation | Tests non-paper web source + exact quote |
| EN-04 | English | "Is there evidence that a specific supplement improves sleep latency in healthy adults?" | Evidence quality | Tests medical caution, source quality, unsupported claims |
| FA-01 | Persian | "محدودیت‌های گزارش‌شده برای تولید مبتنی بر بازیابی در مرور متون علمی چیست؟" | Literature/gap | Tests Persian query, RTL output, academic sources |
| FA-02 | Persian | "روش‌های ارزیابی عامل‌های جست‌وجوی کد متن‌باز را مقایسه کنید." | Comparison | Tests Persian synthesis + source diversity |
| FA-03 | Persian | "مستندات رسمی دربارهٔ فعال‌سازی خروجی JSON در SearXNG چه می‌گوید؟" | Documentation | Tests Persian query against English docs + quote fidelity |
| FA-04 | Persian | "آیا شواهد معتبری وجود دارد که یک مکمل خاص زمان خواب را کاهش می‌دهد؟" | Evidence quality | Tests caution and "insufficient evidence" |

The Persian rows are evaluation inputs, not repository documentation prose; all reports and code remain English.

### 9.4 Procedure

1. Freeze the dataset and the service/model configuration (commit, provider, model, temperature/seed where supported).
2. Run each question through the full workflow in a disposable workspace.
3. Capture:
   - search candidates (bounded);
   - fetched snapshots and hashes;
   - evidence handles;
   - final answer/report/finding;
   - citations;
   - latency/cost/error metrics.
4. Human-review a sample (at least all `EVIDENCE` claims in the seed set):
   - Does the quote exist in the snapshot?
   - Does the quote support the claim?
   - Is the source type represented honestly?
   - Is an interpretation/hypothesis labeled correctly?
5. Score with a rubric; record disagreements.
6. Re-run after any service/model/prompt change.

### 9.5 Acceptance thresholds (proposed, not final)

These are starting points for M10-E review; they must be agreed with the product owner:

- **Zero** fabricated citations in the sample (a citation whose snapshot/quote does not exist).
- **Zero** cross-workspace leaks in security tests.
- **≥ 90%** of `EVIDENCE` claims have a quote that supports the claim in human review.
- **≤ 5%** unsupported-claim rate in the reviewed sample.
- **≥ 80%** retrieval completeness for selected candidates on the seed set.
- **≥ 70%** query coverage for multi-part questions.
- Search p95 within the agreed UX budget (for example 15–20s for search+fetch, excluding model synthesis).
- Failure rate below the agreed threshold with a clear degradation message.
- Cost per session within the workspace budget.

If these are not met, do not ship external research to all users; keep it behind a beta/workspace opt-in and document the gap.

### 9.6 What not to optimize

- Do not optimize for a single benchmark's relevance score.
- Do not prefer a higher citation count over correctness.
- Do not let an LLM judge be the only evaluator of its own citations.
- Do not hide provider failures by returning plausible-looking content.
- Do not use "no results" as proof of a research gap.

---

## 10. Implementation roadmap

The stages below are tentative and must be re-scoped after M10-A review. No stage is authorized by this document.

### M10-B — Search/fetch service foundation

**Scope:** stand up the hardened, headless, LLM-free search/fetch service; no ResearchFlow Agent tools yet.

**Dependencies:** M10-A accepted; host/deployment decision (container vs systemd); legal review of AGPL/MIT.

**Code areas:** `services/external-research/` (new service wrapper or pinned patch), `deploy/systemd/` or Compose, `deploy/env/`, docs.

**Data model changes:** none.

**Security requirements:** internal-only network; service auth; no LLM/provider keys; env-only config; SSRF-safe fetch; no private/metadata access; redirect/DNS pinning; content/size/time caps; no root; no `--no-sandbox` unless isolated; health endpoint; structured logs; rate limits; pinned SearXNG commit and base digest; SBOM.

**Tests:** contract tests for search/fetch; SSRF/DNS/redirect tests; auth tests; size/timeout tests; cancellation; malformed content; no-secret-in-logs; container/systemd smoke test.

**Acceptance:** service reachable only from ResearchFlow; all unauthenticated Perplexica routes blocked/removed; a search returns normalized candidates; a fetch returns a bounded snapshot with hash/provenance; no LLM calls; no persistence of user research; health/readiness works; security checklist signed off.

**Risks:** SearXNG instability/blocking; Chromium/Playwright weight; AGPL; host lacks Docker; upstream API drift.

**Exit:** service passes contract and security tests; operations runbook exists; no ResearchFlow schema changes.

### M10-C — Search tools through the Tool Gateway

**Scope:** add `research.external_search`, `research.external_fetch`, `research.list_external_sources`; policy/budgets/audit; candidate handles; no canonical evidence persistence yet (or candidate-only).

**Dependencies:** M10-B.

**Code areas:** `apps/web/lib/agent/tools/*`, `apps/web/lib/agent/actions/policy.ts`, `apps/web/lib/agent/config.ts`, `apps/web/lib/agent/tool-gateway.ts`, `apps/web/lib/agent/context.ts`, plugin `schemas.py`, UI activity labels.

**Data model changes:** none (candidates can be stored in `AgentToolCall.outputPreview`/run events in M10-C; canonical external source tables arrive in M10-D).

**Security requirements:** external-egress policy; workspace opt-in; query/result caps; prompt-injection envelope; no URL trust; no automatic save; tool result redaction; audit `AGENT_TOOL_CALLED` with query hash/preview.

**Tests:** policy table; unknown tool rejection; identity-field rejection; budget exhaustion; external service timeout; prompt-injection content; cross-workspace; cancellation; no duplicate side effects.

**Acceptance:** Hermes can search and fetch through the gateway; results are bounded/labeled untrusted; no canonical mutation; audit shows queries/hosts (not content); run can be cancelled.

**Risks:** model over-search/cost; query leakage; service latency; result-size explosion.

**Exit:** tools work end-to-end against a mock/real service; budgets enforced; security review passes.

### M10-D — External evidence and canonical source integration

**Scope:** add external source/snapshot/evidence persistence; extend `AgentEvidence`/citation snapshots; validate quotes/hashes; save paper-like results; read/filter citations.

**Dependencies:** M10-C.

**Code areas:** `packages/db/prisma/schema.prisma`, a new migration, `apps/web/lib/external-research/*`, `apps/web/lib/agent/tools/evidence-store.ts`, `apps/web/lib/agent/actions/artifacts.ts`, `apps/web/lib/agent/answer.ts`, `apps/web/lib/research-outputs.ts`, `apps/web/lib/paper-publication.ts`, `apps/web/lib/library-dedup.ts`, API/UI.

**Data model changes:** new `ExternalSource`, `ExternalSourceSnapshot`, `ExternalEvidence`; extend `AgentEvidence` with `sourceKind` and nullable internal pointers + external fields; citation snapshot JSON version 2. No change to `ReadingReport`/`ResearchFinding` anchors; no new Paper/Report/Finding/Task/Approval table. Exact design in the lifecycle document.

**Security requirements:** workspace tenancy on every external row; server-only quote validation; content hash; no model URL trust; access checks on read; no raw HTML storage; retention limits; audit.

**Tests:** real PostgreSQL tests for search→fetch→evidence→citation; content-hash mismatch; stale/unavailable source; cross-workspace denial; duplicate source; paper save/duplicate; citation filtering; `EVIDENCE` without citation rejection; `INTERPRETATION`/`HYPOTHESIS`/`UNVERIFIED` behavior.

**Acceptance:** an external passage becomes a validated evidence handle; a finding/report can cite it; citations survive page changes via snapshots; old citations remain pinned; paper-like results save through existing Paper/Library services; non-paper sources remain external and are explicitly not Library resources.

**Risks:** schema complexity; citation JSON migration; source availability; legal/retention; duplicate semantics.

**Exit:** evidence/citation tests pass on real PostgreSQL; no duplicate canonical models; documented limitations.

### M10-E — Agentic external research workflows

**Scope:** literature discovery, gap analysis, paper comparison, follow-up; skills; evaluation harness.

**Dependencies:** M10-D.

**Code areas:** `deploy/hermes-skills/researchflow/*`, `apps/web/lib/agent/context.ts`, workflow docs, evaluation scripts/data, UI source/evidence display.

**Data model changes:** none expected; evaluation results may be files, not tables.

**Security requirements:** untrusted external content envelope; no automatic publication; approval for shared changes; query governance; per-workspace opt-in; cost budgets.

**Tests:** multi-tool DB integration with a mock external service; prompt-injection corpus; English/Persian evaluation; citation correctness; unsupported-claim rate; cancellation; failure recovery.

**Acceptance:** the four workflows run end-to-end in a controlled environment; the Agent separates evidence/interpretation/hypothesis/unverified; no unsupported `EVIDENCE`; evaluation dataset and report exist.

**Risks:** model quality/language coverage; search quality; cost; prompt injection; evaluation subjectivity.

**Exit:** workflow evaluation meets agreed thresholds; no critical security finding; docs/skills updated.

### M10-F — UI, operations and production validation

**Scope:** user-facing source/evidence panel, external research consent/settings, monitoring, load/security testing, live Hermes + service round trip, production runbook.

**Dependencies:** M10-E.

**Code areas:** `apps/web/components/agent/*`, `/w/[workspaceId]/agent`, settings, observability, deploy, docs.

**Data model changes:** possibly workspace external-research preference (or env/config), retention settings.

**Security requirements:** full threat-model review; live SSRF/prompt-injection tests; egress policy; secrets review; rate limits; incident runbook; backup/restore for ResearchFlow; no service persistence to back up.

**Tests:** Playwright approval/source UI; live Hermes OCI run; external service failure/cancel; load/concurrency; cost; log redaction; upgrade drill.

**Acceptance:** a real user can run an external literature review, inspect sources, cite evidence, save selected papers and see approvals; no cross-workspace leak; no secret leakage; known limitations documented.

**Risks:** host gaps (OCI/AppArmor/cgroup/Compose/HTTPS), live provider blocking, operational load.

**Exit:** production readiness review signed off; M10 final report; no unresolved critical/high security issue.

---

## 11. Deployment proposal

### 11.1 Topology

```mermaid
flowchart LR
  U[Researcher browser] --> RF[ResearchFlow app / worker]
  RF --> PG[(PostgreSQL canonical)]
  RF --> QD[(Qdrant derived)]
  RF --> MO[(MinIO private PDFs)]
  RF --> EMB[BGE-M3 embedding service]
  RF --> TG[Tool Gateway]
  TG --> HS[Hardened external research service]
  HS --> SX[SearXNG]
  SX --> WEB[(Public search engines)]
  HS --> WEBP[(Public pages)]
  H[Hermes sandbox] --> LP[LLM Proxy]
  H --> TG
  LP --> LLM[(Model provider)]
  H -. no direct DB/storage .-> PG
```

Key constraints:

- The hardened service is **not** reachable from the browser or the public internet.
- It has **no** PostgreSQL, Qdrant, MinIO or embedding credentials.
- It has **no** LLM key.
- ResearchFlow calls it only from the Tool Gateway (server-side).
- Hermes never calls it directly; Hermes calls the Tool Gateway.
- The service may reach the public internet only for search/fetch; it must not reach private ranges or cloud metadata.

### 11.2 Container vs host-native

ResearchFlow's production Compose explicitly supports a non-Agent app/worker stack, while the Agent runs host-native under systemd/OCI (`docker-compose.prod.yml` header). The external research service can be either:

- **Container (preferred if Docker/Podman is available):** separate `researchflow-external-research` + `searxng` services on an internal network, no published ports, read-only rootfs where possible, non-root user, dropped capabilities, seccomp/AppArmor, memory/CPU limits, healthchecks.
- **Host-native systemd (if containers are unavailable):** a dedicated unprivileged user, `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `RestrictAddressFamilies`, `IPAddressDeny` for private/metadata ranges, `MemoryMax`, `TasksMax`, `TimeoutStopSec`. Run SearXNG as a separate process/user.

The host constraints from earlier milestones (Docker/Podman may not be available; AppArmor/cgroup/Compose gaps) mean the deployment must be validated on the actual host, not assumed.

### 11.3 Runtime requirements (planning estimates, not measured)

| Component | CPU | Memory | Disk | Notes |
|---|---|---|---|---|
| Search/fetch service (no browser) | 0.25–1 vCPU | 256–768 MB | ephemeral temp only | Node process + HTML parsing; concurrency-capped |
| Search/fetch service with a hardened JS renderer | 1–2 vCPU | 2–4 GB | ephemeral temp only | Only if static extraction is insufficient; separate sandbox |
| SearXNG | 0.25–1 vCPU | 256–512 MB | small cache/limiter state | Separate process/user; no published port |
| Optional Redis/cache | 0.25 vCPU | 128–256 MB | small | Not required for M10-B; do not add without a measured need |

These are capacity-planning ranges to be validated in M10-B. They are not benchmarks. The service must have hard memory/CPU/PID limits, a request concurrency cap, and a bounded queue or immediate 429 when saturated.

### 11.4 Network and provider requirements

- **Direct internet:** yes for the search/fetch service. SearXNG must reach public search engines; the fetch path must reach public pages.
- **ResearchFlow app/worker:** no direct external search egress is required. It calls the internal service only.
- **Outbound domains:** SearXNG fans out to whatever engines are enabled. A typical set includes Google, Bing, DuckDuckGo, Brave, Qwant, Startpage, Wikipedia, arXiv, PubMed and Reddit. This is **not a stable allowlist** and must not be treated as one. If the deployment requires a fixed egress allowlist, replace the meta-search fan-out with a single search provider API (a product/provider decision).
- **Page fetch:** arbitrary public result URLs. A fixed allowlist is not possible for general web research; the SSRF policy and egress proxy are the controls, not a domain list.
- **Provider terms:** respect robots/terms, rate limits and paywalls. Prefer a provider API for production if SearXNG reliability is insufficient.
- **Model providers:** none in the recommended design. Perplexica's LLM/embedding providers are excluded; Hermes uses the ResearchFlow LLM Proxy. If someone later wants Perplexica's answer engine (not recommended), it would need a separate, explicit LLM Proxy extension and key policy; it cannot use the current sandbox-bound proxy as a service.
- **Persistence:** none required for search/fetch only. The unmodified app creates SQLite/config files; treat them as ephemeral and do not back them up as research data.

### 11.5 Persistent storage

- Recommended search/fetch-only mode: **no persistent research data**. The service is stateless; a small writable temp directory is enough.
- If the unmodified app is used, it auto-creates `data/db.sqlite` and `data/config.json`. In that case, mount an ephemeral `tmpfs` or a small volume and treat it as disposable; do not back it up as research data.
- SearXNG may have its own cache/limiter state; keep it ephemeral unless a specific need is demonstrated.
- ResearchFlow's PostgreSQL remains the only system of record for sources/evidence/citations.

### 11.6 Environment matrix (names only; no secret values)

| Variable | Owner | Purpose | Required |
|---|---|---|---|
| `EXTERNAL_RESEARCH_ENABLED` | ResearchFlow | Feature gate | Yes |
| `EXTERNAL_RESEARCH_BASE_URL` | ResearchFlow | Internal service base URL | Yes |
| `EXTERNAL_RESEARCH_INTERNAL_TOKEN` | both | Service authentication (HMAC/bearer) | Yes |
| `EXTERNAL_RESEARCH_TIMEOUT_MS` | ResearchFlow | Overall request timeout | Yes |
| `EXTERNAL_RESEARCH_MAX_QUERIES` | ResearchFlow | Per-run query cap | Yes |
| `EXTERNAL_RESEARCH_MAX_RESULTS` | ResearchFlow | Per-query result cap | Yes |
| `EXTERNAL_RESEARCH_MAX_FETCHES` | ResearchFlow | Per-run fetch cap | Yes |
| `EXTERNAL_RESEARCH_MAX_BYTES` | both | Page body cap | Yes |
| `EXTERNAL_RESEARCH_FETCH_TIMEOUT_MS` | both | Page fetch timeout | Yes |
| `EXTERNAL_RESEARCH_ALLOW_PRIVATE_NETWORK` | service | Must default `false` | Yes |
| `EXTERNAL_RESEARCH_TRUSTED_HOSTS` | service | Exact internal hosts, if ever needed | No |
| `EXTERNAL_RESEARCH_USER_AGENT` | service | Identifiable crawler UA | Yes |
| `SEARXNG_URL` | service | Internal SearXNG base URL | Yes |
| `SEARXNG_SECRET` | SearXNG | Generated secret, not the shipped default | Yes |
| `SEARXNG_LIMITER` | SearXNG | Bot/rate policy | Yes |
| `EXTERNAL_RESEARCH_LOG_LEVEL` | service | Structured log level | No |
| `EXTERNAL_RESEARCH_DATA_DIR` | service | Ephemeral data dir | No |

ResearchFlow's existing env file already has `QDRANT_*`, `EMBEDDING_SERVICE_*`, `AGENT_*`, `S3_*` and `DATABASE_URL`; the external service must receive **none** of the database/storage/embedding secrets.

### 11.7 Health, logging, monitoring, backup, upgrade

- **Health:** `GET /healthz` returning `{status:"ok", provider:"searxng", version, commit}`; no dependency details or secrets. Container/systemd healthcheck uses it.
- **Logging:** structured JSON to stdout/stderr; request id, operation, duration, outcome, host, result count; never query text, page content, tokens or provider bodies by default.
- **Metrics:** request count/latency/error by operation; fetch bytes; rate-limit hits; provider availability; queue/concurrency; no user identifiers.
- **Backup:** none for the service. ResearchFlow's PostgreSQL backup covers canonical sources/evidence/citations.
- **Upgrade:** pin upstream commit + image digest; keep the patch as a separate diff; run contract/security tests; stage canary; rollback by image digest.
- **SearXNG:** pin a commit/tag; do not clone `master` at build time; track security advisories; run with a generated secret and limiter.

---

## 12. Explicit non-goals

- No Perplexica deployment in M10-A.
- No ResearchFlow application code, Prisma schema, migration, dependency, deployment or env change in M10-A.
- No external web research executed by the Agent in M10-A.
- No second agent runtime, workflow engine, approval engine, task system, time tracker or citation service.
- No automatic trust of search results or model-generated citations.
- No production-readiness claim.

---

## 13. Unresolved questions

1. **Library scope for non-paper sources.** Should `LibraryResource` be extended to non-paper external sources, or should external sources remain attached only to reports/findings? This is a product decision for M10-D.
2. **Consent model.** Is external research enabled per workspace, per user, per conversation, or per run? Who can enable it? What notice is shown about query leakage?
3. **Provider policy.** Is SearXNG acceptable operationally, or is a single paid search API required for reliability/terms? If a provider API is chosen, Perplexica's value shrinks further.
4. **JavaScript rendering.** Is static HTML extraction sufficient for the target research sources, or is a hardened browser renderer required? If required, where does it run?
5. **Retention.** How long are external snapshots retained? Are they deleted with the run, the report, the workspace, or on a schedule?
6. **Citation graph.** Is a first-class citation relation needed for graph queries, or are JSON snapshots sufficient for the product horizon?
7. **AGPL distribution.** Will ResearchFlow distribute a combined image to customers? If yes, legal review of SearXNG AGPL obligations is required before distribution.
8. **Language coverage.** How will Persian/Arabic external search quality be evaluated when SearXNG engines have uneven language support?
9. **Cost.** What is the acceptable cost per external research session, and who pays (workspace provider key, deployment key)?
10. **Host runtime.** Is the production host able to run the service natively, or is a container runtime available? The assessment cannot assume either.

These questions do not block the architecture recommendation; they block specific M10-B/M10-D implementation choices.
