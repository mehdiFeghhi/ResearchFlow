# T3-6 Implementation Report

**Status:** `PASS`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc`
**Approved baseline:** `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc` (ancestor of HEAD)
**Canonical decision record:** `docs/architecture/T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md`
**Publication record:** `docs/architecture/T3-6-FINAL-DECISION-AND-PUBLICATION-REPORT.md`

> T3-6 runtime implementation is complete for the approved S3/MinIO-only scope.
> No schema change, migration, enum change, second queue or second extraction
> engine was introduced. No commit or push was performed.

---

## 1. Executive Summary

T3-6 now has one canonical Document/DocumentVersion lifecycle orchestration
service used by upload, PDF replacement, first download and PDF snapshot
ingestion. It creates or reuses the immutable `PaperFile` source identity,
allocates version numbers under a PostgreSQL advisory lock, enqueues the
existing `document.extract` BackgroundTask idempotently, and selects the
Document's current version only after successful extraction and ChunkSet
activation.

The implementation adds:

- the canonical lifecycle service and database primitives;
- monotonic, success-only current-version selection;
- upload and ingestion integration with deterministic unsupported-storage
  responses for Blob-only sources;
- `POST /api/papers/:paperId/reprocess`;
- `GET /api/w/:workspaceId/papers/:paperId/processing`;
- scheduled bounded lazy backfill through the existing BackgroundTask queue;
- a dedicated PRIVATE/WORKSPACE processing authorization predicate;
- a minimal paper processing badge, current-version indicator, reprocess action
  and bounded polling UI;
- structured T3-6 observability events.

All T3-6 tests pass, the full web suite passes, the relevant T3-2/T3-3/T3-4a/
T3-5 database suites pass, and the production Next.js build succeeds. The
Prisma schema and migration directory are unchanged.

Real S3/MinIO, a live worker process, real Qdrant, Docling/OCR, a real embedding
provider and a browser end-to-end run were not exercised. Those are recorded as
infrastructure-dependent verification boundaries in §18.

---

## 2. Verified Repository Baseline

Captured before implementation:

| Item | Evidence |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc` |
| Baseline ancestor check | `git merge-base --is-ancestor ce7e81f... HEAD` returned success |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Staged files | 0 |
| Pre-existing modified tracked files | 10, preserved |
| Pre-existing untracked entries | 25, preserved |
| `docs/product/` | Four files, preserved and untouched |
| `git diff --check` before implementation | clean |

The pre-existing modified files were the eight architecture documents,
`apps/web/package.json` and the root `package.json`. The pre-existing untracked
entries were `apps/web/scripts/benchmark-extraction.ts`,
`docs/architecture/T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md`, `docs/product/`
and `services/`.

No reset, clean, stash, branch switch, merge, commit or push was performed.
Unrelated working-tree content was not rewritten.

---

## 3. Approved Decisions Applied

| Decision | Implementation location | Status |
|---|---|---|
| `D-T36-01` lifecycle ownership and monotonic current version | `packages/db/src/document-lifecycle.ts`, `apps/web/lib/documents/document-lifecycle.ts` | Implemented |
| `D-T36-02` reprocessing semantics | `reprocessDocument`, `enqueueExtractionTask`, `POST /api/papers/:paperId/reprocess` | Implemented |
| `D-T36-03` bounded lazy backfill; D-31 deferred | `document-backfill.ts`, `document-backfill-handler.ts`, `GET /api/cron/document-backfill` | Implemented |
| `D-T36-04` S3/MinIO source required | `enqueuePaperFileProcessing`, ingestion routes, files route | Implemented |
| `D-T36-05` read-only status contract | `document-processing-status.ts`, processing GET route | Implemented |
| `D-T36-06` PRIVATE/WORKSPACE authorization | `canProcessPaperForUser`, worker guard extension | Implemented |
| `D-T36-07` minimal UI | `paper-processing-status.tsx`, paper workspace/page integration | Implemented |
| `D-T36-08` historical retention | append-only runs/chunk sets/chunks; no deletes; tests | Implemented |
| `D-T36-09` safety limits | BackgroundTask reuse, advisory locks, duplicate checks, bounded batches | Implemented |
| `D-T36-10` `NO_EXTRACTABLE_TEXT` | Existing T3-4a terminal path plus activation eligibility | Implemented |

Vercel Blob Document Intelligence and D-31 retrieval bridging remain deferred
exactly as approved.

---

## 4. Implementation Architecture

The implementation follows the approved call-path map:

```
PaperFile (immutable S3 bytes)
  -> ensureDocument(workspaceId, paperId)
  -> createDocumentVersionForFile(documentId, paperFileId, sha256)
     (advisory lock on documentId; max(version)+1; PENDING)
  -> enqueueExtractionTask(versionId, configHash)
     (existing BackgroundTask, one document.extract task)
  -> document.extract worker
     (existing T3-4a extraction and extraction-run persistence)
  -> document.chunk worker
     (existing T3-3 chunk persistence and activateGeneration)
  -> activateDocumentVersionIfEligible(versionId)
     (READY + SUCCEEDED active run + READY active ChunkSet + newer version)
```

New modules:

- `packages/db/src/document-lifecycle.ts` — Document identity, version
  allocation, monotonic current-pointer activation.
- `apps/web/lib/documents/document-lifecycle.ts` — canonical orchestration and
  reprocessing service.
- `apps/web/lib/documents/document-processing-status.ts` — read-only status
  aggregation and state precedence.
- `apps/web/lib/documents/document-backfill.ts` — bounded discovery and batch
  execution.
- `apps/web/lib/documents/document-backfill-handler.ts` — `document.backfill`
  worker handler.
- `apps/web/lib/documents/document-task-types.ts` — shared task type strings.
- `apps/web/lib/documents/extraction-config.ts` — shared extraction
  configuration identity.
- `apps/web/components/paper-processing-status.tsx` — minimal UI.

Existing infrastructure reused: `BackgroundTask` claim/lease/retry/backoff,
`ExtractionRun` idempotency, `ChunkSet` immutability, `activateGeneration`,
`DocumentVersion` READY triggers, PostgreSQL advisory locks, L1a Library access
resolver, and the existing worker process.

---

## 5. Document Lifecycle

`ensureDocument(workspaceId, paperId)` is idempotent by the existing
`@@unique([workspaceId, paperId])` constraint. A racing insert reads and returns
the committed row instead of creating a duplicate.

`createDocumentVersionForFile`:

1. verifies the `Document` belongs to the Workspace and Paper;
2. verifies the `PaperFile` belongs to the same Workspace and Paper;
3. verifies the requested digest equals `PaperFile.sha256`;
4. reuses an existing version with the same immutable digest;
5. acquires `pg_advisory_xact_lock(hashtext('t3-6:document-version:<documentId>'))`;
6. re-checks for the same digest under the lock;
7. computes `max(version) + 1` and creates a `PENDING` version;
8. relies on `@@unique([documentId, version])` as the hard backstop.

Concurrent uploads of the same bytes return one version. Concurrent uploads of
different bytes receive distinct, gap-free version numbers. No upload or queue
operation makes a version current.

---

## 6. DocumentVersion Lifecycle

Two operations remain separate:

- `activateGeneration` — existing T3-4a operation. It requires a `SUCCEEDED`
  ExtractionRun and a `READY` ChunkSet, then sets `status = READY`,
  `activeExtractionRunId`, `activeChunkSetId`, `pageCount` and `extractor` in one
  transaction. It does not touch `Document.currentVersionId`.
- `activateDocumentVersionIfEligible` — T3-6 operation. It locks the Document
  and target version `FOR UPDATE` and requires all of:

  1. `DocumentVersion.status = READY`;
  2. non-null `activeExtractionRunId` referencing a `SUCCEEDED` run of the same
     Workspace and version;
  3. non-null `activeChunkSetId` referencing a `READY` ChunkSet of the same
     Workspace and version;
  4. version number greater than the current version, or no current version.

The current pointer is monotonic by version number. A delayed older worker can
never replace a newer current version. A failed or `NO_EXTRACTABLE_TEXT` attempt
never displaces the previous usable current version. Embedding generation state
is not read by either operation.

The chunk handler calls `settleDocumentVersion` after the generation transaction
commits. This preserves the generation lock order and makes a transient settle
failure retryable. A not-yet-newer or not-yet-eligible version is a normal skip,
not a chunk task failure.

---

## 7. Storage Integration

- Every `DocumentVersion` has a required canonical `PaperFile` with a matching
  immutable `sha256`.
- The existing `onDelete: Restrict` FK prevents deleting a `PaperFile` retained
  by a version. `deletePaperFileMetadata` returns `in_use` and leaves the row.
- Ingestion checks `getS3Config()` before creating lifecycle state. A missing or
  Blob-only source returns a typed unsupported state; it never silently enters
  Document Intelligence.
- The Blob replacement branch rejects a replacement when retained versions still
  reference an S3 source, returning `409 document_processing_requires_s3`.
- No `storageBackend` field, Blob adapter, schema field or migration was added.
- Vercel Blob Document Intelligence remains deferred.

---

## 8. Upload and Ingestion Integration

The following paths converge on `enqueuePaperFileProcessing`:

| Path | Integration |
|---|---|
| `POST /api/papers` (new paper, duplicate attach, existing bytes, concurrent publication) | Creates/reuses DocumentVersion and enqueues extraction; response includes additive `documentProcessing` |
| `POST /api/w/[workspaceId]/files` (S3 replacement) | Persists PaperFile, then creates/reuses the version and enqueues extraction; Blob-only rejected when retained versions reference S3 |
| `POST /api/papers/[paperId]/download` (first arXiv download) | Existing file or newly stored S3 file enters the lifecycle |
| `ensurePdfSnapshot` (save and first paper open) | S3 snapshot enters the lifecycle with the requesting actor, or a stable owner/admin fallback for scheduled callers |

Upload success is not coupled to processing enqueue success. If storage or
enqueue fails after durable bytes exist, the route returns a stable
`documentProcessing` state and bounded backfill is the recovery path.

`legacy-migration.ts` remains an operator migration tool, not a user ingestion
endpoint. Its PaperFile rows are discoverable by backfill.

---

## 9. Reprocessing Contract

**Endpoint:** `POST /api/papers/:paperId/reprocess`

**Request body (optional, strict):**

```json
{ "force": true, "requestId": "client-correlation-id" }
```

`requestId` is optional. A forced request without one receives a fresh
server-side nonce. Unknown fields are rejected.

**Responses:**

| State | Status | Meaning |
|---|---|---|
| `QUEUED` | 202 | New processing task enqueued |
| `NOOP` | 200 | Same bytes/config, READY, successful prior run, not forced |
| `IN_PROGRESS` | 409 | An equivalent attempt is already active |
| `STORAGE_UNSUPPORTED` | 409 | No S3-compatible PaperFile source |

**Semantics:**

| Scenario | Behavior |
|---|---|
| Same bytes, same config, READY with successful run | Idempotent no-op unless forced |
| Same bytes, forced | New task and ExtractionRun on the same version; prior generation retained |
| Same bytes, changed config | New task/run carrying the new config hash on the same version |
| New bytes | New immutable DocumentVersion; current switch only after READY |
| Failed prior run | New retry task/run; failed run retained; active generation untouched |
| `NO_EXTRACTABLE_TEXT` | Reprocess permitted; no current pointer change until successful READY |
| Active equivalent attempt | 409 with the existing task id; no unbounded queue |

Task idempotency keys include workspace, version, `sha256` and extraction
`configHash`. Forced requests append an explicit `:force:<nonce>`; recovery
requests append a deterministic `:retry:<n>` derived from the existing task
count. Concurrent equivalent requests converge on one task.

No previous ExtractionRun, ChunkSet, DocumentChunk or active pointer is deleted
or overwritten.

---

## 10. Processing Status API

**Endpoint:** `GET /api/w/[workspaceId]/papers/[paperId]/processing`

Read-only and tenant-scoped. It resolves the paper through the existing
Workspace context and L1a Library resolver. Foreign, missing, and PRIVATE
non-owner resources return the same `404` without existence or metadata leaks.

Response fields:

- `documentId`, `paperId`, `usable`, `state`;
- `currentVersion`;
- `latestVersion`;
- `latestExtractionRun`;
- `activeExtractionRun`;
- `activeChunkSet`;
- `latestTask`;
- `embedding`;
- `permissions.canReprocess`.

State precedence: in-progress > queued > failed latest attempt >
no-extractable-text > READY current > NONE. Extraction readiness and embedding
readiness are separate. A delayed or failed embedding synchronization never
changes `usable` or the extraction state.

The endpoint performs only reads. It does not enqueue, backfill, activate or
write audit/progress rows. It sends
`Cache-Control: no-store, max-age=0` and `Pragma: no-cache`.

---

## 11. Backfill Architecture

**Scheduled route:** `GET /api/cron/document-backfill` (same Bearer secret and
404-without-secret behavior as the other cron routes). It enqueues one
`document.backfill` BackgroundTask per active Workspace per day, skipping a
Workspace with an active backfill task.

**Worker handler:** `document.backfill` is SYSTEM-owned with Workspace
revalidation, so discovery does not depend on one member remaining active. It
processes at most 25 candidates per Workspace per batch. The task creator is an
active OWNER/ADMIN at enqueue time and is the `document.extract` attribution.

**Eligibility query** is one bounded, tenant-scoped SQL query:

- `WorkspacePaper.state = visible`;
- `LibraryResource.state = ACTIVE`;
- `LibraryResource.accessScope = WORKSPACE`;
- latest `PaperFile` exists for the same Workspace/Paper;
- no `DocumentVersion` with the same `sha256`.

PRIVATE, ARCHIVED, source-less and already-represented resources are excluded.
Legacy `PaperFileExtract` cache rows are never used as canonical input.

Because a processed candidate immediately has a DocumentVersion, it disappears
from the next query. Progress therefore resumes without a cursor table or a
second queue, and a large already-processed prefix cannot starve the tail.
Per-candidate failures are isolated and counted; they do not abort the batch.
Each candidate is enqueued idempotently, so repeated batches do not create
duplicate versions or tasks.

`vercel.json` schedules the route daily at `0 22 * * *`.

---

## 12. Authorization Matrix

Implemented by `canProcessPaperForUser`:

| Action | WORKSPACE ACTIVE | WORKSPACE archived | PRIVATE owner | PRIVATE non-owner | Foreign |
|---|---|---|---|---|---|
| Read status | member | member | owner | 404 | 404 |
| Reprocess | OWNER/ADMIN | denied (403) | owner | denied (404) | 404 |
| Backfill | system, visible only | excluded | excluded | excluded | excluded |

The existing `canMutatePaperForUser` was not weakened and remains insufficient
for PRIVATE processing. PRIVATE has no OWNER/ADMIN override. Cross-Workspace
access remains blocked by the Workspace context and composite tenant keys.

The worker guard now permits `document.extract` and `document.chunk` for a
PRIVATE resource only when the task creator equals the resource owner. WORKSPACE
behavior is unchanged; an unregistered task type still fails closed.

---

## 13. UI Integration

`PaperProcessingStatus` is rendered beside the existing paper title metadata.
It provides:

- a status badge for `Queued`, `Processing`, `Ready`, `No text`, `Failed`,
  `Reprocessing` and `Not processed`;
- a current-version indicator (`Current vN`) and a latest-version label when
  they differ;
- distinct failed and no-extractable-text feedback;
- a permission-aware reprocess button;
- a disabled pending state that prevents duplicate submissions;
- bounded polling every four seconds only while processing/queued;
- sanitized retry/error feedback.

The server page computes the initial reprocess permission from the existing
Library resource and Workspace role; the API and POST route re-check
authorization server-side. No Research Journey, Project Manager, Task Manager,
Library information architecture, Knowledge Graph or retrieval UI was changed.

---

## 14. Observability

New structured event identifiers:

- `DOCUMENT_CREATED`
- `DOCUMENT_VERSION_CREATED`
- `DOCUMENT_PROCESSING_ENQUEUED`
- `DOCUMENT_PROCESSING_STARTED`
- `DOCUMENT_PROCESSING_COMPLETED`
- `DOCUMENT_PROCESSING_FAILED`
- `DOCUMENT_VERSION_ACTIVATION_SKIPPED`
- `DOCUMENT_REPROCESS_REQUESTED`
- `DOCUMENT_REPROCESS_DEDUPLICATED`
- `DOCUMENT_BACKFILL_BATCH_STARTED`
- `DOCUMENT_BACKFILL_CANDIDATE_SKIPPED`
- `DOCUMENT_BACKFILL_CANDIDATE_ENQUEUED`
- `DOCUMENT_BACKFILL_BATCH_COMPLETED`

Events carry Workspace, Document, DocumentVersion, ExtractionRun, ChunkSet and
BackgroundTask identifiers, states, counts, hashes and durations. They never
contain page text, chunk text, PDF bytes, credentials, provider URLs or private
document content. Existing extraction/chunk/embedding observers remain in use.

---

## 15. Schema and Migration Impact

**No schema change, no migration and no enum change.**

Verified at completion:

```
git diff -- packages/db/prisma/schema.prisma   -> empty
git status -- packages/db/prisma/migrations   -> empty
git diff --check                              -> clean
```

The existing `Document`, `DocumentVersion`, `PaperFile`, pointer, status,
`BackgroundTask`, `ExtractionRun`, `ChunkSet` and `EmbeddingGeneration` models
already support the approved contract. `NO_EXTRACTABLE_TEXT` already exists; no
new status value was invented. No `storageBackend` field was added.

---

## 16. Test Matrix and Results

### A. Document and Version Lifecycle

Covered by `apps/web/lib/documents/t3-6-lifecycle.db.test.ts`:

- first upload creates one Document and one version;
- repeated identical bytes reuse the version;
- new bytes create a new version;
- concurrent different-byte allocation remains unique;
- concurrent same-byte allocation returns one version;
- failed new version does not displace the current version;
- successful new version becomes current;
- delayed older activation cannot replace a newer current version;
- missing active ExtractionRun blocks activation;
- missing READY ChunkSet blocks activation;
- embedding generation failure does not block activation;
- end-to-end service -> extract handler -> chunk handler -> current version.

### B. Reprocessing

- identical success is a no-op;
- forced request creates a new task;
- changed config creates a new task;
- new bytes create a new version;
- failed reprocess preserves active run/chunk-set pointers;
- concurrent explicit requests converge on one task;
- a failed task that never produced a run receives a new retry task;
- historical runs/chunk sets/chunks remain after forced reprocess;
- `NO_EXTRACTABLE_TEXT` reprocess is permitted without current activation.

### C. Storage

- valid S3 PaperFile is accepted;
- missing PaperFile returns `NO_SOURCE`;
- missing pinned object fails the run and version without a READY/current state;
- Blob-only paper without PaperFile does not enter the pipeline;
- referenced PaperFile cannot be deleted;
- historical version source identity is retained;
- storage outage cannot produce a false READY state in the tested handler path.

Corrupt/non-PDF rejection remains covered by the existing upload validation and
`page-extraction.test.ts`; the T3-6 changes do not bypass it.

### D. Authorization

`canProcessPaperForUser` and worker-guard tests cover:

- WORKSPACE member read;
- OWNER/ADMIN reprocess;
- ordinary member reprocess denied;
- PRIVATE owner read/reprocess;
- PRIVATE non-owner and OWNER/ADMIN denial;
- archived resource read-only behavior;
- foreign/cross-Workspace 404;
- PRIVATE document task allowed only for the owner.

### E. Status API

- current vs latest version;
- extraction vs embedding state separation;
- failed and no-text states;
- repeated reads produce no writes and no tasks;
- no-store headers;
- foreign/inaccessible 404 without metadata leak.

### F. Backfill

- eligible discovery;
- ARCHIVED and PRIVATE exclusion;
- no-source exclusion;
- already-represented exclusion;
- batch limit enforcement;
- per-candidate failure isolation;
- repeated batch idempotency;
- progress resumption after an interrupted/failed candidate;
- Blob-only source exclusion;
- cron enqueue/deduplication behavior.

### G. UI

- processing and ready badges;
- distinct failed and no-text states;
- current version display;
- permission-aware reprocess button;
- pending state disables duplicate submission;
- successful reprocess refreshes canonical status;
- failure feedback is visible.

### Test execution evidence

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/web test` | 156 files passed, 35 skipped; 1262 tests passed, 333 skipped |
| T3-6 database suite | 22 tests passed |
| T3-6 unit suite | 20 tests passed |
| `document-task-handlers.db.test.ts` | 19 tests passed |
| T3-4a/T3-5 integration DB suite | 9 tests passed |
| Package DB suites (`extraction-persistence`, `generation`, `chunk-persistence`, `embedding-metadata`, `document-tenancy`) | 80 tests passed |
| Earlier web DB suites (`extraction-runtime`, `chunking-runtime`, both T3-4a/T3-5 integration suites, document handlers) | 58 tests passed |
| `tsc` for `@paper-viewer/db` and `@paper-viewer/web` | clean |
| Production `next build` | succeeded |

The skipped tests are the pre-existing database suites that require explicit
disposable-database environment variables. They were run separately against a
disposable PostgreSQL database with the full migration history.

---

## 17. Regression Evidence

- The full existing web test suite passes.
- The T3-2 extraction persistence and T3-3 chunk persistence invariants pass.
- T3-4a generation activation and T3-5 embedding planning integration tests pass.
- The T3-4a/T3-5 independent audit DB suite passes.
- Existing upload, files replacement, save, PDF snapshot and authorization
  route tests pass after the additive response fields and mocks were updated.
- No existing queue, extraction engine, embedding provider or Qdrant
  architecture was replaced.
- No schema or migration changed.

---

## 18. Known Limitations

1. **Real infrastructure not exercised.** A real S3/MinIO endpoint, live worker
   process, real Qdrant instance, Docling service, OCR/VLM backend and real
   embedding provider/model were not run in this mission. The database,
   lifecycle, handler, authorization, status, backfill and UI contracts were
   exercised with real PostgreSQL and injected storage/parser boundaries.
2. **Backfill trusts the canonical PaperFile row.** It requires S3 configuration
   and a PaperFile row, but it does not perform an S3 HEAD request per candidate.
   If the object was deleted out-of-band, the extraction handler fails closed,
   records a FAILED version and never marks it READY/current.
3. **No general HTTP rate limiter.** The approved decision records this
   limitation. Duplicate protection relies on BackgroundTask idempotency,
   active-task checks and deterministic conflict responses.
4. **Worker is optional in deployment.** If no worker is running, status remains
   QUEUED and the UI polls; this is an operational deployment concern, not a
   hidden success state.
5. **Backfill child-task attribution.** A backfill batch runs as SYSTEM, but the
   child `document.extract` tasks are USER-owned by the active OWNER/ADMIN
   selected at cron time. If that member loses membership before a child task
   runs, the child fails closed at execution time; a later batch with a live
   actor can retry it.
6. **Embedding status can lag.** Reconciliation is scheduled separately. This
   never changes `usable` or the extraction state.
7. **Legacy migration path.** The operator legacy migration tool was not
   rerouted through the lifecycle service. Its PaperFile rows remain discoverable
   by bounded backfill.
8. **UI localization.** New processing labels were added as English strings to
   both message catalogs to keep repository-facing content English-only. A
   dedicated Chinese localization pass was not part of this scope.
9. **No live browser E2E.** The UI component is covered with jsdom tests and the
   production build; a Playwright browser flow with a real worker and storage was
   not run.

---

## 19. Deferred Work

- **D-31** legacy `PaperFileExtract` retrieval bridge -> T3-7.
- **T3-7** retrieval v2 (canonical chunks, Qdrant search, RRF).
- **T3-8** Citation schema and resolver.
- **T4-4** Conversation migration.
- Vercel Blob Document Intelligence compatibility (separate storage mission).
- Real infrastructure verification (S3/MinIO, worker, Qdrant, Docling, OCR,
  embedding provider).

---

## 20. Final Verdict

`PASS`

T3-6 is implementation-complete for the approved S3/MinIO-only scope. The
canonical lifecycle is shared by all relevant PDF ingestion paths; version
allocation is idempotent and concurrency-safe; current selection is monotonic
and success-only; reprocessing is secure and idempotent; the status API is
read-only and tenant-safe; backfill is bounded and resumable; PRIVATE and
WORKSPACE authorization remain distinct; historical data is retained; the
minimal UI is integrated; and no schema or migration changed.

The implementation is ready for independent acceptance audit. The verification
boundaries in §18 are infrastructure/environment limitations, not unresolved
T3-6 code gaps.
