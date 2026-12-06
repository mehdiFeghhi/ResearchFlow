# T3-3 Follow-up Independent Acceptance Audit

**Verdict:** **FAIL — BLOCKING ISSUES FOUND**

**Date:** 2026-12-06
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `ac24188764fbfebff756b571da1d9b8b14d8aab1`
**`origin/main`:** `ac24188764fbfebff756b571da1d9b8b14d8aab1`
**Audit type:** independent, read-only follow-up acceptance audit.

This audit inspected the actual implementation, migration, tests, working-tree diff and database behavior. It did not rely only on the remediation report. The original independent audit and the remediation report were not modified.

---

## 1. Executive summary

The two original blocking findings were materially remediated:

- **P1-01 (heading/table atomicity):** resolved. The audit reproduction now produces `H\nT1\nT2\nT3`; no table rows are lost. Heading attachment no longer moves the window into an atomic table range.
- **P2-01 (repeated oversized-table headers):** resolved for the reported table case. The first piece starts at the header offset, later repeated-header pieces use `null` offsets, and hard-split prefixed rows also use `null` offsets.
- **P3-01/P3-02:** resolved and directly verified in PostgreSQL.
- **Idempotency/versioning:** `CHUNKER_VERSION` is `t3-3.2`; a READY `t3-3.1` set is not reused for a `t3-3.2` build. Identical current builds reuse the same set; changed configuration creates a new set.
- **Regression, migration, lint and build checks:** passed.

However, the follow-up audit found a remaining **P2 source-offset integrity defect** that is independent of the original repeated-header reproduction:

> A chunk spanning multiple extraction blocks still claims a single contiguous `charStart..charEnd` range even when the source blocks are not contiguous under the chunker's inserted newline. The range then encloses more (or different) source characters than the chunk text.

This violates the P2 acceptance rule that every non-null range must accurately identify the corresponding contiguous source text and that non-contiguous synthetic text must not claim a contiguous range. Because this is an unresolved P2 finding, the verdict cannot be PASS.

---

## 2. Git baseline and working-tree state

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `ac24188764fbfebff756b571da1d9b8b14d8aab1` |
| `origin/main` | `ac24188764fbfebff756b571da1d9b8b14d8aab1` |
| Staged files | none |
| Working tree | all T3-3 changes and pre-existing uncommitted work remain uncommitted |
| Release operation | none |

Modified tracked files include the T3-3 schema, package metadata, CI workflow and architecture documents. Untracked T3-3 implementation files include the core chunker, DB chunk service, migration, tests, web observer/runtime and the three T3-3 reports. No implementation file was modified by this audit.

This audit created only the requested report:

`docs/architecture/T3-3-FOLLOW-UP-INDEPENDENT-ACCEPTANCE-AUDIT.md`

Temporary audit scripts were written outside the repository under `/tmp/opencode`.

---

## 3. Methodology

1. Read the original audit, remediation report, current core chunker, DB service, schema, migration and tests.
2. Inspected the full Git diff, untracked files and working-tree state.
3. Ran independent TypeScript scenarios importing the actual `packages/core/src/chunking.ts`, printing generated chunks and comparing them to source snapshots.
4. Ran a randomized property check over 400 generated block layouts (headings, paragraphs, fitting and oversized tables, varied targets/overlaps) checking row coverage, fitting-table atomicity, oversized-piece contiguity and cursor termination.
5. Created new disposable PostgreSQL databases and ran direct SQL/Prisma audit probes.
6. Re-ran the core, DB-gated `packages/db`, DB-gated `apps/web`, migration, drift, lint and production-build checks.
7. Verified database guards before destructive tests; all test databases had names containing `test`, `t3_3` or `p3t01_upgrade`.

---

## 4. P1-01 — Table atomicity

### 4.1 Code inspection

`adjustEndForAtomicTables` still runs before heading attachment. The new `adjustEndForHeadings`:

- moves a trailing heading run to the next window when non-heading content precedes it;
- when the window is only a heading run, extends over the following content;
- when the following content is an atomic table, extends to `range.end`;
- leaves overlap-start adjustment to `adjustOverlapStart`.

The loop still advances the cursor after every chunk. No infinite-loop or non-advancing path was found.

### 4.2 Independent chunk output

The original audit reproduction produced:

```json
[
  {
    "text": "H\nT1\nT2\nT3",
    "tokenCount": 4,
    "charStart": 0,
    "charEnd": 10,
    "blockKind": "TABLE"
  }
]
```

`T1`, `T2` and `T3` are all present. The chunk exceeds the numeric target by the heading token, which is the documented atomic-table/heading overshoot.

With a 69-token prefix, heading `H`, the same table, `targetTokens: 70`, `overlapTokens: 64`, the output had two chunks:

- chunk 0: the 69-token prefix, no table rows;
- chunk 1: 64-token overlap + `H` + the complete table.

All rows were present exactly once in the table-bearing chunk.

Additional independent cases:

| Case | Observed behavior |
|---|---|
| Heading before oversized table (`target=4`, `overlap=0`) | First chunk `H\nTh\nA\nB\nC`; second `Th\nD\nE\nF`; all rows present, header repeated |
| Table at beginning and end of window | First table remained whole; second table remained whole |
| Multiple adjacent headings/tables | Each table remained atomic and attached to its heading run |
| Table near overlap boundaries | Table remained whole; overlap duplicated only non-table content before it |
| Table larger than target | Split by row with repeated header; each piece contained a contiguous body run |
| Header-only table larger than target | Header hard-split across chunks; documented pathological overshoot remains |
| 400 randomized layouts | No missing table rows, no fitting-table split, no non-advancing loop |

### 4.3 P1 result

**P1-01 is resolved.** No blocking P1 issue was found.

---

## 5. P2-01 — Repeated-header source offsets

### 5.1 Table reproduction

The original table reproduction `H\nA\nB\nC`, `charStart=100`, `targetTokens=3`, `overlapTokens=0` persisted:

```json
[
  { "text": "H\nA\nB", "charStart": 100, "charEnd": 105 },
  { "text": "H\nC",   "charStart": null, "charEnd": null }
]
```

- The first chunk is the exact source slice `H\nA\nB`.
- The second chunk repeats the header synthetically; it correctly stores `null` instead of a fabricated range.
- A raw SQL read confirmed the `NULL` values were preserved.
- Hard-split prefixed rows are also written with `null` offsets.
- No offset outside the original table range was observed.

Downstream inspection found no T3-3 `DocumentChunk` citation/highlighting consumer that assumes offsets are always non-null. `apps/web/lib/retrieval.ts` declares its own offsets as nullable and uses a separate retrieval chunking path.

### 5.2 Newly discovered P2 finding — multi-block chunks still claim false contiguous ranges

**Severity:** P2 — blocking under the acceptance rules.

Using the actual chunker with two valid source blocks:

```ts
blocks = [
  { text: "alpha", charStart: 0,  charEnd: 5  },
  { text: "beta",  charStart: 10, charEnd: 14 }
]
pageSnapshot = "alpha     beta"
targetTokens = 100, overlapTokens = 0
```

The generated chunk was:

```json
{
  "text": "alpha\nbeta",
  "charStart": 0,
  "charEnd": 14,
  "sourceSlice": "alpha     beta",
  "exact": false
}
```

The chunk text joins blocks with one synthetic newline, but the recorded range spans the original source gap. The range therefore does not delimit the chunk text. The same defect occurs when source blocks are adjacent with a space instead of a newline, and in general whenever the source gap between blocks is not exactly the single `\n` inserted by `buildStreamTokens`.

Root cause: chunk construction still takes:

```ts
charStart = first.pageStart;
charEnd   = last.pageEnd;
```

without verifying that the source offsets of adjacent tokens/blocks advance by exactly the characters represented in the combined chunk text. `splitOversizedTable` was made conservative for repeated headers, but the general multi-block path was not.

This finding is pre-existing rather than introduced by the remediation, but it remains within the P2 acceptance invariant:

- every non-null offset pair must accurately identify the corresponding contiguous source text;
- a non-contiguous synthetic text must not claim a contiguous source range.

T3-2 does not enforce that extraction block ranges tile the page snapshot with exactly one newline between blocks; offset validation against page text was explicitly deferred to T3-4/T3-8. Therefore T3-3 cannot currently rely on that undocumented assumption.

### 5.3 P2 result

- **Original repeated-header table finding:** resolved.
- **General multi-block source-offset integrity:** **not fully resolved — blocking P2 finding remains.**

---

## 6. P3-01 — Page provenance constraints

The migration now has:

- unique key `ExtractedPage(workspaceId, extractionRunId, id, pageNumber)`;
- composite FK
  `DocumentChunk(workspaceId, extractionRunId, pageId, pageNumber) →
   ExtractedPage(workspaceId, extractionRunId, id, pageNumber)`;
- CHECK `endPage = pageNumber`.

Direct SQL evidence:

| Probe | Result |
|---|---|
| Insert chunk with page id from page 1 but `pageNumber=99` | Rejected: SQLSTATE `23503`, FK `DocumentChunk_workspaceId_extractionRunId_pageId_pageNumbe_fkey` |
| Insert chunk with `pageNumber=1, endPage=2` | Rejected: SQLSTATE `23514`, CHECK `DocumentChunk_page_range` |
| Insert chunk in Workspace A referencing a page from Workspace B | Rejected: SQLSTATE `23503`, same composite page FK |
| Valid direct insert with matching page and `charStart=null` | Accepted, rowCount 1; NULL survived the read |
| Workspace deletion | Cascaded its pages, chunk sets and chunks to zero rows |

`ExtractedPage` page-number updates remain blocked by the separate T3-2 page immutability guard, so the new ON UPDATE CASCADE path cannot be used to rewrite pinned page identity.

**P3-01 result: PASS.**

---

## 7. P3-02 — Terminal ChunkSet immutability

Direct SQL evidence:

| Probe | Result |
|---|---|
| READY set `updatedAt → 1970-01-01` | Rejected: SQLSTATE `P0001`, `ChunkSet terminal state is immutable (was READY)` |
| FAILED set `updatedAt → 1970-01-01` | Rejected: SQLSTATE `P0001`, `ChunkSet terminal state is immutable (was FAILED)` |
| BUILDING set `updatedAt = updatedAt + 1 second` | Accepted, rowCount 1 |
| READY/FAILED status, error, `finishedAt` changes | Still rejected by the same terminal guard |

The full DB suite additionally exercises BUILDING → READY/FAILED completion, parent locking, concurrent completion and write-after-READY rejection.

**P3-02 result: PASS.**

---

## 8. Idempotency and versioning

Independent runtime results against disposable PostgreSQL:

| Check | Result |
|---|---|
| `CHUNKER_VERSION` | `t3-3.2` |
| Pre-existing `t3-3.1` READY set followed by default `t3-3.2` build | New set created; `reused=false`; old set not reused |
| Identical `t3-3.2` version/config rebuild | Same set reused; `reused=true` |
| Different budget/config | New set with different `configHash` |
| Two concurrent identical builds | Same `ChunkSet.id`; exactly one `reused=false` and one `reused=true` |
| Concurrent activation of two READY sets | Both activations fulfilled; final active pointer referenced one READY set consistently |
| Advisory lock key | Includes workspace, version, run, chunker version and config hash |
| Documentation | `CHUNKER_VERSION` comment requires a bump for any output-affecting change; the remediation report documents the same invariant |

**Idempotency/versioning result: PASS.**

---

## 9. Regression and architectural checks

The previous audit's verified areas were re-exercised by the full suites and direct inspection:

| Area | Result |
|---|---|
| Workspace tenant isolation | PASS — existing DB suites |
| ChunkSet lifecycle / terminal immutability | PASS |
| `activeChunkSetId` integrity | PASS |
| Active `ExtractionRun` consistency | PASS |
| BUILDING parent lock / chunk write serialization | PASS |
| Concurrent build / activation | PASS |
| Extraction-versus-chunk activation | PASS |
| Failure-versus-success races | PASS |
| Transaction / deferred rollback | PASS |
| Search vector generation and immutability | PASS |
| Observability events and no text leakage | PASS |
| Fresh migration | PASS |
| T3-2 → T3-3 upgrade | PASS |
| Prisma migration drift | PASS |

The amended T3-3 migration did not break the full `packages/db` or `apps/web` suites.

---

## 10. Test execution results

All commands were executed against disposable databases. Guards were inspected before running; database names contained the required tokens.

| Command / check | Actual result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | **16 files / 142 tests passed** |
| Core independent scenario script | **All deterministic P1/P2 table scenarios passed; one new multi-block offset check failed** |
| Core randomized property script | **400/400 generated layouts passed P1 table/coverage/advance checks** |
| DB-gated `packages/db` suite | **27 files / 267 tests passed, 0 failed, 0 skipped** |
| DB-gated `apps/web` suite | **166 files / 1,366 tests passed, 0 failed, 0 skipped** |
| Fresh migration | **59 applied, 0 failed** |
| Upgrade from T3-2 baseline | **58 → 59 applied, 0 failed** |
| `prisma migrate status` after fresh/upgrade | **Database schema is up to date** |
| `prisma migrate diff` after fresh/upgrade | **No difference detected** |
| `prisma validate` | **valid** |
| `prisma generate` | **client generated** |
| `pnpm -r lint` | **4/4 projects passed** |
| `pnpm build` | **success; Next.js production build completed** |
| `git diff --check` | **clean** |

Direct PostgreSQL probes are listed in sections 6–8.

---

## 11. Scope and documentation

- No embedding generation was added.
- No Qdrant integration was added.
- No retrieval/RAG implementation was added.
- No entity extraction or semantic graph implementation was added.
- No second queue or worker was introduced.
- T3-3 remains within its approved scope.
- Section-boundary chunk splitting remains a documented P3 limitation.
- The token estimator, single-page model, header-only oversized-table behavior and terminal metadata semantics remain documented limitations.

The remediation report accurately describes the P1/P2 table fix and P3 hardening, but it does not disclose the multi-block contiguous-range assumption identified in section 5.2.

---

## 12. Remaining limitations and new finding

1. **P2 (blocking, newly discovered):** multi-block chunks may claim a contiguous `charStart..charEnd` range that does not exactly delimit the chunk text when source block ranges are not separated by exactly the synthetic newline inserted by the chunker.
2. **P3-03:** section-boundary chunk splitting is not implemented; headings may appear mid-chunk when overlap pulls preceding content forward, and `sectionPath` reflects the first content token.
3. **Heading plus atomic table may exceed the numeric target** by the heading length. No rows are lost.
4. **A header-only table larger than the target** is hard-split with bounded but possible overshoot.
5. **Token counting is a deterministic heuristic**, not model-exact tokenization.
6. **Single-page blocks only**; T3-3 emits `endPage = pageNumber`.
7. **Non-contiguous synthetic table pieces use `null` offsets**, which downstream citation/highlighting code must treat as “no exact span”.

---

## 13. Confirmation

No implementation file, test, migration, configuration or existing documentation was modified by this audit. The only repository file created is:

`docs/architecture/T3-3-FOLLOW-UP-INDEPENDENT-ACCEPTANCE-AUDIT.md`

No commit, push, pull request, merge, tag or other Git release operation was performed.
