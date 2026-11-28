# P3-T06 — Implementation Report

**Status:** `COMPLETE WITH DOCUMENTED LIMITATIONS` (authoritative completion record in §14; originally `IMPLEMENTED — VERIFIED`). The remaining limitations are listed in §10 and are retained verbatim; none is removed or concealed. P3-T07 implementation is now authorized and tracked in `P3-T07-IMPLEMENTATION-REPORT.md`.
**Date:** 2026-11-28 (completion record and combined-filter correction added 2026-11-28)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged; no commit, push, reset, clean, stash, or branch switch)

---

## 1. Approved decisions used

Recorded in `P3-PRODUCT-DECISIONS.md` §0 and §2.7 (Product Owner, 2026-11-28); roadmap gate resolved in `P3-ROADMAP.md` §2 T06/§4; readiness outcome recorded in `P3-T06-READINESS-REPORT.md` §0.

| Decision | Approved policy applied in T06 |
|---|---|
| **D-15 / D-15.1** | No `Contribution` table and no second canonical representation; the view is derived from canonical artifacts at read time. |
| **D-15.2** | Canonical set is workspace-visible annotations and workspace-visible top-level comments (`parentId IS NULL`) only. Replies-as-rows, Notes, Findings, Reading Reports, reading/saved-paper interactions and system/AI artifacts are excluded. `type` accepts only `annotation` and `comment`. |
| **D-15.3** | No `ReadingStateRecord`, reading event, reading count, filter or metadata is read or returned. No reading interaction can become a contribution. |
| **D-15.4** | Artifact-lifetime visibility; no time-window filter, no `createdAt >= now() - 12 months`, no Activity reads, no new retention/purge behavior. Archived-paper contributions remain listed under existing visibility semantics (see §10). |
| **D-15.6** | Replies are aggregated as visibility-filtered `replyCount` on the parent row; no reply rows, reply type, reply-only filter or reply-level deep link. |
| **D-11 product policy / D-02d** | Unchanged. No unshare, no visibility transition, no modification of archived/departed-member semantics. |

## 2. Authoritative requirements

Source: `P3-ROADMAP.md` §2 P3-T06 (lines 140–154), plus `P3-T06-READINESS-REPORT.md`, `P3-T06-PRODUCT-DECISIONS-REVIEW.md`, `P3-DOMAIN-MODEL.md` §3.9, and P3-T01–T05 implementation reports. Implemented: read-only `GET /api/w/[workspaceId]/contributions`; visibility-filtered derivation; `paperId`, `topicId` (active subtree), `memberId`, `type`, `cursor`, `limit` (cap 100); author attribution, visibility, paper/topic ids, reply count, deep links; active-member authorization with cross-workspace `404` and archived-workspace read; no stored table, no writes, no Activity-only reconstruction, no export, no UI.

## 3. Implemented query architecture

`apps/web/lib/contributions.ts`:

- Two bounded Prisma `findMany` queries (`Annotation` and top-level `Comment`) ordered by `createdAt DESC, id DESC`, each with `take: limit + 1`. Rows are merged in memory (at most `2 × (limit + 1)`) and sorted by `(createdAt, id, artifactType)` for a deterministic cross-type order.
- **SQL-level predicates:** every annotation/comment read — including both filtered `groupBy` counts — calls `visibleAnnotationWhere(viewerId)` / `visibleCommentWhere(viewerId)` **inside the read call's own argument span**, satisfying the P3-T02-R1 static guard. The keyset cursor predicate is composed under `AND` so it can never overwrite the central visibility `OR` (a real defect found and fixed by the PostgreSQL test in Stage 4).
- **Topic filter:** `getTopicSubtreeIds(db, { workspaceId, topicId })` (active-only; archived root/descendants excluded), then `WorkspacePaperTopic` → paper ids. An empty subtree returns an empty page without artifact reads. Unknown topic maps to the standard `TopicGraphError` 404 response.
- **Batched derived data:** one `WorkspacePaperTopic` query for `topicIds`, one `Paper` query for titles, two `Comment.groupBy` queries for counts. Constant query count (≤ 7 per request), no N+1.
- **Cursor:** canonical base64url JSON `{v: 1, createdAt, id, artifactType}`; strict shape/date/type validation plus canonical re-encode check; malformed or tampered cursors → 400 `INVALID_INPUT`. Keyset `OR` includes a type tie-break for the rare same-id/same-timestamp case across artifact tables.
- **No reading/Activity/content reads:** the module never touches `ReadingStateRecord`, `Activity`, `AuditEvent`, `body`, `quotedText`, `areaImage`, or `position`.
- **Reply counts:** annotation rows count all visible comments in their thread (`annotationId = row.id`); top-level comment rows count visible direct replies (`parentId = row.id`). Both use `visibleCommentWhere`.

## 4. API contract

`GET /api/w/[workspaceId]/contributions`

Query parameters:

| Parameter | Type | Behavior |
|---|---|---|
| `paperId` | string | Exact paper id within the authorized workspace. |
| `topicId` | string | Topic id plus active descendants via `WorkspacePaperTopic`; archived topics excluded; unknown → 404 `TOPIC_NOT_FOUND`. |
| `memberId` | string | Top-level artifact author id. |
| `type` | `annotation` \| `comment` | Approved D-15.2 artifact types only; invalid → 400. |
| `cursor` | opaque string | Canonical cursor from `nextCursor`; invalid → 400. |
| `limit` | integer | Default 50; lower bound 1; **capped at 100**; non-integer/≤0 → 400. |

Success (200):

```json
{
  "items": [
    {
      "id": "string",
      "artifactType": "annotation | comment",
      "paperId": "string",
      "paperTitle": "string | null",
      "topicIds": ["string"],
      "author": { "id": "string", "name": "string | null" },
      "visibility": "PERSONAL | WORKSPACE",
      "createdAt": "ISO-8601",
      "deepLink": "/papers/{paperId}?workspaceId={workspaceId}&artifact={type}&artifactId={id}",
      "replyCount": 0
    }
  ],
  "nextCursor": "string | null",
  "limit": 100
}
```

No `total` (would leak hidden existence), no excerpt/body/quoted text, no snapshot field, no share actor, no reading data. Errors: 401 unauthenticated, 404 non-member/cross-workspace/unknown topic, 403 archived workspace writes only (reads allowed), 400 `INVALID_INPUT` for validation failures. Only `GET` is exported from the route module.

`deepLink` is a T06 response-contract convention: an existing paper page URL plus `workspaceId`, `artifact` and `artifactId` parameters. No stable annotation/comment anchor exists in the codebase; T07 renders selection from these parameters. Links point to the thread root, never a reply.

## 5. Visibility and authorization semantics

- `resolveApiWorkspace(workspaceId)` uses **read** context; route id is authoritative; non-members and cross-workspace calls receive 404 with no existence leak; ARCHIVED workspaces remain readable; DELETED workspaces 404.
- `PERSONAL` artifacts are visible only to their author — OWNER/ADMIN get no override. Comment visibility inherits the annotation (`annotationId = null` paper-level threads are `WORKSPACE`) via `visibleCommentWhere`/`effectiveCommentVisibility`.
- Every query is scoped by the route `workspaceId`; topic subtree resolution is workspace-scoped; cross-workspace artifact ids cannot enter the result set.
- No personal data is exposed through `topicIds`, `paperTitle`, `replyCount`, `deepLink`, errors, or status codes.

## 6. Changed files

Added:

- `apps/web/app/api/w/[workspaceId]/contributions/route.ts`
- `apps/web/app/api/w/[workspaceId]/contributions/route.test.ts`
- `apps/web/app/api/w/[workspaceId]/contributions/route.contributions.db.test.ts`
- `apps/web/lib/contributions.ts`
- `apps/web/lib/contributions.test.ts`
- `docs/architecture/P3-T06-IMPLEMENTATION-REPORT.md`

Documentation updated (decision/roadmap synchronization only; no task marked complete):

- `docs/architecture/P3-PRODUCT-DECISIONS.md` (§0, §2.6, new §2.7, §5, §6, §7)
- `docs/architecture/P3-ROADMAP.md` (header, §2 T06, T07/T10 status lines, §4, §5)
- `docs/architecture/P3-T06-READINESS-REPORT.md` (new §0 approval update; historical assessment preserved)

No application code, schema, migration, test, or configuration outside these files was touched. Initial vs final `git status --porcelain -uall` differs only by the five new code/test files (documentation edits are inside pre-existing untracked docs). HEAD and branch unchanged; no commit/push/reset/clean/stash.

## 7. Database changes and migration status

**No schema change and no new migration.** `Contribution` model confirmed absent from `packages/db/prisma/schema.prisma`. Verification used a disposable database `paper_viewer_p3t06_test`; `prisma migrate deploy` applied all 37 existing migrations; `prisma migrate status` reported “Database schema is up to date!”; `prisma validate` reported the schema valid. The test database is disposable and is not part of the repository.

## 8. Tests and exact results

Targeted (final run):

| Command | Result |
|---|---|
| `vitest run app/api/w/[workspaceId]/contributions/route.test.ts lib/contributions.test.ts` | **2 files, 31 tests passed** |
| `P3_T06_TEST_DATABASE_URL=… vitest run 'app/api/w/[workspaceId]/contributions/route.contributions.db.test.ts'` | **1 file, 17 tests passed** (real PostgreSQL, disposable DB) |
| Combined final targeted run | **3 files, 48 tests passed** |

Coverage: unauthenticated/non-member/archived-workspace/cross-workspace/authorized access; WORKSPACE annotations and comments; PERSONAL author-only; owner no override; no reading-state or content fields; cross-workspace isolation; paper/topic/member/type filters and combinations; active topic subtree and archived-topic exclusion; author attribution from current `User`; paper/topic identifiers; deep links; visibility-filtered reply counts with no reply rows; first/subsequent cursor pages, stable order, no duplicates, mid-pagination insert safety, invalid cursor, invalid limits, 100 cap; 240-artifact paging sanity (< 10 s guard).

Full regression (final run with the T06 test DB env set):

| Package | Result |
|---|---|
| `packages/core` | 11 files, **80 tests passed** |
| `packages/storage` | 2 files, **2 tests passed** |
| `packages/db` | 9 files passed / 7 gated skipped; **37 passed, 87 skipped** |
| `apps/web` | 78 files passed / 2 gated skipped; **814 passed, 17 skipped** |
| Total | **933 passed, 104 skipped, 0 failed** |

Static guard `packages/db/tests/annotation-visibility.test.ts`: **10 tests passed** with the new query module in place.

## 9. Verification commands and results

| Check | Command | Result |
|---|---|---|
| Targeted unit/route | `pnpm --filter @paper-viewer/web exec vitest run …` | 31/31 passed |
| Real PostgreSQL | `P3_T06_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run 'app/api/w/[workspaceId]/contributions/route.contributions.db.test.ts'` | 17/17 passed |
| Static guards | `pnpm --filter @paper-viewer/db exec vitest run tests/annotation-visibility.test.ts` | 10/10 passed |
| Typecheck / lint | `pnpm -r lint` (tsc --noEmit in all 4 packages) | all passed, 0 errors |
| Full test suite | `pnpm -r test` | 933 passed, 104 skipped, 0 failed |
| Prisma validate | `pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma` | schema valid |
| Migration status | `prisma migrate deploy` + `prisma migrate status` on disposable DB | 37 migrations applied; up to date |
| Build | `pnpm --filter @paper-viewer/web build` | “Compiled successfully”; route listed as dynamic |
| Whitespace | `git diff --check` | clean |
| Playwright E2E | not run | T06 has no UI; roadmap assigns Playwright flows to T07 |

## 10. Known limitations and T08 dependencies

1. **Author snapshots (T08/R-06).** `author` contains only the current `User.id`/`name`. No `authorNameSnapshot` exists or is fabricated; names of departed users cannot survive account deletion today because `Annotation.author`/`Comment.author` still cascade on user delete. T08 owns snapshots and nullable/non-cascading FKs. T06 introduced no schema change and did not alter deletion semantics.
2. **Archived personal content (T09/D-11 details).** The approved D-11 product policy is retain-and-archive, but its representation/retrieval and admin-visibility details remain unapproved. T06 uses current visibility semantics only; no additional archived rows are synthesized or listed.
3. **Archived papers.** The roadmap does not define a separate rule for `WorkspacePaper.state = archived`; per the product-decisions review, T06 follows existing read semantics and keeps such contributions visible under D-02. No new exclusion was invented.
4. **Deep-link anchors.** No stable annotation/comment URL anchor exists; T06 defines a contract-level format only. Rendering the selection is T07 work.
5. **Reply count granularity.** Counts direct replies on top-level comment rows and all visible thread comments on annotation rows, matching the existing filtered `_count` convention; nested reply descendants are not collapsed into a single total.
6. **Cursor key order.** Ordering uses code-unit comparison of ASCII cuid ids to align with the database keyset predicate; no locale-specific collation dependency is introduced.
7. **Activity pruning.** Contributions do not depend on Activity; no 12-month cutoff exists. This is intentional under D-15.4.

## 11. Independent quality review (Stage 4)

- **Defect found and fixed:** cursor `OR` originally overwrote the visibility `OR` on subsequent pages. Real-DB test exposed PERSONAL rows on page 2; fixed by composing the cursor predicate under `AND`; regression assertions added to both unit and PostgreSQL tests.
- **Hardening:** locale-independent tie-break comparator; empty-topic-subtree short circuit (no artifact reads).
- **Reviewed:** SQL-level visibility on every read, tenant scoping, cursor correctness across types, stable ordering, reply-count isolation, authorization consistency, deep-link validity, constant query count (no N+1), dataset behavior at 240 artifacts, and T07/T08 boundaries. No further P3-T06-scope defects found.

## 12. T07 confirmation (historical — status updated in §14)

**P3-T07 was NOT started at the time of the original report.** No UI, badges, share controls, contribution panel, i18n copy, or Playwright flow was added by T06. The authorization status is updated in §14 after the combined-filter correction and verification below.

---

## 13. Combined-filter correction (2026-11-28) and Stage 2 verification

**Ownership (Product Owner Decision C):** the `paperId + topicId` intersection defect is a T06 correctness defect and was fixed under T06, before formal completion. Details and reproduction evidence: `P3-T06-COMBINED-FILTER-FIX-REPORT.md`.

### 13.1 Correction

`apps/web/lib/contributions.ts` replaced `const paperConstraint = paperId ?? topicPaperIds` with an explicit intersection consumed by both the annotation and top-level comment reads:

```ts
let effectivePaperIds: string[] | undefined;
if (paperId === undefined) effectivePaperIds = topicPaperIds;
else if (topicPaperIds === undefined) effectivePaperIds = [paperId];
else effectivePaperIds = topicPaperIds.filter((candidate) => candidate === paperId);
if (effectivePaperIds !== undefined && effectivePaperIds.length === 0) {
  return { items: [], nextCursor: null, limit: take }; // no artifact reads, no existence leak
}
const paperWhere = effectivePaperIds === undefined ? {} : { paperId: { in: effectivePaperIds } };
```

Central visibility predicates, workspace scoping, cursor composition under `AND`, stable ordering, the response contract, authorization, schema and migrations are unchanged. No raw SQL and no new artifact read path was introduced.

### 13.2 Reproduction before the fix

With the new regression tests added but the old code in place: **2 failed / 48 passed** (50 total) — a unit test (annotation branch was queried for a non-matching paper) and the real-PostgreSQL test (`topicId=T_ROOT&paperId=P2` returned 2 rows instead of an empty page).

### 13.3 Verification after the fix (exact results)

| Check | Command | Result |
|---|---|---|
| Targeted unit | `vitest run lib/contributions.test.ts` | **29 passed** |
| Targeted route | `vitest run app/api/w/[workspaceId]/contributions/route.test.ts` | **9 passed** |
| Real PostgreSQL | `P3_T06_TEST_DATABASE_URL=… vitest run '…/route.contributions.db.test.ts'` | **21 passed** (disposable DB, 37 migrations) |
| Combined targeted | both files above + route test | **3 files, 59 passed** |
| Static visibility guard | `packages/db/tests/annotation-visibility.test.ts` | **10 passed** |
| Typecheck / lint | `pnpm -r lint` (tsc --noEmit × 4 packages) | **all passed, 0 errors** |
| Full repository suite | `P3_T06_TEST_DATABASE_URL=… pnpm -r test` | **944 passed, 104 skipped, 0 failed** (core 80, storage 2, db 37 + 87 skipped, web 825 + 17 skipped) |
| Production build | `pnpm --filter @paper-viewer/web build` | **Compiled successfully** (`BUILD_ID` produced; contributions route dynamic) |
| Whitespace | `git diff --check` | **clean** |

Skipped tests (pre-existing, gated by other env vars; **not** reported as passed): `apps/web/tests` gated files `share/route.share.db.test.ts` (10 tests) and `annotations/route.atomicity.db.test.ts` (7 tests); `packages/db` gated DB suites (87 tests). Playwright E2E was not run for T06 (no UI in T06; roadmap assigns it to T07).

### 13.4 Regression matrix

Seven required cases (paperId only; topicId only; both matching; both non-matching; empty subtree; visibility + both filters; cursor + both filters) are covered on both the annotation and top-level comment paths in `contributions.test.ts` (7 new unit tests) and `route.contributions.db.test.ts` (4 new real-DB tests). All eleven new tests pass after the fix.

---

## 14. Completion record (Stage 3 — 2026-11-28)

**P3-T06 is `COMPLETE WITH DOCUMENTED LIMITATIONS`.** Authorized by Product Owner Decision A. Basis: the combined-filter defect is fixed under T06 (§13); all authoritative T06 acceptance criteria remain satisfied; 944 passed / 0 failed regression, 59 targeted tests, static guard 10/10, typecheck/lint clean, production build succeeded, and `git diff --check` clean. The seven limitations in §10 are **retained verbatim** and remain explicitly documented; none was removed or concealed. No unresolved T06-owned correctness or security defect remains. The authoritative roadmap and decision record are synchronized in `P3-ROADMAP.md` and `P3-PRODUCT-DECISIONS.md`; T07 is authorized to proceed.
