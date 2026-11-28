# P3-T01 — Visibility Schema Foundation: Implementation Report

**Status:** `P3-T01 COMPLETE WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-11-26
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Task:** P3-T01 only. P3-T02–P3-T05 were not implemented.

---

## 1. Objective and scope

Add the physical visibility foundation for contributions without changing any runtime behavior:

- `Visibility` enum: `PERSONAL`, `WORKSPACE`.
- `Annotation.visibility` defaulting to `WORKSPACE`.
- Nullable `Annotation.sharedAt`.
- Indexes `(workspaceId, visibility, authorId)` and `(workspaceId, paperId, visibility)`.
- Migrate existing annotations to `WORKSPACE` with `sharedAt = NULL`.

**Not implemented:** read enforcement, moderation changes, activity emission, share endpoint, unshare, `sharedById`, identity snapshots, author/actor FK changes, archive fields, `Note`/`Finding`, contribution tables, `KnowledgeNode`, or any Topic change.

---

## 2. Initial Git state

Verified before editing:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 64 |
| Deleted tracked | 3 |
| Untracked entries | 86 |
| Untracked files | 182 |
| `git diff --check` | clean |

This matched the reference state.

---

## 3. Existing architecture discovered

- **Database:** PostgreSQL + Prisma (`provider = "postgresql"`, migration lock confirms PostgreSQL).
- **Migration history:** 35 migrations before this task; latest was `20261125160000_topic_archive_batch`.
- **`Annotation` model:** `id`, `workspaceId`, `paperId`, `authorId`, `type`, `pageNumber`, `position`, `quotedText`, `areaImage`, timestamps; composite FK to `WorkspacePaper(workspaceId, paperId)`; `authorId` FK to `User` with `ON DELETE CASCADE`; index `(workspaceId, paperId)`.
- **No existing visibility concept:** no `Visibility` enum, no `visibility` or `sharedAt` column, no `sharedById`.
- **Annotation creation:** `apps/web/app/api/papers/[paperId]/annotations/route.ts` creates an annotation without a visibility field. A DB default is therefore the behavior-preserving mechanism.
- **Audit:** `AuditAction.CONTENT_SHARED` already exists but is unused; no new audit field is needed in T01.
- **Migration style:** additive raw-SQL migrations, never editing applied migrations; enum creation and `NOT NULL DEFAULT` column additions are established patterns.
- **Tests:** package Vitest suites; DB tests are gated on disposable-DB environment variables; `p2-closure-migrations.test.ts` asserted the P2 migrations were the terminal three entries.

---

## 4. Schema changes

### 4.1 New enum

```prisma
enum Visibility {
  PERSONAL
  WORKSPACE
}
```

Documented as P3-T01 only; enforcement is deferred to P3-T02.

### 4.2 `Annotation`

```prisma
visibility Visibility @default(WORKSPACE)
sharedAt   DateTime?
```

placed with the scalar fields before the timestamps. No ownership, attribution, archival, or FK behavior changed.

### 4.3 Indexes

```prisma
@@index([workspaceId, visibility, authorId])
@@index([workspaceId, paperId, visibility])
```

The pre-existing `@@index([workspaceId, paperId])` remains.

**Not added:** `sharedById`, `authorNameSnapshot`, `actorNameSnapshot`, `archivedAt`, `archivedById`, nullable `authorId`, or any FK action change.

---

## 5. Migration details

**File:** `packages/db/prisma/migrations/20261126120000_annotation_visibility/migration.sql`

```sql
CREATE TYPE "Visibility" AS ENUM ('PERSONAL', 'WORKSPACE');

ALTER TABLE "Annotation"
  ADD COLUMN "visibility" "Visibility" NOT NULL DEFAULT 'WORKSPACE',
  ADD COLUMN "sharedAt" TIMESTAMP(3);

CREATE INDEX "Annotation_workspaceId_visibility_authorId_idx"
  ON "Annotation"("workspaceId", "visibility", "authorId");

CREATE INDEX "Annotation_workspaceId_paperId_visibility_idx"
  ON "Annotation"("workspaceId", "paperId", "visibility");
```

- Additive only; no `DROP`, `DELETE`, `TRUNCATE`, or data rewrite.
- No historical migration was edited.
- The migration is the sole new entry in the 36-migration history.
- Prisma's expected diff for the same pre/post schema produced the same operations (column order differs only within one `ALTER TABLE`; semantics identical).

---

## 6. Backfill behavior

PostgreSQL applies the new `NOT NULL DEFAULT 'WORKSPACE'` to every existing `Annotation` row as part of `ADD COLUMN`. No separate `UPDATE` is required. `sharedAt` is nullable and remains `NULL` for existing rows.

Verified by the upgrade rehearsal:

1. Started from a database at the 35-migration pre-P3 state.
2. Inserted one legacy annotation with a known quote, area image, page number and position, plus a legacy comment.
3. Applied the real P3-T01 migration SQL.
4. Verified:
   - row count unchanged (1 before, 1 after);
   - `visibility = 'WORKSPACE'`;
   - `sharedAt IS NULL`;
   - `quotedText`, `areaImage`, `pageNumber` and `position` unchanged;
   - the legacy comment and its body are unchanged;
   - a newly created annotation defaults to `WORKSPACE`;
   - both indexes exist.
5. `prisma migrate diff` from the upgraded database to the schema is empty.

---

## 7. Indexes and rationale

| Index | Rationale |
|---|---|
| `(workspaceId, visibility, authorId)` | Author-only `PERSONAL` reads and visibility-filtered contribution queries planned for P3-T02 |
| `(workspaceId, paperId, visibility)` | Paper-scoped visibility filtering planned for P3-T02 |

Both are explicitly listed in the approved P3-T01 scope. No speculative index was added.

---

## 8. Tests added

| File | Purpose | Tests |
|---|---|---|
| `packages/db/tests/annotation-visibility.test.ts` | Static schema/migration guards + no-route-reads guard | 8 |
| `packages/db/tests/annotation-visibility.db.test.ts` | DB defaults, nullability, enum labels, indexes, API-shape compatibility | 6 |
| `packages/db/tests/annotation-visibility-upgrade.test.ts` | Pre-migration → migration backfill rehearsal | 1 |

The static guard also scans `apps/web/app` and `apps/web/lib` and fails if any application read path references `visibility`/`sharedAt` before P3-T02.

**Test guard adjusted:** `packages/db/tests/p2-closure-migrations.test.ts` previously required the P2 migrations to be the terminal three entries. A new phase necessarily appends a migration, so it now asserts the P2 chain remains present and ordered. This preserves the guard's intent (no silent P2 history removal) without weakening it. The file was already untracked user work; only that assertion was changed.

**Scripts added:** `test:visibility-db` and `test:visibility-upgrade` in `packages/db/package.json` (which already contained pre-existing P2 script/export changes).

---

## 9. Tests executed and exact results

### 9.1 Fresh database migration

```
createdb paper_viewer_p3t01_test
prisma migrate deploy
→ 36 migrations found; 36 applied successfully.
→ Re-apply: "No pending migrations to apply."
→ prisma migrate diff --from-url … --to-schema-datamodel … --script
→ "-- This is an empty migration."
```

### 9.2 Upgrade/backfill rehearsal

```
pre-P3 database: 35 migrations applied.
P3_T01_UPGRADE_DATABASE_URL=… pnpm --filter @paper-viewer/db test:visibility-upgrade
→ 1 passed (1).
→ Post-migration drift: "-- This is an empty migration."
```

### 9.3 P3-T01 database behaviour

```
P3_T01_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:visibility-db
→ 6 passed (6).
```

### 9.4 Focused static tests

```
pnpm --filter @paper-viewer/db test
→ Test Files 8 passed | 6 skipped (14)
→ Tests 33 passed | 76 skipped (109)
→ includes annotation-visibility.test.ts: 8 passed.
```

### 9.5 Full workspace tests

```
pnpm -r test
→ core: 70 passed
→ storage: 2 passed
→ db: 33 passed, 76 skipped (DB-gated suites)
→ web: 694 passed
→ Total: 799 passed, 76 skipped
```

### 9.6 P2 regression database suites (fresh P3 database)

```
P2_T01_TEST_DATABASE_URL=… test:topic-db        → 17 passed (17)
P2_T03_TEST_DATABASE_URL=… test:topic-graph-db  → 29 passed (29)
P2_T05_TEST_DATABASE_URL=… test:paper-topics-db → 8 passed (8)
```

**Note:** an initial attempt ran the P2 topic suites in parallel against the same database; both truncate shared tables and interfered, producing FK failures. They were re-run sequentially and all passed. This is a test-harness concurrency limitation, not a schema regression.

### 9.7 Type checking and lint

```
pnpm --filter @paper-viewer/db build   → pass
pnpm --filter @paper-viewer/web lint   → pass
pnpm --filter @paper-viewer/core lint  → pass
pnpm -r lint                           → all 4 packages pass
```

---

## 10. Regression results

- No application code, API route, UI, or behavior changed.
- All 694 web Vitest tests pass.
- All core/storage tests pass.
- P2 topic hierarchy, graph and paper-topic database suites pass sequentially on the new schema.
- P2 static closure guards pass.
- `git diff --check` passes.
- Schema drift is empty on both a fresh database and the upgraded database.
- Existing annotation creation continues to work without supplying visibility.

---

## 11. Known limitations

1. **Playwright/E2E not run.** This task changes no route/UI behavior, and no live app stack was started. Existing annotation E2E suites were not executed.
2. **Next.js production build not run.** All TypeScript checks and the DB package build pass; a full Next build requires the deployment environment and was outside this schema-only task.
3. **Upgrade test requires `psql` and a disposable pre-migration database.** It is intentionally not part of the default CI run; the fresh-database migration path and DB behaviour tests are the general checks.
4. **P2 database suites must not run concurrently against the same database.** They truncate shared tables; sequential runs pass.
5. **`_prisma_migrations` is not updated by the manual upgrade test's `psql` apply.** The fresh-database `prisma migrate deploy` path is the canonical migration execution; the upgrade test exists to prove backfill semantics.
6. **No R-06/D-11 work.** Snapshots, FK changes, archive representation, and departure workflows remain out of scope and unimplemented.

---

## 12. Explicit confirmation of non-scope

P3-T02–P3-T05 were **not** implemented:

- No server-side visibility enforcement or read filters.
- No moderation narrowing.
- No contribution `Activity` emission.
- No share endpoint or `PERSONAL → WORKSPACE` workflow.
- No unshare or `WORKSPACE → PERSONAL` transition.
- No `sharedById`, author/actor snapshot, or FK change.
- No archive fields/tables.
- No `Note`, `Finding`, `Contribution`, `KnowledgeNode`, or Topic/TopicRelation/WorkspacePaperTopic changes.
- No unrelated API, UI, or app behavior change.

The static guard confirms no application read path references `visibility`/`sharedAt`.

---

## 13. Final Git state and preservation verification

Verified after implementation, tests and this report:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 64 (unchanged count; `schema.prisma` and `packages/db/package.json` were already modified before this task) |
| Deleted tracked | 3 |
| Untracked entries | 90 |
| Untracked files | 187 (182 pre-existing + migration, 3 tests, this report) |
| `git diff --check` | clean |
| Historical migrations | unchanged (only one new migration directory) |
| Application code / schema owner behavior | no change |
| Commit / push / staging / branch switch | none |

P3-T01 files:

- Modified (inside already-modified tracked files): `packages/db/prisma/schema.prisma`, `packages/db/package.json`.
- Updated in place (already-untracked): `packages/db/tests/p2-closure-migrations.test.ts`.
- New: `packages/db/prisma/migrations/20261126120000_annotation_visibility/`,
  `packages/db/tests/annotation-visibility.test.ts`,
  `packages/db/tests/annotation-visibility.db.test.ts`,
  `packages/db/tests/annotation-visibility-upgrade.test.ts`,
  `docs/architecture/P3-T01-IMPLEMENTATION-REPORT.md`.

No pre-existing user change was reverted. No unrelated file was modified. No historical migration was edited. No test was weakened to force a pass.

**Generated cache note:** the git-ignored TypeScript incremental cache `apps/web/tsconfig.tsbuildinfo` was rewritten by the typecheck. It is ignored (`.gitignore` `*.tsbuildinfo`), is not part of `git status`, and does not alter the change set.

---

## 14. Final verdict

**`P3-T01 COMPLETE WITH DOCUMENTED LIMITATIONS`**

The approved schema foundation is implemented, migrated, backfilled and verified. The limitations are verification-scope items (E2E and full Next build not run; upgrade rehearsal requires manual DB setup), not implementation gaps. P3-T02 has not been started.
