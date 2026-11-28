# P3-T02 — Server-side Visibility Read Enforcement: Implementation Report

**Status:** `P3-T02 COMPLETE WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-11-26
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Task:** P3-T02 only. P3-T03–P3-T05 were not started.

---

## 1. Objective and approved scope

From `P3-ROADMAP.md` §2 P3-T02:

1. Make `PERSONAL` content author-only for reads, enforced in SQL (D-02a, D-02e).
2. Provide central read predicates/helpers and apply them to annotation reads, comment reads, paper-page server data, and counts/aggregates.
3. Comments derive effective visibility from their annotation thread; paper-level threads default to `WORKSPACE`.
4. Make the `paper_viewer_view` cookie a UI-only lens that cannot hide or reveal content.
5. No schema change, no share endpoint, no unshare, no moderation changes, no activity, no `Note`/`Finding`, no snapshots, no UI redesign.
6. Unauthorized reads are concealed as `404`; OWNER/ADMIN get no override; cross-workspace reads stay isolated.

The nine non-blocking P3-T01 audit observations were left untouched: none is a P3-T02 dependency.

---

## 2. Initial Git state (preservation evidence)

Captured before edits:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 64 |
| Deleted tracked | 3 |
| Untracked entries | 90 |
| Untracked expanded files | 188 |
| `git diff --check` | clean |

No reset, clean, stash, branch switch, commit, or push was performed.

---

## 3. Architectural decisions

### 3.1 Central predicate module in `packages/core`

Added `packages/core/src/visibility.ts` with two pure structural `where` builders:

```ts
visibleAnnotationWhere(userId) -> { OR: [{ visibility: "WORKSPACE" }, { authorId: userId }] }
visibleCommentWhere(userId)   -> { OR: [{ annotationId: null }, { annotation: visibleAnnotationWhere(userId) }] }
```

Rationale:

- **Core, not DB:** predicates are pure domain rules and stay free of a Prisma dependency, following the existing `permissions.ts`/`labels.ts` convention. Exported as `@paper-viewer/core/visibility` via `packages/core/package.json`.
- **Role-independent:** the builders take only the viewer's id. There is no role argument, so OWNER/ADMIN cannot accidentally gain an override (D-02a).
- **Prisma-compatible by structure:** `CommentWhereInput` accepts `annotation: AnnotationWhereInput`; the returned shape is accepted directly by Prisma without casts (verified by typecheck and DB tests).
- **Comment inheritance without a column:** `annotationId = null` means paper-level `WORKSPACE`; otherwise the comment's `annotation` relation filter applies the annotation predicate to the whole thread (replies inherit `annotationId`).

### 3.2 Tenancy stays in the caller

The visibility predicate is orthogonal to tenancy. Routes still scope with `requireCurrentUser()` → `user.workspaceId` and the existing `workspacePaperExists` checks. A non-member therefore still gets `404`, and `PERSONAL` remains "personal within a workspace".

### 3.3 The cookie is a lens, never an access control

`apps/web/lib/view-mode.ts` documentation now states explicitly that the `paper_viewer_view` cookie is a UI-only lens over already-scoped SQL results. The existing post-fetch "mine" narrowing remains only as a UI convenience; it can no longer reveal content because SQL has already removed unauthorized rows.

### 3.4 Write paths intentionally unchanged

PATCH/DELETE annotation/comment helpers still use their existing lookup and `canDeleteAnnotation`/`canModifyComment` predicates. Narrowing moderation of another member's `PERSONAL` content is explicitly P3-T03, so it was not implemented here. The static guard documents this boundary.

---

## 4. Implemented functionality and modified files

### 4.1 New files

| File | Purpose |
|---|---|
| `packages/core/src/visibility.ts` | Central read-visibility predicates (P3-T02) |
| `packages/core/tests/visibility.test.ts` | Unit tests for predicate shape, viewer scoping, no role override |
| `packages/db/tests/visibility-enforcement.db.test.ts` | Disposable-DB SQL-level matrix (roles, threads, counts, tenant scope) |
| `apps/web/app/api/papers/[paperId]/annotations/route.test.ts` | Route test: predicate passed to Prisma; cookie lens cannot reveal another member's PERSONAL row |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/area-image/route.test.ts` | Route test: screenshot GET returns 404 for hidden PERSONAL annotation |

### 4.2 Modified files

| File | Change |
|---|---|
| `packages/core/package.json` | Added `./visibility` export |
| `packages/db/package.json` | Added `test:visibility-enforcement-db` script |
| `apps/web/app/api/papers/[paperId]/annotations/route.ts` | GET applies `visibleAnnotationWhere(user.id)` in Prisma `where`; cookie lens re-documented as UI-only |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/area-image/route.ts` | GET applies `visibleAnnotationWhere(user.id)` so a guessed id cannot expose a hidden screenshot |
| `apps/web/app/(dashboard)/papers/[paperId]/page.tsx` | Paper-level comment query applies `visibleCommentWhere(user.id)` |
| `apps/web/app/api/workspace/labels/route.ts` | `_count.annotationLinks` filtered by `visibleAnnotationWhere(user.id)` so usage counts cannot leak hidden annotations |
| `apps/web/lib/view-mode.ts` | Documented cookie as UI-only and not a security boundary |
| `packages/db/tests/annotation-visibility.test.ts` | Replaced the P3-T01 "no app reads visibility" guard (which P3-T02 intentionally retires) with a repository guard requiring central-helper usage in every contribution read module, plus a cookie-documentation assertion. All schema/migration shape assertions retained. |

No schema, migration, audit report, or P3-T01 implementation report was modified.

### 4.3 Route inventory (completion definition)

| Read path | Enforcement |
|---|---|
| `GET /api/papers/[paperId]/annotations` | `visibleAnnotationWhere` in Prisma `where`; nested comments inherit the visible annotation's visibility |
| `GET /api/papers/[paperId]/annotations/[annotationId]/area-image` | `visibleAnnotationWhere` in Prisma `where`; hidden row → `404` |
| `GET /papers/[paperId]` (server component) | Paper-level `comment.findMany` uses `visibleCommentWhere`; paper-level threads default `WORKSPACE` |
| `GET /api/workspace/labels` | Filtered `_count.annotationLinks` using `visibleAnnotationWhere` |
| `POST /api/papers/[paperId]/annotations` | Returns only the newly created annotation (default `WORKSPACE`, authored by caller) — no pre-existing content |
| `POST /api/papers/[paperId]/comments` | Returns only the newly created comment by the caller |
| Annotation/comment PATCH/DELETE detail helpers | Write-path narrowing is P3-T03; PATCH is author-only and DELETE returns no artifact body |

There is no direct annotation/comment GET detail route in this codebase; direct-id concealment is covered by the area-image route and by the DB matrix's `findFirst` tests. No `prisma.annotation.count`, `comment.count`, `aggregate`, `groupBy`, or raw SQL annotation read exists in production code.

---

## 5. Database changes

None. `packages/db/prisma/schema.prisma` and all migrations are unchanged. P3-T02 adds only `where` predicates at query time.

Verification:

- `prisma validate` → valid.
- 36 migrations found; `prisma migrate status` → up to date.
- `prisma migrate diff --from-url <migrated DB> --to-schema-datamodel <schema>` → empty.
- Migration count unchanged at 36; no new migration directory.

---

## 6. Tests and results

### 6.1 Tests added

- **Core unit (4):** predicate shape, no role override, paper-level comment default, per-viewer scoping.
- **DB matrix (6):** author sees own `PERSONAL` + all `WORKSPACE`; member/admin/owner cannot see another's `PERSONAL` (no override); tenant isolation; comment thread inheritance and paper-level default; direct `findFirst` returns `null` for hidden content; label usage counts scoped by visibility.
- **Web route (6):** predicate passed to Prisma, hidden rows absent from list, `mine` cookie cannot reveal another member's `PERSONAL` row even with a reply by the caller; area-image applies the predicate and returns `404` for hidden content while still serving `WORKSPACE` and own `PERSONAL`.
- **Repository guard (+1 test, updated 1):** every contribution read module uses a central helper; view cookie documented as UI-only.

### 6.2 Exact results

| Suite | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | 11 files, 74 passed (was 70; +4) |
| `pnpm --filter @paper-viewer/web test` | 70 files, 700 passed (was 694; +6) |
| `pnpm --filter @paper-viewer/db test` | 8 passed / 7 skipped files; 34 passed, 82 skipped (was 33/76) |
| `pnpm --filter @paper-viewer/storage test` | 2 passed |
| Full workspace `pnpm -r test` | **810 passed, 82 skipped** |
| `test:visibility-enforcement-db` (disposable DB, run twice) | 6/6 passed both times |
| P3-T01 `test:visibility-db` | 6/6 passed |
| P2 `test:topic-db` | 17/17 passed |
| P2 `test:topic-graph-db` | 29/29 passed |
| P2 `test:paper-topics-db` | 8/8 passed |
| P2 DB suites | run sequentially against the same disposable DB |
| `pnpm -r lint` (core, storage, db, web) | all four passed |
| `prisma validate` / `migrate status` / `migrate diff` | valid / up to date / empty |
| `git diff --check` | clean |

The DB test used `paper_viewer_p3t02_audit_test`, explicitly disposable (`test` in the name) and distinct from `DATABASE_URL`; the test itself asserts that guard. Pre-existing P3-T01 and P2 databases were not touched.

---

## 7. Known limitations

1. **Playwright/E2E not run.** No live app stack was started. P3-T02 changes no UI component or route contract; the web unit tests and DB matrix cover the enforced behavior. Existing annotation/comment E2E specs were not executed.
2. **Full Next.js production build not run.** All package typechecks pass; no page structure or bundling changed.
3. **DB matrix is gated.** `test:visibility-enforcement-db` requires `P3_T02_TEST_DATABASE_URL` and a migrated disposable database; it is intentionally not part of the default CI run, consistent with the P3-T01/P2 DB-suite convention.
4. **No direct annotation/comment detail GET exists.** Concealment is proven by the area-image route and direct-id DB `findFirst` queries rather than by a nonexistent route.
5. **Write-path moderation narrowing is deferred to P3-T03.** OWNER/ADMIN can still delete another member's `PERSONAL` annotation/comment through PATCH/DELETE routes; that is the next task's explicit scope and was not changed here.
6. **No R-06/D-11 work.** No snapshots, nullable author, FK change, archive representation, share, unshare, activity emission, or contribution table was introduced.

---

## 8. Remaining work (not started)

- **P3-T03:** moderation narrowing (`canDeleteAnnotation`/`canModifyComment` visibility awareness; `404` for `PERSONAL` moderation).
- **P3-T04:** visibility propagation into activity/audit.
- **P3-T05:** explicit share endpoint (`PERSONAL → WORKSPACE`, `sharedAt`, audit/activity, idempotency).
- Later tasks (contribution listing, UI, digest/search propagation) remain gated as documented in the roadmap.

---

## 9. Final Git state and preservation verification

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 68 (64 pre-existing + 4 previously-clean files touched by T02) |
| Deleted tracked | 3 (unchanged) |
| Untracked entries | 95 |
| Untracked expanded files | 194 (188 at start + 5 new T02 files + this report) |
| `git diff --check` | clean |
| Commit / push / branch switch / reset / clean / stash | none |
| Schema / migration / P3-T01 reports modified | none |

The 4 newly-modified tracked files are exactly `annotations/route.ts`, its `area-image/route.ts`, `workspace/labels/route.ts`, and `lib/view-mode.ts`. The other T02-edited tracked files (`papers/[paperId]/page.tsx`, `core/package.json`, `db/package.json`) were already part of the pre-existing working tree. The 5 new untracked files are the two core files, the DB matrix test, and the two route tests. `apps/web/tsconfig.tsbuildinfo` was regenerated by typechecking; it is git-ignored.

All pre-existing user changes remain intact. No unrelated file was modified.

**P3-T02 implementation and report are complete. P3-T03 has not been started.**
