# T3-3 Independent Acceptance Audit

**Verdict:** **FAIL — BLOCKING ISSUES FOUND**

**Date:** 2026-12-06
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Base:** `ac24188764fbfebff756b571da1d9b8b14d8aab1` (`origin/main`, T3-2 merge)
**Audit type:** read-only independent acceptance audit. No implementation file, test, migration, configuration or existing documentation was modified. The only file added is this report.

---

## 1. Executive verdict

T3-3 is **not ready for acceptance or release**.

The persistence, tenancy, lifecycle, active-pointer, concurrency, migration, observability and regression layers were independently exercised and largely hold. However, the pure chunker has two defects that directly violate T3-3 acceptance criteria:

1. **P1 — heading/table ordering breaks table atomicity and can silently drop table rows.** Heading extension runs after atomic-table range adjustment and can move the window end into a table. With a valid `overlapTokens: 0` configuration, the remaining table rows are never emitted; with the default `512/64` configuration, the table is split across chunks.
2. **P2 — oversized-table repeated-header pieces persist shifted and out-of-range `charStart`/`charEnd`.** The synthetic repeated header is treated as if it began at the body-row offset, so the persisted offsets do not delimit the chunk text and can exceed the source table range.

These are implementation defects in `packages/core/src/chunking.ts`, not environment or test-harness issues. They are reproducible with valid `ExtractionBlock` inputs and are not covered by the existing T3-3 tests. The implementation report's claims of “table atomicity” and “code-point offsets” are therefore incomplete.

No P0 security or tenant-isolation defect was found. Three P3 hardening findings and several accepted limitations are listed below.

---

## 2. Git baseline and scope

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `ac24188764fbfebff756b571da1d9b8b14d8aab1` |
| `origin/main` | `ac24188764fbfebff756b571da1d9b8b14d8aab1` |
| Working tree | T3-3 implementation changes, uncommitted; no staged files |
| T3-3 migration | `20261206120000_t3_3_chunk_persistence` |
| T3-2 merge | `ac24188` (PR #3) |

The change set matches the T3-3 task scope: chunker core, `ChunkSet`/`DocumentChunk`, `DocumentVersion.activeChunkSetId`, additive migration, tests, observability and documentation. No second queue, embedding generation, Qdrant, retrieval, RAG, worker, route or UI was introduced. `BackgroundTask` remains the only queue.

The implementation report was read but not trusted; its claims were checked against code, schema, migrations and independent tests.

---

## 3. Independently verified PASS

| Area | Evidence / result |
|---|---|
| **Tenant isolation** | Composite FKs inspected in PostgreSQL. Cross-Workspace `ChunkSet` insert, `DocumentChunk` insert and active-pointer update were rejected. Tenant-scoped reads returned `null`/`[]` for foreign ids. **PASS.** |
| **ChunkSet lifecycle** | New rows must start `BUILDING`; `finishedAt`/`error` on insert rejected. `BUILDING → READY` without a chunk rejected. `BUILDING → FAILED` without `finishedAt` rejected. `READY`/`FAILED` status, error and finishedAt changes rejected. **PASS.** |
| **DocumentChunk immutability** | INSERT/DELETE only while parent is `BUILDING`; UPDATE rejected unconditionally. Direct INSERT/UPDATE/DELETE after `READY` rejected. Parent-row locking serializes chunk writes with `BUILDING → READY`. **PASS.** |
| **Active pointer integrity** | Pointer accepts only a `READY` set of the same Workspace/version built from the currently active `ExtractionRun`. `BUILDING`, `FAILED`, foreign-version, foreign-workspace and non-active-run targets rejected. Moving `activeExtractionRunId` away while a chunk set is active rejected. **PASS.** |
| **Atomic two-pointer switch** | A single SQL `UPDATE` setting both `activeExtractionRunId` and `activeChunkSetId` to a consistent new pair succeeds; old generation remains `READY`. This is the mechanism T3-4a must use. **PASS.** |
| **Concurrency** | Two identical concurrent builds → one `READY` generation, one `reused`. Concurrent activations → one consistent pointer. Build+activation races → no inconsistency. Extraction activation vs chunk activation → both rejected, pointers unchanged. Concurrent `FAILED`/`READY` completion → exactly one wins. Parent-lock ordering tested in both directions. **PASS.** |
| **Rollback** | Transaction throw after pointer update rolls back. Deferred constraint trigger failure at commit rolls back the pointer. Partial chunk writes roll back and leave the set `BUILDING`. **PASS.** |
| **Search vector** | `searchVector` is derived from `text` on INSERT even when the caller supplies a bogus value; GIN index present with correct definition; direct UPDATE of `text` rejected and vector unchanged. **PASS (INSERT path).** |
| **Migration safety** | Fresh DB: 59 migrations applied, 0 failed. Upgrade from the T3-2 baseline: 58 → 59, 0 failed, `migrate status` up to date, `migrate diff` no difference. **PASS.** |
| **Migration failure/recovery** | An intentional failure appended to a temporary copy of the T3-3 migration produced a failed `_prisma_migrations` row and rolled back the T3-3 schema. `prisma migrate resolve --rolled-back` + redeploy succeeded; status up to date; drift none. **PASS.** |
| **Service/idempotency** | Identical sequential builds reuse one `READY` generation; different config creates a new generation; non-SUCCEEDED runs rejected; tenant aggregate reads scoped; empty builds fail before creating a set. **PASS.** |
| **Observability** | Canonical events `CREATED`/`READY`/`ACTIVATED` emitted with ids/status/counts; no chunk/page text in events; a throwing observer cannot fail or roll back a committed build. **PASS.** |
| **Regression** | Full DB-gated `packages/db` suite: **27 files, 264 tests passed, 0 failed, 0 skipped**, including T3-1/T3-2 and `startedAt` regression. Full web suite: **164 files passed, 2 skipped; 1,335 tests passed, 31 skipped, 0 failed**. Lint: all 4 projects. Production build: success. **PASS.** |
| **Chunker core (excluding table/heading interaction)** | Determinism, page preservation, heading attachment in simple cases, sentence-boundary snapping, overlap, table atomicity for a table without a preceding heading at the boundary, oversized table row splitting with header repetition, CJK/astral code-point offsets, bbox union, null offsets, empty/whitespace input, invalid options, long blocks, stable `chunkKey`, unsorted input. **21/21 independent checks passed.** |

---

## 4. Blocking findings

### P1-01 — Heading extension after table adjustment breaks table atomicity and can silently drop rows

**Severity:** P1 (High) — blocking.

**Exact location:**
- `packages/core/src/chunking.ts:598` — `end = adjustEndForAtomicTables(end, start, ranges);`
- `packages/core/src/chunking.ts:600-603` — heading extension runs **after** the table adjustment:
  ```ts
  while (end < total && tokens[end - 1]?.heading) {
    end += 1;
  }
  ```
- `packages/core/src/chunking.ts:487-509` — `adjustEndForAtomicTables` is the only table-range protection.

**Violated invariant:** “Tables kept atomic (or split by row with header repetition)” and “a chunk never silently loses source content.” A heading immediately before a table at the window boundary causes `end` to move one token into the atomic table range after the table adjustment has already run. The window is emitted with only the first table token; the next window starts inside the table and `adjustOverlapStart` jumps to the table end, skipping the remaining rows.

**Reproduction (pure chunker):**
```ts
chunkExtractionBlocks({
  extractionRunId: "audit",
  blocks: [
    { id: "h", pageId: "p1", pageNumber: 1, ord: 0, kind: "HEADING", text: "H", sectionPath: "S", charStart: 0, charEnd: 1, bbox: null },
    { id: "t", pageId: "p1", pageNumber: 1, ord: 1, kind: "TABLE", text: "T1\nT2\nT3", sectionPath: "S", charStart: 2, charEnd: 10, bbox: null }
  ],
  options: { targetTokens: 3, overlapTokens: 0 }
});
```
Observed:
```json
[{"text":"H\nT1","ord":0,"kind":"TABLE","tokenCount":2}]
```
`T2` and `T3` are absent.

**Reproduction (persistence layer):**
The same blocks were persisted through `buildChunkSetFromExtractionRun` with `targetTokens: 3, overlapTokens: 0`. The result was a **READY** `ChunkSet` with `chunkCount: 1` and a single chunk:
```json
{"text":"H\nT1","ord":0,"kind":"TABLE","pageNumber":1,"charStart":0,"charEnd":4}
```
`T1=true T2=false T3=false`. The missing rows are silently accepted as a complete generation.

**Reproduction at default budget:** With 511 prefix tokens, a heading and a 3-row table, `targetTokens: 512, overlapTokens: 64` produced:
- chunk 0: `... w510\nH\nT1` (513 tokens)
- chunk 1: `... w510\nH\nT1\nT2\nT3`

The table is split (T1 appears without T2/T3 in chunk 0), violating table atomicity even when no rows are lost. With `overlapTokens: 0`, the table rows after T1 are lost.

**Impact:** A valid, complete `ChunkSet` can omit table rows. Retrieval and citations cannot see the missing content; the failure is silent. This violates an explicit T3-3 acceptance criterion and is a correctness defect, not a quality preference.

**Required remediation:** After heading attachment, re-apply atomic-table protection with a rule that **extends to the atomic range end** (or performs heading attachment before table adjustment and ensures the heading and the first atomic table piece stay together). Never emit a window that starts or ends inside an atomic table range, and never let the next window skip un-emitted table tokens. Add regression tests for:
- heading immediately before a table at the target boundary with `overlapTokens: 0` and default `64`;
- heading before an oversized table piece;
- persisted chunk text containing every source table row.

---

### P2-01 — Oversized-table repeated-header pieces persist shifted and out-of-range offsets

**Severity:** P2 (Medium) — blocking under the task’s severity model.

**Exact location:**
- `packages/core/src/chunking.ts:270-298` — `flush()` sets `charStart` to the first body row (`first.start`) while `text` includes the repeated header.
- `packages/core/src/chunking.ts:416-429` — `buildStreamTokens` treats the synthetic block as if it began at `block.charStart`, so the repeated header is assigned the body-row offset and every subsequent token is shifted.
- `packages/core/src/chunking.ts:615-618` — chunk `charStart`/`charEnd` are taken from the first/last synthetic token.

**Violated invariant:** `charStart`/`charEnd` must be Unicode code-point offsets within the pinned page snapshot that delimit the chunk text. For a repeated-header table piece, the synthetic header is not at the body-row offset, and the stored range can extend past the source table.

**Reproduction:**
```ts
chunkExtractionBlocks({
  extractionRunId: "audit",
  blocks: [{
    id: "t", pageId: "p1", pageNumber: 1, ord: 0, kind: "TABLE",
    text: "H\nA\nB\nC", sectionPath: "S", charStart: 100, charEnd: 107, bbox: null
  }],
  options: { targetTokens: 3, overlapTokens: 0 }
});
```
Original page offsets: `H=100, A=102, B=104, C=106`.

Persisted chunks:
```json
{"text":"H\nA\nB","charStart":102,"charEnd":107,"ord":0}
{"text":"H\nC","charStart":106,"charEnd":109,"ord":1}
```
Chunk 0’s text starts with `H` at page offset 100, but `charStart=102`. Chunk 1’s `charEnd=109` is beyond the table’s `charEnd=107`. The ranges do not delimit the chunk text.

**Impact:** T3-8 citation validation/highlighting will fail or point at the wrong page region for split-table chunks. The stored offsets are not a faithful provenance record. This violates the T3-3 acceptance requirement for code-point offsets and source provenance.

**Required remediation:** Preserve per-token page offsets for both the repeated header and the body rows, or mark repeated-header pieces explicitly and store a correct contiguous body range (or `null`) plus a header reference. Do not treat the synthetic header as beginning at the body offset. Add tests that compare chunk text against the page snapshot and assert `charStart`/`charEnd` stay within the source table and delimit the body/header correctly.

---

## 5. Non-blocking findings (P3)

### P3-01 — `pageNumber`/`endPage` are not pinned to the referenced page row

**Location:** `packages/db/prisma/migrations/20261206120000_t3_3_chunk_persistence/migration.sql:111` (page FK uses only `pageId`) and `:117-118` (`endPage >= pageNumber` only).

**Evidence:** A direct insert with `pageId` pointing at page 1 was accepted with `pageNumber: 99, endPage: 120`. The FK proves the page belongs to the run/workspace, but not that the denormalized page number matches the page row.

**Impact:** A privileged/buggy direct write can persist false page provenance. The service maps `pageNumber` from `ExtractedPage`, so the normal path is correct. T3-8 page labels/citations could be wrong for such a row.

**Remediation:** Add a composite FK `(workspaceId, extractionRunId, pageId, pageNumber) → ExtractedPage(workspaceId, extractionRunId, id, pageNumber)` and a CHECK `endPage = pageNumber` for the current single-page model (or a trigger if multi-page blocks are added later). Add negative tests.

### P3-02 — Terminal `ChunkSet.updatedAt` remains mutable

**Location:** `packages/db/prisma/migrations/20261206120000_t3_3_chunk_persistence/migration.sql:186-193` (terminal guard checks status/error/finishedAt only); `packages/db/prisma/schema.prisma:1134` (`updatedAt DateTime @updatedAt`).

**Evidence:** A direct update of a `READY` set’s `updatedAt` to `1970-01-01T00:00:00.000Z` succeeded. Domain fields (`status`, `error`, `finishedAt`, provenance) remain frozen.

**Impact:** Terminal audit metadata can be altered; no content or pointer is changed. Low.

**Remediation:** Include `updatedAt` in the terminal guard, or introduce a separate immutable completion timestamp and document `updatedAt` as mutable row metadata. Add a direct-SQL test.

### P3-03 — A heading can appear mid-chunk and `sectionPath` reflects the first section

**Location:** `packages/core/src/chunking.ts:600-603` only prevents a heading from being the final token; `:613-614` takes `sectionPath` from the first content token.

**Evidence:** Blocks `paragraph "alpha beta"` (section `1 One`), `heading "2 Two"`, `paragraph "gamma delta"` (section `2 Two`), with `targetTokens: 100` produced one chunk:
```json
{"text":"alpha beta\n2 Two\ngamma delta","sectionPath":"1 One","blockKind":"PARAGRAPH"}
```
The heading is inside the chunk rather than a prefix to a following chunk, and the later content is labelled with the earlier section.

**Impact:** Chunk/section provenance is imprecise for chunks spanning section boundaries. No content is lost. Low.

**Remediation:** Start a new chunk at a heading (or split at section boundaries) and carry the new `sectionPath`; add a regression test.

---

## 6. Accepted limitations and integration notes

- **Table header alone exceeds the token budget.** `splitOversizedTable` hard-splits a row using `Math.max(1, targetTokens - headerTokens)` and then prefixes the full header (`packages/core/src/chunking.ts:311-328`). A 20-token header with a 10-token target produced 2/2 pieces above target. This is a pathological edge case with no data loss; document it or cap/truncate header repetition.
- **Token counting is a deterministic heuristic.** ASCII words count as one token; CJK/astral code points count individually. `tokenCount` is for budgeting, not exact model tokens.
- **`searchVector` uses the `simple` configuration.** It is populated but not queried in T3-3. T3-7 must use the same configuration for lexical retrieval.
- **The UPDATE branch of the search-vector trigger is unreachable by design.** All `DocumentChunk` updates are rejected by `DocumentChunk_immutable_guard`; a direct UPDATE is rejected and the vector remains unchanged. INSERT behavior was verified. The UPDATE trigger is defensive for a future controlled mutation path.
- **Single-page blocks only.** T3-2 `ExtractionBlock` belongs to one page, so T3-3 emits `endPage = pageNumber`.
- **No combined activation service.** `activateExtractionRun` (`packages/db/src/extraction.ts:487`) and `activateChunkSet` (`packages/db/src/chunking.ts:414`) are separate. A single SQL `UPDATE` of both pointers succeeds (verified), but the service does not expose it. T3-4a must add a transactional `activateGeneration` that flips both pointers together; otherwise switching generations requires clearing the chunk pointer first, creating a retrieval gap.
- **Idempotent reuse depends on version/config discipline.** A READY generation is reused by `(workspace, version, run, chunkerVersion, configHash)`. Any future change to chunking behavior must bump `CHUNKER_VERSION` (currently `t3-3.1`) or the service will return stale chunks for an unchanged config.
- **No worker, embedding, Qdrant, retrieval, RAG, citation or UI work** was introduced; all remain out of scope.

---

## 7. Test evidence

All commands were executed against disposable PostgreSQL databases. No implementation file was modified.

### 7.1 Schema and migration

| Check | Result |
|---|---|
| Fresh DB migration | **59 applied, 0 failed** |
| T3-3 migration row | `20261206120000_t3_3_chunk_persistence | finished=true` |
| Schema objects | `ChunkSet`, `DocumentChunk`, `DocumentVersion.activeChunkSetId` present; FKs, CHECKs, triggers and GIN index inspected |
| GIN index | `CREATE INDEX "DocumentChunk_searchVector_idx" ON public."DocumentChunk" USING gin ("searchVector")` |
| Upgrade from T3-2 baseline | **58 → 59, 0 failed** |
| `prisma migrate status` after upgrade | **Database schema is up to date!** |
| `prisma migrate diff` after fresh/upgrade | **No difference detected** |
| Intentional migration failure | Failed `_prisma_migrations` row; `ChunkSet` table and `activeChunkSetId` column rolled back |
| Recovery | `migrate resolve --rolled-back` + redeploy → 59 applied, 1 historical rolled-back row, status up to date, drift none |

### 7.2 Independent adversarial suites

| Suite | Result |
|---|---|
| Pure chunker (determinism, page, headings, snapping, overlap, tables, CJK/astral, bbox, empty, long, chunkKey) | **21 passed, 0 failed** |
| Database invariants (lifecycle, immutability, pointers, tenancy, search vector, rollback) | **18 passed, 0 failed** |
| Concurrency (builds, activations, races, parent locks, failure/success) | **7 passed, 0 failed** |
| Service/observability (idempotency, non-SUCCEEDED runs, observer failure, tenant reads) | **6 passed, 0 failed** |
| Full DB-gated `packages/db` suite | **27 files, 264 tests passed, 0 failed, 0 skipped** |
| Full DB-gated `apps/web` suite | **164 files passed, 2 skipped; 1,335 tests passed, 31 skipped, 0 failed** |
| `pnpm -r lint` | **4 projects passed** |
| `prisma validate` / `generate` | **valid / generated** |
| `pnpm build` | **success** |

The 264-test DB suite includes the T3-1, T3-2 and `startedAt` regression suites; T3-2 guarantees remain intact.

### 7.3 Audit-process note

An initial full-suite attempt used disposable database names that did not contain the test-guard tokens (`test`, `t3_1`, `t3_2`, `p2_t01`, etc.). Thirteen suites refused to run; the guards prevented destructive tests from touching the real app database. This was verified: the app database contains **0** `audit-%` users/workspaces and has no `ChunkSet` table. The suite was rerun with CI-equivalent database names (`t3_3_audit_app_test`, `t3_3_audit_suite_test`, `t3_3_audit_p3t01_upgrade_test`) and passed 264/264. This is an audit harness issue, not an implementation finding.

---

## 8. Exact remaining work

1. **Fix P1-01.** Re-apply atomic-table protection after heading attachment (extend to the atomic range end, or reorder heading attachment before table adjustment). Add regression tests for heading-before-table at the target boundary with `overlapTokens: 0` and `64`, including persisted chunk coverage of every table row.
2. **Fix P2-01.** Preserve correct per-token page offsets for repeated-header table pieces, or store an explicit header reference and a correct body range/`null`. Add tests that compare chunk text to the page snapshot and assert offsets stay within the source table.
3. Re-run the full chunker, DB-gated and web suites, plus fresh/upgrade/drift checks.
4. Perform a follow-up independent audit. Only then consider a release commit.
5. Optional P3 hardening: pin `pageNumber`/`endPage` to the page row, freeze terminal `updatedAt`, and split at section boundaries.

**Release recommendation:** **Do not commit, push, or merge T3-3 until P1-01 and P2-01 are fixed and re-audited.** The persistence/tenancy/migration layer is strong, but the chunker currently violates explicit acceptance criteria and can silently omit table content.
