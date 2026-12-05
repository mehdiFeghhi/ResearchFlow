# Research Library — L1a-02 Implementation Report

**Task:** L1a-02 only — ensure every `WorkspacePaper` has exactly one `LibraryResource`.
**Status:** **COMPLETE — idempotent backfill, transactional creation synchronization, archive/restore state synchronization, migration constraint adjustment, and focused tests.**
**Date:** 2026-12-01
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Authoritative decisions:** `docs/architecture/RESEARCH_LIBRARY_L0_DECISION_GATE.md` (approved 2026-11-30), `docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md`, and L1a-01 report.

---

## 1. Scope and stop point

Implemented:

- Reusable transactional `LibraryResource` creation/synchronization helper.
- Idempotent, batched backfill engine and operator script.
- Transactional synchronization for every production `WorkspacePaper` creation path.
- Transactional synchronization for archive/restore state transitions.
- A narrowly additive migration relaxing the L1a-01 archive-consistency check so historical archived rows can have no invented `archivedAt`.
- Focused static, route, and database tests.

Not implemented:

- Access resolver, Library APIs/UI, `PRIVATE`/`TASK_PARTICIPANTS` functional access.
- Task Manager, Task/Project reference APIs/UI.
- PDF covers, non-paper resources, Topic integration, extraction, Qdrant, Agent.
- Changes to T3-2/T3-3.
- L1a-03 or later.

**L1a-03 has not started.**

---

## 2. Inspection findings

### 2.1 `WorkspacePaper` state enum and lifecycle

- Enum: `WorkspacePaperState = visible | archived`.
- `visible` includes the row in the library.
- `archived` removes it from default library queries while retaining annotations, comments, reading state, project filing and other historical links.
- There is **no `WorkspacePaper.archivedAt` column**. `updatedAt` is not an archive-event timestamp and was not used as one.
- `importedById` is nullable, `ON DELETE SET NULL`. It may reference:
  - an ACTIVE Workspace member;
  - a user whose membership is disabled/missing;
  - a deleted user (then it is already `NULL`).
- Existing attribution fields: `importedById`, `importedBy.name`, and the new L1a-01 `ownerNameSnapshot` / reference actor snapshots. There is no historical importer name snapshot on `WorkspacePaper`, so a deleted importer cannot be reconstructed.

### 2.2 All production `WorkspacePaper` creation paths

| # | Path | Creation mechanism | Synchronization |
|---|---|---|---|
| 1 | `POST /api/papers` (PDF upload / URL import) | `tx.paper.create` with nested `workspacePapers.create` | `ensureLibraryResourceForWorkspacePaper(tx, …)` in the same `prisma.$transaction` |
| 2 | `POST /api/papers/ingest` (machine ingest) | `tx.workspacePaper.upsert` | `ensureLibraryResourceForWorkspacePaper(tx, …)` after upsert in the same transaction |
| 3 | `POST /api/papers/[paperId]/save` (first save, no tags) | `tx.workspacePaper.create` | create + `ensureLibraryResourceForWorkspacePaper` in one transaction |
| 4 | `POST /api/papers/[paperId]/save` (first save, with initial tags) | `tx.workspacePaper.create` | create + ensure + topic sync in one transaction |
| 5 | `POST /api/papers/[paperId]/save` (revive archived row) | `tx.workspacePaper.update state=visible` | update + `syncLibraryResourceState` (+ topic sync when tags exist) in one transaction |

No other production path creates `WorkspacePaper`. Tests and test-support helpers create rows directly; those are not product paths.

### 2.3 All production state transitions

| Path | Transition | Synchronization |
|---|---|---|
| `POST /api/papers/[paperId]/remove` | `visible → archived` | `syncLibraryResourceState(..., state:"archived", archivedAt:new Date())` in the same transaction |
| `POST /api/papers/[paperId]/save` (revive) | `archived → visible` | `syncLibraryResourceState(..., state:"visible", archivedAt:null)` in the same transaction |

Other production `WorkspacePaper.update` calls change `blobUrl`, `tags`, `projectId`, or `updatedAt` only. They do not change lifecycle state or ownership, so they do not synchronize `LibraryResource` state. Examples: upload PDF attachment, file replacement, PDF snapshot, project filing, digest tag fill, paper-topic touch.

No production route hard-deletes `WorkspacePaper`.

### 2.4 Existing L1a-01 constraints

- One `LibraryResource` per `(workspaceId, paperId)`.
- Composite FK to `WorkspacePaper(workspaceId, paperId)`.
- `category = 'PAPER'` only.
- Active/archived consistency check (now relaxed as described below).
- Reference tables and append-only update triggers.
- Owner/actor FKs `SET NULL`; snapshots retained.

The backfill and synchronization use the unique constraint and `upsert`; they do not add a parallel document/file pipeline.

---

## 3. Creation synchronization

Shared helper:

`packages/db/src/library-resources.ts`

```ts
ensureLibraryResourceForWorkspacePaper(tx, input)
syncLibraryResourceState(tx, input)
```

Key properties:

- `ensure...` verifies the `WorkspacePaper` exists, derives metadata, resolves the owner, and uses `upsert` on `(workspaceId,paperId)`.
- `update: {}` means an existing resource’s title, description, owner and access scope are **never overwritten**.
- A missing resource is created with:
  - `category = PAPER`;
  - `accessScope = WORKSPACE`;
  - `state` mapped from `WorkspacePaper.state`;
  - title/description from authoritative Paper metadata;
  - owner from `importedById` only when it is an ACTIVE member.
- `syncLibraryResourceState` updates **only** `state` and `archivedAt`; it never changes access scope, owner, title, description, or project filing.
- If a resource is missing during a state transition, it is created defensively. This should not occur after a successful backfill.

Every call is inside the same database transaction as the `WorkspacePaper` write. A resource failure rolls back the parent write.

---

## 4. Backfill implementation

Engine:

`runLibraryResourceBackfill(prisma, { apply, workspaceId?, batchSize? })`

Operator script:

`packages/db/scripts/backfill-library-resources.ts`
command: `pnpm --filter @paper-viewer/db backfill:library-resources -- --apply`

Behavior:

1. **Preflight conflict check.** Any `Paper` with a blank/whitespace title is reported as `PAPER_TITLE_MISSING`. The run refuses to write anything, because inventing a title is forbidden.
2. **Dry run by default.** `--apply` is required to persist.
3. **Keyset pagination** by `WorkspacePaper.id`, default batch 200 (max 500).
4. **One transaction per batch.**
5. **Owner pre-resolution per batch** to avoid N+1 membership lookups.
6. **Upsert by `(workspaceId,paperId)`**; the unique constraint remains the final duplicate guard.
7. **State repair:** if an existing resource disagrees with `WorkspacePaper.state`, only `state`/`archivedAt` are aligned. Metadata, owner and access scope are preserved.
8. **Count reconciliation:** reports WorkspacePaper count, resources before/after, created, missing before/after, state mismatches before/after, scanned, conflicts.
9. **Idempotent:** rerunning creates zero new rows when the catalog is complete.
10. **No archive timestamp invention:** archived WorkspacePaper rows map to `ARCHIVED` with `archivedAt = NULL` because no authoritative timestamp exists.

### 4.1 Migration adjustment

`20261201120000_l1a02_library_resource_archive_consistency`

The L1a-01 check required `ARCHIVED ⇒ archivedAt IS NOT NULL`. Backfill cannot satisfy that without inventing a timestamp. The migration replaces it with:

```sql
CHECK ("state" = 'ARCHIVED' OR "archivedAt" IS NULL)
```

- ACTIVE rows still cannot have `archivedAt`.
- Historical ARCHIVED rows may have `NULL`.
- Live archive actions still write the actual event timestamp.
- No existing row is updated, inserted, or deleted.

---

## 5. Ownership, metadata and state mapping

### 5.1 Owner

| `importedById` condition | `ownerId` | `ownerNameSnapshot` |
|---|---|---|
| ACTIVE member of the same Workspace | that user id | `User.name` (trimmed) or `"Member"` |
| user exists, membership missing/disabled | `null` | `User.name` (trimmed) or `"Former member"` |
| deleted user / null importer | `null` | `"Unassigned"` |

Never used: email, `Paper.authors`, `Workspace.createdById`, or role. No automatic ownership transfer on backfill, rerun, revive, archive, or restore. If a resource already exists, its owner is never changed.

### 5.2 Metadata

- `title`: `Paper.title` (trimmed). A blank title is a conflict; no fallback is fabricated.
- `description`: `Paper.abstract` (trimmed) when non-empty, otherwise `null`.
- `category`: `PAPER`.
- `accessScope`: `WORKSPACE` on creation; existing values are preserved.
- Do not overwrite richer existing `LibraryResource` metadata on rerun.

### 5.3 State

- `WorkspacePaper.visible → LibraryResource.ACTIVE`, `archivedAt = null`.
- `WorkspacePaper.archived → LibraryResource.ARCHIVED`.
  - Backfill: `archivedAt = null` (no authoritative historical timestamp).
  - Live archive: `archivedAt = now`.
- Restore sets `ACTIVE` and `archivedAt = null`.
- Archive/restore never changes access scope, owner, references, project filing, or content.

### 5.4 Ambiguities documented rather than invented

1. **No historical archive timestamp exists.** `archivedAt` remains null for backfilled archived rows.
2. **No `WorkspacePaper` importer-name snapshot exists.** If the importer user is deleted, the owner snapshot is `"Unassigned"`; no name is reconstructed.
3. **A blank `Paper.title` is a data conflict.** The backfill fails the preflight and reports the WorkspacePaper/Paper ids. It does not use a filename, source id, or placeholder title.
4. **`Paper.abstract` is used as the catalog description when present.** There is no separate authoritative catalog description. Existing resource descriptions are never overwritten.

---

## 6. Count reconciliation

### 6.1 Upgrade + CLI verification

Upgrade database `paper_viewer_l1a02_upgrade`:

- 50 pre-L1a-02 migrations applied.
- Existing rows inserted: 3 `WorkspacePaper` (1 active, 1 archived, 1 null importer), 3 `Paper`, 2 users/memberships, 1 `PaperFile`.
- L1a-02 migration applied.
- Before backfill: `WorkspacePaper = 3`, `LibraryResource = 0`.
- CLI `--apply --batch-size=2`:
  - `workspacePapers = 3`
  - `resourcesBefore = 0`
  - `resourcesAfter = 3`
  - `created = 3`
  - `missingBefore = 3`
  - `missingAfter = 0`
  - `stateMismatchesBefore = 0`
  - `stateMismatchesAfter = 0`
  - `scanned = 3`
  - `conflicts = []`
- Resulting resources:
  - Active: `PAPER`, `WORKSPACE`, `ACTIVE`, owner `u1`, title/abstract copied.
  - Archived: `ARCHIVED`, `archivedAt = NULL`, inactive importer → owner null, snapshot `"Inactive Importer"`.
  - Null importer: `ACTIVE`, owner null, snapshot `"Unassigned"`, description null.
- Existing `PaperFile` retained.

### 6.2 Test database

- 5 active/archived/owner-variant WorkspacePapers → 5 LibraryResources, zero missing, zero state mismatches.
- Rerun: `created = 0`, count remains 5.
- Dry run: no writes, missing reported.
- State mismatch: `1 → 0` after backfill; metadata/owner preserved.

---

## 7. Test results

### Database tests

- `library-resource-backfill.db.test.ts`: **9/9 passed**
  - active/archived backfill, owner variants, attribution snapshots
  - idempotent rerun, metadata/owner preservation
  - dry run
  - blank-title conflict (no writes)
  - state mismatch repair
  - transactional creation + repeated/concurrent calls
  - archive/restore with access scope, owner, project filing, PaperFile, DocumentVersion preservation
  - no ownership transfer
  - rollback when resource creation fails
- L1a-01 regression `library-resource.db.test.ts`: **11/11 passed** (updated expectation for allowed historical `ARCHIVED` + `archivedAt NULL`).
- T3-1 regression `document-tenancy.db.test.ts`: **12/12 passed**.

### Route/source tests

- `apps/web/lib/library-resource-creation-paths.test.ts`: **4/4 passed** — upload, ingest, save, remove path guards.
- `app/api/papers/[paperId]/save/route.test.ts`: **2/2 passed** — save creation calls the helper inside the mocked transaction.
- `app/api/papers/ingest/route.test.ts`: **1/1 passed** — ingest upsert calls the helper in the transaction.
- `app/api/papers/[paperId]/remove/route.test.ts`: **1/1 passed** — archive calls state synchronization in the transaction.

### Build and regression

- `packages/db` TypeScript build: passed.
- `apps/web` TypeScript lint: passed.
- Full DB package suite without DB-dependent env: **61 passed, 119 skipped** (DB suites skip by design).
- Fresh migration deploy: 51 migrations applied successfully.

---

## 8. Migration and operational risks

1. **Historical `archivedAt` is null.** Any future UI must not infer or fabricate an archive date. Display “archive date unavailable” rather than `updatedAt`.
2. **Blank-title conflict blocks a backfill run.** This is intentional. Investigate and repair the source Paper rows; do not bypass the preflight.
3. **Description may be an abstract.** It is the only authoritative description-like metadata available. A future catalog-description field can replace it.
4. **Owner-less historical rows are expected.** They must not trigger automatic ownership assignment.
5. **Backfill writes one transaction per batch.** A failure rolls back only that batch; rerun is safe and idempotent.
6. **Concurrency:** created rows rely on `(workspaceId,paperId)` uniqueness and `upsert`. Concurrent imports cannot create duplicates; a concurrent transaction may need a normal retry if PostgreSQL reports a serialization/unique conflict outside `upsert`.
7. **No live archive timestamp for pre-existing rows.** Live archive after L1a-02 writes an authoritative event timestamp.
8. **No state-change event/audit was added.** The task did not authorize Activity/Audit expansion; L1a-04/UI work may add it later.

---

## 9. Unresolved lifecycle gaps

- `WorkspacePaper` still has no first-class archive timestamp; the null historical value is a deliberate limitation.
- No historic importer-name snapshot exists on `WorkspacePaper`; deleted importer names cannot be recovered.
- The backfill reports blank-title conflicts but does not repair them.
- No automatic ownership transfer exists; ownerless rows require a future approved transfer action.
- `PRIVATE`/`TASK_PARTICIPANTS` remain unavailable; L1a-04 access composition is still the release gate.
- L1a-03 (Library APIs/UI/access resolver) has not started.

---

## 10. Files changed by this task

| Path | Change |
|---|---|
| `packages/db/src/library-resources.ts` | New shared creation/state/backfill engine. |
| `packages/db/scripts/backfill-library-resources.ts` | New operator CLI, dry-run by default. |
| `packages/db/prisma/migrations/20261201120000_l1a02_library_resource_archive_consistency/migration.sql` | New additive constraint adjustment. |
| `packages/db/tests/library-resource-backfill.db.test.ts` | New 9-test database suite. |
| `packages/db/tests/library-resource-backfill-migration.test.ts` | New static migration guard (2 tests). |
| `packages/db/tests/library-resource.db.test.ts` | Updated archive-state expectation for L1a-02. |
| `packages/db/package.json` | Added `./library-resources` export, backfill script, and backfill DB test script. |
| `apps/web/app/api/papers/route.ts` | Upload creation now ensures the catalog row in the same transaction. |
| `apps/web/app/api/papers/ingest/route.ts` | Ingest upsert now ensures the catalog row in the same transaction. |
| `apps/web/app/api/papers/[paperId]/save/route.ts` | Create/revive paths now ensure/sync the catalog row in the transaction. |
| `apps/web/app/api/papers/[paperId]/remove/route.ts` | Archive now synchronizes the catalog row in the transaction. |
| `apps/web/app/api/papers/[paperId]/save/route.test.ts` | Updated mocks and asserts helper call. |
| `apps/web/app/api/papers/ingest/route.test.ts` | New ingest transaction test. |
| `apps/web/app/api/papers/[paperId]/remove/route.test.ts` | New archive transaction test. |
| `apps/web/lib/library-resource-creation-paths.test.ts` | New source guard for all creation/state paths. |
| `docs/architecture/RESEARCH_LIBRARY_L1A_01_IMPLEMENTATION_REPORT.md` | Added L1a-02 constraint note. |
| `docs/architecture/RESEARCH_LIBRARY_L1A_02_IMPLEMENTATION_REPORT.md` | This report. |

No `Document`, `DocumentVersion`, `PaperFile`, extraction, Qdrant, Agent, or T3-2/T3-3 file was changed.

---

## 11. Git reconciliation

**At the start of L1a-02:** 140 `git status --short` entries, including pre-existing modifications and the L1a-01 work.

**After L1a-02 (including this report):** 154 `git status --short` entries.

**Delta: +14 status entries from this task**, composed of:

- **New modified tracked files (5):**
  - `apps/web/app/api/papers/route.ts`
  - `apps/web/app/api/papers/ingest/route.ts`
  - `apps/web/app/api/papers/[paperId]/save/route.ts`
  - `apps/web/app/api/papers/[paperId]/remove/route.ts`
  - `apps/web/app/api/papers/[paperId]/save/route.test.ts`
- **New untracked files (9):**
  - `packages/db/src/library-resources.ts`
  - `packages/db/scripts/backfill-library-resources.ts`
  - `packages/db/prisma/migrations/20261201120000_l1a02_library_resource_archive_consistency/`
  - `packages/db/tests/library-resource-backfill.db.test.ts`
  - `packages/db/tests/library-resource-backfill-migration.test.ts`
  - `apps/web/app/api/papers/ingest/route.test.ts`
  - `apps/web/app/api/papers/[paperId]/remove/route.test.ts`
  - `apps/web/lib/library-resource-creation-paths.test.ts`
  - `docs/architecture/RESEARCH_LIBRARY_L1A_02_IMPLEMENTATION_REPORT.md`
- **Already-present worktree paths changed further (3):**
  - `packages/db/package.json`
  - `packages/db/tests/library-resource.db.test.ts`
  - `docs/architecture/RESEARCH_LIBRARY_L1A_01_IMPLEMENTATION_REPORT.md`

No unrelated file was deleted, renamed, reset, cleaned, stashed, rebased, staged, committed, pushed or discarded. Existing pre-task modifications were preserved.

---

## 12. Stop point

**L1a-02 is complete.** L1a-03 has not started. No access resolver, Library API/UI, `PRIVATE`/`TASK_PARTICIPANTS` behavior, or Task Manager work was implemented.
