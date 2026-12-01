# P2-T03 Report — Topic Graph Model, Relationship Management & Paper Associations

**Task:** P2-T03 (third implementation task of Phase P2)
**Date:** 2026-11-25
**Status:** **COMPLETE WITH DOCUMENTED LIMITATIONS**
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD (unchanged):** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`

> **P2-T03.1 follow-up (2026-11-25):** The timestamp-based archive batch and the implicit symmetric→directional type-change direction described in this historical report were superseded. Archive operations now carry `Topic.archiveBatchId` (UUID) and relationship conversion requires explicit endpoints. See `P2-T03.1-REPORT.md`. The P2-T03 implementation itself remains valid; the sections below are annotated where behavior changed.

---

## 1. Initial Git state

Recorded before any P2-T03 edit:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged changes | 0 files |
| Tracked files modified | 62 |
| Tracked files deleted | 3 |
| Untracked files | 127 |
| `git diff --check` | Clean (exit 0) |

Those 62/127 include all pre-existing user/P1 work plus the completed P2-T01/P2-T02 changes. No reset, clean, stash, checkout, branch switch, staging, commit or push was performed. Only P2-T03-relevant files were edited.

## 2. Existing architecture discovered

- `Topic` was a workspace-scoped adjacency-list tree: `parentId`, cached `depth`, case-insensitive sibling/root unique indexes, composite self-FK `(workspaceId, parentId) → Topic(workspaceId, id)`.
- The P2-T01 migration installed `Topic_depth_range CHECK (depth >= 0 AND depth <= 8)` and `packages/core/src/topic-tree.ts` enforced `MAX_TOPIC_DEPTH = 8`.
- `WorkspacePaperTopic` already had a composite primary key `(workspaceId, paperId, topicId)` and composite FKs proving both sides belong to the same workspace.
- `Topic` identity was already independent of parentage: `id`, per-workspace `slug`, and `lower(name)` uniqueness.
- API conventions use `/api/w/[workspaceId]/…`, `resolveApiWorkspace`, `resolveApiWorkspace(..., { writable: true })`, uniform `404` for non-members, `403` for archived writes, Zod `safeParse`, and `{ error, code }` responses.
- Authorization predicates live in `packages/core/src/permissions.ts`; workspace roles are `owner | admin | member`.
- Existing write-path conventions use Prisma interactive transactions; P2-T02 introduced the per-workspace advisory lock (`pg_advisory_xact_lock(hashtext(workspaceId))`).
- The only existing “graph” code was historical finding-relation design text, not a topic graph. `parentId` was the sole topic relationship.

### Constraint that needed to change

The `depth <= 8` cap was a **domain restriction**, not a technical necessity. It would make valid deep knowledge hierarchies unrepresentable and conflict with the requested graph model. The migration replaces it with `depth >= 0`; `depth` remains cached hierarchy metadata. Traversal limits are now API execution budgets, not schema rules.

## 3. Domain-model decisions

The model keeps four concepts separate:

1. **Topic nodes** — `Topic`, independently addressable, workspace-owned.
2. **Hierarchical relationships** — `Topic.parentId` + cached `depth`; one parent, many children, acyclic, tree-shaped organizational view.
3. **Semantic relationships** — new `TopicRelation`; typed edges independent of parentage, multiple per node, can form cycles when the type allows.
4. **Paper-topic associations** — existing `WorkspacePaperTopic`; classification of a paper, not an edge between topics.

Initial semantic vocabulary:

| Type | Direction | Inverse | Cycles | Duplicate rule | Self |
|---|---|---|---|---|---|
| `RELATED_TO` | Symmetric/undirected | Equivalent | Allowed | One canonical pair (`source < target`) | Forbidden |
| `PREREQUISITE_OF` | Directional (source prerequisite of target) | Reverse traversal meaningful; reverse edge is a distinct assertion | Forbidden | `(source,target)` distinct from `(target,source)` | Forbidden |

New types are additive enum values plus a rule entry in `packages/core/src/topic-graph.ts`; the edge table does not need a redesign.

## 4. Database schema changes

New migration: `packages/db/prisma/migrations/20261125120000_topic_graph_relations/migration.sql` (34th migration).

### 4.1 New enum/model

```prisma
enum TopicRelationType {
  RELATED_TO
  PREREQUISITE_OF
}

model TopicRelation {
  id            String @id @default(cuid())
  workspaceId   String
  sourceTopicId String
  targetTopicId String
  type          TopicRelationType
  createdById   String?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  // relations...
  @@unique([workspaceId, type, sourceTopicId, targetTopicId])
  @@index([workspaceId, sourceTopicId, type])
  @@index([workspaceId, targetTopicId, type])
  @@index([workspaceId, type])
}
```

### 4.2 Database invariants

- Composite FKs: `(workspaceId, sourceTopicId) → Topic(workspaceId,id)` and `(workspaceId, targetTopicId) → Topic(workspaceId,id)`, both `ON DELETE RESTRICT`; workspace FK cascades.
- `TopicRelation_no_self_relation` CHECK: `sourceTopicId <> targetTopicId`.
- `TopicRelation_symmetric_order` CHECK: `type <> 'RELATED_TO' OR sourceTopicId < targetTopicId`.
- Unique key `(workspaceId, type, sourceTopicId, targetTopicId)` prevents typed duplicate edges.
- Incoming/outgoing indexes support graph traversal.
- `Topic_depth_range` (`0..8`) dropped; `Topic_depth_nonnegative` (`depth >= 0`) added.
- No existing Topic, hierarchy, paper association or P2-T02 row is altered/deleted; no column drop, data rewrite or destructive cascade.

## 5. Migration details and upgrade rehearsal

- Fresh disposable PostgreSQL 16: 34 migrations applied successfully; `prisma migrate status` reports up to date.
- `prisma migrate diff` from live DB to schema: **No difference detected.**
- `prisma migrate diff` from migrations to schema (shadow DB): **No difference detected.**
- Upgrade rehearsal on `paper_viewer_p2t03_upgrade`:
  1. applied the 33 pre-P2-T03 migrations;
  2. seeded a workspace, preferences and a tagged paper;
  3. ran the P2-T02 backfill (2 topics, 2 links);
  4. applied only `20261125120000_topic_graph_relations`;
  5. verified the 2 topics, 2 links, legacy `topics`/`keywords`/`tags` were unchanged and `TopicRelation` was empty;
  6. verified `Topic_depth_range` is gone and `Topic_depth_nonnegative` is present.

No completed migration was edited.

## 6. API endpoints and contracts

All routes are under `/api/w/[workspaceId]`; workspace scope comes only from the resolved authenticated context.

| Method / path | Contract |
|---|---|
| `GET /topics` | List topics; `includeArchived`, `parentId` filters. |
| `POST /topics` | Create `{name, description?, parentId?, sortOrder?}`; normalized name/slug. |
| `GET /topics/tree` | Flat hierarchy + `rootIds`; optional archived nodes. |
| `GET /topics/[topicId]` | One topic DTO. |
| `PATCH /topics/[topicId]` | `{name?, description?, sortOrder?, archived?}`; archive/restore subtree batch. Since P2-T03.1, batch identity is `archiveBatchId`, not the timestamp. |
| `GET /topics/[topicId]/hierarchy` | `{topic, parent, ancestors, children}`. |
| `PATCH /topics/[topicId]/hierarchy` | `{parentId: string \| null}` assign/remove/move. |
| `GET /topics/[topicId]/papers` | Papers associated with the topic. |
| `GET /topics/[topicId]/graph` | Bounded graph: `depth`, `limit`, `types`, `includeHierarchy`, `includeArchived`. |
| `GET /topic-relations` | List by `topicId`, `direction=incoming\|outgoing\|both`, `types`, `limit`. |
| `POST /topic-relations` | Create `{sourceTopicId, targetTopicId, type}`. |
| `GET /topic-relations/[relationId]` | One relation with explicit direction/type metadata. |
| `PATCH /topic-relations/[relationId]` | Change `type` with duplicate/cycle revalidation. Since P2-T03.1, `RELATED_TO → PREREQUISITE_OF` additionally requires explicit `sourceTopicId` + `targetTopicId`. |
| `DELETE /topic-relations/[relationId]` | Delete one edge; 404 when absent. |
| `GET /papers/[paperId]/topics` | Topics associated with a paper. |
| `POST /papers/[paperId]/topics` | Associate `{topicId}`; duplicates return 409. |
| `DELETE /papers/[paperId]/topics/[topicId]` | Remove one association; 404 when absent. |

Relationship DTOs expose `type`, `sourceTopicId`, `targetTopicId`, `directed`, `symmetric`, `cyclesAllowed`, and `relativeDirection` when listed for a topic. Graph DTOs return nodes and edges separately with `kind: "hierarchy" | "semantic"`.

No hard-delete topic endpoint is exposed. No full-replace paper-topic endpoint exists, so curated associations are never silently deleted.

## 7. Authorization matrix

| Operation | OWNER | ADMIN | MEMBER | Non-member |
|---|---|---|---|---|
| Read topics / hierarchy / graph / topic papers | Yes | Yes | Yes | 404 |
| Create topic | Yes | Yes | Yes | 404 |
| Rename / update metadata | Yes | Yes | No (403) | 404 |
| Move / reparent / reorder | Yes | Yes | No (403) | 404 |
| Archive / restore | Yes | Yes | No (403) | 404 |
| Create semantic relationship | Yes | Yes | Yes | 404 |
| Update / delete semantic relationship | Yes | Yes | Creator only | 404 |
| Associate / remove paper-topic | Yes | Yes | Yes | 404 |
| Read graph | Yes | Yes | Yes | 404 |

Archived workspaces are read-only for every role (`403 WORKSPACE_ARCHIVED` on writes). Non-members receive `404` before resource lookup.

## 8. Transaction and concurrency strategy

- Structural topic writes run in one transaction holding `pg_advisory_xact_lock(hashtext(workspaceId))`.
- Move validation uses path-guarded recursive CTEs for ancestor / cycle checks; subtree depth recomputation is a single recursive SQL update. No fixed depth cap.
- Semantic edge create/type-change uses the same lock, canonicalises symmetric endpoints, checks typed duplicates, and runs a path-guarded prerequisite reachability CTE.
- Archive uses one UUID (`archiveBatchId`) for the whole previously visible subtree; restore clears only rows with that exact operation id, preserving independently archived children. Concurrent archive/restore serialises under the lock. (P2-T03.1 superseded the original timestamp marker.)
- Paper-topic writes are single-row operations protected by the composite primary key; duplicate races return 409 without a broad workspace lock.
- Database FKs/CHECKs/unique keys remain the final boundary. Hierarchy and prerequisite cycle-freedom are the two invariants that cannot be expressed by static constraints; they are locked application checks and are documented as such.

## 9. Test coverage and exact results

### 9.1 New tests

| File | Tests | Coverage |
|---|---:|---|
| `packages/core/tests/topic-graph.test.ts` | 5 | relation rules, canonicalisation, prerequisite cycles, traversal clamps |
| `packages/core/tests/permissions.test.ts` | +1 | full P2-T03 role matrix |
| `packages/core/tests/topic-tree.test.ts` | updated 2 | deep hierarchies >8, deep subtree move; cap removed |
| `packages/db/tests/topic-graph.db.test.ts` | 18 | real PostgreSQL CRUD/hierarchy/relations/graph/paper associations/concurrency/constraints |
| `packages/db/tests/topic-graph-migration.test.ts` | 5 | static migration guard: enum/table/FKs/unique/checks/depth-cap removal |
| `apps/web/lib/topic-api.test.ts` | 9 | route contracts, role matrix, validation, resolver failures, error mapping |

### 9.2 Real PostgreSQL execution

| Suite | Result |
|---|---|
| P2-T03 `topic-graph.db.test.ts` | **18/18 passed** |
| P2-T01 regression `topic-hierarchy.db.test.ts` | **17/17 passed** |
| P2-T02 regression `topic-backfill.db.test.ts` | **15/15 passed** |

Concurrency tests actually run two `PrismaClient` connections against PostgreSQL: reciprocal moves, concurrent archive/restore, duplicate semantic edges and duplicate paper-topic associations.

### 9.3 Normal CI suite

| Workspace | Result |
|---|---|
| `packages/core` | **9 files / 63 tests passed** |
| `packages/db` unit | **20 passed**, 3 real-DB files / 50 tests skipped by design without env URLs |
| `apps/web` | **65 files / 674 tests passed** |
| `packages/storage` | **2/2 passed** |
| `pnpm -r lint` | core, storage, db, web all passed |

## 10. Validation commands and actual results

| Check | Actual result |
|---|---|
| `prisma validate` | `The schema at prisma/schema.prisma is valid 🚀` |
| Fresh `prisma migrate deploy` | 34 migrations, `All migrations have been successfully applied.` |
| `prisma migrate status` | `34 migrations found`, `Database schema is up to date!` |
| `prisma migrate diff` live DB → schema | `No difference detected.` |
| `prisma migrate diff` migrations → schema (shadow) | `No difference detected.` |
| Upgrade rehearsal 33 → 34 with P2-T02 data | Passed; topics/links/legacy arrays preserved; graph table empty; depth cap gone |
| P2-T03 real-DB suite | 18/18 passed |
| P2-T01/P2-T02 real-DB regressions | 17/17 and 15/15 passed |
| Core tests | 63/63 passed |
| Web tests | 674/674 passed |
| Storage tests | 2/2 passed |
| Lint/typecheck | All workspaces passed |
| `git diff --check` | Exit 0 |

Not run: Playwright/E2E (no UI change; routes are covered by unit tests and service invariants by real DB tests) and production deployment (out of scope).

## 11. Known limitations and deferred work

1. **Cycle-freedom is application-enforced.** Direct SQL that bypasses the locked service can create a hierarchy or `PREREQUISITE_OF` cycle. The database enforces self-parent/self-relation, depth >= 0 and endpoint/workspace integrity.
2. **Cached depth can be stale after direct SQL.** The service recomputes moved subtrees; a direct parent change outside the service must also update `depth`.
3. **Archive batching is operation-scoped (updated by P2-T03.1).** Each archive request receives a UUID `archiveBatchId`; same-millisecond operations remain distinct. Legacy rows with `archiveBatchId = NULL` are restored individually because historical membership cannot be reconstructed.
4. **Symmetric → directional type change requires explicit direction (updated by P2-T03.1).** `RELATED_TO → PREREQUISITE_OF` requires `sourceTopicId`/`targetTopicId`; missing direction returns `TOPIC_RELATION_DIRECTION_REQUIRED`, and a non-matching pair returns `TOPIC_RELATION_DIRECTION_MISMATCH`.
5. **P2-T02 backfill freeze.** After topics are renamed/edited, do not re-run the legacy backfill while old names remain in legacy arrays; it would recreate the old topic. P2-T05/T06 own dual-write and deprecation.
6. **Graph depth flag is conservative.** `depthLimitReached` is set when the depth budget ends with frontier nodes; it may be true even if those nodes have no further neighbors. It describes the response budget, not domain structure.
7. **No audit-event row per topic mutation.** No P2 audit action existed and no audit schema change was in scope.
8. **Deferred by task scope:** P2-T04 UI/navigation, P2-T05 dual-write/filtering/AI classification, P2-T06 deprecation/closure; no graph visualization, inference, embeddings or background graph processing.

## 12. Files changed

**Created by P2-T03**

- `packages/core/src/topic-graph.ts`
- `packages/core/tests/topic-graph.test.ts`
- `packages/db/src/topic-graph.ts`
- `packages/db/prisma/migrations/20261125120000_topic_graph_relations/migration.sql`
- `packages/db/tests/topic-graph.db.test.ts`
- `packages/db/tests/topic-graph-migration.test.ts`
- `apps/web/lib/topic-service.ts`
- `apps/web/lib/topic-api.ts`
- `apps/web/lib/topic-api.test.ts`
- 10 route files under `apps/web/app/api/w/[workspaceId]/{topics,topic-relations,papers/[paperId]/topics}`
- `docs/architecture/P2-T03-REPORT.md`

**Modified by P2-T03**

- `packages/db/prisma/schema.prisma` (pre-existing modified file; additive enum/model/relation edits)
- `packages/core/src/topic-tree.ts` (pre-existing untracked P2-T01 file; depth cap removed)
- `packages/core/tests/topic-tree.test.ts` (pre-existing untracked P2-T01 test; depth expectations updated)
- `packages/core/src/permissions.ts` (tracked; P2-T03 role predicates)
- `packages/core/tests/permissions.test.ts` (tracked; role matrix)
- `packages/core/package.json` (pre-existing modified; export `./topic-graph`)
- `packages/db/package.json` (pre-existing modified; export `./topic-graph`, `test:topic-graph-db`)
- `docs/architecture/DATA_MODEL.md` and `docs/architecture/P2-knowledge-hierarchy-plan.md` (pre-existing untracked docs)

`pnpm-lock.yaml` remains the pre-existing P2-T02 dependency move; P2-T03 introduced no dependency.

## 13. Final Git state

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` (unchanged) |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged) |
| Staged changes | 0 files |
| Tracked files modified | 64 (62 pre-existing + P2-T03 permission source/test) |
| Tracked files deleted | 3 (pre-existing) |
| Untracked files | 147 (127 pre-existing + 20 created by P2-T03, including this report and the migration directory) |
| `git diff --check` | Clean (exit 0) |

No unrelated file was reverted or overwritten. No file was staged, committed or pushed.

---

## Final status

**P2-T03 COMPLETE WITH DOCUMENTED LIMITATIONS**

Topic nodes, hierarchical relationships, typed semantic relationships, bounded graph retrieval and paper-topic associations are implemented with workspace-scoped APIs, an explicit authorization matrix, real-PostgreSQL invariant/concurrency tests, a validated additive migration, and preserved P2-T01/P2-T02 data. The remaining documented limitations are application-enforced cycle-freedom, cached-depth maintenance for direct SQL, legacy archive rows without a batch id, the P2-T02 backfill freeze, conservative graph truncation reporting, no per-mutation audit event, and the intentionally deferred P2-T04–T06 work. The timestamp batch marker and implicit symmetric-to-directional direction were removed by the P2-T03.1 follow-up.
