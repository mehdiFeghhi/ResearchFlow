# T3-4a — Document Intelligence (Page-Aware Extraction Worker) — Implementation Report

**Status:** **IMPLEMENTED AND LOCALLY VERIFIED — READY FOR INDEPENDENT AUDIT.** Not independently accepted.
**T3-4a OCR extension (2026-12-08):** the original page-only/no-text limitation has been superseded by an optional external OCR stage and a deterministic `NO_EXTRACTABLE_TEXT` status. See `T3-4A-OCR-INTEGRATION-IMPLEMENTATION-REPORT.md` and ADR-042. The historical sections below remain the direct-text baseline.
**T3-4a Docling extension (2026-12-08):** the external OCR stage was subsequently integrated behind Docling (STRUCTURED and STRUCTURED_WITH_OCR). `unpdf` remains the FAST_TEXT strategy. See `T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md` and ADR-043.
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Starting HEAD:** `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`
**Upstream:** `origin/feat/t3-3-chunk-persistence` (synchronized, `0 0` ahead/behind at start)
**Git delivery state:** uncommitted working tree. **No commit, push, PR, merge or history rewrite was performed.**

> This is an implementation report, not an independent audit. Infrastructure-dependent capabilities are separated from code-level verification throughout.

---

## 1. Executive summary

T3-4a, as defined by the authoritative Phase 3 documents, is the **page-aware `unpdf` extraction worker**, not entity extraction, embeddings, Qdrant or retrieval. The implementation adds:

1. `document.extract` — verifies the full Workspace → Document → DocumentVersion → PaperFile chain, reads exactly the pinned `paperFileId`, extracts per-page text/metrics/geometry with local `unpdf`, and persists immutable `ExtractionRun`/`ExtractedPage`/`ExtractionBlock` rows.
2. `document.chunk` — builds an immutable `ChunkSet`/`DocumentChunk` generation with the existing T3-3 chunker and activates it through a new transactional `activateGeneration` service.
3. Conservative provenance: exact Unicode code-point offsets only for exact text slices; page-relative top-left bboxes only when validated against page dimensions, otherwise `NULL`; no semantic structure is invented.
4. Worker policy registration, pinned-byte storage read, handler-level tenant/hash verification, lifecycle/status helpers, and canonical observability.
5. **No schema or migration change** (authoritative `Schema: none`).

Broader document-intelligence capabilities listed in the mission prompt (ingestion endpoints, embedding persistence, Qdrant, hybrid retrieval, citation store, UI) were reconciled against the approved roadmap. They belong to T3-6/T3-5/T3-5a/T3-7/T3-8 and `D-38`; they were **not** implemented here to avoid silently changing approved architecture.

**Overall status:** `IMPLEMENTATION COMPLETE WITH LIMITATIONS` — see §17–§20. The main limitation is that production upload/enqueue integration is T3-6, and the scanned/no-text activation policy is an unresolved product/architecture decision. No P0/P1 findings were identified.

---

## 2. Starting Git baseline

| Item | Verified value |
|---|---|
| Repository | `/home/mehd/Researcher_Lab/paper-viewer` |
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Divergence | `0 0` (synchronized) |
| Working tree before changes | Only untracked `docs/product/` |
| Pre-existing untracked files | `docs/product/RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md`, `RESEARCHFLOW-PRODUCT-VISION.md`, `RESEARCHFLOW-UX-ARCHITECTURE.md`, `RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md` — **preserved untouched** |
| Project Manager commits | Present (`5ed4cfe`, `860a3db`, `9d50789`, `eceeb99`, `40ce68a`, `822ccbf`) |
| Migration count | 61 applied migrations; T3-4a added none |

No reset, clean, stash, checkout, branch switch, amend, commit or push was performed.

---

## 3. Documentation and architecture decisions inspected

Read in full or in the relevant sections:

- `T3-4A-SCOPE-AND-READINESS-REPORT.md` — authoritative T3-4a scope, open decisions OD-01–OD-10, acceptance criteria AC-01–AC-19.
- `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.3/§5.5/§10.2–§10.3 — state machines, `unpdf` fallback, combined activation, task table.
- `DEVELOPMENT_ROADMAP.md` Phase 3/3H/4/7 — sequencing and non-goals.
- `IMPLEMENTATION_PLAN.md` target sequence.
- `T3-3-IMPLEMENTATION-REPORT.md` and `T3-3-INDEPENDENT-ACCEPTANCE-AUDIT.md` — immutable chunk store and the explicit requirement for a transactional `activateGeneration`.
- `T3-2-IMPLEMENTATION-REPORT.md` — extraction persistence, terminal immutability, deferred T3-4 responsibilities.
- `ARCHITECTURAL_DECISIONS.md` — ADR-001/002/003/008/010/011/012/015/022/023/024/025/026/027/028/029–032/037/038/039–041.
- `DATA_MODEL.md` — implemented document models and the `PROPOSED` Phase 3H hierarchy.
- `DOCUMENT_INTELLIGENCE.md` — proposed full pipeline; page-aware substrate is necessary but not sufficient.
- `QDRANT_ALIGNMENT.md` and `D-37`/`D-38` — Qdrant is the intended derived vector store; infrastructure remains `DECISION REQUIRED`.
- `P0-product-decisions.md` — `D-06c`, `D-10b`, `D-22`, `D-23`, `D-25`, `D-26`, `D-32`, `D-33`–`D-38`.
- `SECURITY_DESIGN.md` — tenant isolation and untrusted content handling.
- `CENTRALIZED-LOGGING-AND-OBSERVABILITY.md` — canonical events and no-content logging.
- `WF-0-PRODUCT-DECISION-REGISTER.md` — Project Manager resequencing (`PD-PM-06`); T3-4a scope unchanged.

### 3.1 Decision boundary applied

- **T3-4a is a worker/back-end task.** OD-01 was resolved by the mission’s explicit authorization and by the authoritative task table: add handlers to the existing worker, no second process/queue.
- **UI is deferred to T3-6** (OD-02). The mission also prohibits unrelated frontend work.
- **Version creation/`currentVersionId` selection remain T3-6** (OD-03/OD-09). T3-4a processes only the supplied version.
- **T3-4a is not entity extraction, embeddings, Qdrant, retrieval, citation or UI.** Those remain T3-5/T3-5a/T3-6/T3-7/T3-8 and `D-38`-gated.
- **Scanned/no-text activation policy (OD-04) is not invented.** The implementation never fabricates a chunk; the remaining policy is reported as an open decision (§17).

---

## 4. Initial implementation inventory

| Capability | Approved contract | Current state at start | Gap found |
|---|---|---|---|
| Paper identity/ingestion | Global `Paper`; Workspace `WorkspacePaper`/`PaperFile`/`LibraryResource` | Implemented (`POST /api/papers`, upload/URL/arXiv, dedupe, private storage) | No `Document`/`DocumentVersion` creation on ingest |
| Original-file storage | Private S3/MinIO or Vercel Blob, Workspace-owned, verified | Implemented; upload verifies sha/privacy | No read-by-pinned-`PaperFile.id`; existing read used “latest PaperFile” |
| Document tenancy | `Document`, `DocumentVersion`, `PaperFile` composite FKs (T3-1) | Implemented and tested | No production version status driver |
| Extraction persistence | `ExtractionRun`/`ExtractedPage`/`ExtractionBlock`, immutable (T3-2) | Implemented and tested | No engine/worker; no page-aware adapter |
| Chunk persistence | `ChunkSet`/`DocumentChunk`, immutable (T3-3) | Implemented and tested | No combined `activateGeneration`; no generation driver |
| Embeddings | `D-10b` approved product/retrieval direction | Not implemented (P1 adapter discards vectors) | T3-5, requires `D-38` + endpoint |
| Qdrant | `D-37` intended derived store | Not implemented/authorized | `D-38` `DECISION REQUIRED` |
| Hybrid retrieval/RRF | ADR-011/ADR-024 approved direction | Not implemented (P4-T4-1 lexical-first recovery only) | T3-7 after T3-5a/T3-6 |
| Worker lifecycle | `BackgroundTask` only queue (ADR-003/ADR-025) | Worker engine/claim/retry/guard implemented | No `document.extract`/`document.chunk` handlers |
| Observability | Canonical logger, identifiers/counts only | Extraction/chunk observers exist | No generation/handler events |
| Workspace isolation | Composite tenant FKs + server-side guards | Implemented | Handler-level chain verification not present |

---

## 5. Gap analysis and required action

| # | Area | Gap | Action taken in T3-4a |
|---|---|---|---|
| 1 | Extraction engine | No page-aware `unpdf` adapter | Added pure page primitives + `unpdf` adapter |
| 2 | Worker integration | No document task handlers/types | Added `document.extract`, `document.chunk`, policy registration, entry-point registration |
| 3 | Pinned bytes | Existing read selected the latest `PaperFile` | Added `readPinnedPaperFileBytes` keyed by `paperFileId` + Workspace + Paper |
| 4 | Generation flip | Two separate activation services | Added `activateGeneration` single-update transaction |
| 5 | Version lifecycle | No status driver | Added `markDocumentVersionProcessing`, `markDocumentVersionFailed`, `setDocumentVersionPageCount`; READY never downgraded |
| 6 | No-text PDFs | READY requires chunks | Page-only extraction activation without fabricating chunks; policy remains open |
| 7 | Observability | No generation/handler events | Added generation observer/runtime + handler events; no text logged |
| 8 | Tests | No T3-4a tests | Added core/unit, adapter-fixture, DB-invariant, handler-integration tests |
| 9 | Ingestion endpoints | Not T3-4a | Deferred to T3-6 |
| 10 | Embeddings/Qdrant/retrieval | `D-38`/T3-5/T3-5a/T3-7 | Not implemented; no architecture decision fabricated |

---

## 6. Implementation units completed

1. **Pure page-extraction primitives** (`packages/core/src/page-extraction.ts`): NUL sanitization, rotation normalization, media-box normalization, code-point offsets, validator-or-null bbox union, one conservative page block.
2. **`unpdf` page-aware adapter** (`apps/web/lib/documents/page-extraction.ts`): per-page text, dimensions, rotation, text-item geometry, page hashes; no network/model/OCR.
3. **Pinned storage read** (`readPinnedPaperFileBytes`): exact `DocumentVersion.paperFileId`, Workspace + Paper filter, workspace-prefixed key assertion, S3 read.
4. **Transactional `activateGeneration`** (`packages/db/src/generation.ts`): stable lock order, run `SUCCEEDED`, chunk set `READY` from the same run/version/workspace, non-empty pages/chunks, one `DocumentVersion` update for both pointers + `READY` + `pageCount` + `extractor`.
5. **Version status helpers** (`packages/db/src/extraction.ts`): safe `PENDING/FAILED → PROCESSING`, failure without downgrading `READY`, page-count update.
6. **`document.extract` handler**: payload validation, tenant chain verification, hash verification, idempotent run creation per task attempt, page/block persistence, success/failure, chunk-task enqueue with idempotency.
7. **`document.chunk` handler**: run verification, chunk build with `activate: false`, combined activation, page-only degradation, failure handling.
8. **Worker registration**: both task types in `TASK_WORKSPACE_POLICY` (`USER`, `REQUIRED`); both handlers registered in `scripts/task-worker.ts`.
9. **Observability**: generation observer/runtime, `DOCUMENT_GENERATION_ACTIVATED`; handler/extraction/chunk events carry ids/counts/durations only.
10. **Tests and CI env**: core unit tests, fixture adapter test, DB generation invariants, handler integration, CI `T3_4A_TEST_DATABASE_URL`.

---

## 7. Files changed and rationale

### New files

| File | Rationale |
|---|---|
| `packages/core/src/page-extraction.ts` | Pure, testable provenance/geometry rules |
| `packages/core/tests/page-extraction.test.ts` | Unit coverage for offsets/bbox/rotation/NUL |
| `packages/db/src/generation.ts` | Combined transactional activation |
| `packages/db/tests/generation.db.test.ts` | Real-PostgreSQL activation/status invariants |
| `apps/web/lib/documents/page-extraction.ts` | `unpdf` page-aware adapter |
| `apps/web/lib/documents/page-extraction.test.ts` | Fixture-based page/text/bbox test |
| `apps/web/lib/documents/document-task-handlers.ts` | `document.extract`/`document.chunk` handlers |
| `apps/web/lib/documents/document-task-handlers.db.test.ts` | Real-DB handler integration/security/lifecycle tests |
| `apps/web/lib/documents/generation-observer.ts` | Canonical generation event adapter |
| `apps/web/lib/documents/generation-runtime.ts` | Runtime binding for generation activation |
| `docs/architecture/T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md` | This report |

### Modified files

| File | Change |
|---|---|
| `packages/core/package.json` | Export `./page-extraction` |
| `packages/db/package.json` | Export `./generation`; add `test:generation-db` |
| `packages/db/src/extraction.ts` | Version status/page-count helpers |
| `apps/web/lib/private-storage.ts` | Pinned `PaperFile` read |
| `apps/web/lib/background/task-types.ts` | Register two document task types |
| `apps/web/lib/logging/types.ts` | Add `DOCUMENT_GENERATION_ACTIVATED` |
| `apps/web/scripts/task-worker.ts` | Register document handlers |
| `apps/web/package.json` | Add targeted handler test script |
| `.github/workflows/ci.yml` | Add `T3_4A_TEST_DATABASE_URL` |
| `docs/architecture/DEVELOPMENT_ROADMAP.md`, `IMPLEMENTATION_PLAN.md`, `ARCHITECTURAL_DECISIONS.md` | Status evidence addenda; historical text preserved |

No unrelated product area, frontend design, schema or migration was modified.

---

## 8. Schema and migration changes

**None.** This matches the authoritative T3-4a task table (`Schema: none`).

- No Prisma model/enum/column/index change.
- No new migration directory.
- `prisma migrate diff` against the migrated disposable database: **“No difference detected.”**
- Fresh database applied all 61 existing migrations successfully.

---

## 9. API and service changes

No public HTTP API or UI was added or changed. New service boundaries (callable by T3-6 later):

- `readPinnedPaperFileBytes({ workspaceId, paperId, paperFileId })`.
- `activateGeneration({ workspaceId, documentVersionId, extractionRunId, chunkSetId })`.
- `markDocumentVersionProcessing`, `markDocumentVersionFailed`, `setDocumentVersionPageCount`.
- `createDocumentExtractTaskHandler`, `createDocumentChunkTaskHandler`, `DOCUMENT_HANDLERS`.
- `extractPageAwarePdf(bytes)`.

Existing `BackgroundTask` queue and worker remain the only execution mechanism.

---

## 10. Storage and extraction architecture

### 10.1 Pinned source bytes

`document.extract` resolves and verifies:

```
Workspace
  -> Document(workspaceId, id, paperId)
    -> DocumentVersion(workspaceId, documentId, paperId, id)
      -> PaperFile(ownerWorkspaceId, paperId, id) === DocumentVersion.paperFileId
```

It compares `PaperFile.sha256`, `DocumentVersion.sha256` and the SHA-256 of the bytes actually read. Byte length must match `PaperFile.byteLength`. A mismatch fails closed before any page is written. It never uses a “latest PaperFile for paperId” lookup.

### 10.2 Extraction

- Engine: local `unpdf@1.6.2`; `mergePages: false`.
- One `ExtractedPage` per physical page: 1-based page number, unrotated page width/height in points, rotation in `{0,90,180,270}`, NUL-stripped text, SHA-256 of the stored text.
- Blocks: at most one conservative `PARAGRAPH` block per non-empty page. Text is the exact page text; offsets are always exact (`0 .. codePointLength`).
- Bbox: union of text-item geometry converted from bottom-left PDF coordinates to top-left, unrotated page coordinates. If empty, non-finite, zero-area or outside page bounds (±1 pt), bbox is `NULL`.
- No headings/tables/figures/sections are invented. Docling/3H remain future work.
- Empty/scanned pages produce pages but no blocks; no OCR and no fabricated chunk.

### 10.3 Storage limitation

`DocumentVersion.paperFileId` references a `PaperFile`, which the current ingest path creates only for the S3/MinIO backend. The pinned read therefore targets S3-compatible storage. Vercel-Blob-only deployments store the reference on `WorkspacePaper.blobUrl`, which cannot be pinned by a `DocumentVersion` under the T3-1 schema. This is a pre-existing deployment/model limitation, not a T3-4a regression; production storage readiness is not claimed.

---

## 11. Chunk and embedding pipeline

- **Chunking:** `document.chunk` calls the existing `buildChunkSetFromExtractionRun(..., { activate: false })`; the T3-3 chunker and immutability constraints are unchanged.
- **Activation:** `activateGeneration` verifies run `SUCCEEDED`, chunk set `READY`, same run/version/workspace, at least one page and one chunk, then performs one `DocumentVersion` update setting `activeExtractionRunId`, `activeChunkSetId`, `status=READY`, `pageCount` and `extractor`.
- **History:** the previous generation is never deleted or mutated; a failure leaves the previous pointers untouched.
- **Embeddings:** **not implemented in T3-4a.** The P1 `embedding.generate` handler still discards vectors by design (`D-10a`). T3-5 depends on `D-10b`, `D-38` finalization and an operational embedding endpoint.

---

## 12. Qdrant and retrieval status

- Qdrant is **not implemented, configured or claimed ready**. The approved direction is `D-37`; infrastructure/topology/sync/rebuild/ops is `D-38` (`DECISION REQUIRED`).
- No pgvector column, collection or index was added. The historical pgvector store choice remains superseded in direction.
- Hybrid retrieval (independent dense + lexical, RRF, lexical fallback) is **T3-7**, not T3-4a. The existing P4-T4-1 recovery remains lexical-first reranking and is not independent dense retrieval.
- **Implementation readiness ≠ deployment readiness.** T3-4a is code-ready without embeddings/Qdrant; retrieval readiness is not claimed.

---

## 13. Security and Workspace isolation evidence

| Control | Evidence |
|---|---|
| Task policy | `document.extract` and `document.chunk` are `USER` + workspace-context `REQUIRED`; unknown types still fail closed |
| Worker guard | Existing `verifyTaskWorkspace` runs before the handler |
| Full chain re-verification | Handler re-queries Document/Version/PaperFile by `(workspaceId, ids)` and rejects foreign/swapped ids |
| Pinned bytes | Uses `DocumentVersion.paperFileId`, not a latest-file helper; key re-checked against Workspace |
| Hash substitution | `PaperFile.sha256`, `DocumentVersion.sha256` and actual bytes must match |
| Database tenancy | Existing composite FKs + handler predicates |
| Cross-Workspace tests | Foreign version returns not-found; generation foreign Workspace returns not-found |
| Previous generation on failure | Failure tests/probes leave old pointers and chunks intact |
| Current READY invariant | `activateGeneration` sets `READY`; status helpers never downgrade `READY`; DB trigger remains authoritative |
| Untrusted content | Local parser only; no network/model call; no content logs |
| Logging | Tests assert fixture text is absent from captured stdout; observers log ids/counts/durations |

No authorization rule was weakened.

---

## 14. Processing lifecycle and observability

### 14.1 Lifecycle

```
BackgroundTask (existing queue)
  -> document.extract
       verify tenant chain + hashes
       ExtractionRun QUEUED -> RUNNING
       persist pages/blocks
       ExtractionRun RUNNING -> SUCCEEDED (or FAILED)
       enqueue document.chunk (idempotent key)
  -> document.chunk
       verify run SUCCEEDED
       build ChunkSet BUILDING -> READY
       activateGeneration: one update flips both pointers + READY
```

- Retry creates a new `ExtractionRun` keyed by task id + attempt + config hash.
- A repeated execution of the same attempt reuses a `SUCCEEDED` run and only retries the enqueue.
- Failed runs/sets are terminal; history is retained.
- A page-only run is activated at the extraction pointer only, with the chunk pointer left `NULL`; version remains `PROCESSING` (open policy).

### 14.2 Observability

Canonical events used: `EXTRACTION_STARTED`, `EXTRACTION_PARSER_SELECTED`, `EXTRACTION_COMPLETED`, `EXTRACTION_FAILED`, `EXTRACTION_OCR_REQUIRED`, `EXTRACTION_RUN_CREATED`, `EXTRACTION_ACTIVATED`, `CHUNK_SET_CREATED`, `CHUNK_SET_READY`, `CHUNK_SET_FAILED`, `CHUNK_SET_ACTIVATED`, `DOCUMENT_GENERATION_ACTIVATED`.

Metadata is ids/states/counts/durations/extractor only. No page/block/chunk text, PDF bytes, credentials or raw payloads.

---

## 15. Test commands and exact results

All run on 2026-12-08 against disposable local PostgreSQL 16 databases. No development database was reset or dropped.

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | **19 files, 179 tests passed** |
| `pnpm --filter @paper-viewer/storage test` | **2 files, 2 tests passed** |
| `pnpm --filter @paper-viewer/db exec vitest run --maxWorkers=1 --no-file-parallelism` (all `*_TEST_DATABASE_URL` on disposable DBs) | **29 files, 282 tests passed, 0 failed, 0 skipped** |
| `pnpm --filter @paper-viewer/web exec vitest run --maxWorkers=1 --no-file-parallelism` (DB-gated env split: `DATABASE_URL` app DB, `*_TEST_DATABASE_URL` suite DB) | **175 files, 1452 tests passed, 0 failed** |
| Targeted T3-4a handler suite | **7 tests passed** |
| `pnpm -r lint` (`tsc --noEmit`, all workspaces) | **passed** |
| `prisma validate` | **valid** |
| `prisma generate` | **client generated** |
| `prisma migrate diff` (migrated DB → schema) | **no difference detected** |
| `pnpm build` (including Next.js production build) | **success** |
| `git diff --check` | **clean** |

Targeted new tests include:

- Page text/rotation/bbox/geometry and exact-offset behavior.
- Fixture extraction over `sample-paper.pdf` and `multipage-paper.pdf` (2 and 6 pages; bbox containment).
- `activateGeneration` success, non-`SUCCEEDED` run, non-`READY` set, different-run set, foreign Workspace, previous-generation preservation, current-`READY` invariant, concurrent activation.
- Handler: full extract→chunk→activate, hash mismatch, foreign Workspace, parser failure, page-only degradation, no content in captured logs.

---

## 16. Migration and upgrade evidence

- Disposable fresh database: **61/61 migrations applied, 0 failed**.
- T3-4a adds no migration, so there is no T3-4a upgrade step.
- Schema drift after all migrations: **none**.
- Existing data was not rewritten, deleted or reset.
- Migration-safety regression suites (document tenancy, extraction, chunk, library, project manager) passed in the full DB suite.

---

## 17. Known limitations

1. **Scanned/no-text activation policy is open (OD-04).** No chunk is fabricated. For a version with no previous chunk set, the extraction run is activated page-only and the version remains `PROCESSING`; with a previous generation, the old chunk pointer is preserved. A final policy (page-only READY state, OCR-required state, or later citation path) requires product/architecture approval.
2. **No production ingest enqueue yet.** T3-4a provides handlers and services; creating `DocumentVersion` rows and enqueuing `document.extract` on upload/reprocess is T3-6.
3. **Pinned reads are S3/MinIO-oriented.** `PaperFile` rows are created only for the S3 backend; Blob-only deployments cannot supply a T3-1 `DocumentVersion.paperFileId`.
4. **No live object-storage integration test.** Storage was injected in handler tests. Code-level storage verification is separated from live MinIO/S3 verification.
5. **One block per non-empty page.** This is the conservative OD-05 baseline; line/paragraph structure and semantic blocks are T3-4b/3H.
6. **Bboxes are approximate or NULL.** They are validated approximations, never claimed exact highlights.
7. **No page-count cap in the worker.** Upload-time bounds remain a Stage 1/T3-6 concern; the adapter materializes per-page text in memory.
8. **No Docling/OCR.** Scanned PDFs have pages but no text blocks.
9. **No embeddings/Qdrant/retrieval/citations.** Deferred to T3-5/T3-5a/T3-7/T3-8.
10. **No UI/status badges.** Deferred to T3-6 per OD-02.
11. **No live worker process run in this environment.** Handlers were executed directly against real PostgreSQL; the existing worker claim/lease/retry engine is unchanged and regression-tested.
12. **No full-page-spanning chunk concern.** T3-2 blocks are single-page, so T3-3 chunks remain single-page.

---

## 18. Deferred work

- T3-4b — Docling sidecar/structural blocks (headings, tables, figures, equations, section paths).
- T3-5 — embedding persistence (requires `D-10b`, `D-38`, endpoint).
- T3-5a — Qdrant collections/indexes/sync/rebuild (`D-38`).
- T3-6 — upload/reprocess/status endpoints, version creation, `currentVersionId`, lazy backfill, badges.
- T3-7 — independent dense + lexical + RRF retrieval.
- T3-8 — citation schema/resolver.
- T3-1a — Qdrant pre-flight.
- Phase 3H — element hierarchy, typed intra-document relations, LLM enrichment, structure-aware representations.

---

## 19. P0–P3 findings

| Severity | Finding | Status |
|---|---|---|
| **P0** | None identified. | — |
| **P1** | None identified. | — |
| **P2** | Scanned/no-text activation policy unresolved (OD-04); page-only versions remain `PROCESSING`. | Open decision; no fabricated data |
| **P2** | Production upload/reprocess enqueue and `DocumentVersion` creation belong to T3-6, so the feature is not yet reachable from end-user upload. | Deferred by approved sequencing |
| **P2** | Pinned-byte reads require the S3 backend; Blob-only deployments cannot pin a `PaperFile`. | Pre-existing deployment/model limitation |
| **P3** | One block per page; approximate/NULL bboxes; no page-count cap; no live storage/MinIO test; no live worker-process test; no UI badges. | Documented limitations |

No unresolved P0/P1. No existing test was weakened to make the change pass.

---

## 20. Acceptance matrix

| AC | Criterion | Result | Evidence |
|---|---|---|---|
| AC-01 | Only document handlers; no second queue/worker | **PASS** | Registry/entry-point diff; `BackgroundTask` unchanged |
| AC-02 | Both types in policy registry; workspace re-verification | **PASS** | Policy tests + worker guard |
| AC-03 | Full Workspace chain verified | **PASS** | Handler re-query + foreign-id tests |
| AC-04 | Exact pinned `paperFileId`; both hashes verified | **PASS** | `readPinnedPaperFileBytes` + hash-mismatch test |
| AC-05 | Fixture page count/text/dimensions/rotation | **PASS (code-level)** | Adapter + handler DB tests |
| AC-06 | Exact code-point offsets or NULL | **PASS** | Core + DB slice assertions (CJK/astral unit) |
| AC-07 | Valid normalized bbox or NULL | **PASS** | Core validation + fixture containment |
| AC-08 | Run state machine; retry new run | **PASS** | T3-2 regression + handler tests |
| AC-09 | Immutable pages/blocks after success; failed retained | **PASS** | T3-2 DB suite + handler failure test |
| AC-10 | READY `ChunkSet` with chunks | **PASS** | Handler + chunk DB tests |
| AC-11 | Combined activation in one transaction | **PASS** | `activateGeneration` + concurrency/DB tests |
| AC-12 | Failure leaves previous generation usable | **PASS** | Generation tests |
| AC-13 | No cross-Workspace read/mutation | **PASS** | Foreign-id tests + composite FKs |
| AC-14 | Current READY not downgraded | **PASS** | Status helper + generation test |
| AC-15 | No entity/graph/embedding/Qdrant/retrieval/UI code | **PASS** | Diff inspection |
| AC-16 | No schema/migration change | **PASS** | `migrate diff`, no migration |
| AC-17 | Logs exclude text | **PASS (captured stdout test + inspection)** | Handler test capture |
| AC-18 | Full suite/lint/build/migration green | **PASS** | §15 |
| AC-19 | Scanned/no-text behavior documented per approved decision | **PARTIAL — decision open** | Page-only degradation implemented; no fabricated chunk; final policy deferred |

**Overall:** code-level implementation is complete for the authoritative T3-4a scope; AC-19’s policy half is decision-gated.

---

## 21. Recommended next steps

1. Independent read-only acceptance audit of this change set (real PostgreSQL, actual handler execution).
2. Resolve OD-04 (scanned/no-text activation) and record the decision.
3. Proceed to T3-4b (Docling) after T3-4a acceptance.
4. Implement T3-6 upload/reprocess/status integration so the handlers are reachable from ingestion.
5. Keep T3-5/T3-5a blocked on `D-38` and embedding infrastructure; do not substitute pgvector.
6. Only after independent acceptance: explicit authorization to commit/push on the designated branch.

---

## 22. OCR extension addendum (2026-12-08)

> **Superseded in part by ADR-043:** OCR is now consumed through Docling's VLM
> pipeline, not through a direct-page adapter. The no-text/partial-extraction
> principles below remain authoritative. See
> `T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md`.

The original limitation “Scanned/no-text activation policy is open (OD-04)” is resolved for implementation by ADR-042 and `T3-4A-OCR-INTEGRATION-IMPLEMENTATION-REPORT.md`:

- direct text remains primary;
- OCR is optional, external, provider-independent and page-routed;
- zero-block and whitespace-only pages share one usable-text policy;
- no usable text anywhere becomes `DocumentVersion.status = NO_EXTRACTABLE_TEXT` (not `PROCESSING`) with no chunk set;
- mixed documents use `READY` with explicit `PageTextSource` values (`DIRECT_TEXT`, `OCR`, `NO_TEXT`, `OCR_FAILED`), so coverage is not silently overstated;
- OCR confidence/geometry/provider metadata are stored only when supplied; no fabricated values;
- additive migration `20261208130000_t3_4a_ocr_provenance` adds only page provenance columns and the `NO_EXTRACTABLE_TEXT` enum value.

The original direct-text report sections remain valid except where they describe the superseded page-only `PROCESSING` behavior.

---

**No commit or push has been performed. The implementation is awaiting review and independent acceptance.**
