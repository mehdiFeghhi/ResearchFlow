# T3-3 — Chunker Core and Chunk Persistence — Implementation Report

**Status:** **IMPLEMENTED AND VERIFIED (local).** Not independently audited. Independent acceptance requires a separate read-only audit.

**Date:** 2026-12-06
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Base:** `ac24188764fbfebff756b571da1d9b8b14d8aab1` (`origin/main`, T3-2 merge)
**Git state:** uncommitted working-tree changes; no commit, push, PR or merge was performed.

---

## 1. Why T3-3 is the correct next task

The authoritative roadmap and Phase 3 plan are unambiguous:

- `DEVELOPMENT_ROADMAP.md` status (after T3-2): “T3-1 … and T3-2 … are implemented … **T3-3 (chunker core + chunk persistence) is next.**”
- `IMPLEMENTATION_PLAN.md` target sequence: `T3-2 extraction persistence → T3-3 chunker core + ChunkSet/DocumentChunk → T3-4a …`
- `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10.2 defines T3-3 as **Chunker core + chunk persistence**, depending on **T3-1 and T3-2**, with schema `ChunkSet`, `DocumentChunk`, `searchVector`, a pure chunker in `packages/core` and a rebuild service. Its acceptance criteria are determinism, page preservation, table atomicity, overlap, surrogate/CJK offsets, chunkKey stability and immutability. Non-goals: embeddings and retrieval.
- T3-2’s report explicitly defers `ChunkSet`, `DocumentChunk`, `activeChunkSetId` and the chunker to T3-3.

No ambiguity required a stop.

---

## 2. Scope

### In scope (implemented)

- Pure, Prisma-free, page-preserving chunker in `packages/core`.
- Workspace-owned `ChunkSet` and `DocumentChunk` tables.
- `DocumentVersion.activeChunkSetId` explicit pointer.
- Additive migration with composite tenant FKs, CHECK constraints, lifecycle/immutability triggers, derived GIN-indexed `searchVector`.
- Atomic rebuild service, explicit activation, tenant-scoped reads.
- Canonical observability events and runtime adapter.
- Unit, static-migration, real-PostgreSQL, concurrency, rollback, tenant-isolation and runtime-logging tests.
- Documentation updates and this report.

### Explicitly out of scope (not implemented)

- Embedding generation/persistence, vector columns, pgvector, Qdrant collections/indexes.
- Retrieval, BM25/dense search, RRF, citations, RAG.
- Workers, task handlers, Docling/OCR, upload/reprocess/status endpoints.
- A second queue. `BackgroundTask` remains the only executable queue.
- UI changes, retention/pruning policy.
- Chunking a page-spanning block: T3-2 blocks are single-page, so T3-3 chunks never cross a page.

---

## 3. Architecture and design decisions

### 3.1 Data model and ownership

- `ChunkSet` belongs to exactly one `(workspaceId, documentVersionId)` and one `SUCCEEDED` `ExtractionRun` of that same version.
- `DocumentChunk` belongs to a `ChunkSet`; its `(workspaceId, chunkSetId, documentVersionId, extractionRunId)` composite FK proves the set, version and run all agree.
- `DocumentChunk.pageId` is a composite FK to `ExtractedPage(workspaceId, extractionRunId, id)`, proving the page belongs to the same run.
- `DocumentVersion.activeChunkSetId` is the only active-generation selector. It is nullable and never inferred from `createdAt`, `ord` or insertion order.
- `DocumentChunk.id` is the canonical citation identity; `chunkKey` is a deterministic reproducibility helper only.

### 3.2 Tenant isolation

- Every chunk table carries `workspaceId NOT NULL`.
- Composite FKs use `(workspaceId, …)` for `DocumentVersion`, `ExtractionRun`, `ChunkSet` and `ExtractedPage`.
- Service reads always filter by `workspaceId`; a foreign id behaves as not found.
- Cross-Workspace direct inserts are rejected by the composite FKs (tested).

### 3.3 Lifecycle

`ChunkSet.status`:

```
BUILDING ──> READY
       └──> FAILED
```

- A new set must start `BUILDING` with no `error`/`finishedAt`.
- `READY` requires `finishedAt` and at least one `DocumentChunk`.
- `FAILED` requires `finishedAt`; the error is sanitized and bounded.
- `READY`/`FAILED` are terminal and immutable.
- Direct deletion of a completed set is rejected; parent lifecycle cascades remain possible (D-26).

`DocumentChunk`:

- INSERT/DELETE allowed only while the parent set is `BUILDING`; the parent row is locked `FOR UPDATE`.
- UPDATE is rejected unconditionally (write-once).
- This serializes chunk writes against the `BUILDING → READY` transition.

`DocumentVersion.activeChunkSetId`:

- Must reference a `READY` set of the same Workspace/version.
- Must be built from the version’s currently active `ExtractionRun`.
- Moving `activeExtractionRunId` away while a chunk set is active is rejected, and vice versa.

### 3.4 Transactions and concurrency

- `buildChunkSetFromExtractionRun` computes chunks outside the write transaction (immutable source), then creates the set, inserts all chunks and marks it `READY` in one transaction. Any failure rolls back completely; no partial set/chunk rows remain (tested).
- Identical concurrent rebuilds use `pg_advisory_xact_lock(hashtextextended(...))` keyed by `(workspace, version, run, chunkerVersion, configHash)` and reuse an existing `READY` generation. The test observes exactly one `READY` generation and one `reused` result.
- `activateChunkSet` locks the `DocumentVersion` and `ChunkSet` rows `FOR UPDATE`; concurrent activations serialize to one consistent pointer (tested).
- Chunk writes lock the parent set, so they serialize with the `READY` transition.
- Activation rollback is exercised by the trigger/service design; the pointer and extractor-like metadata are updated in one transaction.

### 3.5 Idempotency and retry

- Re-running the same `(run, chunkerVersion, configHash)` reuses the existing `READY` set.
- A different chunker version or config creates a new immutable generation; old sets/chunks are retained.
- A `FAILED` set is never reopened; a retry creates a new generation.
- The service never mutates a failed set or its chunks.

### 3.6 Migration safety

- One additive migration: `20261206120000_t3_3_chunk_persistence`.
- No `DROP TABLE`, `DROP COLUMN`, data rewrite, backfill or destructive operation.
- Fresh database: 59 migrations applied, 0 failed.
- Upgrade from the pre-T3-3 state (58 migrations): T3-3 applied as the 59th, 0 failed.
- `prisma migrate diff` reports **no difference** after both fresh and upgrade paths.
- GIN index present: `CREATE INDEX "DocumentChunk_searchVector_idx" ON public."DocumentChunk" USING gin ("searchVector")`.

### 3.7 Search vector

- `searchVector` is a nullable `tsvector` populated by a `BEFORE INSERT OR UPDATE OF text` trigger using `to_tsvector('simple', text)`.
- `simple` is deliberate because the product stores English and Simplified Chinese; a language-specific stemmer would be wrong.
- T3-3 does not query the column. T3-7 must use the same configuration for lexical retrieval.

### 3.8 Application/observability integration

- `apps/web/lib/documents/chunking-observer.ts` maps `CREATED`/`READY`/`FAILED`/`ACTIVATED` to canonical events.
- `apps/web/lib/documents/chunking-runtime.ts` binds the repository to the Observability v1 logger; no worker or route is introduced.
- Events contain identifiers, states and chunk counts only. Chunk text, page text and raw errors are never logged (tested).

---

## 4. Files added or changed

### Database

- `packages/db/prisma/migrations/20261206120000_t3_3_chunk_persistence/migration.sql`
- `packages/db/prisma/schema.prisma`
- `packages/db/src/chunking.ts`
- `packages/db/tests/chunk-persistence-migration.test.ts`
- `packages/db/tests/chunk-persistence.db.test.ts`
- `packages/db/package.json`

### Core chunker

- `packages/core/src/chunking.ts`
- `packages/core/tests/chunking.test.ts`
- `packages/core/package.json`

### Web observability/runtime

- `apps/web/lib/documents/chunking-observer.ts`
- `apps/web/lib/documents/chunking-observer.test.ts`
- `apps/web/lib/documents/chunking-runtime.ts`
- `apps/web/lib/documents/chunking-runtime.db.test.ts`
- `apps/web/lib/logging/types.ts`
- `apps/web/package.json`

### CI and documentation

- `.github/workflows/ci.yml` (`T3_3_TEST_DATABASE_URL`)
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md`
- `docs/architecture/QDRANT_ALIGNMENT.md`
- `docs/architecture/CENTRALIZED-LOGGING-AND-OBSERVABILITY.md`
- `docs/architecture/T3-3-IMPLEMENTATION-REPORT.md` (this report)

No unrelated refactor, frontend redesign, embedding/Qdrant code, worker, route or queue was added.

---

## 5. Verification executed

All commands were run locally on 2026-12-06 against the working tree above.

### 5.1 Static checks and unit tests

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | **16 files / 135 tests passed** |
| `pnpm --filter @paper-viewer/db test` | **90 passed, 173 skipped** (DB tests skipped without env, by design) |
| `pnpm --filter @paper-viewer/web exec vitest run lib/documents/chunking-observer.test.ts` | **3 passed** |
| `pnpm -r lint` | **all 4 workspace projects passed** (`tsc --noEmit`) |
| `prisma validate` | **schema valid** |
| `prisma generate` | **client generated** |

### 5.2 Real-PostgreSQL DB-gated suite

Command (all `*_TEST_DATABASE_URL` variables pointed at a disposable DB; `P3_T01_UPGRADE_DATABASE_URL` at a second disposable DB):

```
pnpm --filter @paper-viewer/db exec vitest run --maxWorkers=1 --no-file-parallelism
```

Result: **27 files passed, 264 tests passed, 0 failed, 0 skipped.**

This includes T3-3’s 11 tests plus T3-1, T3-2 (including `startedAt`), P2/P3/P4/P5 and migration regression suites.

### 5.3 Full web suite (DB-gated)

```
pnpm --filter @paper-viewer/web exec vitest run --maxWorkers=1 --no-file-parallelism
```

Result: **164 files passed, 2 skipped; 1,335 tests passed, 31 skipped, 0 failed.**

Targeted T3-3 runtime test: **1 passed**.

### 5.4 Migration paths

| Check | Result |
|---|---|
| Fresh DB, all migrations | **59 applied, 0 failed** |
| Upgrade DB, pre-T3-3 (58 migrations) then T3-3 | **58 → 59, 0 failed** |
| `prisma migrate diff` after fresh | **No difference detected** |
| `prisma migrate diff` after upgrade | **No difference detected** |
| GIN index | Present on `DocumentChunk.searchVector` |

### 5.5 Production build

`pnpm build` (all workspace builds, including Next.js production build): **success** (`apps/web build: Done`).

### 5.6 Diff hygiene

- `git diff --check`: clean.
- No secrets, credentials, database dumps, generated build output or temporary artifacts in the change set.
- `.next/`, test databases and `/tmp` artifacts are not tracked.

---

## 6. Implemented and verified

- Pure deterministic chunker with page preservation, token windows, overlap, sentence-boundary snapping, heading attachment, table atomicity/row splitting, code-point offsets and stable `chunkKey`.
- `ChunkSet`/`DocumentChunk` schema, composite tenant FKs, CHECK constraints, lifecycle and immutability triggers.
- Derived GIN-indexed `searchVector` with `'simple'` configuration.
- Atomic rebuild service and explicit activation.
- Concurrent identical builds and concurrent activations.
- Tenant isolation and cross-Workspace rejection.
- Transaction rollback leaves no partial chunks.
- Canonical events without document/chunk text.
- Fresh and upgrade migrations, drift check and production build.

## 7. Implemented but not fully verified / not independently accepted

- **Independent audit:** not performed. This report is implementation evidence, not acceptance.
- **Production worker integration:** out of scope (T3-4a).
- **Docling/structured table serialization:** out of scope (T3-4b); T3-3 consumes whatever `ExtractionBlock` text T3-4 writes.
- **Retrieval quality:** out of scope (T3-7); `searchVector` is populated but not queried.
- **UI/status surfaces:** out of scope (T3-6).
- **Retention/pruning:** out of scope (D-26 policy).

## 8. Known limitations and remaining risks

1. **Token estimator is a heuristic.** ASCII words count as one token; CJK/astral code points count individually. `tokenCount` is for budgeting, not billing or model-exact context accounting.
2. **`simple` text search is language-neutral, not linguistic.** It does not stem English or segment Chinese. T3-7 must choose and document the query configuration; changing it later requires a reindex (additive rebuild possible).
3. **Single-page blocks only.** T3-2 `ExtractionBlock` belongs to one page; T3-3 therefore emits `endPage = pageNumber`. A future multi-page block model would need an explicit chunker extension.
4. **Overlap may start mid-sentence.** Window ends snap to sentence boundaries; overlap starts are token-based. This is intentional for deterministic windows.
5. **Table header detection is line-based.** The chunker repeats the first non-empty line as a header for oversized tables. Rich table semantics belong to T3-4b/T3-8.
6. **`bbox` is a union of known block boxes.** Null boxes are ignored; if none exist, `bbox` is null. Citation rectangles must still be re-derived at render time (D-23).
7. **Idempotency is service-level.** A `READY` generation is reused under an advisory lock; there is no partial unique index for identical configs, because `FAILED`/`BUILDING` retries must remain possible. Concurrent identical rebuilds are tested.
8. **Long-document memory.** The chunker materializes per-page token streams. This is bounded by page size in T3-3; T3-4a should stream or bound very large pages.
9. **No automatic retention.** Completed sets/chunks are protected from direct deletion; storage growth is governed by D-26, not T3-3.

## 9. Git and delivery state

- Working tree contains the T3-3 changes; nothing was committed, pushed, opened as a PR, or merged.
- `main` remains at `ac24188764fbfebff756b571da1d9b8b14d8aab1`.
- The next release step is an independent audit, then explicit authorization to commit/push.

## 10. Recommended next action

1. Run an independent read-only acceptance audit of this change set and report.
2. After acceptance, create one isolated T3-3 release commit and push it for CI.
3. Do **not** start T3-4a until T3-3 is accepted; T3-4a (page-aware worker) is the next roadmap task after T3-3.
