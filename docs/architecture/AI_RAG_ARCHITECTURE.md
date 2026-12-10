# AI and RAG Architecture — Verifiable, Scope-Aware Retrieval

**Status:** Proposed design (no implementation), extended by the approved 2026-11-30 hierarchical retrieval and Qdrant directions.
**Scope:** Three retrieval scopes, hierarchy-aware paper retrieval, hybrid search (lexical + Qdrant dense + relationships), structure-aware representations, embedding abstraction, citations, streaming, conversation privacy.
**Companion docs:** `DATA_MODEL.md` §4–5, §7 and §12, `DOCUMENT_INTELLIGENCE.md` §3A–3D, `QDRANT_ALIGNMENT.md`, `AGENT_RUNTIME_ARCHITECTURE.md`, `SECURITY_DESIGN.md` §11, `ARCHITECTURAL_DECISIONS.md` (ADR-011 hybrid, ADR-012 embedding scope, ADR-023 citation, ADR-029–ADR-032).

> **Phase 3 decision status (2026-11-30):** this remains design input; **no Phase 3 retrieval implementation exists** (only the T3-1 Workspace-owned document tenancy schema is implemented). The Product Owner approved **D-22** (chunks/embeddings are Workspace-owned; `Paper` remains global identity), **D-10b** (Option C: persisted per-Workspace embeddings, independent lexical + dense retrieval, RRF, lexical fallback), **D-25** (normal retrieval uses only the active version/run/chunk set; historical citations resolve separately and stay pinned), **D-26** (dependency-based retention) and **D-32** (assisted re-anchoring with mandatory user confirmation). **D-23** is an approved technical citation-coordinate standard. The current T4-1 recovery is lexical-first reranking, not independent dense retrieval, and is not completed by D-10b. **The intended vector store is Qdrant (`D-37`)**; pgvector (`D-27`/ADR-010) is superseded in direction and not approved. Collection topology/sync/re-index and formal retirement are **DECISION REQUIRED** (`D-38`). **Hierarchical paper retrieval and structure-aware representations are approved directions (`D-33`–`D-36`)**; schema/selection remain proposed. `D-21`/`D-30` remain deferred. See `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §0.1/§7–§9, P0 §0D and §0E, and `QDRANT_ALIGNMENT.md`.
>
> **Delivery status (2026-12-02):** Research Library L1a is **`PASS` for WORKSPACE-only**; `PRIVATE` is not activated and `TASK_PARTICIPANTS` is not implemented (L1b not ready/not authorized pending a finalized `TaskManager` representation). P4 is **`CLOSED WITH DOCUMENTED GATE`** (T06 decision-gated/not started). Roadmap Phase 5 (Reading Reports/Findings/Discussions) is **`PARTIAL`**: the Citation/Conversation substrate is absent, so citation attachment/resolution and AI-answer publishing remain blocked. The cross-paper Knowledge Graph (`D-12`–`D-19`) remains **`PROPOSED`** and unimplemented. Nothing in this RAG design is implemented by those statuses.
>
> **M0 status correction (2026-12-11).** The “no Phase 3 retrieval implementation exists” sentence in the historical paragraph above is stale. The current codebase implements canonical hybrid retrieval (`apps/web/lib/retrieval-v2/`), Qdrant integration, document extraction/chunking/embeddings and the M6 end-to-end search workflow. This document remains the design reference; actual code and the M0 decision package govern where they differ. The Agent conversation model is now `AgentConversation`/`AgentMessage`/`AgentRun` (not the illustrative `Conversation`/`ConversationMessage` below); see `AGENT-ARCHITECTURE-DECISIONS.md` D9 and `AGENT-IMPLEMENTATION-ROADMAP.md`.
>
> **M0-R1 note (2026-12-11).** The Agent runtime is Hermes Agent v1.0.0. Hermes does not query Qdrant or PostgreSQL directly. ResearchFlow read tools are exposed to Hermes through the ResearchFlow Tool Gateway, which calls `retrieveCanonicalV2`/the retrieval-v2 services, validates canonical citations and returns bounded results. Qdrant remains derived and never authorizes. See `HERMES-INTEGRATION-ARCHITECTURE.md` §5 and `AGENT-SECURITY-CONTRACT.md` §11.

---

## 1. Goals

1. Replace "stuff 60k chars into one prompt" with retrieval that is **grounded, scoped, and access-controlled**.
2. Three retrieval scopes: **paper**, **project**, **workspace**; within a paper, support **progressive hierarchy-aware navigation**.
3. Every answer carries **verifiable citations** (page + region + element/hierarchy provenance) that navigate the PDF.
4. Reuse the existing OpenAI-compatible LLM layer and SSE streaming; use **Qdrant** as the intended dense-vector store (`D-37`).
5. **Private conversations by default**; sharing is an explicit publish action.
6. Graceful degradation when embeddings/LLM/Qdrant/enrichment are unavailable (lexical retrieval, hierarchy traversal, cached text).
7. Never load the whole paper into context by default; combine hierarchy, lexical, dense and typed-relationship retrieval.

---

## 2. The three retrieval scopes

A single retrieval function is parameterized by `(workspaceId, scope, scopeId)` and returns allowed chunks + citations. All three go through the same access-control gate.

| Scope | `scopeId` | Allowed papers | Use case |
|---|---|---|---|
| **paper** | `paperId` | `{paperId}` if `canAccessPaper(workspaceId, paperId)` | Existing paper chat; "ask this paper" |
| **project** | `projectId` | `WorkspacePaper.projectId = projectId` AND workspace member | "What do our SOSP papers say about X?" |
| **workspace** | — (workspaceId) | all `WorkspacePaper` in the workspace (visible state) | "Across everything we track…" |

### 2.1 Access-control enforcement (single choke point)

```
buildRetrievalScope(workspaceId, scope, scopeId):
  1. assert membership(workspaceId, actor)  → else 404
  2. paperIds = query allowed paperIds per table (paper/project/workspace)
  3. return filter {
       workspaceId,
       allowedPaperIds: paperIds,
       activeDocumentVersionId / extractionRunId / chunkSetId,
       representationTypes,
       embeddingCompatibility: { model, dimensions, configFingerprint }
     }
```

- `paperIds` is computed with `canAccessPaper`'s existing channels (saved / digest / shared catalog) intersected with the scope.
- The **same helper** is used by every chat/answer route — no route hand-rolls tenant filtering or hierarchy expansion. Unit tests assert cross-tenant paper ids are never returned.
- Document-derived rows and embeddings carry `workspaceId`; the same filters are applied to Qdrant before similarity results are exposed. This is defense in depth beneath the paper-access check (`D-47`).
- Hierarchy expansion and relationship traversal accept only authorized elements from the resolved active version/run; they are bounded and never widen the paper scope.

**Research Library composition (L1a, 2026-12-02).** Saved-paper retrieval is additionally composed with the Library access resolver. L1a is **WORKSPACE-only**: any ACTIVE member may retrieve an ACTIVE `WORKSPACE` resource in the owning Workspace, and no cross-Workspace candidate may be returned. `PRIVATE` is **not activated** and `TASK_PARTICIPANTS` is **not implemented** (fail-closed), so retrieval must not invent either scope. Library access scopes are distinct from the `paper`/`project`/`workspace` retrieval scopes; Task/Project references never grant access, and `WorkspacePaper.projectId` is a filing, not an access grant. See `SECURITY_DESIGN.md` §12 and `DATA_MODEL.md` §13.

### 2A. Hierarchy-aware paper retrieval (APPROVED DIRECTION `D-33`/`D-34`; design PROPOSED)

For a paper-scoped question, retrieval should progressively explore the document rather than stuffing it:

1. **Orient:** retrieve the paper-level summary/structure (sections, counts, section paths).
2. **Select:** use lexical + dense candidates and section summaries to identify relevant sections/elements.
3. **Expand:** expand selected hierarchy branches with a bounded depth/node budget.
4. **Retrieve evidence:** fetch relevant paragraphs/passages/tables/figures/equations.
5. **Traverse relationships:** follow typed intra-document relationships (e.g. paragraph → figure, table → claim) within bounds.
6. **Cite:** return resolvable citations pinned to the source version/run, with hierarchy path and epistemic status.

Rules:

- Loading the entire paper by default is prohibited as a retrieval strategy.
- Hierarchy expansion and relationship traversal are **post-authorization** and bounded; no unbounded recursive walk.
- LLM-inferred relationships are labelled; they are not verified facts.
- The relational database is canonical; Qdrant supplies dense candidates only.
- If hierarchy is unavailable, fall back to page/chunk retrieval; if dense is unavailable, lexical + hierarchy remain.
- Document-level hierarchy/relationships are **not** the cross-paper Knowledge Graph (see `SYSTEM_ARCHITECTURE.md` §6.3).

---

## 3. Chunking strategy

Chunking remains one representation strategy, described in `DOCUMENT_INTELLIGENCE.md` §8. It is no longer the only retrieval unit.

- **Structure-aware representations** (`D-36`): paper/section summaries, paragraphs/passages, tables/table regions, figure descriptions/captions, equations/explanations, concepts/claims. Each carries element id, representation type, hierarchy/section path, document version/run and source provenance.
- **Page-preserving passages**: ~512 tokens, ~64 overlap, with `pageNumber`/`bbox`/`sectionPath`/`charStart`/`charEnd` — provenance travels with the retrieval unit.
- Tables atomic (or split by row with repeated header); headings attached as prefixes; figures/equations keep their captions/explanations and generated-vs-extracted status.
- `searchVector` (Postgres `tsvector`) maintained for lexical search; GIN-indexed.
- Not every representation is embedded independently; selection is a technical assessment (`D-36`). Hierarchy/relationship traversal may retrieve a representation without a vector.
- All representations are Workspace-owned; no cross-Workspace chunk/representation reuse (`D-22`).

---

## 4. Embedding model abstraction

`packages/core` defines a provider-agnostic interface (pure types; I/O adapters live in the worker/app):

```ts
interface EmbeddingProvider {
  readonly id: string;          // model identifier, stored on Embedding.model
  readonly dimensions: number;  // stored on Embedding.dimensions
  embed(texts: string[]): Promise<number[][]>;
  supportsBatch: boolean;
}
```

Implementations:
1. **`OpenAICompatibleEmbeddingProvider`** — calls `{baseUrl}/embeddings` via the existing `llm.ts` transport (retries, timeout, `adaptive-pool` 429 handling). Base URL / key / model resolved by `resolveLlmConfig(workspaceId)` with the new `embeddingModel` override; falls back to deployment env (`EMBEDDING_MODEL`, etc.).
2. **`LexicalOnlyProvider`** — no dense vectors; retrieval uses `tsvector` only. Used when the configured endpoint has no `/embeddings` or embedding jobs have not completed.

**Vector store:** persisted vectors are stored in **Qdrant** as a derived, rebuildable index (`D-37`); canonical embedding metadata (`model`, `dimensions`, `configFingerprint`, representation/element id, Workspace/version) remains in PostgreSQL. Qdrant collection topology, sync/re-index and rebuild are `D-38` (`QDRANT_ALIGNMENT.md`). A lexical-only provider needs no Qdrant.

**Model switching:** `model` + `dimensions` + `configFingerprint` are part of the embedding identity. Changing the model/config creates new vectors/points and never compares old and new spaces in one similarity search. Old vectors are retained/rebuildable per `D-26`/`D-38`; do not assume automatic pruning. Fully reversible by re-indexing from canonical data.

---

## 5. Hybrid retrieval

Independent candidate lists fused with **Reciprocal Rank Fusion (RRF)** (`score = Σ 1/(k + rank)`, k≈60):

1. **Dense:** Qdrant vector search (approved direction D-37; collection/payload/index design D-38), filtered by `workspaceId`, active document version/run/set, allowed `paperIds`, representation type and embedding compatibility (model/dimensions/fingerprint) **before** similarity results are exposed. Returns top-N canonical representation/chunk/element ids with scores. The historical pgvector implementation (`D-27`) is superseded in direction and must not be built.
2. **Sparse (lexical):** Postgres FTS — `websearch_to_tsquery` / `ts_rank_cd` on canonical representation/chunk text, same filters. Strong on exact terms, citations, identifiers, and CJK text where embeddings may be weak.
3. **Structure/relationship candidates (optional):** bounded hierarchy expansion and typed intra-document relationship traversal from canonical data. Not a substitute for lexical/dense recall; authorization-filtered and bounded.

**Fusion:** union by canonical representation id, RRF-rank, keep top-k (e.g. 8–12) under the context budget. Optionally boost representations directly cited by human `Citation` rows. Hierarchy expansion/relationship traversal happens after candidate selection and within explicit depth/node bounds.

**Metadata filtering** (canonical scope resolved in SQL first; Qdrant payload/pre-filter constraints applied before similarity results are exposed — exact mechanism D-38):
- `workspaceId` (mandatory), `paperId`, `projectId`, topic/research area (descendants via recursive CTE),
- active `documentVersionId`/`extractionRunId`/`chunkSetId` (never historical, never "latest by createdAt"),
- `sectionPath` prefix, page range, representation/`blockKind` (e.g. tables only),
- `documentVersion.status = ready` (never retrieve unbuilt data),
- embedding model/dimensions/fingerprint compatibility before similarity.

**Scale/topology note:** Qdrant owns dense indexing (D-37). Exact versus ANN search, collection layout, named-vector versus separate-collection strategy, payload filters, sharding and filtered-ANN quality are **open D-38 infrastructure decisions**. The historical pgvector/HNSW guidance in ADR-010 is retained as history only. Qdrant must remain rebuildable from canonical PostgreSQL data.

---

## 6. Citation representation and verification

### 6.1 Generation (model → structured citations)

- The system prompt instructs the model to answer **only from the numbered context blocks** and to attach a citation marker to each claim: `{ chunk_id, quote, page }`.
- A strict JSON schema (JSON-mode where supported) is used for the citation array; streaming tokens carry inline markers that are resolved after the stream completes.
- **Post-generation validation (never trust the model):**
  1. `chunk_id` must be in the retrieved set → else **drop** the citation.
  2. `quote` must be a substring (normalized whitespace) of the chunk's `text` (or `charStart/charEnd` must fall inside) → else drop or mark `unverified`.
  3. `page` must equal the chunk's `pageNumber` → else correct it from the chunk.
  4. Only verified citations are persisted as `Citation` rows with `sourceType=chunk` (or the applicable element/representation source), `quotedText`, `pageNumber`, `bbox`, `charStart/charEnd`, `sectionPath` and the pinned document/version/run identity.
  5. Citations to generated summaries/descriptions must also reference the underlying evidence and mark the generated content; they must not imply that a summary is verbatim source text.

### 6.2 Navigation (citation → PDF)

- Citations render as chips: `p.12 · §4.2 · "…quote…"`.
- Click → the client derives a `ScaledPosition` from the quote + page (pdfjs text-layer rects; fallback to Docling `bbox`) and calls the **existing** `registerScrollToPage` / `registerScrollToAnnotation` path (`pdf-annotator.tsx`, proven by `annotation-jump.spec.ts`).
- Citation sources may also be `annotation` (reuse a human highlight) or `paper` (coarse whole-paper reference).

### 6.3 Citation UX principles

- An answer with no verified citation says so explicitly ("I couldn't find this in the sources") rather than bluffing.
- LLM-derived findings carry `provenance=ai_assisted` and `confidence` — visible in the graph.
- Humans can publish an AI answer by converting it to a `Finding` or posting it to a `Discussion`, at which point it becomes shared, attributed content.

---

## 7. Context construction

```
system:  "You are a research assistant. Answer only from the context blocks below.
          Cite every claim with [n]. If the context doesn't answer it, say so.
          Reply in the user's language."
context:  [1] (Paper: <title>, p.12, §4.2 Methodology; element/type; extracted|inferred)
          <evidence text / table markdown / figure description / equation, with provenance>
          [2] …
history:  last 20 messages of this conversation (existing pattern, newest-first then reversed)
user:     <question>
```

- **Token budget:** reserve space for history + answer; pack representations by RRF rank until budget is hit.
- Preserve section/page/element labels and provenance in each block so the model can cite accurately.
- Tables are included as Markdown so structure survives; figure/equation descriptions are labelled generated vs extracted.
- LLM-inferred summaries/relationships are labelled; they are not presented as source text or verified fact.
- Hierarchy expansion/relationship traversal is bounded; the whole paper is not packed by default.

---

## 8. Streaming responses

- Reuse the existing SSE path (`chat/route.ts`, `"Content-Type": "text/event-stream"`).
- Stream token deltas as today; emit a **final `citations` event** with the verified citation objects (and their render metadata) once post-processing completes.
- Keep `maxDuration=300` awareness; retrieval is fast (ms), LLM streaming dominates. If the model times out, the client sees a partial answer with a "no citations verified" state.
- The `analyze` route (structured intro) keeps its first-writer-wins pattern; it can optionally attach coarse citations later.

---

## 9. Conversation persistence and privacy

- `Conversation` (workspaceId + userId + scope) and `ConversationMessage` replace `PaperChatMessage` (which lacks workspaceId — risk S5). See `DATA_MODEL.md` §7.
- **Private by default:** conversations are keyed to one user; there is no "shared conversation" row. Listing is scoped by `(workspaceId, userId)`.
- **Explicit publish:** "Publish as finding" creates a `Finding` (with copied `Citation` rows, `provenance=ai_assisted`); "Post to discussion" creates a `Discussion` anchored to a finding/report/task. Both write `AuditLog`.
- Last-20-message history is loaded per conversation; older messages remain persisted but are not re-sent (existing behavior).

---

> **M0 note (2026-12-11).** The illustrative `Conversation`/`ConversationMessage` names in this section are superseded for implementation by `AgentConversation`/`AgentMessage`/`AgentRun`. V1 conversations are bound to one Personal Agent and one Workspace; cross-Workspace conversation display is deferred. `PaperChatMessage` remains the legacy paper-chat table and is not the Agent model. Conversation history is not memory; memory scopes are `USER`, `USER_WORKSPACE` and `WORKSPACE` (shared deferred). See `AGENT-ARCHITECTURE-DECISIONS.md` D2/D9.

## 10. Degradation matrix

| Condition | Behavior |
|---|---|
| Embeddings not configured / jobs pending | Lexical (tsvector) + hierarchy retrieval; answers still cited |
| Qdrant unavailable/index stale | Lexical + hierarchy fallback; report degraded state; never fabricate dense results |
| LLM semantic enrichment unavailable | Structural hierarchy + lexical/dense retrieval still work; no generated summaries/relationships |
| Docling extraction pending/failed | `getPaperText` unpdf cache fallback (existing 4-channel chain) |
| Immediate LLM endpoint 429 | `adaptive-pool.ts` + retry; `llm_busy` response after retries (existing) |
| No verified citation | Explicit "not found in sources" answer |
| Cross-tenant / cross-Workspace query | 404 from `buildRetrievalScope`; Qdrant filters applied before exposure |
| Incompatible embedding space | Reject/filter before similarity; fall back to compatible/lexical retrieval |
| Model returns malformed citations | Invalid ones dropped; answer still streams |

---

## 11. Evaluation and tests

- **Retrieval quality (offline):** a small labeled set of (question, expected element/chunk/page) over fixture PDFs; assert expected evidence appears in top-k for each scope and for hierarchy-aware paper retrieval.
- **Hierarchy retrieval:** progressive orientation → section selection → bounded expansion → evidence → relationship traversal; no full-paper default; depth/node caps enforced.
- **Representation compatibility:** mixed model/dimension/fingerprint searches are rejected/filtered; incompatible spaces never fused.
- **Citation correctness (E2E):** every emitted citation resolves to a real element/chunk whose `quotedText` is in its source; generated summaries point to underlying evidence; click lands on the right page (extend `annotation-jump.spec.ts`).
- **Access control (unit/integration):** a member of workspace A cannot retrieve elements/chunks from workspace B via any scope or Qdrant path; Qdrant Workspace/version filters are applied before exposure.
- **Streaming (integration):** final `citations` event present and schema-valid.
- **Privacy (integration):** user A cannot list/read user B's conversations; publish creates a shared row with attribution and audit entry.
- **Acceptance criterion (Phase 4):** "every answer carries ≥1 clickable citation that lands on the exact quoted page region in the pinned PDF."
