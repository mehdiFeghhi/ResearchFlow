# Phase 3 Architecture Decision Gate — Report

**Status:** Decision gate complete — **Product Owner decisions recorded 2026-11-30; T3-0 PASS; T3-1 authorized.** The original investigation and recommendations are preserved below; the authoritative approval record is §0.1.
**Date:** 2026-11-30
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD at audit start:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** Architecture investigation, decision design and decision recording only. No schema, migration, runtime, API, UI, worker or test file was changed.

> **Original recommendation notice (preserved as history):** A recommendation is not an approval. The original report did not approve any decision. **On 2026-11-30 the Product Owner approved D-22, D-10b (Option C), D-25, D-26 and D-32; the engineering architecture process finalized D-23 as a technical standard.** See §0.1 and P0 §0D. `D-21` and `D-30` remain deferred; `D-24`, `D-28`, `D-29` and `D-31` remain technical proposals. **`D-27` is superseded in direction by approved `D-37` (Qdrant); Qdrant infrastructure is `D-38` (`DECISION REQUIRED`).** See §0.2.

---

## 0.1 — Product Owner approval record and T3-0 closure (2026-11-30)

> **Status: APPROVED — explicit Product Owner sign-off, recorded after the original gate report.** This section is authoritative for the current status of the Phase 3 decisions. The original report body is preserved as the pre-approval investigation; where a body line still says `DECISION_REQUIRED` or `DEFERRED` for one of the five decisions below, this section governs. No runtime, schema, migration, API, UI, worker or test change was made.

| Decision | Final status | Authority | Summary |
|---|---|---|---|
| **D-22** | **APPROVED** (2026-11-30) | Product Owner | Workspace-owned document representations; `Paper` remains global identity. Confirms D-06c; supersedes ADR-012's chunk-global clause. |
| **D-10b** | **APPROVED** (2026-11-30) — Option C | Product Owner | Persisted per-Workspace chunk/document-element embeddings; query embeddings on demand; independent lexical + dense retrieval; RRF; model/dimension/fingerprint filters; lexical-only fallback. Vector store is Qdrant per approved direction D-37; infrastructure remains D-38. |
| **D-23** | **APPROVED** (technical standard, 2026-11-30) | Engineering architecture | Pinned citation source; 1-based physical page; Unicode code-point offsets; PDF-point bboxes + rotation; no silent re-resolution. Not a Product Owner decision. |
| **D-25** | **APPROVED** (2026-11-30) | Product Owner | Normal retrieval uses only the active version/run/chunk set; historical citations resolve separately and stay pinned. |
| **D-26** | **APPROVED** (2026-11-30) | Product Owner | Dependency-based retention; no cleanup while a recorded dependency exists; no duration invented; permanent deletion/erasure/Workspace deletion remain future lifecycle decisions. |
| **D-32** | **APPROVED** (2026-11-30) | Product Owner | Assisted re-anchoring with mandatory user confirmation; no automatic update; original citation/source and re-anchoring history preserved. |

**T3-0 verdict: PASS.** All mandatory gate dependencies (D-22, D-10b, D-23, D-25, D-26, plus the now-approved D-32 citation behavior) are resolved. **T3-1 is authorized to begin.** `D-24`, `D-28`, `D-29` and `D-31` remain technical proposals and did not gate T3-0. **The vector-store direction is Qdrant (`D-37`); the historical pgvector proposal `D-27` is superseded in direction and must not be implemented. Qdrant infrastructure is `D-38` (`DECISION REQUIRED`) and T3-5/T3-5a depend on it.** `D-21` and `D-30` remain deferred and unapproved. Approval of a decision does not mark any implementation task complete.

---

## 0.2 — Vector-infrastructure reconciliation: Qdrant replaces pgvector (2026-11-30)

> **Status: reconciliation record. No approved Phase 3 decision is changed.** The original report below selected PostgreSQL/pgvector for the vector store. After that report, the Product Owner approved **D-37**: **Qdrant is the intended vector store**, PostgreSQL remains the canonical relational source of truth, and Qdrant is a derived, rebuildable retrieval index. **D-27 (pgvector) is `SUPERSEDED IN DIRECTION`** and was never approved or implemented. Its formal retirement and all Qdrant infrastructure details remain **`D-38` (`DECISION REQUIRED`, engineering + ops)**. See P0 §0E.2, ADR-031 and `QDRANT_ALIGNMENT.md`.

**Unchanged by this reconciliation:** D-22 (Workspace-owned document representations), D-10b (persisted per-Workspace embeddings; independent dense + lexical; RRF; compatibility filters; lexical fallback), D-23 (citation coordinates), D-25 (active-version retrieval; separate historical citation resolution), D-26 (dependency-based retention) and D-32 (user-confirmed re-anchoring).

**What is historical in this report:** the pgvector recommendation, pgvector capacity/ops analysis and any instruction to create a pgvector extension, vector column or HNSW index. Preserve them as the pre-Qdrant investigation; do not implement them.

**Qdrant technical details still open under D-38:** deployment topology; collection topology; named-vector versus separate-collection strategy; payload schema; indexing/re-indexing lifecycle; backup/recovery; PostgreSQL/Qdrant synchronization; migration and operational procedures.

**Task impact:** T3-1 is narrowed to the Workspace-owned document tenancy schema and is **independent of Qdrant deployment**. Vector-store pre-flight is separated as T3-1a. T3-5 (embedding persistence) and T3-5a (Qdrant integration) depend on the finalized D-38 design and infrastructure readiness; they do not depend on an unapproved pgvector implementation.

---

## 0.3 — T3-1 implementation update (2026-11-30)

**T3-1 is IMPLEMENTED and verified for its schema scope.** `Document`, `DocumentVersion`, the `DocumentVersionStatus` enum, the `PaperFile(ownerWorkspaceId, id)` composite unique and the composite tenant foreign keys now exist, with an additive migration and cross-tenant database tests. The full evidence is in `T3-1-IMPLEMENTATION-REPORT.md`.

Not implemented: extraction runs/pages/blocks, `ChunkSet`/`DocumentChunk`, citations, persistence of embeddings, retrieval v2, workers, Qdrant collections/indexes and the active-version/extraction/chunk pointers. `Document.currentVersionId`, `activeExtractionRunId` and `activeChunkSetId` remain T3-2 scope. No vector-store implementation was introduced.

---

## 0.4 — T3-2 implementation update (2026-12-05)

**T3-2 is IMPLEMENTED and verified for its persistence/state-machine scope, then remediated after independent audit.** `ExtractionRun`, `ExtractedPage` and `ExtractionBlock` now exist as Workspace-owned tables with composite tenant FKs. `Document.currentVersionId` and `DocumentVersion.activeExtractionRunId` are explicit pointers (the extraction pointer belongs to the immutable version, not to `Document`; `Document` selects the current version). The extraction state machine, terminal page/block/provenance immutability, new-run retry semantics, same-Workspace BackgroundTask FK, current-version READY protection, success completeness, activation eligibility and pointer atomicity are enforced in both the repository layer and the database (CHECK constraints and triggers). The full evidence is in `T3-2-IMPLEMENTATION-REPORT.md` and `T3-2-REMEDIATION-REPORT.md`.

Still not implemented: `ChunkSet`/`DocumentChunk`, `activeChunkSetId`, citations, embedding persistence, retrieval v2, workers, Docling, Qdrant collections/indexes and any extraction engine. T3-2 deliberately reuses `BackgroundTask` and does not add a second queue. No vector-store implementation was introduced.

---

## 0.5 — T3-3 implementation update (2026-12-06)

**T3-3 is IMPLEMENTED for its chunker/chunk-persistence scope.** `ChunkSet` and `DocumentChunk` now exist as Workspace-owned tables with composite tenant FKs; `DocumentVersion.activeChunkSetId` is the explicit active-generation pointer. The pure chunker lives in `packages/core/src/chunking.ts` and is Prisma-free; the rebuild service lives in `packages/db/src/chunking.ts`. The database enforces the `BUILDING → READY/FAILED` state machine, READY completeness (≥1 chunk), terminal and chunk immutability, parent-`BUILDING` write serialization, same-Workspace/same-version/same-run pointer integrity, and a `searchVector` trigger/GIN index. Chunking is page-preserving, table-atomic where the budget allows, overlaps adjacent windows, carries Unicode code-point offsets and does not cross pages in T3-3. Evidence: `T3-3-IMPLEMENTATION-REPORT.md`, `packages/core/tests/chunking.test.ts`, `packages/db/tests/chunk-persistence.db.test.ts`.

Not implemented by T3-3: embeddings/vector persistence, Qdrant collections/indexes, retrieval/RAG/citations, workers, Docling/OCR, upload/reprocess/status endpoints. T3-3 adds no queue: `BackgroundTask` remains the only executable queue. `searchVector` is populated but not queried; lexical retrieval is T3-7.

---

## 0. Verdict

| Question | Verdict |
|---|---|
| Is Phase 3 implemented? | **T3-1 only.** `Document`, `DocumentVersion`, the `DocumentVersionStatus` enum and composite tenant FKs exist. No extraction runs/pages/blocks, `ExtractionJob`, `DocumentChunk`, persisted `Embedding`, `Citation`, pgvector extension, Qdrant collection or vector index exists. |
| Is the architecture coherent enough to implement? | **Yes — the tenancy contradiction is resolved.** D-22 is approved; document entities are Workspace-owned, `Paper` remains global identity. The vector-store direction is Qdrant (D-37); infrastructure design is D-38. |
| Can Phase 3 implementation start? | **Yes — T3-0 is PASS (2026-11-30).** `D-22`, `D-10b`, `D-23`, `D-25`, `D-26` and `D-32` are resolved. **T3-1 is authorized independently of Qdrant deployment.** T3-5/T3-5a remain gated on D-38. |
| Is the current retrieval safe? | **Yes for the paths it implements**, but it is a bounded recovery substrate: lexical-first ranking with query-time dense reranking, not independent hybrid dense retrieval. |
| Approved tenancy | **Workspace-owned document representations** (Option A, D-22). Global bibliographic identity only. Cross-workspace binary deduplication is deferred (D-30), never global content authorization. |
| Approved embedding path | **Persisted per-Workspace chunk/document-element embeddings** (Option C, D-10b) with independent dense + lexical retrieval and RRF. **Qdrant is the intended vector store (D-37); infrastructure is D-38.** The historical pgvector proposal D-27 is superseded in direction. |
| Approved citation identity | Immutable `DocumentChunk` row + pinned `ExtractionRun` snapshot + page/offset/bbox coordinates (D-23). Never silently re-resolve a citation to a newer extraction (D-32). |
| Next implementation task after approval | **T3-1 — workspace-owned document tenancy schema** (additive migration, no vector backend, no handlers). Qdrant pre-flight is separated as T3-1a. |

**The contradiction is the decision.** D-06c (approved) requires private extracted text and every derived representation to remain Workspace-owned. `DATA_MODEL.md` §1 and ADR-012 currently say document chunks are global. The latter is the historical blueprint; it cannot be implemented literally without creating a cross-tenant leak. This report recommends that D-06c be confirmed as authoritative for documents, chunks and embeddings, and that ADR-012's "chunks remain global" clause be explicitly superseded in scope while its vector-scoping principle is retained.

---

## 1. Method and evidence

### 1.1 Documents read

- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/ARCHITECTURAL_DECISIONS.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/PHASE-2-CLOSURE-AUDIT.md`
- `docs/architecture/PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md`
- `docs/architecture/FUTURE-RESEARCH-LINEAGE.md`
- `docs/architecture/P4-T4-1-IMPLEMENTATION-REPORT.md`
- `docs/architecture/P4-CLOSURE-REPORT.md`
- `docs/architecture/P5-CLOSURE-REPORT.md`
- `docs/architecture/P5-T01` … `P5-T04` implementation reports
- `docs/architecture/DOCUMENT_INTELLIGENCE.md`
- `docs/architecture/AI_RAG_ARCHITECTURE.md`
- `docs/EMBEDDING_ARCHITECTURE.md`
- `docs/architecture/SECURITY_DESIGN.md`, `SYSTEM_ARCHITECTURE.md` (target context)

### 1.2 Code inspected

| Area | Evidence |
|---|---|
| Prisma schema | `packages/db/prisma/schema.prisma` (1,404 lines; 47 migration directories plus `migration_lock.toml`) |
| Paper / WorkspacePaper | `Paper`, `WorkspacePaper`, `Project` models |
| Private bytes | `PaperFile` (`ownerWorkspaceId`, `ownerWorkspacePaper` composite FK), `packages/storage/src/pdf-storage.ts`, `apps/web/lib/private-storage.ts` |
| Extraction cache | `PaperFileExtract`, `apps/web/lib/paper-text.ts`, `apps/web/lib/pdf-extract.ts` |
| Upload | `apps/web/app/api/papers/route.ts` (`storePdfBytes`) |
| Background execution | `BackgroundTask`, `apps/web/lib/background/*`, `apps/web/scripts/task-worker.ts` |
| Embeddings | `EmbeddingConfig`, `apps/web/lib/embedding/*` |
| Retrieval | `apps/web/lib/retrieval.ts`, `apps/web/lib/retrieval.db.test.ts`, `apps/web/app/api/w/[workspaceId]/retrieval/route.ts` |
| Authorization | `apps/web/lib/paper-access.ts`, `apps/web/lib/workspace-context.ts` / route helpers, `packages/core/permissions.ts` |
| Infra | `docker-compose.yml`, `docker-compose.prod.yml` (PostgreSQL 16 Alpine) |
| PDF library | `unpdf@1.6.2` type surface (`mergePages: false`, `extractTextItems`) |

### 1.3 State classification used below

1. **Implemented and verified** — present, tested, and behaviour matches the authoritative description.
2. **Implemented but incomplete** — real code exists, but a named Phase 3 property is missing.
3. **Historically implemented but obsolete** — a prior mechanism that the target supersedes.
4. **Explicitly deferred** — recorded as deferred by an approved decision.
5. **Missing** — no implementation exists.
6. **Requires Product Owner approval** — cannot be treated as settled by engineering.

> **Verification note:** this is a read-only architecture task. The classification below is based on direct code/schema inspection plus the cited implementation and closure reports. The full lint/test/E2E suites were **not** re-run for this report; no claim of a fresh green run is made here.

---

## 2. Current-state audit

### 2.1 Capability matrix

| Capability | State | Evidence and limits |
|---|---|---|
| Paper as global bibliographic identity | **Implemented and verified** | `Paper` has global unique keys (`source/sourceId`, `doi`, `arxivId`) and no `workspaceId`. Matches D-06a (metadata dedupe only). |
| Workspace↔Paper association | **Implemented and verified** | `WorkspacePaper` unique `(workspaceId, paperId)`, `state`, `projectId` with composite FK to `Project`. |
| Original PDF ownership | **Implemented and verified** | `PaperFile.ownerWorkspaceId`; composite FK to `WorkspacePaper(workspaceId, paperId)`; private S3/Blob references; `assertReferenceInWorkspace`. |
| PDF read authorization | **Implemented and verified** | Download route filters `ownerWorkspaceId`; `private-storage` rejects public URLs and cross-workspace prefixes. |
| Extracted-text cache | **Implemented but incomplete** | `PaperFileExtract` keyed `(ownerWorkspaceId, paperId)`, flat `textContent`, truncated to 100,000 chars, `mergePages: true`. No page, bbox, offsets, extractor, or version. Re-upload overwrites the same row. |
| Extraction pipeline | **Missing** | No `apps/worker`, no Docling sidecar, no extraction job, no page/block persistence. `unpdf` extraction is synchronous-on-read in `getPaperText`. |
| Page and bounding-box metadata | **Missing** | Nothing stored. `unpdf` can return per-page text and text items, but the code asks for merged text only. |
| Chunking | **Implemented but incomplete** | `apps/web/lib/embedding/chunk.ts` is deterministic and pure, but character-based, in-memory, unbounded by document structure, and not persisted. |
| Chunk identity | **Implemented but incomplete** | `retrieval.ts` derives a 32-hex `sha256(paperId:index:text)` per call. It is reproducible only for identical input and is not a citation identity. |
| Embedding generation | **Implemented but incomplete** | `EmbeddingConfig` + provider client + `embedding.generate` task exist. Vectors are validated then discarded; only a checksum is returned. |
| Embedding persistence | **Deferred at audit time; now approved** | D-10a approved "defer vector persistence". `D-10b` was `DEFERRED` at audit time and was **approved on 2026-11-30** (Option C); see §0.1. Pgvector store detail remains D-27. |
| Retrieval | **Implemented but incomplete** | Paper/workspace/project scopes, active membership, bounded candidates, lexical scoring, optional query-time dense rerank, RRF. No independent dense candidate generation. |
| RRF | **Implemented but incomplete** | `reciprocalRankFusion` exists, but dense rank is computed only over the top 24 lexical candidates. |
| Citation resolution | **Missing** | No `Citation` model, no resolver, no page/bbox. P5 closure marks citation attachment/resolution **BLOCKED**. |
| Conversation / AI provenance | **Missing (Phase 4)** | Only legacy `PaperChatMessage` exists; no `Conversation`/`ConversationMessage`, no publish-to-finding path with copied citations. |
| Background worker | **Implemented and suitable** | `BackgroundTask`, conditional claim, retries/backoff, workspace guard, task policy registry, standalone worker. |
| Vector store / Qdrant | **Missing** | No Qdrant deployment, collection or index. The historical pgvector proposal (D-27) was never implemented and is superseded in direction; Qdrant infrastructure is D-38. |
| Authorization helpers | **Implemented and verified** | `canAccessPaper`, workspace context, membership checks, 404-not-403 convention. |

### 2.2 What is genuinely safe today

- Retrieval is workspace-scoped: `assertActiveMember`, workspace-qualified project lookup, `PaperFileExtract` filtered by `ownerWorkspaceId`, and `canAccessPaper` for paper scope.
- Private bytes are not served by object URL; reads go through authenticated routes with an ownership check.
- Project scope never falls back to workspace scope; foreign/missing IDs are 404.
- Archived Project retrieval matches D-20: visible filings remain readable and retrievable; filing is rejected at the API layer.
- Background tasks re-verify workspace context at execution (`workspace-guard`, task policy registry).

### 2.3 What is historically implemented but obsolete for Phase 3

| Item | Why obsolete |
|---|---|
| `PaperFileExtract` as the retrieval source | Flat, truncated, page-less, version-less. It can remain a fallback, but it cannot anchor citations. |
| `PaperFile.status` as extraction truth | The Phase 3 target needs version/run state; `PaperFile.status` only says whether bytes were stored. |
| In-memory `chunkWithOffsets` | It cannot be reproduced after text changes and has no persistent identity. |
| `ExtractionJob` as a second queue | The repository already has `BackgroundTask`; a parallel job table would duplicate claim/retry/idempotency and risk divergent state. |
| `LlmConfig.embeddingModel` / deployment `EMBEDDING_MODEL` | The actual implementation uses `EmbeddingConfig` per workspace, with destination-bound encrypted keys and no env fallback. The blueprint text is stale. |

### 2.4 What requires Product Owner approval

| Item | Existing decision | Status |
|---|---|---|
| Persisted embeddings / independent dense retrieval | D-10a deferred it; D-10b is the activation trigger | **RESOLVED — APPROVED (D-10b, 2026-11-30, Option C)** |
| Retrieval over current vs historical document versions | No decision at audit time | **RESOLVED — APPROVED (D-25, 2026-11-30)** |
| Retention/deletion of superseded chunks and citations | No decision at audit time | **RESOLVED — APPROVED (D-26, 2026-11-30, dependency-based; lifecycle details future)** |
| Confirm document derived-data tenancy | D-06c already prohibits cross-tenant derived data; ADR-012 contradicted it | **RESOLVED — APPROVED (D-22, 2026-11-30)** |
| Superseded-citation display and re-anchor UX | ADR-015 covers navigation, not version staleness | **RESOLVED — APPROVED (D-32, 2026-11-30)** |

---

## 3. Contradictions and missing decisions

### C1 — Global document entities vs approved Workspace ownership (HIGH)

`DATA_MODEL.md` §1 states:

> `Paper`, `Document`, `DocumentVersion`, `DocumentChunk`, `ExtractionJob` … are **global** — content-addressed and shared across workspaces.

D-06c (approved 2026-11-22) states that the private-object rule extends to **extracted text, parsed representations, snapshots, thumbnails and every cached or duplicated representation**. `PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md` F3 already flags that implementing the blueprint literally would let Workspace B retrieve chunks derived from Workspace A's private upload of the same global `Paper`.

**Resolution:** document representations are Workspace-owned. `Paper` remains global bibliographic identity. See §4 and D-22.

### C2 — ADR-012 says chunks are global

ADR-012 ("Embeddings are workspace-scoped") correctly requires `Embedding.workspaceId`, but adds: "Chunks remain global (extract once); only the vectors are per-tenant." That sentence is incompatible with D-06c for private uploads.

**Resolution:** retain ADR-012's vector-scoping principle; supersede its chunk-global clause. ADR-022 (approved 2026-11-30, D-22) records the reconciliation. ADR-012 is not rewritten.

### C3 — Cross-workspace extraction cache in the pipeline blueprint

`DOCUMENT_INTELLIGENCE.md` Stage 4 proposes reusing a `ready` extraction by `sha256` across `DocumentVersion` rows. If those versions belong to different Workspaces, Workspace B receives text derived from Workspace A's private bytes. Even when B independently possesses identical bytes, the reuse leaks processing state and couples lifecycle. It is not authorized by D-06c.

**Resolution:** extraction reuse is **workspace-local only** in Phase 3. Identical public-source PDFs may be extracted independently per Workspace. Cross-tenant dedupe is deferred (D-30).

### C4 — Embedding configuration blueprint drift

`DATA_MODEL.md` §4.5 and `AI_RAG_ARCHITECTURE.md` describe `LlmConfig.embeddingModel` plus a deployment `EMBEDDING_MODEL` fallback. The repository instead has a dedicated `EmbeddingConfig` with encrypted, destination-bound keys and no env fallback. Phase 3 must use the implemented model; the blueprint text is stale.

### C5 — T4-1 is called "hybrid" but is lexical-first reranking

`retrieval.ts` computes lexical scores over all candidates, takes the top `RETRIEVAL_MAX_DENSE_CANDIDATES` (24), embeds the query and those candidates at query time, and fuses ranks. A dense-only relevant chunk that does not appear in the lexical top 24 can never be retrieved. This is **not** independent dense candidate generation and must not be described as complete hybrid dense retrieval.

### C6 — No citation or conversation substrate

P5 closure is correct: the roadmap's citation acceptance criterion cannot be met. `Citation`, `Conversation`, `ConversationMessage`, `DocumentChunk` and a resolver do not exist. T4-2/T4-3/T4-4 are blocked on Phase 3, not merely unfinished.

### C7 — Cache lifecycle is not a document lifecycle

`PaperFileExtract` is keyed by `(ownerWorkspaceId, paperId)`, not `(paperFileId, sha256, extractor)`. A re-upload overwrites the text; an OCR correction cannot coexist with the previous text; citations cannot be pinned. It also truncates at 100,000 characters, so long papers are silently incomplete.

### C8 — Two extraction truths

`PaperFile.status` (`uploaded|processing|ready|failed`) describes byte storage but is also used as a proxy for extraction readiness in places. The target needs explicit `DocumentVersion` and `ExtractionRun` states. Keep `PaperFile.status` for bytes; do not overload it.

### C9 — Duplicate queue design

The blueprint's `ExtractionJob` duplicates `BackgroundTask` (claim, lease, retries, idempotency, worker policy). Two job states would diverge. Reuse `BackgroundTask` for execution; add an `ExtractionRun` domain record for provenance/result identity.

### C10 — pgvector is not available in the current image (historical; superseded in direction)

`docker-compose.yml` and `docker-compose.prod.yml` use `postgres:16-alpine`. pgvector is not bundled. Enabling `CREATE EXTENSION vector` would require an image change (e.g. `pgvector/pgvector:pg16`) or an explicit extension install, plus a pre-flight rights check. **This analysis is historical: the approved direction is Qdrant (D-37), not pgvector. Qdrant deployment/topology/ops is D-38.**

### C11 — Paper-scope semantics are broader than library scope

`canAccessPaper` accepts saved papers, digest papers and shared conference/researcher catalog papers. `resolveWorkspaceScope` only lists `visible` `WorkspacePaper` rows. That asymmetry is intentional (public preview vs library retrieval) but must be stated. Paper scope may retrieve a public-source paper that is not in the library; it must never retrieve private bytes from another Workspace.

### C12 — No retention/deletion policy

There is no decision on when superseded chunks, pages, extraction runs or citations may be deleted. Immutability without retention is a storage leak; deletion without a policy destroys provenance. Phase 3 must not invent either.

---

## 4. Phase B — Document tenancy

### 4.1 Ownership by layer

| # | Layer | Canonical owner | Tenant boundary | Share across Workspaces? | What could be shared | Deletion / retention | Enforcement point |
|---|---|---|---|---|---|---|---|
| 1 | Logical `Paper` identity | Global bibliographic entity | None (metadata) | Yes, identity only | Title/authors/DOI/arXiv ID | Global metadata; remove only when unreferenced or by operator | `canAccessPaper`; no private fields |
| 2 | `WorkspacePaper` association | Workspace | `workspaceId` | No | Nothing | Cascade with Workspace/Paper association | Unique `(workspaceId, paperId)`; route context |
| 3 | Original uploaded PDF | Workspace (`PaperFile.ownerWorkspaceId`) | `workspaceId` | No in Phase 3 | Optional future byte dedupe only | Delete object when the owning `PaperFile` is deleted/purged | Composite FK to `WorkspacePaper`; `assertReferenceInWorkspace` |
| 4 | Document metadata | Workspace (`Document`) | `workspaceId` | No | Nothing | Cascade with `WorkspacePaper` | Composite FK `(workspaceId, paperId)` |
| 5 | Document versions | Workspace (`DocumentVersion`) | `workspaceId` | No | Nothing | Retain while cited; see D-26 | Composite FK to `Document` and `PaperFile` |
| 6 | Extraction runs/results | Workspace (`ExtractionRun`) | `workspaceId` | No | Nothing | Retain success history; prune per D-26 | Composite FK to `DocumentVersion` |
| 7 | Extracted pages/blocks | Workspace (`ExtractedPage`, `ExtractionBlock`) | `workspaceId` | No | Nothing | Cascade with run; retain if cited | Composite FK to `ExtractionRun` |
| 8 | Chunks | Workspace (`DocumentChunk`) | `workspaceId` | No | Nothing | Immutable; retain while cited | Composite FK to `ChunkSet` |
| 9 | Embeddings | Workspace (`Embedding`) | `workspaceId` | No | Nothing | Re-embed/prune on model change | Unique `(workspaceId, chunkId, model, dimensions)`; SQL filter |
| 10 | Citations | Workspace (`Citation`) | `workspaceId` | No | Nothing | Retain with owner or until retention permits | Composite FKs + owner validation |

**Sharing semantics.** Three things are routinely conflated:

- **Shared identity** — two Workspaces reference the same `Paper`. Allowed (D-06a).
- **Shared bytes** — two Workspaces read the same object. Not allowed for private uploads; optional for identical public-source bytes only under a future decision (D-30).
- **Shared access** — one Workspace's membership grants access to another's data. Never allowed.

### 4.2 Alternatives

#### Option A — Workspace-owned document representations

`Paper` stays global. `Document`, `DocumentVersion`, extraction results/pages/blocks, chunks, embeddings and citations all carry `workspaceId` and hang off `WorkspacePaper` via composite FKs.

- **Tenant isolation:** strongest; enforceable by the database.
- **Leakage risk:** low; a missing predicate returns no rows rather than another tenant's rows.
- **Storage efficiency:** lowest; identical PDFs are extracted per Workspace.
- **Deduplication:** within a Workspace only.
- **Version management:** per Workspace, independent.
- **Deletion/retention:** cascade from `WorkspacePaper`; simple.
- **Retrieval complexity:** simple; every query starts with `workspaceId`.
- **Citation integrity:** strong; citation, chunk and extraction result share a tenant.
- **Migration complexity:** additive; no data rewrite; backfill per Workspace.
- **Compatibility:** fits `WorkspacePaper`, `PaperFile`, `Project` and the existing composite-FK convention.

#### Option B — Global documents with Workspace-scoped access controls

All document entities are global; every read is gated by `canAccessPaper` and application predicates.

- **Tenant isolation:** weak; depends on every query and every future join.
- **Leakage risk:** high; one missing predicate is a private-text disclosure.
- **Storage efficiency:** highest.
- **Deduplication:** global.
- **Version management:** global versions become contested across Workspaces (who may reprocess? whose OCR wins?).
- **Deletion/retention:** a Workspace cannot delete its representation without affecting others.
- **Retrieval complexity:** high; authorize before every chunk/vector query.
- **Citation integrity:** fragile; a citation can outlive the authorizing Workspace.
- **Migration complexity:** low initially, high operationally.
- **Compatibility:** contradicts D-06c and the established tenant-FK pattern. **Reject.**

#### Option C — Global content-addressed blobs + Workspace-owned metadata and derived representations

Immutable byte blobs are deduplicated by content hash; every metadata row, version, extraction output, chunk, embedding and citation is Workspace-owned. Authorization always flows through the Workspace-owned `PaperFile`, never through the blob hash.

- **Tenant isolation:** strong for derived data; the blob layer must not be queryable by tenants.
- **Leakage risk:** low if blobs are never addressed directly; residual existence-oracle risk (does hash X exist?).
- **Storage efficiency:** highest for identical bytes.
- **Deduplication:** bytes only, not extracted text or vectors.
- **Version management:** unchanged; versions remain Workspace-owned.
- **Deletion/retention:** reference-counted blobs; more complex.
- **Retrieval complexity:** unchanged (derived data is still tenant-scoped).
- **Citation integrity:** strong.
- **Migration complexity:** medium; introduces a shared blob catalog and lifecycle.
- **Compatibility:** compatible, but not required by Phase 3.

### 4.3 Recommendation

**Recommend Option A for Phase 3, with content-addressed object keys retained as an implementation detail inside each Workspace.**

Rationale:

1. D-06c already requires it; no new product authority is needed to be safe.
2. The database can enforce it with the same composite-FK pattern already used by `Project`, `WorkspacePaper`, `PaperFile`, `Annotation` and `Comment`.
3. Duplicate extraction is a real cost, but it is bounded, measurable and preferable to a private-text disclosure.
4. Option C's byte dedupe can be added later without changing ownership if it is ever justified. It must be a separate decision (D-30), because it introduces a shared object catalog and an existence oracle.
5. Option B is rejected outright: it cannot satisfy D-06c and cannot be made safe by application discipline alone.

**Important:** content-addressed **keys** (`workspaces/{ws}/papers/{paper}/files/{sha256}.pdf`) are not global dedupe. They are per-Workspace paths. Phase 3 keeps them.

### 4.4 Enforcement rules (non-negotiable)

1. Every document-derived table carries `workspaceId NOT NULL`.
2. Every parent relationship is a composite FK `(workspaceId, parentId) → Parent(workspaceId, id)`, not a bare `parentId`.
3. Every read starts from an authorized `WorkspacePaper` or an authorized scope; no query begins at `DocumentChunk` by `chunkId` alone.
4. `PaperFile` gains `@@unique([ownerWorkspaceId, id])` so `DocumentVersion(workspaceId, paperFileId)` can be a composite FK.
5. Vector search filters `workspaceId`, `model`, `dimensions`, `configFingerprint`, and active `chunkSetId` **before** similarity.
6. Citation source FKs for `document`/`extractionRun`/`chunk`/`annotation` are tenant-composite; a `paper` source is global and access-checked through `canAccessPaper`. The polymorphic owner (`ownerType`/`ownerId`) is additionally validated in the service layer, following the existing `Comment.parent` convention.
7. Negative tests: cross-Workspace `paperId`, `documentId`, `versionId`, `chunkId`, `citationId` must all return 404, not 403 and not empty-success.

---

## 5. Phase C — Document, version and extraction architecture

### 5.1 Recommended model (names are proposals)

All rows below except `Paper` are Workspace-owned. `workspaceId` is shown only where it is structurally important.

| Entity | Purpose | Key fields | Tenancy |
|---|---|---|---|
| `Paper` (exists) | Bibliographic identity | title, authors, DOI, arXiv ID | Global |
| `WorkspacePaper` (exists) | Paper in a library | workspaceId, paperId, projectId, state | Workspace |
| `PaperFile` (exists) | Private bytes | ownerWorkspaceId, sha256, objectKey, pageCount | Workspace |
| `Document` | The Workspace's document representation of one Paper | workspaceId, paperId, currentVersionId | Workspace |
| `DocumentVersion` | One immutable byte revision + active pointers | workspaceId, documentId, version, paperFileId, sha256, status, activeExtractionRunId, activeChunkSetId | Workspace |
| `ExtractionRun` | One pipeline attempt and its provenance; a successful run is the extraction result | workspaceId, documentVersionId, kind, backgroundTaskId, engine, engineVersion, configHash, status, error, timestamps | Workspace |
| `ExtractedPage` | Page snapshot | workspaceId, extractionRunId, pageNumber, widthPt, heightPt, rotation, text, textSha256, pageLabel? | Workspace |
| `ExtractionBlock` | Structural unit used for chunking | workspaceId, extractionRunId, pageId, ord, kind, text, bbox, sectionPath, charStart, charEnd, tableMeta? | Workspace |
| `ChunkSet` | One chunking generation | workspaceId, documentVersionId, extractionRunId, chunkerVersion, configHash, status | Workspace |
| `DocumentChunk` | Immutable retrieval/citation unit | workspaceId, chunkSetId, extractionRunId, pageId, ord, kind, text, pageNumber, endPage, bbox, sectionPath, charStart, charEnd, tokenCount, searchVector, chunkKey | Workspace |
| `Embedding` | Dense vector for one chunk and model | workspaceId, chunkId, model, dimensions, configFingerprint, vector | Workspace |
| `Citation` | Verifiable source location | workspaceId, ownerType/ownerId, source FKs, page, quote, offsets, bboxes, snapshot hash | Workspace |

**Why `ExtractionRun` and not `ExtractionJob`.** `BackgroundTask` already provides durable execution, claiming, retries, backoff and idempotency. `ExtractionRun` is the domain provenance record: which engine/version produced which result, and which result is active. One concern per table.

**Why `ExtractedPage` and `ExtractionBlock`.** Pages own the immutable text snapshot and geometry. Blocks preserve headings, tables and paragraphs so re-chunking does not require re-OCR. Chunking reads blocks; citations reference chunks, which reference a page and a run.

### 5.2 Relationships

```
Paper (global)
  └── WorkspacePaper (workspace) ──< Project (workspace)
        └── Document (workspace, 1:1 with WorkspacePaper in Phase 3)
              └── DocumentVersion (workspace, 1:N)
                    ├── PaperFile (workspace-owned bytes, 1:1 per version)
                    ├── ExtractionRun (workspace, 1:N attempts)
                    │     ├── ExtractedPage (1:N)
                    │     └── ExtractionBlock (1:N)
                    └── ChunkSet (1:N generations)
                          └── DocumentChunk (1:N, immutable)
                                └── Embedding (workspace, 1:N models)
Citation (workspace) ──> DocumentChunk / ExtractedPage / ExtractionRun / Paper / Annotation
```

### 5.3 State machine

`DocumentVersion.status`

```
PENDING ──> PROCESSING ──> READY
   │             │
   └─────────────┴──────> FAILED (retryable: new ExtractionRun)
```

- `READY` means an active chunk set exists. Embedding completion is tracked separately; lexical retrieval works without dense vectors.
- `activeExtractionRunId` and `activeChunkSetId` flip in one transaction only after the new result/chunk set is complete. Old pointers remain valid until then, so reprocessing has no downtime.

`ExtractionRun.status`

```
QUEUED ──> RUNNING ──> SUCCEEDED
                 └──> FAILED (terminal; retry creates a new ExtractionRun)
```

A failed run is never returned to `RUNNING`; retry is a new `ExtractionRun` with independent provenance/idempotency and a `QUEUED` initial state. This preserves the failed attempt's immutable pages/blocks and error history.

`ChunkSet.status`

```
BUILDING ──> READY
       └──> FAILED
```

`Embedding` has no state machine; presence of rows for the current `configFingerprint` and active chunk set is the truth. Missing/stale rows degrade to lexical.

### 5.4 Direct answers

1. **Can a `WorkspacePaper` have multiple uploaded document versions?**
   Yes. `DocumentVersion` is append-only per `Document`. Phase 3 may ship only re-upload/reprocess, but the schema must not assume a single version. The active version is a pointer, not a mutation.

2. **Can a version be re-extracted with a different OCR engine?**
   Yes. A new `ExtractionRun` records engine and version; the old run and its pages remain. Multiple successful runs may coexist; one is active.

3. **Can extraction outputs coexist for the same version?**
   Yes. `ExtractionRun` + `ExtractedPage` + `ExtractionBlock` are immutable. Coexistence is required for citations and for rollback.

4. **How are failures and retries represented?**
   `BackgroundTask` carries the operational retry/lease state. `ExtractionRun` records one domain attempt, its error (sanitized), and its outcome. A failed run is terminal and is never promoted or returned to `RUNNING`. A retry creates a **new** `ExtractionRun` with a new identity/provenance and `QUEUED` status; the failed run, its pages/blocks and its error remain immutable history. Exhausted retries leave `DocumentVersion.status=FAILED` while the previous active result remains usable.

5. **How is the active extraction result selected?**
   Only by the `DocumentVersion.activeExtractionRunId` / `activeChunkSetId` pointers, updated transactionally after success. Retrieval never infers "latest by createdAt". T3-2 remediation enforces this and protects completed snapshots against later INSERT/UPDATE/DELETE.

6. **Can a previously active extraction be superseded without losing historical citations?**
   Yes. Superseding flips pointers; it never deletes the old pages, blocks, chunks or embeddings. Citations remain pinned to their run/chunk.

7. **How do OCR corrections affect downstream chunks and citations?**
   A correction creates a new run → new blocks → new chunk set. Old chunks remain immutable. Retrieval uses the new active set. Existing citations still resolve to the old set and are marked "superseded source"; re-anchoring is an explicit user action, never automatic (D-32).

8. **How are provenance and engine versions recorded?**
   `ExtractionRun.engine`, `engineVersion`, `configHash` (model/prompt/schema options), `backgroundTaskId`, timestamps; `DocumentVersion.extractor` may denormalize the active engine for display. Store the input `sha256` on the version and the output text hash on each page.

### 5.5 Extraction engine strategy

The blueprint assumes Docling is required for page-aware blocks. The audit found a lower-risk path that does not change the target:

- `unpdf@1.6.2` supports `mergePages: false` (per-page text) and `extractTextItems` (per-item `str`, `x`, `y` in PDF coordinate space with a bottom-left origin; `width`/`height` are reported in device space and must be normalized against the page viewport before storing bboxes).
- Therefore a **page-aware, text-layer extraction** can be implemented without Docling: page text, page dimensions/rotation, and approximate per-line bboxes derived from text items.
- Docling remains the source for semantic structure (headings, section hierarchy, tables, figures) and layout-aware blocks. Its bbox is a fallback, consistent with ADR-015; text-layer rects are preferred for exact highlighting.

Recommended sequence: implement the `unpdf` page-aware fallback first (T3-4a), then the Docling sidecar (T3-4b). Both write the same `ExtractedPage`/`ExtractionBlock` contract, so switching or falling back is a worker concern, not a schema change. Scanned/no-text pages degrade to page-only citations.

---

## 6. Phase D — Chunk identity and retention

### 6.1 Identity layers

| Identifier | Scope | Stability | Use |
|---|---|---|---|
| `DocumentChunk.id` | Global within the database | **Immutable forever** | Canonical citation and retrieval identity |
| `(workspaceId, documentId)` | Workspace | Stable | Tenant/document anchor |
| `documentVersionId` | Version | Stable per version | Provenance and version policy |
| `extractionRunId` | Run | Stable per successful run | Pins the exact OCR/extraction output |
| `chunkSetId` | Chunking generation | Stable per generation | Groups a reproducible chunk build |
| `ord` | Chunk set | Stable within the set | Deterministic order and tie-breaks |
| `chunkKey` | Chunk set | Deterministic for identical inputs | Idempotency, debugging, duplicate detection |
| `searchVector` | Chunk row | Derived | Lexical index; not an identity |

`chunkKey` is `sha256(chunkerVersion | extractionRunId | pageNumber | ord | sectionPath | charStart | charEnd | text)`. It is **not** the citation identity. Content hashes alone cannot solve identity: identical text can occur on different pages, offsets change when OCR changes, and a rebuilt set legitimately produces different boundaries.

### 6.2 Immutability rules

- `ExtractedPage.text`, `ExtractionBlock.text/bbox/offsets`, and `DocumentChunk.text/offsets/bbox` are write-once.
- Corrections create a new run/set; they never update a row that a citation may reference.
- `ord` never changes within a set.
- Deleting a chunk that has a live citation is prohibited by policy (and by `Restrict` where feasible).

### 6.3 Direct answers

1. **Is a chunk immutable after creation?** Yes. Text, offsets, bbox and ord are frozen.
2. **What happens when OCR output changes?** New `ExtractionRun` → new pages/blocks → new `ChunkSet` → new chunks. Old rows remain.
3. **What happens when chunk boundaries change?** New `chunkerVersion` and `ChunkSet`; no in-place re-chunk.
4. **Can a citation resolve to a superseded chunk?** Yes, by design. It is pinned to the old chunk/run and flagged as superseded.
5. **How are old chunks retained?** Retained while referenced by a citation or while the version is within retention. Hard deletion requires D-26.
6. **Can two chunks represent the same page region?** Yes: overlapping windows within a set, and different generations across sets. They have different IDs and `ord` values.
7. **What is the canonical source identity for retrieval results?** `workspaceId + DocumentChunk.id`, with `documentVersionId`, `extractionRunId`, `chunkSetId`, `pageNumber` and offsets carried alongside.

### 6.4 Parent/child, sections, tables, multimodality

- **Parent-child chunks:** not required in Phase 3. `sectionPath` plus `ord` covers navigation. A `parentChunkId` can be added later, additively, with the same immutability rule.
- **Section hierarchy:** carried as `sectionPath` on blocks and chunks; derived from Docling headings or a conservative line-pattern fallback.
- **Overlap:** explicit overlap (~64 tokens) is allowed; it is not duplication for citation purposes because each chunk has a distinct ID and offsets.
- **Tables:** atomic when within budget; otherwise split by row with repeated header, inheriting the table bbox. Store `blockKind=table` and optional `tableMeta`.
- **Multimodal:** Phase 3 is text-first. Figure images/thumbnails are an optional enhancement; caption text may be stored as `blockKind=figure`. Do not claim figure-region citations until artifact storage exists.

### 6.5 Deterministic IDs vs persisted IDs

**Recommendation: persisted `DocumentChunk.id` is the canonical identity; deterministic `chunkKey` is a reproducibility helper.** A deterministic ID derived only from content+coordinates would be unstable across re-extraction (text changes), would collide for repeated text, and would make citation identity depend on an algorithm version. Persisted IDs let the system keep history while allowing re-chunking.

---

## 7. Phase E — Embedding persistence and D-10b

### 7.1 Current truth

- `EmbeddingConfig` exists per Workspace with provider, base URL, model, dimensions, batch size, timeout and an encrypted destination-bound key.
- `embedding.generate` chunks text deterministically, calls the provider, validates vectors, returns a checksum, and discards the vectors.
- `retrieval.ts` embeds the query and the lexical top-24 candidate texts **at query time**, then reranks. It does not generate dense candidates independently.
- There is no vector column, index, model registry or re-embedding path.
- D-10a (approved) deferred persistence; D-10b was `DEFERRED` at audit time and was **approved on 2026-11-30** (Option C). See §0.1/§7.7.

### 7.2 Alternatives

| Option | Recall | Latency/cost | Reproducibility | Infra | Verdict |
|---|---|---|---|---|---|
| **A — Query-time embeddings only** | Dense can only rerank lexical candidates; no dense-only recall | High per query; embeds document text repeatedly | Low; provider/model changes alter results | None | Keep as degraded fallback, not target |
| **B — Persisted embeddings, independent dense retrieval** | Highest | Low query cost; batch write cost | High (vectors stored) | pgvector + migration | Necessary, but incomplete without model migration/fallback |
| **C — Hybrid persistence** | Highest, with lexical guarantee | Batch write; query embeds only the query | High; versioned by model/fingerprint | pgvector + re-embed jobs | **Recommended** |

### 7.3 Recommendation

**Adopt Option C.** Persist chunk embeddings per Workspace; generate the query embedding at query time; run lexical and dense candidate generation independently; fuse with RRF; degrade to lexical when embeddings are missing, stale or failing.

This activates D-10b. **At the time of the original report, D-10b was not approved.** **Update 2026-11-30:** the Product Owner approved D-10b Option C (see §0.1/§7.7). The store is **Qdrant** (`D-37`); the historical pgvector proposal `D-27` is superseded in direction. No vector column/index or Qdrant collection/index work may proceed until the Qdrant infrastructure decision **D-38** is finalized.

### 7.4 Preventing incompatible vectors from mixing

1. `Embedding.model` and `Embedding.dimensions` are stored, and `configFingerprint = sha256(provider | normalizedBaseUrl | model | dimensions)` is stored on every row.
2. Dense retrieval filters `workspaceId`, `configFingerprint = current`, active `chunkSetId`, and allowed paper/chunk scope **before** distance computation.
3. A vector whose length differs from `dimensions` is rejected at write and ignored at read; the query vector is validated against the same value.
4. Changing the model/dimension creates new rows; it never overwrites or mixes. Old rows remain until re-embedding completes, then may be pruned under D-26.
5. Retrieval logs the fingerprint used; a mismatch degrades to lexical rather than silently comparing incomparable vectors.
6. No cross-model RRF: only one dense list per request, from the current fingerprint.

### 7.5 Vector store

**Historical recommendation (superseded in direction 2026-11-30): PostgreSQL + pgvector, in the same database, behind a narrow repository interface.** The approved direction is now **Qdrant** (`D-37`, ADR-031), with PostgreSQL remaining canonical and Qdrant a derived, rebuildable index. The pgvector analysis below is retained as history; do not implement it. Qdrant topology/sync/re-index/backup/ops is `D-38`.

- **Why not an external vector DB:** adds a second source of truth, a second backup/restore story, cross-store consistency problems with chunk deletion, and operational burden that contradicts the self-hosting goal. Scale does not justify it yet.
- **Why not app-side cosine over `Float[]`:** simple but loads all vectors and text into Node; memory and latency grow with the library, and it bypasses SQL tenant filters.
- **Why not a generic multi-backend abstraction:** premature. Define `searchDense({ workspaceId, chunkScope, model, dimensions, fingerprint, queryVector, limit })` in one repository module; **the current implementation target is Qdrant (D-37), not pgvector**. A second backend can be added behind the same function if ever needed.

**Concrete constraints:**

- **Historical pgvector operational step (do not execute):** switch to `pgvector/pgvector:pg16` and add `CREATE EXTENSION IF NOT EXISTS vector`. This is superseded in direction by Qdrant (D-37); Qdrant deployment/ops is D-38.
- Prisma represents the column as `Unsupported("vector")`; vector writes/searches use parameterized `$queryRaw`/`$executeRaw`. Metadata reads can use Prisma.
- Use `vector` **without a fixed dimension** plus `dimensions`, because Workspaces may configure different models. Exact cosine (`<=>`) with tenant/model/chunk-set filters is correct at self-hosted scale.
- HNSW requires a fixed dimension. Do **not** create one global HNSW index over mixed dimensions. If measurement justifies ANN, add per-dimension partial/expression indexes (e.g. `(embedding::vector(1536))`) or standardize a deployment dimension. Until then, exact filtered scan.
- Index the filter columns (`workspaceId`, `chunkSetId`, `model`, `dimensions`, `configFingerprint`), not just the vector.

### 7.6 Operations, cost, deletion, reproducibility

- **Write path:** one `embedding.generate` task per `(documentVersion, workspace, fingerprint)`; batch by configured size; upsert by unique key; progress via `BackgroundTask`.
- **Cost:** roughly `4 × dimensions` bytes per vector plus row overhead. 1,536 dimensions ≈ 6 KB/chunk; 10,000 chunks ≈ 60 MB per Workspace. Duplicate vectors across Workspaces are accepted as the price of isolation.
- **Deletion:** cascade from chunk/version/workspace; model migration prunes old fingerprints only after the new set is complete (D-26).
- **Reproducibility:** stored vectors + fingerprint + chunker version make retrieval reproducible given the same query embedding. Provider nondeterminism at query time remains a documented caveat; log it.
- **Failure:** missing/stale/failed embeddings degrade to lexical; never block retrieval, never widen scope.

### 7.7 Decision requirement

`D-10b` — **APPROVED (2026-11-30, Option C):** persisted, Workspace-scoped chunk/document-element embeddings with independent dense retrieval and RRF, compatibility filters, lexical fallback and re-embedding on model change. **The store is Qdrant per approved direction D-37; the historical pgvector proposal D-27 is superseded in direction and must not be implemented.** Qdrant collection/topology/sync/re-index/backup/ops remains **D-38 (`DECISION REQUIRED`)**; T3-5/T3-5a require the finalized D-38 design and infrastructure readiness. T4-1 remains a lexical-first recovery substrate until T3-7. See §0.1/§0.2 and P0 §0D.3/§0E.2.

---

## 8. Phase F — Citation and coordinate semantics

### 8.1 Page numbering

- **1-based physical page index** in the pinned PDF bytes, matching pdfjs `pageNumber` and the existing annotation/viewer conventions.
- **Printed page labels** (`pageLabel`, e.g. "iv", "S12") are stored on `ExtractedPage` for display only. They are never used for resolution and may be absent or wrong.
- **Missing/blank pages** still have an index; text may be empty. Citations to them are page-only.
- **Rotated pages:** store `rotation` (`0|90|180|270`) and page dimensions. Page numbers do not change with rotation.
- Page insertion/removal changes indices between versions; a citation is pinned to its version, so it does not drift.

### 8.2 Character offsets

- **Encoding:** Unicode code points, not UTF-8 bytes and not UTF-16 code units. Store `offsetEncoding = "unicode-code-point"` and a `textNormalizationVersion`.
- **Reference text:** the exact `ExtractedPage.text` snapshot of the pinned `ExtractionRun`. Chunk offsets are code-point offsets within that page snapshot; chunk-relative offsets are also stored for convenience.
- **Raw vs normalized:** store the extraction text verbatim (NUL characters removed). Normalize only for *matching* (whitespace collapse/NFKC); never rewrite offsets after storage.
- **OCR correction:** creates a new run and new offsets. Old offsets remain valid against the old snapshot.
- **Implementation note:** JavaScript `String.prototype.slice` counts UTF-16 units. Convert with `Array.from`/`codePointAt` or a tested helper. PostgreSQL `substring` counts characters (code points) for UTF-8. Add tests with astral characters and CJK.

### 8.3 Bounding boxes

- **Coordinate space:** PDF user-space points (1/72 inch), **top-left origin**, x right, y down.
- **Reference:** relative to the page's CropBox origin on the **unrotated** page. Store `pageWidthPt`, `pageHeightPt`, `rotation` with the page.
- **Conversion:** unpdf text items use a bottom-left origin, so after normalizing item `width`/`height` to page points, `y_top = pageHeight - y - height`. Record the formula and test it.
- **Normalized coordinates:** optional derived values for UI only; not canonical.
- **Rotation:** convert to display space at render time using the stored rotation; do not bake rotation into stored bboxes.
- **Multi-region:** store `bboxes: Rect[]` (1..n). A citation spanning two columns or a table has multiple rects; a single `bbox` convenience field may point to the first/union, but resolution uses the array.
- **Fidelity:** a bbox is never presented as exact if text-layer matching failed. Degrade to page-only. This preserves ADR-015.

### 8.4 Canonical citation identity and resolution

A citation stores:

| Field | Meaning |
|---|---|
| `workspaceId` | Tenant |
| `ownerType` / `ownerId` | Conversation message, finding, report or discussion (app-validated) |
| `sourceType` | `chunk` \| `annotation` \| `paper` |
| `documentId`, `documentVersionId`, `extractionRunId` | Pinned source |
| `chunkId` / `annotationId` / `paperId` | Exactly one source, matching `sourceType` |
| `extractedPageId`, `pageNumber` | Page anchor |
| `quotedText` | The exact span the model/author asserted |
| `charStart`, `charEnd` | Code-point offsets in the page snapshot |
| `bboxes` | Page-relative rects in points |
| `sectionPath` | Display breadcrumb |
| `sourceTextSha256` | Drift detector |
| `provider`, `model`, `createdAt` | Provenance |
| `resolutionStatus` | `verified` \| `page_only` \| `stale` \| `unverified` |

**Resolution algorithm (in order):**

1. Load the pinned `ExtractionRun` and `ExtractedPage`; verify `sourceTextSha256` matches the page snapshot. If not, mark `stale` and stop.
2. If `chunkId` exists, verify the quote is a substring of the chunk text after documented normalization; verify offsets fall inside the chunk and page range.
3. If chunk verification fails, search the pinned page snapshot for the quote.
4. If the quote is found, derive rects from the PDF text layer (preferred) or use stored `bboxes` (fallback); return `verified` (or `page_only` if rects fail).
5. If the quote is not found, return `stale`/`unverified`; **never** silently search another extraction or version.

**Canonical identity:** `Citation.id` plus the tuple `(workspaceId, documentVersionId, extractionRunId, chunkId)`, `quotedText`, `pageNumber`, offsets. The citation is a durable assertion about a pinned source, not a pointer that follows the latest version.

### 8.5 Behavior after re-extraction

- Existing citations keep their pinned `extractionRunId`/`chunkId`; they do not move.
- If the pinned run is no longer active, the UI marks the citation "source from an earlier extraction" and still resolves it.
- "Re-anchor to current version" is an explicit, audited user action (D-32), never a background rewrite.
- Retrieval defaults to the current version; historical citations remain resolvable through direct resolution, not retrieval.

### 8.6 Validation examples

- A citation with `pageNumber=12`, `quotedText="the gradient estimator"`, `charStart/charEnd` valid in page 12's snapshot, and `bboxes` covering the phrase → `verified`.
- A citation whose quote exists only in a newer extraction → `stale` against the pinned run; do not silently resolve.
- A citation whose page has no text layer → `page_only`; navigate to page, do not claim a region.
- A rotated page: bbox stored unrotated; renderer applies rotation; page number unchanged.

---

## 9. Phase G — Target retrieval architecture

### 9.1 Pipeline

```
Request
  → authenticate user + active membership + workspace not deleted
  → resolve scope (paper | project | workspace) to an authorized paper set
  → resolve each paper's active DocumentVersion + active ChunkSet
  → lexical candidates (Postgres FTS over DocumentChunk.searchVector)
  → dense candidates (Qdrant; Workspace/version/model/fingerprint filters before similarity; D-37/D-38)
  → union by DocumentChunk.id
  → RRF (k=60), deterministic tie-breaks
  → deduplicate (chunkId; optional near-duplicate suppression)
  → per-paper cap + global limit
  → resolve citation-ready source metadata (page, offsets, bbox, section)
  → return bounded result + degradation flag
```

### 9.2 Scope rules

| Scope | Authorization | Candidate source | Archived behavior |
|---|---|---|---|
| `paper` | `canAccessPaper(workspaceId, paperId)`; 404 if false | That paper's active version in this Workspace; if no Document, legacy fallback (D-31) or explicit empty | N/A |
| `project` | Workspace-qualified project; visible filings only; 404 if foreign/missing | Filings in the project, active versions | D-20: archived project remains readable/retrievable; no new filings |
| `workspace` | Active membership; `WorkspacePaper.state=visible` | Newest N visible papers (bounded, e.g. 25) | Archived Projects' papers remain eligible via their filings |

**Never** widen a scope on empty results. **Never** fall back from project to workspace. **Never** return a chunk whose Workspace does not match the request.

### 9.3 Version policy

**Recommendation:** retrieval uses **current active `DocumentVersion` + active `ChunkSet` only**. Historical versions are excluded from candidate generation. Historical citations resolve directly by pinned IDs.

Rationale: predictable answers, bounded cost, no duplicate near-identical chunks from multiple generations, and no silent mixing of OCR outputs. Searching all versions would require deduplication, version weighting and a product explanation; there is no requirement for it now.

This is a product decision (`D-25`), not an engineering default. **Approved by the Product Owner on 2026-11-30** (see §0.1 and P0 §0D.4); ADR-026 records it.

### 9.4 Lexical candidate generation

- Persist `DocumentChunk.searchVector` (`tsvector`) and a GIN index. Generate it from chunk text with a deterministic, language-safe configuration.
- CJK: `simple` does not segment Chinese/Japanese. Recommended approach: at write time, produce an FTS text where CJK runs are separated into individual characters (or bigrams), so `simple` indexes them; the query tokenizer does the same. This preserves the intent of the current tokenizer without adding `zhparser`/`pg_bigm`.
- Score with `ts_rank_cd` (or equivalent) and a bounded candidate limit. Keep an application-side exact-phrase boost if needed, but do not load unbounded text.
- Identifiers, citations and exact terms remain lexical strengths; this is why RRF, not dense-only, is required.

### 9.5 Dense candidate generation

- Independent top-N over `Embedding` for the current fingerprint and authorized chunk set; **not** a rerank of lexical results.
- Exact cosine (`<=>`) until an ANN index is justified. If ANN is added, apply tenant/fingerprint filters before or within the index scan (partial indexes per dimension or iterative scans).
- Dense candidate limit bounded (e.g. 100–400) and separate from the lexical limit.

### 9.6 Fusion, dedup, ranking, bounds

- `score = Σ 1/(60 + rank)` over lexical and dense lists; union by `chunkId`.
- Tie-break deterministically: score desc, `paperId`, `pageNumber`, `ord`, `chunkId`. No random or map-order dependence.
- Deduplicate by `chunkId`; optional suppression of near-identical `(paperId, pageNumber, textHash)` keeping the best rank.
- Per-paper cap (e.g. 5) prevents one paper monopolizing results; global limit max 50.
- Bounded resources: max 25 workspace papers, max 20 chunks/paper for legacy, max 400 lexical candidates, max 400 dense candidates, query length 2,000, strict timeout.
- If embeddings are unavailable/stale/failing: lexical-only, `degraded` reason, no silent widening.

### 9.7 What T4-1 does and does not satisfy

| Requirement | T4-1 recovery | Target |
|---|---|---|
| Active membership / tenant scope | Yes | Yes |
| Paper/project/workspace scopes | Yes (project added by T2-2) | Yes |
| Page-aware chunks | No | Yes |
| Persisted chunks | No | Yes |
| Independent dense candidates | No | Yes |
| RRF over independent lists | No (dense reranks lexical top-24) | Yes |
| Citation-ready offsets/bbox | No | Yes |
| Current-version policy | N/A | Yes |
| Deterministic bounded behavior | Yes | Yes |
| Lexical fallback | Yes | Yes |

**Do not describe T4-1 as complete hybrid dense retrieval.** It is a safe, bounded recovery substrate and the correct starting point.

---

## 10. Phase H — Dependency graph and implementation plan

### 10.1 Dependency graph

```
D-22 (tenancy, APPROVED) ─┐
D-10b (embedding persistence, APPROVED) ├─> T3-0 (PASS, 2026-11-30)
D-23/D-25/D-26/D-32 (citation/version/retention/UX) ┘
        │
        ├──────────────────────────────> T3-1a (Qdrant/vector-store pre-flight; D-38 inputs)
        ▼
      T3-1 (workspace-owned document tenancy schema; NO vector backend) [AUTHORIZED]
        │
        ▼
      T3-2 (extraction persistence: runs/pages/blocks)
        │
        ▼
      T3-3 (chunker core + ChunkSet/DocumentChunk schema)
        │
        ├──────────────> T3-8 (Citation schema + resolver)
        │                     │
        ▼                     │
      T3-4a (unpdf page-aware worker)
        ├──────────────> T3-4b (Docling sidecar)
        │
        ├──────────────> T3-5 (embedding persistence; D-10b approved; D-38 finalized + infra readiness)
        │                     │
        │                     ▼
        │               T3-5a (Qdrant integration: collections/indexes/sync/rebuild; D-38)
        │                     │
        ▼                     ▼
      T3-6 (upload/reprocess/status + lazy backfill)
        │
        ▼
      T3-7 (retrieval v2: independent dense + lexical + RRF)
        │
        └──────────────> T4-2 (citation validation + attach API)
                              │
                              ├─> T4-3 (SSE citations) ─> T4-5 (citation UI)
                              ├─> T4-4 (Conversation migration) ─> T5-C2 (AI-answer publish)
                              └─> T5-C1 (finding/report citation attach)
```

No cycles: chunking does not depend on embeddings; embeddings depend on chunks; retrieval depends on both; citations depend on chunks and are consumed by T4-2/T4-4; publish depends on conversation + citation.

### 10.2 Task table

| ID | Objective | Depends | Schema | Service/API | UI | Auth | Migration | Tests / acceptance | Non-goals |
|---|---|---|---|---|---|---|---|---|---|
| **T3-0** | Record the decision gate | — | none | none | none | none | none | **PASS 2026-11-30:** D-22/D-10b/D-23/D-25/D-26/D-32 statuses recorded; no implementation started | Any code |
| **T3-1** | Workspace-owned document tenancy schema (**no vector backend**) — **IMPLEMENTED 2026-11-30** | T3-0 (PASS) | `Document`, `DocumentVersion`, enums, `PaperFile` composite unique, composite tenant FKs; **no `Embedding` table, no vector column, no Qdrant collection** | Prisma client types; no routes | none | n/a | Additive; fresh-DB + existing-DB rehearsal | Composite FKs reject cross-workspace parents; migration applies on both; no data rewrite | Chunk/extraction tables; vector backend; handlers |
| **T3-1a** | Vector-store infrastructure pre-flight (Qdrant) | T3-0 (PASS); D-37 direction; D-38 assessment | none | none — evidence/decision inputs only | none | n/a | none | Confirm deployment/ops constraints, collection/payload options, sync/re-index/rebuild, backup/recovery and migration inputs for D-38 | Any Qdrant collection/index/integration; blocking T3-1 |
| **T3-2** | Extraction persistence and active pointers | T3-1 | `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, active pointers | Repository/state machine only | none | Workspace-scoped reads | Additive | State-machine tests; failed run never becomes active; old pointer remains until flip | Docling; chunking |
| **T3-3** | Chunker core + chunk persistence — **IMPLEMENTED 2026-12-06** | T3-1, T3-2 | `ChunkSet`, `DocumentChunk`, `searchVector` | Pure chunker in `packages/core`; rebuild service | none | n/a | Additive; GIN index | Determinism, page preservation, table atomicity, overlap, surrogate/CJK offsets, chunkKey stability, immutability | Embeddings; retrieval |
| **T3-4a** | Page-aware extraction worker (unpdf fallback) | T3-2, T3-3 | none | `document.extract` / `document.chunk` task handlers; page text + text-item bboxes; active flip | status badges (minimal) | Worker re-verifies workspace | New task types in policy registry | Extract fixture PDF; pages/dimensions/rotation; offsets; failure/retry; no cross-workspace reuse | Docling structure |
| **T3-4b** | Docling sidecar + structured blocks | T3-4a | none | Sidecar client; heading/table/figure normalization; bbox fallback | none | Sidecar internal-only | Compose service + health | Contract tests; table atomicity; section paths; sidecar unavailable → fallback | Figure artifact storage |
| **T3-5** | Embedding persistence implementation (metadata + write path) | T3-3, T3-4a, T3-1a; **D-10b APPROVED**; **D-38 finalized + Qdrant infrastructure readiness** | `Embedding` metadata (no pgvector column); Qdrant point reference/collection fields per D-38 | `document.embed` handler; config fingerprint; re-embed; dense search repository | none | Workspace/version/model/fingerprint filters before similarity | Additive metadata; no pgvector extension | Dimension/model mismatch rejected; idempotent upsert; re-embed; lexical fallback; no mixed vectors | Qdrant collection/index creation; external alternative stores |
| **T3-5a** | Qdrant integration (collections/indexes/sync/rebuild) | T3-5; **D-38 finalized + infrastructure readiness** | Qdrant collections/indexes (derived, rebuildable); no PostgreSQL vector column | Collection/index creation, synchronization, rebuild/re-index, reconciliation, failure/degradation | none | Workspace/version filters enforced before results | Derived index; rebuildable from PostgreSQL | Rebuild from canonical data; sync/reconciliation; tenant isolation; failure degrades to lexical; no canonical data loss | Qdrant as source of truth; PostgreSQL domain changes |
| **T3-6** | Upload/reprocess/status integration + lazy backfill | T3-4a, T3-5 | none | Enqueue on upload/save; `POST /api/papers/:id/reprocess`; status endpoint; backfill job | processing/ready/failed badges; reprocess button | Owner/admin for reprocess; member read | Data backfill enqueues, no destructive rewrite | New upload → pages ready; reprocess → new version without downtime; old citations resolve | UI redesign |
| **T3-7** | Retrieval v2 | T3-5a, T3-6 | none | Independent lexical + dense (Qdrant) + RRF; scopes; bounds; source metadata | scope selector (existing/optional) | All existing checks + D-20 | none | Labeled relevance fixtures; dense-only hit retrievable; isolation; archived project; bounded/deterministic; degradation | Chat UI rewrite |
| **T3-8** | Citation schema + resolver | T3-3 (schema), T3-4a (pages) | `Citation` + constraints/indexes | Resolver service; validation; `POST`/`GET` resolution API | none (T4-5) | Owner workspace; source must match | Additive | Quote/offset/page validation; stale detection; rotated page; CJK/astral offsets; cross-workspace 404 | AI generation; publish |
| **T4-2** | Citation validation + attach API | T3-7, T3-8 | none | Attach to finding/report/discussion/message; verify against retrieved set | citation chips (API only) | Owner/content permissions | none | Invalid/foreign citation rejected; verified citation persists; unverified marked | UI polish |
| **T4-3** | SSE citations | T4-2 | none | Stream verified citation objects; post-stream validation | streaming citation markers | same as chat | none | Partial stream + final validation; no unverified citation shown as verified | Model changes |
| **T4-4** | Conversation migration | T3-8 (owner type) | `Conversation`, `ConversationMessage`; migrate `PaperChatMessage` | Chat rewrite; private-by-default | chat panel | user-private | Data migration + backfill | Multi-membership backfill; privacy; publish hook | Shared conversations |
| **T4-5** | Citation chips + jump UI | T4-2, T4-3 | none | none | chips, page/region jump, stale badge | viewer authorization | none | E2E lands on quoted page/region; fallback page-only | Graph integration |
| **T5-C1** | Finding/report citation attach | T4-2 | none | Attach/resolve citations on research outputs | finding/report citation display | author/admin per D-11 | none | P5 citation acceptance criterion | AI publish |
| **T5-C2** | AI-answer publish | T4-2, T4-4 | none | Publish AI answer → finding/discussion with copied citations, `provenance=ai_assisted` | publish action | author + workspace visibility | none | Explicit publish only; citations copied; audit | Auto-publish |

> **T3-6 decision finalization (2026-12-09):** The T3-6 product and architecture
> decisions are approved and accepted (`D-T36-01`–`D-T36-10`). The canonical record
> is `T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md` (approved) with evidence
> in `T3-6-FINAL-DECISION-AND-PUBLICATION-REPORT.md`. T3-6 remains **upload/
> reprocess/status integration + lazy backfill**, with **no schema change** under
> the approved S3/MinIO-only scope. The T3-6 acceptance phrase **"old citations
> resolve"** is superseded by the approved wording: *"Historical document versions,
> extraction runs, chunk sets, and chunk identities remain retained and addressable
> after replacement or reprocessing, preserving the canonical substrate required by
> future citation resolution."* `Citation` schema/resolution is **T3-8**;
> conversation migration is **T4-4**. The legacy `PaperFileExtract` bridge
> **D-31 is deferred to T3-7** and is not part of T3-6.

### 10.3 Smallest coherent sequence

**Track A — pipeline (no embeddings required):**

1. T3-0 (PASS, 2026-11-30).
2. T3-1 tenancy schema (no vector backend; independent of Qdrant).
3. T3-2 extraction persistence.
4. T3-3 chunker + chunk schema.
5. T3-4a unpdf page-aware worker.
6. T3-8 citation schema + resolver → page-level citations become possible.
7. T3-4b Docling → semantic blocks, tables, better bbox.

**Track B — retrieval (Qdrant):**

8. T3-1a vector-store infrastructure pre-flight (Qdrant/D-38 inputs; may run in parallel with Track A).
9. T3-5 embedding persistence (D-10b approved; **D-38 finalized + Qdrant readiness required**).
10. T3-5a Qdrant integration (collections/indexes/sync/rebuild; **D-38**).
11. T3-6 upload/reprocess/status + backfill.
12. T3-7 retrieval v2.

**Convergence:**

11. T4-2 → T4-3 → T4-5.
12. T4-4 → T5-C2; T4-2 → T5-C1.
13. Phase 5 citation/AI acceptance.

This sequence delivers a working page-aware citation path before the riskier Docling/embedding work, and never creates a circular dependency.

### 10.4 Foundational vs optional

**Foundational:** T3-1, T3-1a, T3-2, T3-3, T3-4a, T3-5 (D-10b approved; D-38 finalized + Qdrant readiness required), T3-5a (D-38), T3-6, T3-7, T3-8, T4-2.

**Optional/enhancement:** T3-4b Docling (required for full roadmap acceptance but not for a page-level skeleton), figure/thumbnail artifacts, parent-child chunks, cross-version chunk lineage, cross-workspace blob dedupe, ANN/HNSW, searching historical versions, re-anchoring citations automatically.

### 10.5 Mapping to existing blocked work

| Existing item | New prerequisite |
|---|---|
| T4-1 completion | T3-7 (independent dense + persisted chunks); T4-1 recovery remains as fallback |
| T4-2 citation validation | T3-8 (schema/resolver) + T3-7 (retrieved set) |
| T4-3 SSE citations | T4-2 |
| T4-4 Conversation migration | T3-8 (citation owner) |
| T4-5 citation UI | T4-2 + T4-3 |
| P5 citation acceptance | T3-8 + T4-2 + T5-C1 |
| P5 AI-answer publishing | T4-4 + T4-2 + T5-C2 |

### 10.6 Exact next implementation task

**T3-1 — Workspace-owned document tenancy schema (no vector backend).**

Concretely, after T3-0 PASS (2026-11-30):

- Add `Document`, `DocumentVersion`, enums, and `PaperFile @@unique([ownerWorkspaceId, id])`.
- Add composite tenant FKs; no handlers, no routes, no UI.
- **Do not assume pgvector or create any vector column, vector index, `Embedding` table or Qdrant collection.** T3-1 must be implementable without Qdrant deployed.
- Rehearse on a fresh database and on a copy of the current database; assert no data rewrite and no destructive change.
- Add cross-tenant constraint tests.

**T3-1a — Vector-store infrastructure pre-flight (Qdrant; separate).**

- Assess Qdrant deployment topology, collection/payload options, synchronization, re-index/rebuild, backup/recovery, migration and ops constraints for **D-38**.
- Produce the evidence needed to finalize **D-38**. No collections, indexes or integration are created.
- T3-1a may run in parallel with T3-1 and does not block it.

Do **not** start with Docling, chunking or embeddings. Schema and tenancy must be correct first.

---

## 11. Decision matrix

### 11.1 Existing decisions (cited, not re-litigated)

| ID | Decision | Status | Notes |
|---|---|---|---|
| D-06 | Workspace-owned uploaded bytes and derived data | **APPROVED** (2026-11-22) | Authoritative for this report |
| D-06a | Global metadata dedupe may remain | **APPROVED** | Metadata only; never byte access |
| D-06b | Private object access; public storage prohibited | **APPROVED** | Applies to extracted text and derived artifacts |
| D-06c | Legacy public migration and derived-artifact isolation | **APPROVED** | The basis for workspace-owned document representations |
| D-07 | Workspace-scoped records + composite tenant FKs | **APPROVED** | Required for every new table |
| D-10a | Defer vector persistence | **APPROVED** (historical) | Superseded only if D-10b is activated |
| D-20 | Archived Project lifecycle and retrieval | **APPROVED** (2026-11-30) | Archived projects remain retrievable |
| D-21 | Research lineage | **DEFERRED** | Out of Phase 3 scope |
| ADR-012 | Embeddings workspace-scoped | **Accepted** | Vector-scoping retained; chunk-global clause superseded in scope by ADR-022 (approved 2026-11-30, D-22) |
| ADR-015 | Text-layer rects; Docling bbox fallback | **Accepted** | Citation coordinate standard follows it |
| ADR-014 | Private conversations; explicit publish | **Accepted** | Phase 4/5 dependency |

### 11.2 New decisions from this gate

| ID | Decision | Status | Owner | Summary |
|---|---|---|---|---|
| **D-22** | Document representations are Workspace-owned; `Paper` remains global identity | **APPROVED** (Product Owner, 2026-11-30) | Product Owner | Option A; no global chunks; composite tenant FKs |
| **D-23** | Citation coordinate and resolution standard | **APPROVED** (technical standard, engineering architecture, 2026-11-30) | Engineering architecture | 1-based physical page; code-point offsets; top-left PDF points + rotation; pinned snapshot; no silent re-resolution |
| **D-24** | Document versioning, extraction generations and active pointers | **PROPOSED** (technical; roadmap-authorized; not a T3-0 gate) | Engineering | Immutable versions/runs; pointer flip; no downtime |
| **D-25** | Retrieval uses current active versions only | **APPROVED** (Product Owner, 2026-11-30) | Product Owner | Historical citations resolve; historical chunks are not retrieved by default |
| **D-26** | Historical version retention — dependency-based | **APPROVED** (Product Owner, 2026-11-30) | Product Owner | No cleanup while a recorded dependency exists; no duration invented; lifecycle/erasure future |
| **D-27** | Vector store = PostgreSQL/pgvector, exact filtered scan first | **SUPERSEDED IN DIRECTION** by D-37 (Qdrant); never approved/implemented; formal retirement in D-38 | Engineering + ops | Historical pgvector proposal; do not implement |
| **D-28** | Reuse `BackgroundTask`; no second `ExtractionJob` queue | **PROPOSED** (technical) | Engineering | `ExtractionRun` is domain provenance, not a queue |
| **D-29** | Docling sidecar with unpdf page-aware fallback | **PROPOSED** (technical) | Engineering | Both produce the same page/block contract |
| **D-30** | Cross-workspace binary dedupe | **DEFERRED** — unchanged | Future decision | Never implies global content authorization |
| **D-31** | Legacy `PaperFileExtract` retrieval bridge | **PROPOSED** (migration/technical) | Engineering/product | Time-boxed, workspace-scoped, no citations; remove after backfill |
| **D-32** | Superseded-citation UX and explicit, user-confirmed re-anchor | **APPROVED** (Product Owner, 2026-11-30) | Product Owner | Never auto-rewrite a citation; retain original source and re-anchoring history |
| **D-10b** | Activate persisted embedding retrieval — Option C | **APPROVED** (Product Owner, 2026-11-30) | Product Owner | Persisted per-Workspace vectors; independent dense + lexical RRF; compatibility filters; lexical fallback; store direction Qdrant (D-37), infrastructure D-38 |
| **D-37** | Qdrant is the intended vector store; PostgreSQL canonical; Qdrant derived/rebuildable | **APPROVED ARCHITECTURAL DIRECTION** (Product Owner, 2026-11-30) | Product Owner | Replaces the pgvector store direction; no Qdrant implementation authorized |
| **D-38** | Qdrant deployment/collection/payload/sync/re-index/backup/ops; formal retirement of D-27/ADR-010 | **DECISION REQUIRED** (technical/infrastructure) | Engineering + ops | Required before T3-5/T3-5a; no collection/index/integration authorized |

**Current status:** `D-22`, `D-10b`, `D-25`, `D-26`, `D-32` are **APPROVED Product Owner decisions (2026-11-30)**; `D-23` is an **APPROVED technical standard**; `D-37` is an **APPROVED architectural direction**. `D-24`, `D-28`, `D-29`, `D-31` remain technical proposals; `D-27` is **superseded in direction** (not approved); `D-38` is **DECISION REQUIRED**; `D-21` and `D-30` remain deferred. See §0.1/§0.2 and P0 §0D/§0E.

### 11.3 Decision records

Each record uses the required fields. "PO" means Product Owner authorization is required; "Eng" means engineering/architecture sign-off is sufficient.

#### D-22 — Document representations are Workspace-owned

- **Context:** D-06c approved Workspace ownership of private bytes and every derived representation; `DATA_MODEL.md` §1 and ADR-012 still describe global document chunks.
- **Problem:** Implementing the blueprint literally lets Workspace B read chunks extracted from Workspace A's private upload of the same global `Paper`.
- **Alternatives:** A (Workspace-owned representations); B (global + application ACL); C (global byte blobs + Workspace-owned derived data).
- **Trade-offs:** A costs duplicate extraction per Workspace but is DB-enforceable; B is cheapest but unsafe; C improves byte storage but adds a shared blob layer and existence oracle.
- **Recommendation:** A for Phase 3; C's byte dedupe deferred (D-30).
- **Security:** Composite tenant FKs; no global chunk cache; 404 on cross-tenant access.
- **Migration:** Additive; `PaperFile` gains `@@unique([ownerWorkspaceId, id])`; per-Workspace backfill; no data rewrite.
- **Dependencies:** D-06c, D-07; unblocks T3-1.
- **PO:** **APPROVED** — Product Owner, 2026-11-30; confirms D-06c supersedes ADR-012's chunk-global clause.
- **Status:** **APPROVED (D-22, 2026-11-30).** Confirmation of the existing tenancy principle, not permission for global document sharing.

#### D-10b — Activate persisted embedding retrieval

- **Context:** D-10a deferred vector persistence; T4-1 shows a concrete retrieval need but only reranks the lexical top-24 at query time.
- **Problem:** No independent dense recall, no reusable vectors, no reproducible hybrid retrieval.
- **Alternatives:** A (query-time only); B (persisted independent dense); C (hybrid persistence with controlled model migration).
- **Trade-offs:** A has no new infra but weak recall and high query cost; B adds a derived vector store/re-embedding but is necessary; C adds migration/fallback discipline. (The original pgvector wording is historical; Qdrant is the approved direction.)
- **Recommendation:** C.
- **Security:** Tenant/model/dimension/fingerprint filters before similarity; no mixed vectors; no cross-Workspace vectors.
- **Migration:** Qdrant derived index (D-37/D-38); additive `Embedding` metadata; rebuild/re-embed on model change; lexical fallback. Historical pgvector instructions are not applicable.
- **Dependencies:** T3-3, T3-4a, T3-1a, D-38 (finalized Qdrant design + infrastructure readiness).
- **PO:** **APPROVED** — Product Owner, 2026-11-30, Option C.
- **Status:** **APPROVED (D-10b, 2026-11-30).** The store direction is Qdrant (D-37); the historical pgvector detail D-27 is superseded in direction. T3-5/T3-5a require D-38 finalization and infrastructure readiness.

#### D-23 — Citation coordinate and resolution standard

- **Context:** ADR-015 decides text-layer rects with Docling fallback; no citation model or coordinate spec exists.
- **Problem:** Page/offset/bbox ambiguity would make citations non-reproducible and silently drift after re-extraction.
- **Alternatives:** immutable snapshot; versioned coordinates; chunk-only; combination.
- **Trade-offs:** Snapshot+coordinates cost storage but preserve provenance; chunk-only loses page/region; coordinates-only break when text changes.
- **Recommendation:** Combination — pinned `ExtractionRun` snapshot + `DocumentChunk.id` + 1-based page + code-point offsets + PDF-point bboxes + rotation.
- **Security:** Server-side quote/offset validation; never trust model-supplied pages; tenant-scoped source.
- **Migration:** Additive `Citation`; no backfill (none exist).
- **Dependencies:** T3-3, T3-4a; product UX D-32 (approved).
- **PO:** Coordinate spec is technical; stale-citation UX is D-32, approved 2026-11-30.
- **Status:** **APPROVED (technical standard, D-23, 2026-11-30; engineering architecture).** Not a Product Owner decision.

#### D-24 — Document versioning and extraction generations

- **Context:** Re-upload, OCR corrections and chunker changes must not destroy history.
- **Problem:** A single mutable document row cannot preserve citations across reprocessing.
- **Alternatives:** in-place update; versioned immutable runs; copy-on-write whole document.
- **Trade-offs:** Immutable generations cost storage but preserve provenance and enable rollback.
- **Recommendation:** Immutable `DocumentVersion` + `ExtractionRun` + `ChunkSet`; active pointers flipped atomically.
- **Security:** Old rows remain tenant-scoped; no cross-tenant reuse.
- **Migration:** Additive; no destructive rewrite; lazy backfill.
- **Dependencies:** T3-1, T3-2.
- **PO:** Roadmap-authorized capability; retention remains D-26.
- **Status:** **PROPOSED.**

#### D-25 — Retrieval uses current active versions only

- **Context:** Multiple versions and generations may coexist.
- **Problem:** Retrieving all versions duplicates near-identical chunks and mixes OCR outputs.
- **Alternatives:** current only; all versions; selected versions; current + explicit historical scope.
- **Trade-offs:** Current-only is predictable and bounded; all-versions improves recall but needs dedup/weighting and a product explanation.
- **Recommendation:** Current active version/chunk set only; historical citations resolve directly by ID.
- **Security:** No scope widening; historical resolution still checks Workspace.
- **Migration:** None; policy only.
- **Dependencies:** T3-7.
- **PO:** **APPROVED** — Product Owner, 2026-11-30.
- **Status:** **APPROVED (D-25, 2026-11-30).** Policy only; T3-7 implements it.

#### D-26 — Chunk and citation retention/deletion

- **Context:** Chunks/runs are immutable and may be referenced by citations; no retention policy exists.
- **Problem:** Keeping everything forever leaks storage; deleting aggressively destroys provenance.
- **Alternatives:** keep forever; time-based purge; citation-aware purge; explicit owner deletion.
- **Trade-offs:** Citation-aware retention protects integrity but complicates cleanup; time-based is simple but unsafe for live citations.
- **Recommendation:** Retain while cited; configurable retention for uncited generations; no automatic destructive prune until policy is approved; all deletions tenant-scoped and audited.
- **Security:** Purge must verify Workspace and citation references; no cross-tenant deletion.
- **Migration:** Cleanup job only after policy; schema supports it now.
- **Dependencies:** D-23, D-25; T3-8.
- **PO:** **APPROVED** — Product Owner, 2026-11-30, dependency-based retention.
- **Status:** **APPROVED (D-26, 2026-11-30).** Retention eligibility only; permanent deletion, legal erasure, Workspace deletion and dependency-removal mechanics remain future lifecycle decisions; no purge job is authorized.

#### D-27 — Vector store is PostgreSQL/pgvector (historical; superseded in direction)

- **Context:** Embeddings need persistence and tenant-filtered similarity search.
- **Problem:** Choose storage without adding a second source of truth or an operational burden that contradicts self-hosting.
- **Alternatives:** pgvector; external vector DB; app-side cosine over arrays.
- **Trade-offs:** pgvector keeps one DB/backup/transaction boundary but needs an image/extension; external scales but adds ops/consistency; app-side is simple but unbounded.
- **Recommendation (historical):** pgvector, narrow repository interface, exact filtered cosine first.
- **Security:** SQL tenant/model/fingerprint filters; no global index that ignores tenancy. **This principle carries forward to Qdrant as pre-similarity Workspace/version/model/fingerprint filtering.**
- **Migration:** Historical pgvector instructions are **not applicable**. Qdrant is derived/rebuildable; its topology/sync/re-index/backup/ops is `D-38`.
- **Dependencies:** D-10b; superseded by D-37; retirement in D-38.
- **PO:** Engineering/ops; product approval is D-10b. Qdrant direction is D-37.
- **Status:** **SUPERSEDED IN DIRECTION by D-37 (2026-11-30); never approved and never implemented. Formal retirement in D-38.**

#### D-28 — Reuse `BackgroundTask`; no second queue

- **Context:** `BackgroundTask` already provides claim/lease/retry/idempotency; the blueprint adds `ExtractionJob`.
- **Problem:** Two job states diverge; retries and locks are duplicated.
- **Alternatives:** new `ExtractionJob`; reuse `BackgroundTask`; hybrid.
- **Trade-offs:** Reuse avoids duplication but requires a separate domain provenance row; a second queue isolates domains but doubles machinery.
- **Recommendation:** Reuse `BackgroundTask`; add `ExtractionRun` for provenance/result identity.
- **Security:** Existing workspace guard and task policy registry apply.
- **Migration:** Register new task types; no queue migration.
- **Dependencies:** ADR-003; T3-2.
- **PO:** Engineering.
- **Status:** **PROPOSED.**

#### D-29 — Docling sidecar with unpdf page-aware fallback

- **Context:** Docling provides structure/tables; unpdf provides per-page text and text-item coordinates without a sidecar.
- **Problem:** Docling-only creates a hard dependency and cold-start risk; unpdf-only lacks semantic structure.
- **Alternatives:** Docling only; unpdf only; both behind one contract.
- **Trade-offs:** Both improve resilience but add a second extraction path to test.
- **Recommendation:** Both write the same page/block contract; unpdf page-aware path first, Docling for structure/bbox fallback.
- **Security:** Sidecar internal-only, bounded payload, no user auth; SSRF rules unchanged.
- **Migration:** Compose service + health; contract tests.
- **Dependencies:** T3-4a.
- **PO:** Engineering.
- **Status:** **PROPOSED.**

#### D-30 — Cross-Workspace binary dedupe

- **Context:** Option C could deduplicate identical PDF bytes across Workspaces.
- **Problem:** Dedupe introduces a shared object catalog and an existence oracle; it must not imply shared content authorization.
- **Alternatives:** no dedupe; global content-addressed blob; per-Workspace keys.
- **Trade-offs:** Global dedupe saves storage but adds lifecycle/reference counting and oracle risk.
- **Recommendation:** Defer; keep per-Workspace keys. If revisited, authorize only through Workspace-owned `PaperFile`, never by hash.
- **Security:** Oracle mitigation, reference counting, no tenant-addressed blob API.
- **Migration:** Future; not Phase 3.
- **Dependencies:** D-22.
- **PO:** Future decision.
- **Status:** **DEFERRED.**

#### D-31 — Legacy `PaperFileExtract` retrieval bridge

- **Context:** Existing papers have cached flat text but no `Document`/chunks; a hard cutover would remove retrieval.
- **Problem:** How to serve un-backfilled papers without bypassing the new provenance model.
- **Alternatives:** hard cutover; legacy bridge; no retrieval until processed.
- **Trade-offs:** Bridge preserves continuity but can become a permanent bypass; no retrieval is safe but regresses UX.
- **Recommendation:** Time-boxed, Workspace-scoped bridge marked `legacy`, no page/bbox/citations; remove after backfill coverage and Phase 3 closure.
- **Security:** Existing `ownerWorkspaceId` scoping; no widening; no cross-tenant text.
- **Migration:** Feature flag/removal criterion; lazy backfill.
- **Dependencies:** T3-6, T3-7.
- **PO:** Product accepts temporary degraded citations.
- **Status:** **DEFERRED to T3-7.** Not part of T3-6; remains a technical proposal pending T3-7 activation.

#### D-32 — Superseded-citation UX and explicit re-anchor

- **Context:** Re-extraction creates new chunks; old citations remain pinned.
- **Problem:** Automatic re-resolution can silently point at different text; hiding old citations loses provenance.
- **Alternatives:** auto-reanchor; pin + stale badge; hide stale.
- **Trade-offs:** Stale badge preserves integrity but adds UI complexity; auto-reanchor looks fresh but can misquote.
- **Recommendation:** Pin + `stale`/`superseded` badge + explicit audited re-anchor action.
- **Security:** No silent content substitution; audit re-anchor; tenant checks.
- **Migration:** UI/API after T4-2/T4-5.
- **Dependencies:** D-23.
- **PO:** **APPROVED** — Product Owner, 2026-11-30; assisted re-anchoring with mandatory user confirmation.
- **Status:** **APPROVED (D-32, 2026-11-30).** Behavior only; matching algorithm/threshold not specified; UI/API after T3-8/T4-2/T4-5.

---

## 12. Risks

### 12.1 Security risks

| Risk | Severity | Mitigation |
|---|---|---|
| Global `DocumentChunk` leaks private extracted text across Workspaces | **Critical** | Workspace-owned tables; composite FKs; D-22 |
| Missing `workspaceId` predicate in a new query | High | Composite FKs + repository choke point + negative tests |
| Cross-workspace extraction reuse by `sha256` | High | Workspace-local reuse only; D-30 deferred |
| Vector search compares mixed models/dimensions | High | `configFingerprint` + dimensions filter + validation |
| Citation owner points to another Workspace's content | High | Tenant-composite source FKs + owner validation |
| Legacy bridge becomes permanent and bypasses page policy | Medium | Time-box, mark `legacy`, remove after backfill |
| Docling sidecar exposed publicly | High | Internal network only; no user auth; health internal |
| Citation quote injection or spoofed page | Medium | Server-side validation against pinned snapshot; never trust model output |
| Public object URL regression | High | Keep D-06 tests; no public ACLs; no persisted public URLs |

### 12.2 Migration risks

| Risk | Mitigation |
|---|---|
| Adding composite FKs locks large tables | Additive tables first; `CREATE INDEX CONCURRENTLY` where possible; rehearse on a copy |
| Prisma cannot model `vector` fully | `Unsupported("vector")` + parameterized raw SQL; test both fresh and existing DB |
| pgvector absent from `postgres:16-alpine` (historical; not the selected direction) | No pgvector implementation. Qdrant deployment/ops replaces this risk and is governed by D-38. |
| Backfill cost/time | Lazy per-paper backfill; bounded concurrency; progress via `BackgroundTask`; no flag day |
| Existing `PaperFileExtract` truncation | Keep as fallback; do not treat it as complete text; new pipeline reads bytes |
| Re-upload overwrites cache | New version/run model; never mutate old rows |
| Duplicate vectors/storage | Accept per-workspace duplication; measure; prune old fingerprints under D-26 |
| Migration ordering with `WorkspacePaper` | Reference existing composite unique keys; add missing unique indexes first |

### 12.3 Operational risks

- Docling cold start/CPU and sidecar availability; mitigate with batching, bounded concurrency, `sha256` cache **within** a Workspace, and fallback.
- Embedding provider outage/rate limits; lexical fallback and retry policy already exist.
- Storage growth from pages/blocks/vectors; monitor per-Workspace usage; retention decision.
- Worker backlog and stuck leases; existing stale-lock and retry logic; add extraction-specific metrics.
- Version skew between app and worker images; deploy together, health-check both.

### 12.4 Product risks

- Duplicate extraction per Workspace may surprise cost-sensitive users; document it as the isolation trade-off.
- "Why did my citation change?" must be answered with a stale badge, not silent movement.
- Reprocess UX must communicate "new version" vs "overwrite"; never imply destruction.
- Retention policy must be explicit before any prune job is enabled.

---

## 13. Documentation changes and git state

### 13.1 Files created

- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md` (this report).

### 13.2 Files updated

- `docs/architecture/DATA_MODEL.md` — added a Phase 3 tenancy amendment and corrected the global classification of document entities; historical blueprint text retained and marked.
- `docs/architecture/IMPLEMENTATION_PLAN.md` — replaced the label-only Phase 3 outline with the decision gate and dependency-ordered T3 sequence; updated Phase 4 dependencies.
- `docs/architecture/DEVELOPMENT_ROADMAP.md` — Phase 3 status now records the decision gate and the blocking decisions; acceptance criteria unchanged.
- `docs/architecture/P0-product-decisions.md` — added the Phase 3 decision-gate record (`D-22`–`D-32`), register rows, and change history (at the time, `D-10b` was unapproved; updated by §13.4).
- `docs/architecture/ARCHITECTURAL_DECISIONS.md` — added ADR-022 (workspace-owned document representations), ADR-023 (citation coordinates), ADR-024 (embedding persistence/vector store), ADR-025 (BackgroundTask reuse); recorded ADR-012's superseded clause without rewriting it; added unresolved-decision entries.
- `docs/architecture/DOCUMENT_INTELLIGENCE.md` — added a decision-gate note: workspace-local extraction reuse only; `BackgroundTask`/`ExtractionRun`; unpdf fallback; Docling as structure/bbox source.
- `docs/architecture/AI_RAG_ARCHITECTURE.md` — added a decision-gate note (at the time: Workspace-owned chunks/embeddings; `D-10b` not yet approved; T4-1 is lexical-first reranking; citation coordinates follow this report). Updated by §13.4.
- `docs/EMBEDDING_ARCHITECTURE.md` — added a decision-gate note (at the time: persistence deferred until `D-10b`; the Phase 3 recommendation was Option C). Updated by §13.4.

### 13.3 Git state

| Check | Before | After |
|---|---|---|
| Branch | `feat/llm-api-key-encryption` | `feat/llm-api-key-encryption` |
| HEAD | `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` | `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` |
| Staged | 0 | 0 |
| Modified tracked | 27 | 30 (27 pre-existing + 3 tracked docs updated by this task; the other 5 updated docs were already modified) |
| Untracked entries | 90 | 91 (adds this report) |
| Status entries | 117 | 121 |
| `git diff --check` | clean | clean |

> Exact counts were measured after the edits. No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was executed. No runtime file, schema, migration, test or configuration changed.

### 13.4 Follow-up documentation update — decision recording (2026-11-30)

This follow-up records the Product Owner decisions and T3-0 closure. It preserves the original report above and changes only documentation:

- `docs/architecture/P0-product-decisions.md` — added §0D (2026-11-30 Product Owner approval record for D-22, D-10b, D-25, D-26, D-32 and the D-23 technical finalization) and §0E (Qdrant direction D-37, infrastructure D-38; D-27 superseded in direction); updated §2, §15 and §19. `D-21`/`D-30` remain deferred; `D-24`/`D-28`/`D-29`/`D-31` remain technical proposals.
- `docs/architecture/ARCHITECTURAL_DECISIONS.md` — updated ADR-012, ADR-022, ADR-023, ADR-024 and ADR-025 statuses; added ADR-026 (D-25 active retrieval vs historical resolution), ADR-027 (D-26 dependency-based retention) and ADR-028 (D-32 user-confirmed re-anchoring); updated the unresolved-decision section.
- `docs/architecture/DATA_MODEL.md` — recorded the approved tenancy, embedding, retrieval-version, retention and citation semantics; retained the historical blueprint and marked superseded text.
- `docs/architecture/IMPLEMENTATION_PLAN.md` — Phase 3 status now records T3-0 PASS, the approved decisions and T3-1 authorization; **T3-1 is independent of the vector backend; T3-1a (Qdrant pre-flight) is separate; T3-5/T3-5a depend on finalized D-38.**
- `docs/architecture/DEVELOPMENT_ROADMAP.md` — Phase 3 status now records the gate closure, T3-1 independence from the vector backend, and the Qdrant/D-38 dependency for T3-5/T3-5a.
- `docs/architecture/AI_RAG_ARCHITECTURE.md`, `docs/EMBEDDING_ARCHITECTURE.md`, `docs/architecture/DOCUMENT_INTELLIGENCE.md` — decision-gate notes updated to the approved status; T4-1 remains a lexical-first recovery substrate; dense retrieval is Qdrant-directional.
- `docs/architecture/QDRANT_ALIGNMENT.md` — new reconciliation record: D-37 approved direction, D-38 open infrastructure decision, D-27 superseded in direction, canonical-versus-derived data boundaries, open engineering items and T3-1/T3-1a/T3-5/T3-5a boundaries.
- `docs/architecture/ARCHITECTURAL_DECISIONS.md` — ADR-010/ADR-011/ADR-024 store clauses marked superseded in direction; ADR-031 records the Qdrant direction and D-38 boundary.
- `docs/architecture/SYSTEM_ARCHITECTURE.md`, `docs/architecture/P4-T4-1-IMPLEMENTATION-REPORT.md`, `docs/architecture/PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md` and `docs/architecture/PHASE-2-CLOSURE-AUDIT.md` — historical pgvector statements annotated as historical/superseded in direction.
- `docs/architecture/P3-PRODUCT-DECISIONS.md` — historical D-10b statement annotated with the 2026-11-30 approval; historical findings otherwise preserved.

No runtime code, schema, migration, API, UI, worker, test, Qdrant collection/index or configuration file was changed. No implementation task is marked complete.

**Follow-up git state (2026-11-30):** branch `feat/llm-api-key-encryption`; HEAD `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`; staged 0; 31 modified tracked files and 91 untracked entries in the working tree (pre-existing P3/P4/P5 work preserved); `git diff --check` clean. No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was executed.

---

## 14. Final gate checklist

- [x] Existing contradictions documented (C1–C12).
- [x] Every foundational decision has a recommendation.
- [x] Product Owner decisions are separated from technical recommendations. **Resolution (2026-11-30):** `D-10b`, `D-22`, `D-25`, `D-26`, `D-32` are Product Owner `APPROVED`; `D-23` is an engineering-approved technical standard; `D-37` is an approved architectural direction; `D-24`, `D-28`, `D-29`, `D-31` remain technical proposals; `D-27` is superseded in direction; `D-38` is a technical/infrastructure decision required.
- [x] Phase 3 implementation sequence is coherent and acyclic.
- [x] No runtime code or database schema changed by this decision recording.
- [x] No Phase 3 implementation started; T3-0 is a decision gate, not an implementation task.
- [x] Git state preserved; no staging/commit/push/reset/clean/stash.

**Gate result (2026-11-30):** **T3-0 PASS.** The architecture investigation is complete and every mandatory gate dependency is resolved: `D-22`, `D-10b`, `D-23`, `D-25`, `D-26` and `D-32`. **T3-1 is authorized independently of Qdrant deployment.** The vector-store direction is Qdrant (`D-37`); the historical pgvector proposal `D-27` is superseded in direction and must not be implemented. **Qdrant infrastructure (D-38) must be finalized before T3-5/T3-5a; no `Embedding` vector column, Qdrant collection/index or integration is authorized by this report.** `D-21` and `D-30` remain deferred; approving an architecture decision does not mark an implementation task complete.

---

## Appendix A — Target schema sketch (illustrative, not a migration)

```prisma
// Workspace-owned document representation (Phase 3 target)
model Document {
  id               String   @id @default(cuid())
  workspaceId      String
  paperId          String
  currentVersionId String?
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  workspace        Workspace      @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  workspacePaper   WorkspacePaper @relation(fields: [workspaceId, paperId], references: [workspaceId, paperId], onDelete: Cascade)
  versions         DocumentVersion[]

  @@unique([workspaceId, paperId])
  @@unique([workspaceId, id])
  @@index([workspaceId, paperId])
}

model DocumentVersion {
  id                    String   @id @default(cuid())
  workspaceId           String
  documentId            String
  version               Int
  paperFileId           String
  sha256                String
  pageCount             Int?
  status                DocumentVersionStatus @default(PENDING)
  activeExtractionRunId String?
  activeChunkSetId      String?
  createdAt             DateTime @default(now())

  document              Document @relation(fields: [workspaceId, documentId], references: [workspaceId, id], onDelete: Cascade)
  paperFile             PaperFile @relation(fields: [workspaceId, paperFileId], references: [ownerWorkspaceId, id], onDelete: Restrict)
  runs                  ExtractionRun[]
  chunkSets             ChunkSet[]

  @@unique([documentId, version])
  @@unique([workspaceId, id])
  @@index([documentId, status])
}
```

The remaining tables follow the same pattern: `workspaceId` on every row, composite tenant FK to the parent, and no bare cross-tenant reference. `Embedding.vector` is `Unsupported("vector")` with a `dimensions` column and `configFingerprint`.

## Appendix B — Citation payload (target shape)

```json
{
  "id": "cit_...",
  "workspaceId": "ws_...",
  "ownerType": "conversation_message",
  "ownerId": "msg_...",
  "sourceType": "chunk",
  "documentId": "doc_...",
  "documentVersionId": "ver_...",
  "extractionRunId": "run_...",
  "chunkId": "chk_...",
  "extractedPageId": "pg_...",
  "pageNumber": 12,
  "quotedText": "the gradient estimator is unbiased",
  "charStart": 1840,
  "charEnd": 1878,
  "offsetEncoding": "unicode-code-point",
  "bboxes": [{ "x": 72.0, "y": 144.5, "w": 312.4, "h": 12.0 }],
  "pageWidthPt": 612,
  "pageHeightPt": 792,
  "rotation": 0,
  "sectionPath": "4.2 Methodology",
  "sourceTextSha256": "...",
  "resolutionStatus": "verified",
  "provider": "llm",
  "model": "gpt-...",
  "createdAt": "2026-11-30T12:00:00.000Z"
}
```

## Appendix C — Retrieval result (target shape)

```json
{
  "scope": "project",
  "scopeId": "prj_...",
  "query": "...",
  "mode": "hybrid",
  "degraded": null,
  "limit": 10,
  "paperCount": 7,
  "chunkCount": 412,
  "items": [
    {
      "chunkId": "chk_...",
      "documentId": "doc_...",
      "documentVersionId": "ver_...",
      "extractionRunId": "run_...",
      "paperId": "pap_...",
      "paperTitle": "...",
      "pageNumber": 12,
      "endPage": 12,
      "sectionPath": "4.2 Methodology",
      "charStart": 1840,
      "charEnd": 2100,
      "bbox": { "x": 72.0, "y": 144.5, "w": 312.4, "h": 96.0 },
      "quotedText": "the gradient estimator is unbiased",
      "score": 0.0328,
      "retrieval": "hybrid",
      "sourceStatus": "current"
    }
  ]
}
```

## Appendix D — Test matrix (minimum)

| Area | Tests |
|---|---|
| Tenancy | Cross-workspace `documentId`/`versionId`/`chunkId`/`citationId` → 404; composite FK rejects mismatched parent; no rows without `workspaceId` |
| Tenancy (DB) | Raw SQL cannot insert a child under another Workspace's parent |
| Extraction | Page count/dimensions/rotation; page text hash; failure → no active flip; retry → new run; old run retained |
| Chunking | Determinism; page preservation; table atomicity; overlap; code-point offsets (CJK, astral); chunkKey stability; immutability |
| Embeddings | Dimension/model mismatch rejected; idempotent upsert; re-embed; fingerprint filter; mixed vectors never compared; lexical fallback |
| Retrieval | Dense-only hit retrievable (proves independence); RRF ordering; deterministic tie-breaks; bounds; archived Project; scope isolation; no fallback widening |
| Citations | Quote found → verified; quote missing → stale; page-only; rotated page; offsets inside chunk/page; cross-workspace citation rejected; pinned run not rewritten |
| Migration | Fresh DB; copy of current DB; no destructive change; `git diff --check`; docs links |
