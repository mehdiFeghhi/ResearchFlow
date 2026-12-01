# P3-T01 — Independent Implementation Audit Report

**Task audited:** P3-T01 — Visibility Schema Foundation
**Audit type:** Independent, evidence-based, read-only (one report file added)
**Date:** 2026-11-26
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD at audit start:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Implementation report:** `docs/architecture/P3-T01-IMPLEMENTATION-REPORT.md`

---

## 1. Executive summary

The P3-T01 implementation matches its approved scope and its implementation report. The schema adds exactly the approved `Visibility` enum, `Annotation.visibility` (default `WORKSPACE`), nullable `Annotation.sharedAt`, and the two approved indexes. The migration is additive, touches only `Annotation`, and preserves all existing rows and associations. Fresh-install, raw-SQL upgrade, and the canonical `prisma migrate deploy` upgrade path were independently reproduced without drift. All reported test, lint, and typecheck results were reproduced. The P2 closure guard still detects missing, reordered, inserted-between, and renamed P2 migrations and still scans for destructive changes to protected P2 objects.

No Blocker, High, or Medium finding was identified. Nine non-blocking observations are documented; the most notable are a now-redundant pre-existing index and two narrow test assertions. The audit therefore returns:

**`PASS WITH DOCUMENTED LOW-RISK LIMITATIONS`**

No code, schema, migration, test, or documentation was modified by this audit; only this report was added. No staging, commit, push, reset, clean, stash, or branch switch occurred.

---

## 2. Audit scope and method

### 2.1 Documents read

- `docs/architecture/P3-ROADMAP.md` (§2 P3-T01 acceptance criteria)
- `docs/architecture/P3-DOMAIN-MODEL.md` (§3.1 Visibility, §3.4 Annotation, §3.5 Comment, §9 invariants)
- `docs/architecture/P3-PRODUCT-DECISIONS.md` (D-02a/b/c/d/e, §4, §9)
- `docs/architecture/P3-D11-FINAL-DECISION-REPORT.md` (retain-and-archive, R-06 boundary)
- `docs/architecture/P3-T01-IMPLEMENTATION-REPORT.md`
- `docs/architecture/P2-T06-REPORT.md` and the P2 closure/migration tests

### 2.2 Approved P3-T01 criterion (extracted)

From `P3-ROADMAP.md` §2 P3-T01:

1. New `Visibility` enum: `PERSONAL`, `WORKSPACE`.
2. `Annotation.visibility` with default `WORKSPACE`.
3. Nullable `Annotation.sharedAt`.
4. Indexes `(workspaceId, visibility, authorId)` and `(workspaceId, paperId, visibility)`.
5. Additive migration; existing annotations backfilled to `WORKSPACE` with `sharedAt = NULL`.
6. No read filtering, share endpoint, unshare, activity emission, moderation change, `Note`/`Finding`, author snapshots, UI, or cookie change.
7. No `sharedById`, no new user FK, no FK action change.
8. Static test asserting no route reads `visibility` before P3-T02.

### 2.3 Method

- Inspected working tree, schema, generated migration SQL, tests, package scripts, and implementation report.
- Isolated the `Annotation` model by diffing it against `HEAD`.
- Created disposable PostgreSQL databases and independently ran:
  - `prisma migrate deploy` on an empty database;
  - `prisma migrate status` and re-apply;
  - `prisma migrate diff` (database→schema and migrations→schema);
  - the P3-T01 DB and upgrade suites;
  - a fixed-ID manual backfill rehearsal;
  - a canonical 35→36 `prisma migrate deploy` upgrade on a pre-P3 database;
  - the P2 DB suites sequentially;
  - the full non-DB workspace suites and package typechecks.
- Simulated P2 migration-list mutations to test the closure guard's detection power.
- Compared fresh and upgraded physical schemas with `pg_dump`/`diff`.

---

## 3. Initial Git state (Phase 0 evidence)

Captured before any inspection or test execution:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 64 |
| Deleted tracked | 3 |
| Untracked entries (`git status` lines) | 90 |
| Untracked expanded files | 187 |
| `git diff --check` | clean |

Deleted tracked files: `DEPLOYMENT.md`, `DEPLOYMENT.zh-CN.md`, `README.zh-CN.md`.

This matches the reference state given for the audit. The implementation report records a pre-task state of 86 untracked entries / 182 files. The difference reconciles exactly with P3-T01: one new migration directory (one `git status` entry, one file), three new test files (three entries, three files), and the implementation report inside the already-untracked `docs/` directory (no new `git status` entry because `docs/` is already collapsed, one file). Thus `86 + 4 = 90` entries and `182 + 5 = 187` files.

---

## 4. Schema audit

### 4.1 `Visibility` enum

- `packages/db/prisma/schema.prisma:93-96` defines exactly:
  ```prisma
  enum Visibility {
    PERSONAL
    WORKSPACE
  }
  ```
- Only the two approved values exist; no third level, public value, or per-user grant.
- The enum is placed with the existing enums and follows repository conventions.
- The database representation is a native PostgreSQL enum (`CREATE TYPE "Visibility" AS ENUM ('PERSONAL', 'WORKSPACE')`), matching the configured `provider = "postgresql"` (`migration_lock.toml`).
- No duplicate/conflicting `Visibility` type exists (fresh migration succeeded).

### 4.2 `Annotation.visibility`

- `packages/db/prisma/schema.prisma:645`:
  ```prisma
  visibility     Visibility        @default(WORKSPACE)
  ```
- Database (`\d "Annotation"` on a fresh migrated DB):
  - type `"Visibility"`, `not null`, default `'WORKSPACE'::"Visibility"`.
- Existing application behavior is preserved: the annotation POST route does not send `visibility`, so the DB default applies.
- No unrelated model received a `visibility` field (grep over the schema finds `visibility` only in the enum and `Annotation`).
- No unexpected nullable behavior: `visibility` is `NOT NULL`.

### 4.3 `Annotation.sharedAt`

- `packages/db/prisma/schema.prisma:648`: `sharedAt DateTime?`.
- Database: `timestamp(3) without time zone`, `YES` nullable, no column default.
- Existing rows remain `NULL` unless explicitly written (verified below).
- No trigger, middleware, or Prisma extension sets `sharedAt` implicitly (grep finds no code references outside schema/tests).
- Not placed on any other model.

### 4.4 `Annotation` diff versus `HEAD`

The complete `Annotation` model diff against `HEAD` is exactly:

```diff
+  /// P3-T01 — read visibility. Existing rows and new rows default to WORKSPACE.
+  visibility     Visibility        @default(WORKSPACE)
+  /// P3-T01 — set only when an explicit PERSONAL → WORKSPACE share occurs.
+  /// Nullable; existing and default-WORKSPACE rows intentionally remain null.
+  sharedAt       DateTime?
...
   @@index([workspaceId, paperId])
+  @@index([workspaceId, visibility, authorId])
+  @@index([workspaceId, paperId, visibility])
```

No ownership, attribution, snapshot, archive, or FK field was added or changed. Both existing relations retain their original actions:
- `workspacePaper … onDelete: Cascade`
- `author … onDelete: Cascade`
- `authorId` remains required (`String`).

The `Comment` model is byte-identical to its `HEAD` version (verified with a model-block diff), confirming that comment relationships and FK actions were untouched.

`prisma validate` reports the schema valid.

---

## 5. Migration audit

**File:** `packages/db/prisma/migrations/20261126120000_annotation_visibility/migration.sql`

### 5.1 Statement-by-statement

| Lines | Statement | Assessment |
|---|---|---|
| 17 | `CREATE TYPE "Visibility" AS ENUM ('PERSONAL', 'WORKSPACE')` | Correct, both approved values, PostgreSQL-compatible |
| 20-22 | `ALTER TABLE "Annotation" ADD COLUMN "visibility" … NOT NULL DEFAULT 'WORKSPACE', ADD COLUMN "sharedAt" TIMESTAMP(3)` | Additive; `sharedAt` nullable with no default |
| 25-26 | `CREATE INDEX "Annotation_workspaceId_visibility_authorId_idx" ON "Annotation"("workspaceId", "visibility", "authorId")` | Correct table and column order |
| 29-30 | `CREATE INDEX "Annotation_workspaceId_paperId_visibility_idx" ON "Annotation"("workspaceId", "paperId", "visibility")` | Correct table and column order |

There is no `DROP`, `DELETE`, `TRUNCATE`, or `UPDATE`; no other table is referenced.

### 5.2 Additivity and history

- The migration directory is the only new migration: 36 total, latest `20261126120000_annotation_visibility`, previous `20261125160000_topic_archive_batch`.
- No historical migration is modified in Git; all tracked migration files are unmodified.
- Filesystem mtimes show historical migration SQL unchanged since their original dates; only the new file is dated 2026-11-26 02:21.
- The migration lock still declares `postgresql`.
- `git diff --check` is clean.

### 5.3 Prisma-expected SQL equivalence

`prisma migrate diff --from-migrations <35 pre-P3 migrations> --to-schema-datamodel <current schema>` produced:

```sql
CREATE TYPE "Visibility" AS ENUM ('PERSONAL', 'WORKSPACE');
ALTER TABLE "Annotation" ADD COLUMN "sharedAt" TIMESTAMP(3),
ADD COLUMN "visibility" "Visibility" NOT NULL DEFAULT 'WORKSPACE';
CREATE INDEX "Annotation_workspaceId_visibility_authorId_idx" ON "Annotation"("workspaceId", "visibility", "authorId");
CREATE INDEX "Annotation_workspaceId_paperId_visibility_idx" ON "Annotation"("workspaceId", "paperId", "visibility");
```

The only difference from the checked-in migration is the order of the two `ADD COLUMN` clauses inside the same `ALTER TABLE`; semantics are identical. This confirms the hand-written SQL matches Prisma's expected delta.

### 5.4 Fresh installation

On a new disposable PostgreSQL 16 database:
- `prisma migrate deploy` → all 36 migrations applied successfully.
- `_prisma_migrations` recorded 36 finished migrations.
- Re-running `prisma migrate deploy` → “No pending migrations to apply.”
- `prisma migrate status` → “Database schema is up to date!”
- `prisma migrate diff --from-url <fresh> --to-schema-datamodel <schema> --script` → “This is an empty migration.”
- `prisma migrate diff --from-migrations <all> --to-schema-datamodel <schema>` (shadow DB) → empty.

### 5.5 Upgrade scenario (raw SQL test)

A genuine pre-P3 database was built by applying exactly the 35 migrations preceding `20261126120000_annotation_visibility` (no `visibility`/`sharedAt` columns). The shipped `annotation-visibility-upgrade.test.ts` passed 1/1 against it. The test seeds a legacy annotation and comment, applies the real `migration.sql` via `psql`, and checks backfill, data preservation, new-row defaults, and index creation.

### 5.6 Canonical upgrade path (independent)

Because the shipped upgrade test uses `psql` and does not update `_prisma_migrations`, the audit independently performed the real operator path:

- Built a 35-migration database with seeded legacy annotation (`a2`) and comment (`c2`).
- Ran `prisma migrate deploy` with the real schema/migrations directory.
- Result: 35 → 36 recorded migrations; `a2` became `WORKSPACE` with `sharedAt = NULL`; all other fields and `workspaceId`/`paperId`/`authorId` unchanged; `c2` unchanged including `annotationId`; `prisma migrate status` → up to date; `prisma migrate diff` → empty.

### 5.7 Idempotency and drift

- Canonical re-application via Prisma is a no-op with no pending migration.
- Fresh and upgraded physical schemas are identical under `pg_dump -s` (only pg_dump’s random `\restrict` tokens differ).
- The raw SQL is not self-idempotent (`CREATE TYPE`/`ADD COLUMN`/`CREATE INDEX` lack `IF NOT EXISTS`), but this is standard Prisma behavior and the migration ledger prevents re-execution. No defect.

---

## 6. Backfill and data-preservation audit

### 6.1 Independent fixed-ID rehearsal

A pre-P3 database was seeded with fixed identifiers:

- `User u1`, `Workspace w1`, `WorkspaceMembership m1`, `Paper p1`, `WorkspacePaper wp1`
- `Annotation a1` (`pageNumber 5`, `position {"x":1}`, `quotedText "quote"`, `areaImage "img"`)
- `Comment c1` (`body "comment body"`)

Snapshots were taken, the real migration SQL was applied, and rows were compared with `EXCEPT`:

| Check | Result |
|---|---|
| Annotation row count | unchanged (1 → 1) |
| Pre-existing annotation columns differ | 0 rows |
| `workspaceId` / `paperId` / `authorId` | unchanged (`w1` / `p1` / `u1`) |
| `quotedText` / `areaImage` / `pageNumber` / `position` | unchanged |
| New `visibility` | `WORKSPACE` |
| New `sharedAt` | `NULL` |
| Comment rows differ | 0 rows |
| Comment body / association | unchanged |

### 6.2 Canonical deploy rehearsal

The 35→36 `prisma migrate deploy` rehearsal independently confirmed the same preservation for a different seeded row set (`Annotation a2`, `Comment c2` with `annotationId = a2`).

### 6.3 Assessment

Backfill is correct and data-preserving. Existing workspace/paper associations, author references, annotation content, and comments are unchanged. No record was deleted or rewritten.

---

## 7. Index audit

Database definitions (`pg_get_indexdef`) on the fresh schema:

| Index | Valid | Unique | Definition |
|---|---|---|---|
| `Annotation_pkey` | yes | yes | `(id)` |
| `Annotation_workspaceId_paperId_idx` | yes | no | `("workspaceId", "paperId")` (pre-existing) |
| `Annotation_workspaceId_paperId_visibility_idx` | yes | no | `("workspaceId", "paperId", visibility)` |
| `Annotation_workspaceId_visibility_authorId_idx` | yes | no | `("workspaceId", visibility, "authorId")` |

- Both required indexes exist on the correct table with the exact approved column order.
- Migration SQL and Prisma schema agree.
- The pre-existing index was retained as approved.
- No duplicate index name or invalid index exists.
- **Design note (F-01):** `Annotation_workspaceId_paperId_idx` is a strict left-prefix of the new `(workspaceId, paperId, visibility)` index and is therefore redundant for read and FK-support purposes. This is a minor write/storage overhead, not a correctness defect, and removing it is not part of the approved T01 scope.

---

## 8. Test-quality audit

### 8.1 `packages/db/tests/annotation-visibility.test.ts` (8 tests, source-text guards)

- Asserts the enum, `visibility` default, nullable `sharedAt`, both indexes, and absence of `sharedById`/snapshots/archive fields.
- Asserts the migration creates the enum/columns/indexes and contains no `DROP`/`TRUNCATE`/`DELETE`/`UPDATE "Annotation"`.
- Asserts no file under `apps/web/app` or `apps/web/lib` mentions `visibility`/`sharedAt`.
- These are source-text checks, but they are backed by real DB tests; the suite is not source-text-only.
- Minor weaknesses (F-02): the no-read scan excludes `apps/web/components`, `packages/core`, and `packages/db/src`; the token regex also matches comments and unrelated uses; the `/Note|Finding/` out-of-scope check is case-sensitive. No current violation exists.

### 8.2 `packages/db/tests/annotation-visibility.db.test.ts` (6 tests, real PostgreSQL)

- Verifies new default `WORKSPACE` + `sharedAt NULL`.
- Verifies explicit `PERSONAL` + explicit `sharedAt` while preserving content.
- Verifies PostgreSQL enum labels `["PERSONAL", "WORKSPACE"]`.
- Verifies `information_schema` nullability/default for both columns.
- Verifies both indexes plus the retained pre-existing index.
- Verifies the existing API creation shape (omit `visibility`, with `labels.create`).
- No mocks; real constraints and defaults are exercised.
- Negative cases are partly implicit: `NOT NULL` and enum typing enforce rejection at the database level, but no explicit invalid-value insert test exists.
- Safety guard requires the DB name to match `test|p3_t01` and not equal `DATABASE_URL` (F-04).

### 8.3 `packages/db/tests/annotation-visibility-upgrade.test.ts` (1 test, real PostgreSQL + psql)

- Truncates, simulates the pre-T01 shape, seeds a legacy annotation and comment, applies the real migration SQL, and checks count, backfill, `sharedAt`, all content fields, comment body, new-row default, and indexes.
- Does not explicitly assert `workspaceId`/`paperId`/`authorId` or the comment’s `annotationId` (F-03); the audit verified these independently.
- Uses `psql`, so the migration ledger is not updated (F-06); documented in the implementation report.

### 8.4 Rerun results

| Suite | Result |
|---|---|
| `packages/db` default (`pnpm --filter @paper-viewer/db test`) | 8 files passed, 6 skipped; 33 passed, 76 skipped |
| P3 visibility DB suite | 6/6 passed |
| P3 upgrade suite (true pre-P3 DB) | 1/1 passed |
| P2 closure static suite | 4/4 passed |

Tests that cannot be rerun in this audit environment: Playwright/E2E specs (no app stack) and a full Next.js production build. See §12.

---

## 9. P2 closure guard audit

**File:** `packages/db/tests/p2-closure-migrations.test.ts`

The current guard asserts:

1. At least 35 migrations exist.
2. The three P2 migrations (`20261124150000_topic_hierarchy`, `20261125120000_topic_graph_relations`, `20261125160000_topic_archive_batch`) are present contiguously and in order, starting at the index of the first.
3. PostgreSQL remains the provider.
4. No migration SQL drops the legacy `topics`/`keywords`/`tags` columns or the `Topic`/`WorkspacePaperTopic`/`TopicRelation` tables.
5. The legacy arrays and canonical topic models/enums remain in the Prisma schema.

Mutation simulation against the actual 36-entry migration list:

| Scenario | Guard result |
|---|---|
| Baseline | pass |
| Missing first P2 migration | detected (fail) |
| Missing middle P2 migration | detected |
| Missing last P2 migration | detected |
| Reordered P2 migrations | detected |
| Unrelated migration inserted between P2 migrations | detected |
| Renamed P2 migration | detected |

The guard is not an existence-only check, and the new P3 migration does not bypass it: the destructive scan concatenates every migration including T01, and T01 contains no destructive statement.

The prior version was not available for textual comparison: the file is untracked, has no Git history, and no unreachable/reflog blob contains an earlier copy. The implementation report states only the terminal-three assumption was replaced; the current behavior is consistent with that description and preserves the guard’s intent. This is recorded as F-07.

---

## 10. Scope compliance

### 10.1 Prohibited constructs

Repository-wide searches found:

- No application code references to `visibility`/`sharedAt` outside the schema, migration, and DB tests.
- No `sharedById`, `authorNameSnapshot`, or `actorNameSnapshot` outside migration/test guard text.
- No `Note`, `Finding`, `Contribution`, or `KnowledgeNode` model.
- No share/unshare route files and no `CONTENT_SHARED` emission.
- No change to `Annotation`/`Comment` FK actions.
- No archive field on `Annotation` (the only `archivedAt` is the pre-existing P2 `Topic` field).
- No API route, UI, or component modification attributable to P3-T01.

### 10.2 File-level evidence

Files modified after 2026-11-26 02:15 (implementation window), excluding migrations/tests/docs:

- `packages/db/prisma/schema.prisma` (02:21)
- `packages/db/package.json` (02:22; only the two visibility scripts are P3-T01)
- `apps/web/tsconfig.tsbuildinfo` (02:24; git-ignored build cache, confirmed by `git check-ignore`)

Tests touched: the three P3 tests and `p2-closure-migrations.test.ts`. Documentation touched: the implementation report. No application source.

### 10.3 Decision boundaries

- D-11 retain-and-archive was not translated into schema: no archive column/table, no archival behavior, no admin read path.
- R-06 was not assumed: no snapshots, no nullable author, no FK change.
- Historical attribution, artifact ownership, and current access permission remain distinct; T01 adds only read-visibility vocabulary and one-way share metadata.
- Unshare (D-02d) remains unimplemented and no transition endpoint exists.

---

## 11. Regression verification

Independently executed, with exact results:

| Check | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | 10 files, 70 tests passed |
| `pnpm --filter @paper-viewer/storage test` | 2 files, 2 tests passed |
| `pnpm --filter @paper-viewer/web test` | 68 files, 694 tests passed |
| `pnpm --filter @paper-viewer/db test` | 33 passed, 76 DB-gated skipped |
| Total non-DB workspace | 799 passed, 76 skipped (matches report) |
| P2-T01 topic DB suite | 17/17 passed |
| P2-T03 topic-graph DB suite | 29/29 passed |
| P2-T05 paper-topics DB suite | 8/8 passed |
| P2 suites run sequentially | yes, same disposable DB |
| `pnpm -r lint` (core, storage, db, web) | all four passed |
| `prisma validate` | valid |
| Fresh `migrate deploy` (36) + re-apply | applied; no pending |
| Fresh drift (`migrate diff`) | empty |
| Migrations→schema diff | empty |
| Upgrade (psql test) | 1/1; post-upgrade drift empty |
| Upgrade (canonical deploy) | 35→36; status up to date; drift empty |
| Fresh vs upgraded `pg_dump -s` | identical apart from pg_dump random tokens |
| `git diff --check` | clean |

This independently confirms the implementation report’s numerical claims (799 passed / 76 skipped; web 694; P2 17+29+8; four packages lint/typecheck).

---

## 12. Known limitations assessment

| Limitation | Assessment |
|---|---|
| Playwright/E2E not run | Acceptable for P3-T01. No route, UI, or runtime behavior changed; the annotation route is unmodified and all web unit tests pass. E2E remains advisable before a release, not a T01 blocker. |
| Full Next.js production build not run | Acceptable. TypeScript checks pass for all packages; a schema-only change with no app references cannot affect bundling. |
| Upgrade rehearsal requires `psql` and a disposable pre-migration DB | Accepted, and independently supplemented by a canonical `prisma migrate deploy` 35→36 rehearsal. |
| P2 DB suites must run sequentially | Confirmed; sequential runs pass. Concurrent runs truncate shared tables and interfere. Test-harness limitation, not a schema regression. |
| Manual upgrade test does not update `_prisma_migrations` | Documented and confirmed. It is a backfill-semantics rehearsal; the canonical path was independently verified. |
| No R-06/D-11 work | Correct per approved scope. |

---

## 13. Findings classified by severity

### BLOCKER

None.

### HIGH

None.

### MEDIUM

None.

### LOW

#### F-02 — Static no-read guard is narrower and broader than ideal

- **File:** `packages/db/tests/annotation-visibility.test.ts:113-133`.
- **Evidence:** Scans only `apps/web/app` and `apps/web/lib`; a token regex matches comments/unrelated uses; excludes `apps/web/components`, `packages/core`, `packages/db/src`. The `/Note|Finding/` check at line 109 is case-sensitive.
- **Verification:** Read the test; repository-wide grep shows zero current references outside the schema/migration/DB tests.
- **Impact:** A future pre-T02 read path placed in components or packages could evade the guard; unrelated comments could false-positive. No current defect.
- **Recommended action (optional):** Extend the scan to all source roots and ignore comments, or add an AST-based check in a later task.

#### F-03 — Upgrade test omits explicit association assertions

- **File:** `packages/db/tests/annotation-visibility-upgrade.test.ts:147-163`.
- **Evidence:** Asserts backfill, `sharedAt`, content fields, count, comment body, and indexes, but not `workspaceId`, `paperId`, `authorId`, or the comment’s `annotationId`.
- **Verification:** Audit’s fixed-ID rehearsal and canonical deploy rehearsal produced zero diffs for all pre-existing columns and associations.
- **Impact:** The test alone would not catch an erroneous association rewrite that preserved content. Independent evidence closes the gap for T01.
- **Recommended action (optional):** Add explicit association assertions.

### INFO

#### F-01 — Pre-existing `(workspaceId, paperId)` index is now redundant

- **Files:** `packages/db/prisma/schema.prisma:656`; `migration.sql:29-30`.
- **Evidence:** `pg_get_indexdef` shows `Annotation_workspaceId_paperId_idx (workspaceId, paperId)` and the new `(workspaceId, paperId, visibility)` index. The former is a strict left-prefix of the latter.
- **Impact:** Minor write/storage overhead; no correctness impact. Retention is consistent with the approved “pre-existing index remains” scope.
- **Recommended action:** Consider dropping it in a later additive migration after query-plan/FK review, or document intentional retention.

#### F-04 — Disposable-database guards use inconsistent name substrings

- **Files:** `annotation-visibility.db.test.ts:17-27` (`test|p3_t01`); `annotation-visibility-upgrade.test.ts:26-36` (`p3t01_upgrade`).
- **Evidence:** A clearly disposable database named `paper_viewer_p3t01_audit_fresh` was rejected because it lacked literal `test`/`p3_t01`; conversely, any name containing `test` passes.
- **Impact:** Usability and weak negative-space safety for destructive tests; not a schema or data defect. The tests also refuse the configured `DATABASE_URL`.
- **Recommended action:** Standardize on a suffix convention (e.g. `_test`, `_p3t01_upgrade`) or require an explicit opt-in flag.

#### F-05 — Raw migration SQL is not self-idempotent

- **File:** `migration.sql:17-30`.
- **Evidence:** `CREATE TYPE`, `ADD COLUMN`, and `CREATE INDEX` lack `IF NOT EXISTS`; re-running via `psql` fails. Prisma’s ledger prevents re-execution.
- **Impact:** None under canonical Prisma execution; consistent with every other migration in the repository.
- **Recommended action:** None.

#### F-06 — Shipped upgrade test does not exercise the canonical Prisma upgrade path

- **File:** `annotation-visibility-upgrade.test.ts:129-131`.
- **Evidence:** Applies SQL with `psql`, leaving `_prisma_migrations` unrecorded. On a genuine pre-P3 DB, `migrate status` after this test would report T01 pending and `migrate deploy` would collide with existing objects.
- **Verification:** The audit independently ran the canonical 35→36 `prisma migrate deploy` path successfully (backfill correct, status up to date, drift empty).
- **Impact:** Test-only artifact; production upgrades are safe. Documented in the implementation report.
- **Recommended action:** Optionally add a `migrate deploy`-based upgrade test or keep the explicit distinction.

#### F-07 — Prior P2 closure test version unavailable for diff

- **File:** `packages/db/tests/p2-closure-migrations.test.ts`.
- **Evidence:** The file is untracked; `git log`, reflog, and unreachable-blob inspection found no earlier copy.
- **Verification:** Mutation simulation (missing/reorder/insert/rename) shows the current guard detects all cases; the destructive scan is unchanged in intent.
- **Impact:** Textual comparison is impossible; behavioral intent is preserved and not weakened to existence-only.
- **Recommended action:** None.

#### F-08 — Playwright/E2E and full production build were not run

- **Evidence:** Implementation report limitation; the audit environment has no running app stack and no production build was requested.
- **Impact:** Low for a schema-only, no-UI change; unit/typecheck coverage is complete.
- **Recommended action:** Run in CI/release verification.

#### F-09 — Comment-inheritance rule is documented only in architecture docs

- **Files:** `packages/db/prisma/schema.prisma:685` (`Comment` model); `P3-DOMAIN-MODEL.md` §3.5/§9.
- **Evidence:** No independent `Comment.visibility` field (correct); the inheritance rule is stated in the domain model but not as a schema comment.
- **Impact:** Documentation-only; no runtime effect.
- **Recommended action (optional):** Add a short schema comment pointing to the inheritance rule for future implementers.

---

## 14. Final verdict

**`PASS WITH DOCUMENTED LOW-RISK LIMITATIONS`**

Rationale against the PASS criteria:

| Criterion | Result |
|---|---|
| Correct schema | Pass |
| Safe additive migration | Pass |
| Correct backfill | Pass |
| Existing data preserved | Pass |
| No material regression | Pass (799 non-DB tests, P2 DB suites, typechecks; fresh/upgrade drift empty) |
| P2 closure guard not weakened | Pass (detects missing/reorder/insert/rename; destructive scan intact) |
| No scope violation | Pass |
| No Blocker or High finding | Pass |

The documented limitations are verification-scope items (E2E/full build not run; psql-based upgrade rehearsal) plus non-blocking observations. None is a material defect in P3-T01.

P3-T02 has **not** been started. No corrective implementation was performed.

---

## 15. Final Git state and preservation verification

After all inspection, test execution, cleanup of the audit’s disposable databases, and creation of this report:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 64 |
| Deleted tracked | 3 |
| Untracked entries | 90 |
| Untracked expanded files | 188 (187 at audit start + this report inside the already-untracked `docs/`) |
| `git diff --check` | clean |
| Commit / push / branch switch / reset / clean / stash | none |
| Application code / schema / migration / test modification | none |
| Files added by audit | `docs/architecture/P3-T01-AUDIT-REPORT.md` only |

Pre-existing user changes are intact. The implementation’s disposable databases (`paper_viewer_p3t01_test`, `_upgrade`, `_expected`) were not modified; the audit used and then dropped its own separately named databases.

**Audit complete. Awaiting explicit approval before any corrective implementation or P3-T02 work.**
