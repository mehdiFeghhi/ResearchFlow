# Research Library — L1a-01 Implementation Report

**Task:** L1a-01 only — Library catalog and resource-reference schema.
**Status:** **COMPLETE — schema, additive migration and focused tests. No access resolver, UI, backfill, PRIVATE/TASK_PARTICIPANTS behavior, or L1a-02 work.**
**Date:** 2026-11-30
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Authoritative decisions:** `docs/architecture/RESEARCH_LIBRARY_L0_DECISION_GATE.md` (approved 2026-11-30) and `docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md`.

> **L1a-02 update (2026-12-01):** the archive-consistency check described below was relaxed by `20261201120000_l1a02_library_resource_archive_consistency` so historical archived rows may have `archivedAt = NULL` when WorkspacePaper has no authoritative archive timestamp. See `RESEARCH_LIBRARY_L1A_02_IMPLEMENTATION_REPORT.md`. All other L1a-01 constraints remain unchanged.

---

## 1. Scope and stop point

Implemented only:

- `LibraryResource` catalog model.
- `LibraryResourceTask` and `LibraryResourceProject` reference models.
- Required enums, indexes, uniqueness, checks, composite tenant FKs and append-only reference triggers.
- Additive migration.
- Focused static and database tests.

Not implemented:

- Access resolver/APIs/UI.
- Backfill.
- `PRIVATE` or `TASK_PARTICIPANTS` functional access.
- `TASK_PARTICIPANTS` runtime behavior.
- Task Manager model.
- PDF covers, non-paper formats, extraction, Qdrant, Agent.
- T3-2/T3-3 changes.
- L1a-02 or later.

The task stops here; L1a-02 has not started.

---

## 2. Focused pre-implementation checks

### A. Global Paper identity vs private LibraryResource visibility

**Boundary recorded:**

- `Paper` remains the global bibliographic identity. It may be read independently of Library visibility.
- `LibraryResource` is the Workspace-owned catalog/access wrapper. It is reachable only through `(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)`.
- `PRIVATE` does not make a globally public Paper’s public copy secret. It protects the Workspace-owned resource, its metadata, private `PaperFile` bytes, annotations/comments/reading state/chat and derived content.
- A Workspace that does not own the `WorkspacePaper` has no `LibraryResource`, `WorkspacePaper` or `PaperFile` row for that Paper. A workspace-scoped query therefore returns nothing.
- Prisma is not an authorization layer. The schema provides tenant keys; L1a-04 must apply the authoritative resolver to every saved-paper surface. Unscoped Prisma reads are not a supported authorization path.

**Explicit acceptance tests added:**

- `creates a PAPER resource scoped to its Workspace while global Paper metadata remains readable`.
- `does not expose a PRIVATE resource or its private bytes through another Workspace's scoped queries`.

These prove the schema/data boundary. The complete API-level acceptance suite remains the access-composition tests in the L0 gate §14.2 (`AC-01`–`AC-17`), which are out of scope for L1a-01 because no resolver/API is implemented.

### B. Owner departure compatibility with D-11

Verified by schema and test:

- `ownerId` is nullable with `ON DELETE SET NULL`.
- `ownerNameSnapshot` is required and immutable by convention; it is not re-derived.
- Deleting the owner User does not delete the resource, `WorkspacePaper`, `Paper`, `PaperFile`, `Document` or `DocumentVersion`.
- Reference creator/remover names are snapshotted; user FKs become null.
- No automatic ownership transfer is implemented.
- Access must still require an ACTIVE membership; a stale `ownerId` cannot grant access. That resolver behavior is L1a-04, not L1a-01.

**Acceptance test added:** `preserves owner/reference attribution and document/file rows after User deletion (D-11)`.

### C. Access composition

Confirmed:

- L1a-01 does **not** expose any Library runtime surface. No `PRIVATE` or `TASK_PARTICIPANTS` scope is functional yet.
- `PRIVATE` remains disabled until L1a-04 completes the access-composition checklist.
- If full composition cannot be guaranteed, L1a must expose `WORKSPACE` only. A single missed saved-paper path is a release blocker.
- The approved gate’s `AC-01`–`AC-17` tests remain the release gate for exposing `PRIVATE`.

### D. Task Manager

Confirmed not implemented:

- No `TaskManager`, `TaskParticipant` or reviewer/approver access model was added.
- No `TASK_PARTICIPANTS` runtime branch, resolver, API or UI was added.
- `LibraryAccessScope.TASK_PARTICIPANTS` exists only as an enum value; it grants nothing.
- Task Manager cardinality/model remains the L1b blocker recorded in the gate. The approved eligible set remains `Creator ∪ Active Assignees ∪ Task Manager`; no role-based access or reviewer/approver access was added.

---

## 3. Models and relationships introduced

### 3.1 Enums

| Enum | Values | Purpose |
|---|---|---|
| `LibraryResourceCategory` | `PAPER`, `BOOK`, `TECHNICAL_REPORT`, `DATASET`, `DOCUMENTATION`, `OTHER` | Fixed taxonomy. DB CHECK permits only `PAPER` in L1. |
| `LibraryAccessScope` | `WORKSPACE`, `PRIVATE`, `TASK_PARTICIPANTS` | Approved scope vocabulary; no grant behavior. |
| `LibraryResourceState` | `ACTIVE`, `ARCHIVED` | Archive lifecycle. |

### 3.2 `LibraryResource`

Key fields:

- `id`, `workspaceId`, `paperId` (required in L1).
- `category` (required), `title`, `description?`.
- `ownerId?`, `ownerNameSnapshot`.
- `accessScope` default `WORKSPACE`, `state` default `ACTIVE`, `archivedAt?`.
- `createdAt`, `updatedAt`.

Relationships:

- `workspace → Workspace` (`CASCADE`).
- `owner → User?` (`SET NULL`; attribution snapshot retained).
- `workspacePaper → WorkspacePaper` via `(workspaceId, paperId)` (`CASCADE` on parent hard delete; no L1 route deletes WorkspacePaper).
- `taskRefs → LibraryResourceTask[]`.
- `projectRefs → LibraryResourceProject[]`.

Uniqueness/indexes:

- `@@unique([workspaceId, paperId])` — one catalog resource per Workspace/Paper.
- `@@unique([workspaceId, id])` — composite target for tenant-safe children.
- `(workspaceId, category, state)`, `(workspaceId, accessScope, state)`, `(workspaceId, ownerId)`, `(workspaceId, state, updatedAt)`.

Database checks:

- `title` non-blank.
- `ownerNameSnapshot` non-blank.
- `category = 'PAPER'` in L1.
- `(state = 'ARCHIVED') = (archivedAt IS NOT NULL)`.

### 3.3 `LibraryResourceTask`

- `workspaceId`, `resourceId`, `taskId`.
- `createdById?`, `createdByNameSnapshot`, `createdAt`.
- `removedById?`, `removedByNameSnapshot?`, `removedAt?`.
- Relations to `Workspace`, `LibraryResource`, `ResearchTask`, `User` (created/removed).
- One active row per `(workspaceId, resourceId, taskId)` via partial unique index `WHERE removedAt IS NULL`.
- No blanket unique constraint, so historical removed rows can repeat.
- Indexes for resource history, task history, creation time and actor lookups.

### 3.4 `LibraryResourceProject`

Same shape and history rules as `LibraryResourceTask`, with `projectId` and a relation to `Project`.

- One active row per `(workspaceId, resourceId, projectId)`.
- Project references are organizational only; they do not grant access.

### 3.5 Existing-model additions

Only inverse relation fields were added:

- `Workspace.libraryResources`, `Workspace.libraryResourceTasks`, `Workspace.libraryResourceProjects`.
- `User.ownedLibraryResources`, `User.created/removedLibraryResourceTasks`, `User.created/removedLibraryResourceProjects`.
- `WorkspacePaper.libraryResource`.
- `ResearchTask.libraryResourceRefs`.
- `Project.libraryResourceRefs`.

No field, relation, enum or table used by `Document`, `DocumentVersion`, `PaperFile`, `PaperFileExtract` or extraction was changed.

---

## 4. Tenant and referential-integrity guarantees

| Guarantee | Enforcement |
|---|---|
| One resource per Workspace/Paper | `UNIQUE (workspaceId, paperId)` |
| Resource must wrap a Paper owned by the Workspace | Composite FK `(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)` |
| No cross-Workspace reference | Composite FK `(workspaceId, resourceId) → LibraryResource(workspaceId, id)` and `(workspaceId, taskId/projectId)` to the parent |
| No cross-Paper identity | The resource’s `paperId` must match its `WorkspacePaper`; a Paper from another Workspace or a global-only Paper is rejected |
| One active reference per pair | Partial unique index `WHERE removedAt IS NULL` |
| Historical reference rows survive | No blanket unique constraint; soft removal only; append-only update trigger |
| Owner departure preserves attribution | `ownerId ON DELETE SET NULL`; required `ownerNameSnapshot` |
| Reference actor departure preserves attribution | `createdById`/`removedById ON DELETE SET NULL`; required creation snapshot and removal snapshot when removed |
| Archive consistency | `CHECK ((state = 'ARCHIVED') = (archivedAt IS NOT NULL))` |
| Category constraint | `CHECK (category = 'PAPER')` in L1 |
| Append-only update history | `BEFORE UPDATE` triggers reject identity mutation, reopening, and removal-attribution rewrite |

**Cascade note:** `Workspace`, `LibraryResource`, `ResearchTask` and `Project` deletion cascade reference rows. No application route hard-deletes these parents in L1; cascades are reserved for tenant/lifecycle cleanup. Normal application behavior is soft removal.

---

## 5. Migration verification

Migration:

`packages/db/prisma/migrations/20261130150000_l1a01_library_resource_catalog/migration.sql`

### 5.1 Fresh database

- Dropped/recreated `paper_viewer_l1a01_fresh`.
- `prisma migrate deploy` applied **50 migrations**, including the new L1a-01 migration, with no error.
- Prisma Client generated successfully.
- Prisma schema validation passed.
- `tsc` build passed.

### 5.2 Upgrade from existing Paper/Library records

Procedure:

1. Created `paper_viewer_l1a01_upgrade`.
2. Applied all 49 migrations before L1a-01.
3. Inserted existing records: `User`, `Workspace`, `WorkspaceMembership`, `Paper`, `WorkspacePaper`, `PaperFile`, `Document`, `DocumentVersion`.
4. Applied the L1a-01 migration.
5. Verified:
   - `LibraryResource` count = **0** after migration (no implicit backfill).
   - Existing `WorkspacePaper` count = **1**, `PaperFile` = **1**, `DocumentVersion` = **1** (unchanged).
   - A valid `LibraryResource` could be created after upgrade.
   - Duplicate `(workspaceId, paperId)` was rejected.
   - Cross-Workspace Paper reference was rejected.
   - `category = 'BOOK'` was rejected.
   - Existing records remained present after the expected failures.

The migration contains no `INSERT` or `UPDATE` against existing Paper/Library tables and no `DROP TABLE`/`DROP COLUMN`/column-type rewrite.

### 5.3 Rollback strategy

The migration is additive. Rollback is manual and only safe after L1a-04 is feature-flagged off and no production `LibraryResource`/reference rows must be retained:

1. Disable Library feature/read surfaces.
2. Drop the two reference tables and their triggers/functions.
3. Drop `LibraryResource`.
4. Drop the three enums.
5. Revert the Prisma schema additions.
6. Re-run `prisma migrate resolve`/migration-history handling appropriate to the environment.

No existing table is altered, so rollback does not require restoring Paper/Document/WorkspacePaper data. A production rollback must be a separately reviewed operation; no down migration was added in this task.

### 5.4 Feature-flag implications

- L1a-01 adds no runtime reads/writes, so existing product behavior is unchanged.
- `PRIVATE` and `TASK_PARTICIPANTS` remain non-functional until L1a-04/L1b.
- When L1a-04 lands, `PRIVATE` must be behind a release gate that is enabled only after the access-composition checklist passes. If composition is incomplete, expose `WORKSPACE` only.

---

## 6. Tests and results

### New static test

`packages/db/tests/library-resource-migration.test.ts`

**Result: 10/10 passed.**

Covers:

- Enums/tables present.
- One resource per Workspace/Paper.
- PAPER-only CHECK.
- Archive consistency CHECK.
- Composite Workspace FKs.
- Partial unique active references and historical repeatability.
- Append-only update triggers.
- Additive migration; no destructive/backfill operations on existing tables.
- Prisma models/relations.
- No `LibraryDocument`, `LibraryFile`, `TaskManager`, `TaskParticipant`, `LibraryResourceTopic`.

### New database test

`packages/db/tests/library-resource.db.test.ts`

**Result: 11/11 passed on both `paper_viewer_l1a01_fresh` and `paper_viewer_l1a01_test`.**

Covers:

1. Workspace-scoped PAPER resource + global Paper metadata.
2. PRIVATE resource/private bytes absent from another Workspace’s scoped queries.
3. One resource per Workspace/Paper.
4. Reject Paper not owned by the Workspace.
5. Reject cross-Workspace and cross-Paper identity; reject global-only Paper.
6. Reject non-PAPER categories and inconsistent archive state.
7. One active Task reference; soft-removal history; reopen/immutable-field rejection.
8. One active Project reference; history.
9. Reject cross-Workspace Task/Project references.
10. D-11 owner/user deletion: resource, Paper, PaperFile, DocumentVersion and reference rows survive; attribution snapshots remain; FKs null.
11. Existing `WorkspacePaper.projectId` filing and `Document`/`DocumentVersion` semantics remain intact.

### Regression

- `T3_1 document-tenancy` database test: **12/12 passed** on the upgraded schema.
- Full DB package test run without a DB: **59 passed, 110 skipped** (DB-dependent suites skip by design).
- Prisma validate: passed.
- TypeScript build: passed.

---

## 7. Remaining limitations

- No backfill: existing `WorkspacePaper` rows do not yet have a `LibraryResource`.
- No access resolver, API or UI; `PRIVATE`/`TASK_PARTICIPANTS` are not functional.
- `LibraryResource` requires `paperId`; non-paper resources are intentionally impossible until L2.
- Category CHECK permits only `PAPER`; L2 must replace it.
- No `LibraryResourceTopic`; L1 uses `WorkspacePaperTopic` when the runtime layer lands.
- No Task Manager model; `TASK_PARTICIPANTS` remains L1b and unavailable.
- No automatic owner transfer; departure policy is schema-ready but not wired to an application action.
- The append-only trigger protects normal updates; hard deletion is possible only through parent/tenant cascades, which no L1 application route exposes.
- `LibraryResource` has no direct `Paper` Prisma relation; consumers should traverse `workspacePaper.paper`. This avoids a second Paper relation while preserving the global identity.
- The database tests prove data isolation for scoped queries; they do not prove API-level authorization. L1a-04’s access-composition suite remains mandatory before `PRIVATE` is exposed.

---

## 8. Files changed

| Path | Change |
|---|---|
| `packages/db/prisma/schema.prisma` | Added L1a-01 enums, `LibraryResource`, `LibraryResourceTask`, `LibraryResourceProject`, and inverse relations. Existing pre-task edits preserved. |
| `packages/db/prisma/migrations/20261130150000_l1a01_library_resource_catalog/migration.sql` | New additive migration, constraints, partial indexes, triggers. |
| `packages/db/tests/library-resource-migration.test.ts` | New static migration/schema guard (10 tests). |
| `packages/db/tests/library-resource.db.test.ts` | New database invariant tests (11 tests). |
| `packages/db/package.json` | Added `test:library-resource-db`; preserved the pre-existing `test:document-tenancy-db` line. |
| `docs/architecture/RESEARCH_LIBRARY_L1A_01_IMPLEMENTATION_REPORT.md` | This report. |

No `apps/web` runtime, API, UI, worker, extraction, Qdrant or Agent file was changed.

---

## 9. Git reconciliation

**At the start of L1a-01:** the working tree already contained **136** `git status --short` entries, including pre-existing modifications to `packages/db/prisma/schema.prisma`, `packages/db/package.json`, many application files and documentation. These were not created by this task.

**After L1a-01 (including this report):** **140** entries.

**Delta: +4 untracked paths from this task:**

1. `packages/db/prisma/migrations/20261130150000_l1a01_library_resource_catalog/`
2. `packages/db/tests/library-resource-migration.test.ts`
3. `packages/db/tests/library-resource.db.test.ts`
4. `docs/architecture/RESEARCH_LIBRARY_L1A_01_IMPLEMENTATION_REPORT.md`

Two tracked files modified by this task were already modified before it:

- `packages/db/prisma/schema.prisma`
- `packages/db/package.json`

The pre-existing `test:document-tenancy-db` script remains; only `test:library-resource-db` was added. No unrelated path was deleted, renamed, reset, cleaned, stashed, rebased, staged, committed, pushed or discarded. No existing schema/model/table was overwritten or reverted.

**Git safety:** no `git add`, `commit`, `push`, `reset`, `clean`, `stash`, `rebase`, or destructive checkout was run. All pre-existing work is preserved.

---

## 10. Stop point

L1a-01 is complete. L1a-02 (backfill and write-path integration) has **not** started. The next task must not begin until this report is reviewed.
