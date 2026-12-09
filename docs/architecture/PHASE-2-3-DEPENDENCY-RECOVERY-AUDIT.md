# Phase 2/3 Dependency Recovery Audit

**Status:** `AUDIT COMPLETE — PARTIAL`
**Date:** 2026-11-30
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD verified:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** Independent architecture and implementation audit only. No feature, schema, migration, API, UI or test behavior was implemented. The existing T4-1 recovery code was preserved exactly.
**Git safety:** No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed. The working tree contained substantial pre-existing P3/P4/P5 work before this audit and still does.

> **Post-audit update (2026-11-30):** OPEN-6 is **RESOLVED** (Product Owner approved Option A; `PHASE-2-CLOSURE-AUDIT.md` §5.5; P0 `D-20`) and OPEN-7 is **RESOLVED** (R-05; documentation correction applied). This audit's Phase 2/3 recovery findings remain valid; the OPEN-6/OPEN-7 entries in the open-decisions table are marked resolved. Phase 2 closure is now **PASS**.
>
> **Post-audit update — Phase 3 decisions (2026-11-30):** OPEN-1 / `D-10b` is **RESOLVED** — the Product Owner approved Option C (persisted per-Workspace embeddings, independent lexical + dense retrieval, RRF, lexical fallback; P0 §0D.3). `D-22` (Workspace-owned document representations), `D-25` (active-version retrieval), `D-26` (dependency-based retention) and `D-32` (user-confirmed re-anchoring) are also approved; `D-23` is an approved technical standard. **T3-0 is PASS and T3-1 is authorized independently of the vector backend.** The vector-store direction is **Qdrant (`D-37`)**; the historical pgvector proposal `D-27` is **superseded in direction** and must not be implemented. Qdrant infrastructure remains **`D-38` (`DECISION REQUIRED`)** and must be finalized before T3-5/T3-5a. See `QDRANT_ALIGNMENT.md`. This audit is preserved as the pre-approval record; its statements that `D-10b` is still deferred, and its pgvector implementation proposals, describe the audit date and are superseded in direction by Qdrant (`D-37`). See `QDRANT_ALIGNMENT.md`.

> **Evidence convention.** “Verified” means the statement was checked in the working tree during this audit. “Reported” means a prior report claims it and this audit did not re-execute the full suite. Targeted T4-1 unit/route tests were re-run: `apps/web/lib/retrieval.test.ts` and `apps/web/app/api/w/[workspaceId]/retrieval/route.test.ts` — **8 passed, 0 failed**. The database-backed T4-1 suite was not re-run. No code was changed to make any test pass.

> **Historical numbering notice (2026-12-09):** This document predates the 2026-11-30 Phase 3 decision gate and uses an older task numbering. In this document **"T3-6" means the embedding/vector-persistence job**. That numbering is **superseded/historical**: under the authoritative `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10, the delivered embedding work is **T3-5/T3-5a**, and **T3-6 = upload/reprocess/status integration + lazy backfill**. "T3-6" references below retain the old meaning and are preserved only as historical evidence; they do not describe current scope. See `T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md`.

---

## 1. Executive summary

### 1.1 Verdict

**PARTIAL.**

The current T4-1 recovery slice is real, tenant-safe for the paths it implements, and must be preserved. It is not a complete implementation of the authoritative T4-1 definition, and the missing prerequisites are not merely “nice to have”: they are Phase 2 and Phase 3 deliverables that were never implemented.

The audit does not find a currently exploitable cross-tenant retrieval defect in the recovery path. It does find material missing architecture and one blocking security contradiction in the **target** Phase 3 blueprint that must be resolved before Phase 3 schema is written. That is why the verdict is PARTIAL rather than FAIL: the present recovery path is safe, but blindly implementing the blueprint would create a private-content leak.

### 1.2 Top findings

| # | Finding | Severity | Effect |
|---|---|---|---|
| F1 | No `Project` model, no `WorkspacePaper.projectId`, no project API/UI, no project authorization predicate. Project scope returns `501 PROJECT_SCOPE_UNAVAILABLE`. | **HIGH** | T4-1 cannot be complete; project-scoped Conversation and any project-scoped Phase 5 publish path are blocked (paper/workspace citation work is separately blocked by Phase 3). |
| F2 | No `Document`, `DocumentVersion`, `ExtractionJob`, `DocumentChunk` or persisted `Embedding`; no pgvector extension or vector index; no Docling sidecar or `apps/worker`. | **HIGH** | No page-aware citations, no independent dense retrieval, no durable chunk identity. |
| F3 | The authoritative Phase 3 blueprint classifies `Document`/`DocumentVersion`/`DocumentChunk` as **global**, while P1/D-06 requires every private PDF, extracted text and derived representation to be **Workspace-owned and private**. | **HIGH (architecture/security)** | Implementing the blueprint literally would let Workspace B retrieve chunks derived from Workspace A's private upload of the same global `Paper`. |
| F4 | Vector persistence was explicitly deferred by approved decision D-10a. D-10b (“concrete retrieval/RAG requirement”) is still `DEFERRED`; T4-1 now demonstrates that need but no Product Owner decision has activated persistence. | **HIGH (decision gate)** | Phase 3 embedding persistence must not be treated as an ordinary implementation detail; it needs an explicit decision. |
| F5 | T4-1's report lists the bounds (25 workspace papers, 20 chunks/paper, 400 candidates, 24 dense reranks) but still describes paper/workspace scope as implemented; retrieval also reads only the 100k-character flat cache. | **MEDIUM** | “Paper scope” and “workspace scope” are bounded approximations, not complete scopes. |
| F6 | No persisted `Citation` or `Conversation`/`ConversationMessage`; no citation attach/resolve UI; no AI-answer publish path. | **HIGH** | P5 closure remains correctly PARTIAL. |
| F7 | P2 closure says “P2 complete” for a deliberately narrowed “first slice” while the roadmap's Phase 2 still requires `Project`. P3 reconciliation already flagged this (C-09), but no Product Owner decision removed `Project`. | **MEDIUM (documentation/governance)** | The code gap is real; the historical wording is misleading if read as roadmap Phase 2 completion. |

### 1.3 What is safe today

- The T4-1 route resolves the workspace from the route and re-checks active membership in the service; former/disabled members are rejected.
- Paper scope reuses `canAccessPaper`; workspace scope queries only visible `WorkspacePaper` rows in the authoritative workspace.
- Cached extraction is keyed by `(ownerWorkspaceId, paperId)` and retrieval filters on `ownerWorkspaceId`, so the recovery does not read another workspace's cached text.
- Embedding failure degrades to the already-authorized lexical result set. It never widens access.
- No existing P3/P4/P5 work was altered by the T4-1 recovery except an optional-client parameter on `paper-access.ts`.

### 1.4 What is not complete

- Phase 2: `Project`, `Project`-to-paper filing, project ACL predicate, project-scoped retrieval.
- Phase 3: versioned document ingestion, page-aware extraction, persisted chunks, persisted embeddings, vector index, reprocessing.
- Phase 4: independent dense retrieval, Postgres lexical retrieval, complete hybrid RRF, project scope, citation persistence/validation.
- Phase 5: citation attachment/resolution and AI-answer publishing.

---

## 2. Original authoritative acceptance criteria

This section restates the criteria that were in force. It does not weaken or replace them.

### 2.1 Phase 2 — Multi-Workspace, Projects, and the Research Tree

`DEVELOPMENT_ROADMAP.md` Phase 2 (`:49-60`) defines:

| Requirement | Authoritative content |
|---|---|
| Workspace context | Session-carried `workspaceId`, workspace switcher, full route migration. |
| Project | New `Project` entity, flat in v1 (no `parentId`), with a Workspace scope. |
| Research tree | `ResearchArea` hierarchy, `PaperResearchArea` many-to-many, `WorkspacePaper.projectId`. |
| Membership | Membership administration completion. |
| APIs | CRUD for projects and research areas; switch workspace; attach paper to project/areas; reparent area with cycle/depth validation in `core`; member role/remove. |
| UI | Workspace switcher; project picker; Research Tree sidebar; move-to dialog; area filter in library. |
| Migrations | `Project`, `ResearchArea`, `PaperResearchArea`, `WorkspacePaper.projectId` (nullable, zero backfill). |
| Acceptance | A user in two workspaces can switch; a paper lives in a nested area/project; existing libraries are unaffected; cross-workspace access returns 404. |

`DATA_MODEL.md` §3.2–3.6 (`:505-586`) elaborates:

- `Project`: `workspaceId`, `name`, `description`, `archived`, `order`, `createdById`; view = workspace member; manage = owner/admin.
- `ProjectMember` is **not** created in v1; v1 project access = workspace membership (ADR-005).
- `WorkspacePaper.projectId` is nullable; null means library root; the FK is composite and tenancy-safe: `(workspaceId, projectId) -> Project(workspaceId, id)`; index `(workspaceId, projectId)`.
- `ResearchArea` is the single hierarchy; `PaperResearchArea` is many-to-many.
- ADR-004: Project is flat; ResearchArea is the hierarchy; a paper lives in one project and can span multiple areas.

`AI_RAG_ARCHITECTURE.md` §2 (`:20-41`) defines the project retrieval scope:

- `scope=project`, `scopeId=projectId`;
- allowed papers = `WorkspacePaper.projectId = projectId` AND workspace member;
- the same single ACL choke point is used by every answer route;
- cross-tenant IDs return 404.

### 2.2 Phase 3 — Worker and Document Intelligence

`DEVELOPMENT_ROADMAP.md` Phase 3 (`:64-75`) defines:

| Requirement | Authoritative content |
|---|---|
| Runtime | New `apps/worker`; Docling sidecar; queue; storage adapter. |
| Schema | `Document`, `DocumentVersion`, `ExtractionJob`, `DocumentChunk`, `Embedding`; `CREATE EXTENSION vector`; embedding model configuration. |
| Pipeline | Page-aware extraction; chunking; lazy backfill; reprocess endpoint; internal-only sidecar. |
| Acceptance | A new paper yields page-aware blocks; chat falls back while extraction is pending; reprocess creates a new version without downtime; the sidecar is internal-only. |

`DATA_MODEL.md` §4 (`:590-689`) and `DOCUMENT_INTELLIGENCE.md` add:

- `Document` is 1:1 with `Paper` in v1.
- `DocumentVersion` is a revision of bytes plus extraction lifecycle; links to the existing `PaperFile`; records `sha256`, `pageCount`, `status`, `extractor`.
- `ExtractionJob` records each `extract`/`chunk`/`embed` step with claim/lock, attempts, backoff and idempotency.
- `DocumentChunk` carries `documentVersionId`, `ord`, `text`, `blockKind`, `pageNumber`, `endPage`, `sectionPath`, `bbox`, `charStart`, `charEnd`, `tokenCount`, `searchVector`.
- `Embedding` is workspace-scoped; `(workspaceId, chunkId, model)` unique; stores `dimensions` and a pgvector `vector`.
- Chunking is page-preserving, roughly 512 tokens with overlap; tables atomic or split with repeated headers; headings become section paths.
- Reprocessing creates a new version or generation and flips the active set atomically; old results are retained until the new set is ready.
- `PaperFileExtract` remains as the flat chat fallback; `getPaperText` keeps working.

`DOCUMENT_INTELLIGENCE.md` §3, §6, §8, §10, §11 (`:37-152`) additionally requires:

- Every span carries page number, bbox, section path and character offsets.
- Bbox is a page-relative `{x,y,w,h}` in PDF points; Docling bbox is approximate and must not be presented as exact.
- Exact citation rectangles are re-derived from the PDF text layer at render time.
- Reprocess/versioning never mutates live retrieval data until cutover.

### 2.3 Phase 4 T4-1 — Retrieval substrate

`IMPLEMENTATION_PLAN.md` `:174` defines T4-1 as:

> retrieval (hybrid + scopes + ACL)

`DEVELOPMENT_ROADMAP.md` Phase 4 (`:79-90`) requires:

- dense retrieval and lexical retrieval, fused with RRF;
- paper, project and workspace scopes;
- ACL through active membership and allowed paper IDs;
- page-aware source identifiers for later citation resolution;
- dependencies: Phase 2 (Project/scope/tenancy) and Phase 3 (page-aware `DocumentChunk` plus persisted `Embedding`).

`AI_RAG_ARCHITECTURE.md` §3 and §5 (`:45-90`) requires page-preserving chunks with `pageNumber`/`bbox`/`sectionPath`/`charStart`/`charEnd`, a `tsvector` lexical index, independent dense candidates from pgvector, and RRF over the two lists.

### 2.4 Phase 5 criteria that depend on this substrate

`DEVELOPMENT_ROADMAP.md` Phase 5 (`:96-107`) requires:

- a finding can cite an annotation, chunk or paper and the citation resolves;
- only explicit publish makes AI output shared;
- AI-assisted provenance is shown;
- the publish flow converts an AI answer to a finding/discussion and copies citations.

`P5-CLOSURE-REPORT.md` correctly identifies these as mandatory, not optional polish (`:13-25`, `:209-214`).

---

## 3. Actual implementation matrix

### 3.1 Summary matrix

Legend: **Fully** = implemented and verified; **Partial** = a bounded or non-persistent subset exists; **Alternate** = implemented under a different approved name; **Missing** = no implementation; **Deferred** = explicitly deferred by decision.

| Prerequisite | Classification | Actual state | Evidence |
|---|---|---|---|
| Session-carried workspace + switcher | **Fully** | Delivered in P1. | `Session`, `getWorkspaceContext`, `/api/workspaces/switch`; P1 closure. |
| Membership administration | **Fully** | Roles, removal, last-owner protection, audit. | P1 closure §2. |
| ResearchArea hierarchy | **Alternate** | Delivered as `Topic` adjacency tree; R-05 ratified `Topic` as authoritative; roadmap wording not corrected. | `schema.prisma` `Topic`; `P2-T01`; `P3-ARCHITECTURE-RECONCILIATION.md` C-07/C-09. |
| PaperResearchArea M2M | **Alternate** | Delivered as `WorkspacePaperTopic`; paper-topic filtering. | `schema.prisma` `WorkspacePaperTopic`; P2-T03/T05. |
| `Project` model | **Missing** | No model, no migration, no API, no UI. | `schema.prisma` model inventory; migration inventory. |
| `ProjectMember` | **Deferred** | Explicitly deferred by ADR-005; v1 project access = workspace membership. | `ARCHITECTURAL_DECISIONS.md` ADR-005. |
| `WorkspacePaper.projectId` | **Missing** | No column or composite FK. | `schema.prisma` `WorkspacePaper`. |
| Paper-to-project filing | **Missing** | No relationship, picker, or move-to flow. | No `Project` references in app code except comments/501. |
| Project-level authorization predicate | **Missing** | No `canManageProjects` or `canAccessProject` in `packages/core`. | `permissions.ts` inventory. |
| Project-scoped retrieval | **Missing** | Explicit `501 PROJECT_SCOPE_UNAVAILABLE`. | `apps/web/lib/retrieval.ts:391-397`. |
| Document ingestion | **Partial** | Upload, private storage, `PaperFile`, `sha256`, snapshot exist; no `Document`/version lifecycle. | `api/papers`, `pdf-snapshot.ts`, `private-storage.ts`. |
| Flat extraction cache | **Partial** | `unpdf(mergePages: true)` into `PaperFileExtract`; 100k cap; no page metadata. | `pdf-extract.ts:3-7`; `paper-text.ts:7-9,56-105`. |
| Docling/page-aware extraction | **Missing** | No sidecar, no Docling dependency, no `apps/worker`. | `docker-compose*.yml`; repository tree. |
| `Document` / `DocumentVersion` | **Missing** | No model, no migration, no current-version pointer. | `schema.prisma`. |
| `ExtractionJob` | **Missing** | Existing `BackgroundTask` worker exists, but no document pipeline job record. | `schema.prisma`; `lib/background`. |
| `DocumentChunk` persistence | **Missing** | No table. T4-1 creates chunks in memory per request. | `retrieval.ts:107-131`. |
| Page numbers / bbox / section path | **Missing** | No persisted or returned page/bbox/section. | `retrieval.ts` result type `:58-80`. |
| Chunk character offsets | **Partial** | Offsets are computed within the normalized flat cache; not page/source-block offsets. | `retrieval.ts:107-131`. |
| Stable chunk identity | **Partial** | Hash of `paperId:index:text`; stable for identical cache text, not persisted or versioned. | `retrieval.ts:96-101`. |
| Document version / reprocess | **Missing** | Re-upload replaces bytes; old object may be deleted; no version history or cutover. | `api/w/[workspaceId]/files/route.ts:50-80`. |
| Embedding provider client/config | **Fully** | Workspace `EmbeddingConfig`, encrypted/destination-bound key, batching, dimension validation. | P1-T06; `lib/embedding/*`. |
| Embedding persistence | **Missing** | Vectors validated then discarded; no `Embedding` table. | `embedding/task-handler.ts:89-107`; `EMBEDDING_ARCHITECTURE.md` §6. |
| Vector index / pgvector | **Missing** | No `CREATE EXTENSION vector`, no vector column or index. | Migration inventory. |
| Independent dense retrieval | **Missing** | Dense reranks only the top 24 lexical candidates. | `retrieval.ts:449-475`. |
| Postgres lexical retrieval | **Partial** | In-process term-frequency scoring over cached text; no `tsvector`/GIN. | `retrieval.ts:167-182`. |
| RRF fusion | **Partial** | RRF is applied to a lexical-first candidate set, not two independent lists. | `retrieval.ts:200-204,491-512`. |
| Paper scope | **Partial** | Works, but bounded to 20 chunks/paper and 100k cached characters. | `retrieval.ts:31-36,107-131`. |
| Workspace scope | **Partial** | Works, but only the 25 newest visible papers and 400 candidates. | `retrieval.ts:251-262`. |
| Citation model | **Missing** | No `Citation` model or route. | `schema.prisma`; P5 closure. |
| Conversation persistence | **Missing** | `PaperChatMessage` remains; no `Conversation`/`ConversationMessage`. | `schema.prisma`. |
| AI-answer publishing | **Missing** | No publish-to-finding/discussion with copied citations. | P5 closure. |

### 3.2 Project — detailed findings

**Does an equivalent Workspace-scoped Project entity exist?**

No. `Topic` is a workspace-scoped hierarchical classification node (`schema.prisma:619-662`) and `WorkspacePaperTopic` is a many-to-many paper classification link (`:674-688`). Neither is a flat collaboration container, neither has project membership semantics, and a paper can have many topics. Using `Topic` as a project would silently change the product model and would not satisfy ADR-004's “paper lives in one project (folder)” rule.

`Workspace` is the tenant, not a project. There is no other grouping entity.

**Can Papers belong to Projects?**

No. `WorkspacePaper` (`schema.prisma:575-602`) has `workspaceId`, `paperId`, `state`, `tags`, `blobUrl`, and relations to comments/annotations/files/topics/tasks/outputs. It has no `projectId`. No migration adds one.

**Are Project access rules enforced at database and service layers?**

There is no Project, so no. The documented target is:

- database: composite FK `(workspaceId, projectId) -> Project(workspaceId, id)`;
- service: active workspace membership for read; owner/admin for manage;
- no `ProjectMember` in v1 (ADR-005).

No `canManageProjects`, `canAccessProject`, or equivalent exists in `packages/core/src/permissions.ts`.

**Can a user retrieve only Papers authorized through the relevant Project?**

No. The route accepts `scope: "project"` but the service rejects it before any query. This is the correct fail-closed behavior while the model is absent, but it is not a project implementation.

### 3.3 DocumentChunk — detailed findings

**Does a persisted page-aware chunk representation exist?**

No. There is no `DocumentChunk` model or migration. The only persisted extraction is `PaperFileExtract` (`schema.prisma:530-540`), which stores one flat `textContent` per `(ownerWorkspaceId, paperId)`.

**Are page numbers and character offsets preserved?**

- Page numbers: no. `pdf-extract.ts` calls `extractText(pdf, { mergePages: true })`, destroying page boundaries.
- `PaperFile.pageCount` exists (`schema.prisma:738`) but no code writes it (verified by repository search).
- Character offsets exist only in the T4-1 in-memory chunks; they are offsets into the normalized cached text, not into a page or source block.
- The cache is truncated at 100,000 characters (`paper-text.ts:7-9,94`), so later pages may not exist in retrieval at all.

**Are bounding boxes available when extraction supports it?**

No. No extraction component in the repository produces bbox; Docling is not present.

**Is section hierarchy retained?**

No. `Topic` is classification metadata, not a document section hierarchy. There is no `sectionPath` on any extracted/persisted text.

**Can a chunk be resolved to its exact source document and page?**

No. At best a T4-1 item resolves to `paperId`, `chunkIndex`, and a character range inside the cached text. There is no document version, page, or bbox.

**Is chunk identity stable across retrieval requests?**

Partially. `stableChunkId = sha256(paperId:index:text).slice(0,32)` is deterministic while the cached text and chunking parameters are unchanged. It is not persisted, not tied to a document version, and changes if the cache is re-extracted, truncated differently, or the chunker changes. It is therefore not a durable citation identity.

**Is there a document version or equivalent provenance mechanism?**

No. `PaperFile` has `sha256`, `byteLength`, `objectKey`, `status`, and `pageCount`, but it has no version number, no current-version pointer, no extraction status, and no per-version chunk set. `PaperFileExtract` is unique per `(ownerWorkspaceId, paperId)` and is overwritten. Re-upload deletes the prior cached extract and may delete the prior object (`api/w/[workspaceId]/files/route.ts:50-80`). `readWorkspacePdf` chooses the newest `PaperFile` by `createdAt` (`private-storage.ts:313-318`), which is an ordering convention, not a version contract.

### 3.4 Embeddings — detailed findings

**Are embeddings persisted?**

No. `embedding.generate` computes vectors, validates them, and returns only `{ model, dimensions, chunks, vectorsChecksum }` (`embedding/task-handler.ts:89-107`). `EMBEDDING_ARCHITECTURE.md` §6 explicitly records the no-persistence decision.

**Which external provider/client is used?**

The existing OpenAI-compatible `/embeddings` adapter:

- `EmbeddingConfig` per workspace (`schema.prisma:1280-1295`);
- encrypted, destination-bound API key;
- `createEmbeddingClient` and `resolveEmbeddingConfig` under `apps/web/lib/embedding/`;
- `safeFetchUrl` for transport, with SSRF/redirect protection.

**Is the embedding model and version recorded?**

The configured `model` and `dimensions` are stored in `EmbeddingConfig`; the task result records model and dimensions. There is no persisted per-vector model row because there are no persisted vectors. There is no separate provider revision field; the model identifier is the version key.

**Are vector dimensions validated?**

Yes, in the embedding client and in T4-1's `validateVectors` (`retrieval.ts:306-323`). The client rejects wrong vector counts, non-finite values, and width mismatches.

**Is there a vector index?**

No. There is no `CREATE EXTENSION vector`, no `vector(n)` column, no HNSW/IVFFlat index. The development Compose Postgres image is `postgres:16-alpine`, not a pgvector image (`docker-compose.yml`).

**Is dense retrieval independent of lexical candidate selection?**

No. T4-1 ranks lexical candidates first, takes the top 24, embeds the query plus those 24 chunk texts, and reranks/fuses within that set (`retrieval.ts:449-512`). A chunk with no lexical match can never be found by dense retrieval. This is explicitly a recovery deviation, not the authoritative independent-list design.

**Is embedding generation separated from ResearchFlow's domain services?**

Yes, in the good sense: the provider adapter, config resolution, encryption, batching and validation are isolated under `lib/embedding`. The only integration point into retrieval is a small `RetrievalEmbedder` interface. There is no local model and no second embedding provider stack. This should be preserved.

### 3.5 Existing extraction — detailed findings

The existing extraction stack is:

```text
PDF bytes
  -> readWorkspacePdf (private PaperFile / legacy blob, workspace-owned)
  -> extractPdfText (unpdf, mergePages: true)
  -> PaperFileExtract (ownerWorkspaceId, paperId, textContent, 100k cap)
  -> getPaperText / chat / digest
```

Facts:

- `pdf-extract.ts:3-7` uses `unpdf` with `mergePages: true`; page boundaries are lost.
- `paper-text.ts:56-105` is the single fallback chain: workspace cache -> workspace PDF -> arXiv -> unpdf -> cache. It is workspace-scoped and preserves P1/D-06 for the cache.
- `PaperFile` is the physical object record; `PaperFileExtract` is a derived cache. Neither is a document version.
- `pdf-outline.ts` uses pdf.js bookmarks and can return page numbers and heading levels, but it is used only for the outline UI; it is not a content extraction pipeline and does not produce chunk text/bboxes.
- `pdfjs-dist` is available for client-side text-layer lookup and is the intended citation-rectangle derivation primitive. It is not used server-side to build chunks.
- `PaperFile.pageCount` is never populated.
- No Docling dependency, service, Compose entry, or worker app exists.
- No `apps/worker` directory exists; the P1 `BackgroundTask` worker and `scripts/task-worker.ts` are the only worker plane.

**Can existing extraction be extended safely?**

Yes, but it must be extended, not duplicated:

1. Keep `getPaperText`/`PaperFileExtract` as the fallback while extraction is pending or fails.
2. Add a structured extraction path that reads the same workspace-owned `PaperFile` bytes.
3. Persist page-aware chunks in the new document tables.
4. Keep the public `getPaperText` contract for chat, digest and other callers.
5. Do not create a second upload path or a second byte store.

**Does Docling or another existing component already provide page-level information?**

- Docling: not present.
- `unpdf`: can extract text per page if `mergePages` is false, but the current call discards pages and there is no layout/bbox/section output. It is a possible minimal page-number source, not a substitute for Docling's layout model.
- `pdf.js` (`pdfjs-dist`): can read per-page text content and text-layer geometry in the browser; it is the intended render-time citation locator, not the ingestion pipeline.
- `pdf-outline.ts`: page numbers and heading bookmarks only.

Therefore the authoritative page-aware + section/table extraction still requires the Docling sidecar (or an explicitly approved scope reduction). Existing code can supply the fallback and the rendering primitive, but not the missing Phase 3 structure.

### 3.6 T4-1 recovery — actual bounds

The recovery is well engineered for what it claims, but its own limits matter for closure:

| Bound | Value | Consequence |
|---|---|---|
| Workspace papers | 25 newest visible | Workspace scope is not “all workspace papers”. |
| Chunks per paper | 20 | Later pages/chunks of long papers are never candidates. |
| Cached characters | 100,000 | Long PDFs are truncated before retrieval. |
| Candidates | 400 | A hard recall ceiling. |
| Dense candidates | 24 lexical top | Dense cannot recover a lexical miss. |
| Result limit | 10 default, 50 max | Bounded API. |
| Project scope | `501` | Not implemented. |

The report's phrase “Paper scope — requires an accessible paper” is true, but “paper scope” still means the first 20 chunks of the first 100k characters, not the full paper. This must be stated in any completion claim.

---

## 4. Previous closure reconciliation

### 4.1 Reconciliation table

| Document | What it claims | Audit reconciliation |
|---|---|---|
| `P1-CLOSURE-REPORT.md` | Workspace foundation complete; external embedding adapter; no vector persistence. | Consistent with code. P1-T06 is an adapter, not Phase 3. D-10a recorded vector persistence as deferred. |
| `P2-knowledge-hierarchy-plan.md` | P2 is the “first slice” of roadmap Phase 2; Topic hierarchy delivered. | The slice is implemented. The “first slice” qualifier is accurate; the later “P2 complete” shorthand is not equivalent to roadmap Phase 2 complete. |
| `P2-T06-REPORT.md` | P2 closed “COMPLETE WITH DOCUMENTED LIMITATIONS”; limitations do not mention `Project`. | The documented limitations are real but incomplete for roadmap Phase 2: `Project` and `WorkspacePaper.projectId` are absent and are not listed. |
| `P3-ARCHITECTURE-RECONCILIATION.md` | C-09: roadmap Phase 2 `Project`/`ResearchArea` versus actual P2 `Topic` (HIGH). Resolution: P3 must not assume `Project`; Topic is the only implemented substrate. | This is the correct technical finding. It does not close the Phase 2 gap; it defers it and prevents P3 from inventing it. No Product Owner decision removed `Project` from Phase 2. |
| P3 execution roadmap (`P3-ROADMAP.md`) | P3 is Collaboration & Research Contributions; T08–T11 blocked; no closure report. | P3 execution is not roadmap Phase 3 document intelligence. There is no P3 closure report because closure is blocked. |
| `DEVELOPMENT_ROADMAP.md` Phase 3 | Worker + Docling + Document/Version/Chunk/Embedding, marked as a proposed plan. | Never implemented. No report claims it was. This is an omission/deferral, not a false closure. |
| `P4-CLOSURE-REPORT.md` | P4 human task management closed with T06 gated. | Correct for execution P4. Its line 105 (“P4 closure unblocks roadmap Phase 5”) overstates what P4 closure unblocks: P5 reports/findings could proceed, but the Phase 5 citation/publish criteria remain blocked by roadmap Phase 4, not by execution P4. |
| `P4-T4-1-IMPLEMENTATION-REPORT.md` | T4-1 recovery PARTIAL; no Project; no DocumentChunk/Embedding; project 501. | Accurate on the missing prerequisites. It lists the 25-paper/20-chunk/24-dense bounds but does not draw the consequence that paper and workspace scope are therefore bounded approximations; the 100k cache cap is also not stated. The “P4-T4-1” label mixes execution P4 with roadmap T4-1. |
| `P5-CLOSURE-REPORT.md` | Phase 5 PARTIAL because Citation/AI-answer publishing are absent. | Accurate and evidence-based. It correctly refuses to invent a Citation table or weaken the criteria. |
| `IMPLEMENTATION_PLAN.md` | T4-1 partial; T4-2–T5 remain dependent. | Consistent with the code and P4-T4-1 report. |

### 4.2 Was any missing requirement omitted, mis-marked, deferred, or implemented elsewhere?

| Missing requirement | Classification | Explanation |
|---|---|---|
| `Project` model | **Omitted from implementation; not approved for removal** | P2 implemented a different slice (`Topic`). P3 reconciliation C-09 recorded the conflict. No Product Owner decision says “drop Project from Phase 2”. The roadmap still lists it. |
| `ResearchArea` | **Implemented under a different name** | `Topic` is the workspace-scoped hierarchy; `WorkspacePaperTopic` is the paper association. R-05 ratified `Topic` as authoritative; the roadmap wording still says `ResearchArea`. This is a documentation reconciliation item, not a missing hierarchy. |
| `PaperResearchArea` | **Implemented under a different name** | `WorkspacePaperTopic` provides the many-to-many classification link. |
| `ProjectMember` | **Explicitly deferred by approved decision** | ADR-005: v1 project access = workspace membership; add `ProjectMember` at the first restricted-project feature. Not a gap in v1. |
| Phase 3 Document/Version/Chunk/Embedding | **Omitted; never implemented; no false closure** | No report claims Phase 3 document intelligence is complete. The roadmap's Phase 3 is a proposed plan. |
| Vector persistence | **Explicitly deferred by approved decision D-10a** | D-10a approved “defer vector persistence”; D-10b requires a concrete retrieval requirement. T4-1 demonstrates one, but D-10b is still `DEFERRED`. Implementing persistence requires a new decision. |
| Page-aware extraction | **Omitted; no false closure** | `unpdf` flat text is the only extractor. No Docling, no page metadata. |
| Citation / Conversation | **Omitted; P5 closure correctly PARTIAL** | P5 closure explicitly records the blocker and does not rename the missing criteria. |

### 4.3 Did the authoritative roadmap change?

No evidence was found that Phase 2 or Phase 3 acceptance criteria were formally weakened.

- The roadmap is self-labelled a “Proposed plan” (`:3`) and is a capability-ordering document, not the execution P0→P6 stream (`P3-ARCHITECTURE-RECONCILIATION.md` §5).
- The v2 update expanded Phase 7/P5 and added Phase 9; it did not delete Phase 2/3 criteria.
- `P3-ARCHITECTURE-RECONCILIATION.md` separated the planning axes and ratified `Topic` as authoritative; that is a legitimate architecture decision, but it does not ratify dropping `Project` from Phase 2.
- The T4-1 status notes in the roadmap and implementation plan are consistent with the code.

### 4.4 Is the T4-1 dependency declaration inconsistent with earlier closure documentation?

No, the dependency declaration is consistent with the **evidence**:

- P4-T4-1 says Phase 2 `Project` and Phase 3 chunks/embeddings are missing.
- P3 reconciliation C-09 says `Project`/`ResearchArea` do not exist and must not be assumed.
- P5 closure says Citation/Conversation do not exist.
- The schema and migration inventory confirm all of the above.

The inconsistency is in the **labeling**:

- “P2 complete” can be read as roadmap Phase 2 complete, which is false.
- “P4-T4-1” can be read as an execution P4 task, which it is not; it is roadmap Phase 4 T4-1 implemented during the P4/P5 work period.
- “P4 closure unblocks Phase 5” is false as a dependency statement; P4 task closure is independent of the RAG/citation substrate.

These are documentation-governance defects, not evidence of a hidden implementation.

---

## 5. Missing prerequisites

### 5.0 Priority summary

`M1`–`M8` are audit labels for missing prerequisites; `OPEN-n` are decision labels in §10. They are not roadmap phases, task IDs or ADRs.

| ID | Missing prerequisite | Original owner | Blocks |
|---|---|---|---|
| M1 | Project model, workspace filing, project CRUD, project authorization | Phase 2 / T2-2 (with Phase 2 UI scope) | Project scope, T4-1 completion, project Conversations, P5 project citations |
| M2 | Project-scoped retrieval and ACL predicate | Phase 4 / T4-1 | T4-1 completion |
| M3 | Document + DocumentVersion provenance | Phase 3 / T3-3 (with T3-4) | Chunks, embeddings, citations, reprocessing |
| M4 | Page-aware extraction and persisted chunks | Phase 3 / T3-2, T3-4, T3-5 | Citation resolution, page-aware retrieval |
| M5 | Persisted embeddings and vector index | Phase 3 / T3-3, T3-6 (decision D-10b) | Independent dense retrieval, hybrid RRF |
| M6 | Independent dense + lexical + RRF retrieval | Phase 4 / T4-1 | T4-1 completion |
| M7 | Citation persistence, validation, SSE, jump UI | Phase 4 / T4-2, T4-3, T4-5 | P5 citation criteria |
| M8 | Conversation persistence and AI-answer publishing | Phase 4 / T4-4; Phase 5 / T5-2, T5-3 | P5 closure |

The task IDs above are the existing plan IDs. No new phase or task identifier is introduced.

### M1 — Project model, filing and authorization

**Original ownership:** Phase 2, T2-2 (“Project model/API”), plus the Phase 2 paper-filing UI scope (T2-4 in the plan covers paper/area UI; the project picker belongs to the same Phase 2 surface). `ResearchArea`/`PaperResearchArea` are already represented by `Topic`/`WorkspacePaperTopic` under R-05; they do not need a second tree.

**Exact acceptance criteria:**

- A `Project` row is Workspace-scoped, flat, with a name, optional description, archive state and ordering.
- A `WorkspacePaper` may have a nullable `projectId`; null means the library root.
- The project relationship is tenancy-safe at the database level: composite FK `(workspaceId, projectId) -> Project(workspaceId, id)`.
- A paper cannot be filed into a project from another workspace.
- Any active member can view projects; owner/admin can create, rename, archive and reorder (the established `canManageProjects` target).
- A project picker and “file this paper” flow exist; existing papers remain valid with `projectId = null`.
- Cross-workspace or non-member project IDs return 404.
- No `ProjectMember` is created (ADR-005); project access is workspace membership in v1.

**Existing code that can be reused:**

- `Workspace`, `WorkspacePaper`, `WorkspaceMembership`, `resolveApiWorkspace`, `requireWritableWorkspaceContext`.
- `packages/core/permissions.ts` patterns; add `canManageProjects`.
- Soft-archive and audit/activity patterns used by P2 topics and P4 tasks.
- P2 `Topic`/`WorkspacePaperTopic` remains the classification tree; do not duplicate it.

**Required schema changes:**

- `Project` model (`workspaceId`, `name`, `description?`, `archivedAt` or the approved archive field, `sortOrder`, `createdById?`, timestamps).
- `WorkspacePaper.projectId String?`.
- Composite FK and `@@index([workspaceId, projectId])`.
- `@@unique([workspaceId, id])` on `Project` for the composite FK.

**Required migrations:**

- One additive migration creating `Project`, adding `WorkspacePaper.projectId`, the composite FK, and indexes.
- No backfill: existing `WorkspacePaper` rows stay at `projectId = null`.
- No edit to any applied migration.

**API/service changes:**

- Project CRUD under the existing workspace-scoped route namespace.
- File/unfile a paper into a project.
- `resolveApiWorkspace` + active membership on every route.
- `canManageProjects` for management; read for members.
- 404 for cross-workspace/non-member project IDs.

**Security and tenant isolation:**

- `workspaceId` is mandatory on `Project`; never trust a body workspace ID.
- Composite tenant FK is the structural guarantee.
- Service re-checks active membership; disabled/removed members get 404.
- Archived workspace: reads allowed, writes rejected.
- Do not use a project ID as an authorization shortcut for a paper; the paper must still belong to the workspace.

**Tests:**

- Unit: `canManageProjects`, archive/reorder validation.
- DB: composite FK rejects cross-workspace project; duplicate project names (if constrained); project deletion/file behavior; former-member access.
- Route: CRUD permissions, 404 semantics, archived workspace.
- E2E: create project, file a paper, filter/view by project; existing library unaffected.

**Dependencies:** P1 workspace context; P2 `Topic` remains as-is; no dependency on Phase 3.

### M2 — Project-scoped retrieval and ACL

**Original ownership:** Phase 4, T4-1; depends on M1.

**Exact acceptance criteria:**

- `scope=project` resolves a project in the authoritative workspace.
- Candidate papers are exactly visible `WorkspacePaper` rows with `projectId = scopeId`.
- The result is intersected with the existing paper-access rules for the requesting user/workspace.
- No cross-workspace project or paper leaks; missing/foreign project returns 404.
- Former/disabled members are rejected before ranking.
- An empty project returns a deterministic empty page, not a false “not found” or another tenant's papers.
- The project scope participates in the same hybrid retrieval and source identifier format as paper/workspace.

**Existing code that can be reused:**

- `retrieve()` scope switch (`retrieval.ts:362-525`).
- `assertActiveMember` (`:211-227`).
- `resolvePaperScope`/`resolveWorkspaceScope` (`:229-262`).
- `canAccessPaper` (`paper-access.ts`).
- Existing lexical/RRF/cosine helpers.

**Required schema changes:** None beyond M1.

**Required migrations:** None beyond M1.

**API/service changes:**

- Replace the `501` branch with `resolveProjectScope`.
- Query `WorkspacePaper` by `(workspaceId, projectId, state=visible)`.
- Keep the same route/body contract; update documentation/error codes.
- Never accept a project ID without resolving the project row in the workspace.

**Security and tenant isolation:**

- Reuse the service-level active membership check; do not rely only on the route resolver.
- Cross-workspace project ID -> 404.
- Do not include digest/shared-catalog papers that have no `WorkspacePaper` project filing.
- If an archived paper is excluded by workspace scope, use the same rule for project scope; if this changes, require a product decision.

**Tests:**

- DB: project ownership, cross-workspace project, empty project, archived paper, disabled former membership.
- Route: project scope success/404/validation.
- Retrieval: project scope returns only project papers; RRF still works; dense fallback.

**Dependencies:** M1; M6 if full hybrid.

### M3 — Document and DocumentVersion provenance

**Original ownership:** Phase 3, T3-3 (“Document/Version/Job schema”) with T3-4 (“extract handler”).

**Exact acceptance criteria:**

- A `Document` represents the logical document for a `Paper` (v1 1:1).
- A `DocumentVersion` represents one revision of bytes and its extraction lifecycle.
- The version links to the existing `PaperFile` rather than replacing it.
- The version records content hash, page count when known, extractor identity, status and timestamps.
- The current version is explicit and switches atomically; retrieval never reads an unfinished version.
- Re-upload/reprocess creates a new version without mutating live retrieval data.
- The canonical source of bytes remains the pinned `PaperFile`; `PaperFileExtract` remains a fallback cache.
- **Tenancy:** every version/chunk derived from a private PDF must be readable only in the owning workspace. This is a blocking decision (see §7 Q4 and §8).

**Existing code that can be reused:**

- `PaperFile`, `sha256`, `byteLength`, `objectKey`, `pageCount` (`schema.prisma:727-750`).
- `storePrivatePdf`, `readWorkspacePdf`, `pdf-snapshot.ts`.
- `PaperFileExtract` and `getPaperText` as fallback.
- P1 `BackgroundTask` worker for long-running work (or a documented `ExtractionJob` bridge; see OPEN-8).

**Required schema changes:**

- `Document` (`paperId` 1:1, current version pointer).
- `DocumentVersion` (document, version number, `paperFileId`, sha256, pageCount, status, extractor, owner/tenant qualification per decision).
- `ExtractionJob` only if the existing `BackgroundTask` is not used for document pipeline provenance (see OPEN-8).
- Additive enums for extraction status/job type.

**Required migrations:**

- Additive migration(s); no destructive change to `PaperFile`, `PaperFileExtract` or `PaperFile.status`.
- Preflight for pgvector is separate (M5).
- Lazy backfill: no bulk document creation for existing papers; create on first extraction/reprocess.

**API/service changes:**

- Create/inspect the document version on upload/snapshot/reprocess.
- Status surface: pending/processing/ready/failed.
- `POST /api/papers/:id/reprocess` (or the existing task API) creates a new version/job.
- Retrieval and citations read only the current ready version.
- Do not block chat; fall back to `getPaperText` while pending/failed.

**Security and tenant isolation:**

- Private PDF-derived versions/chunks must be owner-workspace-scoped; do not make them global.
- Version/chunk reads must verify the owning workspace and active membership.
- Do not expose a foreign version ID as an existence oracle; return 404.
- Old versions with citations must not be silently deleted (see OPEN-3/OPEN-10).

**Tests:**

- Migration apply/drift; fresh DB.
- Version creation/idempotency; re-upload creates a new version; current pointer flips only on ready.
- Cross-workspace version/chunk read rejected.
- Chat fallback while pending/failed.
- Reprocess retains old version until cutover.

**Dependencies:** extraction (M4) for useful content; M5 for embeddings; tenancy decision OPEN-2.

### M4 — Page-aware extraction and persisted chunks

**Original ownership:** Phase 3, T3-2 (Docling sidecar/contract), T3-4 (extract handler), T3-5 (chunker).

**Exact acceptance criteria:**

- A new paper yields page-aware extracted blocks after processing.
- Every chunk carries page number, end page when spanning, bbox when available, section path, block kind, text, token count and character offsets.
- Chunks never silently cross a page boundary unless the source block does.
- Tables are atomic or split by row with repeated headers.
- Heading breadcrumbs are attached to descendants.
- Chunk order is deterministic (`ord`) and the set is versioned.
- The sidecar is internal-only and stateless.
- Chat falls back to the flat cache while extraction is pending or failed.
- The existing `getPaperText` callers continue to work.

**Existing code that can be reused:**

- `getPaperText`/`PaperFileExtract` fallback.
- `unpdf` for fallback page text (if the approved design uses it).
- `pdf-outline.ts` for bookmark headings/page numbers (optional section seed).
- `pdfjs-dist` for render-time text-layer rectangles.
- P1 background worker infrastructure.
- `chunkText`/`chunkWithOffsets` as a starting point for a pure chunker, but not as the page-aware implementation.

**Required schema changes:** `DocumentChunk` with the fields in `DATA_MODEL.md` §4.4; `tsvector` for lexical search; indexes.

**Required migrations:**

- Additive chunk table + GIN index; no edit to applied migrations.
- `CREATE EXTENSION vector` belongs with M5, but must be preflighted.
- No destructive replacement of `PaperFileExtract`.

**API/service changes:**

- Worker handler for `extract`/`chunk`; sidecar client with bounded response/timeout; contract validation.
- Persist blocks/chunks; set version status.
- Retrieval reads persisted chunks, not in-memory flat chunks.
- Citation source lookup uses persisted chunk IDs and page metadata.

**Security and tenant isolation:**

- Sidecar receives bytes only from the worker; no user auth, no DB, no persistence.
- Private bytes remain workspace-owned; derived chunks inherit the version tenancy.
- Never log document text or secrets.
- Bound response size, page count, chunk count and timeouts.

**Tests:**

- Unit: page preservation, section path, table split, bbox normalization, offsets, deterministic ord.
- Contract: sidecar schema; every block has page/bbox where supported.
- Integration: claim/retry/idempotency; version cutover; failure keeps fallback.
- E2E: upload multi-page fixture -> ready -> retrieve -> citation lands on page/region.

**Dependencies:** M3; OPEN-2, OPEN-4, OPEN-8.

### M5 — Persisted embeddings and vector index

**Original ownership:** Phase 3, T3-3/T3-6; decision D-10b.

**Exact acceptance criteria:**

- Vectors are persisted, workspace-scoped, keyed to a chunk and model.
- Model and dimensions are recorded and validated.
- Model change writes new rows rather than corrupting old vectors.
- A vector index exists and is used for exact/ANN retrieval after tenant/paper filtering.
- Embedding failures degrade to lexical retrieval; they never widen access.
- Re-embedding is idempotent and bounded.
- No local embedding model is introduced; the approved external service is used.

**Existing code that can be reused:**

- `EmbeddingConfig`, `resolveEmbeddingConfig`, `createEmbeddingClient`.
- Encryption/destination binding, batching, dimension validation, retry policy.
- `embedding.generate` handler and `chunkText`/`vectorsChecksum`.
- P1 `BackgroundTask` worker.

**Required schema changes:**

- `Embedding` (`workspaceId`, `chunkId`, `model`, `dimensions`, `vector`, timestamps).
- Unique key `(workspaceId, chunkId, model)`; consider including `dimensions`/provider identity (OPEN-9).
- pgvector extension and index.

**Required migrations:**

- Additive `Embedding` table; `CREATE EXTENSION vector` preflight; HNSW or documented exact-search-first.
- No edit to applied migrations.
- Re-embedding is a backfill/job, not a schema rewrite.

**API/service changes:**

- Embed job persists vectors; update task result to report persisted count/version.
- Resolve model/dimensions before writing.
- On model change, new rows; prune only after explicit cutover.
- Retrieval queries persisted vectors by workspace and allowed paper IDs.

**Security and tenant isolation:**

- `workspaceId` is mandatory in every vector query.
- The paper/chunk filter is applied before/with vector ranking; no post-filter-only isolation.
- A foreign chunk ID cannot be embedded or retrieved into the current workspace.
- Provider key remains encrypted and destination-bound; no secret in task payload/result/log.

**Tests:**

- Dimension mismatch, malformed vector, wrong count, provider failure fallback.
- Cross-workspace vector isolation.
- Re-embed idempotency; model change; prune/cutover.
- Query uses index plan/expected filter at representative scale (or documents exact scan).

**Dependencies:** M3/M4; D-10b approval; OPEN-2/OPEN-3/OPEN-9.

### M6 — Independent dense + lexical + RRF retrieval

**Original ownership:** Phase 4, T4-1.

**Exact acceptance criteria:**

- Two independent candidate lists: dense (pgvector) and lexical (`tsvector`/FTS).
- Both apply the same workspace/paper/project ACL filters.
- RRF fuses by stable chunk ID.
- Top-k is bounded and deterministic.
- Missing embeddings fall back to lexical; missing lexical still allows dense (if configured).
- The result carries page-aware source identifiers.
- Paper/project/workspace scopes all use the same choke point.

**Existing code that can be reused:**

- `retrieval.ts` route, tokenizer, cosine, RRF, error mapping.
- `canAccessPaper`, active membership check.
- Embedding client/adapter.
- Chunk repository to be added in M4.

**Required schema changes:** None beyond M3/M5 (FTS column + vector table).

**Required migrations:** GIN/tsvector and vector index with M3/M5.

**API/service changes:**

- Replace in-memory chunk construction with repository reads.
- Implement independent dense and lexical queries.
- Keep the current lexical fallback behavior and error codes.
- Remove/relax the 25-paper/20-chunk constraints only with an explicit cost/performance design; do not silently keep them as if they were complete scope.

**Security and tenant isolation:**

- Same ACL for both lists; no route-level divergence.
- Dense SQL must include workspace/paper/project filters.
- Do not trust a chunk ID from the client.
- Cross-tenant/foreign IDs -> 404, not empty success.

**Tests:**

- Labeled fixture relevance for each scope.
- ACL matrix for paper/project/workspace.
- Independent dense recall (a chunk with no lexical match can appear).
- RRF stability; fallback modes; limit bounds.
- Former-member revocation.

**Dependencies:** M1/M2 for project; M3/M4 for chunks; M5 for dense.

### M7 — Citation persistence, validation, SSE and jump UI

**Original ownership:** Phase 4, T4-2 (validation), T4-3 (SSE citations), T4-5 (chips/jump UI).

**Exact acceptance criteria:**

- Only citations whose chunk is in the retrieved authorized set are persisted.
- Quote validation is server-side; the model is never trusted.
- `pageNumber` is corrected from the chunk, not from the model.
- `quotedText`, `pageNumber`, `bbox`, `charStart/charEnd`, `sectionPath` are stored for verification.
- Citations can attach to a conversation message, finding, report or discussion per the approved owner model.
- Citation chips navigate to the exact page/region; fallback degrades explicitly.
- An answer with no verified citation says so.

**Existing code that can be reused:**

- `AI_RAG_ARCHITECTURE.md` §6 validation rules.
- `pdf-annotator.tsx` scroll/highlight primitives; `annotation-jump.spec.ts` pattern.
- Existing SSE chat route.
- P5 report/finding/discussion models as citation owners.

**Required schema changes:** `Citation` model per `DATA_MODEL.md` §2.3; owner/source enums; indexes.

**Required migrations:** Additive Citation table; no owner backfill; no invented table before chunks exist.

**API/service changes:**

- Validate and persist citations after streaming.
- Return a final citation event or structured result.
- Resolve citation -> chunk/annotation/paper with ACL.
- UI chips and jump registration.

**Security and tenant isolation:**

- Citation workspace must match owner workspace and chunk/paper access.
- A citation cannot point to another tenant's chunk or annotation.
- Polymorphic owner must be validated server-side (OPEN-10).
- Do not expose a foreign chunk ID as an existence oracle.

**Tests:**

- Quote substring/normalization; wrong page correction; dropped invalid citations.
- Cross-tenant citation rejected.
- SSE final citation payload schema.
- E2E click lands on the quoted page/region; no-citation state.

**Dependencies:** M4/M6; M8 for conversation-owned citations.

### M8 — Conversation persistence and AI-answer publishing

**Original ownership:** Phase 4, T4-4 (`Conversation`/`ConversationMessage` migration); Phase 5, T5-2/T5-3 (citation attach/publish).

**Exact acceptance criteria:**

- Conversations are private to one user in one workspace and one scope.
- Scope is paper, project or workspace; the scope FK matches the scope.
- Messages persist with role/content/model/timestamps.
- Existing `PaperChatMessage` history is migrated or read through a compatibility path with an approved multi-membership rule.
- Publishing an AI answer is an explicit action that creates a finding/discussion, copies verified citations, sets `provenance=ai_assisted`, and writes audit.
- Only explicit publish makes AI output shared.
- Private conversations remain unshared.

**Existing code that can be reused:**

- `PaperChatMessage` and existing chat route/UI.
- P5 `ReadingReport`, `ResearchFinding`, `Discussion` and publication/audit patterns.
- `Citation` from M7.
- P5 visibility/predicates.

**Required schema changes:**

- `Conversation`, `ConversationMessage`.
- Citation owner `conversation_message` (and finding/report/discussion as approved).
- No shared-conversation row.

**Required migrations:**

- Additive conversation tables.
- Backfill from `PaperChatMessage` only after the multi-membership policy is approved; keep a compatibility reader until then.
- Do not drop `PaperChatMessage` in the same release without an approved backfill and rollback plan.

**API/service changes:**

- Conversation CRUD/list scoped by `(workspaceId, userId)`.
- Chat route resolves scope and retrieval, persists messages and citations.
- Publish endpoint converts an answer into finding/discussion with copied citations and audit/activity.
- Project scope depends on M1/M2.

**Security and tenant isolation:**

- Conversations are user-private; no member/admin read-through.
- Publishing is author-only and explicit.
- Cross-workspace conversation ID -> 404.
- Former member cannot regain access through a historical conversation ID.
- Audit/activity metadata is id-only; no message text, quotes or secrets.

**Tests:**

- Privacy: user A cannot list/read user B's conversations; owner/admin no override.
- Scope validation; project conversation after M1.
- Migration edge cases; compatibility reader.
- Publish: explicit only; citations copied; `ai_assisted`; audit; visibility.
- E2E: ask -> answer -> publish -> shared finding with working citation.

**Dependencies:** M7; M1/M2 for project scope; P5 outputs; OPEN-11.

---

## 6. Dependency graph

### 6.1 Actual prerequisite graph

```text
PHASE 2
  T2-1 Session workspace + switcher ........................ DONE (P1)
  T2-2 Project model / API / filing ........................ MISSING ──┐
  T2-3 ResearchArea tree ................................... ALTERNATE: Topic
  T2-4 PaperResearchArea + UI .............................. ALTERNATE: WorkspacePaperTopic
  T2-5 Library filters ..................................... DONE (topic filters)
                                                                        │
                                                                        ▼
                                                          Project ACL predicate
                                                          (workspace membership;
                                                           manage = owner/admin)
                                                                        │
                                                                        ▼
PHASE 3                                                T4-1 project scope / M2
  T3-1 worker + queue ...................................... PARTIAL (P1 BackgroundTask)
  T3-2 Docling sidecar + contract .......................... MISSING
  T3-3 Document / Version / Job / Chunk / Embedding ........ MISSING
  T3-4 page-aware extract handler .......................... MISSING
  T3-5 page-aware chunker .................................. MISSING (flat helper only)
  T3-6 embed + persist + index ............................. MISSING (provider exists)
  T3-7 paper-text adapter + status UI ...................... PARTIAL (fallback exists; no status)
            │
            ▼
  Document ingestion
            │
            ▼
  Document version/provenance (M3)
            │
            ▼
  Page-aware extraction (M4)
            │
            ▼
  DocumentChunk persistence (M4)
            │
            ├──────────────────────────────┐
            ▼                              ▼
  Embedding persistence (M5)        Postgres FTS / tsvector (M4)
            │                              │
            └──────────────┬───────────────┘
                           ▼
              Independent dense retrieval + lexical retrieval
                           │
                           ▼
                     RRF hybrid retrieval (M6)
                           │
                           ▼
                     Citation source resolution (M7)
                           │
                           ▼
                  Conversation persistence (M8; T4-4)
                           │
                           ▼
                  AI-answer publishing (M8; T5-2/T5-3)
                           │
                           ▼
                     Phase 5 closure
```

### 6.2 Critical path

The critical path to Phase 5 is:

```text
Chunk tenancy decision (OPEN-2)
  -> T3-3 Document/Version/Chunk/Embedding schema
  -> T3-2/T3-4/T3-5 page-aware extraction and chunks
  -> T3-6 persisted embeddings + vector index (OPEN-1/D-10b)
  -> T4-1 independent dense + lexical + RRF
  -> T4-2 citation validation
  -> T4-3 SSE citations
  -> T4-4 Conversation persistence
  -> T5-2/T5-3 citation attach + AI-answer publish
  -> Phase 5 closure
```

The project branch is independent until retrieval and conversation scopes:

```text
T2-2 Project model/filing
  -> M2 project scope
  -> T4-1 project scope
  -> T4-4 project Conversations
  -> P5 project citations
```

`Project` does not block page-aware chunks or citation validation for paper/workspace scope, but it blocks full T4-1 completion and any project-scoped answer.

### 6.3 Where Project scope and authorization belong

- **Schema:** alongside `WorkspacePaper.projectId` and the composite `Project` FK (M1).
- **Service:** a project resolver that returns only visible project papers inside the authoritative workspace (M2).
- **Retrieval:** the T4-1 scope switch; the same ACL choke point as paper/workspace (M2/M6).
- **Conversation:** `ConversationScope=project` and the project FK (M8/T4-4).
- **Publishing:** any project-scoped answer may be published to a finding/discussion only after the same project/paper ACL is re-checked (M8). Paper/workspace publishing does not depend on Project.

---

## 7. Architecture findings — direct answers

### Q1. Should `Project` be a Workspace-scoped entity or a separate top-level tenant?

**Answered by authoritative documents: Workspace-scoped.**

- ADR-004: Project is a flat collaboration container; the workspace is the tenancy boundary.
- ADR-005: v1 project access = workspace membership; `ProjectMember` is deferred.
- D-07: Workspace-scoped records + composite tenant FKs.

A separate top-level tenant would duplicate `Workspace`, break the existing composite-FK pattern, and create a second membership model. Do not do it without a new ADR.

### Q2. How should `WorkspacePaper` and `Project` relationships work?

**Answered by authoritative documents.**

- `WorkspacePaper.projectId String?` -> `Project`.
- Null = library root.
- Composite FK `(workspaceId, projectId) -> Project(workspaceId, id)`.
- Index `(workspaceId, projectId)`.
- No backfill; existing rows remain at null.
- Project is flat in v1; the tree is `Topic` (actual) / `ResearchArea` (historical wording).

`Paper` remains the global bibliographic entity; `WorkspacePaper` is the per-workspace library entry that carries the project filing.

### Q3. Can one Paper belong to multiple Projects?

**No within one Workspace under the authoritative design.**

ADR-004 says papers “live in one project (folder)” while topics are many-to-many. Because `WorkspacePaper` is unique per `(workspaceId, paperId)`, one library entry cannot have two `projectId` values. The same global `Paper` can appear in different projects in different workspaces through different `WorkspacePaper` rows.

If the product needs multiple projects per paper in one workspace, that is a new many-to-many model and requires an ADR/Product Owner decision. Do not repurpose `Topic` as a second project system.

### Q4. What is the canonical source of document content: `PaperFileExtract` or a versioned document representation?

**Answered in principle: versioned document representation, with `PaperFileExtract` as fallback.**

- `PaperFile` remains the physical, pinned bytes (`sha256`, private object).
- `DocumentVersion` is the revision/provenance record.
- `DocumentChunk` is the retrieval/citation unit for the current ready version.
- `PaperFileExtract` remains the flat chat fallback while structured extraction is pending/failed.

**But the tenancy classification is not safely answered.** `DATA_MODEL.md` §1 (`:399`) calls `Document`, `DocumentVersion` and `DocumentChunk` global, while P0/D-06 (`:684`) says every PDF, extracted text and derived representation is private and “byte or cache sharing does not” occur across workspaces. `EMBEDDING_ARCHITECTURE.md`/ADR-012 similarly say chunks remain global. Those statements conflict with the P1 private-storage guarantee when two workspaces hold different private PDFs for the same global `Paper`.

**Status: blocking ADR/Product Owner decision (OPEN-2).** The canonical content source is clear; the tenant qualification of the derived representation is not.

### Q5. What is the canonical identity of a `DocumentChunk`?

**Partially answered; an ADR is required for cross-version identity.**

The target schema gives a persisted primary key `DocumentChunk.id` and a deterministic `(documentVersionId, ord)` uniqueness constraint. Within one immutable version, that is a stable identity. Across reprocessing/re-chunking, a new version creates new chunk rows; the documents do not define whether citations should pin the old version, follow the new version, or use a content-derived stable key.

**Recommended decision:** citations reference a specific `DocumentChunk.id` in an immutable `DocumentVersion`; versions referenced by citations are retained (or citations snapshot enough page/quote data to resolve independently). A content-hash key is possible but must be specified, not inferred. T4-1's `sha256(paperId:index:text)` is not a substitute because it is not persisted or versioned.

**Status: OPEN-3.**

### Q6. How are page numbers, offsets, bounding boxes and section paths represented?

**Answered for the field set; one semantics question remains.**

Authoritative representation:

- `pageNumber`: 1-based start page, always present.
- `endPage`: end page when a block/chunk spans pages.
- `bbox`: page-relative `{x,y,w,h}` in PDF points, top-left origin; approximate from Docling.
- `sectionPath`: heading breadcrumb, e.g. `4.2 Methodology`.
- `charStart`/`charEnd`: character offsets used for precise span highlighting.

**Ambiguity:** `DATA_MODEL.md` §4.4 says offsets are “within its source block”; `AI_RAG_ARCHITECTURE.md` §6 validation refers to offsets inside the chunk text. `Citation` stores offsets “within the chunk text” (`DATA_MODEL.md:481`). These are not the same coordinate system.

**Status: OPEN-4.** Specify whether chunk offsets are within the chunk, the source block, the page, or the document, and use one definition consistently in `DocumentChunk` and `Citation`.

### Q7. How are embeddings associated with chunk identity and model version?

**Answered by the target design, with a hardening decision.**

- `Embedding.workspaceId` is the tenant filter.
- `Embedding.chunkId` references `DocumentChunk`.
- `Embedding.model` is the model identifier.
- `Embedding.dimensions` records width.
- Unique `(workspaceId, chunkId, model)` makes re-embedding idempotent.
- Changing the model writes new rows; old rows are pruned only after cutover.
- Model/dimension validation happens before persistence.

**Hardening question:** the unique key omits `dimensions` and provider identity. If the same model string can produce different dimensions (misconfiguration or provider change), the unique key can collide. A composite `(workspaceId, chunkId, model, dimensions)` or a provider-qualified model key is safer.

**Status: OPEN-9.** This is a schema-hardening decision, not a reason to persist vectors without D-10b.

### Q8. How can dense retrieval independently retrieve candidates rather than rerank only lexical results?

**Answered by the target design.**

1. Embed the query once with the workspace's configured provider.
2. Run an independent pgvector similarity query filtered by `workspaceId`, allowed paper/project IDs, and `DocumentVersion.status = ready`.
3. Take the top-N dense chunks.
4. Run an independent lexical query (`websearch_to_tsquery`/`ts_rank_cd` on `DocumentChunk.searchVector`) with the same filters.
5. Fuse the two lists by `DocumentChunk.id` with RRF.
6. Apply top-k after fusion.

The current T4-1 implementation cannot do this because it has no persisted vectors and no independent dense candidate list; it embeds only the top 24 lexical candidates (`retrieval.ts:449-475`).

### Q9. What is the smallest architecture that satisfies the original roadmap without overengineering?

**Recommendation, subject to the open decisions.** The smallest coherent architecture is:

1. **Reuse `Topic` as the hierarchy.** Do not add `ResearchArea`/`PaperResearchArea`; the P2 `Topic`/`WorkspacePaperTopic` substrate already provides the tree and paper classification, and R-05 ratified it. Correct the roadmap wording rather than build a second tree.
2. **Add only `Project` + `WorkspacePaper.projectId` + project CRUD/filing + a project ACL predicate.** Do not add `ProjectMember` in v1.
3. **Add a versioned document layer:** `Document`, `DocumentVersion`, `DocumentChunk`, `ExtractionJob` (or a documented bridge to the existing `BackgroundTask`), plus `Embedding`.
4. **Reuse the existing worker plane.** Do not add a second queue/worker if the P1 `BackgroundTask` worker can execute extract/chunk/embed handlers; add only the Docling sidecar and a document job type. If `ExtractionJob` is required for provenance, define its relationship to `BackgroundTask` explicitly (OPEN-8).
5. **One extraction pipeline, two quality levels.** Docling is the structured extractor; `unpdf`/`PaperFileExtract` is the fallback. No second upload path, no second byte store.
6. **One vector store:** pgvector on the existing Postgres. No external vector database.
7. **One tenant rule:** private PDF-derived versions/chunks are workspace-owned; only genuinely shared/public bytes may be global. Do not copy the blueprint's global-chunk assumption without OPEN-2.
8. **Then T4-1/T4-2/T4-4:** independent dense + FTS + RRF, Citation validation, Conversation persistence.
9. **No graph database, no `KnowledgeNode`, no generic polymorphic node store.** Project and Document are typed relational entities.

This is smaller than building a new worker app, a new research-area tree, a project membership system, or a separate vector database. It still satisfies the original roadmap's functional acceptance criteria, provided the open tenancy/version decisions are settled.

---

## 8. Security implications

### 8.1 Current recovery path

| Check | Result |
|---|---|
| Route workspace authoritative | **PASS** — `resolveApiWorkspace` uses the route ID. |
| Service re-checks active membership | **PASS** — `assertActiveMember` rejects disabled/deleted/former members. |
| Cross-workspace paper ID | **PASS** — 404 via `canAccessPaper`. |
| Workspace scope only visible rows | **PASS** — `state: "visible"` and workspace filter. |
| Cached extraction tenant scoping | **PASS** — `ownerWorkspaceId` is the lookup key. |
| Embedding failure cannot widen access | **PASS** — falls back to the authorized lexical set. |
| Project scope fail-closed | **PASS** — explicit 501, not a false empty success. |
| No D-02 content widening | **PASS** — retrieval does not read annotations/reports/findings. |

### 8.2 Blocking target-design issue: global chunks vs private bytes

This is the most important security finding in the audit.

Authoritative statements conflict:

- `DATA_MODEL.md:399`: `Document`, `DocumentVersion`, `DocumentChunk`, `ExtractionJob` are **global** — “content-addressed and shared across workspaces, exactly like the existing `Paper`/`PaperFile`.”
- `DATA_MODEL.md:400`: global document entities are gated through `canAccessPaper(workspaceId, paperId)`.
- `P0-product-decisions.md:684`: every row in the file/artifact part, including `PaperFileExtract`/cached text and “all snapshots/thumbnails/derived representations”, has **private** storage access; “byte or cache sharing does not” occur across workspaces.
- `P0-product-decisions.md:385`: “Actual uploaded PDF bytes are Workspace-owned. Two Workspaces may reference the same canonical Paper without sharing access to their uploaded file objects.”
- `ADR-012`: “Chunks remain global (extract once); only the vectors are per-tenant.”

Because `Paper` is global and a `WorkspacePaper` can have different private bytes, a global `DocumentChunk` derived from Workspace A's private PDF would be readable by Workspace B if B merely has access to the same `Paper`. `canAccessPaper` would return true for B, and the chunk is global. That is a cross-tenant content disclosure of derived text — precisely what D-06 prohibits.

**Required resolution (OPEN-2):**

- Option A (recommended for safety): `DocumentVersion` and `DocumentChunk` carry an owner Workspace for private uploads; extraction is per workspace. Public/shared bytes may be deduplicated globally only under an explicit rule.
- Option B: chunks remain global only when the source `PaperFile` is globally shared/public; private-file chunks are partitioned by `ownerWorkspaceId`.
- Option C: a source-visibility join that proves the requesting workspace owns or may read the exact `PaperFile`; chunks are not accessed through `Paper` alone.

Any option must be encoded in the schema and service, not just documentation. Do not implement Phase 3 until this is decided.

### 8.3 Project isolation

- Project is Workspace-scoped; `workspaceId` must never come from the request body.
- Composite FK prevents a paper in Workspace A from being filed into a project in Workspace B.
- Active membership re-check is required on every project read/write; a former member must not regain access through a historical project ID.
- v1 project access = workspace membership. If `ProjectMember` is added later, it must be a new additive model, not a reinterpretation of existing rows.
- Project scope retrieval must not be implemented as “all papers with this project name” or via `Topic`; it must use the project ID and workspace-qualified rows.

### 8.4 Embeddings and vector retrieval

- Every vector row and every vector query must be workspace-scoped.
- The paper/project filter must be part of the vector query, not a post-fetch filter.
- A missing embedding config must degrade to lexical, not to unfiltered vectors.
- A malformed/dimension-mismatched vector must fail closed.
- Model change must not mix incompatible vectors in one ranking.
- Do not store provider keys in `Embedding` rows; keep the existing encrypted/destination-bound config.

### 8.5 Citations

- A citation must resolve only within the owner Workspace and the current user's authorized content.
- Validate `workspaceId`, owner, source chunk/paper/annotation, and page/quote server-side.
- Do not trust model-supplied chunk IDs or page numbers.
- `Citation.ownerId` is polymorphic and app-enforced; each owner type needs an explicit same-workspace check. This is a known design caveat, not an invitation to skip validation.
- A citation must not become an existence oracle for another tenant's chunk. Return 404 or drop the citation.

### 8.6 Conversations and publishing

- Conversations are private to one user; no shared row.
- Publishing is explicit, attributed, audited and does not change the original conversation's privacy.
- A former member cannot read a conversation through a historical ID.
- Publication must re-check the source citation and target visibility.
- Audit/activity metadata must remain id-only; no message text, quotes or document content.

### 8.7 Archived workspaces and retention

- Retrieval reads in an archived workspace are allowed only if the existing read policy allows them; writes are rejected.
- Archiving must not delete project filings, chunks, embeddings or citations.
- Citation/version retention must be explicit; do not prune a version that a citation still references without a resolution strategy.

---

## 9. Proposed implementation sequence

This sequence uses only existing task IDs. It is a recovery order, not a new roadmap.

| Stage | Task IDs | Work | Exit criteria | Dependencies |
|---|---|---|---|---|
| 0 | — (decision gate) | Resolve OPEN-1, OPEN-2, OPEN-5/6 and the Topic/ResearchArea documentation. | Written decisions; no code. | Product Owner + architecture. |
| 1 | T2-2 (with Phase 2 UI scope) | Project model, `WorkspacePaper.projectId`, CRUD/filing, `canManageProjects`, composite FK/index. | Phase 2 acceptance for project; existing library rows unaffected; DB/route/E2E tests. | Stage 0 for scope semantics. |
| 2 | T3-3 | Document/Version/Chunk/Embedding schema, tenancy-safe; pgvector preflight; additive migrations. | Fresh DB applies; drift zero; cross-tenant version/chunk tests; no destructive change. | OPEN-2/OPEN-8/OPEN-9. |
| 3 | T3-2, T3-4, T3-5 | Docling sidecar + contract; page-aware extract handler; page-preserving chunker; FTS. | New paper produces page-aware chunks; fallback works; sidecar internal-only; chunk tests green. | Stage 2; existing `PaperFile`/`getPaperText`. |
| 4 | T3-6 | Embed job persists vectors; model/dimension validation; vector index; re-embed/cutover. | Vectors persisted; tenant-filtered; model change safe; lexical fallback. | D-10b (OPEN-1); Stage 2/3. |
| 5 | T4-1 completion | Project scope resolver; independent dense + Postgres lexical; RRF; page-aware source IDs. | All three scopes; ACL; independent dense recall; citation-ready IDs. | Stages 1–4; M2/M6. |
| 6 | T4-2 | Citation model + server-side validation. | Only verified citations persist; page correction; cross-tenant rejection. | Stage 5. |
| 7 | T4-3 | SSE citation event + client handling. | Final citation payload; no-citation state; stream regression. | Stage 6. |
| 8 | T4-4 | Conversation/Message schema + migration; scoped chat persistence. | Private conversations; scope FK; backfill policy; compatibility reader. | Stages 1/5/6; OPEN-11. |
| 9 | T5-2, T5-3 | Citation attach in editor; explicit AI-answer publish to finding/discussion; copied citations; `ai_assisted`; audit. | P5 acceptance: finding cites chunk/annotation/paper and resolves; only explicit publish shares; provenance shown. | Stage 8; existing P5 outputs. |
| 10 | P5 closure | Re-run closure audit. | P5 PASS against original criteria, or documented remaining gates. | All above. |

**Parallelization:** Stage 1 (T2-2) is independent of Stages 2–4 and can run in parallel once the project semantics are settled. Stage 2 must not start before OPEN-2 is resolved. Stage 6 must not start before Stage 5. Stage 9 must not start before Stage 8/6.

**Preservation rule:** Do not delete or rewrite the T4-1 recovery. Replace its in-memory candidate construction behind the same route/service contract, keep the lexical fallback and RRF helpers where correct, and add repository reads for persisted chunks/vectors.

---

## 10. Required ADRs / Product Owner decisions

These are **proposed decisions**, not created ADRs. No status is promoted by this audit.

| ID | Decision | Why it is needed | Owner | Blocks |
|---|---|---|---|---|
| OPEN-1 | Activate D-10b (persist embeddings) and define D-10a's Phase 3 scope. | Vector persistence was explicitly deferred; T4-1 now demonstrates the query. | Product Owner | T3-6, T4-1 dense, M5 |
| OPEN-2 | Chunk/document tenancy: global vs workspace-owned derived representations. | Global chunks can leak private PDF text across workspaces, conflicting with D-06. | Product Owner + architecture | T3-3, T3-4, T4-1, M3/M4 |
| OPEN-3 | Citation-to-chunk identity across reprocessing: pin version, stable key, or snapshot. | Reprocessing creates new chunks; citations must not break or point at wrong content. | Architecture + product | T4-2, M7, retention |
| OPEN-4 | Offset coordinate system for `DocumentChunk` and `Citation`. | Docs say “source block” and “chunk text”; these are different coordinates. | Architecture | T3-5, T4-2 |
| OPEN-5 | Confirm one project per WorkspacePaper, or approve a many-to-many model. | ADR-004 says one; the product may need multiple. | Product Owner | T2-2, project scope |
| OPEN-6 | Project scope semantics for archived/visible papers; whether archived workspaces are readable. | Workspace scope uses visible only; project must match or be explicitly different. | Product + engineering | **RESOLVED 2026-11-30** — Option A approved (`PHASE-2-CLOSURE-AUDIT.md` §5.5; P0 `D-20`); archived Projects stay readable/authorized-retrievable, hide from active pickers, reject new filings. |
| OPEN-7 | Ratify/correct the roadmap wording `ResearchArea` -> `Topic` (and `PaperResearchArea` -> `WorkspacePaperTopic`). | The implemented hierarchy is `Topic`; building a second tree would be unauthorized rework. | Product Owner + architecture | **RESOLVED** — R-05 `APPROVED`; closure-audit documentation correction applied. |
| OPEN-8 | Reuse the existing `BackgroundTask` worker or add a separate `ExtractionJob` queue. | The roadmap names `apps/worker`/`ExtractionJob`; P1 already has a worker. Two queues would be overengineering. | Architecture | T3-1/T3-3 |
| OPEN-9 | Embedding uniqueness/key: include dimensions/provider identity? | `(workspaceId, chunkId, model)` alone may collide on dimension changes. | Architecture | T3-3, T3-6 |
| OPEN-10 | Citation owner polymorphism and cross-tenant validation rules. | `ownerType/ownerId` is app-enforced; each owner needs a same-workspace check. | Architecture + security | T4-2, P5 |
| OPEN-11 | `PaperChatMessage` migration edge cases for multi-membership users. | Historical rows lack `workspaceId`; auto-guessing ownership is unsafe. | Product + data | T4-4 |
| OPEN-12 | Accept the reduced T4-1 scope (paper/workspace only, bounded) or require full three-scope/page-aware completion. | The current recovery is a bridge, not the authoritative definition. | Product Owner | T4-1 closure, Phase 5 |

**Already answered and not open:** Project is Workspace-scoped (ADR-004/D-07); `ProjectMember` is deferred (ADR-005); `Topic` supersedes the generic `KnowledgeNode` hierarchy (R-05); no graph database or generic `KnowledgeNode` (ADR-016/D-12); embeddings use the approved external service (D-10a/P1-T06).

---

## 11. Risks and migration considerations

| Risk | Consequence | Mitigation |
|---|---|---|
| Implementing global chunks from private PDFs | Cross-tenant disclosure of extracted text. | Resolve OPEN-2; make private-derived versions/chunks workspace-owned; test with two workspaces and different PDFs for the same `Paper`. |
| Starting Phase 3 schema before OPEN-2 | Rework of `Document`/`Version`/`Chunk` tenancy and all backfills. | Decision gate before T3-3. |
| Enabling pgvector on the wrong Postgres image | Extension unavailable at migrate/deploy. | Preflight; use a pgvector-enabled Postgres image or install the extension; do not assume `postgres:16-alpine` supports it. |
| Adding Project with a required field/backfill | Existing libraries break. | `projectId` nullable, zero backfill; project is opt-in. |
| Deleting old `PaperFile` objects during re-upload | Old citations/versions become unresolvable. | Retain version/object until citations are migrated or explicitly pruned; never prune cited versions silently. |
| Re-chunking changes chunk IDs | Citations point at missing/wrong chunks. | OPEN-3; pin versions or use a stable key; keep old versions. |
| Embedding model/dimension change | Mixed incompatible vectors. | Key by model/dimensions; validate; re-embed into new rows; cut over. |
| Re-embedding cost/provider outage | Slow or failed retrieval. | Lexical fallback; bounded batches; job retries; no tenant fallback. |
| FTS/CJK quality | Weak lexical recall for CJK. | Use the existing CJK-aware tokenizer as a fallback or configure Postgres text search; evaluate with fixtures. |
| Duplicate worker queues | Two job systems, inconsistent retries/observability. | OPEN-8; reuse the P1 worker or define a single bridge. |
| Second ingestion pipeline | Divergent bytes/versions/caches. | Extend `getPaperText`/`PaperFile`; keep `PaperFileExtract` fallback; no second upload path. |
| Citation owner polymorphism | Cross-tenant pointer or existence oracle. | Server-side owner/source validation; 404/drop; OPEN-10. |
| Former-member historical IDs | Regained access. | Re-check active membership on every read; never treat a historical ID as authorization. |
| T4-1 bounds mistaken for complete scope | False completion; missing pages/papers. | Keep the partial verdict; document 25/20/100k/24 limits until replaced. |
| Documentation label collision (`P4-T4-1`) | Reviewers confuse execution P4 with roadmap Phase 4. | Use “roadmap T4-1” in future reports; do not rewrite historical reports. |

**Migration rules to preserve:**

- Never edit an applied migration. The repository currently has **46 migrations**; all new work is additive.
- `packages/core` remains Prisma-free; new pure rules get unit tests.
- Every new route uses the authoritative workspace resolver plus `safeParse`.
- No destructive backfill of `PaperFileExtract`, `WorkspacePaper`, or P5 content.
- Keep `PaperChatMessage` until the approved conversation backfill and compatibility window.
- Keep the existing P3/P4/P5 tables and tests intact.

---

## 12. Recommended next implementation task

### Recommendation

**Implement T2-2 — the Project model, `WorkspacePaper.projectId`, project filing and project authorization — before starting Phase 3 schema work.**

Why this is the right next task:

1. It is fully specified by ADR-004/ADR-005 and `DATA_MODEL.md` §3.2/§3.4; it does not require a new product concept.
2. It is additive and low-risk: nullable `projectId`, no backfill, no change to existing library rows.
3. It unblocks project-scoped retrieval, project Conversations and the project half of Phase 5.
4. It is independent of the unresolved chunk-tenancy and D-10b decisions, so it can proceed while those decisions are made.
5. It removes the `501 PROJECT_SCOPE_UNAVAILABLE` branch honestly rather than faking project scope with `Topic`.

### Exact next-task scope

- Add `Project` and `WorkspacePaper.projectId` with the composite tenant FK and indexes.
- Add project CRUD, file/unfile paper, and a minimal project picker/list.
- Add `canManageProjects` and a project access predicate (active membership read; owner/admin manage).
- Add tests: cross-workspace project rejection, former-member rejection, nullable/zero-backfill behavior, route permissions, E2E filing.
- Rehearse the additive migration on a disposable DB; verify zero drift.
- Do not add `ProjectMember`.
- Do not add a second hierarchy; `Topic` remains the tree.
- Do not modify T4-1 retrieval yet; T4-1 project scope is a separate follow-up after T2-2.

### Then, before T3-3

Obtain OPEN-1, OPEN-2, OPEN-3 and OPEN-4 decisions. In particular, do not create `Document`/`DocumentChunk` until chunk tenancy is settled; otherwise the smallest safe tenancy fix will require a second migration and a data migration.

### Do not do

- Do not mark T4-1 complete on the current recovery.
- Do not implement project scope by reusing `Topic` IDs.
- Do not persist embeddings without D-10b/OPEN-1.
- Do not make private-PDF-derived chunks global.
- Do not add a second ingestion pipeline, worker queue, graph database, or generic `KnowledgeNode`.
- Do not create a `Citation` table before the chunk substrate exists.
- Do not drop `PaperChatMessage` before the approved Conversation backfill.

---

## Verdict

**PARTIAL.**

- Phase 2: `Topic`/`WorkspacePaperTopic` are valid alternate implementations of the hierarchy and paper classification, but `Project`, `WorkspacePaper.projectId`, project filing and project-scoped authorization are missing. `/api/w/[workspaceId]/retrieval` correctly fails closed with `501` for project scope.
- Phase 3: document intelligence is missing — no `Document`, `DocumentVersion`, `ExtractionJob`, `DocumentChunk`, persisted `Embedding`, pgvector index, Docling sidecar or `apps/worker`. The existing flat `PaperFileExtract` and external embedding adapter are reusable foundations, not the Phase 3 implementation.
- Phase 4 T4-1: the recovery is safe and useful, but partial even for paper/workspace scope due to the 25-paper/20-chunk/100k-character/24-dense bounds; project scope and independent dense retrieval are absent.
- Phase 5: the closure verdict is correctly PARTIAL. Citation resolution and AI-answer publishing cannot be implemented until T4-1/T4-2/T4-4 exist.

The next implementation task is **T2-2 Project**, with the Phase 3 decisions gated before any document schema is written. The current T4-1 code must be preserved and adapted, not removed.
