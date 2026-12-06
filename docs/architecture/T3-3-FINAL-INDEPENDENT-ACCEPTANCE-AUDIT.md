# T3-3 Final Independent Acceptance Audit

**Verdict:** **PASS WITH NON-BLOCKING FINDINGS**

**Date:** 2026-12-06
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `ac24188764fbfebff756b571da1d9b8b14d8aab1`
**`origin/main`:** `ac24188764fbfebff756b571da1d9b8b14d8aab1`
**Audit type:** independent, read-only final acceptance audit.

This audit inspected the code, schema, migration, tests, working-tree diff and live PostgreSQL behaviour. It did not rely only on the remediation report or unit-test assertions. No implementation file, test, migration, configuration or existing documentation was modified. The only repository file created is this report.

---

## 1. Executive summary

The remediation documented in `T3-3-MULTI-BLOCK-OFFSET-REMEDIATION-REPORT.md` is materially correct and independently verified.

- **P1-01 (heading/table atomicity):** still resolved. Independent deterministic and randomized table checks found no lost rows and no split fitting tables.
- **P2-01 (repeated oversized-table headers):** still resolved. The contiguous first piece carries exact offsets; later repeated-header pieces and hard-split prefixed rows store `NULL`.
- **Multi-block source-offset integrity (the blocking P2 from the follow-up audit):** **resolved.** A chunk now receives a non-null range only when the generated text is provably an exact slice of the pinned page snapshot. The exact follow-up reproduction (`alpha     beta`) now stores `charStart = NULL`, `charEnd = NULL`.
- **Page snapshot provenance:** the chunk service reads `ExtractedPage.text` through the same run/workspace/page FK that supplies the blocks, and missing or mismatched snapshots fail safe to `NULL`.
- **Persistence/versioning/concurrency:** nullable offsets survive insert/read; `CHUNKER_VERSION` is `t3-3.3`; `t3-3.2` READY sets are not reused; identical current builds reuse one READY set; different configurations do not collide; concurrent builds/activations preserve a consistent pointer.
- **P3-01 / P3-02:** composite page provenance FK plus `endPage = pageNumber` CHECK, and terminal-`updatedAt` immutability are present and enforced in PostgreSQL.
- **Tests, migration, lint and build:** all pass with the actual counts claimed by the remediation report.

No unresolved P0, P1 or P2 finding was found. One new **P3 (non-blocking)** hardening observation is documented in §11: the `DocumentChunk_char_range` CHECK permits a one-sided offset pair (`charStart` set, `charEnd` NULL, or vice versa). The T3-3 producer never emits such a pair, no consumer reads `DocumentChunk` offsets yet, and the value cannot arise through the service. It is recorded as a hardening item, not an acceptance blocker.

---

## 2. Audit methodology

1. Read the remediation report, the original audit, the follow-up audit, the implementation report, the T3-3 schema, migration, core chunker, DB service and all T3-3 tests.
2. Inspected the full working-tree state and Git diff; confirmed the base commit and that no T3-3 change is committed.
3. Ran independent TypeScript scenarios that import the **actual** `packages/core/src/chunking.ts` and compare generated chunks directly against pinned source snapshots.
4. Ran a randomized source-offset property check over **400** generated block layouts and a randomized table-atomicity/coverage check over **300** layouts.
5. Created disposable PostgreSQL databases (names contain `test` / `t3_3` / `p3t01_upgrade`) and ran direct SQL/Prisma probes for provenance, NULL preservation, tenancy, lifecycle, terminal immutability, search vectors, idempotency and concurrency.
6. Re-ran the core suite, targeted T3-3 DB tests, the full DB-gated `packages/db` suite, the full DB-gated `apps/web` suite, a fresh migration, a T3-2 → T3-3 upgrade, `migrate status`, `migrate diff`, `prisma validate`, `prisma generate`, lint and the production build.
7. Inspected the database safety guards before any destructive run; every destructive database name contained the required token.

Temporary audit scripts live outside the repository under `/tmp/opencode`. No repository file was created except this report.

**Environment used:** Node `v24.13.0`, pnpm `10.30.3`, Prisma CLI `6.19.3`, PostgreSQL `16.14`. CI targets Node 22 / PostgreSQL 16; the local Node major is the only environment difference.

---

## 3. Working-tree and base state

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `ac24188764fbfebff756b571da1d9b8b14d8aab1` |
| `origin/main` | `ac24188764fbfebff756b571da1d9b8b14d8aab1` |
| Staged files | none |
| Modified tracked files | 12 |
| Untracked files | 15 |
| Git release operation | none |
| `git diff --check` | clean (exit 0) |

Modified tracked files include the T3-3 schema, package metadata, CI workflow and architecture documents. Untracked T3-3 files include the core chunker, DB chunk service, migration, tests, the web observer/runtime, and the T3-3 report set. All changes remain uncommitted and unpushed.

The T3-3 implementation surface was not altered by this audit. The only repository file written is `docs/architecture/T3-3-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md`.

---

## 4. Source offset correctness

### 4.1 Implementation inspected

`contiguousChunkSourceRange` in `packages/core/src/chunking.ts` (lines 618–684) returns a range only when all of the following hold:

1. Every token in the window has non-null `pageStart`/`pageEnd`.
2. Each token's source length equals its generated-text length
   (`pageEnd - pageStart === combinedEnd - combinedStart`).
3. Adjacent tokens never move backward, and the source gap equals the generated gap
   (`pageStart - previous.pageEnd === combinedStart - previous.combinedEnd`).
4. Without a page snapshot, a chunk that spans more than one block is forced to `NULL`.
5. With a page snapshot, the exact source slice
   `source.slice(charStart, charEnd)` must equal the generated chunk text; otherwise both offsets are `NULL`.

Because `chunk.text` is itself built from the same `combinedChars` slice, check 5 makes every retained range an exact delimiter of the stored chunk text in the pinned page snapshot. The implementation never infers a range from minimum start / maximum end.

`splitOversizedTable` (lines 267–357) keeps offsets only for the first contiguous piece (header through the last row of the first group, starting at the **header** offset). Every later repeated-header piece is emitted with `NULL`. `hardSplitTextBlock` (lines 359–384) preserves exact offsets for plain hard splits, while the prefixed-header hard-split row path (lines 339–349) explicitly sets `charStart`/`charEnd` to `NULL`.

### 4.2 Direct source-snapshot evidence

Independent output from the actual chunker:

| Scenario | Generated text | Offsets | Exact source slice? |
|---|---|---|---|
| Follow-up audit reproduction: pages `alpha     beta`, blocks `alpha[0,5]`, `beta[10,14]` | `alpha\nbeta` | `NULL, NULL` | n/a (correctly no range) |
| Contiguous newline: `alpha\nbeta`, `alpha[0,5]`, `beta[6,10]` | `alpha\nbeta` | `0, 10` | yes |
| Heading + paragraph: `Head\nalpha beta` | `Head\nalpha beta` | `0, 15` | yes |
| Space separator `alpha beta` | `alpha\nbeta` | `NULL, NULL` | n/a |
| Tab / double-space / CRLF separators | `alpha\nbeta` | `NULL, NULL` | n/a |
| Omitted content `alpha HIDDEN beta` | `alpha\nbeta` | `NULL, NULL` | n/a |
| Adjacent blocks `alphabeta` | `alpha\nbeta` | `NULL, NULL` | n/a |
| Single block `alpha beta gamma` at page `7..23` | same | `7, 23` | yes |
| Page slice does not match block text | same block text | `NULL, NULL` | n/a |
| Multi-block without a page snapshot | `alpha\nbeta` | `NULL, NULL` | n/a |
| Repeated-header table `H\nA\nB\nC` at offset 100, target 3 | `H\nA\nB` then `H\nC` | `100,105` then `NULL,NULL` | first yes; second n/a |
| Hard-split prefixed row `H\nr1..r6`, target 3 | header + row piece | all `NULL` | n/a |
| Astral/CJK `😀😀alpha\nbeta😀` | exact | `0, 13` code points | yes |

Every non-null range above was checked with `Array.from(snapshot).slice(charStart, charEnd).join("") === chunk.text`.

### 4.3 Randomized property check

400 independently generated layouts (varied block counts, headings/paragraphs/tables, separators including `\n`, spaces, tabs, empty, double newline; targets 1–8; overlaps 0–target−1):

```text
random stats: cases=1876 exact=1343 null=533
```

- All **1,343** non-null ranges matched the source slice exactly.
- All **533** non-contiguous/synthetic cases correctly used `NULL`.
- No range moved backward or exceeded the page length.

### 4.4 Result

**Source offset correctness: PASS.** Gaps, synthetic separators, omitted content, repeated headers and hard-split prefixed rows are handled conservatively; genuinely contiguous multi-block chunks retain exact ranges.

---

## 5. Page snapshot provenance

### 5.1 Implementation inspected

`buildChunkSetFromExtractionRun` (`packages/db/src/chunking.ts`, lines 564–764):

- Validates the `DocumentVersion` in the requested Workspace (`requireVersionContext`).
- Validates the `ExtractionRun` belongs to that Workspace **and** `DocumentVersion` and is `SUCCEEDED` (`requireSucceededRun`).
- Loads blocks scoped by `workspaceId + extractionRunId`, including `page: { pageNumber, text }`.
- `ExtractionBlock.page` is a composite FK to `ExtractedPage(workspaceId, extractionRunId, id)`, so the page snapshot is necessarily from the same run and workspace. `(workspaceId, extractionRunId, pageNumber)` is unique, so a page number cannot map to two snapshots in one run.
- Builds `pageTexts` from those page rows and passes them into `chunkExtractionBlocks`.
- The chunker groups by page number in ascending order and by `ord` within a page, so page identity and ordering are preserved.
- T3-2 guards make `ExtractedPage`/`ExtractionBlock` rows immutable after `RUNNING`, and a terminal `ExtractionRun` immutable, so a later rebuild of the same SUCCEEDED run cannot see a changed snapshot.

If a page snapshot is missing (direct core caller), multi-block chunks fall back to `NULL`. If a snapshot does not match the block text, the exact-slice check fails and the offsets become `NULL` rather than fabricated.

### 5.2 Direct SQL evidence

All 46 chunks in the audit database were joined back to their `ExtractedPage`:

| Check | Result |
|---|---|
| Chunk page from a different `extractionRunId` | 0 |
| Chunk page from a different `workspaceId` | 0 |
| Denormalized `pageNumber` differs from the page row | 0 |
| Non-null ranges whose SQL source slice differs from chunk text | 0 of 38 |
| Non-null ranges with `charEnd > char_length(page.text)` | 0 of 38 |

A deliberately mismatched page snapshot (`block text = "alpha beta"`, page text = "totally different snapshot") produced a persisted chunk with `charStart = NULL`, `charEnd = NULL`.

### 5.3 Result

**Page snapshot provenance: PASS.** No stale/unrelated snapshot path was found, and missing or mismatched snapshots fail safe.

---

## 6. Persistence and downstream compatibility

### 6.1 Schema and migration

`schema.prisma` declares `charStart Int?` / `charEnd Int?` in `DocumentChunk`. The migration creates both columns as nullable `INTEGER` and adds:

```sql
DocumentChunk_char_range CHECK (
  ("charStart" IS NULL OR "charStart" >= 0)
  AND ("charEnd" IS NULL OR "charEnd" >= 0)
  AND ("charStart" IS NULL OR "charEnd" IS NULL OR "charEnd" >= "charStart")
)
```

Both insert paths (`insertDocumentChunks` and the atomic build) pass `chunk.charStart` / `chunk.charEnd` through unchanged. Reads (`listDocumentChunks`, `getChunkSetWithChunks`, `getDocumentChunk`) use Prisma nullable `Int` fields without conversion.

### 6.2 Direct SQL evidence

A non-contiguous multi-block build through the real service persisted:

```text
text = "alpha\nbeta"
charStart = NULL
charEnd   = NULL
```

A raw SQL read returned `NULL`, not `0`. Final raw counts in the audit database (including the deliberate P3-04 one-sided probe described in §11):

```text
both NULL | both non-null | one-sided | total chunks
        7 |            38 |         1 |           46
```

Of the 7 both-null rows, 6 came from genuine builds (non-contiguous source, mismatched snapshot, missing-snapshot-style cases) and 1 was a direct "valid NULL insert" probe.

A contiguous multi-block build persisted `charStart = 0`, `charEnd = 10`, and the SQL source slice `substring(page.text FROM charStart+1 FOR charEnd-charStart)` equaled the chunk text exactly.

### 6.3 Downstream consumers

A full-repository search for `charStart` / `charEnd` found:

- `packages/core/src/chunking.ts` — producer; nullable by type.
- `packages/db/src/chunking.ts` — persistence; passes nullable values through.
- `packages/db/src/extraction.ts` — block offsets; nullable, unrelated to chunk reads.
- `apps/web/lib/retrieval.ts` — its **own** retrieval chunking path with `charStart: number | null` and `charEnd: number | null`. It never reads `DocumentChunk`.
- Tests only.

No production code path was found that substitutes `0` for `NULL`, coerces offsets with `Number(...)`, or assumes `DocumentChunk.charStart`/`charEnd` always exist. Non-null assertions occur only in test assertions after values are known.

### 6.4 Result

**Persistence and downstream compatibility: PASS.** One non-blocking constraint-hardening observation is recorded in §11.

---

## 7. Versioning and idempotency

| Check | Result |
|---|---|
| `CHUNKER_VERSION` value | `t3-3.3` (confirmed at runtime) |
| Pre-existing `t3-3.2` READY set, then default build | New `t3-3.3` set; `reused = false`; old set not reused |
| Identical `t3-3.3` version/config rebuild | Same set reused; `reused = true` |
| Different budget/config | New set with a different `configHash` |
| Advisory lock key | Includes workspace, version, run, chunker version and config hash |
| Two concurrent identical builds | Same set id; exactly one `reused = false` and one `reused = true`; exactly one READY set |
| Concurrent rebuilds with activation | Both fulfilled; pointer referenced a READY set built from the active run; no BUILDING set remained |
| Non-activating concurrent rebuilds while a set is active | Base set reused; active pointer unchanged |

**Versioning and idempotency: PASS.**

---

## 8. Previous findings regression

| Area / finding | Result | Independent evidence |
|---|---|---|
| **P1-01** table atomicity after heading attachment | PASS | Heading + `T1/T2/T3` at target 3, overlap 0 kept all rows and the table atomic; 69-token prefix + heading + table at 70/64 kept all rows; 300 randomized layouts had no lost rows and no split fitting table |
| **P2-01** repeated-header offsets | PASS | First piece `H\nA\nB` = `[100,105]`; repeated-header `H\nC` = `NULL`; hard-split prefixed rows all `NULL`; SQL slice checks exact |
| **Multi-block offset integrity** (follow-up P2) | PASS | Exact follow-up reproduction now `NULL`; randomized 1,343 non-null ranges all exact; SQL 38 non-null ranges, 0 mismatches |
| **P3-01** page provenance constraints | PASS | Composite FK `(workspaceId, extractionRunId, pageId, pageNumber)`; wrong page number → SQLSTATE `23503`; `endPage != pageNumber` → `23514`; cross-Workspace page rejected; 0 provenance mismatches |
| **P3-02** terminal `updatedAt` immutability | PASS | READY `updatedAt` rewrite → SQLSTATE `P0001`; BUILDING bump accepted; trigger includes `NEW."updatedAt" IS DISTINCT FROM OLD."updatedAt"` |
| **Tenant isolation** | PASS | Cross-Workspace page/chunk write rejected; tenant-scoped reads returned `null`/empty; composite FKs inspected |
| **ChunkSet lifecycle** | PASS | New rows BUILDING-only; READY requires a chunk; terminal status/error/finishedAt/updatedAt frozen; chunk writes only while BUILDING |
| **Active pointer integrity** | PASS | Activation requires READY + same Workspace/version + active run; non-active-run set rejected; moving the run away from an active set rejected |
| **Build/activation concurrency** | PASS | Concurrent identical builds reuse one set; concurrent activations end on one consistent READY pointer; concurrent rebuild+activate leaves no BUILDING set |
| **Rollback behavior** | PASS | Partial chunk write rollback left the set BUILDING; a pointer update inside a transaction that rolled back left `activeChunkSetId` unchanged |
| **SearchVector correctness** | PASS | GIN index present; trigger derives vector from text; `searchVector` matched `alpha`; direct text UPDATE rejected and vector unchanged |
| **Observability / no text leakage** | PASS | `CREATED`/`READY` emitted with ids/status/counts only; observer payload did not contain chunk text; a throwing observer cannot affect a committed build |
| **Migration safety** | PASS | Fresh 59 applied / 0 failed; T3-2 → T3-3 58 → 59 / 0 failed; status up to date; diff none |

---

## 9. Migration and test verification

### 9.1 Safety guards

The DB test guards were inspected before running any destructive suite:

- `chunk-persistence.db.test.ts` requires the database name to contain `test` or `t3_3` and forbids equalling `DATABASE_URL`.
- The P3-T01 upgrade rehearsal requires `p3t01_upgrade`.
- All disposable databases created for this audit contained the required tokens.

### 9.2 Commands and actual results

| Command / check | Actual result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | **16 files / 151 tests passed** |
| `vitest run tests/chunk-persistence.db.test.ts` | **15 tests passed** |
| `vitest run tests/chunk-persistence-migration.test.ts` | **10 tests passed** |
| `vitest run lib/documents/chunking-runtime.db.test.ts lib/documents/chunking-observer.test.ts` | **2 files / 4 tests passed** |
| Full DB-gated `packages/db` suite (`vitest run --maxWorkers=1 --no-file-parallelism`) | **27 files / 268 tests passed, 0 failed, 0 skipped** |
| Full DB-gated `apps/web` suite (`vitest run --maxWorkers=1 --no-file-parallelism`) | **166 files / 1,366 tests passed, 0 failed, 0 skipped** |
| Fresh database migration (`prisma migrate deploy`) | **59 applied, 0 failed** |
| T3-2 baseline migration (58) | **58 applied, 0 failed**; chunk tables absent |
| T3-3 upgrade | **58 → 59 applied, 0 failed** |
| `prisma migrate status` (fresh/upgrade, before suites) | **Database schema is up to date** |
| `prisma migrate diff --exit-code` (fresh/upgrade, before suites) | **No difference detected** (exit 0) |
| `prisma validate` (with `DATABASE_URL`/`DIRECT_URL` set) | **schema is valid** |
| `prisma generate` | **client generated** |
| `pnpm -r lint` | **4/4 projects passed** |
| `pnpm build` | **success; Next.js production build completed** |
| `git diff --check` | **clean** |

The initial `prisma validate` invocation without `DATABASE_URL`/`DIRECT_URL` reported a missing environment variable. Re-running with the repository `.env` values (the same values CI supplies) validated successfully; this was an environment issue, not a schema issue.

### 9.3 Note on the upgrade database after the full suite

The P3-T01 upgrade rehearsal intentionally drops the `Visibility` dependents on the disposable upgrade database and does not restore them (its header documents this). Consequently a post-suite `migrate diff` on that particular database reports the expected test-induced drift. Drift was checked **immediately after migration and before the DB-gated suites**, matching CI ordering, and reported no difference. The fresh suite database remained drift-free after the full suites.

### 9.4 Migration content verified

- Composite page FK including `pageNumber` and the `DocumentChunk_page_range` CHECK.
- `DocumentChunk_char_range` nullable/ordering CHECK.
- Terminal `ChunkSet` guard including `updatedAt`.
- Chunk write guard while parent is BUILDING, with parent row locking.
- Immutable chunk trigger.
- Search-vector trigger and GIN index.
- Active-pointer trigger requiring READY + same Workspace/version + active run.
- Additive only; no `DROP TABLE`, `DROP COLUMN`, `CREATE EXTENSION`, pgvector or embedding object.

---

## 10. Scope confirmation

T3-3 still does not implement:

- embedding generation;
- Qdrant;
- retrieval / RAG;
- entity extraction;
- semantic graph relations;
- a second queue or worker.

The only occurrences of those terms in the new T3-3 implementation files are comments stating they are out of scope. `BackgroundTask` remains the only queue; `chunking-runtime.ts` is a logging/lifecycle boundary, not a worker. No route, UI, retrieval service or vector store was added.

---

## 11. New findings and remaining limitations

### 11.1 New finding — P3-04 (non-blocking): one-sided offset pairs are accepted by the CHECK

**Severity:** P3 (hardening; not acceptance-blocking).

**Evidence:** A direct insert with `charStart = 0, charEnd = NULL` was accepted by `DocumentChunk_char_range`. The CHECK enforces non-negativity, ordering when both are present, and allows either value to be `NULL` independently; it does not require the pair to be both-null or both-non-null.

**Impact:** None on T3-3 output: `contiguousChunkSourceRange` and both table-splitting paths always produce either both offsets or both `NULL`. No current code consumes `DocumentChunk` offsets. The gap only matters for a privileged/buggy direct write in a future citation/highlighting consumer.

**Recommendation (not performed, per read-only audit):** Add a CHECK that requires `("charStart" IS NULL) = ("charEnd" IS NULL)`, or document that consumers must treat a partial pair as unavailable.

### 11.2 Remaining limitations (documented and re-confirmed)

1. **Single-range model.** A chunk has one `charStart`/`charEnd` pair; non-contiguous text uses `NULL`. Multiple source ranges or an explicit header reference are not stored.
2. **Callers that omit `pageTexts`** get conservative `NULL` for multi-block chunks; the DB pipeline always supplies the pinned page text.
3. **Section-boundary splitting** is still not implemented; headings can appear mid-chunk when overlap pulls preceding content forward.
4. **Heading plus atomic table** may exceed the numeric target by the heading length; no rows are lost.
5. **Header-only tables larger than the target** remain a pathological overshoot.
6. **Token counting is a deterministic heuristic**, not model-exact.
7. **Single-page blocks only**; T3-3 emits `endPage = pageNumber`.
8. **One-sided offsets** are not rejected at the database layer (P3-04 above).

None of these is a P0/P1/P2 finding.

---

## 12. Confirmation

This audit was read-only:

- No implementation, test, migration, configuration or existing documentation was modified.
- All uncommitted working-tree changes were preserved.
- The only repository file created is:
  `docs/architecture/T3-3-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md`.
- No commit, push, pull request, merge, tag or other Git release operation was performed.
- Temporary scripts and logs were written only under `/tmp/opencode`.

---

## 13. Final verdict

**PASS WITH NON-BLOCKING FINDINGS**

The multi-block source-offset P2 that blocked the follow-up audit is resolved and independently verified against the actual source snapshot. The original P1/P2 findings remain resolved. Persistence, provenance, tenancy, versioning, idempotency, concurrency, migration, observability, lint and build all pass. The only new item is the non-blocking P3-04 constraint hardening observation.
