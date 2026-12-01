# P3-T06 — Combined-Filter Defect Fix Report

**Status:** `FIXED — REGRESSION COVERED` (Stage 1 deliverable).
**Date:** 2026-11-28
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged; no commit, push, reset, clean, stash or branch switch)

> **Ownership (Decision C):** the `paperId + topicId` intersection defect belongs to **P3-T06** and is fixed here, before T06 is formally marked complete. No backend contract, authorization, schema, migration or unrelated query behavior was changed.

---

## 1. Defect and trace

`apps/web/lib/contributions.ts` resolved the topic subtree into `topicPaperIds` but then composed the effective paper constraint as:

```ts
const paperConstraint = paperId ?? (topicPaperIds === undefined ? undefined : topicPaperIds);
const paperWhere = paperConstraint === undefined ? {} : { paperId: { in: [paperConstraint].flat() } };
```

Because `??` short-circuits when `paperId` is present, `topicPaperIds` was computed (including topic-subtree and workspace-scoped queries) but **silently discarded**. Both the annotation read and the top-level comment read consumed the resulting `paperWhere`, so every combination of `paperId` + `topicId` returned contributions for the explicit paper even when it lay outside the topic subtree. Cursors were applied under `AND` and did not mask this composition error.

## 2. Reproduction (before the fix)

Two new regression tests were run against the **unmodified** implementation using a disposable PostgreSQL database (`paper_viewer_p3t06_test`, 37 migrations applied). Both failed, confirming the defect against the actual query implementation, not merely a model of it:

| Test (before fix) | Result | Observed |
|---|---|---|
| Unit: both filters with a non-matching paper → empty page, no artifact reads | **FAIL** | annotation `findMany` called once; unexpected rows |
| Real PostgreSQL: `topicId=T_ROOT&paperId=P2` → empty page | **FAIL** | 2 rows returned (P1/P2 contributions) instead of `[]` |

Baseline before any change: 48/48 targeted tests passed. With the reproduction tests added and the buggy code still in place: **2 failed, 48 passed** (50 total).

## 3. Correction applied

`apps/web/lib/contributions.ts` (single composition site shared by both read paths):

```ts
let effectivePaperIds: string[] | undefined;
if (paperId === undefined) {
  effectivePaperIds = topicPaperIds;
} else if (topicPaperIds === undefined) {
  effectivePaperIds = [paperId];
} else {
  effectivePaperIds = topicPaperIds.filter((candidate) => candidate === paperId);
}
if (effectivePaperIds !== undefined && effectivePaperIds.length === 0) {
  return { items: [], nextCursor: null, limit: take };
}
const paperWhere = effectivePaperIds === undefined ? {} : { paperId: { in: effectivePaperIds } };
```

Semantics:

- `paperId` only → `{ in: [paperId] }`.
- `topicId` only → `{ in: topicPaperIds }` (active subtree papers, deduplicated).
- both → `topicPaperIds ∩ {paperId}`; an empty intersection short-circuits to an empty page **without annotation/comment/count artifact reads** and without revealing existence.
- neither → no paper constraint, as before.

## 4. Invariants preserved

- **Central visibility predicates:** `visibleAnnotationWhere(viewerId)` / `visibleCommentWhere(viewerId)` remain inside each read call and are stacked with the corrected `paperWhere` (verified by unit and real-DB tests).
- **Workspace scoping:** `workspaceId` unchanged on every read; topic-subtree resolution remains workspace-scoped.
- **Cursor pagination & ordering:** keyset predicate still composed under `AND`; ordering `(createdAt DESC, id DESC, artifactType ASC)` and cursor encoding unchanged.
- **No raw SQL / no helper bypass:** fix is Prisma `where` composition only; no new DB access path.
- **Response contract:** unchanged (`items`, `nextCursor`, `limit`; same item fields; same error codes/statuses).
- **Schema/migrations/authorization:** untouched.

## 5. Regression coverage added

| # | Case | Unit (`contributions.test.ts`) | Real PostgreSQL (`route.contributions.db.test.ts`) |
|---|---|---|---|
| 1 | `paperId` only | ✓ | ✓ (pre-existing filter test) |
| 2 | `topicId` only | ✓ | ✓ (pre-existing subtree test) |
| 3 | both, matching paper | ✓ (annotation + comment) | ✓ (annotation + comment) |
| 4 | both, non-matching paper | ✓ (empty + no reads) | ✓ (empty, 200, null cursor) |
| 5 | empty topic subtree | ✓ (also with `paperId`) | ✓ (pre-existing archived-topic case) |
| 6 | visibility predicates with both filters | ✓ (asserts central `OR` on both branches) | ✓ (PERSONAL author-only for member vs owner; no leak via comment threads) |
| 7 | cursor pagination with both filters | ✓ (cursor composed under `AND`) | ✓ (page-through at `limit=1`: no duplicates, all pages filtered, no personal leak) |

Both artifact paths (annotation and top-level comment) are covered in every applicable case.

## 6. Stage 1 verification result

| Command | Result |
|---|---|
| `vitest run contributions.test.ts route.test.ts route.contributions.db.test.ts` (with `P3_T06_TEST_DATABASE_URL` set to the disposable DB) | **3 files, 59 tests passed** (29 unit + 9 route + 21 real-DB) |
| `git diff --check` | clean |

The defect is demonstrably fixed. Stage 2 (comprehensive verification) may proceed.
