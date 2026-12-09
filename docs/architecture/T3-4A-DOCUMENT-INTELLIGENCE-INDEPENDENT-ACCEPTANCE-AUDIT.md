# T3-4a — Document Intelligence — Independent Acceptance Audit

**Audit type:** Independent, read-only acceptance audit
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`
**Upstream:** `origin/feat/t3-3-chunk-persistence`
**Verdict:** **CONDITIONAL PASS**

> This audit did not implement, fix, stage, commit, push, reset, clean, stash or switch branches. It created exactly one new repository file: this report. No existing application source, test, schema, migration or architecture document was modified.

---

## 1. Executive summary

The T3-4a implementation is substantially correct for the authoritative scope: a page-aware `unpdf` extraction worker added to the existing `BackgroundTask` queue, pinned-`PaperFile` byte reading with hash verification, immutable page/block persistence, reuse of the T3-3 chunk pipeline, and a transactional `activateGeneration` that flips both active pointers in one update. No schema or migration change was introduced.

Independent execution confirmed:

- Full core suite: **19 files / 179 tests passed**.
- Full storage suite: **2 files / 2 tests passed**.
- Full DB-gated suite on fresh disposable PostgreSQL 16 databases: **29 files / 282 tests passed**.
- Full web suite on disposable databases: **175 files / 1452 tests passed**.
- `pnpm -r lint`: passed.
- `prisma validate`: valid; `prisma migrate diff`: **No difference detected**.
- Production build: passed.
- 61 migrations applied on fresh databases.
- Independent runtime probes confirmed pinned-file selection with a newer `PaperFile` present, worker claim/execution with real `verifyTaskWorkspace`, fail-closed revoked membership, duplicate chunk-handler idempotency, and safe parser-failure handling.

No **P0** or **P1** defect was found. The final verdict is **CONDITIONAL PASS**, not PASS, because:

1. **OD-04 / AC-19 remains unresolved.** The authoritative readiness report says the scanned/no-text activation policy “must be decided before T3-4a acceptance.” The implementation chooses a conservative page-only degradation for zero-block runs, but the decision is not approved.
2. **No-usable-text behavior is inconsistent.** A run with zero blocks takes the page-only path; a run with a whitespace-only block (which the T3-3 chunker reduces to zero chunks) throws `ChunkSetIncompleteError`, marks the version `FAILED`, and activates nothing. This is a real edge-case inconsistency inside the unresolved AC-19 area.
3. **Material verification gaps remain for this environment:** no live MinIO/S3, no standalone worker-process run against real storage, and no end-to-end rotated/CJK/scanned-encrypted fixture coverage. These are acceptable at code level for this phase but prevent a full unconditional acceptance.

The implementation report’s own status (`IMPLEMENTATION COMPLETE WITH LIMITATIONS`) is consistent with the evidence.

---

## 2. Exact Git baseline and final state

### 2.1 Baseline before audit

| Item | Verified value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Ahead/behind | `0 0` |
| Working tree | 12 modified tracked files + 15 untracked files |
| Pre-existing untracked directory | `docs/product/` with 4 files, preserved |
| Implementation report | Present (`T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md`) |

### 2.2 Tracked modifications

```
.github/workflows/ci.yml
apps/web/lib/background/task-types.ts
apps/web/lib/logging/types.ts
apps/web/lib/private-storage.ts
apps/web/package.json
apps/web/scripts/task-worker.ts
docs/architecture/ARCHITECTURAL_DECISIONS.md
docs/architecture/DEVELOPMENT_ROADMAP.md
docs/architecture/IMPLEMENTATION_PLAN.md
packages/core/package.json
packages/db/package.json
packages/db/src/extraction.ts
```

### 2.3 New untracked implementation/test files

```
apps/web/lib/documents/document-task-handlers.db.test.ts
apps/web/lib/documents/document-task-handlers.ts
apps/web/lib/documents/generation-observer.ts
apps/web/lib/documents/generation-runtime.ts
apps/web/lib/documents/page-extraction.test.ts
apps/web/lib/documents/page-extraction.ts
docs/architecture/T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md
packages/core/src/page-extraction.ts
packages/core/tests/page-extraction.test.ts
packages/db/src/generation.ts
packages/db/tests/generation.db.test.ts
```

### 2.4 Final state after audit

The only new file is this report:

```
docs/architecture/T3-4A-DOCUMENT-INTELLIGENCE-INDEPENDENT-ACCEPTANCE-AUDIT.md
```

`docs/product/` remains untracked and untouched. No destructive Git operation and no commit/push occurred.

---

## 3. Documents and decisions inspected

The following were read directly, not inferred from filenames or summaries:

- `T3-4A-SCOPE-AND-READINESS-REPORT.md` — authoritative scope, OD-01–OD-10, AC-01–AC-19, §11.6 no-text decision.
- `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.3/§5.5/§10.2–§10.3 — state machines, unpdf/Docling split, combined activation, T3-4a task table.
- `ARCHITECTURAL_DECISIONS.md` — ADR-001/002/003/008/010/011/012/015/022/023/024/025/026/027/028/029–032/037/038/039–041.
- `DEVELOPMENT_ROADMAP.md` Phase 3/3H/4/7 — sequencing and non-goals.
- `IMPLEMENTATION_PLAN.md` — target sequence and dependency gates.
- `T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md` — claimed inventory, tests, limitations and findings.
- `T3-2-IMPLEMENTATION-REPORT.md`, `T3-3-IMPLEMENTATION-REPORT.md`, `T3-3-INDEPENDENT-ACCEPTANCE-AUDIT.md` — extraction/chunk contracts and the explicit `activateGeneration` requirement.
- `DOCUMENT_INTELLIGENCE.md`, `DATA_MODEL.md`, `QDRANT_ALIGNMENT.md`, `SECURITY_DESIGN.md`, `CENTRALIZED-LOGGING-AND-OBSERVABILITY.md`, `P0-product-decisions.md`, `WF-0-PRODUCT-DECISION-REGISTER.md`.

Relevant decisions confirmed:

- `D-06c`/`D-22`: Workspace-owned document representations; `Paper` remains global identity.
- `D-10b`: persisted Workspace-scoped embeddings are approved direction, not implemented here.
- `D-23`: code-point offsets, pinned page snapshots, text-layer-first citation geometry.
- `D-25`/`D-26`: active-version retrieval and dependency-based retention.
- `D-37`: Qdrant is the intended derived vector store.
- `D-38`: Qdrant infrastructure remains `DECISION REQUIRED`.
- `D-29`: unpdf fallback before Docling.
- `D-28`/ADR-025: `BackgroundTask` is the only queue; `ExtractionRun` is provenance.
- `PD-PM-06`: Project Manager resequencing; T3-4a scope unchanged.

No missing decision was invented by this audit.

---

## 4. Scope conformance

The audited change implements the authoritative T3-4a scope:

| Required T3-4a element | Present |
|---|---|
| `document.extract` handler | Yes |
| `document.chunk` handler | Yes |
| Existing `BackgroundTask` queue only | Yes |
| Page-aware local `unpdf` extraction | Yes |
| `ExtractedPage`/`ExtractionBlock` reuse | Yes |
| `ChunkSet`/`DocumentChunk` reuse | Yes |
| Pinned `DocumentVersion.paperFileId` read | Yes |
| Both SHA-256 values + actual-byte hash verified | Yes |
| Combined transactional activation | Yes |
| Workspace re-verification in handler | Yes |
| Exact code-point offsets or `NULL` | Yes |
| Validated top-left bbox or `NULL` | Yes |
| No schema/migration change | Verified |
| No second queue/worker process | Verified |

The change does **not** implement embeddings, Qdrant, hybrid retrieval, RRF, citations, OCR/Docling, entity extraction, Knowledge Graph, T3-6 ingestion endpoints or UI. Those are not T3-4a defects; they are later-phase scope.

---

## 5. Page extraction findings

Inspected:

- `packages/core/src/page-extraction.ts`
- `apps/web/lib/documents/page-extraction.ts`
- `packages/core/tests/page-extraction.test.ts`
- `apps/web/lib/documents/page-extraction.test.ts`

### 5.1 Verified correct

1. **Page separation**: one `ExtractedPage` per physical page; page number is the 1-based loop index.
2. **Stable ordering**: pages are persisted in ascending page-number order; blocks receive a running global `ord`.
3. **Text provenance**: page text is stored on `ExtractedPage`; block text is the exact page text for the single conservative block.
4. **Offsets**: pure helpers use Unicode code-point counts, not UTF-16 lengths. Unit tests cover astral (`😀`) and CJK text.
5. **NUL sanitization**: only `\u0000` is removed; other Unicode content is preserved.
6. **Rotation**: normalized to `{0,90,180,270}`; invalid/non-finite values degrade to 0 rather than violating the DB CHECK.
7. **Bbox conservatism**: geometry is converted from bottom-left PDF coordinates to top-left page-relative coordinates, validated against the unrotated media box with a 1-point tolerance, and returned as `NULL` when empty, non-finite, zero-area or out of bounds.
8. **Empty pages**: page rows are persisted with empty text and no block.
9. **Malformed PDFs**: `getDocumentProxy` failure is caught, logged without content, rethrown, and handled by the run/version failure path.
10. **Deterministic hashes**: `textSha256` is SHA-256 of the sanitized stored text.

### 5.2 Findings / limitations

- **F3-1 (P3) — hardcoded engine version.** `UNPDF_ENGINE_VERSION = "1.6.2"` is a constant while `package.json` uses `^1.6.2`. A future install of 1.6.3 would still record `unpdf@1.6.2`, weakening extraction provenance. The lockfile currently resolves 1.6.2, so this is a maintenance risk, not a present defect.
- **F3-2 (P3) — no page-count or item-count cap.** `extractText` and `extractTextItems` each materialize all pages; the adapter then iterates pages again. Memory/CPU is bounded by upload size (existing upload limits), but not by page count. The implementation report documents this; T3-6 upload bounds remain relevant.
- **F3-3 (P3) — double parsing.** Text and text items are extracted in two full passes. Correct but more CPU than a single pdf.js traversal.
- **F3-4 (P3) — fixture coverage gaps.** Tests use two real portrait fixtures. There is no end-to-end rotated/landscape page fixture, no real image-only/scanned fixture, no encrypted PDF fixture, and no very-large-page bound test. The pure rotation and CJK/astral offset tests exist, but the adapter integration does not prove them on real PDFs.
- **F3-5 (P3) — text-array length not checked.** If `unpdf.extractText` ever returned fewer page strings than `totalPages`, the adapter would silently store empty text for the missing pages (`pageTexts[i] ?? ""`). The handler only verifies `pageCount === pages.length`, which this adapter itself produces. Low likelihood, but a defensive length check would be safer.

---

## 6. Pinned storage findings

Inspected `readPinnedPaperFileBytes` and `readS3Pdf`/`readBlobPdf` in `apps/web/lib/private-storage.ts`.

### 6.1 Verified correct

1. The read is keyed by `(id = DocumentVersion.paperFileId, ownerWorkspaceId, paperId)` — not a latest-file lookup.
2. `assertReferenceInWorkspace` re-checks the content-addressed object key prefix against the Workspace.
3. The handler verifies `PaperFile.sha256 === DocumentVersion.sha256`.
4. The handler verifies the actual bytes' SHA-256 and declared byte length.
5. A missing object returns `null` and fails the run/version safely.
6. Logging contains backend/byte-length/ids, not file contents.

### 6.2 Independent probe — multiple PaperFiles

A disposable-DB probe seeded a Paper with:

- pinned `PaperFile` (older) referenced by `DocumentVersion.paperFileId`;
- a second, newer `PaperFile` for the same Paper.

The extract handler was invoked with an injected read function that captured the requested `paperFileId`. Result:

```
PINNED_SELECTION {
  captured: 'cmxelttk9000bi0pv143nf8ul',
  expected: 'cmxelttk9000bi0pv143nf8ul',
  newer:    'cmxelttkd000di0pvnjlgamoz',
  pinnedUsed: true,
  outcome: 'EXTRACTED'
}
```

This independently satisfies the AC-04 pinned-file intent, even though the committed test suite does not include a multiple-PaperFile test.

### 6.3 Findings / limitations

- **F2-1 (P2, documented deployment limitation) — pinned reads are S3/MinIO-oriented.** `PaperFile` rows are created by the current ingest path only for S3; Vercel-Blob uploads store their reference on `WorkspacePaper.blobUrl`. Therefore a Blob-only deployment cannot produce a `DocumentVersion.paperFileId` and cannot use T3-4a. This is partly pre-existing (T3-1 requires `PaperFile`), and the implementation report documents it, but it is a real backend limitation rather than a fully storage-agnostic implementation. It is not a cross-tenant or data-integrity defect.
- **F3-6 (P3) — no live S3/MinIO verification.** All storage reads in tests and probes were injected. The code path to `getPdfObject` was not exercised against a live bucket.
- **F3-7 (P3) — documentation placement.** The pre-existing `readWorkspacePdf` JSDoc now sits above `readPinnedPaperFileBytes`; the new function’s comment follows it. This is a maintainability issue only.

---

## 7. Task handler findings

Inspected `document-task-handlers.ts`, `task-types.ts`, `task-worker.ts`, `worker.ts`, `store.ts`, `workspace-guard.ts`, and tests.

### 7.1 Verified correct

1. Both task types are registered as `USER` + `workspaceContext: REQUIRED`; unknown types still fail closed.
2. Both handlers are registered in the existing standalone worker; `BackgroundTask` remains the only queue.
3. The handler re-queries Document → DocumentVersion → PaperFile with `workspaceId`, `documentId`, `paperId`; foreign/swapped ids become not-found.
4. The run is created with `backgroundTaskId` correlation and engine/config provenance.
5. The extraction run follows `QUEUED → RUNNING → SUCCEEDED/FAILED` through the T3-2 services.
6. Pages/blocks are written only while the run is `RUNNING`.
7. Chunking uses the exact successful run supplied by the extract handler and calls `buildChunkSetFromExtractionRun(..., { activate: false })`.
8. Activation goes through `activateGeneration`; the handler never flips pointers itself.
9. Retry is attempt-keyed; a repeated execution of the same attempt reuses a `SUCCEEDED` run and only retries the chunk-task enqueue.
10. Duplicate chunk-handler execution reuses the READY set and leaves one active pair.
11. The page-only path does not fabricate a chunk.
12. Parser and hash failures mark the run/version FAILED without activating anything.
13. No handler result contains page, block or chunk text.

### 7.2 Independent probes

**Real worker engine + real workspace guard** (fresh disposable DB, custom handler with injected storage/parser but real Prisma):

```
WORKER_EVENT task_started
WORKER_EVENT task_completed
WORKER_TASK_ROW { status: 'COMPLETED', attempts: 1, lastError: null }
WORKER_RUN { ran: 1, status: 'COMPLETED', runs: 1, versionStatus: 'PROCESSING', pageCount: 1 }
```

**Revoked membership** (same task, membership set `DISABLED` before execution):

```
WORKER_EVENT2 task_started
WORKER_EVENT2 task_workspace_invalid creator membership no longer active
REVOKED_TASK_ROW { status: 'FAILED', attempts: 1, lastError: 'Workspace authorization failed: creator membership no longer active' }
REVOKED_MEMBERSHIP { ran: 1, status: 'FAILED', runs: 0 }
```

This independently confirms AC-02’s negative membership requirement and that the guard runs before the handler.

**Duplicate chunk execution**:

```
DUPLICATE_CHUNK { chunkSets: 1, status: 'READY', activeRun: true, activeSet: true }
```

### 7.3 Findings / limitations

- **F3-8 (P3) — no transient/permanent error classification.** Every handler error is rethrown; the worker applies the generic retry policy. A malformed PDF and a transient storage outage receive the same generic retry treatment. The run/version is marked `FAILED` on the first failure; a retry creates a new run. This is safe but not differentiated.
- **F3-9 (P3) — enqueue failure after successful extraction marks the version FAILED.** If `createTask` for `document.chunk` fails after the run is `SUCCEEDED` and pages are persisted, the catch block attempts to fail a terminal run (swallowed) and marks the version `FAILED`. A later task retry can recover, but a terminal enqueue failure leaves a succeeded extraction with a FAILED version.
- **F3-10 (P3) — handler test coverage gaps.** Committed tests do not directly cover revoked membership through the worker, multiple PaperFiles, duplicate execution, chunk failure preserving a previous generation, or lease expiry. This audit independently covered the first three; previous-generation preservation is covered at the `activateGeneration` layer, not the handler layer.
- **F3-11 (P3) — no standalone worker-process run against real storage.** The worker engine was exercised directly with injected storage/parser; the production `scripts/task-worker.ts` process was not run.

---

## 8. Generation activation findings

Inspected `packages/db/src/generation.ts`, `activateExtractionRun`, `activateChunkSet`, and the database trigger definitions.

### 8.1 Verified correct

1. `activateGeneration` opens one Prisma transaction.
2. Lock order is stable: `DocumentVersion` → `ExtractionRun` → `ChunkSet` (`FOR UPDATE`).
3. The run must be `SUCCEEDED`; QUEUED/RUNNING/FAILED runs are rejected.
4. The chunk set must be `READY` and must have been built from exactly the supplied run.
5. Workspace, DocumentVersion and run identity are all included in the queries.
6. Page count > 0 and chunk count > 0 are enforced.
7. Both `activeExtractionRunId` and `activeChunkSetId` are set in **one** `DocumentVersion.update` with `status = READY`, `pageCount`, and `extractor`.
8. Failure occurs before or inside the transaction; no partial pointer update is committed.
9. The previous generation is not deleted or mutated.
10. Concurrent activation tests produce one complete pair, never a mixed pair.
11. Database triggers independently enforce:
    - active extraction run is `SUCCEEDED` and same Workspace/version;
    - active chunk set is `READY`, same Workspace/version, built from the new active run;
    - current version cannot leave `READY`.

Verified trigger names in the disposable database:

```
DocumentVersion_active_chunk_set_guard
DocumentVersion_active_extraction_guard
DocumentVersion_current_status_guard
```

### 8.2 Findings / limitations

- **F3-12 (P3) — no failure event.** `activateGeneration` emits only a success observer event. Failure details rely on the worker’s generic `task_failed` log. Existing extraction/chunk services emit failure events; generation failure observability is less direct.
- **F3-13 (P3) — “single UPDATE” is source-inspected, not SQL-log proven.** The source contains one `documentVersion.update`. Concurrency tests prove a consistent final pair. No database log capture was performed to count statements; this is acceptable evidence for the code-level contract.

No P2/P1 defect was found in the activation primitive.

---

## 9. DocumentVersion lifecycle findings

Inspected the added helpers in `packages/db/src/extraction.ts` and tests.

Verified:

- `PENDING/FAILED → PROCESSING` is allowed for retries.
- `PROCESSING` is idempotent.
- `READY` is never downgraded by the worker helpers.
- `PENDING/PROCESSING → FAILED` is allowed; `READY`/`FAILED` are no-ops.
- Page-count updates do not change status.
- The DB current-version guard remains authoritative.
- A FAILED version can re-enter PROCESSING through a new attempt.
- No invalid `READY → PROCESSING/FAILED` transition is introduced.

Findings:

- **F3-14 (P3) — a non-atomic failure path can leave a succeeded extraction with a FAILED version.** See F3-9.
- **F3-15 (P3) — page-only versions remain `PROCESSING` indefinitely.** This is the OD-04 status gap, analyzed separately in §12.

No state corruption or unrecoverable invalid combination was found.

---

## 10. Workspace security findings

Verified by source, database constraints, tests and direct probes:

1. **Handler chain re-verification** filters every query by `workspaceId`; foreign ids return `DocumentTaskNotFoundError`.
2. **Pinned file ownership** is filtered by `ownerWorkspaceId` and `paperId`.
3. **Composite tenant FKs** (T3-1/T3-2/T3-3) reject cross-Workspace parent/child rows.
4. **Extraction and chunk services** filter all reads/writes by `workspaceId`.
5. **`activateGeneration`** locks and validates only rows in the supplied Workspace.
6. **Task authorization** is server-side (`TASK_WORKSPACE_POLICY`), not payload-controlled; unknown types fail closed.
7. **Revoked membership** fails before handler execution (independent probe).
8. **The worker guard** additionally checks Workspace status, WorkspacePaper state and the LibraryResource’s current `WORKSPACE`/`ACTIVE` scope.
9. **Logs** contain identifiers, counts, states and durations; the captured-stdout test and code inspection found no fixture text.
10. **Cross-Workspace generation activation** is rejected in the DB test.

No P0/P1 authorization or tenant-isolation defect was found.

Accessibility caveat: the direct handler tests bypass the worker guard by design; the independent worker probe covered the guard integration. Production task creation remains T3-6 scope.

---

## 11. Observability findings

Verified:

- Handler logs `EXTRACTION_STARTED`, `EXTRACTION_COMPLETED`, `EXTRACTION_FAILED`, `EXTRACTION_OCR_REQUIRED`, `CHUNK_SET_READY`.
- Repository lifecycle emits run/chunk creation, ready, failure and activation events.
- New `DOCUMENT_GENERATION_ACTIVATED` event carries ids, page/chunk counts, extractor, previous/new pointers.
- Observer exceptions are swallowed and cannot roll back a committed activation.
- Metadata is privacy-safe.
- The handler test captures stdout and asserts fixture text is absent.

Findings:

- **F3-16 (P3) — no dedicated generation failure event** (F3-12).
- **F3-17 (P3) — log-capture assertion is narrow.** It checks one fixture phrase, not every text field. Code inspection is the stronger evidence.
- **F3-18 (P3) — duplicate chunk execution emits a second generation-activation event with identical pointers** (observed in probe). Idempotent in effect, but a dashboard may count two activations. Low impact.

---

## 12. AC-19 / OD-04 decision analysis

### 12.1 Authoritative wording

`T3-4A-SCOPE-AND-READINESS-REPORT.md` §11.6:

> `unpdf` returns no text for scanned/image-only PDFs. T3-2 allows a `SUCCEEDED` run with pages but no blocks; T3-3 requires at least one block/chunk to produce a `READY` chunk set. Therefore a scanned PDF cannot currently satisfy “`READY` means an active chunk set exists.”
>
> Options:
> 1. treat the run as successful at the page level, activate the extraction run only, and leave the chunk pointer `NULL` (page-only fallback);
> 2. treat the version as `FAILED`/`OCR_REQUIRED` until T3-4b/OCR exists;
> 3. introduce a later page-only citation path that does not require a chunk.
>
> **Recommendation:** do not fabricate an empty or synthetic chunk. Record the page-only degradation explicitly and defer the activation policy decision to T3-4b/T3-8. **This must be decided before T3-4a acceptance** because the authoritative roadmap mentions page-only citations.

AC-19: “Scanned/no-text behavior is explicitly implemented and documented according to the approved decision.”

OD-04 owner: Product/architecture. No approved choice exists in the repository.

### 12.2 Current behavior

| Input case | Observed behavior |
|---|---|
| All pages have empty text (zero blocks) | `document.chunk` activates the extraction run only; chunk pointer stays `NULL`; version stays `PROCESSING`; no chunk set; no fabricated chunk. |
| Some pages empty, others have text | Pages persisted; blocks/chunks only from text pages; normal activation to `READY`. |
| Text extraction throws | Run `FAILED`; version `FAILED`; no active pointers. |
| Whitespace-only text (block exists, chunker yields 0) | **`ChunkSetIncompleteError`; version `FAILED`; no chunk set; no active pointers.** Independent probe result: `versionStatus: 'FAILED'`, `activeRun: null`, `activeSet: null`, `chunkSets: 0`. |
| Version with a previous active chunk set + new zero-block run | Extraction pointer is not activated when a chunk pointer already exists; previous generation is retained. |

### 12.3 Assessment

- The zero-block page-only behavior is a reasonable implementation of **Option 1**, but Option 1 is not approved.
- The whitespace-only path is **inconsistent with Option 1**: it fails rather than degrading page-only, because `blockCount > 0` bypasses the page-only branch while the chunker produces no chunks.
- No fabricated chunk is created in any path. This satisfies the safety half of AC-19.
- The policy/status half of AC-19 is **not satisfied** because no approved decision exists and the version can remain `PROCESSING` indefinitely.
- This ambiguity affects active pointers (page-only extraction active with no chunk), downstream status/retrieval consumers, and future citation work.
- It does not corrupt data and does not create a cross-tenant or retrieval-mixing risk.

### 12.4 Precise alternatives and consequences

| Option | Behavior | Consequence |
|---|---|---|
| 1. Page-only extraction activation | Active extraction run, `NULL` chunk pointer, version remains `PROCESSING` (current) | Page provenance preserved; retrieval/citation cannot use chunks; status is ambiguous until a status policy exists. |
| 2. FAILED/OCR_REQUIRED | Mark run successful but version FAILED or a new OCR-required status | Clear terminal state; page provenance remains historical; no active page-only citation path; requires an enum/status decision if a distinct state is desired. |
| 3. Page-only ready/citation path | Introduce a defined page-only readiness rule or later citation path | Requires a schema/status or downstream retrieval contract; T3-8/T3-6 dependency; no new decision may be invented by T3-4a. |

### 12.5 Can acceptance proceed?

**Only as a conditional acceptance with OD-04 explicitly deferred.** The authoritative readiness report says the decision “must be decided before T3-4a acceptance.” Therefore:

- PASS is not justified.
- FAIL is not justified: no P0/P1 exists, no fabricated data is produced, and the main pipeline is correct.
- **CONDITIONAL PASS** is the correct verdict, with the recommendation that the decision owner resolve OD-04 and normalize the whitespace-only path before unconditional acceptance.

---

## 13. Infrastructure verification limitations

| Layer | Status |
|---|---|
| Source-level inspection | Complete |
| Pure unit tests (offsets/bbox/rotation/NUL) | Complete |
| Real PDF fixture adapter tests (2/6-page portrait) | Complete |
| Disposable PostgreSQL integration (handler, generation, status, T3-1/T3-2/T3-3) | Complete |
| Mocked storage reads | Complete (injected) |
| Live S3/MinIO read/write | **Not performed** |
| Standalone `scripts/task-worker.ts` process against real storage | **Not performed** |
| Worker engine claim/guard/retry with injected handler | Complete (independent probe) |
| Upload/reprocess end-to-end (T3-6) | Not in scope |
| Docling/OCR, embeddings, Qdrant, retrieval (later phases) | Not in scope |

Assessment:

- Missing live storage and standalone-worker-process tests are **acceptable code-level limitations for T3-4a**, but they mean production readiness is not established by this audit.
- They are not material blockers for accepting the worker/activation contract, provided the next integration task verifies them.
- The report’s distinction between implementation readiness and deployment readiness is accurate.

---

## 14. Exact test commands and results

All commands executed independently on 2026-12-08. Disposable PostgreSQL 16 databases; development database untouched.

### 14.1 Suites

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | **19 files / 179 tests passed** |
| `pnpm --filter @paper-viewer/storage test` | **2 files / 2 tests passed** |
| `pnpm --filter @paper-viewer/db exec vitest run --maxWorkers=1 --no-file-parallelism` (all `*_TEST_DATABASE_URL` → suite DB) | **29 files / 282 tests passed, 0 failed** |
| `pnpm --filter @paper-viewer/web exec vitest run --maxWorkers=1 --no-file-parallelism` (DB-gated env split) | **175 files / 1452 tests passed, 0 failed** |
| Targeted T3-4a web suite (6 files) | **38 tests passed** |
| `pnpm -r lint` | **passed** |
| `prisma validate` | **valid** |
| `prisma migrate diff --from-url <fresh-db> --to-schema-datamodel ... --exit-code` | **No difference detected** |
| `pnpm build` | **success** |
| `git diff --check` | **clean** |
| Fresh migration application (app/suite/upgrade DBs) | **61/61 applied on each** |

### 14.2 Targeted suite composition

- `packages/core/tests/page-extraction.test.ts`
- `apps/web/lib/documents/page-extraction.test.ts`
- `apps/web/lib/documents/document-task-handlers.db.test.ts` (7 tests)
- `apps/web/lib/documents/extraction-runtime.db.test.ts`
- `apps/web/lib/documents/chunking-runtime.db.test.ts`
- `apps/web/lib/background/worker.test.ts` (11 tests)
- `apps/web/lib/background/workspace-guard.test.ts` (15 tests)
- `packages/db/tests/generation.db.test.ts` (10 tests)
- `packages/db/tests/extraction-persistence.db.test.ts`
- `packages/db/tests/chunk-persistence.db.test.ts`
- `packages/db/tests/document-tenancy.db.test.ts`
- extraction/chunk migration suites

### 14.3 Note on an initial test interference

An initial parallel execution of the full DB suite and web targeted suite against the **same** suite database caused four web runtime-test failures because those tests `TRUNCATE` shared tables. The isolated rerun passed **38/38**. This is a test-environment isolation artifact, not an implementation defect. The full suites were subsequently run sequentially and passed (§14.1).

### 14.4 Independent runtime probes (scratch scripts, `/tmp/opencode`, no repo files)

| Probe | Result |
|---|---|
| Multiple PaperFiles; version pins older file | Handler requested the pinned id, not the newer file (`pinnedUsed: true`) |
| Real worker engine + real `verifyTaskWorkspace` | Task `COMPLETED`; run created; version page count set |
| Revoked creator membership | Task `FAILED`; reason `creator membership no longer active`; **0 extraction runs** |
| Duplicate chunk-handler execution | One chunk set; version `READY`; both pointers active |
| Whitespace-only block | `ChunkSetIncompleteError`; version `FAILED`; no active pointers/chunks |

---

## 15. P0–P3 findings

### P0 — Critical security/catastrophic data integrity

None.

### P1 — Serious authorization/tenant/data-loss/invariant defect

None.

### P2 — Material functional/incomplete capability or unresolved material decision

| ID | Finding | Classification |
|---|---|---|
| F2-1 | **OD-04/AC-19 unresolved.** No approved no-text activation policy; page-only versions remain `PROCESSING`; AC-19 cannot be fully satisfied. | Unresolved material decision (explicitly required before acceptance by the authoritative report) |
| F2-2 | **No-usable-text inconsistency.** Zero-block runs degrade page-only; whitespace-only blocks fail the version. | Implementation inconsistency inside the unresolved decision area; no data corruption |
| F2-3 | **Pinned storage is S3/MinIO-only.** Blob-only deployments cannot provide a `DocumentVersion.paperFileId`; T3-4a cannot operate there. | Documented deployment limitation; partly pre-existing T3-1 constraint |

### P3 — Limited usability/maintainability/coverage/non-critical limitation

| ID | Finding |
|---|---|
| F3-1 | Hardcoded `unpdf@1.6.2` engine version can drift from the installed package |
| F3-2 | No page-count/item-count cap; two full-document parses |
| F3-3 | Double parsing overhead |
| F3-4 | No real rotated/landscape, image-only/scanned, encrypted, CJK-end-to-end or very-large-page fixture |
| F3-5 | Missing text-array length guard in the adapter |
| F3-6 | No live S3/MinIO verification |
| F3-7 | Misplaced JSDoc above `readPinnedPaperFileBytes` |
| F3-8 | No transient vs permanent error classification |
| F3-9 | Chunk-enqueue failure can mark a succeeded extraction’s version FAILED |
| F3-10 | Committed tests omit several worker/handler scenarios (independent probes covered key ones) |
| F3-11 | No standalone worker-process run against real storage |
| F3-12 | No dedicated generation-failure observer event |
| F3-13 | Single-UPDATE evidence is source-inspected, not SQL-log captured |
| F3-14 | Same as F3-9 at lifecycle level |
| F3-15 | Page-only versions remain PROCESSING |
| F3-16 | No generation failure event |
| F3-17 | Log-capture assertion is narrow |
| F3-18 | Duplicate chunk execution emits a second activation event |

No finding was misclassified as a T3-4a defect when it belongs to T3-6, T3-4b, T3-5, T3-5a, T3-7 or T3-8.

---

## 16. Acceptance matrix

| AC | Result | Independent evidence |
|---|---|---|
| AC-01 | **PASS** | Only two handlers added; `BackgroundTask` unchanged; worker entry registers handlers |
| AC-02 | **PASS** | Policy table `USER`/`REQUIRED`; independent worker probe with revoked membership failed before handler (0 runs) |
| AC-03 | **PASS** | Handler re-queries Workspace → Document → Version → PaperFile; foreign-workspace test not-found |
| AC-04 | **PASS (independent probe)** | Handler requested pinned id while a newer PaperFile existed; hash mismatch fails closed; committed test lacks this scenario (P3 gap) |
| AC-05 | **PASS (code/DB level)** | Real fixtures produce 2/6 pages, text, dimensions, rotation 0; real worker engine probe completed; no rotated fixture (P3 gap) |
| AC-06 | **PASS (unit + DB slice)** | Exact code-point offsets; astral/CJK unit tests; DB slice assertion for fixture blocks; no CJK end-to-end fixture (P3 gap) |
| AC-07 | **PASS** | Bbox validation/union/NULL tests; fixture containment; no invented precision |
| AC-08 | **PASS** | T3-2 state tests + handler failure/retry tests; failed terminal; new run per retry |
| AC-09 | **PASS** | T3-2 immutability regression; failed attempt retained |
| AC-10 | **PASS** | Handler builds READY `ChunkSet` with chunks; DB assertions |
| AC-11 | **PASS** | One `documentVersion.update`; DB triggers; concurrent activation test yields one complete pair |
| AC-12 | **PASS (activation layer)** | Failed activation preserves previous pointers/chunks; handler-level chunk failure preservation not directly tested (P3) |
| AC-13 | **PASS** | Composite FKs + foreign-id tests + direct DB tenancy suites |
| AC-14 | **PASS** | Status helpers never downgrade READY; current-version generation test; DB trigger |
| AC-15 | **PASS** | Diff contains no entity/graph/embedding/Qdrant/retrieval/citation/UI implementation |
| AC-16 | **PASS** | No schema/migration diff; `prisma migrate diff` empty; 61 migrations unchanged |
| AC-17 | **PASS (inspection + narrow capture)** | Captured stdout excludes fixture text; observers log ids/counts only; capture assertion is narrow (P3) |
| AC-18 | **PASS (local)** | Full DB/web suites, lint, build, fresh migrations, upgrade rehearsal; no commit/CI evidence because uncommitted |
| AC-19 | **PARTIAL / BLOCKED ON OD-04** | No fabricated chunk; zero-block page-only path exists; policy unapproved; whitespace-only path fails inconsistently |

---

## 17. Final verdict and recommendation

### Verdict: CONDITIONAL PASS

Rationale:

- No P0 or P1 defect exists.
- The core T3-4a implementation is correct: pinned source, page provenance, immutable persistence, combined activation, tenant isolation and fail-closed authorization are all evidenced.
- A P2 unresolved material decision remains: **OD-04 / AC-19**. The authoritative readiness report explicitly requires this decision before T3-4a acceptance.
- Additional P2/P3 limitations exist (S3-only pinned read, no live storage/worker-process verification, error classification, whitespace-only inconsistency, fixture coverage).

### Recommendation

1. Record an explicit OD-04 decision and align the whitespace-only path with it.
2. Add the missing committed tests: multiple PaperFiles, worker-guard revocation (now independently probed), rotated/landscape fixture, real image-only/scanned fixture, encrypted PDF, large-page bound, duplicate execution, and handler-level previous-generation preservation.
3. Verify pinned reads against a live MinIO/S3 bucket and run the standalone worker process at least once.
4. Treat AC-05/AC-06/AC-19’s fixture and policy halves as open verification items, not as implemented-and-fully-verified.
5. Do not proceed to commit/push under a PASS claim until the decision owner accepts the conditional status or closes OD-04.

**No commit or push was performed. All implementation changes and this audit report remain uncommitted. No destructive Git operation occurred. `docs/product/` and all other pre-existing untracked files were preserved.**
