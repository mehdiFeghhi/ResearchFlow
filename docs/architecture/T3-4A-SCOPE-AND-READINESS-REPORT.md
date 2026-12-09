# T3-4A — Scope and Readiness Report

**Status:** Inspection and planning only. **No implementation is authorized by this report.**
**Date:** 2026-12-06
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Prepared by:** OpenCode agent, read-only repository and environment inspection
**Deliverable:** `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md`

**Verdict:** **READY WITH OPEN DECISIONS** for T3-4a as defined by the authoritative roadmap.
**Separate verdict for entity extraction/resolution:** **BLOCKED / NOT AUTHORIZED** — it is not part of T3-4a and no approved task or schema authorizes it.

> **Sequencing amendment (2026-12-07).** `PD-PM-06` approves Project Manager V1
> ahead of T3-4a. This report's technical scope, findings, and verdict for T3-4a
> are unchanged. T3-4a is now the next **document-intelligence** task after
> Project Manager V1, not unconditionally the next implementation task in the
> repository. Historical statements below that call T3-4a "next" should be read
> with that amendment; they are not rewritten because this report is a dated
> assessment of T3-4a's own scope.

**Labels used in this report**

| Label | Meaning |
|---|---|
| `[AUTHORITATIVE]` | Directly stated by the current roadmap/architecture documents inspected in this task. |
| `[APPROVED]` | An explicit Product Owner or engineering decision already recorded in the repository. |
| `[VERIFIED]` | Independently checked against the repository, Git state, code, or local environment during this inspection. |
| `[RECOMMENDATION — NOT APPROVED]` | A proposed design or sequencing choice that requires explicit approval before implementation. |
| `[OPEN DECISION]` | A real ambiguity or conflict that must be resolved before or during implementation. |

---

## 1. Executive summary

1. **The authoritative T3-4a is a page-aware extraction worker, not entity extraction.** Every current authoritative source defines T3-4a as the `unpdf` page-aware fallback worker that writes `ExtractedPage`/`ExtractionBlock` rows and flips the active generation. Entity extraction, entity resolution, entity linking, semantic relation extraction and Knowledge Graph construction are not T3-4a. The closest approved future directions are Phase 3H (`DocumentElement` hierarchy and optional LLM enrichment) and Phase 7 / P5 (`KnowledgeRelation` over typed canonical entities), neither of which authorizes entity extraction in T3-4a.

2. **T3-4a requires no database migration and no new queue.** The authoritative task table records `Schema: none`. T3-4a reuses the T3-2 extraction tables, the T3-3 chunk tables and the existing `BackgroundTask` queue. It adds `document.extract` and `document.chunk` handlers to the existing worker.

3. **T3-3 deliberately left one integration gap for T3-4a.** `activateExtractionRun` and `activateChunkSet` are separate services. The T3-3 independent acceptance audit explicitly requires T3-4a to add a transactional `activateGeneration` that flips `activeExtractionRunId` and `activeChunkSetId` together. The later T3-3 final audit did not add that service; it remains missing. Without it, starting a new generation creates a retrieval gap or requires clearing one pointer first.

4. **Two prompt constraints conflict with the authoritative task definition.**
   - The prompt excludes “a new worker or queue”; the authoritative T3-4a is worker/handler work. This report interprets the exclusion as **no new worker process and no second queue**: add handlers to the existing `BackgroundTask` worker.
   - The prompt excludes UI changes; the authoritative T3-4a table lists “status badges (minimal)”. T3-6 separately owns upload/reprocess/status UI. Recommendation: keep T3-4a backend-only and defer badges to T3-6, but this requires an explicit decision.

5. **T3-4a needs no model, provider, embedding endpoint, GPU or download.** It is deterministic local `unpdf` extraction. OpenCode Go currently exposes chat models only; no embedding model is available from it. Local `bge-m3` weights exist, but no embedding server is running, vLLM is absent, and the existing embedding adapter deliberately blocks localhost/private endpoints. That matters for T3-5, not T3-4a.

6. **Entity mentions and canonical entities are conceptually distinct and must remain separate if that work is ever approved.** A mention is an evidence-bound span in a specific chunk/page/run; a canonical entity is a resolved identity. Merging them into one table would destroy provenance and make reversible resolution impossible. No such schema exists or is approved today.

---

## 2. Verified Git baseline

### 2.1 Repository identity and branch state

| Item | Verified value |
|---|---|
| Repository root | `/home/mehd/Researcher_Lab/paper-viewer` (`.git` at this path) |
| Current branch | `feat/t3-3-chunk-persistence` |
| `HEAD` | `5b4416bc46972828f3e1cbf204572734ed4a7b39` |
| `origin/main` | `a645210c97e4218de41c7565c35301ffc5edd48f` |
| `origin/main` merge commit | `a645210c97e4218de41c7565c35301ffc5edd48f` — “Merge pull request #4 from mehdiFeghhi/feat/t3-3-chunk-persistence” |
| Merge parents | `ac24188764fbfebff756b571da1d9b8b14d8aab1` and `5b4416bc46972828f3e1cbf204572734ed4a7b39` |
| `HEAD` tree hash | `38bf1fc0825ed579cfa1f09f95e83776f3ab21b0` |
| `origin/main` tree hash | `38bf1fc0825ed579cfa1f09f95e83776f3ab21b0` |
| Working tree | **Clean** — no staged, unstaged or untracked files before this report |
| Stashes | None |
| Worktrees | One worktree: this repository at `HEAD` |
| Local `main` | `ac24188`, behind `origin/main` by 2 (the T3-3 feature commit and merge commit) |
| Divergence `origin/main...HEAD` | `1 0` — `origin/main` has the merge commit; `HEAD` has no commit absent from `origin/main` |

**Interpretation:** the checked-out T3-3 feature branch is already contained in `origin/main`. Its **tree is byte-identical** to the verified merge commit, so the documentation audit was performed against the same content as `origin/main` even though the local branch pointer is one commit behind the merge. No branch switch, reset, stash, clean, checkout or history operation was performed.

`git diff --stat origin/main HEAD` was empty. `git rev-parse HEAD^{tree}` and `git rev-parse origin/main^{tree}` produced the same hash.

### 2.2 T3-3 provenance

| Item | Value |
|---|---|
| T3-3 feature commit | `5b4416bc46972828f3e1cbf204572734ed4a7b39` |
| Commit subject | `feat(chunking): add immutable workspace-scoped chunk persistence` |
| Merge PR | #4 |
| T3-3 final independent audit | `PASS WITH NON-BLOCKING FINDINGS` (`T3-3-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md`) |
| T3-3 migration | `20261206120000_t3_3_chunk_persistence` |
| Repository migration count at this baseline | 59 |

### 2.3 Restrictions honored

- No existing work was discarded, overwritten, reset, stashed or cleaned.
- No branch was created or switched.
- No commit, push, tag or pull request was performed.
- No application source, schema, migration, test, configuration or existing documentation was modified.
- The only file created by this task is this report.

---

## 3. Current implementation state after T3-3

### 3.1 Schema and active pointers `[VERIFIED]`

The current Prisma schema contains the following implemented, Workspace-owned document pipeline:

| Model | Purpose | Key T3-4a-relevant fields |
|---|---|---|
| `Document` | Workspace representation of one global Paper | `workspaceId`, `paperId`, `currentVersionId` |
| `DocumentVersion` | Immutable byte revision plus active-generation pointers | `paperFileId`, `sha256`, `pageCount`, `status`, `activeExtractionRunId`, `activeChunkSetId`, `extractor` |
| `ExtractionRun` | One domain extraction attempt and its provenance | `backgroundTaskId`, `idempotencyKey`, `engine`, `engineVersion`, `configHash`, `status`, `error`, timestamps |
| `ExtractedPage` | Immutable page text/geometry snapshot | `pageNumber`, `widthPt`, `heightPt`, `rotation`, `text`, `textSha256` |
| `ExtractionBlock` | Immutable structural unit used for chunking | `ord`, `kind`, `text`, `bbox`, `sectionPath`, `charStart`, `charEnd`, `tableMeta` |
| `ChunkSet` | Immutable chunking generation | `extractionRunId`, `chunkerVersion`, `configHash`, `status` |
| `DocumentChunk` | Immutable retrieval/citation unit | `chunkSetId`, `pageId`, `ord`, `text`, `charStart`/`charEnd`, `bbox`, `chunkKey`, `searchVector` |
| `BackgroundTask` | Existing durable queue | `type`, `payload`, `status`, `attempts`, `maxAttempts`, lease fields |

Implemented guarantees that T3-4a must preserve:

- `DocumentVersion.activeExtractionRunId` and `activeChunkSetId` are explicit pointers. Active state is never inferred from `createdAt`, version number or insertion order.
- Completed `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `ChunkSet` and `DocumentChunk` snapshots are immutable at the database layer.
- Composite tenant foreign keys pin every document-derived row to one Workspace, one Document/Version and one source run.
- A `READY` current `DocumentVersion` cannot leave `READY` while `Document.currentVersionId` references it.
- A `ChunkSet` can be activated only when it is `READY`, has at least one chunk and was built from the version’s currently active `ExtractionRun`.
- `DocumentChunk` offsets are nullable and are stored only when the generated text is an exact slice of the pinned page snapshot.

### 3.2 Services and code `[VERIFIED]`

| Area | Existing implementation |
|---|---|
| Extraction persistence | `packages/db/src/extraction.ts` — create/start/succeed/fail/activate run, activate document version, page/block creation, reads |
| Extraction state machine | `packages/core/src/extraction-lifecycle.ts` — Prisma-free transitions and sanitization |
| Chunking | `packages/db/src/chunking.ts` — build/ready/fail/activate chunk set, reads, idempotent rebuild |
| Chunker core | `packages/core/src/chunking.ts` — deterministic page-preserving chunker |
| Worker engine | `apps/web/lib/background/worker.ts` — claim/lease/retry/shutdown; `BackgroundTask` is the only queue |
| Worker entry point | `apps/web/scripts/task-worker.ts` — existing standalone worker process |
| Task registry | `apps/web/lib/background/task-types.ts` — `infrastructure.noop`, `embedding.generate` |
| Handlers | `apps/web/lib/background/handlers.ts` — built-in no-op handler; embedding handler in `apps/web/lib/embedding/task-handler.ts` |
| Workspace re-verification | `apps/web/lib/background/workspace-guard.ts` — workspace status, creator membership, Paper/LibraryResource scope |
| Extraction observability | `apps/web/lib/documents/extraction-runtime.ts`, `extraction-observer.ts` |
| Chunk observability | `apps/web/lib/documents/chunking-runtime.ts`, `chunking-observer.ts` |
| Current flat extraction | `apps/web/lib/pdf-extract.ts` — `unpdf.extractText(..., { mergePages: true })` |
| Current full-text bridge | `apps/web/lib/paper-text.ts` — `PaperFileExtract` cache plus private storage/arXiv fallback |

### 3.3 What is still missing

- No `document.extract` or `document.chunk` handler.
- No per-page extraction, page dimensions/rotation, text-item bbox normalization or block generation.
- No combined `activateGeneration` service that flips both active pointers in one transaction.
- No production `DocumentVersion` creation or normal `PENDING → PROCESSING → READY/FAILED` transition service.
- No entity mention, canonical entity, entity alias, entity resolution or semantic relation model.
- No persisted embeddings, Qdrant integration, retrieval/RAG, citations, upload/reprocess/status endpoint, or status UI.
- No separate `apps/worker` package; the existing standalone worker script is the execution boundary.

---

## 4. Authoritative roadmap findings

### 4.1 Direct evidence

| Document and location | Authoritative statement | Consequence for T3-4a |
|---|---|---|
| `DEVELOPMENT_ROADMAP.md` §“Phase 3 — Worker and Document Intelligence”, status line 106 | “T3-1 … T3-2 … and T3-3 … are implemented; **T3-4a (page-aware extraction worker) is next**.” | T3-4a is the next **document-intelligence** task (after the `PD-PM-06` Project Manager V1 resequencing) and is a worker task. |
| `IMPLEMENTATION_PLAN.md` line 184 | Target sequence: “T3-3 chunker core + `ChunkSet`/`DocumentChunk` [IMPLEMENTED 2026-12-06] → **T3-4a unpdf page-aware worker** → T3-4b Docling sidecar …” | T3-4a is explicitly the `unpdf` page-aware worker, before Docling. |
| `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10.2 line 776 | T3-4a: “**Page-aware extraction worker (unpdf fallback)**”; depends on T3-2/T3-3; `Schema: none`; `document.extract` / `document.chunk` handlers; page text + text-item bboxes; active flip; worker re-verifies workspace; new task types in policy registry; non-goal “Docling structure”. | No migration. Two handlers. Bboxes and active flip are in scope. Docling is T3-4b. |
| `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.5 line 455 | “implement the `unpdf` page-aware fallback first (T3-4a), then the Docling sidecar (T3-4b). Both write the same `ExtractedPage`/`ExtractionBlock` contract … Scanned/no-text pages degrade to page-only citations.” | T3-4a must write the T3-2 contract. Page-only degradation is a stated requirement/edge case. |
| `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.3 lines 390–430 | `DocumentVersion.status` flow `PENDING → PROCESSING → READY/FAILED`; “`READY` means an active chunk set exists”; “`activeExtractionRunId` and `activeChunkSetId` flip in one transaction only after the new result/chunk set is complete.” | T3-4a must implement the combined activation and respect `READY` semantics. |
| `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10.3 line 798 | Smallest coherent sequence: “5. T3-4a unpdf page-aware worker.” | Confirms ordering. |
| `T3-3-INDEPENDENT-ACCEPTANCE-AUDIT.md` line 53 | “A single SQL `UPDATE` setting both `activeExtractionRunId` and `activeChunkSetId` to a consistent new pair succeeds … This is the mechanism T3-4a must use.” | Combined pointer flip is mandatory. |
| `T3-3-INDEPENDENT-ACCEPTANCE-AUDIT.md` line 205 | “No combined activation service … **T3-4a must add a transactional `activateGeneration`** that flips both pointers together; otherwise switching generations requires clearing the chunk pointer first, creating a retrieval gap.” | Add the service; no schema change required. |
| `T3-2-IMPLEMENTATION-REPORT.md` lines 244, 251, 377 | `document.extract` remains a future T3-4 handler; T3-4 calls the extraction runtime boundary; production status transitions belong to T3-4. | T3-4a owns handler integration and version status transitions. |
| `T3-3-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md` line 311 | T3-3 does not implement “entity extraction”. | Entity extraction was not slipped into T3-3 and is not inherited by T3-4a. |
| `DEVELOPMENT_ROADMAP.md` §“Phase 3H” lines 108–130 | Approved direction for `DocumentElement` hierarchy, typed intra-document relations, optional LLM semantic enrichment, and structure-aware representations. “Not scheduled or implemented. Schema is `PROPOSED`.” | The closest future home for concept/claim/mention-like document elements. Not T3-4a. |
| `DEVELOPMENT_ROADMAP.md` §“Phase 7 / P5” lines 187–208 | Proposed cross-paper Knowledge Graph over typed canonical entities with provenance-bearing `KnowledgeRelation`; “AI-suggested edges require human acceptance to become verified”. | The closest future home for semantic relations and graph construction. Not T3-4a. |
| `DATA_MODEL.md` line 406 and §12 lines 1443–1523 | T3-1/T3-2/T3-3 implemented; `DocumentElement`/`DocumentElementRelation`/`DocumentEnrichment` are **PROPOSED** and authorize no migration. | No approved entity mention/canonical entity schema exists. |

### 4.2 What the roadmap does **not** say

The inspected authoritative documents do **not** define any of the following as T3-4a work:

- named-entity recognition or entity mention extraction;
- canonical entity creation or cross-document entity resolution;
- entity linking to external knowledge bases;
- semantic relation extraction;
- Knowledge Graph construction or lazy graph expansion;
- embeddings, vector indexing, Qdrant, retrieval, RAG or citation generation.

The absence is consistent across `DEVELOPMENT_ROADMAP.md`, `IMPLEMENTATION_PLAN.md`, `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`, `DATA_MODEL.md` and the T3-1/T3-2/T3-3 reports.

---

## 5. Exact T3-4a objective

### 5.1 Plain-language objective

T3-4a makes the existing document pipeline actually produce page-aware extraction results for a Workspace-owned document version. It adds two background task handlers:

1. **`document.extract`** reads the exact PDF bytes pinned by one `DocumentVersion`, extracts per-page text and approximate text-item geometry with `unpdf`, and writes one immutable `ExtractionRun` with its `ExtractedPage` and `ExtractionBlock` rows.
2. **`document.chunk`** takes the successful run, builds an immutable `ChunkSet`/`DocumentChunk` generation with the existing T3-3 chunker, and atomically flips both active pointers only after the new generation is complete.

It does **not** interpret, classify, resolve or link entities. It does **not** use an LLM. It does **not** build a graph.

### 5.2 Technical contract

| Contract element | Required behavior |
|---|---|
| Input | Server-injected `BackgroundTask` payload containing at least `paperId`, `documentId`, `documentVersionId` (and `extractionRunId` for `document.chunk`). The worker must re-query and re-verify every identifier. |
| Authorization | Existing worker `validateWorkspace` runs before the handler. The handler independently verifies the Document, DocumentVersion, PaperFile and Paper link all belong to `workspaceId`. |
| Source bytes | Read the exact `DocumentVersion.paperFileId`, not “latest PaperFile for paperId”. Verify `PaperFile.ownerWorkspaceId`, `PaperFile.paperId`, `PaperFile.sha256` and `DocumentVersion.sha256` before extraction. |
| Extraction | `unpdf@1.6.2` `getDocumentProxy`, per-page `extractText(..., { mergePages: false })`, per-page text items and page geometry/rotation. No network, model, OCR, Docling or LLM. |
| Pages | One immutable `ExtractedPage` per physical page: 1-based `pageNumber`, `widthPt`, `heightPt`, `rotation` in `{0,90,180,270}`, verbatim NUL-stripped `text`, `textSha256`. |
| Blocks | At least one immutable `ExtractionBlock` per non-empty page. T3-4a may use only conservative block kinds; it must not invent headings/tables/sections that it cannot prove. `sectionPath` and `tableMeta` are normally `null` in the unpdf fallback. |
| Geometry | Text-item bboxes are approximate. Store a bbox only after normalizing unpdf’s bottom-left PDF coordinates to the T3-2 top-left, unrotated-page convention and validating against page dimensions. Otherwise store `NULL`. Never claim exact highlight geometry from approximate items. |
| Offsets | `charStart`/`charEnd` are Unicode code-point offsets into the pinned `ExtractedPage.text`. Store them only when `Array.from(pageText).slice(charStart, charEnd).join("") === block.text`; otherwise both are `NULL`. |
| Chunking | After a run is `SUCCEEDED`, call the existing `buildChunkSetFromExtractionRun` with `activate: false`. Do not call `activateChunkSet` alone. |
| Activation | Add a transactional `activateGeneration` service that locks the version/run/chunk-set rows, verifies run `SUCCEEDED` + chunk set `READY` + same run/version/workspace, then performs one `DocumentVersion` update setting both pointers (and `extractor`; optionally `status=READY`). |
| Failure | Mark the run `FAILED` with a sanitized, bounded error. Do not activate anything. Keep the previous active generation untouched. A retry creates a new run. |
| Observability | Reuse the canonical extraction/chunk observers. Log IDs, states, page/block/chunk counts and durations only. Never log page text, block text, chunk text, PDF bytes or raw provider/error bodies. |
| Schema | None. No new table, column, enum, index or migration. |

### 5.3 What “page-aware” means here

It means the pipeline preserves page identity and page-level text/geometry. It does **not** mean semantic structure. Sections, headings, tables, figures, equations and captions are T3-4b (Docling) and Phase 3H work. T3-4a should produce a usable, deterministic, page-preserving fallback even when Docling is absent.

---

## 6. Scope

### 6.1 In scope `[AUTHORITATIVE]`

| Area | In T3-4a | Notes |
|---|---|---|
| `document.extract` handler | Yes | Page text, dimensions, rotation, blocks, bboxes, offsets. |
| `document.chunk` handler | Yes | Existing T3-3 chunker and persistence. |
| Worker policy registration | Yes | Add both task types to `TASK_WORKSPACE_POLICY`; no new queue. |
| Workspace re-verification | Yes | Existing guard plus handler-level checks. |
| Exact pinned source | Yes | Read `DocumentVersion.paperFileId`; verify hashes. |
| Combined activation service | Yes | Required by the T3-3 audit. |
| Version lifecycle transitions | Yes, with constraints | T3-2 defers production transitions to T3-4. Must respect current-version `READY` invariant. |
| Immutability and retry | Yes | Reuse T3-2/T3-3 guarantees. |
| Observability | Yes | Reuse canonical boundaries. |
| Tests | Yes | Unit, real-PostgreSQL, worker integration, negative/security. |

### 6.2 Out of scope `[AUTHORITATIVE]` / `[RECOMMENDATION — NOT APPROVED]`

| Area | Status | Reason |
|---|---|---|
| Entity extraction / NER | **Out** | Not assigned to T3-4a; no approved schema. |
| Entity normalization / alias resolution | **Out** | Future 3H/entity design, not T3-4a. |
| Entity resolution / deduplication | **Out** | Requires identity policy and append-only decisions, neither approved. |
| Entity linking to external KBs | **Out** | Not authorized. |
| Semantic relation extraction | **Out** | Phase 7 / 3H-3 direction; not scheduled. |
| Knowledge Graph construction / lazy expansion | **Out** | Phase 7 proposed, not approved. |
| Qdrant / vector index | **Out** | T3-5/T3-5a, D-38 open. |
| Embeddings / vector persistence | **Out** | T3-5, D-38 open. |
| RAG / retrieval | **Out** | T3-7. |
| Citation schema/resolver | **Out** | T3-8. |
| Upload/reprocess/status endpoints and badges | **Out of T3-4a backend scope; T3-6 owns them** | Authoritative T3-4a table lists minimal badges; this report recommends deferring all UI to T3-6. `[OPEN DECISION]` |
| Docling sidecar and structure | **Out** | T3-4b. |
| OCR for scanned PDFs | **Out** | T3-4b / future; T3-4a degrades to page-only. |
| New worker process or second queue | **Out** | Use existing `BackgroundTask` worker. Add handlers only. |
| New external service or model download | **Out** | No need; deterministic local extraction. |
| Prisma schema/migration changes | **Out** | Authoritative `Schema: none`. |

> **Scope extension (2026-12-08, final mission authorization):** the mission explicitly extended T3-4a to add Docling structured parsing and optional self-hosted OCR/VLM inference behind Docling. This supersedes the “Out” rows for the Docling sidecar, OCR, a new external service/model download and additive schema changes. The extension is optional and strategy-gated; `FAST_TEXT`/`unpdf` remains the default and existing behavior is preserved. See ADR-043, `OCR-INTEGRATION.md` and `T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md`.

### 6.3 Entity-operation taxonomy (do not conflate)

| Operation | Definition | In T3-4a? | Closest future home |
|---|---|---|---|
| **Entity extraction** | Identify entity mention spans and types in text (e.g., method, dataset, metric, person, organization). | **No** | 3H-2/3H-3 semantic elements; no approved mention model. |
| **Entity normalization** | Convert surface forms to a canonical lexical form, aliases or controlled vocabulary. | **No** | Future entity design. |
| **Entity resolution** | Decide whether two mentions refer to the same entity; may create/merge/split canonical identities. | **No** | Future entity design; Phase 7 typed entities if approved. |
| **Entity linking** | Map a mention to an existing canonical entity or external knowledge base. | **No** | Future entity design. |
| **Semantic relation extraction** | Extract typed relations between entities/claims (supports, contradicts, uses, evaluates). | **No** | 3H-3 / Phase 7. |
| **Knowledge Graph construction** | Materialize graph nodes/edges and traversal views over canonical entities and relations. | **No** | Phase 7 / P5 (proposed). |

T3-4a produces **text, pages and structural blocks only**. Those blocks are evidence that a future entity stage could consume, but T3-4a must not create entity rows, hypotheses or graph edges.

### 6.4 Scope conflicts with this task prompt

| Conflict | Authoritative position | Recommended handling |
|---|---|---|
| Prompt says “Do not implement … a new worker or queue”; T3-4a is a worker task. | T3-4a explicitly requires `document.extract`/`document.chunk` task handlers and worker re-verification. | Interpret as “no new worker process and no second queue”. Add handlers to the existing worker and keep `BackgroundTask` as the only queue. `[OPEN DECISION]` if the prompt intended no worker work at all, T3-4a cannot be implemented and is blocked by contradiction. |
| Prompt says “Do not implement frontend/UI changes”; authoritative T3-4a table lists “status badges (minimal)”. | T3-4a row includes minimal status badges. T3-6 separately owns upload/reprocess/status integration and badges. | Keep T3-4a backend-only; defer all UI to T3-6. Record the deviation explicitly. `[OPEN DECISION]` |
| Prompt frames T3-4a around entities; authoritative T3-4a is page-aware extraction. | Every current authoritative source says page-aware worker; entity work is 3H/Phase 7. | Do not change scope silently. Implement authoritative T3-4a; treat entity work as a separate, unauthorized future task. |

---

## 7. Proposed data model and relationships

### 7.1 Required models and migrations

**Required migrations for T3-4a: none.** `[AUTHORITATIVE]`

The authoritative T3-4a row records `Schema: none`. All required persistence already exists:

- `ExtractionRun`, `ExtractedPage`, `ExtractionBlock` — T3-2.
- `ChunkSet`, `DocumentChunk` — T3-3.
- `DocumentVersion.activeExtractionRunId`, `activeChunkSetId`, `status`, `pageCount`, `extractor` — T3-1/T3-2/T3-3.
- `BackgroundTask` — existing queue.

The only missing piece is a service-level combined activation, not a schema object.

### 7.2 Existing relationship chain

```
Workspace
  └── Document (workspaceId, paperId, currentVersionId)
        └── DocumentVersion (workspaceId, documentId, paperFileId, sha256, status)
              ├── PaperFile (workspace-owned bytes; exact file pinned by paperFileId)
              ├── ExtractionRun (attempt/provenance; engine=unpdf)
              │     ├── ExtractedPage (pageNumber, widthPt, heightPt, rotation, text, textSha256)
              │     └── ExtractionBlock (pageId, ord, kind, text, bbox, charStart/charEnd, sectionPath)
              └── ChunkSet (extractionRunId, chunkerVersion, configHash, status)
                    └── DocumentChunk (pageId, ord, text, offsets, bbox, chunkKey, searchVector)
```

Every document-derived row carries `workspaceId` and uses composite tenant foreign keys. There is no global extraction cache and no cross-Workspace reuse.

### 7.3 Data written by T3-4a

| Row | Written fields | Immutability |
|---|---|---|
| `ExtractionRun` | `workspaceId`, `documentVersionId`, `kind`, `backgroundTaskId`, `idempotencyKey?`, `engine="unpdf"`, `engineVersion`, `configHash`, `status`, `startedAt`, `finishedAt`, `error` | Identity/provenance frozen after terminal state; status follows T3-2 transitions. |
| `ExtractedPage` | `pageNumber`, `widthPt`, `heightPt`, `rotation`, `text`, `textSha256` | Write-once; corrections create a new run. |
| `ExtractionBlock` | `ord`, `kind`, `text`, `bbox`, `sectionPath`, `charStart`, `charEnd`, `tableMeta` | Write-once; only while parent run is `RUNNING`. |
| `ChunkSet` | `extractionRunId`, `chunkerVersion`, `configHash`, `status`, `finishedAt` | `BUILDING` only writable state; terminal after `READY`/`FAILED`. |
| `DocumentChunk` | Existing T3-3 fields | Write-once; insert only while set `BUILDING`. |
| `DocumentVersion` | `activeExtractionRunId`, `activeChunkSetId`, `extractor`, optionally `pageCount`, `status` | Pointers updated explicitly in one transaction; never inferred. |

### 7.4 No entity model in this task

There is no `EntityMention`, `CanonicalEntity`, `EntityAlias`, `EntityResolutionDecision` or `EntityRelation` model in the schema, and no approved migration creates one. Section 10 records a future recommendation only; it is **not** part of T3-4a and must not be implemented without a new design/approval task.

---

## 8. Workspace tenancy and security design

### 8.1 Ownership chain

`Workspace → Document → DocumentVersion → PaperFile/ExtractionRun/ChunkSet` is the only valid access chain. `Paper` remains global bibliographic identity; private bytes and all derived representations are Workspace-owned (`D-06c`/`D-22`).

### 8.2 Enforcement points

| Layer | Required enforcement |
|---|---|
| Queue authorization | Existing `verifyTaskWorkspace` re-checks workspace status and creator membership for `USER` tasks; declared in the policy registry, never from payload. |
| Handler authorization | Re-query `DocumentVersion` by `(workspaceId, id)`; re-query `Document` by `(workspaceId, id)`; prove `documentId`/`paperId` match; prove `PaperFile` belongs to the same Workspace/Paper; reject any mismatch. |
| Source bytes | Read exactly `DocumentVersion.paperFileId`. Do not use a “latest by paperId” helper, which could read different bytes than the version pins. |
| Database | Composite tenant FKs already reject cross-Workspace run/page/block/chunk/pointer rows. |
| Reads | Always filter by `workspaceId`; a foreign id behaves as not found (404-equivalent), not forbidden. |
| Errors | Sanitize and bound diagnostics; never include text, bytes, credentials or provider bodies. |
| Logs | IDs, states, counts, durations only. |
| External calls | None. `unpdf` runs locally on already-authorized bytes. |

### 8.3 Threat model

| Threat | Mitigation |
|---|---|
| Cross-Workspace task payload | Server-injected payload plus handler re-verification plus composite FKs. |
| Cross-Workspace PaperFile read | Resolve by `paperFileId` and verify `ownerWorkspaceId` and `paperId`; do not trust `paperId` alone. |
| Swapped document/version ids | Verify the full parent chain before creating a run or page/block. |
| Hash/bytes substitution | Compare `PaperFile.sha256` and `DocumentVersion.sha256`; fail closed on mismatch. |
| Historical row mutation | T3-2/T3-3 triggers reject updates/deletes; services never mutate terminal snapshots. |
| Pointer confusion | Explicit pointers only; combined activation; no `MAX(createdAt)` selection. |
| Text leakage through logs | Canonical observers log counts/ids only; no text fields. |
| Unauthorized inferred facts | T3-4a produces no inferred facts at all. Future inferred rows must carry separate provenance/status. |
| Retry duplication | New run per attempt; idempotency key and task correlation; active pointer flip remains idempotent/atomic. |

---

## 9. Provenance model

### 9.1 Provenance chain

T3-4a must preserve this chain for every extracted unit:

```
Workspace
  → Document
    → DocumentVersion (pinned PaperFile + sha256)
      → ExtractionRun (engine, engineVersion, configHash, backgroundTaskId)
        → ExtractedPage (pageNumber, textSha256)
          → ExtractionBlock (ord, kind, exact charStart/charEnd or NULL)
            → ChunkSet (chunkerVersion, configHash)
              → DocumentChunk (ord, pageId, offsets, bbox, chunkKey)
```

`DocumentChunk.id` remains the canonical citation identity; `chunkKey` is only a reproducibility helper. T3-4a does not create citations, but it must not destroy the provenance a future citation store will need.

### 9.2 Source-offset rules

- Offsets are **Unicode code points**, not UTF-16 code units or bytes.
- Offsets refer to the exact pinned `ExtractedPage.text`.
- A block range is stored only when it is an exact slice of that page text.
- If a block is synthesized, joined with separators, reordered, or cannot be proven exact, both offsets are `NULL`.
- A chunk range follows the same rule. T3-3 already enforces this conservatively; T3-4a must not weaken it by writing synthetic block offsets.

### 9.3 Bbox rules

- Store page-relative rectangles in PDF points with a top-left origin and unrotated page orientation (D-23/T3-2 convention).
- `unpdf` text items use bottom-left PDF coordinates; `width`/`height` are reported in device space and must be normalized against the page viewport.
- Approximate line/paragraph boxes are acceptable only if the approximation is documented and validated. Otherwise store `NULL`.
- Never present an approximate Docling/unpdf box as an exact highlight rectangle. T3-4a is a fallback; exact highlight geometry is re-derived at render time or supplied by a later structure engine.

### 9.4 Hash and drift detection

- `PaperFile.sha256` and `DocumentVersion.sha256` must match the bytes actually extracted.
- `ExtractedPage.textSha256` detects page-text drift.
- An extraction run's `engineVersion` and `configHash` identify the exact configuration.
- Re-extraction creates a new run/generation; it never rewrites a completed snapshot.

### 9.5 Explicit evidence vs inferred information

T3-4a produces **explicit evidence only**:

- page text is a deterministic extraction of the source bytes;
- blocks are deterministic partitions of that text;
- no model-generated hypothesis, entity identity, semantic relation or graph edge is created.

Any future inferred layer must use separate rows with origin/status/confidence/model provenance and must never be presented as verified fact. This report treats that as a hard architectural boundary.

---

## 10. Entity identity and resolution strategy

### 10.1 Applicability to T3-4a

**Not applicable.** T3-4a does not extract, normalize, resolve, link or relate entities. No entity table exists, no entity task is approved, and no authoritative document assigns entity work to T3-4a.

If the product intent is to start entity work now, that is a **new task and a roadmap change**, not a reinterpretation of T3-4a. It would require at minimum:

- a product decision on what an “important entity” is and whether identity is Workspace-local or global;
- a schema design for mentions, canonical entities, aliases and resolution decisions;
- a provenance/confidence model for deterministic vs LLM-assisted extraction;
- human confirmation/merge/split semantics;
- a separate migration and acceptance audit.

### 10.2 Definitions

| Concept | What it owns | Why it is separate |
|---|---|---|
| **Mention** | A specific surface span in one chunk/page/run; offsets, quote, type, confidence, origin. | Evidence. It must remain pinned even if resolution changes. |
| **Canonical entity** | A resolved identity within a defined scope (recommended: Workspace); canonical name, type, status. | Identity. It can accumulate many mentions and aliases. |
| **Alias / surface form** | A normalized or observed name linked to a canonical entity. | Supports matching without rewriting mention evidence. |
| **Resolution decision** | An append-only record that links, creates, merges, splits or rejects an identity. | Makes automatic/human decisions auditable and reversible. |
| **Relation** | A typed assertion between entities/claims, with origin/confidence/status. | Inferred relations are not the same as identity. |
| **Graph** | A read-time projection/traversal over canonical entities and relations. | A graph is a view, not the source of truth. |

**Entity mentions and canonical entities must be separate.** A mention is evidence-bound to one source span; a canonical entity is a reusable identity. Storing them in one row would lose the many-to-one relationship, make re-resolution destructive, and prevent a future split/merge from preserving history.

### 10.3 Recommended future identity/dedup strategy `[RECOMMENDATION — NOT APPROVED]`

If entity work is later authorized, the following is the lowest-risk direction:

1. **Scope:** canonical entities are Workspace-scoped. Cross-Workspace entity identity requires an explicit product/security decision; do not leak or share them by default.
2. **Mention creation:** deterministic first. Store the exact surface form, normalized form, page/chunk/run provenance, offsets, type and confidence. LLM-assisted mentions are additive and marked `LLM_INFERRED`.
3. **Candidate generation:** block by entity type and normalized token/alias overlap; do not compare every mention pair globally.
4. **Resolution:** create candidate links with a score; require a threshold for automatic linking and human confirmation for merges/splits above the risk threshold. Never destructively overwrite a prior decision.
5. **Append-only decisions:** `LINK`, `CREATE`, `MERGE`, `SPLIT`, `REJECT` records retain actor, algorithm/model, config fingerprint, confidence, evidence mention ids and timestamps.
6. **Merge/split:** merge creates/retains a canonical target and re-points aliases/decisions; split creates a new canonical identity and re-links only the affected mentions. Original mention provenance is never changed.
7. **Provenance:** every canonical entity is traceable to its mentions, and every mention to its chunk/page/run/version/document/workspace.
8. **Epistemic status:** deterministic and LLM-assisted origins are stored separately; inferred identity is never presented as verified fact without confirmation.
9. **Deletion/retention:** follow D-26; do not destroy mentions or decisions referenced by citations/artifacts.
10. **No automatic cross-paper merging:** cross-document resolution is a separate, explicitly authorized capability, not a side effect of extraction.

### 10.4 Entity open decisions `[OPEN DECISION]`

| Decision | Why it matters | Recommended option |
|---|---|---|
| Workspace-local vs global canonical entities | Cross-Workspace leakage and identity duplication. | Workspace-local first; global identity only by explicit decision. |
| Deterministic vs LLM-assisted extraction | Reproducibility vs recall. | Deterministic baseline; LLM enrichment additive and labelled. |
| Automatic vs human-confirmed merges | False merges are hard to reverse. | Automatic only above a high threshold; human confirmation for merges/splits. |
| Mention granularity | Token, phrase, sentence or chunk. | Span-level mention with exact offsets. |
| Entity type ontology | Fixed vs extensible. | Extensible, versioned vocabulary; unknown types degrade safely. |
| Relation storage | Reuse Phase 7 `KnowledgeRelation` vs separate table. | Separate intra-document relations from cross-paper graph edges; do not merge. |

None of these decisions is resolved by T3-4a, and none should be improvised during T3-4a.

---

## 11. Lifecycle and versioning requirements

### 11.1 State machines

**ExtractionRun** `[AUTHORITATIVE]`

```
QUEUED ──> RUNNING ──> SUCCEEDED
                  └──> FAILED   (terminal; retry creates a new run)
```

- `FAILED` is never reopened.
- `SUCCEEDED` requires at least one persisted `ExtractedPage`.
- Creation never activates.
- Activation only moves pointers; it does not mutate the run.

**ChunkSet** `[AUTHORITATIVE]`

```
BUILDING ──> READY
        └──> FAILED
```

- `BUILDING` is the only writable state.
- `READY` requires `finishedAt` and at least one `DocumentChunk`.
- `READY`/`FAILED` are terminal and immutable.

**DocumentVersion** `[AUTHORITATIVE]`

```
PENDING ──> PROCESSING ──> READY
   │             │
   └─────────────┴──────> FAILED (retryable with a new run)
```

- `READY` means an active chunk set exists.
- The current version cannot leave `READY` while `Document.currentVersionId` references it.
- T3-4a must not downgrade a current version to `PROCESSING`/`FAILED`; reprocessing a current version should use a new version (T3-6) or leave the existing status untouched.

### 11.2 Pointer rules

- `Document.currentVersionId` selects the version.
- `DocumentVersion.activeExtractionRunId` selects the extraction result.
- `DocumentVersion.activeChunkSetId` selects the chunk generation.
- No pointer is ever inferred from timestamps, ordinal or “latest insert”.
- Old runs/pages/blocks/chunks remain `READY`/historical after a flip; they are not deleted.

### 11.3 Combined activation requirement

T3-4a must add a service with semantics equivalent to:

```
activateGeneration({
  workspaceId,
  documentVersionId,
  extractionRunId,
  chunkSetId
})
```

Required behavior:

1. Lock `DocumentVersion`, `ExtractionRun` and `ChunkSet` rows `FOR UPDATE` in a stable order.
2. Verify the run is `SUCCEEDED` and belongs to the same Workspace/version.
3. Verify the chunk set is `READY`, has at least one chunk and was built from that exact run.
4. Perform one `DocumentVersion` update setting `activeExtractionRunId` and `activeChunkSetId` together; set `extractor` and, when appropriate, `status = READY`.
5. Do not clear either pointer first. Do not expose a state where the chunk pointer references a non-active run.
6. Emit one activation event with previous/new ids and counts only.
7. Leave the previous generation intact.

**No migration is required for this service.**

### 11.4 Retry, idempotency and failure

- `BackgroundTask` owns claim/lease/retry/backoff; T3-4a must not add another queue.
- A failed extraction attempt is a terminal `ExtractionRun`; a retry creates a new run with new identity/provenance.
- A failed chunk build is a terminal `ChunkSet`; a retry creates a new set from the same successful run.
- A failure never flips pointers and never deletes the previous active generation.
- `document.extract` may use `ExtractionRun.idempotencyKey` derived from the task/attempt/config; duplicate creation must not create two active generations. The exact key policy is an open decision.
- If a worker crashes mid-run, the run remains `RUNNING`/historical; stale-task recovery must fail or supersede it, not silently reactivate it.

### 11.5 Immutability guarantees

- `ExtractedPage.text`, geometry, rotation and `textSha256` are write-once.
- `ExtractionBlock.text`, bbox, offsets, kind and `ord` are write-once.
- Completed runs/pages/blocks are protected against INSERT/UPDATE/DELETE by T3-2 triggers.
- Completed chunk sets/chunks are protected by T3-3 triggers.
- Corrections create a new run/set; they never rewrite a row a citation may reference.

### 11.6 No-text and scanned-PDF edge case `[OPEN DECISION]`

`unpdf` returns no text for scanned/image-only PDFs. T3-2 allows a `SUCCEEDED` run with pages but no blocks; T3-3 requires at least one block/chunk to produce a `READY` chunk set. Therefore a scanned PDF cannot currently satisfy “`READY` means an active chunk set exists”.

Options:

1. treat the run as successful at the page level, activate the extraction run only, and leave the chunk pointer `NULL` (page-only fallback);
2. treat the version as `FAILED`/`OCR_REQUIRED` until T3-4b/OCR exists;
3. introduce a later page-only citation path that does not require a chunk.

**Recommendation:** do not fabricate an empty or synthetic chunk. Record the page-only degradation explicitly and defer the activation policy decision to T3-4b/T3-8. This must be decided before T3-4a acceptance because the authoritative roadmap mentions page-only citations.

**Decision resolution (2026-12-08; T3-4a OCR + Docling extension, ADR-042/ADR-043):** OD-04 is resolved as follows:

- OCR is **optional and external**. Without a configured OCR provider, direct extraction continues; if no usable text exists anywhere (including whitespace-only pages), the version ends in the deterministic `NO_EXTRACTABLE_TEXT` status and no chunk set is activated. `PROCESSING` is not left behind.
- With a configured Docling + self-hosted OCR/VLM backend, structured parsing and OCR are performed by Docling. `unpdf` remains an independent FAST_TEXT strategy. The parser is recorded on `ExtractionRun`; page acquisition and OCR model provenance are recorded per page.
- A mixed document with at least one usable text page (direct or OCR) continues through normal chunking. Pages that remain without text are explicit `NO_TEXT` / `OCR_FAILED` sources; `READY` means an active chunk set exists for the usable text, not full page coverage.
- Zero-block and whitespace-only pages follow the same usable-text policy. No empty/fake chunk is ever created.
- OCR connection/timeout/5xx/429 failures use bounded adapter/sidecar retries. If no usable text exists and OCR failed, the run/version fails so the existing `BackgroundTask` retry can create a new run. If usable direct text exists and Docling reports a partial page failure, the returned direct pages remain active.

This supersedes the “open decision” status above for implementation purposes. Evidence: `T3-4A-OCR-INTEGRATION-IMPLEMENTATION-REPORT.md` and ADR-042.

### 11.7 Version creation and status ownership `[OPEN DECISION]`

No production code currently creates `DocumentVersion` rows or drives the normal version status machine. T3-4a receives a version id, but it is unclear whether T3-4a or T3-6 owns:

- creation of the initial `DocumentVersion`;
- selection/flip of `Document.currentVersionId`;
- reprocess-as-new-version behavior;
- `pageCount` update;
- version `FAILED` semantics when no previous generation exists.

**Recommendation:** T3-4a owns only the version it is given; T3-6 owns upload/reprocess/version creation and `currentVersionId` selection. T3-4a may set `pageCount` and `status=READY` on successful activation, but must not invent a new version. Record this boundary before implementation.

---

## 12. Provider/model integration decision

### 12.1 Decision for T3-4a

**No LLM, provider, embedding model or external model endpoint is in scope.** `[AUTHORITATIVE]` + `[VERIFIED]`

- T3-4a uses local `unpdf@1.6.2` only.
- No API key, model configuration, prompt, embedding vector or provider call is introduced.
- No model download is required.
- The only external dependency is the existing private object storage read for the pinned PDF bytes.
- OpenCode Go is not used by the application runtime in T3-4a.

### 12.2 Infrastructure readiness `[VERIFIED]`

| Capability | Actual state | Implication |
|---|---|---|
| OpenCode Go authentication and chat models | The current session uses `opencode-go/deepseek-v4.1-flash`. The model catalog returns 32 `opencode-go` chat models (DeepSeek, GLM, MiniMax, Qwen, Kimi, Claude, GPT, Grok, etc.). | Chat authentication/catalog works for this agent. It does not prove an application-facing API. |
| OpenCode Go embedding models | `models({ query: "embed" })` and `models({ query: "bge" })` returned **0** results. No embedding-type model is exposed by the `opencode-go` catalog. | OpenCode Go is **not** a verified embedding provider. Do not assume a general-purpose or embeddings API. |
| Local embedding weights | `/home/mehd/.cache/huggingface` (13 GB) contains `BAAI/bge-m3`, `sentence-transformers/all-MiniLM-L6-v2`, PaddleOCR models and others. `/home/mehd/models/bge-m3` contains a 2.4 GB model (`pytorch_model.bin`, tokenizer, ONNX directory). | Weights exist locally; no download is needed. Existence does not mean a serving endpoint is configured. |
| Local embedding server | No separate embedding service was observed. Ollama listens on `127.0.0.1:11434` and serves `qwen3:8b`, `gemma3:4b` and `enterprise-ai` — completion/vision models, not an embedding model. | No operational embedding endpoint for ResearchFlow. |
| vLLM | `vllm` is not installed. | No vLLM serving path exists. Compatibility is unverified. |
| Container runtime | `docker` and `podman` are not installed. | The Compose-based worker/sidecar deployment is not verifiable in this environment. |
| GPU | NVIDIA GeForce RTX 4050 Laptop GPU, 6,141 MiB total, 15 MiB used, driver 580.119.02. | A small local model could be attempted, but 6 GB is tight and not validated for `bge-m3` serving. |
| RAM | 30 GiB total, ~18 GiB available, 23 GiB swap. | Sufficient for `unpdf` and modest local serving experiments. |
| Disk | `/` 28 GB free; `/home` 7 GB free. | Enough for T3-4a; limited for large model or index expansion. |
| CPU | 12 threads (Intel Core 5 210H). | Adequate for `unpdf`. |

### 12.3 Infrastructure implications

- **No previously requested embedding/vLLM infrastructure work was found completed in this environment.** The repository documents an external embedding boundary, but no serving endpoint, vLLM installation or Compose runtime exists here.
- **T3-4a is not blocked by embedding infrastructure.** It needs no model, GPU or embedding endpoint.
- **T3-5 is not ready.** It depends on D-38 finalization and an operational embedding endpoint.
- The existing embedding adapter intentionally blocks localhost/private endpoints and requires a public HTTPS gateway (`docs/EMBEDDING_ARCHITECTURE.md`). Local `bge-m3` therefore cannot be used through the current adapter without an explicit security/policy decision.
- Do not download another model or change runtime services in this task. No infrastructure change was made.

---

## 13. Required migrations and application modules

### 13.1 Migrations

**None.** `[AUTHORITATIVE]`

T3-4a must not add a migration. If implementation discovers a need for a new column (for example, block line metadata), that is a scope change requiring approval, not an implicit T3-4a migration.

### 13.2 Proposed application modules `[RECOMMENDATION — NOT APPROVED]`

| Module | Type | Responsibility |
|---|---|---|
| `apps/web/lib/documents/page-extraction.ts` | New | Pure-ish `unpdf` adapter: bytes → pages with text, dimensions, rotation, text items; line/paragraph grouping; exact-offset computation; bbox normalization. No DB, no logging of text. |
| `apps/web/lib/documents/extraction-worker.ts` | New | `document.extract` orchestration: verify tenant chain, create/start run, persist pages/blocks, succeed/fail, enqueue chunk task. |
| `apps/web/lib/documents/chunk-generation.ts` | New | `document.chunk` orchestration: verify run, call `buildChunkSetFromExtractionRun({ activate: false })`, call `activateGeneration`, set version status. |
| `packages/db/src/generation.ts` (or `extraction.ts`/`chunking.ts`) | New service | Transactional `activateGeneration`; locks and verifies run/chunk/version; single pointer update. |
| `packages/core/src/page-blocks.ts` | Optional new pure module | Deterministic line/paragraph grouping and offset validation, Prisma-free and unit-testable. |
| `apps/web/lib/background/task-types.ts` | Modify | Register `document.extract` and `document.chunk` as `USER` workspace-scoped tasks. |
| `apps/web/scripts/task-worker.ts` | Modify | Register the new handlers with the existing worker. |
| `apps/web/lib/private-storage.ts` | Extend | Add a narrow read-by-`PaperFile.id`/object-key function or reuse `readS3Pdf` after resolving the exact `DocumentVersion.paperFileId`. Do not use latest-file lookup. |
| Tests | New | Unit, DB-integration, worker-integration, negative/security, migration-additivity assertion. |

### 13.3 Modules explicitly not to touch

- No `apps/worker` package and no second queue.
- No Prisma schema/migration changes.
- No Qdrant, embedding, retrieval, citation, graph or entity modules.
- No UI components or routes beyond what T3-6 later owns.

---

## 14. Test strategy

### 14.1 Test layers

| Layer | Required coverage |
|---|---|
| Pure unit (`packages/core` or equivalent) | Page text normalization; line/paragraph grouping; exact-offset acceptance/rejection; bbox normalization; rotation; CJK/astral offsets; empty pages; deterministic output for identical input; malformed options. |
| `unpdf` adapter integration | Fixture PDF with known pages/dimensions/rotation/text; multi-page; no-text/scanned page; encrypted/corrupt PDF fails safely; very large page is bounded; NUL stripping; no network. |
| Database (`packages/db`, real PostgreSQL) | Run lifecycle; page/block immutability; exact `PaperFile` resolution; hash mismatch rejection; cross-Workspace rejection; combined activation success/failure; old pointers preserved on failure; concurrent activations; chunk build failure leaves no active flip; retry creates new run; idempotent duplicate handling. |
| Worker integration | Task type registration; workspace guard; creator revocation; unknown type fails closed; retry/backoff; graceful shutdown; handler exceptions sanitized; no text in logs. |
| Negative/security | Foreign `paperId`/`documentId`/`documentVersionId`; swapped ids; foreign `paperFileId`; cross-Workspace run/chunk; current-version downgrade attempt; pointer to non-SUCCEEDED run; pointer to non-READY chunk set; pointer to chunk set built from a different run. |
| Migration guard | Assert T3-4a adds no migration and `prisma migrate diff` remains empty. |
| Observability | Canonical events emitted with ids/counts; no page/block/chunk text; observer failure cannot roll back a committed activation. |

### 14.2 Required fixture characteristics

- A small multi-page text PDF with deterministic text and both portrait and landscape/rotated pages.
- A PDF with a page containing no extractable text.
- A PDF with CJK/astral characters.
- A corrupt/encrypted PDF.
- A PDF with multiple blocks/lines to exercise offsets and chunking.
- A fixture where `PaperFile.sha256` intentionally differs from `DocumentVersion.sha256` (negative test).

### 14.3 Test data isolation

- Disposable PostgreSQL databases only; names must contain a test token and must not equal `DATABASE_URL`.
- Seed only the minimum Workspace/Paper/PaperFile/Document/Version rows needed.
- Never run against a developer database or create production records.
- No model downloads or external services in tests.

---

## 15. Independent acceptance criteria

An independent, read-only audit should be able to verify all of the following without trusting the implementation report.

| # | Criterion | Evidence required |
|---|---|---|
| AC-01 | T3-4a adds `document.extract` and `document.chunk` handlers only; no second queue or worker process. | Code inspection; `BackgroundTask` remains the only queue; worker registry diff. |
| AC-02 | Both task types are registered in the server-side policy registry and re-verify Workspace authorization. | Policy table inspection; negative test with revoked membership. |
| AC-03 | The handler verifies the full Workspace → Document → DocumentVersion → PaperFile chain. | Foreign/swapped-id tests return not-found; composite FKs hold. |
| AC-04 | Extraction reads exactly `DocumentVersion.paperFileId` and verifies both hashes. | Test with multiple PaperFiles for one paper proves the pinned file is used; mismatch fails closed. |
| AC-05 | A fixture PDF yields the expected page count, exact page text, dimensions and rotation. | Direct DB inspection after a real worker run. |
| AC-06 | Blocks have exact `charStart`/`charEnd` only when the stored text is an exact code-point slice of the pinned page text; otherwise both are `NULL`. | Independent slice check over generated rows, including CJK/astral cases. |
| AC-07 | Bboxes are either valid normalized top-left PDF-point rectangles within the page or `NULL`; no approximate box is presented as exact. | Geometry validation; malformed/out-of-range boxes rejected or nulled. |
| AC-08 | `ExtractionRun` follows `QUEUED → RUNNING → SUCCEEDED/FAILED`; failed runs are terminal; retry creates a new run. | State-machine tests and direct DB probes. |
| AC-09 | Pages/blocks are immutable after success; a failed attempt remains historical. | INSERT/UPDATE/DELETE probes rejected; failed rows retained. |
| AC-10 | A successful run builds a `READY` `ChunkSet` with at least one immutable `DocumentChunk`. | Real DB inspection; T3-3 constraints hold. |
| AC-11 | `activateGeneration` flips both `activeExtractionRunId` and `activeChunkSetId` in one transaction; no intermediate state clears one pointer. | Concurrent/rollback tests; trigger inspection; single `UPDATE` evidence. |
| AC-12 | Failure at any stage leaves the previous active generation untouched and usable. | Failure-injection tests; old pointers unchanged; old chunks readable. |
| AC-13 | No cross-Workspace run/page/block/chunk/pointer or source read is possible. | Foreign-id and direct-SQL tests; 404/not-found behavior. |
| AC-14 | The current `DocumentVersion` cannot be downgraded from `READY` by T3-4a. | Current-version guard test; status-transition attempt rejected. |
| AC-15 | No entity, semantic relation, graph, embedding, Qdrant, retrieval, citation, UI or provider/model code is added (UI deferral subject to OD-02). | Static search of the diff; dependency inspection; no new service. |
| AC-16 | No Prisma schema or migration change is introduced. | `git diff` shows no schema/migration; `prisma migrate diff` empty. |
| AC-17 | Logs contain ids/counts/states only; no page/block/chunk text or secrets. | Log capture inspection. |
| AC-18 | The full existing test suite, lint, build, fresh migration and upgrade rehearsal remain green. | CI evidence on the exact commit. |
| AC-19 | Scanned/no-text behavior is explicitly implemented and documented according to the approved decision. | Fixture test plus documented policy; no fabricated chunk. |

**Independent audit method:** inspect actual code/schema/migrations/tests; run real PostgreSQL probes; run the fixture through the actual worker handler; do not rely only on the implementation report. Create no repository files except the audit report; use `/tmp/opencode` for scratch artifacts.

---

## 16. Risks and unresolved architecture decisions

### 16.1 Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Using a generic “latest PaperFile” read instead of the pinned version file | Medium | **High** — extracts different bytes than the version claims; provenance invalid. | Resolve `paperFileId`; verify both hashes; negative test with multiple files. |
| Approximate/mis-normalized bboxes presented as exact | High | Medium/High — broken highlights and misleading citations later. | Conservative `NULL`; validate against page dimensions; document approximation. |
| Synthetic block text with fabricated offsets | Medium | High — breaks T3-3 provenance and future citations. | Exact-slice rule; offset tests; fallback to `NULL`. |
| Combined activation omitted or split into two transactions | Medium | High — retrieval gap and inconsistent pointers. | Add `activateGeneration`; single-update probe; failure injection. |
| Current version downgraded during reprocess | Medium | High — violates DB invariant; task fails mid-flight. | Never downgrade current version; reprocess via new version (T3-6). |
| Scanned/no-text PDF cannot become READY | High | Medium — page-only fallback requirement unresolved. | Explicit decision; do not fabricate chunks. |
| Retry creates duplicate/abandoned runs | Medium | Medium — history clutter; ambiguous active result. | Idempotency key policy; stale-run handling; tests. |
| Worker crash leaves `RUNNING` run | Medium | Medium — historical row; potential confusion. | Stale recovery fails/supersedes; never reactivate. |
| Scope creep into entity/graph work | Medium | High — unauthorized schema/behavior; review failure. | Enforce out-of-scope list; static diff checks. |
| UI badge conflict causes incomplete acceptance | Medium | Low/Medium — roadmap table lists badges. | Explicit deferral decision; T3-6 owns UI. |
| Logging leaks text | Low | High — privacy breach. | Canonical observers; tests; code review. |

### 16.2 Open decisions

| ID | Decision | Recommended option | Owner |
|---|---|---|---|
| OD-01 | Does T3-4a include worker handlers despite the prompt’s “no new worker” exclusion? | Yes: add handlers to the existing worker; no new process/queue. If “no worker at all” is intended, T3-4a is blocked by contradiction. | Product/architecture |
| OD-02 | Does T3-4a include minimal status badges? | Defer all UI to T3-6; document the deviation from the T3-4a table. | Product/architecture |
| OD-03 | Who creates `DocumentVersion` and selects `Document.currentVersionId`? | T3-6 owns upload/reprocess/version creation; T3-4a only processes a supplied version. | Architecture |
| OD-04 | Scanned/no-text PDF activation policy | Page-only extraction without a chunk set, or FAILED/OCR_REQUIRED until T3-4b; no synthetic chunk. | Product/architecture |
| OD-05 | Block granularity for the unpdf fallback | One block per non-empty page (or deterministic line blocks) with exact offsets; all conservative `PARAGRAPH` unless a tested rule exists. | Engineering |
| OD-06 | Bbox policy when text-item geometry is unreliable | Store `NULL`; require validated normalization for non-null. | Engineering |
| OD-07 | Retry idempotency key policy | New run per attempt; key derived from task id + attempt + config; stale-run handling defined. | Engineering |
| OD-08 | `pageCount`/`status` update ownership and transaction | Set on successful combined activation; never downgrade a current version. | Engineering |
| OD-09 | Whether T3-4a also flips `Document.currentVersionId` | No; T3-6 owns version selection. If needed, include in one transaction with explicit approval. | Architecture |
| OD-10 | Entity work start | Do not start; requires a new roadmap task, schema design, product decisions and approval. | Product/architecture |

---

## 17. Recommended implementation sequence

`[RECOMMENDATION — NOT APPROVED]`

1. **Resolve OD-01/OD-02.** Confirm worker handlers are authorized and UI is deferred to T3-6.
2. **Resolve OD-03/OD-04/OD-09.** Define version creation/selection ownership and the scanned/no-text policy.
3. **Add `activateGeneration` first.** Write the transactional service and real-PostgreSQL tests before the worker handler. This is the smallest missing primitive and the highest-risk integration point.
4. **Build the pure page-extraction adapter.** `unpdf` pages, text, dimensions, rotation, line grouping, exact offsets, conservative bboxes. Unit-test without DB.
5. **Add `document.extract`.** Verify tenant chain, read pinned `PaperFile`, create/start run, write pages/blocks, succeed/fail, enqueue `document.chunk`. Test failure/retry and immutability.
6. **Add `document.chunk`.** Build with `activate: false`, call `activateGeneration`, set version status/pageCount under the current-version invariant. Test combined activation and rollback.
7. **Register task types and handlers.** Update the policy registry and existing worker entry point. Test workspace revocation, unknown types and graceful shutdown.
8. **Add observability assertions.** Reuse canonical extraction/chunk observers; assert no text in logs.
9. **Add negative/security tests.** Foreign ids, swapped ids, multiple PaperFiles, hash mismatch, cross-Workspace, pointer misuse.
10. **Run the full verification matrix.** Unit, DB-gated suites, worker tests, lint, build, fresh migration, upgrade rehearsal, `prisma migrate diff`.
11. **Independent acceptance audit.** Read-only, real PostgreSQL, actual handler execution, no trust in the implementation report.
12. **Only after acceptance:** commit/push/PR under a new authorized branch. This report does not authorize any of those actions.

---

## 18. Readiness verdict

### 18.1 T3-4a

**READY WITH OPEN DECISIONS.**

Rationale:

- The authoritative scope is unambiguous: page-aware `unpdf` fallback worker, `document.extract`/`document.chunk`, no schema, reuse T3-2/T3-3, combined activation.
- All required persistence and queue infrastructure already exists.
- The missing implementation pieces are code/services/tests, not schema or infrastructure.
- The task is technically feasible in the current environment without models, GPU or embeddings.

Conditions before implementation:

- Resolve OD-01 (worker scope interpretation) and OD-02 (UI deferral).
- Resolve OD-03/OD-04/OD-09 (version ownership, scanned/no-text, current-version pointer).
- Approve the conservative provenance policy (exact offsets or `NULL`; bbox or `NULL`).
- Explicitly authorize the implementation branch and scope.

### 18.2 Entity extraction/resolution/linking/relations/graph

**BLOCKED / NOT AUTHORIZED.**

Rationale:

- No authoritative task assigns entity work to T3-4a.
- No approved entity mention/canonical entity/alias/resolution schema exists.
- No approved identity-scope, merge/split, confidence or LLM-provenance policy exists.
- Starting it inside T3-4a would silently change scope and violate the instruction to report discrepancies.

A future entity task requires a separate roadmap decision, schema design, migration, privacy/tenancy review and independent acceptance.

---

## Appendix A — Verification commands used

The following were run read-only; no secrets were printed and no state was changed.

```text
git rev-parse --show-toplevel
git status --porcelain=v1 -b
git branch -vv
git log --oneline --decorate --graph --all
git remote -v
git stash list
git worktree list
git fetch --all --prune
git rev-parse origin/main
git rev-list --left-right --count origin/main...HEAD
git diff --stat origin/main HEAD
git rev-parse HEAD^{tree}
git rev-parse origin/main^{tree}
```

Environment inspection (names/values summarized, no credentials printed):

```text
nvidia-smi --query-gpu=name,memory.total,memory.used,driver_version --format=csv,noheader
free -h
df -h /
nproc
command -v vllm ollama python3 node docker podman
ps aux | grep -iE 'vllm|ollama|embedding|text-embeddings|infinity|tei'
ss -ltn
find "$HOME/.cache/huggingface/hub" -maxdepth 1 -type d -name 'models--*'
du -sh "$HOME/.cache/huggingface" "$HOME/models/bge-m3"
ollama list
curl -s --max-time 5 http://127.0.0.1:11434/api/tags
```

Model catalog inspection used the OpenCode models tool, filtered to `opencode-go`, `embed` and `bge`. No credential values were read or printed.

---

## Appendix B — Reference index

| Reference | Location |
|---|---|
| Phase 3 objective and status | `docs/architecture/DEVELOPMENT_ROADMAP.md` lines 93–106 |
| Phase 3H direction | `docs/architecture/DEVELOPMENT_ROADMAP.md` lines 108–130 |
| Phase 7 / P5 direction | `docs/architecture/DEVELOPMENT_ROADMAP.md` lines 187–208 |
| Target sequence | `docs/architecture/IMPLEMENTATION_PLAN.md` line 184 |
| T3-4a task definition | `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10.2 line 776 |
| `unpdf` strategy | `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.5 line 455 |
| Version/run/chunk state machines | `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.3 lines 390–430 |
| Combined activation requirement | `docs/architecture/T3-3-INDEPENDENT-ACCEPTANCE-AUDIT.md` lines 53, 205 |
| T3-2 deferred T3-4 responsibilities | `docs/architecture/T3-2-IMPLEMENTATION-REPORT.md` lines 244, 251, 377 |
| T3-3 scope exclusion of entity extraction | `docs/architecture/T3-3-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md` line 311 |
| Implemented document models | `packages/db/prisma/schema.prisma` models `Document`, `DocumentVersion`, `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `ChunkSet`, `DocumentChunk` |
| Extraction service | `packages/db/src/extraction.ts` |
| Chunk service | `packages/db/src/chunking.ts` |
| Worker entry point | `apps/web/scripts/task-worker.ts` |
| Worker policy registry | `apps/web/lib/background/task-types.ts` |
| Workspace guard | `apps/web/lib/background/workspace-guard.ts` |
| Current flat extractor | `apps/web/lib/pdf-extract.ts` |
| Current full-text bridge | `apps/web/lib/paper-text.ts` |
| Embedding infrastructure policy | `docs/EMBEDDING_ARCHITECTURE.md` (external OpenAI-compatible provider; localhost blocked; no local inference server) |
| Proposed document hierarchy | `docs/architecture/DATA_MODEL.md` §12 lines 1443–1523 |
| Proposed graph/entities | `docs/architecture/P0-product-decisions.md` D-12–D-19 / §0V |

---

*End of report. This document is planning evidence only and does not authorize implementation.*
