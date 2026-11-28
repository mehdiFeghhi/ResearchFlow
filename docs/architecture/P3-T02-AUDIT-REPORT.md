# P3-T02 — Independent Implementation Audit Report

**Task audited:** P3-T02 — Server-side Visibility Read Enforcement
**Audit type:** Independent, evidence-based, read-only (one report file added)
**Date:** 2026-11-27
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD at audit start:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Implementation report:** `docs/architecture/P3-T02-IMPLEMENTATION-REPORT.md`

---

## 1. Executive summary

Most of P3-T02 is implemented correctly. The central predicates encode the approved D-02a/D-02e semantics; the four read paths identified by the implementation use them in the Prisma `where` (confirmed by captured SQL); the `paper_viewer_view` cookie is strictly a post-SQL presentation lens; no schema or migration changed; all reported test, lint and typecheck numbers were reproduced; and an independent database matrix with independently seeded fixtures passed.

However, the audit found a real security defect that the implementation deferred to P3-T03: direct-id write endpoints read **pre-existing** `PERSONAL` rows without the central predicate. In particular, `PATCH /api/papers/[paperId]/comments/[commentId]` lets an ADMIN/OWNER retrieve the body and author of a comment attached to another member's `PERSONAL` annotation — content the central predicate hides. `DELETE` endpoints return unfiltered derived counts, and the PATCH/DELETE/comment-POST routes expose existence oracles (`404` vs `403`/`201`). These violate P3-T02's own acceptance criteria: "No read path returns another member's `PERSONAL` content", "another member's `PERSONAL` ... returns `404` (not `403`)", and "counts/aggregates ... use the same filters". Deferring moderation authorization to P3-T03 does not remove a T02 read exposure.

The static guard also has material false negatives: it can be satisfied by a helper name in a comment, and it does not inspect raw-SQL reads, arrow-function GETs, library repository modules, or Server Components not named `page.tsx`.

Because a security vulnerability and multiple High findings are present, the verdict is:

**`FAIL`**

No application code, schema, migration, or test was modified by this audit; only this report was added. No staging, commit, push, reset, clean, stash, or branch switch occurred.

---

## 2. Final verdict

**`FAIL`**

Basis: one BLOCKER security finding (F-01), two HIGH findings (F-02, F-03), and one MEDIUM test-guard finding (F-04). Correct implementation of the remaining scope does not offset a violation of the core acceptance criterion.

---

## 3. Audit scope

Documents inspected: `P3-ROADMAP.md` §2 T02/T03, `P3-DOMAIN-MODEL.md` §3.1/§3.4/§3.5/§5/§6, `P3-PRODUCT-DECISIONS.md` (D-02a/b/e, D-02d), `P0-product-decisions.md` §3.2, `P3-T01-IMPLEMENTATION-REPORT.md`, `P3-T01-AUDIT-REPORT.md`, and the P3-T02 implementation report.

Verification performed: full source inspection of predicate module, all read/write routes, Server Components, serializers, view-mode helpers and client consumers; independent read-path inventory via a separate explorer agent; disposable-PostgreSQL matrix with independently written fixtures and SQL capture; reproduction of write-path exposures; static-guard mutation simulation; reproduction of all test/lint/typecheck/Prisma checks; `git diff --check`.

Explicitly out of scope: P3-T03 moderation implementation, P3-T04+ functionality, and the nine non-blocking P3-T01 audit observations (confirmed untouched).

---

## 4. Independently verified implementation details

### 4.1 Central predicates — correct

`packages/core/src/visibility.ts:25-29`:
```ts
{ OR: [{ visibility: "WORKSPACE" }, { authorId: userId }] }
```
Exactly the approved `(visibility = WORKSPACE OR authorId = ctx.userId)` predicate. No role parameter exists, so OWNER/ADMIN cannot override (D-02a). `packages/core/src/visibility.ts:41-48` builds comments as:
```ts
{ OR: [{ annotationId: null }, { annotation: visibleAnnotationWhere(userId) }] }
```
This correctly distinguishes paper-level threads (`annotationId = null` → `WORKSPACE`) from annotation threads (inherit annotation visibility); replies carry their thread's `annotationId`. No unintended workspace or author filtering is present; tenancy remains in the caller.

`packages/core/package.json` exports `./visibility` → `./src/visibility.ts`. The entry point resolves in core tests, DB tests, and web routes (typechecks and tests pass).

### 4.2 Generated SQL — enforcement is server-side

Captured Prisma SQL from the independent matrix:

- Annotations:
  ```sql
  WHERE ("Annotation"."workspaceId" = $1 AND "Annotation"."paperId" = $2
    AND ("Annotation"."visibility" = CAST($3::text AS "Visibility") OR "Annotation"."authorId" = $4))
  ```
- Comments (annotation inheritance via LEFT JOIN):
  ```sql
  FROM "Comment" LEFT JOIN "Annotation" AS "j0" ON ("j0"."id") = ("Comment"."annotationId")
  WHERE ("Comment"."workspaceId" = $1 AND "Comment"."paperId" = $2
    AND ("Comment"."annotationId" IS NULL
      OR (("j0"."visibility" = CAST($3::text AS "Visibility") OR "j0"."authorId" = $4)
          AND ("j0"."id" IS NOT NULL))))
  ```
- Direct-id `findFirst` and the label `_count.annotationLinks` subquery also contain the visibility predicate.

Therefore P3-T02's "tests prove SQL-level scoping" criterion is met **for the four enforced paths**.

### 4.3 Scope hygiene

- `packages/db/prisma/schema.prisma` and all 36 migrations are unchanged (mtimes still 2026-11-26 02:21; migration count 36).
- No share/unshare route, `sharedById`, activity emission, snapshot, archive field, `Note`/`Finding`, or `KnowledgeNode` was added.
- `packages/core/src/permissions.ts` still contains only P2-era changes; no visibility parameter or P3-T03 moderation narrowing exists. `git diff HEAD` for the four previously-clean files contains only T02 import/predicate/documentation hunks (verified line-by-line).
- No file was modified after the implementation report timestamp, and no P3-T03 marker exists anywhere in source.

---

## 5. Read-path coverage analysis

### 5.1 Paths that correctly apply the predicate

| Path | Location | Enforcement |
|---|---|---|
| `GET /api/papers/[paperId]/annotations` | annotations route `86-94` | `visibleAnnotationWhere(user.id)` in `where`; nested comments inherit annotation visibility |
| `GET .../area-image` | area-image route `26-34` | `visibleAnnotationWhere(user.id)` with `id`/`paperId`/`workspaceId`; uniform 404 |
| `GET /papers/[paperId]` paper-level comments | paper page `163-177` | `visibleCommentWhere(user.id)` with `annotationId: null` |
| `GET /api/workspace/labels` | labels route `39-52` | `_count.annotationLinks` filtered by `visibleAnnotationWhere(user.id)`; `paperLinks` are not annotation-derived |

No production raw SQL touches `Annotation`/`Comment`; no `annotation.count`, `comment.count`, `aggregate`, or `groupBy` exists in application code. The activity feed, audit service, chat, digest, cron and topic modules return no annotation/comment data.

### 5.2 Paths that read pre-existing annotation/comment rows **without** the predicate

| Path | Location | Issue |
|---|---|---|
| `PATCH /annotations/[annotationId]` | detail route `20-26`, re-read `69-72` | `findUnique({where:{id}})` + workspace/paper equality only; author-only check limits response body, but `_count.comments` is read for every caller and 403-vs-404 discloses existence |
| `DELETE /annotations/[annotationId]` | detail route `20-26`, `92-98` | Same lookup; `canDeleteAnnotation` permits ADMIN/OWNER to delete another member's `PERSONAL` annotation and returns unfiltered `deletedComments` |
| `PATCH /comments/[commentId]` | comment detail route `29-36`, `54`, `63-69` | Same lookup; `canModifyComment` permits ADMIN/OWNER to return the full hidden comment (body + author) |
| `DELETE /comments/[commentId]` | comment detail route `29-36`, `87-94` | Unfiltered `deletedReplies`; 403-vs-404 oracle |
| `POST /comments` | comments route `65`, `74` | Direct-id reads of parent comment and target annotation without predicate; can attach a comment to a hidden `PERSONAL` thread and confirm its existence |

Independent reproduction (`/tmp/opencode/p3t02_leak_repro.mts`, executed against the disposable audit DB):

```
admin canModifyComment(other's comment): true
admin canDeleteAnnotation(other's annotation): true
route comment lookup sees hidden body: "SECRET PERSONAL COMMENT BODY"
predicate comment lookup: null
route annotation lookup sees hidden comment count: 2
predicate annotation lookup: null
```

This directly demonstrates a read exposure contradicting `visibleCommentWhere` and D-02a.

---

## 6. Authorization matrix results

Independent fixtures (different IDs from the implementation test) were seeded in `paper_viewer_p3t02_audit2_test`; all assertions passed using the actual `@paper-viewer/core/visibility` module:

| Scenario | Result |
|---|---|
| Author reads PERSONAL annotation | Allowed ✓ |
| Other member reads PERSONAL annotation | Hidden ✓ |
| ADMIN reads another's PERSONAL annotation | Hidden ✓ |
| OWNER reads another's PERSONAL annotation | Hidden ✓ |
| Member reads WORKSPACE annotation | Allowed ✓ |
| Author reads WORKSPACE annotation | Allowed ✓ |
| Another workspace's user | Tenant-scoped; no cross-workspace rows ✓ |
| Comment on PERSONAL annotation | Inherits PERSONAL ✓ |
| Comment on WORKSPACE annotation | Inherits WORKSPACE ✓ |
| Paper-level comment | WORKSPACE by default ✓ |
| Direct access to hidden annotation image | 404 (route test + predicate) ✓ |
| Label usage count | Filtered (2/2/1/1 by role) ✓ |

18 SQL statements were captured; all 18 contained the predicate. The matrix holds for the read paths listed in §5.1. It does **not** hold for the write endpoints in §5.2 — those are the findings.

---

## 7. Cookie and UI separation analysis

- `apps/web/lib/view-mode.ts:1-17` now documents the cookie as a UI-only lens; `readViewMode` accepts only literal `mine`.
- Server readers: annotations route `103-107` (post-SQL filter via `annotationInvolvesUser`), paper page `161,253` (post-SQL `filterThreadsByParticipant`), library page `62,65,415`.
- Client writer: `view-mode-toggle.tsx:23` writes an unsigned cookie; workspace switch deletes it (`api/workspaces/switch/route.ts:47`).
- `paper-workspace.tsx:92,134-144` does not read the cookie for annotation fetches; it refetches the endpoint, which applies SQL scoping.

Every cookie-driven filter runs **after** the Prisma `where`; no path uses the cookie to widen a query. A client-controlled cookie can only narrow the already-authorized set. No inconsistent server/client authorization was found. This part of T02 is correct.

---

## 8. Static guard assessment

The P3-T01 schema/migration assertions are intact (`annotation-visibility.test.ts:49-111`), and the new T02 guard at `119-144` passes on the current tree. A faithful simulation of its logic (`/tmp/opencode/p3t02_guard_sim.mjs`) against mutated inputs produced:

| Scenario | Result |
|---|---|
| Baseline | pass |
| Remove helper call from annotation list GET | detected |
| Remove helper call from area-image GET | detected |
| Remove helper from label count | detected |
| Remove helper from paper page | detected |
| Helper name present only in a comment, no call | **not detected** |
| New raw-SQL GET without helper | **not detected** |
| New GET exported as arrow function | **not detected** |
| New `apps/web/lib` repository module reading annotations | **not detected** |
| New Server Component not named `page.tsx` | **not detected** |

The guard also deliberately excludes PATCH/DELETE modules (`114-118`), so the §5.2 gaps are invisible to it. It is therefore not sufficient as the "static/repository test that every contribution read uses the central helper" required by the roadmap. This is a test-quality gap, not a current bypass by itself.

---

## 9. Regression test results (independently reproduced)

| Check | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | 11 files, 74 passed |
| `pnpm --filter @paper-viewer/web test` | 70 files, 700 passed |
| `pnpm --filter @paper-viewer/db test` | 34 passed, 82 skipped |
| `pnpm --filter @paper-viewer/storage test` | 2 passed |
| Full workspace `pnpm -r test` | 810 passed, 82 skipped |
| `test:visibility-enforcement-db` (disposable DB) | 6/6 passed |
| P3-T01 `test:visibility-db` | 6/6 passed |
| P2 `test:topic-db` / `topic-graph-db` / `paper-topics-db` | 17 / 29 / 8 passed, run sequentially |
| `pnpm -r lint` (core, storage, db, web) | all passed |
| `prisma validate` | valid |
| `prisma migrate status` | 36 migrations, up to date |
| `prisma migrate diff` | empty |
| `git diff --check` | clean |

All implementation-report numbers were reproduced exactly. The DB suites used `paper_viewer_p3t02_audit2_test`, explicitly disposable and distinct from `DATABASE_URL`; pre-existing P3-T01/P2 databases were not touched.

---

## 10. Findings and recommendations

### F-01 — BLOCKER — Comment PATCH returns hidden PERSONAL comment content to ADMIN/OWNER

- **Location:** `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts:29-36, 54, 63-69`; enabled by `packages/core/src/permissions.ts:88-93`.
- **Technical explanation:** `findComment` uses `findUnique({ where: { id } })` with only workspace/paper equality. The central `visibleCommentWhere` is never applied. `canModifyComment("admin", false)` returns `true`, so an admin/owner who knows a comment id can PATCH a comment on another member's `PERSONAL` annotation; the response includes the body and author.
- **Evidence:** independent reproduction output above (`route comment lookup sees hidden body: "SECRET PERSONAL COMMENT BODY"` while `predicate comment lookup: null`).
- **Impact:** direct confidentiality breach; OWNER/ADMIN override explicitly forbidden by D-02a and P3-T02 acceptance criterion 10.
- **Recommended action:** scope the detail lookup with `visibleCommentWhere(user.id)` (e.g. `findFirst`) and return a uniform `404` for hidden rows; keep editing of personal threads author-only when T03 narrows moderation.

### F-02 — HIGH — Unfiltered derived counts and 404/403 existence oracles in DELETE/PATCH detail routes

- **Location:** `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.ts:20-26, 41, 45, 89, 93, 98`; `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts:29-35, 50, 55, 84, 88, 94`.
- **Technical explanation:** both detail helpers load `_count` without a visibility predicate. `DELETE` returns `deletedComments` / `deletedReplies` for rows the caller cannot read. Distinct `404` (missing) vs `403` (exists, unauthorized) responses disclose existence.
- **Evidence:** reproduction shows `canDeleteAnnotation("admin", false) === true`, route count `2`, predicate lookup `null`; route source shows the distinct status codes.
- **Impact:** metadata leak and existence oracle for another member's `PERSONAL` contributions; violates the `404`-not-`403` requirement and the counts requirement.
- **Recommended action:** apply the central predicates to both detail lookups, return uniform `404` for hidden rows, and omit or filter the counts for hidden artifacts.

### F-03 — HIGH — Comment POST validates against hidden rows by direct id

- **Location:** `apps/web/app/api/papers/[paperId]/comments/route.ts:65-77, 80-94`.
- **Technical explanation:** `comment.findUnique(parentId)` and `annotation.findUnique(annotationId)` check only workspace/paper. A member can attach a reply to a hidden `PERSONAL` thread; the `201` response confirms existence. The created comment is itself invisible to its author because the annotation relation fails their predicate.
- **Evidence:** code inspection plus reproduction that `findUnique` returns the hidden row while `findFirst` with `visibleAnnotationWhere`/`visibleCommentWhere` returns `null`.
- **Impact:** existence oracle and writes into inaccessible threads; inconsistent UI state.
- **Recommended action:** apply the predicates to both validation reads and return uniform `404`/`400` without distinguishing hidden from missing.

### F-04 — MEDIUM — Static guard has material false negatives

- **Location:** `packages/db/tests/annotation-visibility.test.ts:119-144`.
- **Technical explanation:** detection requires `export async function GET` or `page.tsx`, and checks only for the helper *name* anywhere in the file. Raw SQL, arrow-function GETs, library repository modules, non-page Server Components, and comment-only mentions evade it.
- **Evidence:** mutation-simulation table in §8.
- **Impact:** future read paths can silently bypass the central helper; the roadmap's repository-wide guard requirement is only partially met.
- **Recommended action:** detect all files containing any Annotation/Comment read (including `$queryRaw`, `count`, `aggregate`, nested includes), require an actual helper call in the query `where`, and include `apps/web/components` and `packages/db/src`.

### F-05 — INFO — No application path currently creates PERSONAL annotations

- **Location:** `packages/db/prisma/schema.prisma:645`; annotations POST `135-162`.
- **Evidence:** DB default is `WORKSPACE` and no production assignment to `visibility` exists.
- **Impact:** limits present-day exploitability of F-01–F-03 to manually seeded/migrated rows, but does **not** remove the defect: the schema, tests and future tasks all support `PERSONAL`, and D-02a forbids the override regardless.
- **Recommended action:** do not treat this as justification; fix the read paths.

### F-06 — INFO — E2E and full Next build not run

- **Evidence:** no app stack started; all package typechecks pass; no UI component modified by T02.
- **Impact:** verification-scope limitation only.

### F-07 — INFO — No schema/migration or P3-T03/P3-T04 scope breach

- **Evidence:** schema/migration mtimes unchanged, 36 migrations, no share/activity/snapshot/moderation code, `permissions.ts` unchanged from P2, no files modified after the implementation report.
- **Impact:** positive finding; no action.

---

## 11. Known limitations

1. The independent matrix used a disposable PostgreSQL database; the production/shared databases were not touched.
2. Playwright/E2E specs were not run (no live app stack); web Vitest suites and DB matrix were.
3. The full Next.js production build was not run; package typechecks pass.
4. The static-guard mutation analysis was a faithful simulation of the guard's logic outside the repo, not a modification of the shipped test.
5. There is no direct annotation/comment GET detail route; concealment was tested via the area-image route and direct-id `findFirst` queries.

---

## 12. Git preservation report

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 68 |
| Deleted tracked | 3 |
| Untracked entries | 95 |
| Untracked expanded files | 195 (194 at audit start + this report) |
| `git diff --check` | clean |
| Commit / push / branch switch / reset / clean / stash | none |
| Application code / tests / schema / migrations modified by audit | none |

The audit added only `docs/architecture/P3-T02-AUDIT-REPORT.md`. The disposable audit database was dropped; pre-existing P3-T01/P2 databases are untouched.

**Stop condition observed:** no findings were fixed, P3-T03 was not started, and no corrective work was performed. Explicit authorization is required before any fix or subsequent task.
