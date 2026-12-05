# T3-2 — Extraction Persistence and Active Pointers — Implementation Report

**Status:** **PASS — T3-2 implementation remediated and verified (2026-12-05).**
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-2-extraction-persistence` (created from updated `origin/main` at `e57e61a60c4b43c482fa20095553d8c8db6cc5d9`)
**Scope:** T3-2 only — `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `Document.currentVersionId`, `DocumentVersion.activeExtractionRunId`, the extraction state machine, tenancy constraints, terminal snapshot/provenance immutability, new-run retry semantics, database-enforced BackgroundTask correlation, success completeness, an additive migration, repository/state-machine code, database tests and observability wiring. No extraction engine, worker, Docling, chunking, embedding, Qdrant, retrieval, citation or UI work.

> **Remediation update (2026-12-05):** the independent audit (`T3-2-INDEPENDENT-AUDIT-REPORT.md`) found that the original T3-2 migration blocked page/block UPDATE but allowed INSERT/DELETE after success, did not freeze all run provenance, left FAILED → RUNNING retry unsafe, did not protect `currentVersionId` after a status change, and did not database-scope `backgroundTaskId`. Migration `20261205130000_t3_2_extraction_remediation`, repository guards, new-run retry semantics, completeness checks, runtime logging boundary and expanded PostgreSQL tests correct those findings. See `T3-2-REMEDIATION-REPORT.md` for the finding-by-finding map.

> **Decision basis:** D-22 (Workspace-owned document representations; `Paper` remains global identity), D-25 (normal retrieval uses the active version/run selected by explicit pointers, never `MAX(createdAt)`), D-26 (dependency-based retention), D-28 (reuse `BackgroundTask`; `ExtractionRun` is domain provenance, not a second queue), D-37/D-38 (Qdrant is directional but untouched by T3-2).

> **Prompt/architecture reconciliation — active extraction pointer location.** The task prompt listed `Document.activeExtractionRunId`. The authoritative documents (`PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.1/§5.4, `DATA_MODEL.md` §4.2, and the T3-1 report §7) place the extraction pointer on `DocumentVersion`, because a Document has many immutable versions and an extraction belongs to exactly one version. T3-2 therefore implements `Document.currentVersionId` **and** `DocumentVersion.activeExtractionRunId` (plus `DocumentVersion.extractor`). `Document`-level active extraction is resolved through both explicit pointers; there is no duplicated Document-level extraction pointer to drift out of sync. This is the smallest transactionally correct design and does not weaken the active-pointer guarantee.

---

## 1. Implementation summary

T3-2 establishes the persistence and lifecycle foundation for page-aware extraction:

1. Three Workspace-owned tables: `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`.
2. Two explicit active pointers: `Document.currentVersionId` and `DocumentVersion.activeExtractionRunId`.
3. A pure state machine in `packages/core` and a transactional repository in `packages/db`.
4. Database-enforced tenancy via composite foreign keys pinned to the same Workspace, Document and DocumentVersion.
5. Database-enforced lifecycle: status-transition trigger (FAILED terminal), terminal snapshot/provenance immutability, SUCCEEDED-only activation, READY-only current-version protection, success completeness and parent-run locking so page writes serialize with success.
6. Additive migrations with no drops, no retyping, no backfill and no automatic activation of historical records.
7. Canonical Observability v1 runtime boundary for lifecycle events (IDs, states, outcome only).
8. Real-PostgreSQL tests for persistence, state machine, retry, snapshot immutability, tenant isolation, current-version invariants, concurrency, rollback and observability.

T3-2 does **not** implement an extraction engine, a worker, Docling, chunking, embeddings, retrieval, citations, Qdrant or UI.

---

## 2. Prisma models and relations added

### Enums

| Enum | Values |
|---|---|
| `ExtractionRunStatus` | `QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED` |
| `BlockKind` | `PARAGRAPH`, `HEADING`, `TABLE`, `FIGURE`, `LIST`, `CODE` |

### `ExtractionRun`

One domain extraction attempt. The executable queue remains `BackgroundTask`.

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id` | Run identity. |
| `workspaceId` | `String` | Tenant owner. |
| `documentVersionId` | `String` | Owning immutable version. |
| `kind` | `String @default("extract")` | Domain step label; no engine logic here. |
| `status` | `ExtractionRunStatus @default(QUEUED)` | Domain lifecycle. |
| `backgroundTaskId` | `String?` | Optional correlation; composite FK `(workspaceId, backgroundTaskId) → BackgroundTask(workspaceId, id)` enforces same-Workspace linkage. NULL is valid. |
| `idempotencyKey` | `String?` | Optional domain idempotency key. |
| `engine`, `engineVersion`, `configHash` | `String?` | Provenance. |
| `error` | `String?` | Sanitized, bounded diagnostic. |
| `startedAt`, `finishedAt` | `DateTime?` | Domain timing. |
| `createdAt`, `updatedAt` | `DateTime` | |

Relations/constraints:

- `workspace → Workspace(id)` `ON DELETE CASCADE`.
- `documentVersion → DocumentVersion(workspaceId, id)` composite tenant FK, `ON DELETE CASCADE`.
- `pages ExtractedPage[]`, `blocks ExtractionBlock[]`.
- `activeForDocumentVersions DocumentVersion[]` (reverse of the pointer relation).
- `@@unique([workspaceId, id])`; `@@unique([workspaceId, documentVersionId, id])`; `@@unique([workspaceId, idempotencyKey])`.
- Indexes on `(workspaceId, documentVersionId, status)`, `(workspaceId, documentVersionId, createdAt)`, `(workspaceId, backgroundTaskId)`.

### `ExtractedPage`

Immutable page snapshot.

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id` | |
| `workspaceId` | `String` | Tenant owner. |
| `extractionRunId` | `String` | Composite tenant FK to the run. |
| `pageNumber` | `Int` | 1-based; CHECK `> 0`; unique per run. |
| `widthPt`, `heightPt` | `Float` | PDF points; CHECK `> 0`. |
| `rotation` | `Int @default(0)` | CHECK `IN (0, 90, 180, 270)`. |
| `text` | `String` | Verbatim snapshot; write-once. |
| `textSha256` | `String` | Drift detector; write-once. |
| `pageLabel` | `String?` | Display-only; may be corrected. |
| `createdAt` | `DateTime` | |

- `@@unique([workspaceId, id])`; `@@unique([workspaceId, extractionRunId, id])`; `@@unique([workspaceId, extractionRunId, pageNumber])`.

### `ExtractionBlock`

Immutable structural unit consumed by T3-3 chunking.

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id` | |
| `workspaceId` | `String` | Tenant owner. |
| `extractionRunId` | `String` | Composite tenant FK to the run. |
| `pageId` | `String` | Composite FK to the page in the same run. |
| `ord` | `Int` | Deterministic order; CHECK `>= 0`; unique per run. |
| `kind` | `BlockKind` | Structural kind. |
| `text` | `String` | Write-once. |
| `bbox` | `Json?` | Page-relative PDF-point rect. |
| `sectionPath` | `String?` | Display breadcrumb. |
| `charStart`, `charEnd` | `Int?` | Unicode code-point offsets; range CHECK. |
| `tableMeta` | `Json?` | Optional table metadata. |
| `createdAt` | `DateTime` | |

- `@@unique([workspaceId, id])`; `@@unique([workspaceId, extractionRunId, ord])`.
- Index on `(workspaceId, extractionRunId, pageId, ord)`.

### `Document` and `DocumentVersion` additions

| Model | Addition | Constraint |
|---|---|---|
| `Document` | `currentVersionId String?` | Composite FK `(workspaceId, id, currentVersionId) → DocumentVersion(workspaceId, documentId, id)`; READY-only trigger. |
| `DocumentVersion` | `activeExtractionRunId String?` | Composite FK `(workspaceId, id, activeExtractionRunId) → ExtractionRun(workspaceId, documentVersionId, id)`; SUCCEEDED-only trigger. |
| `DocumentVersion` | `extractor String?` | Denormalized active engine label for display only. |

`DocumentVersion.activeChunkSetId` is intentionally **not** added: `ChunkSet` does not exist until T3-3.

---

## 3. Active-pointer design

### Resolution order

```
Document.currentVersionId
  → DocumentVersion.activeExtractionRunId
    → ExtractionRun
```

Both pointers are nullable and explicit. `getActiveExtractionForDocument` resolves the two pointers; `getActiveExtractionRun` resolves the version pointer only. No read path orders by `createdAt`, version number or insertion order to choose an active run.

### Activation semantics

- `createExtractionRun` inserts `QUEUED` and never touches a pointer.
- `startExtractionRun` moves `QUEUED → RUNNING`; `failExtractionRun` moves `QUEUED/RUNNING → FAILED` terminal. Neither touches a pointer.
- `succeedExtractionRun` requires at least one persisted page, then marks the run `SUCCEEDED`; it still does not activate it.
- `createRetryExtractionRun` creates a new `QUEUED` run for a `FAILED` source; the source is never mutated.
- `activateExtractionRun` requires `SUCCEEDED` + at least one page, locks the `DocumentVersion` and run rows with `SELECT … FOR UPDATE`, then updates `activeExtractionRunId` and `extractor` in one transaction. Concurrent activations serialize; the last committed activation wins and the pointer always references a SUCCEEDED run of the same version.
- `activateDocumentVersion` requires a `READY` version, locks the `Document` and version rows, then updates `currentVersionId` atomically. A current version cannot later leave `READY`.
- A failed activation rolls back after the pointer update; the previous pointer and extractor remain unchanged. This is covered by a deterministic deferred-trigger PostgreSQL test.

### Previous active survives replacement

A successful replacement flips the pointer only at explicit activation. It never deletes old runs/pages/blocks. The previous active run remains valid while a new run is queued, running or failed, and stays active if the replacement fails.

---

## 4. State machine and invariants

### `ExtractionRun.status`

```
QUEUED ──> RUNNING ──> SUCCEEDED (terminal, activatable)
   │           └────> FAILED (terminal; retry creates a NEW run)
   └───────────────> FAILED
```

| Transition | Allowed | Meaning |
|---|---|---|
| `QUEUED → RUNNING` | Yes | Handler started. |
| `QUEUED → FAILED` | Yes | Pre-execution/operational failure. |
| `RUNNING → SUCCEEDED` | Yes | Domain result ready with ≥1 persisted page; not yet active. |
| `RUNNING → FAILED` | Yes | Extraction failed; previous active remains. |
| `FAILED → RUNNING` | No | TERMINAL. Retry creates a new run. |
| `QUEUED → SUCCEEDED` | No | Skips execution; rejected. |
| `FAILED → SUCCEEDED` | No | Failed run can never activate. |
| `SUCCEEDED → RUNNING/FAILED` | No | `SUCCEEDED` is terminal. |

Retry creates a new `ExtractionRun` (`createRetryExtractionRun`) with a new ID, `QUEUED` status and independent provenance/idempotency. The failed source keeps its status, error, timestamps, pages and blocks.

Invariants verified:

1. A newly created run is not active automatically.
2. A running extraction cannot become active.
3. A failed extraction can never become active.
4. The previous active extraction remains active while a new run is running.
5. The previous active extraction remains active if the new run fails.
6. Only an explicitly successful run can be activated.
7. Activation updates the active pointer atomically.
8. Activation verifies the same Workspace and DocumentVersion (FK + lock + explicit predicate).
9. Concurrent activation attempts produce one consistent pointer.
10. Historical runs, pages and blocks remain available; activation never deletes them.
11. A `SUCCEEDED` run has at least one page and cannot be mutated afterwards.
12. A retry is a new run; the failed attempt is immutable history.
13. A current `DocumentVersion` cannot leave `READY` while referenced.

The state machine is enforced twice: in `packages/core/src/extraction-lifecycle.ts` and by a PostgreSQL trigger. Activation eligibility is also enforced by a database trigger, so a caller bypassing the repository cannot activate a non-SUCCEEDED run.

---

## 5. Tenant-isolation guarantees

Workspace ownership is structural, not merely application-level:

1. `ExtractionRun(workspaceId, documentVersionId) → DocumentVersion(workspaceId, id)`: a run from Workspace A cannot attach to a version in Workspace B.
2. `ExtractedPage(workspaceId, extractionRunId) → ExtractionRun(workspaceId, id)`: a page cannot belong to another Workspace's run.
3. `ExtractionBlock(workspaceId, extractionRunId, pageId) → ExtractedPage(workspaceId, extractionRunId, id)`: a block's page must belong to the same Workspace **and** run.
4. `DocumentVersion(workspaceId, id, activeExtractionRunId) → ExtractionRun(workspaceId, documentVersionId, id)`: a pointer cannot reference a run from another Workspace, another Document or another version.
5. `Document(workspaceId, id, currentVersionId) → DocumentVersion(workspaceId, documentId, id)`: a current-version pointer cannot reference another Workspace's Document or a sibling Document's version.
6. Repository reads always filter by `workspaceId`; foreign ids return not-found/empty, never another tenant's row.
7. Negative database tests confirm that forged cross-Workspace and cross-run inserts/updates are rejected by PostgreSQL, not only by application code.

---

## 6. Migration details

**Migrations:**

1. `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql` — original T3-2 tables/pointers.
2. `packages/db/prisma/migrations/20261205130000_t3_2_extraction_remediation/migration.sql` — remediation invariants.
3. `packages/db/prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql` — final `startedAt` write-once correction.

- Additive only: two enums, three tables, two nullable pointer columns, one nullable `extractor` column, indexes and foreign keys; the remediation adds a BackgroundTask composite unique/FK and replaces/adds trigger functions.
- No table/column dropped, renamed or retyped; no existing row updated or assigned to a Workspace; no historical run activated.
- Adds CHECK constraints for page number, page dimensions, rotation, block order and character range.
- Adds triggers for:
  - a new run must start `QUEUED` with no operational timestamps/error;
  - immutable `ExtractionRun` identity/provenance and valid status transitions; terminal states are fully frozen;
  - `SUCCEEDED` requires at least one persisted page;
  - `activeExtractionRunId` must reference a SUCCEEDED run of the same version;
  - `currentVersionId` must reference a READY version of the same Document; a current version cannot leave READY;
  - pages/blocks are INSERT/UPDATE/DELETE-mutable only while the parent run is `RUNNING`; the parent row is locked so writes serialize with success;
  - direct deletion of completed runs is rejected, while explicit Document/Workspace lifecycle cascades remain possible.
- Completed snapshots are immutable; failed snapshots remain historical. No DELETE path is exposed by the repository.
- No `ExtractionJob`, vector column, extension or Qdrant object.

Preflight: the remediation migration aborts rather than rewriting an existing cross-Workspace `backgroundTaskId`, an incomplete `SUCCEEDED` run, inconsistent run lifecycle metadata, a non-READY current version, or a non-SUCCEEDED active run.

Verified:

1. **Fresh disposable database:** all 58 migrations applied; `prisma migrate status` reports “Database schema is up to date”.
2. **Upgrade preservation:** a pre-T3-2 database with existing `Document`, `DocumentVersion` and `PaperFile` rows received both T3-2 migrations. Counts were unchanged (`1|1|1`), the three new tables were empty, and both pointers remained `NULL` (no unsafe activation).
3. **Schema drift:** `prisma migrate diff --from-url <fresh DB> --to-schema-datamodel prisma/schema.prisma --exit-code` → **No difference detected.**

---

## 7. BackgroundTask integration

- `BackgroundTask` remains the **only** queue and execution record. T3-2 adds no worker, scheduler, `ExtractionJob` table or task framework.
- `ExtractionRun.backgroundTaskId` is an optional correlation field. A composite FK `(workspaceId, backgroundTaskId) → BackgroundTask(workspaceId, id)` enforces same-Workspace linkage; NULL remains valid. The repository also checks before linking.
- `ExtractionRun.idempotencyKey` provides domain idempotency (`@@unique([workspaceId, idempotencyKey])`); a duplicate create returns the existing run if it targets the same version and rejects a conflicting target. A retry is a new run with a new key; reusing the failed run's key is rejected.
- No task-type or payload change was required. `document.extract` remains a future T3-4 handler; this task only stores the domain record it will update.

---

## 8. Observability and logging

- Added canonical event identifiers to `apps/web/lib/logging/types.ts`: `EXTRACTION_RUN_CREATED`, `EXTRACTION_ACTIVATED`, `DOCUMENT_VERSION_ACTIVATED` (plus the existing `EXTRACTION_STARTED`, `EXTRACTION_COMPLETED`, `EXTRACTION_FAILED`).
- Added `apps/web/lib/documents/extraction-observer.ts`, an adapter from the persistence lifecycle event to `createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" })`, and `apps/web/lib/documents/extraction-runtime.ts`, the runtime boundary that binds lifecycle writes to that observer. T3-4 will call this boundary from the worker; no worker is introduced here.
- Logged context: workspace id, document id, document version id, extraction run id, previous/new status, previous/new active pointer, action and outcome. Correlation ids are supplied by the existing AsyncLocalStorage logging context when the caller is inside a request/job scope.
- The runtime boundary is covered by a real-PostgreSQL test that emits CREATED/STARTED/COMPLETED/ACTIVATED/DOCUMENT_VERSION_ACTIVATED and asserts page text is never logged.
- **Never logged:** extracted text, page contents, document bytes, credentials, provider payloads or raw error bodies. Failed runs log an error code, not the stored diagnostic.
- Verified by `apps/web/lib/documents/extraction-observer.test.ts` using the canonical test sink.

Operators can inspect the same canonical JSONL/stdout stream as the rest of the project; there is no second logging system.

---

## 9. Test and verification report

### T3-2-specific tests added (75)

| Suite | Tests | Coverage |
|---|---|---|
| `packages/core/tests/extraction-lifecycle.test.ts` | 9 | Status vocabulary, valid/invalid transitions (FAILED terminal), activation eligibility, error sanitization. |
| `packages/db/tests/extraction-persistence.db.test.ts` | 33 | Persistence, snapshot INSERT/UPDATE/DELETE immutability, run provenance, retry-as-new-run, completeness, current-version invariant, tenant isolation, BackgroundTask FK, concurrency, post-update rollback. |
| `packages/db/tests/extraction-started-at.db.test.ts` | 11 | Real PostgreSQL `startedAt` write-once tests: initialization, success/failure preservation, forged/cleared rejection, pre-execution failure, terminal immutability, migration preflight. |
| `packages/db/tests/extraction-persistence-migration.test.ts` | 17 | Static guards for the original, remediation and startedAt migrations: tables/pointers/FKs, triggers, preflights, additivity, no second queue/vector subsystem. |
| `apps/web/lib/documents/extraction-observer.test.ts` | 4 | Canonical lifecycle log events, pointer metadata, failure level, no raw payload. |
| `apps/web/lib/documents/extraction-runtime.db.test.ts` | 1 | Real runtime boundary emits CREATED/STARTED/COMPLETED/ACTIVATED/DOCUMENT_VERSION_ACTIVATED and never logs page text. |

### Standard suite (no database required)

| Package | Result |
|---|---|
| `@paper-viewer/core` | **125 passed**, 0 skipped (15 files) |
| `@paper-viewer/storage` | **2 passed**, 0 skipped (2 files) |
| `@paper-viewer/db` | **80 passed, 163 skipped** (13 passed / 12 skipped files) |
| `@paper-viewer/web` | **1131 passed, 231 skipped** (136 passed / 28 skipped files) |
| **Total** | **1338 passed, 394 skipped** |

Skipped tests are the existing DB-gated suites that require explicit database URLs; they ran in the gated runs below.

### DB-gated suite (isolated disposable PostgreSQL)

| Suite | Result |
|---|---|
| `packages/db` all tests (migrations + DB invariants) | **243 passed, 0 skipped** (25 files) |
| `apps/web` all tests (unit + DB-gated) | **1362 passed, 0 skipped** (164 files) |

The DB-gated runs include the existing BackgroundTask/worker tests, T3-1 tenancy tests and all prior workspace-isolation suites. They remain green.

### Acceptance-gate checks

| Check | Result |
|---|---|
| `prisma validate` | **Valid** |
| `prisma generate` | **Generated** |
| `pnpm -r lint` | **Passed** (core, storage, db, web) |
| Standard tests | **1338 passed, 394 skipped** |
| DB-gated `packages/db` | **243 passed, 0 skipped** |
| DB-gated `apps/web` | **1362 passed, 0 skipped** |
| Migration on fresh disposable DB | **Applied (58 migrations)** |
| `prisma migrate status` | **Database schema is up to date** |
| Schema drift check | **No difference detected** |
| Upgrade preservation rehearsal | **Valid records/pointers preserved; invalid preflight aborts without rewrite; Prisma failed row documented** |
| Production build | **Passed** (`next build`) |
| Existing BackgroundTask tests | **Green** |
| Workspace isolation regressions | **None observed** |

---

## 10. Files changed

**Schema / migration**
- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql`
- `packages/db/prisma/migrations/20261205130000_t3_2_extraction_remediation/migration.sql`
- `packages/db/prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql`

**Repository / state machine**
- `packages/core/src/extraction-lifecycle.ts`
- `packages/core/package.json`
- `packages/db/src/extraction.ts`
- `packages/db/package.json`

**Tests**
- `packages/core/tests/extraction-lifecycle.test.ts`
- `packages/db/tests/extraction-persistence.db.test.ts`
- `packages/db/tests/extraction-started-at.db.test.ts`
- `packages/db/tests/extraction-persistence-migration.test.ts`
- `packages/db/tests/document-tenancy-migration.test.ts` (regex updated for the named `DocumentVersions` relation)
- `apps/web/lib/documents/extraction-observer.test.ts`
- `apps/web/lib/documents/extraction-runtime.db.test.ts`

**Observability**
- `apps/web/lib/documents/extraction-observer.ts`
- `apps/web/lib/documents/extraction-runtime.ts`
- `apps/web/lib/logging/types.ts`
- `docs/architecture/CENTRALIZED-LOGGING-AND-OBSERVABILITY.md` (extraction lifecycle event catalog)

**CI**
- `.github/workflows/ci.yml` (`T3_2_TEST_DATABASE_URL` added to the DB-gated variables)

**Documentation**
- `docs/architecture/T3-2-IMPLEMENTATION-REPORT.md` (this report)
- `docs/architecture/T3-2-REMEDIATION-REPORT.md`
- `docs/architecture/T3-2-FINAL-REMEDIATION-REPORT.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md`
- `docs/architecture/QDRANT_ALIGNMENT.md`

---

## 11. Deferred work and known limitations

Deliberately **not** implemented (later tasks):

- Extraction engine, page-text parser, Docling sidecar, OCR, PDF extraction (T3-4a/T3-4b).
- `ChunkSet`, `DocumentChunk`, `activeChunkSetId` and the chunker (T3-3).
- Embeddings, vector metadata, Qdrant, dense/BM25/hybrid retrieval, RAG (T3-5/T3-5a/T3-7; D-38 still open).
- Citation schema/resolver (T3-8) and citation UI (T4-2/T4-5).
- Upload/reprocess/status endpoints and lazy backfill (T3-6).
- Any UI, route, worker handler or task-type addition.
- Retention/pruning implementation (D-26 policy; T3-2 rejects direct deletion of completed runs and only permits explicit parent lifecycle cascades until an approved retention operation exists).
- `DocumentVersion` status-transition service (`PENDING → PROCESSING → READY → FAILED`). T3-2 protects the current-version READY invariant and rejects a referenced current version leaving READY; T3-4 will drive normal status transitions.

Known limitations:

- `activeChunkSetId` does not exist until `ChunkSet` is modelled in T3-3.
- The extraction pointer is on `DocumentVersion`, not `Document` (see the reconciliation note above). There is no duplicate Document-level pointer.
- `backgroundTaskId` is a correlation field with a same-Workspace composite FK; T3-2 does not enqueue or execute a task.
- The READY gate means T3-2 tests set version status explicitly; production status transitions belong to T3-4.
- Immutable snapshot/provenance triggers protect terminal records. Direct deletion of completed runs is blocked; explicit Document/Workspace lifecycle cascades remain possible. T3-2 does not implement a separate retention operation.

---

## 12. Git and working-tree state

| Check | Result |
|---|---|
| Base | local `main` fast-forwarded to `origin/main` = `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` (merge of PR #2) |
| Branch | `feat/t3-2-extraction-persistence` |
| Merged into `main` | **No** |
| Pushed | **No** |
| Commit created | **No** (implementation/tests/docs complete and reviewed before commit) |
| Pre-existing work discarded/reset/stashed | **No** |

The branch contains only the T3-2 changes listed above; no unrelated user work was overwritten.

---

## 13. T3-2 acceptance checklist

- [x] `ExtractionRun`, `ExtractedPage`, `ExtractionBlock` implemented and Workspace-owned.
- [x] `Document.currentVersionId` implemented as an explicit version pointer.
- [x] `DocumentVersion.activeExtractionRunId` implemented as the explicit extraction pointer (authoritative location; prompt discrepancy documented).
- [x] No `MAX(createdAt)`/latest-insert/version-order active selection.
- [x] Composite tenant FKs make cross-Workspace and cross-Document attachment impossible.
- [x] New run is not active automatically.
- [x] Running run cannot activate.
- [x] Failed run cannot activate.
- [x] Previous active run remains while a new run is queued/running.
- [x] Previous active run remains if the replacement fails.
- [x] Only an explicitly successful run can be activated.
- [x] Activation updates the pointer atomically in a transaction.
- [x] Activation verifies same Workspace and DocumentVersion.
- [x] Concurrent activations produce one consistent pointer.
- [x] `SUCCEEDED` requires at least one persisted page.
- [x] Successful/failed page and block snapshots reject INSERT/UPDATE/DELETE.
- [x] Completed run provenance is immutable; direct completed-run deletion is rejected.
- [x] Retry creates a new `ExtractionRun`; the failed attempt remains terminal/immutable.
- [x] Current `DocumentVersion` cannot leave `READY` while referenced.
- [x] `backgroundTaskId` is database-enforced to the same Workspace.
- [x] Activation rollback is tested after the pointer update with deterministic failure injection.
- [x] Historical runs/pages/blocks are retained (no replacement deletes).
- [x] `BackgroundTask` reused; no second queue or scheduler introduced.
- [x] Additive migrations preserve existing records; no destructive rewrite; invalid existing data aborts preflight.
- [x] No unsafe activation of historical records.
- [x] Persistence, state-machine, retry, immutability, tenant-isolation, current-version, concurrency, atomicity and rollback tests added.
- [x] Real PostgreSQL used for database-constraint/transaction guarantees.
- [x] Canonical observability runtime boundary used; no second logging system; no sensitive payloads logged.
- [x] Data-model, state-machine/lifecycle, migration, test/verification docs and roadmap status updated.
- [x] Prisma validate/generate, lint, standard tests, DB-gated tests, fresh/upgrade migrations, status/drift and production build pass.
- [x] T3-3/T3-4 and all out-of-scope extraction-engine work not started.
