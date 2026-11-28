# P3-T02-R1 — Independent Security Re-audit Report

**Task audited:** P3-T02-R1 — Visibility Security Remediation
**Audit type:** Independent, evidence-based, read-only (one report file added)
**Date:** 2026-11-27
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD at audit start:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Implementation report audited:** `docs/architecture/P3-T02-R1-IMPLEMENTATION-REPORT.md`

---

## 1. Executive summary

The R1 remediation closes the confidentiality breach that caused the original `FAIL`. All four audit findings were re-evaluated from source, from generated SQL on a disposable PostgreSQL database, and from independently written test fixtures. F-01 (hidden comment body/author returned to ADMIN/OWNER via direct-id PATCH), F-02 (unfiltered derived counts and 404/403 existence oracles), and F-03 (comment creation resolving hidden parent/annotation rows) are **resolved**: every direct-id lookup of a protected row now carries the central predicate in its Prisma `where`, hidden/missing/cross-workspace rows are indistinguishable, and derived counts are filtered at SQL level. No ADMIN/OWNER override exists, and `permissions.ts` was not changed.

F-04 (static guard) is **substantially resolved**: the guard is path-, handler- and filename-agnostic, strips comments, and requires a helper call inside each detected read call. All eight regression fixtures fail for the intended reason and both legitimate fixtures pass. It remains a syntactic tripwire with bounded detection power (documented below); no production read currently evades it and no current security exposure results.

An independent 44-check SQL-level attack rehearsal passed 44/44 across author, ordinary member, ADMIN, OWNER and cross-workspace users, on a disposable database with a secret PERSONAL comment. All reported test, typecheck, Prisma and migration numbers were reproduced. No schema or migration changed; P3-T01 and P2 suites remain green; no P3-T03 functionality was introduced.

**Final verdict:** `PASS WITH DOCUMENTED LOW-RISK LIMITATIONS`

No application code, test, schema, migration, or pre-existing document was modified by this audit; only this report was added. No commit, push, branch switch, reset, clean, or stash occurred.

---

## 2. Final verdict

**`PASS WITH DOCUMENTED LOW-RISK LIMITATIONS`**

Basis:

| Criterion | Result |
|---|---|
| No unresolved BLOCKER / HIGH / MEDIUM security finding | Pass |
| F-01, F-02, F-03 independently confirmed resolved | Pass |
| F-04 required strengthening implemented; regression fixtures pass | Pass |
| D-02a / D-02e respected; no role override; central predicates authoritative | Pass |
| No production read/write bypass remains in the complete inventory | Pass |
| SQL-level enforcement independently verified on disposable DB | Pass |
| All regression suites, typechecks, lint, Prisma checks reproduced | Pass |
| No schema/migration change; P3-T01 and P2 intact; P3-T03 not started | Pass |

The documented limitations are verification-scope and test-quality items (stale prebuilt `.next` artifacts, a syntax-bound static guard, bare-id write sites relying on a prior authorization read, no E2E/full build). None constitutes a present data-exposure defect.

---

## 3. Audit scope

### 3.1 Documents read in full

- `docs/architecture/P3-T02-IMPLEMENTATION-REPORT.md`
- `docs/architecture/P3-T02-AUDIT-REPORT.md`
- `docs/architecture/P3-T02-R1-IMPLEMENTATION-REPORT.md`
- `docs/architecture/P3-T01-AUDIT-REPORT.md`
- Additionally consulted: `P3-ROADMAP.md` §§T02/T03, `P3-PRODUCT-DECISIONS.md` (D-02a/D-02e), `P3-DOMAIN-MODEL.md` §5, `P0-product-decisions.md` §3.2/§9.

### 3.2 Method

- Recorded Git state before any action; diffed it against the pre-R1 snapshot saved by the implementation to identify R1's exact changes.
- Inspected the full `git diff` of the three tracked production files; read the two untracked test files that R1 extended and the three new route test files.
- Two independent explorer agents performed (a) a complete production read/write inventory and (b) an adversarial analysis of the static guard, including a standalone replica of the analyzer and probes not represented by the shipped fixtures.
- Independently created a disposable PostgreSQL database, applied all 36 migrations, seeded a secret PERSONAL comment, executed the exact query shapes used by the remediated routes with Prisma query logging, and asserted outcomes for five identities.
- Independently reproduced the nested-`include` concern with a second seeded scenario.
- Re-ran all package tests, gated DB suites, typechecks/lint, Prisma validate/status/diff, and `git diff --check`.

### 3.3 Out of scope

No fixes, no P3-T03 implementation, no production data, no historical migration changes, no commit/push.

---

## 4. Initial inspection and scope hygiene

### 4.1 Git state at audit start

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` (expected: match) |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` (expected: match) |
| Staged | 0 |
| Modified tracked | 71 |
| Deleted tracked | 3 |
| Untracked entries (`git status` lines) | 98 |
| Untracked expanded files | 199 |
| `git diff --check` | clean |

### 4.2 Files changed during R1 (identified, not assumed)

Diffing the audit-start status against the implementation's pre-R1 snapshot yields exactly six status changes:

```
 M apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.ts
 M apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts
 M apps/web/app/api/papers/[paperId]/comments/route.ts
?? apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.test.ts
?? apps/web/app/api/papers/[paperId]/comments/[commentId]/route.test.ts
?? apps/web/app/api/papers/[paperId]/comments/route.test.ts
```

Additionally, two already-untracked files were extended in place (no status-line change): `packages/db/tests/annotation-visibility.test.ts` and `packages/db/tests/visibility-enforcement.db.test.ts`. The R1 implementation report was added inside the already-untracked `docs/` directory (expanded file count +1, entry count unchanged). No other file changed.

The `git diff` of the three tracked routes contains only the expected visibility-scoping hunks (imports, `findUnique`→`findFirst` with central predicates, filtered `_count`, uniform 404 comments, scoped re-read). No unrelated hunk was found.

### 4.3 Preservation and P3-T03 confirmation

- All pre-existing user changes remain; no reset/clean/stash/branch switch/commit/push.
- `packages/core/src/permissions.ts` diff versus HEAD contains only pre-existing P2-T03 topic functions. `canDeleteAnnotation` and `canModifyComment` have **no diff** and still take `(role, isAuthor)` — no visibility parameter and no narrowing.
- `packages/core/src/visibility.ts` is unchanged from its pre-R1 content; predicates still take only `userId`.
- `packages/db/prisma/schema.prisma` and all migration SQL retain mtimes `2026-11-26 02:21`; 36 migrations; no schema/migration change.
- No share/unshare route, activity emission, snapshot, moderation narrowing, `Note`/`Finding`, or `sharedById` exists.
- P3-T01 schema/migration assertions in `annotation-visibility.test.ts` were preserved verbatim and pass.

---

## 5. Verification of F-01 resolution — Comment PATCH authorization

**File:** `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts:36-76`.

### 5.1 Source and SQL verification

`findComment()` now uses `prisma.comment.findFirst({ where: { id, workspaceId, paperId, ...visibleCommentWhere(viewerId) }, include: { _count: { select: { replies: { where: visibleCommentWhere(viewerId) } } } } })` (lines 42-55). The captured SQL from the independent rehearsal:

```sql
SELECT "public"."Comment".*, COALESCE(aggr._aggr_count_replies, 0) AS "_aggr_count_replies"
FROM "public"."Comment"
LEFT JOIN (SELECT "public"."Comment"."parentId", COUNT(*) ...
           FROM "public"."Comment"
           LEFT JOIN "public"."Annotation" AS "j0" ON ("j0"."id") = ("public"."Comment"."annotationId")
           WHERE ("public"."Comment"."annotationId" IS NULL
             OR (("j0"."visibility" = CAST($1::text AS "public"."Visibility")
                  OR "j0"."authorId" = $2) AND ("j0"."id" IS NOT NULL)))
           GROUP BY "public"."Comment"."parentId") AS aggr
  ON ("public"."Comment"."id") = (aggr."parentId")
LEFT JOIN "public"."Annotation" AS "j1" ON ("j1"."id") = ("public"."Comment"."annotationId")
WHERE ("public"."Comment"."id" = $3
   AND "public"."Comment"."workspaceId" = $4
   AND "public"."Comment"."paperId" = $5
   AND ("public"."Comment"."annotationId" IS NULL
     OR (("j1"."visibility" = CAST($6::text AS "public"."Visibility")
          OR "j1"."authorId" = $7) AND ("j1"."id" IS NOT NULL))))
```

Enforcement is in SQL: the visibility OR clause is part of `WHERE`, not a post-fetch filter. `canModifyComment` is called only at line 75, after `if (!comment) return 404` at lines 68-70. The PATCH response body comes from `prisma.comment.update` on the already-authorized id; no hidden `body`/`author` can be returned. Paper ownership and workspace boundary are enforced by `workspaceId`/`paperId` in the same `where` plus the caller's `user.workspaceId`.

### 5.2 Independent attack rehearsal (secret PERSONAL comment)

Fixtures: `A_PERSONAL` owned by member `audit-r1-member`; comment `C_SECRET` body `AUDIT SECRET PERSONAL COMMENT BODY` on it; reply by ADMIN in the same hidden thread; WORKSPACE annotation/comment and a paper-level comment; a second workspace with its own PERSONAL comment.

| Identity | Role | Comment detail | Annotation detail | POST parent/annotation resolution |
|---|---|---|---|---|
| Annotation author (`audit-r1-member`) | member | visible | visible | resolves |
| Ordinary member (`audit-r1-author`) | member | hidden (`null`) | hidden | blocked |
| ADMIN | admin | hidden | hidden | blocked |
| OWNER | owner | hidden | hidden | blocked |
| Cross-workspace user | owner (WS2) | hidden | hidden | blocked |

Additional assertions: hidden/missing/cross-workspace states are all `null`; an ADMIN cannot read **its own reply** inside another member's PERSONAL thread (D-02a); the legacy role predicates still return `true` for ADMIN/OWNER moderation but are never reached for hidden rows; WORKSPACE and paper-level content remains readable for all in-workspace identities. **44/44 independent checks passed.** The shipped route tests independently assert the same status/body behavior for author, member, admin, owner and cross-workspace users.

**F-01 verdict: RESOLVED.** No finding.

---

## 6. Verification of F-02 resolution — Detail routes and derived counts

**Files:** `annotations/[annotationId]/route.ts:30-49, 91-101, 116-125`; `comments/[commentId]/route.ts:36-55, 103-115`.

### 6.1 Detail lookups and counts

Both detail helpers use `findFirst` with the central predicate in `where`, so hidden, missing and cross-workspace rows all reach the same `404`. `_count.comments` is filtered with `visibleCommentWhere(viewerId)` and `_count.replies` with the same predicate. The captured SQL for the annotation detail query contains both the outer annotation predicate and a filtered aggregate subquery:

```sql
SELECT "public"."Annotation".*, COALESCE(aggr._aggr_count_comments, 0) AS "_aggr_count_comments"
FROM "public"."Annotation"
LEFT JOIN (SELECT "public"."Comment"."annotationId", COUNT(*) ...
           FROM "public"."Comment"
           LEFT JOIN "public"."Annotation" AS "j0" ON ("j0"."id") = ("public"."Comment"."annotationId")
           WHERE ("public"."Comment"."annotationId" IS NULL OR ((j0.visibility = ... OR j0.authorId = ...) AND j0.id IS NOT NULL))
           GROUP BY "public"."Comment"."annotationId") AS aggr
  ON ("public"."Annotation"."id") = (aggr."annotationId")
WHERE ("public"."Annotation"."id" = $3 AND "public"."Annotation"."workspaceId" = $4
   AND "public"."Annotation"."paperId" = $5
   AND ("public"."Annotation"."visibility" = CAST($6::text AS "public"."Visibility")
        OR "public"."Annotation"."authorId" = $7))
```

The PATCH re-read (line 93) uses `findFirstOrThrow` with `visibleAnnotationWhere`, so the serialized response cannot contain a row outside the viewer's visibility. Deleted artifacts: `deletedComments`/`deletedReplies` are returned only after the scoped lookup succeeds, and the values come from filtered counts; hidden artifacts produce no metadata at all. Independently verified counts: author sees `_count.comments = 2` (root + reply) and `_count.replies = 1`; ADMIN sees unchanged WORKSPACE count `1`; missing vs hidden comment both `null`.

### 6.2 Existence oracles

All 404 paths are identical (`{ error: "Annotation not found" }` / `{ error: "Comment not found" }`). A `403` can still occur for a *visible* resource where the role check denies modification (e.g. non-author editing a WORKSPACE comment); that is a legitimate permission response about an already-readable resource, not an oracle about PERSONAL content.

### 6.3 Nested `include` nuance (examined, not a finding)

`apps/web/lib/annotation-view.ts:4-13` defines `annotationInclude` with an unfiltered nested `comments` include, used by the annotations list GET/POST responses and the annotation PATCH re-read. Under D-02e every comment attached to an annotation inherits that annotation's visibility; the parent query is already SQL-scoped by `visibleAnnotationWhere`, so no hidden annotation — and therefore no hidden comment thread — can enter the result. Independently verified on the disposable DB: ADMIN received **no rows** and no secret text; the annotation author received the annotation and its comment. This is an unfiltered *relation* include but not an unprotected read path. Recorded as INFO in §13, not a security finding.

**F-02 verdict: RESOLVED.** No finding.

---

## 7. Verification of F-03 resolution — Comment POST authorization

**File:** `apps/web/app/api/papers/[paperId]/comments/route.ts:62-96`.

Parent resolution (lines 70-77) uses `prisma.comment.findFirst` with `id`, `workspaceId`, `paperId` and `visibleCommentWhere(user.id)`; annotation resolution (lines 86-93) uses `findFirst` with `visibleAnnotationWhere(user.id)`. Captured SQL confirms both predicates are in `WHERE`:

```sql
SELECT "Comment"."id", "Comment"."annotationId" FROM "Comment"
LEFT JOIN "Annotation" AS "j0" ON ("j0"."id") = ("Comment"."annotationId")
WHERE ("Comment"."id" = $1 AND "Comment"."workspaceId" = $2 AND "Comment"."paperId" = $3
  AND ("Comment"."annotationId" IS NULL
    OR (("j0"."visibility" = CAST($4::text AS "Visibility") OR "j0"."authorId" = $5)
        AND ("j0"."id" IS NOT NULL))));
-- annotation:
SELECT "Annotation"."id" FROM "Annotation"
WHERE ("Annotation"."id" = $1 AND "Annotation"."workspaceId" = $2
   AND "Annotation"."paperId" = $3
   AND ("Annotation"."visibility" = CAST($4::text AS "Visibility") OR "Annotation"."authorId" = $5));
```

Hidden, missing and cross-workspace ids all yield `null` and the same `400` (`Invalid parent comment` / `Invalid annotation`). No write can be performed against an inaccessible thread: `prisma.comment.create` occurs only after both validations succeed. Legitimate WORKSPACE comments, paper-level comments, replies inheriting `annotationId`, and author interactions with their own PERSONAL threads remain functional (verified by the shipped 12-test route suite and by the independent matrix). Thread inheritance stays correct: when `parentId` is present, `annotationId` is taken from the *visible* parent, so the new reply inherits an already-authorized thread.

Race conditions: validation and insert are not wrapped in a transaction. There is no visibility-transition endpoint (share/unshare is not implemented), no update to `Annotation.visibility` anywhere in application code, and ids are immutable cuids, so a row cannot become hidden or substituted between check and write. A concurrent delete would cause a FK error rather than an authorization bypass. No security-relevant race identified.

**F-03 verdict: RESOLVED.** No finding.

---

## 8. Static guard assessment

**File:** `packages/db/tests/annotation-visibility.test.ts:113-383`.

### 8.1 Mechanics independently verified

- `stripComments` is a state machine handling line comments, block comments and single/double/template strings with escape handling.
- `MODEL_READ` detects `prisma|db|tx.(annotation|comment).(findMany|findFirst|findFirstOrThrow|findUnique|findUniqueOrThrow|count|aggregate|groupBy)(` — path-, handler- and filename-agnostic.
- `literalAfter` handles `$queryRaw`/`$executeRaw`/`Unsafe` tagged templates, generics, multiline SQL, schema-qualified names and string/template arguments.
- `argumentSpan` extracts balanced call arguments and requires `visibleAnnotationWhere(` / `visibleCommentWhere(` **inside that call**.
- `ANNOTATION_LINK_COUNT` detects the indirect label-usage count path.
- Scanned roots: `apps/web/app`, `apps/web/lib`, `apps/web/components`, `packages/db/src` — 304 files, 7 detected read files, 0 offenders.

### 8.2 Fixture verification

All eight bypass fixtures produce `reads=true, guarded=false` **for the intended reason**, independently confirmed by a standalone replica: comment-only helper name (comment stripped, no call), raw SQL (raw-table literal), arrow GET (method regex, no handler-name gate), `lib` repository module (no path gate), non-page Server Component (no filename gate), PATCH `findUnique` (direct-id method included), `count` (aggregate method included), helper called outside the query (per-call span fails). Both legitimate fixtures pass because the helper call is inside the read's argument span. The shipped test passes 10/10.

### 8.3 Additional adversarial probes (not in the fixtures)

| Pattern | Detected? | Practical impact today |
|---|---|---|
| `const db = prisma; db.annotation.findMany(...)` | Yes (`db` prefix) | none — no such alias in production |
| `import { prisma as client }`; `client.annotation.findMany` | **No** | latent only; no production occurrence |
| `const { annotation } = prisma; annotation.findMany` | **No** | latent only |
| `const q = prisma.annotation.findMany; q({...})` | **No** | latent only |
| Optional chaining / computed method access | **No** | latent only |
| Nested relation `where` without helper but outer helper present | detected, **reported guarded** | latent; production uses helpers in nested filters |
| `$queryRaw("SELECT … Annotation")` call form | **No** | latent; production raw SQL is tagged-template only |
| `Prisma.sql` / lowercase table names / variable SQL | **No** | latent; no production occurrence |
| Raw SQL + helper elsewhere in file | detected, **reported guarded** | latent; no production raw SQL touches these tables |
| Arrow GET / Server Action (`"use server"`) | Yes | correct |
| Split statements: `const where = {...visibleAnnotationWhere(id)}; findMany({where})` | detected, **unguarded** | correct |
| Helper inside a string in the span / wrong helper for the model | detected, **reported guarded** | latent; no production occurrence |
| Regex literal containing `//` or `/*` on the same/later line | can blank out subsequent reads | latent; no such regex in scanned read files |
| Reads in `apps/web/scripts`, `packages/core`, `packages/storage`, compiled `.next` | not scanned | latent; no production read outside roots except E2E assertions |

**Assessment:** the guard provides meaningful architectural protection against the F-04 class — a developer who drops the helper from a normal `prisma.annotation.findMany(...)` read will break CI — but it is a syntactic tripwire tied to a narrow coding style, not a semantic guarantee. The residual gaps are recorded as LOW (§13) and documented as limitations; none is exploitable in the current production source.

**F-04 verdict: RESOLVED with documented low-risk limitations.** No MEDIUM-or-higher finding.

---

## 9. Complete read/write path coverage

Independent exhaustive inventory of all production Annotation/Comment operations:

| Path | Operation | Predicate at query site |
|---|---|---|
| `annotations/route.ts:86` | `annotation.findMany` (list, nested `annotationInclude`) | `visibleAnnotationWhere` in `where` |
| `annotations/route.ts:135` | `annotation.create` (+ nested first comment) | create-only; no pre-existing row read |
| `area-image/route.ts:26` | `annotation.findFirst` direct-id GET | `visibleAnnotationWhere` |
| `annotations/[annotationId]/route.ts:36` | `annotation.findFirst` direct-id (PATCH/DELETE) | `visibleAnnotationWhere`; filtered `_count.comments` |
| `annotations/[annotationId]/route.ts:93` | `annotation.findFirstOrThrow` PATCH re-read | `visibleAnnotationWhere` |
| `annotations/[annotationId]/route.ts:83-88,125` | label writes, `annotation.update`, `annotation.delete` | gated by the scoped lookup above |
| `comments/route.ts:70` | `comment.findFirst` parent validation | `visibleCommentWhere` |
| `comments/route.ts:86` | `annotation.findFirst` annotation validation | `visibleAnnotationWhere` |
| `comments/route.ts:99` | `comment.create` | create-only; no pre-existing row read |
| `comments/[commentId]/route.ts:42` | `comment.findFirst` direct-id (PATCH/DELETE) | `visibleCommentWhere`; filtered `_count.replies` |
| `comments/[commentId]/route.ts:84,113` | `comment.update`, `comment.delete` | gated by the scoped lookup above |
| `papers/[paperId]/page.tsx:163` | `comment.findMany` paper-level | `visibleCommentWhere` + `annotationId: null` |
| `workspace/labels/route.ts:45-50` | `_count.annotationLinks` metadata | `visibleAnnotationWhere` in nested `where` |

No production `findUnique`/`findUniqueOrThrow` on Annotation/Comment remains; no `count`/`aggregate`/`groupBy`/raw SQL read of these tables exists in production; no direct-id GET detail route besides the scoped area-image route; no Server Action (`"use server"`) exists anywhere; no repository module in `apps/web/lib` or `packages/db/src` reads these tables; no client component has Prisma access. `permissions.ts` has no visibility parameter and no local reimplementation of the visibility rule exists outside `packages/core/src/visibility.ts`. The view-mode cookie remains a post-SQL UI lens and is never used for authorization.

---

## 10. Authorization matrix (independently executed)

| Scenario | Author | Member | ADMIN | OWNER | Cross-workspace |
|---|---|---|---|---|---|
| Read own PERSONAL annotation/comment | allowed | n/a | n/a | n/a | n/a |
| Read another's PERSONAL annotation/comment | hidden (non-author member) | hidden | hidden | hidden | hidden |
| Direct-id PATCH hidden comment | 404 | 404 | 404 | 404 | 404 |
| Direct-id DELETE hidden annotation/comment | 404 | 404 | 404 | 404 | 404 |
| Derived hidden counts | none exposed | none | none | none | none |
| Reply into hidden PERSONAL thread | n/a (author only) | 400 | 400 | 400 | 400 |
| Comment on hidden PERSONAL annotation | n/a (author only) | 400 | 400 | 400 | 400 |
| Read WORKSPACE annotation/comment | allowed | allowed | allowed | allowed | tenant-scoped out |
| Paper-level comment | allowed | allowed | allowed | allowed | tenant-scoped out |
| Moderate WORKSPACE comment/annotation | n/a | author-only edit; 403 otherwise | allowed | allowed | 404 |
| ADMIN's own reply in another's PERSONAL thread | visible to annotation author | hidden to all non-authors incl. ADMIN | hidden | hidden | hidden |

No OWNER/ADMIN override was observed at any point. 44/44 independent assertions passed.

---

## 11. SQL-level verification

Prisma query logging was enabled on the disposable DB during the independent rehearsal. Every captured statement referencing `"Annotation"` or `"Comment"` contained the central predicate, including:

- the outer comment detail `WHERE` with `id`, `workspaceId`, `paperId` and the comment OR clause;
- the filtered `_aggr_count_replies` subquery with the same OR clause;
- the outer annotation detail `WHERE` with `(visibility = WORKSPACE OR authorId = viewer)`;
- the filtered `_aggr_count_comments` subquery;
- the POST parent and annotation validation `SELECT`s.

No captured read of either table lacked a visibility clause. The old direct-id `findUnique` shape was confirmed as the *attack precondition* but is no longer emitted by the production route code.

---

## 12. Regression test results (independently reproduced)

| Check | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | 11 files, **74 passed** |
| `pnpm --filter @paper-viewer/web test` | 73 files, **735 passed** |
| `pnpm --filter @paper-viewer/db test` | 8 passed / 7 skipped files; **35 passed, 85 skipped** |
| `pnpm --filter @paper-viewer/storage test` | 2 files, **2 passed** |
| Full workspace `pnpm -r test` | **846 passed, 85 skipped** |
| `test:visibility-enforcement-db` (disposable DB) | **9/9 passed** |
| P3-T01 `test:visibility-db` | **6/6 passed** |
| P2 `test:topic-db` / `topic-backfill-db` / `topic-graph-db` / `paper-topics-db` | **17 / 15 / 29 / 8 passed**, sequential |
| Static guard test (`annotation-visibility.test.ts`) | **10/10 passed** |
| Independent F-01/F-02/F-03 attack rehearsal | **44/44 passed** |
| Independent nested-include probe | admin: no rows/secret; author: own rows only |
| `pnpm -r lint` (core, db, storage, web typechecks) | all four passed |
| `prisma validate` | valid |
| `prisma migrate status` | 36 migrations, up to date |
| `prisma migrate diff --from-url … --to-schema-datamodel …` | empty |
| Migration directories | 36, unchanged |
| `git diff --check` | clean |

The disposable database `paper_viewer_p3t02_r1_audit_test` was created, migrated with `prisma migrate deploy`, used for all gated suites and both probes, and dropped afterwards. No pre-existing database was touched. Audit scratch scripts were kept under `/tmp/opencode` only.

---

## 13. Architectural integrity assessment

- **D-02a:** central predicates take only `userId`; role predicates are downstream and unchanged. ADMIN/OWNER cannot read another's PERSONAL content. Independently verified.
- **D-02e:** comment inheritance (`annotationId: null` → WORKSPACE; replies inherit `annotationId`) is preserved and used by list, detail, counts and POST validation. Verified by SQL and fixtures.
- **Central module authoritative:** all enforcement spreads `visibleAnnotationWhere`/`visibleCommentWhere`; no duplicated local rule in routes, lib, db/src or client code.
- **SQL-level enforcement:** all findings fixed in `where`/filtered aggregates; no post-fetch or cookie-based authorization introduced.
- **Cookie lens:** `view-mode.ts` unchanged in behavior; filters run after scoped SQL.
- **Schema/migrations:** unchanged (36 migrations; mtimes preserved; validate/status/diff clean).
- **P3-T01 intact:** all schema/migration assertions pass; P3-T01 DB suite 6/6.
- **P2 intact:** all four P2 DB suites pass.
- **P3-T03 not started:** `permissions.ts` unchanged in the relevant functions; no share/unshare/moderation narrowing/activity/snapshot code added.

### Findings and observations

**BLOCKER** — None.

**HIGH** — None.

**MEDIUM** — None.

**LOW**

- **R1-L-01 — Static guard remains a syntax-bound tripwire**
  - **Location:** `packages/db/tests/annotation-visibility.test.ts:259-263, 272-299`.
  - **Explanation:** `MODEL_READ` requires a literal `prisma|db|tx` receiver and literal method name; aliased/destructured/computed receivers, method references, call-form raw SQL, `Prisma.sql`, lowercase SQL table names, reads outside the four roots, and nested relation filters are not individually checked. Raw-SQL reads and `annotationLinks` counts are only marked as "read", and are considered guarded if any helper call appears anywhere in the file.
  - **Reproduction:** standalone analyzer replica probes documented in §8.3; eight shipped fixtures still fail for the intended reason and both legitimate fixtures pass.
  - **Impact:** a future developer could introduce an unguarded read using a different style without tripping CI. No current production read uses any probed pattern; no present exposure.
  - **Recommendation (non-blocking):** in a later task, replace the regex analyzer with a TypeScript AST-based rule that resolves aliases and checks every relation/`_count` filter, or add a Prisma middleware/extension that force-checks visibility predicates.

**INFO**

- **R1-I-01 — Stale prebuilt `.next` artifacts.** `apps/web/.next/server/app/api/papers/[paperId]/{comments,annotations}/[annotationId]/route.js` are dated 2026-11-26 00:27 and still contain `findUnique` calls with no visibility predicate, while the sources are dated 2026-11-27. A deployment that ships these prebuilt artifacts without rebuilding would serve the old vulnerable code. This is an operational build caveat, not a source defect; a rebuild is required before deployment. No build was performed (read-only audit).
- **R1-I-02 — Write queries keyed by bare id.** `annotation.update/delete`, `comment.update/delete` and label writes rely on the preceding scoped read rather than carrying `workspaceId`/visibility in their own `where`. No TOCTOU is possible today: there is no visibility-transition endpoint, no code sets `visibility`, and ids are immutable. Worth revisiting if sharing is introduced in a later task.
- **R1-I-03 — Unfiltered nested `annotationInclude.comments`.** Safe under D-02e and empirically verified (§6.3), but differs stylistically from the explicitly filtered counts.
- **R1-I-04 — Archived-paper API discrepancy (pre-existing, out of scope).** The annotations/comments API existence check does not require `state: "visible"`, while the paper Server Component does. Unrelated to visibility and unchanged by R1.
- **R1-I-05 — No production path creates PERSONAL annotations.** Re-confirmed; does not weaken the model, which remains enforced and tested.
- **R1-I-06 — E2E and full Next.js production build not run.** Verification-scope limitation only; all unit tests and typechecks pass.

---

## 14. Known limitations of this audit

1. The DB rehearsals used a disposable PostgreSQL database, not production data.
2. Playwright/E2E specs were not run (no live app stack), and no production Next.js build was performed; the stale-artifact caveat in R1-I-01 therefore remains an operational check for the deploy pipeline.
3. The route handlers were verified by source inspection, shipped Vitest route tests, and independent execution of their exact query shapes against PostgreSQL — not by running a live Next.js server with real sessions.
4. The static-guard analysis used a faithful standalone replica plus the shipped test; it was not a full TypeScript compiler/AST implementation.
5. No fixes were attempted and no follow-up task was started, per the audit-only restriction.

---

## 15. Git preservation report

| Item | At audit start | After audit |
|---|---|---|
| Branch | `feat/llm-api-key-encryption` | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 | 0 |
| Modified tracked | 71 | 71 |
| Deleted tracked | 3 | 3 |
| Untracked entries | 98 | 98 |
| Untracked expanded files | 199 | 200 (this report, inside already-untracked `docs/`) |
| `git diff --check` | clean | clean |
| Commit / push / branch switch / reset / clean / stash | — | **none** |
| Application / test / schema / migration modification | — | **none** |
| File added by audit | — | `docs/architecture/P3-T02-R1-AUDIT-REPORT.md` only |

All pre-existing working-tree changes remain intact. The audit's disposable database was dropped; scratch scripts stayed outside the repository.

---

## 16. Final state

- **P3-T02-R1:** Audited.
- **P3-T02:** Security audit passed (`PASS WITH DOCUMENTED LOW-RISK LIMITATIONS`).
- **P3-T03:** Still not started.

Audit complete. No corrective implementation was performed and no follow-up task was begun.
