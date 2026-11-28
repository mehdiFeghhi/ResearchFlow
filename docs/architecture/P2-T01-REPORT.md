# P2-T01 Report — Canonical Workspace Topic Hierarchy & Data Model

**Task:** P2-T01 (first implementation task of Phase P2)
**Date:** 2026-11-24
**Status:** **P2-T01 COMPLETE WITH DOCUMENTED LIMITATIONS**
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD (unchanged):** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`

---

## 1. Initial Git state

Recorded before any P2-T01 edit:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged changes | 0 files |
| Tracked files changed (56 modified + 3 deleted) | 59 |
| Untracked files | 114 |

The working tree already contained substantial uncommitted P1 work, including a modified `packages/db/prisma/schema.prisma` and an untracked `docs/` tree. All pre-existing modifications and untracked files were treated as user-owned. No `git reset`, `git clean`, `git stash`, `git checkout`, `git switch`, staging, commit or push was performed at any point.

A snapshot of the initial worktree diff, status and untracked list was captured outside the repository. `git diff --check` was clean at the start.

## 2. Existing architecture reviewed

Read before implementation:

- `docs/architecture/P2-knowledge-hierarchy-plan.md`
- `docs/architecture/P1-CLOSURE-REPORT.md`
- `docs/architecture/P0-product-decisions.md` (topic/hierarchy, D-03a/D-03b, P2 boundaries)
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/SECURITY_DESIGN.md`
- `packages/db/prisma/schema.prisma` and all 32 existing migrations
- `packages/core/src/permissions.ts`, `apps/web/lib/topics.ts`
- `Workspace` / `WorkspaceMembership`, `WorkspacePaper`, `ResearchPreferences`, `Paper` / `PaperFile`
- Existing composite workspace FK patterns (`PaperFile`, `PaperChatMessage`, `Annotation`, `Comment`)
- Existing audit (`AuditEvent`) and workspace authorization/tenant-isolation conventions

P1 boundaries were respected: no storage migration, no nullable-ownership-column change, no legacy ownership inference, no P1 task, no P1 closure report rewrite, and no weakening of the workspace resolver or tenant isolation.

## 3. Final data model

### 3.1 `Topic`

A first-class, workspace-scoped adjacency-list tree:

```text
Workspace
  └── Topic (parentId = NULL, depth = 0)
       ├── Topic (depth = 1)
       │    ├── Topic (depth = 2)
       │    └── Topic (depth = 2)
       └── Topic (depth = 1)
```

| Field | Type | Purpose |
|---|---|---|
| `id` | `String @id @default(cuid())` | Stable topic identity |
| `workspaceId` | `String` | Exactly one owning workspace |
| `parentId` | `String?` | `NULL` = root |
| `name` | `String` | Display name |
| `slug` | `String` | Per-workspace deterministic identity for P2-T02 idempotent backfill |
| `description` | `String?` | Optional description |
| `sortOrder` | `Int @default(0)` | Sibling ordering hint |
| `depth` | `Int @default(0)` | Cached structural depth, root = 0 |
| `archivedAt` | `DateTime?` | Archive lifecycle |
| `createdById` | `String?` | Creator attribution, `ON DELETE SET NULL` |
| `createdAt` / `updatedAt` | `DateTime` | Timestamps |

No fixed maximum depth was assumed from general practice; `MAX_TOPIC_DEPTH = 8` follows the repository's P2 plan (§3.3).

### 3.2 `WorkspacePaperTopic`

| Field | Type | Purpose |
|---|---|---|
| `workspaceId` | `String` | Tenant key shared by both composite FKs |
| `paperId` | `String` | References `WorkspacePaper(workspaceId, paperId)` |
| `topicId` | `String` | References `Topic(workspaceId, id)` |
| `createdById` | `String?` | Attribution, `ON DELETE SET NULL` |
| `createdAt` | `DateTime @default(now())` | Association timestamp |

`@@id([workspaceId, paperId, topicId])` prevents duplicates and supports workspace/paper-prefixed lookups. `@@index([workspaceId, topicId])` and `@@index([topicId])` cover topic-side queries.

No second `Paper` entity and no generic graph-node abstraction was introduced. The legacy `ResearchPreferences.topics`, `ResearchPreferences.keywords` and `WorkspacePaper.tags` columns were not changed or removed.

## 4. Prisma schema changes

Changed file: `packages/db/prisma/schema.prisma` (already modified by pre-existing user work; this task adds 78 lines across 3 hunks and removes none of the pre-existing content).

- Added `Topic` and `WorkspacePaperTopic` models.
- Added `User.createdTopics` and `User.createdPaperTopicLinks` relation fields.
- Added `Workspace.topics`.
- Added `WorkspacePaper.topicLinks`.
- Added `@@unique([workspaceId, id])`, `@@unique([workspaceId, slug])`, `@@unique([workspaceId, parentId, name])`, tree/archive indexes and the `WorkspacePaperTopic` indexes.
- Parent relation:
  `fields: [workspaceId, parentId], references: [workspaceId, id], onDelete: Restrict`.
- Association relations:
  `(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId), onDelete: Cascade`;
  `(workspaceId, topicId) → Topic(workspaceId, id), onDelete: Restrict`.

`prisma validate` reports the schema valid.

## 5. Migration details

New migration: `packages/db/prisma/migrations/20261124150000_topic_hierarchy/migration.sql`

- Additive only: two new tables, indexes, foreign keys and raw-SQL constraints; no existing column, row, table or migration was changed.
- It is the 33rd migration (32 pre-existing + 1 new).
- It creates no topics and no paper-topic rows. P2-T02 owns the legacy backfill.
- It leaves `ResearchPreferences.topics`, `ResearchPreferences.keywords` and `WorkspacePaper.tags` intact.
- Raw SQL additions that Prisma cannot express:
  - `Topic_root_name_ci_key` partial unique index on `(workspaceId, lower(name)) WHERE parentId IS NULL`;
  - `Topic_sibling_name_ci_key` partial unique index on `(workspaceId, parentId, lower(name)) WHERE parentId IS NOT NULL`;
  - `Topic_no_self_parent` CHECK (`parentId IS NULL OR parentId <> id`);
  - `Topic_depth_range` CHECK (`depth >= 0 AND depth <= 8`).
- `prisma migrate diff` ignores these raw objects (verified empty drift); the static migration test guards their presence for future maintainers.

Upgrade rehearsal: a disposable database was migrated to the 32-migration pre-P2 state, seeded with a workspace, user, paper, `WorkspacePaper.tags = ['kv cache','LLM Serving']` and `ResearchPreferences.topics = ['LLM Serving']`, then migrated to 33. The legacy rows and arrays were unchanged, and both new tables were empty.

## 6. Composite foreign-key constraints

```text
Topic(workspaceId)              → Workspace(id)                 ON DELETE CASCADE
Topic(workspaceId, parentId)    → Topic(workspaceId, id)        ON DELETE RESTRICT
Topic(createdById)              → User(id)                      ON DELETE SET NULL

WorkspacePaperTopic(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId) ON DELETE CASCADE
WorkspacePaperTopic(workspaceId, topicId) → Topic(workspaceId, id)               ON DELETE RESTRICT
WorkspacePaperTopic(createdById)          → User(id)                             ON DELETE SET NULL
```

These constraints prove at the database level that a parent, a paper and a topic all belong to the same workspace. The composite association primary key prevents duplicate paper-topic links.

## 7. Cycle-prevention strategy

A self-referential foreign key does **not** prevent multi-row cycles; it only proves that the parent row exists. The chosen split is:

1. **Database:** rejects self-parenting (`CHECK`), cross-workspace parents (composite FK) and depth outside `[0, 8]` (`CHECK`).
2. **Application (`packages/core/src/topic-tree.ts`):**
   - `wouldCreateCycle` walks the ancestor chain with a visited set;
   - `assertValidTopicParent` rejects self-parent, missing parent, cross-workspace parent and cycles;
   - `computeTopicSubtreeDepthsAfterMove` recomputes structural depth for the whole moved subtree and enforces `MAX_TOPIC_DEPTH = 8`;
   - `compareTopicOrder` / `sortTopicSiblings` provide deterministic ordering.
3. **Write path (P2-T03, explicitly deferred):** each create/move must run these checks inside one transaction while holding `pg_advisory_xact_lock(hashtext(workspaceId))`, so two concurrent moves cannot each see an acyclic tree and jointly introduce a cycle.

**Limitation:** P2-T01 does not install a database trigger for multi-row cycle prevention. Direct SQL that bypasses the helper can create a cycle. This is documented, and a database test demonstrates the limitation rather than claiming the FK prevents it.

## 8. Ordering and deletion decisions

### Ordering

- `sortOrder` is a non-unique integer; lower values render first.
- Ties fall back to `lower(name)`, then `id`, so rendering is deterministic even if reordering leaves duplicate sort keys.
- `@@index([workspaceId, parentId, sortOrder])` supports sibling reads.
- No fractional/lexicographic ordering infrastructure was introduced; P2-T03 can write contiguous ranges on reorder.

### Deletion / archive

| Action | Chosen behavior |
|---|---|
| Archive topic (`archivedAt`) | Default destructive-looking action; subtree and paper links survive, navigation hides it |
| Hard-delete topic with children | Rejected by parent FK `RESTRICT` |
| Hard-delete topic with paper links | Rejected by `WorkspacePaperTopic → Topic` FK `RESTRICT` |
| Hard-delete empty topic | Allowed |
| Remove `WorkspacePaper` from a library | Cascades its topic links; topic survives |
| Hard-delete a workspace | Cascades topics, papers and associations (P1 normally soft-deletes) |

No operation cascade-deletes a topic subtree. No operation silently removes paper associations while the topic remains.

## 9. Tests implemented and results

### New tests

| File | Tests | Coverage |
|---|---|---|
| `packages/core/tests/topic-tree.test.ts` | 12 | root/child creation invariants, self-parent, missing parent, cross-workspace parent, direct/multi-level cycles, existing corrupted cycle, subtree depth recomputation, max-depth boundary, over-cap move, deterministic ordering |
| `packages/db/tests/topic-hierarchy.db.test.ts` | 17 | real PostgreSQL: root/child/multi-level creation, self-parent CHECK, cross-workspace parent create/update, invalid parent, FK does not prevent a multi-row cycle (explicit limitation), case-insensitive root/sibling uniqueness, cross-workspace name reuse, depth CHECK, valid/duplicate associations, cross-workspace topic/paper association rejection, workspace-scoped reads, deterministic ordering, delete restrictions, archive retention, paper-removal cascade, workspace-delete cascade |
| `packages/db/tests/topic-hierarchy-migration.test.ts` | 6 | static guard for tables, composite FKs, `RESTRICT` actions, self-parent/depth CHECKs, partial unique indexes, and preservation of legacy fields |

### Actual results

- `packages/core`: **7 files / 42 tests passed** (including the 12 new hierarchy tests).
- `packages/db`: **5 files / 15 tests passed, 1 file / 17 tests skipped** in the normal suite. The 17 skipped tests are the real-database suite, which requires `P2_T01_TEST_DATABASE_URL`.
- Real-database suite with `P2_T01_TEST_DATABASE_URL`: **17/17 passed** against disposable PostgreSQL 16.
- `packages/storage`: **2/2 passed**.
- `apps/web`: **64 files / 665 tests passed**.

## 10. Validation results

All of the following were actually executed:

| Check | Result |
|---|---|
| `prisma validate` | Schema valid |
| Fresh disposable DB `prisma migrate deploy` | 33 migrations applied successfully |
| `prisma migrate status` on the fresh DB | `Database schema is up to date!` |
| `prisma migrate diff --from-migrations … --to-schema-datamodel …` | Empty migration (zero drift) |
| `prisma migrate diff --from-url … --to-schema-datamodel …` | Empty migration (zero drift) |
| Upgrade rehearsal from the 32-migration schema with legacy arrays | Succeeded; legacy rows/arrays preserved; new tables empty |
| Real PostgreSQL hierarchy tests | 17/17 passed |
| `pnpm -r lint` | core, storage, db, web all passed |
| `pnpm -r test` | Exit 0; 42 core + 2 storage + 15 db unit + 665 web tests passed; 17 DB tests skipped by design |
| `git diff --check` | Exit 0 (clean) |

Not run: Playwright/E2E (no UI or route change in P2-T01) and production deployment (out of scope).

## 11. Known limitations

1. **Multi-row cycle prevention is application-level.** The database enforces self-parent, depth range and workspace consistency, but a direct SQL update can create a longer cycle. The P2-T03 write path must use the helper inside a transaction with the per-workspace advisory lock.
2. **Cached `depth` consistency is application-level.** The CHECK only bounds the value; it cannot prove `child.depth = parent.depth + 1`. P2-T03 must recompute the subtree on create/move.
3. **The real-database test suite is opt-in.** CI without `P2_T01_TEST_DATABASE_URL` skips 17 tests. They were run manually and passed; this is documented in the test file.
4. **Raw SQL objects are not in `schema.prisma`.** Partial unique indexes and CHECK constraints are intentionally raw SQL; `migrate diff` ignores them (verified). Future migrations must preserve them, and the static test guards them.
5. **No backfill.** Existing flat topics/tags remain only in their legacy arrays until P2-T02; the new tables are empty after migration.
6. **No API, UI, filtering, dual-write, AI or authorization surface yet.** Those are P2-T03–T05 by design.

## 12. Deferred work (P2-T02 through P2-T06)

- **P2-T02:** deterministic, idempotent backfill from preferences/keywords/tags; generate `slug`; create `WorkspacePaperTopic` rows; keep legacy arrays.
- **P2-T03:** workspace-scoped topic CRUD/tree/move/reorder/archive APIs; transactional cycle guard + advisory lock; OWNER/ADMIN/member authorization matrix; cross-workspace 404 semantics.
- **P2-T04:** hierarchy UI, breadcrumbs, topic detail/filter, accessible navigation and reorder dialogs.
- **P2-T05:** dual-write legacy tags + join rows, `?topic=` subtree filtering, AI classification against canonical topics.
- **P2-T06:** migration rehearsal, full regression/E2E, deprecation decision for legacy arrays, P2 closure report.

Explicitly out of scope for P2-T01: AI embeddings/vector indexing, Neo4j or generic graph storage, Workspace AI changes, a second `Paper` entity, and topic-based authorization.

## 13. Final Git state

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` (unchanged) |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged) |
| Staged changes | 0 files |
| Tracked files changed (58 modified + 3 deleted) | 61 |
| Untracked files | 120 |

The increase from the initial state is fully accounted for:

**Tracked files modified by this task (3):**

- `packages/core/package.json` — export `./topic-tree`.
- `packages/db/package.json` — add `test:topic-db` script.
- `packages/db/prisma/schema.prisma` — 78 added lines for `Topic`, `WorkspacePaperTopic` and relation fields. This file was already modified before P2-T01; its pre-existing user changes were preserved.

**New untracked files created by this task (6):**

- `packages/core/src/topic-tree.ts`
- `packages/core/tests/topic-tree.test.ts`
- `packages/db/prisma/migrations/20261124150000_topic_hierarchy/migration.sql`
- `packages/db/tests/topic-hierarchy-migration.test.ts`
- `packages/db/tests/topic-hierarchy.db.test.ts`
- `docs/architecture/P2-T01-REPORT.md`

**Pre-existing untracked documentation edited in place (2):**

- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/P2-knowledge-hierarchy-plan.md`

Both were already inside the untracked `docs/` tree before this task; their pre-existing content was preserved and the P2-T01 amendment/implementation notes were added. No other pre-existing file was reverted, deleted or overwritten.

The tracked-change count is 61 because 59 files were already changed at the start (56 modified + 3 deleted), plus the two package manifests; `schema.prisma` was already among the 56 modified files. The untracked count is 120 because 114 files were already untracked, plus the five new code/test/migration files and this report. The total diff was clean under `git diff --check`.

## 14. Commit / push confirmation

**No commit was created. No push was performed. No file was staged.** HEAD remains `81edda5c4f48be3d5400c121b81567d7051b6093` on `feat/llm-api-key-encryption`.

---

## Final status

**P2-T01 COMPLETE WITH DOCUMENTED LIMITATIONS**

The schema, migration and structural invariants are implemented and validated against a real PostgreSQL 16 database. The documented limitations are the intentionally application-level multi-row cycle guard (transactional enforcement is P2-T03 by the approved plan), application-level cached-depth consistency, opt-in database test execution, and the absence of backfill/API/UI by scope.
