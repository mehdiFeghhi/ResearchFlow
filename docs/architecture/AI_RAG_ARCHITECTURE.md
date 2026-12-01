# AI and RAG Architecture — Verifiable, Scope-Aware Retrieval

**Status:** Proposed design (no implementation)
**Scope:** Three retrieval scopes, hybrid search, embedding abstraction, citations, streaming, conversation privacy.
**Companion docs:** `DATA_MODEL.md` §4–5 & §7, `DOCUMENT_INTELLIGENCE.md`, `SECURITY_DESIGN.md`, `ARCHITECTURAL_DECISIONS.md` (ADR-010 pgvector, ADR-011 hybrid, ADR-012 embedding scope).

---

## 1. Goals

1. Replace "stuff 60k chars into one prompt" with retrieval that is **grounded, scoped, and access-controlled**.
2. Three retrieval scopes: **paper**, **project**, **workspace**.
3. Every answer carries **verifiable citations** (page + region) that navigate the PDF.
4. Reuse the existing OpenAI-compatible LLM layer and SSE streaming.
5. **Private conversations by default**; sharing is an explicit publish action.
6. Graceful degradation when embeddings/LLM are unavailable (lexical retrieval, cached text).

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
  3. return filter { workspaceId, documentChunk.paperId IN paperIds }
```

- `paperIds` is computed with `canAccessPaper`'s existing channels (saved / digest / shared catalog) intersected with the scope.
- The **same helper** is used by every chat/answer route — no route hand-rolls tenant filtering. Unit tests assert cross-tenant paper ids are never returned.
- Embeddings carry `workspaceId`, so the SQL `WHERE workspaceId = $current` is a second, independent barrier (defense in depth).

---

## 3. Chunking strategy

Delegated to the pure chunker described in `DOCUMENT_INTELLIGENCE.md` §8. RAG-relevant properties:

- Page-preserving chunks (~512 tokens, ~64 overlap) with `pageNumber`/`bbox`/`sectionPath`/`charStart`/`charEnd` on each — **provenance travels with the retrieval unit**.
- Tables atomic (or split by row with repeated header); headings attached as prefixes.
- `DocumentChunk.searchVector` (Postgres `tsvector`) maintained for lexical search; GIN-indexed.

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

**Model switching:** `Embedding.model` is part of the unique key. Changing the model writes new rows and prunes old ones after cutover — no vector corruption, Fully reversible.

---

## 5. Hybrid retrieval

Two independent candidate lists fused with **Reciprocal Rank Fusion (RRF)** (`score = Σ 1/(k + rank)`, k≈60):

1. **Dense:** pgvector cosine over `Embedding.vector`, filtered by `workspaceId` + allowed `paperIds`. Returns top-N chunk ids with similarity scores.
2. **Sparse (lexical):** Postgres FTS — `websearch_to_tsquery` / `ts_rank_cd` on `DocumentChunk.searchVector`, same filters. Strong on exact terms, citations, identifiers, and CJK text where embeddings may be weak.

**Fusion:** union by `chunkId`, RRF-rank, keep top-k (e.g. 8–12). Optionally boost chunks that are directly cited by human `Citation` rows (quality signal).

**Metadata filtering** (applied in SQL before ranking):
- `paperId`, `projectId`, `researchAreaId` (tree node → include descendants via recursive CTE),
- `sectionPath` prefix, page range, `blockKind` (e.g. tables only),
- `documentVersion.status = ready` (never retrieve unbuilt data).

**Scale note:** for self-hosted sizes, exact cosine with the tenant/paper filter is correct and fast. The HNSW index accelerates unfiltered/large cases; if filtered ANN quality becomes a problem, use per-workspace partial indexes or iterative index scans (ADR-010).

---

## 6. Citation representation and verification

### 6.1 Generation (model → structured citations)

- The system prompt instructs the model to answer **only from the numbered context blocks** and to attach a citation marker to each claim: `{ chunk_id, quote, page }`.
- A strict JSON schema (JSON-mode where supported) is used for the citation array; streaming tokens carry inline markers that are resolved after the stream completes.
- **Post-generation validation (never trust the model):**
  1. `chunk_id` must be in the retrieved set → else **drop** the citation.
  2. `quote` must be a substring (normalized whitespace) of the chunk's `text` (or `charStart/charEnd` must fall inside) → else drop or mark `unverified`.
  3. `page` must equal the chunk's `pageNumber` → else correct it from the chunk.
  4. Only verified citations are persisted as `Citation` rows with `sourceType=chunk`, `quotedText`, `pageNumber`, `bbox`, `charStart/charEnd`, `sectionPath`.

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
context:  [1] (Paper: <title>, p.12, §4.2 Methodology)
          <chunk text with table markdown preserved>
          [2] …
history:  last 20 messages of this conversation (existing pattern, newest-first then reversed)
user:     <question>
```

- **Token budget:** reserve space for history + answer; pack chunks by RRF rank until budget is hit.
- Preserve section/page labels in each block so the model can cite accurately.
- Tables are included as Markdown so structure survives.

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

## 10. Degradation matrix

| Condition | Behavior |
|---|---|
| Embeddings not configured / jobs pending | Lexical (tsvector) retrieval only; answers still cited |
| Docling extraction pending/failed | `getPaperText` unpdf cache fallback (existing 4-channel chain) |
| LLM endpoint 429 | `adaptive-pool.ts` + retry; `llm_busy` response after retries (existing) |
| No verified citation | Explicit "not found in sources" answer |
| Cross-tenant query | 404 from `buildRetrievalScope` |
| Model returns malformed citations | Invalid ones dropped; answer still streams |

---

## 11. Evaluation and tests

- **Retrieval quality (offline):** a small labeled set of (question, expected chunk/page) over fixture PDFs; assert expected chunks appear in top-k for each scope.
- **Citation correctness (E2E):** every emitted citation resolves to a real chunk whose `quotedText` is in its `text`; click lands on the right page (extend `annotation-jump.spec.ts`).
- **Access control (unit/integration):** a member of workspace A cannot retrieve chunks from workspace B via any scope; embeddings filtered by workspaceId.
- **Streaming (integration):** final `citations` event present and schema-valid.
- **Privacy (integration):** user A cannot list/read user B's conversations; publish creates a shared row with attribution and audit entry.
- **Acceptance criterion (Phase 4):** "every answer carries ≥1 clickable citation that lands on the exact quoted page region in the pinned PDF."
