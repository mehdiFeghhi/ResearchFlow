# T3-3 — Targeted Remediation Report

**Status:** **REMEDIATED AND VERIFIED (local).** Not independently re-audited.
**Date:** 2026-12-06
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Base:** `ac24188764fbfebff756b571da1d9b8b14d8aab1` (`origin/main`, T3-2 merge)
**Scope:** P1-01 (table atomicity after heading attachment), P2-01 (oversized-table source offsets), P3-01/P3-02 hardening, idempotency versioning.
**Git state:** all work remains uncommitted and unpushed. No commit, push, PR or merge was performed.

---

## 1. Inputs and constraints

The remediation was driven by the blocking findings in
`docs/architecture/T3-3-INDEPENDENT-ACCEPTANCE-AUDIT.md`. That report was **not modified**.

The working tree already contained the complete T3-3 implementation and other uncommitted changes. Those changes were inspected first and preserved. This remediation only touched:

- `packages/core/src/chunking.ts`
- `packages/core/tests/chunking.test.ts`
- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261206120000_t3_3_chunk_persistence/migration.sql`
- `packages/db/tests/chunk-persistence-migration.test.ts`
- `packages/db/tests/chunk-persistence.db.test.ts`
- `docs/architecture/DATA_MODEL.md`
- this report

No embeddings, Qdrant, retrieval, RAG, entity extraction, worker, route or UI behavior was added. The public chunker API is unchanged.

---

## 2. P1-01 — heading attachment broke table atomicity

### Root cause

The packing loop computed the table-safe window end first, then attached a trailing
heading by incrementing the end by one token. If a heading sat immediately before a
table at the target boundary, the table adjustment moved the end to the table start,
and the following heading loop moved it one token **into** the table again.

With `overlapTokens: 0`, the next window then started inside the table; the overlap
adjustment jumped to the table end and silently skipped the remaining rows. This
reproduced the audit case `H` + `T1\nT2\nT3` with `targetTokens: 3`.

### Implementation

Added `adjustEndForHeadings` and run it after `adjustEndForAtomicTables`:

- If a trailing heading run has non-heading content before it, the whole heading run
  moves to the next window instead of extending into the following content.
- If the window consists only of a heading run, the end extends over the following
  content. When that content is an atomic table, the end extends to the **table range
  end**, not one token.
- Overlap start handling remains `adjustOverlapStart`, which never starts a window
  inside an atomic table range.
- Oversized tables are still split by row with header repetition by
  `expandAtomicBlocks`/`splitOversizedTable`; the policy is unchanged.

Result for the audit reproduction: the output is one chunk containing
`H\nT1\nT2\nT3`; `T2` and `T3` are no longer lost. The chunk may exceed the numeric
target by the heading length because the table itself is atomic. This is the same
bounded overshoot the chunker already used for headings and is documented below.

### Regression coverage

`packages/core/tests/chunking.test.ts` now contains 17 tests (7 new). New cases:

1. Heading immediately before a table at the target boundary, `overlapTokens: 0`
   (audit reproduction).
2. Same interaction with `overlapTokens: 64` using a 69-token prefix and
   `targetTokens: 70`.
3. Heading attachment interacting with an oversized table split into pieces.
4. Tables at the beginning and end of a chunk window.
5. Multiple adjacent tables and headings.
6. Source-row coverage: every original table row appears in some chunk.
7. No boundary falls inside a fitting table; oversized pieces repeat the header with
   a contiguous body run.

`packages/db/tests/chunk-persistence.db.test.ts` also builds the audit reproduction
through `buildChunkSetFromExtractionRun` and asserts that persisted chunk text contains
`T1`, `T2` and `T3`.

---

## 3. P2-01 — repeated table headers produced false offsets

### Root cause

`splitOversizedTable` prepends the header to table pieces, but the piece offset started
at the first body row. `buildStreamTokens` then treated every token in that synthetic
text as if it began at the body-row offset. As a result:

- the repeated header received a body-row offset;
- later body rows were shifted;
- `charEnd` could exceed the original table `charEnd`;
- the stored range did not delimit the chunk text.

### Implementation and safe representation

Offsets now distinguish contiguous source text from synthetic text:

- A piece whose body starts at the first body row is a contiguous source slice from
  the header through the last row. Its `charStart` is the **header** offset, not the
  first body-row offset.
- Any later piece that repeats the header synthetically is marked with
  `charStart = null` and `charEnd = null`.
- A hard-split oversized row that is prefixed with a repeated header is also stored
  with `null` offsets.
- `buildStreamTokens` continues to derive page offsets from `block.charStart`, so a
  `null` block range propagates to a `null` chunk range instead of inventing a span.

This is the documented safe representation for the current data model. `DocumentChunk`
has only one `charStart`/`charEnd` pair and no header-reference column, so it cannot
truthfully represent a chunk containing both a repeated header and a non-contiguous
body range. `null` means “no exact contiguous source span”; page identity and `bbox`
remain available for citation anchoring. Downstream citation/highlighting code must
respect `null` offsets rather than treating them as zero-length spans.

For the audit input `H\nA\nB\nC` with `charStart=100`, `targetTokens=3`,
`overlapTokens=0`, the result is:

- first chunk: `H\nA\nB`, `charStart=100`, `charEnd=105` (exact source slice);
- second chunk: `H\nC` (repeated header), `charStart=null`, `charEnd=null`;
- every row `A`, `B`, `C` is represented;
- no offset points outside the original table range `[100, 107)`.

### Regression coverage

The new core test verifies for every chunk that any non-null range:

- lies inside the original table range;
- is not shifted by a repeated header;
- slices the source page snapshot exactly to the chunk text.

Repeated-header chunks are explicitly asserted to use `null` offsets. The test also
asserts that all original rows remain represented and that the first chunk begins at
the header offset `100`, not at the body offset `102`.

---

## 4. P3 hardening

### P3-01 — `pageNumber`/`endPage` pinned to the page row

- `ExtractedPage` now has a composite unique key
  `(workspaceId, extractionRunId, id, pageNumber)`.
- `DocumentChunk.pageId` now uses the composite FK
  `(workspaceId, extractionRunId, pageId, pageNumber) →
   ExtractedPage(workspaceId, extractionRunId, id, pageNumber)`.
- The `DocumentChunk_page_range` CHECK is now `endPage = pageNumber`, matching the
  current single-page block model.

A direct insert with a page id from page 1 but `pageNumber=99` is rejected by the FK.
A direct insert with `pageNumber=1, endPage=2` is rejected by the CHECK. A consistent
insert still succeeds.

### P3-02 — terminal `ChunkSet.updatedAt`

The terminal-state guard now rejects any change to `updatedAt` once a set is `READY`
or `FAILED`, in addition to status/error/`finishedAt`. A direct SQL update of a READY
set’s `updatedAt` to 1970 is rejected with `ChunkSet terminal state is immutable`.

### P3-03 — section-boundary splitting

Not implemented. Splitting at section boundaries remains a known limitation. A heading
can still appear mid-chunk when overlap pulls preceding content into the next window,
and `sectionPath` reflects the first content token of the window. No content is lost.

---

## 5. Idempotency versioning invariant

The invariant is preserved and documented:

> Idempotent `ChunkSet` reuse depends on `chunkerVersion` and `configHash`.
> Any algorithm change that can alter chunk output must bump `chunkerVersion`.
> Any configuration change must produce a different `configHash`.

Because this remediation changes chunk boundaries and offsets, `CHUNKER_VERSION` was
bumped from `t3-3.1` to `t3-3.2`. The constant now carries an explicit comment stating
the contract. `computeChunkingConfigHash` continues to hash the normalized
`targetTokens`/`overlapTokens` budget. The rebuild service already keys reuse and its
advisory lock on `(workspace, version, run, chunkerVersion, configHash)`.

Focused assertions were added:

- `computeChunkingConfigHash` changes when the budget changes;
- the same blocks under different `chunkerVersion` values produce different
  `chunkKey` values;
- the current chunker version is `t3-3.2`.

---

## 6. Migration and schema changes

There is **no new migration file**. The T3-3 migration is still uncommitted, so the
P3 hardening was added to the existing atomic T3-3 migration
`20261206120000_t3_3_chunk_persistence`. This keeps the upgrade path from the T3-2
baseline as one clean migration.

Changes inside that migration:

- new unique index
  `ExtractedPage_workspaceId_extractionRunId_id_pageNumber_key`;
- `DocumentChunk` page FK replaced with the composite four-column FK;
- `DocumentChunk_page_range` changed to `endPage = pageNumber`;
- terminal `ChunkSet` guard extended to `updatedAt`.

The FK name is the 63-character name Prisma expects
(`DocumentChunk_workspaceId_extractionRunId_pageId_pageNumbe_fkey`) so
`prisma migrate diff` reports no drift.

`schema.prisma` mirrors the same unique key, relation and CHECK-related single-page
model. `prisma validate` and `prisma generate` both succeeded.

---

## 7. Verification performed

All database tests ran against disposable PostgreSQL databases. Database names
contained `test`/`t3_3`/`p3t01_upgrade`, and the existing test guards were inspected
before running destructive suites. The application database from `.env` was not used
as a test target.

| # | Check | Command | Actual result |
|---|---|---|---|
| 1 | Core chunker unit tests | `pnpm --filter @paper-viewer/core test` | **16 files / 142 tests passed, 0 failed** |
| 2 | New regression tests | Included above and in `packages/db` | **7 new core tests passed; 3 new DB tests passed** |
| 3 | Targeted T3-3 DB suite | `vitest run tests/chunk-persistence-migration.test.ts tests/chunk-persistence.db.test.ts` | **24 tests passed, 0 failed** |
| 4 | DB-gated `packages/db` suite | `pnpm --filter @paper-viewer/db exec vitest run --maxWorkers=1 --no-file-parallelism` | **27 files / 267 tests passed, 0 failed, 0 skipped** |
| 5 | DB-gated `apps/web` suite | `pnpm --filter @paper-viewer/web exec vitest run --maxWorkers=1 --no-file-parallelism` | **166 files / 1,366 tests passed, 0 failed, 0 skipped** |
| 6 | Fresh migration | `prisma migrate deploy` on a new disposable DB | **59 migrations applied, 0 failed** |
| 7 | Upgrade from T3-2 baseline | 58 migrations applied from a temporary baseline copy, then the real T3-3 migration | **58 → 59 applied, 0 failed** |
| 8 | Migration status | `prisma migrate status` after upgrade | **Database schema is up to date** |
| 9 | Prisma drift check | `prisma migrate diff --from-url … --to-schema-datamodel … --exit-code` after fresh and upgrade | **No difference detected** |
| 10 | Prisma validate/generate | `prisma validate`, `prisma generate` | **schema valid; client generated** |
| 11 | Lint across all projects | `pnpm -r lint` | **4 of 4 projects passed** |
| 12 | Production build | `pnpm build` | **success; Next.js production build completed** |
| 13 | Diff hygiene | `git diff --check` | **clean** |

Additional focused checks:

- The audit reproduction through the persistence layer is covered by
  `chunk-persistence.db.test.ts`.
- `DocumentChunk.pageNumber`/`endPage` negative cases are covered in the DB suite.
- Terminal `updatedAt` rejection is covered in the DB suite.
- Migration static guards assert the new FK, CHECK and `updatedAt` condition.

---

## 8. Remaining limitations

1. **Non-contiguous synthetic table pieces have `null` offsets.** This is deliberate.
   The model has no header-reference field, so a single contiguous range cannot
   truthfully describe a repeated header plus a later body range. Citation/highlighting
   consumers must treat `null` as “no exact span” and fall back to page/`bbox`.
2. **Heading plus atomic table can exceed the numeric target.** If a heading cannot fit
   beside an atomic table, the table is kept whole and the chunk may exceed
   `targetTokens` by the heading length. No rows are dropped.
3. **Section-boundary chunk splitting is not implemented (P3-03).** Headings can appear
   mid-chunk when overlap pulls preceding content into the next window; the section
   path is taken from the first content token.
4. **Table header alone can exceed the budget.** The existing oversized-table policy
   repeats the first header line even if the header itself exceeds the target. This is
   a pathological edge case with no data loss.
5. **Token counting remains a deterministic heuristic**, not model-exact tokenization.
6. **`updatedAt` is now immutable for terminal sets**, but it is still database-managed
   metadata rather than a separate completion timestamp.
7. **Single-page blocks only.** T3-3 emits `endPage = pageNumber`; a future multi-page
   model would need an explicit extension.
8. **No worker, embedding, Qdrant, retrieval, RAG, citation or UI behavior** was added.

---

## 9. Git release confirmation

No Git release operation was performed:

- no commit;
- no push;
- no pull request;
- no merge;
- no tag.

All remediation work remains in the working tree, uncommitted and unpushed, for the
separate read-only follow-up acceptance audit.
