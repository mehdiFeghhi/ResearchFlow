# P3-T02-R1 — Visibility Security Remediation: Implementation Report

**Status:** `P3-T02-R1 IMPLEMENTATION COMPLETE — AWAITING INDEPENDENT RE-AUDIT`
**Date:** 2026-11-27
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Task:** Corrective remediation of the P3-T02 audit findings F-01 … F-04 only.
**Not started:** P3-T03 (moderation narrowing) and all later P3 tasks.
**Audit verdict:** This report does **not** declare the security audit passed. An independent re-audit is required.

---

## 1. Objective and scope

The independent P3-T02 audit returned **FAIL** because direct-id reads in write handlers bypassed the central visibility predicate (F-01), derived counts and status codes leaked protected metadata (F-02), comment creation resolved hidden rows (F-03), and the static guard had material false negatives (F-04).

The remediation applies the existing central predicates from `@paper-viewer/core/visibility` to every direct-id lookup of protected content, keeps moderation permissions unchanged (P3-T03 scope), and hardens the repository guard. No schema, migration, sharing, unsharing, moderation, activity, snapshot, or UI functionality was added.

F-05 (no application path currently creates `PERSONAL` annotations) required no action. The visibility model was not weakened and `PERSONAL` rows remain fully supported by schema, predicates, tests, and future tasks.

---

## 2. Mandatory initial inspection (completed before edits)

1. **Git state:** branch and HEAD matched the expected values; the working tree contained substantial pre-existing changes (68 modified tracked, 3 deleted tracked, 95 untracked entries). A byte-for-byte snapshot of `git status --porcelain=v1` and `git diff --stat` was saved to `/tmp/opencode/p3-t02-r1-initial-git-status.txt` and `p3-t02-r1-initial-diff-stat.txt` before any edit.
2. **P3-T02 implementation report** read in full (204 lines).
3. **P3-T02 audit report** read in full (287 lines).
4. **Exact locations** of F-01–F-04 inspected: comment detail route, comment POST route, annotation detail route, and `packages/db/tests/annotation-visibility.test.ts`.
5. **Related routes/repositories/tests/decisions** reviewed: annotations list and area-image routes, paper page server component, labels route, all annotation/comment serializers, core visibility/permissions modules, P2/P3 DB suites, `P3-ROADMAP.md` §§T02/T03, `P3-PRODUCT-DECISIONS.md` D-02a/D-02e, `P3-DOMAIN-MODEL.md` §5, and `P0-product-decisions.md` §3.2/§9. An exhaustive independent inventory confirmed there are no other production reads of `Annotation`/`Comment` (no raw SQL, `count`, `aggregate`, `groupBy`, or `lib`/`db/src` repository reads of these models).
6. **Smallest safe scope:** five production files (three route handlers changed, one guard changed, plus the pre-existing visibility module left untouched) and four new test files.

---

## 3. Findings and resolutions

### F-01 — BLOCKER — Comment PATCH leaked another member's PERSONAL comment

**Before:** `findComment()` used `prisma.comment.findUnique({ where: { id } })` plus in-memory workspace/paper equality. `canModifyComment("admin" | "owner", false)` returns `true`, so an ADMIN/OWNER (or any member knowing the id) received the hidden comment's `body` and `author` in the PATCH response. Reproduction captured `SECRET PERSONAL COMMENT BODY` while the central predicate lookup returned `null`.

**After:** `findComment()` uses `prisma.comment.findFirst({ where: { id, workspaceId, paperId, ...visibleCommentWhere(user.id) } })`. Hidden, missing and cross-workspace ids are indistinguishable and return `404` before any permission check. The role predicate is unchanged and still permits legitimate moderation of readable (WORKSPACE/own) comments. No ADMIN/OWNER visibility override exists — visibility is decided solely by the central predicate, which takes no role argument.

**File:** `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts`.

### F-02 — HIGH — Unfiltered derived counts and 404/403 existence oracles

**Before:** both detail helpers loaded `_count` unfiltered (`deletedComments`, `deletedReplies`) and returned `403` for an existing-but-unauthorized row versus `404` for a missing row. `canDeleteAnnotation("owner", false)` also allowed modification of another member's PERSONAL annotation.

**After:**
- Both detail lookups are scoped with the central predicates in SQL (`findFirst`), producing a uniform `404` for hidden, missing and cross-workspace resources.
- `_count.comments` is filtered with `visibleCommentWhere(viewerId)`; `_count.replies` is filtered with the same predicate. The returned metadata can no longer include hidden threads.
- The annotation PATCH re-read uses `findFirstOrThrow` with `visibleAnnotationWhere`, so the serialized response cannot contain a row outside the viewer's visibility.
- Moderation permission checks are unchanged (P3-T03 scope) but now only run for resources the viewer may read.

**File:** `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.ts`, `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts`.

### F-03 — HIGH — Comment POST validated against hidden rows

**Before:** `comment.findUnique(parentId)` and `annotation.findUnique(annotationId)` checked only workspace/paper equality. A member could attach a reply to a hidden PERSONAL thread; the `201` response confirmed the hidden resource existed.

**After:** both validation reads use `findFirst` with `id`, `workspaceId`, `paperId` and the appropriate central predicate. Hidden, missing and cross-workspace ids all produce the same `400` response, so there is no existence oracle and no write into an inaccessible thread. Legitimate WORKSPACE comments, paper-level comments, replies within a thread, and comments/replies on the author's own PERSONAL annotation are preserved.

**File:** `apps/web/app/api/papers/[paperId]/comments/route.ts`.

### F-04 — MEDIUM — Static guard false negatives

**Before:** the guard only inspected files exporting `async function GET` or named `page.tsx`, and accepted the helper *name* anywhere in the file. It missed helper names in comments, raw SQL, arrow GETs, `lib` repository modules, non-page Server Components, and all write handlers.

**After:** see §7. P3-T01 schema and migration assertions were preserved verbatim.

**File:** `packages/db/tests/annotation-visibility.test.ts`.

### F-05 — INFO — No PERSONAL creation path

No corrective action. No visibility weakening, no assumption that PERSONAL rows cannot exist, no change to the meaning of PERSONAL or WORKSPACE.

---

## 4. Architectural decisions honored

| Decision | How it is honored |
|---|---|
| **D-02a — no OWNER/ADMIN visibility override** | Visibility is only expressible through `visibleAnnotationWhere(userId)` / `visibleCommentWhere(userId)`, which take no role. Role predicates (`canModifyComment`, `canDeleteAnnotation`) are unchanged and are evaluated *after* visibility, never as a substitute for it. Explicit tests cover ADMIN and OWNER gaining no access. |
| **D-02e — approved inheritance semantics** | `visibleCommentWhere` continues to derive comment visibility from the annotation thread (`annotationId: null` → `WORKSPACE`; replies inherit `annotationId`). Filtered counts use the same predicate, so derived metadata follows the same inheritance. |
| **Central module authoritative** | No predicate was duplicated. Every new lookup spreads the central helper into the Prisma `where`; no local reimplementation of the visibility rule was added. |
| **SQL-level enforcement** | All enforcement is in Prisma `where` clauses / filtered relation counts. No post-fetch filtering, cookie dependency, or UI gating was introduced for authorization. |
| **No new product functionality** | No share/unshare, moderation narrowing, activity, snapshot, schema, or migration change. |

The `paper_viewer_view` cookie remains a UI-only lens applied after SQL scoping; it was not touched.

---

## 5. Security behavior — before and after

| Attack / scenario | Before | After |
|---|---|---|
| ADMIN PATCHes a comment on another member's PERSONAL annotation | `200` + hidden `body` and `author` | `404`, no content, no `update` call |
| OWNER DELETEs another member's PERSONAL annotation | `200` + `deletedComments` for hidden thread | `404`, no content, no `delete` call |
| MEMBER/ADMIN/OWNER probes a hidden comment or annotation by id | `403`/`200` (existence oracle) | uniform `404` |
| Derived `deletedComments` / `deletedReplies` | unfiltered thread counts | filtered by `visibleCommentWhere` |
| Member replies to a hidden PERSONAL thread | `201` (write into hidden thread, existence oracle) | `400`, no `create` call |
| Member posts to a hidden PERSONAL annotation | `201` | `400`, no `create` call |
| Cross-workspace direct-id access | could be distinguished via `403`/`200` | `404` / `400`, identical to hidden and missing |
| ADMIN/OWNER moderate a WORKSPACE annotation or comment | allowed | **still allowed** (legitimate behavior preserved) |
| Author edits/deletes own PERSONAL content | allowed | **still allowed** |
| Non-author edits a visible WORKSPACE comment | `403` | `403` (legitimate permission rule, not an oracle) |

An independent reproduction script (disposable DB, `/tmp/opencode/p3t02-r1-repro-check.mts`) confirmed for both ADMIN and OWNER: the legacy `findUnique` still sees `SECRET PERSONAL COMMENT BODY` (attack precondition), while all three remediated lookups return `null`; even the administrator's own reply inside a hidden thread is concealed; and the author retains access. All 13 checks passed. The script was executed from a temporary file inside `packages/db` and removed immediately afterwards.

---

## 6. Files modified

**Production (3, all previously clean):**

| File | Change |
|---|---|
| `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts` | Visibility-scoped `findComment` via `findFirst` + `visibleCommentWhere`; filtered `deletedReplies`; uniform 404 documentation |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.ts` | Visibility-scoped `findAnnotation` via `findFirst` + `visibleAnnotationWhere`; filtered `deletedComments`; visibility-scoped PATCH re-read |
| `apps/web/app/api/papers/[paperId]/comments/route.ts` | Visibility-scoped parent/annotation validation reads via `findFirst` + central predicates; uniform error responses |

**Tests / guard (4 new + 1 modified):**

| File | Change |
|---|---|
| `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.test.ts` | **New** — 12 tests: exact predicate shape (incl. filtered count), author/member/admin/owner/member cross-workspace matrix, no hidden body in responses, no mutation of hidden rows, preserved WORKSPACE moderation and author-only edit |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.test.ts` | **New** — 11 tests: exact predicate shape and filtered count, visibility-scoped re-read, role matrix, no hidden metadata, preserved WORKSPACE moderation |
| `apps/web/app/api/papers/[paperId]/comments/route.test.ts` | **New** — 12 tests: both predicates passed to validation reads, hidden-vs-missing indistinguishability, cross-workspace isolation, preserved WORKSPACE/paper-level/own-thread creation |
| `packages/db/tests/visibility-enforcement.db.test.ts` | **Extended** — 3 SQL-level tests (6 → 9): scoped direct-id detail lookups, filtered derived counts, hidden parent/annotation validation with missing/cross-workspace equivalence |
| `packages/db/tests/annotation-visibility.test.ts` | P3-T02 guard replaced with an AST-aware analyzer plus regression fixtures; all P3-T01 schema/migration assertions retained unchanged |

**Unchanged:** `packages/core/src/visibility.ts` and `permissions.ts`, all other routes, all serializers, `packages/db/prisma/schema.prisma`, all 36 migrations, view-mode helpers, and all historical reports.

---

## 7. Static guard improvements

`packages/db/tests/annotation-visibility.test.ts` now:

1. **Strips comments** with a state machine that respects line comments, block comments and string/template literals (`stripComments`), so a helper name in a comment can no longer satisfy the guard.
2. **Detects read sites by behavior, not file name** — any file containing `prisma|db|tx.(annotation|comment).(findMany|findFirst|findFirstOrThrow|findUnique|findUniqueOrThrow|count|aggregate|groupBy)` is a candidate, regardless of handler style (`GET`, arrow `GET`, `PATCH`, `DELETE`, helper function) or file name (`page.tsx`, `layout.tsx`, other Server Components).
3. **Detects raw SQL** — `$queryRaw` / `$executeRaw` / `Unsafe` variants whose literal references the `Annotation` or `Comment` table, including generic type parameters and string or template arguments (`literalAfter`).
4. **Detects indirect metadata reads** — filtered `annotationLinks` counts (the labels usage count path).
5. **Requires an actual helper call at each read call site** — `argumentSpan` extracts the balanced call arguments and requires `visibleAnnotationWhere(` or `visibleCommentWhere(` inside *that call*, not merely somewhere in the file. A helper called in a different statement does not guard a read.
6. **Scans broader roots** — `apps/web/app`, `apps/web/lib`, `apps/web/components`, and `packages/db/src`.
7. **Regression fixtures** — an inline fixture suite asserts that 8 representative bypasses are detected as unguarded (comment-only helper name, raw SQL, arrow GET, `lib` repository module, non-page Server Component, direct-id PATCH lookup, `count` metadata, helper call outside the read) and that 2 correctly guarded patterns pass.

The guard test passes on the remediated tree (10 tests in the file).

---

## 8. Regression tests and results

### Added / extended tests

- **Web (+3 files, +35 tests):** role matrix for member/admin/owner/author, cross-workspace isolation, exact SQL `where` shapes including filtered `_count`, no hidden content or metadata in responses, and assertions that hidden rows are never mutated.
- **DB (+3 gated tests):** real PostgreSQL evaluation of the scoped direct-id lookups, filtered counts, and POST validation reads.
- **Guard (+1 test, 8 + 2 fixtures):** bypass detection and legitimate-code acceptance.

### Verification results

| Check | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | 11 files, **74 passed** |
| `pnpm --filter @paper-viewer/web test` | 73 files, **735 passed** (was 70/700; +3 files, +35 tests) |
| `pnpm --filter @paper-viewer/db test` | 8 passed / 7 skipped files; **35 passed, 85 skipped** (was 34/82) |
| `pnpm --filter @paper-viewer/storage test` | 2 files, **2 passed** |
| Full workspace `pnpm -r test` | **846 passed, 85 skipped** |
| `test:visibility-enforcement-db` (disposable DB) | **9/9 passed** (was 6/6) |
| P3-T01 `test:visibility-db` | **6/6 passed** |
| P2 `test:topic-db` / `topic-backfill-db` / `topic-graph-db` / `paper-topics-db` | **17 / 15 / 29 / 8 passed**, run sequentially |
| Static guard test (`annotation-visibility.test.ts`) | **10/10 passed** |
| F-01/F-02/F-03 independent reproduction | **13/13 checks passed** (all attacks now fail) |
| `pnpm -r lint` (core, db, storage, web typechecks) | **all four passed** |
| `prisma validate` | valid |
| `prisma migrate status` | 36 migrations, up to date |
| `prisma migrate diff --from-url … --to-schema-datamodel …` | empty (`-- This is an empty migration.`) |
| Migration directories | 36, unchanged |
| `git diff --check` | clean |

The gated DB suites used a freshly created, explicitly disposable database `paper_viewer_p3t02_r1_test`, distinct from the placeholder `DATABASE_URL`, migrated with `prisma migrate deploy`. All suites ran sequentially. The database was dropped after verification; no pre-existing P3-T01/P2 database was touched. The temporary reproduction script was removed from the repository.

### Previously reproduced attacks

F-01, F-02 and F-03 reproductions now fail for **both ADMIN and OWNER**, for a plain MEMBER, and across workspace boundaries. Hidden content is never returned; hidden rows are never modified; derived counts and status codes do not leak protected information. See §5 and the route test suites.

---

## 9. Remaining limitations

1. **Playwright/E2E and full Next.js production build were not run.** No live app stack was started. All package typechecks pass; the remediation changes no UI component or route contract.
2. **Gated DB suites require an environment variable** (`P3_T02_TEST_DATABASE_URL` etc.) and are intentionally outside the default CI run, consistent with the existing P3-T01/P2 convention.
3. **Moderation narrowing remains P3-T03.** `canDeleteAnnotation` / `canModifyComment` still grant ADMIN/OWNER moderation of WORKSPACE content and are deliberately unchanged. Hidden PERSONAL resources are now unreachable via direct id because of the visibility-scoped lookup, but the permission predicates themselves were not narrowed.
4. **No direct annotation/comment GET detail route exists** in this codebase; direct-id concealment is proven through the PATCH/DELETE handlers, the area-image route, and SQL-level DB tests.
5. **The static guard analyzes source text, not a full TypeScript AST.** It is substantially stronger than token matching (comment stripping, call-site scoping, raw SQL, all handler styles, broader roots) but a deliberately obfuscated read through a dynamic alias could still evade it. No such pattern exists in production code today.
6. **No schema or migration change was necessary.** If one becomes necessary, work must stop and the reasoning presented before proceeding.

---

## 10. Complete Git preservation report

| Item | At remediation start | At completion |
|---|---|---|
| Branch | `feat/llm-api-key-encryption` | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 | 0 |
| Modified tracked | 68 | 71 (+3: the three route handlers, all previously clean) |
| Deleted tracked | 3 | 3 (unchanged) |
| Untracked entries | 95 | 98 (+3: three new route test files; `docs/` was already an untracked directory entry, so this report adds a file but no new entry) |
| Untracked expanded files | 195 | 199 (+4: three route tests + this report) |
| `git diff --check` | clean | clean |
| Commit / push / branch switch / reset / clean / stash | — | **none** |

A diff of the before/after `git status --porcelain=v1` snapshots shows **only** these six status changes before this report was added:

```
 M apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.ts
 M apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts
 M apps/web/app/api/papers/[paperId]/comments/route.ts
?? apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.test.ts
?? apps/web/app/api/papers/[paperId]/comments/[commentId]/route.test.ts
?? apps/web/app/api/papers/[paperId]/comments/route.test.ts
```

`packages/db/tests/annotation-visibility.test.ts` and `packages/db/tests/visibility-enforcement.db.test.ts` were already untracked pre-existing files, so editing them does not change their status lines; their pre-existing content was preserved and extended in place. `packages/db/prisma/schema.prisma` and all migration directories retain their original mtimes (2026-11-26) and pre-existing status. No unrelated file was modified, and no pre-existing user change was discarded or overwritten.

---

## 11. Final state

- **P3-T02-R1:** Implementation complete.
- **P3-T02:** Awaiting independent re-audit.
- **P3-T03:** Not started.

This report does not declare the security audit passed. Work stops here pending a separate independent audit.
