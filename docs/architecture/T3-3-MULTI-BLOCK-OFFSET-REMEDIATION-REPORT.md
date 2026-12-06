# T3-3 Multi-Block Source Offset Integrity Remediation Report

**Status:** **REMEDIATED AND VERIFIED (local).** Not independently re-audited.
**Date:** 2026-12-06
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Base:** `ac24188764fbfebff756b571da1d9b8b14d8aab1` (`origin/main`, T3-2 merge)
**Scope:** The multi-block source-offset P2 finding in `T3-3-FOLLOW-UP-INDEPENDENT-ACCEPTANCE-AUDIT.md`.
**Git state:** all changes remain uncommitted and unpushed. No commit, push, PR, merge or tag was performed.

---

## 1. Root cause

Chunk construction previously took the chunk source range directly from the first
and last contributing tokens:

```ts
charStart = first.pageStart;
charEnd = last.pageEnd;
```

That is only correct when the complete generated chunk text is an exact contiguous
slice of the pinned page snapshot. It is false when:

- the chunk spans multiple extraction blocks;
- the chunker inserts a synthetic `\n` between blocks;
- the original source has a different separator or a larger gap;
- content between blocks is omitted;
- the chunk contains a repeated synthetic header or another non-source prefix.

The follow-up audit reproduced this with:

```text
Source snapshot: alpha     beta
Blocks:          alpha [0, 5], beta [10, 14]
Generated text:  alpha\nbeta
Old range:       0..14
Old slice:       alpha     beta  (not equal to generated text)
```

---

## 2. Exact fix

### 2.1 Source-contiguity rule

A chunk now receives non-null offsets only when all of the following hold:

1. Every token in the window has non-null `pageStart`/`pageEnd`.
2. Every token's source length equals its generated-text length.
3. Every adjacent token pair has the same source gap and generated-text gap.
4. The source offsets never move backwards.
5. When a page snapshot is supplied, the exact source slice
   `source.slice(charStart, charEnd)` equals the generated chunk text.

If any condition fails, the chunk stores:

```ts
charStart = null;
charEnd = null;
```

The implementation never infers a range from minimum start and maximum end.

### 2.2 Optional page snapshot input

`chunkExtractionBlocks` now accepts an optional page snapshot:

```ts
pageTexts?: Array<{ pageNumber: number; text: string }>
```

`ChunkPageText` is exported from `packages/core/src/chunking.ts`. The public
chunker API remains backward compatible; the new field is optional.

- With a page snapshot, multi-block chunks can keep offsets when the generated
  text is an exact source slice.
- Without a page snapshot, multi-block chunks conservatively use `null`, because
  their inter-block separator cannot be proven exact. Single-block chunks remain
  eligible for offsets from their own block text/offset mapping.

### 2.3 Database pipeline

`buildChunkSetFromExtractionRun` now loads `ExtractedPage.text` with each source
block and passes the page snapshots into `chunkExtractionBlocks`. The persisted
chunk offsets therefore come from the actual pinned page snapshot, not from a
minimum/maximum inference.

No schema or migration change was needed.

### 2.4 Repeated headers, hard splits and synthetic text

- A contiguous first oversized-table piece remains eligible for a non-null range.
- A repeated-header piece has `null` token offsets and therefore stays `null`.
- A hard-split row with a prefixed header is explicitly stored with `null` offsets.
- Any window containing a `null` token offset becomes a `null` chunk range.

### 2.5 Versioning

The algorithm change can alter offsets and `chunkKey`, so `CHUNKER_VERSION` was
bumped from `t3-3.2` to `t3-3.3`. Older READY generations are not reused for the
new algorithm.

---

## 3. Regression tests

`packages/core/tests/chunking.test.ts` now has **26 tests** (9 new). New coverage:

1. Exact audit reproduction: `alpha     beta`, blocks `alpha [0,5]` and
   `beta [10,14]`, generated `alpha\nbeta` → `charStart=null`, `charEnd=null`.
2. Contiguous source blocks with exact newline separator:
   `alpha\nbeta` → `charStart=0`, `charEnd=10`, exact slice.
3. Heading + paragraph forming one exact source range → non-null exact slice.
4. Source whitespace separator (`alpha beta`) → `null`.
5. Omitted content between blocks (`alpha HIDDEN beta`) → `null`.
6. Adjacent blocks requiring a synthetic newline (`alphabeta`) → `null`.
7. Single-block chunk with valid page offsets → non-null exact slice.
8. Hard-split row with repeated synthetic header → all pieces `null`.
9. Multi-block chunk without a supplied page snapshot → conservative `null`.
10. Existing repeated-header oversized-table test now supplies the page snapshot
    and asserts every non-null range is an exact source slice.

Every non-null range in the new tests is checked with:

```ts
Array.from(sourceSnapshot).slice(charStart, charEnd).join("") === chunk.text
```

`packages/db/tests/chunk-persistence.db.test.ts` now has **15 tests** (1 new). It
persists and reads:

- a non-contiguous multi-block chunk with `charStart=null`, `charEnd=null`;
- a contiguous multi-block chunk with `charStart=0`, `charEnd=10` and exact
  source-slice equality.

---

## 4. Downstream nullable-offset compatibility

Repository-wide search for chunk source offsets found:

- `packages/core/src/chunking.ts` — producer; nullable by type.
- `packages/db/src/chunking.ts` — persistence; passes nullable values through.
- `apps/web/lib/retrieval.ts` — declares its own offsets as `number | null` and
  handles `null` without substituting zero.
- No T3-3 citation/highlighting consumer of `DocumentChunk.charStart` /
  `charEnd` exists yet. T3-7/T3-8 must handle the unavailable-range case
  explicitly when they consume these fields.

No code path replaces `null` with zero or another fabricated position.

---

## 5. Verification performed

All database tests ran against disposable PostgreSQL databases whose names
contained the required guard tokens (`test`, `t3_3`, `p3t01_upgrade`). Guards were
inspected before running destructive suites.

| Check | Actual result |
|---|---|
| Core test suite | **16 files / 151 tests passed** |
| Targeted T3-3 DB tests (`chunk-persistence.db`, migration static) | **25 tests passed** |
| DB-gated `packages/db` suite | **27 files / 268 tests passed, 0 failed, 0 skipped** |
| DB-gated `apps/web` suite | **166 files / 1,366 tests passed, 0 failed, 0 skipped** |
| Fresh migration | **59 applied, 0 failed** |
| Upgrade from T3-2 baseline | **58 → 59 applied, 0 failed** |
| `prisma migrate status` (fresh/upgrade) | **Database schema is up to date** |
| `prisma migrate diff` (fresh/upgrade) | **No difference detected** |
| `prisma validate` | **schema valid** |
| `prisma generate` | **client generated** |
| `pnpm -r lint` | **4/4 projects passed** |
| `pnpm build` | **success; Next.js production build completed** |
| `git diff --check` | **clean** |

No schema or migration changed in this remediation; fresh/upgrade checks were
re-run to confirm the existing migration path remains intact.

---

## 6. Remaining limitations

1. **Richer multi-range source mapping is not implemented.** A chunk still has a
   single `charStart`/`charEnd` pair. Non-contiguous chunks use `null`; a future
   model could store multiple source ranges or an explicit header reference.
2. **Callers that omit page snapshots get conservative multi-block `null`s.** The
   DB pipeline supplies `ExtractedPage.text`; direct chunker callers must pass
   `pageTexts` to retain provable multi-block offsets.
3. **Section-boundary splitting remains a P3 limitation.** Headings may appear
   mid-chunk when overlap pulls preceding content forward.
4. **Heading plus atomic table may exceed the numeric target** by the heading
   length. No rows are lost.
5. **Header-only tables larger than the target** remain a pathological overshoot.
6. **Token counting remains a deterministic heuristic**, not model-exact.
7. **Single-page blocks only**; T3-3 emits `endPage = pageNumber`.

---

## 7. Git release confirmation

No Git release operation was performed:

- no commit;
- no push;
- no pull request;
- no merge;
- no tag.

All changes remain in the working tree, uncommitted and unpushed, for the next
read-only independent acceptance audit.
