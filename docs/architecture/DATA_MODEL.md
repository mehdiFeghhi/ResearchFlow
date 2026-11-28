# Data Model — Collaborative AI Research Workspace

**Status:** Proposed schema extension (design only — no migrations applied)
**Convention:** Every new tenant-scoped entity carries `workspaceId`. All FKs are explicit. Polymorphic anchoring uses nullable FKs + a `CHECK exactly-one` constraint (never free-text ids or JSON). Additive migrations only; applied migrations are never edited.

## P1 Workspace Foundation — implementation amendment (2026-11-22)

> Historical design below is preserved. This amendment records what was actually shipped after the Product Owner approval in `P0-product-decisions.md` §0A.

- **New migration:** `20261122130000_workspace_foundation` — additive, validated from an empty database; `prisma migrate diff` reports no drift. It adds `Workspace.{status, deletedAt, createdById, slug}`, `WorkspaceMembership.status`, `Invitation.{invitedById, revokedAt}`, `WorkspacePaper.blobUrl`, `PaperFile.ownerWorkspaceId`, `PaperFileExtract.ownerWorkspaceId` (composite unique `(ownerWorkspaceId, paperId)` replaces the global `paperId` unique), `PaperChatMessage.workspaceId`, a `PaperAnalysis.workspace → Workspace` FK, and new `AuditEvent` + `MigrationIssue` tables.
- **Composite tenant FKs (D-07):** `PaperFile(ownerWorkspaceId, paperId) → WorkspacePaper(workspaceId, paperId)` and `PaperChatMessage(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)`, both `ON DELETE CASCADE`. These make cross-workspace references fail at the database level, not only in application code.
- **Backfill:** deterministic only — S3 key prefix → sole-workspace install → verified membership+library pair. Rows that cannot be proven are written to `MigrationIssue` with `AMBIGUOUS_*` reasons and never given a blanket default workspace. `MigrationIssue` also flags every legacy `Paper.blobUrl` for the storage migration. NOT NULL/contract tightening is intentionally deferred until those rows are resolved.
- **Audit (D-08):** `AuditEvent` has no foreign keys; `workspaceName`/`actorName` are immutable snapshots, `workspaceId`/`actorId` nullable, metadata sanitized and content-free. No update/delete API. Append-only.
- **File ownership (D-06):** `PaperFile.ownerWorkspaceId` is the byte-ownership boundary; `WorkspacePaper.blobUrl` holds only an opaque **private** pathname such as `workspaces/<id>/papers/<id>/<sha256>.pdf`. Legacy `Paper.blobUrl` remains only as a deprecated column for rollback; application code never reads or writes it for bytes.
- **P1-T12 diagnostic integrity (2026-11-24):** `20261124120000_migration_issue_integrity` is additive. It extends `MigrationIssue` with immutable `firstReason`/`firstDetail`, current `reason`/`detail`, `observationCount`, `lastObservedAt`, `resolutionReason` and `updatedAt`, and adds the append-only `MigrationIssueEvent` (`OBSERVED`/`REOPENED`/`RESOLVED`, cascade with the parent issue). Pre-existing rows are backfilled with their original diagnosis and one `OBSERVED` event. No ownership column, NULL row or `NOT NULL` decision changes.
- **P1-T13 final integrity (2026-11-24):** `20261124130000_migration_issue_event_append_only` enforces `MigrationIssueEvent` immutability with row/statement triggers (`UPDATE`/`DELETE`/`TRUNCATE`), like `AuditEvent`. `20261124140000_cutover_marker_repair` corrects a legacy resolved-but-`MIGRATION_IN_PROGRESS` cutover marker from current evidence and appends the matching history event. Both are additive to the schema shape; the second touches only the derived marker row and its history.

## P2-T01 — Canonical topic hierarchy (implementation amendment, 2026-11-24)

> P2-T01 implements the hierarchy substrate only. No topic API, UI, backfill, filtering, dual-write or AI classification is part of this amendment. The legacy `ResearchPreferences.topics`, `ResearchPreferences.keywords` and `WorkspacePaper.tags` columns remain intact and are not read or written by this migration.

### P2.1 Canonical model choice

The P2 slice uses **`Topic`**, not the historical `ResearchArea` / `PaperResearchArea` sketch in §3.5–3.6. `ResearchArea` remains a historical design for a later roadmap slice; it is not implemented by P2-T01. `Topic` is a first-class, workspace-scoped adjacency-list tree. It is the canonical endpoint P5 can later project into the knowledge graph; it is not a generic `KnowledgeNode`.

The hierarchy is a navigation and classification substrate, **not** a new authorization boundary. A topic `id` is never a global capability: every lookup and mutation added in P2-T03 must resolve the caller's workspace through the existing `getWorkspaceContext()` / `resolveApiWorkspace()` path and query by `(workspaceId, …)`. Cross-workspace ids return `404`.

```text
Workspace
  └── Topic (parentId = NULL)
       ├── Topic (depth = 1)
       │    ├── Topic (depth = 2)
       │    └── Topic (depth = 2)
       └── Topic (depth = 1)
```

### P2.2 `Topic`

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id @default(cuid())` | Stable topic identity. |
| `workspaceId` | `String` | Tenant owner; `ON DELETE CASCADE` from `Workspace`. |
| `parentId` | `String?` | `NULL` = root. Composite FK includes `workspaceId`. |
| `name` | `String` | Display name. Sibling names are unique case-insensitively. |
| `slug` | `String` | Deterministic per-workspace identity for P2-T02 idempotent upserts; `@@unique([workspaceId, slug])`. P2-T02 uses `<ASCII base>-<40-bit stable hash>`; see §P2-T02.2. |
| `description` | `String?` | Optional free text. |
| `sortOrder` | `Int @default(0)` | Sibling order hint; ties fall back to `lower(name)`, then `id`. |
| `depth` | `Int @default(0)` | Cached hierarchical depth (root = 0), database `CHECK depth >= 0`. Derived metadata, **no domain maximum**. Not the cycle authority. |
| `archivedAt` | `DateTime?` | Archive lifecycle timestamp. Archived topics keep their subtree and paper links. |
| `archiveBatchId` | `String?` | P2-T03.1 archive-operation identity (UUID). Shared by every topic archived in one request; `NULL` on visible topics and on legacy archived rows whose batch cannot be reconstructed. |
| `createdById` | `String?` | Creator attribution; `ON DELETE SET NULL`, matching `Workspace.createdById` / `Invitation.invitedById`. |
| `createdAt` / `updatedAt` | `DateTime` | Timestamps. |

Constraints/indexes:

- `@@unique([workspaceId, id])` — required by the composite self-FK; also lets every association carry `workspaceId`.
- `@@unique([workspaceId, slug])` — per-workspace stable identity.
- `@@unique([workspaceId, parentId, name])` — exact-name sibling uniqueness. PostgreSQL treats `NULL` `parentId` values as distinct, so this alone does **not** protect roots.
- `@@index([workspaceId, parentId, sortOrder])` — tree reads and deterministic sibling scans.
- `@@index([workspaceId, archivedAt])` — archive-aware navigation.
- `@@index([workspaceId, archiveBatchId])` — exact archive-operation restore.
- Raw partial unique indexes added by the migration:
  - `Topic_root_name_ci_key` on `(workspaceId, lower(name)) WHERE parentId IS NULL`;
  - `Topic_sibling_name_ci_key` on `(workspaceId, parentId, lower(name)) WHERE parentId IS NOT NULL`.
- Raw `CHECK` constraints:
  - `Topic_no_self_parent`: `parentId IS NULL OR parentId <> id`;
  - `Topic_depth_nonnegative`: `depth >= 0` (P2-T03 replaced the original `depth <= 8` cap);
  - `Topic_archive_batch_requires_timestamp`: `archiveBatchId IS NULL OR archivedAt IS NOT NULL` (P2-T03.1).

### P2.3 Parent-child relationship and tenancy

```prisma
parent Topic? @relation(
  "TopicTree",
  fields: [workspaceId, parentId],
  references: [workspaceId, id],
  onDelete: Restrict
)
```

- The composite FK proves that the parent row exists **in the same workspace**; a cross-workspace parent fails in PostgreSQL, not only in application code.
- `parentId = NULL` is the single root representation.
- `onDelete: Restrict` prevents hard-deleting a topic that still has children. Children must be moved or explicitly deleted first.
- Hard-deleting a workspace still cascades the whole tree; the self-FK restriction is satisfied because PostgreSQL removes the workspace's topics in the same statement. This was verified against PostgreSQL 16.

### P2.4 `WorkspacePaperTopic`

| Field | Type | Notes |
|---|---|---|
| `workspaceId` | `String` | Tenant key, shared by both composite FKs. |
| `paperId` | `String` | References `WorkspacePaper.workspaceId/paperId`. |
| `topicId` | `String` | References `Topic.workspaceId/id`. |
| `createdById` | `String?` | Attribution; `ON DELETE SET NULL`. |
| `createdAt` | `DateTime @default(now())` | Association timestamp. |

- `@@id([workspaceId, paperId, topicId])` prevents duplicate associations and supports workspace/paper-prefixed lookups.
- `@@index([workspaceId, topicId])` supports "papers for this topic".
- `@@index([topicId])` supports reverse lookups.
- Both foreign keys include `workspaceId`:
  - `(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)`;
  - `(workspaceId, topicId) → Topic(workspaceId, id)`.
  Therefore a topic, a paper and an association can never straddle workspaces at the database level.
- `WorkspacePaper` deletion cascades the association. `Topic` deletion is **restricted** while associations exist, so classification cannot be removed silently.

### P2.5 Cycle prevention

A self-referential foreign key does **not** prevent multi-row cycles; it only proves that the referenced parent exists. P2-T01 therefore splits enforcement:

1. **Database:** rejects self-parenting (`CHECK`), cross-workspace parents (composite FK) and negative cached depth (`CHECK`). There is no domain-level maximum depth.
2. **Application (`packages/core/src/topic-tree.ts`):** `wouldCreateCycle`, `assertValidTopicParent` and `computeTopicSubtreeDepthsAfterMove` walk the ancestor chain, reject any move whose target is a descendant and recompute structural depth for the whole moved subtree. P2-T03 removed the former `MAX_TOPIC_DEPTH = 8` domain cap.
3. **Write path (implemented in P2-T03):** every create/move runs inside one transaction while holding a per-workspace PostgreSQL advisory lock (`pg_advisory_xact_lock(hashtext(workspaceId))`). Two concurrent moves cannot each observe an acyclic tree and jointly create a cycle. Reads take no lock.

**Limitation, stated explicitly:** P2-T01 does not add a database trigger for cycle prevention. The database permits a multi-row cycle if application code bypasses the helper (for example, a direct SQL update). The pure helper is unit-tested; the transactional/advisory-lock enforcement is P2-T03 work.

### P2.6 Ordering policy

- `sortOrder` is a non-unique integer; lower values render first.
- Ties are broken by `lower(name)`, then `id`, so rendering is deterministic even if a future reorder leaves duplicate sort keys or data is corrupted.
- `compareTopicOrder` and `sortTopicSiblings` in `packages/core` implement the comparator.
- No fractional/lexicographic ordering infrastructure is introduced. P2-T03's reorder operation should write a contiguous range for affected siblings.

### P2.7 Deletion and archive behavior

| Action | Behavior |
|---|---|
| Archive a topic (`archivedAt`, `archiveBatchId`) | Default destructive-looking action. One UUID is assigned to every previously visible row in the subtree, so the operation can be restored exactly. Subtree and paper associations remain; navigation/search hides it. |
| Restore an archive operation | Clears only rows carrying the target topic's `archiveBatchId` within the same workspace. Independently archived descendants keep their own batch. Legacy rows with `archiveBatchId = NULL` are restored one row at a time. |
| Hard-delete a topic with children | **Rejected** by `Topic_workspaceId_parentId_fkey` (`RESTRICT`). |
| Hard-delete a topic with paper associations | **Rejected** by `WorkspacePaperTopic_workspaceId_topicId_fkey` (`RESTRICT`). |
| Hard-delete a topic with no children/links | Allowed. |
| Remove a `WorkspacePaper` from a library | Cascades its `WorkspacePaperTopic` rows; the topic survives. |
| Hard-delete a workspace | Cascades topics, papers and associations. P1 normally soft-deletes workspaces; this is the physical-delete path. |

No operation cascade-deletes a topic subtree. No operation silently removes paper associations while the topic remains.

### P2.8 Enforced where

| Invariant | Enforced by |
|---|---|
| Topic belongs to one workspace; parent exists in the same workspace | Composite FK `Topic(workspaceId, parentId) → Topic(workspaceId, id)` |
| Association paper belongs to the same workspace | Composite FK to `WorkspacePaper(workspaceId, paperId)` |
| Association topic belongs to the same workspace | Composite FK to `Topic(workspaceId, id)` |
| No self-parent | `Topic_no_self_parent` CHECK |
| Depth non-negative | `Topic_depth_nonnegative` CHECK (no upper domain cap) |
| Case-insensitive root/sibling name uniqueness | Partial unique indexes in raw SQL |
| Duplicate association prevented | Composite primary key |
| Archive batch identity | Application-generated UUID per archive request; restore filters by `(workspaceId, archiveBatchId)` |
| No hard delete with children / paper links | `RESTRICT` FKs |
| No hierarchy cycles | **Application + workspace advisory lock** (P2-T03 write path) |
| Cached depth equals structural depth | **Application only** (recomputed on create/move in P2-T03) |
| Sibling ordering | Database index + application comparator; `sortOrder` itself is not unique |

### P2.9 Deferred work

- **P2-T02 (implemented 2026-11-25):** deterministic backfill from legacy arrays/tags; see §P2-T02 below. No legacy field is removed.
- **P2-T03 (implemented 2026-11-25):** topic graph model, topic CRUD/tree/move/archive APIs, typed semantic relationships, bounded graph retrieval, paper-topic association APIs, authorization and locked-write concurrency. See §P2-T03 below.
- **P2-T04 (implemented 2026-11-25):** workspace Topic hierarchy UI and a separate bounded semantic-graph explorer; no schema change. See `P2-T04-REPORT.md`.
- **P2-T05 (implemented 2026-11-25):** canonical paper-topic dual-write, descendant-aware `?topic=` filtering, canonical AI classification and library topic chips/breadcrumbs; no schema change. See `P2-T05-REPORT.md`.
- **P2-T06 (implemented 2026-11-26):** P2 closure — migration rehearsal/drift, regression/E2E, authorization/isolation matrix and the legacy-array retention decision. See `P2-T06-REPORT.md`.
- **Out of scope:** AI embeddings, Neo4j, generic graph storage, a second `Paper` entity, topic-based authorization.

## P2-T02 — Legacy topic backfill (implementation amendment, 2026-11-25)

> P2-T02 is additive. It creates canonical `Topic` roots and `WorkspacePaperTopic` rows from existing data. It does **not** change the schema, alter or delete any legacy array, expose an HTTP surface, or implement topic CRUD, hierarchy UI, filtering, dual-write or AI classification. Those remain P2-T03–T06.

### P2-T02.1 Legacy sources and their actual shape

| Source | PostgreSQL type | Observed semantics | Backfill result |
|---|---|---|---|
| `ResearchPreferences.topics` | `text[] NOT NULL DEFAULT '{}'` | Newline-separated settings input split, trimmed and blank-filtered by `app/api/settings/preferences/route.ts`. | One root `Topic` per distinct identity. |
| `ResearchPreferences.keywords` | `text[] NOT NULL DEFAULT '{}'` | Comma-separated settings input split, trimmed and blank-filtered by the same route. | One root `Topic` per distinct identity, merged with topics only on exact normalized identity. |
| `WorkspacePaper.tags` | `text[] NOT NULL DEFAULT '{}'` | Library/AI keywords; `daily-digest.ts` writes at most `MAX_TAGS = 3`; ingest writes classifier topics. Curated tags can be any text. | One root `Topic` per identity + one `WorkspacePaperTopic` per paper/topic pair. |

Although Prisma declares these columns as `String[]`, PostgreSQL arrays can still contain `NULL` elements (and older/corrupt rows can contain blanks, very long strings or lone surrogates). The backfill reads them with parameterized raw SQL so one malformed element is reported and skipped rather than aborting the whole workspace. Legacy values are never edited.

`ResearchPreferences` has **no** workspace foreign key (only a unique `workspaceId`). A preferences row can therefore outlive or predate its workspace. The backfill reports such rows as `orphanPreferences` and never guesses an owner. `WorkspacePaper` does have a workspace FK, so an orphan paper-tag row is structurally impossible; the run still counts `orphanWorkspacePapers` as a corruption check.

### P2-T02.2 Normalization and canonical identity

Implemented in `packages/core/src/topic-backfill.ts`:

1. Must be a string; otherwise reject as `not_a_string`.
2. Unicode NFC; control/format/zero-width characters become/stay removed; all whitespace runs collapse to one space; trim.
3. Empty result → reject as `empty`.
4. More than `MAX_TOPIC_NAME_LENGTH = 200` code points → reject as `too_long` (never silently truncate, because truncation can merge different topics).
5. Unpaired UTF-16 surrogates → reject as `invalid_unicode`.
6. Display name = cleaned text with original casing preserved.
7. Canonical identity = `lower(displayName)`.
8. Slug = `<ASCII base>-<40-bit FNV-1a hash of identity>`; the ASCII base is bounded at 64 characters and falls back to `topic` when the name has no Latin characters (for example Chinese). The hash suffix is always present so different identities that share a readable base (`LLM Serving`, `llm-serving`, `LLM/Serving`) get different slugs independent of processing order or batch size.

### P2-T02.3 Collision policy between topics and keywords

- Topics, keywords and tags share **one** canonical namespace per workspace: `lower(normalized name)`.
- Exactly equal normalized identities resolve to one root topic. This is the only merge performed.
- Different normalized strings are never merged, even if they are synonyms (`LLM Serving` vs `LLM Inference`). Synonym resolution is not a migration decision.
- Display-name precedence is deterministic: `ResearchPreferences.topics` first, then `ResearchPreferences.keywords`, then `WorkspacePaper.tags` in ascending `WorkspacePaper.id` order and legacy array order. The first valid casing wins; later sources reuse the topic and never rename it.
- An existing root with the same identity is reused even if archived. The backfill does not unarchive or rename it.
- A slug collision with a different identity (hash collision or an operator-created topic) falls through deterministic candidates `<slug>`, `<slug>-2`, `<slug>-3`, … inside the per-workspace lock.

### P2-T02.4 Idempotency and concurrency

- Root identity is enforced by the P2-T01 partial unique index `(workspaceId, lower(name)) WHERE parentId IS NULL`; the slug by `@@unique([workspaceId, slug])`; the association by `@@id([workspaceId, paperId, topicId])`.
- Topic inserts use `INSERT … ON CONFLICT DO NOTHING` and then resolve the winner by name, then slug. Association inserts use `createMany({ skipDuplicates: true })`.
- Each preference batch and paper page runs in one transaction that first takes `pg_advisory_xact_lock(hashtext(workspaceId))`. Two concurrent backfills therefore serialise per workspace; the database constraints remain the final arbiter even for an uncooperative direct writer.
- A re-run after success creates zero topics and zero links. A run interrupted after a committed batch resumes safely: committed batches are reused, the interrupted batch was rolled back.
- Writes are batched and reads are keyset-paginated (`Workspace.id`, `WorkspacePaper.id`); the whole corpus is never loaded into memory.

### P2-T02.5 Execution and audit

The operator script is `packages/db/scripts/backfill-topics.ts`, exposed as `@paper-viewer/db backfill:topics`:

```bash
# Read-only; prints what would be created.
pnpm --filter @paper-viewer/db backfill:topics -- --dry-run --report=/tmp/topics-dry.json

# Apply for one workspace.
pnpm --filter @paper-viewer/db backfill:topics -- --apply --workspace=<workspaceId>

# Apply for every workspace.
pnpm --filter @paper-viewer/db backfill:topics -- --apply
```

`--batch-size=<1..500>` bounds papers/preference entries per transaction. The default is a dry run; `--apply` is required to write. The full JSON report (per workspace source counts, created/reused topics, created/existing links, rejected reasons/samples, orphan counts and failures) is printed to stdout and can be written to `--report`. Dry-run is a real planning pass (not a database write) and reports the same counts as the subsequent apply.

Legacy preservation is a hard invariant: no row is deleted, no array is rewritten, no paper/workspace field is touched, no parent is invented, and an ambiguous owner is reported rather than defaulted.

## P2-T03 — Topic graph, relationships and APIs (implementation amendment, 2026-11-25)

> P2-T03 turns the P2 topic substrate into an explicit workspace graph. It keeps the P2-T01 `Topic`/`WorkspacePaperTopic` models and all P2-T02 data, adds a typed semantic-edge table, removes the arbitrary hierarchy depth cap, and exposes workspace-scoped APIs. It does not add UI, AI inference, graph visualization, embeddings, background graph jobs or P2-T05 dual-write.

### P2-T03.1 Four concepts, deliberately separate

| Concept | Storage | Meaning |
|---|---|---|
| Topic node | `Topic` | Independently addressable knowledge entity; exactly one workspace. |
| Hierarchical relationship | `Topic.parentId` + cached `Topic.depth` | One organizational tree view: at most one parent, many children, acyclic. |
| Semantic relationship | `TopicRelation` | Typed graph edge between two Topics; independent of parentage; multiple edges per node. |
| Paper-topic association | `WorkspacePaperTopic` | Classification of a paper by a topic. Not an edge between topics. |

A Topic's identity is `(workspaceId, id)` (plus its name/slug identity); it never depends on its parent. A Topic can be a root, a deep descendant, or both a child and the endpoint of many semantic edges.

### P2-T03.2 Depth policy and migration

The former `Topic_depth_range` CHECK (`depth >= 0 AND depth <= 8`) is removed by `20261125120000_topic_graph_relations` and replaced with `Topic_depth_nonnegative` (`depth >= 0`). `depth` remains a cached derived value; the hierarchy has **no domain-level maximum depth**. `computeTopicSubtreeDepthsAfterMove` no longer enforces a cap. Graph/tree response limits (`MAX_TOPIC_GRAPH_DEPTH = 10`, `MAX_TOPIC_GRAPH_NODE_LIMIT = 200`) are API execution budgets only; they do not restrict stored data.

Moving a topic recomputes the entire moved subtree depth in one path-guarded recursive SQL update. Moving/removing a parent and every other structural topic write runs under the per-workspace advisory lock.

### P2-T03.3 `TopicRelation`

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id @default(cuid())` | Stable edge id. |
| `workspaceId` | `String` | Tenant key, shared by both composite FKs. |
| `sourceTopicId` | `String` | Edge source; references `Topic(workspaceId, id)`. |
| `targetTopicId` | `String` | Edge target; references `Topic(workspaceId, id)`. |
| `type` | `TopicRelationType` | Extensible enum; see rules below. |
| `createdById` | `String?` | Creator attribution, `ON DELETE SET NULL`. |
| `createdAt` / `updatedAt` | `DateTime` | Timestamps. |

Constraints/indexes:

- `@@unique([workspaceId, type, sourceTopicId, targetTopicId])` — typed duplicate guard.
- `@@index([workspaceId, sourceTopicId, type])` and `@@index([workspaceId, targetTopicId, type])` — outgoing/incoming traversal.
- `@@index([workspaceId, type])` — type-filtered graph queries.
- Composite FKs `(workspaceId, sourceTopicId) → Topic(workspaceId, id)` and `(workspaceId, targetTopicId) → Topic(workspaceId, id)` — both endpoints must be in the same workspace.
- `ON DELETE RESTRICT` on both topic endpoints; deleting a workspace cascades edges. A topic with relationships cannot be hard-deleted silently.
- `TopicRelation_no_self_relation` CHECK — no self-edges.
- `TopicRelation_symmetric_order` CHECK — `RELATED_TO` rows must satisfy `sourceTopicId < targetTopicId`, making A↔B and B↔A the same row.

### P2-T03.4 Relationship types

| Type | Direction | Inverse | Cycles | Duplicate rule | Self |
|---|---|---|---|---|---|
| `RELATED_TO` | Undirected/symmetric | Equivalent | Allowed | One canonical endpoint pair per workspace | Forbidden |
| `PREREQUISITE_OF` | Directional: source is a prerequisite of target | Meaningful reverse traversal, but reverse edge is a distinct assertion | **Forbidden** | `(source, target)` is distinct from `(target, source)` | Forbidden |

`PREREQUISITE_OF` cycles are checked with a path-guarded recursive CTE inside the workspace-locked transaction. `RELATED_TO` cycles are deliberately allowed because they are ordinary association loops, not ordering constraints. New types are added as enum values plus a rule entry; the edge table does not change.

### P2-T03.5 API surface

All routes live under `/api/w/[workspaceId]` and resolve tenancy through `resolveApiWorkspace`; body/query workspace ids are never trusted. Non-members get `404`; archived workspaces reject writes with `403`.

| Method / path | Contract |
|---|---|
| `GET /topics` | List topics; `includeArchived`, `parentId` filters. |
| `POST /topics` | Create `{name, description?, parentId?, sortOrder?}`. |
| `GET /topics/tree` | Flat workspace hierarchy + `rootIds`. |
| `GET /topics/[topicId]` | Get one topic. |
| `PATCH /topics/[topicId]` | Update `{name?, description?, sortOrder?, archived?}`. Archive assigns one `archiveBatchId` to the previously visible subtree; restore targets that exact operation, or one legacy row when its batch id is `NULL`. |
| `GET /topics/[topicId]/hierarchy` | `{topic, parent, ancestors, children}`. |
| `PATCH /topics/[topicId]/hierarchy` | Assign/remove/move via `{parentId: string \| null}`. |
| `GET /topics/[topicId]/papers` | Papers associated with the topic. |
| `GET /topics/[topicId]/graph` | Bounded graph: `depth`, `limit`, `types`, `includeHierarchy`, `includeArchived`. |
| `GET /topic-relations` | List by `topicId`, `direction=incoming\|outgoing\|both`, `types`, `limit`. |
| `POST /topic-relations` | Create `{sourceTopicId, targetTopicId, type}`. |
| `PATCH /topic-relations/[relationId]` | Change `type`. A symmetric → directional conversion requires `sourceTopicId` and `targetTopicId` equal to the existing endpoint pair; the requested orientation is the new direction. Directional → symmetric canonicalises the pair. |
| `GET/DELETE /topic-relations/[relationId]` | Read; delete. |
| `GET /papers/[paperId]/topics` | Topics associated with a paper. |
| `POST /papers/[paperId]/topics` | Associate `{topicId}`. |
| `DELETE /papers/[paperId]/topics/[topicId]` | Remove one association. |

No hard-delete topic endpoint is exposed. Semantic edges are never created by overloading `parentId`.

Relationship updates preserve the stable `{error, code}` envelope. A symmetric → directional conversion without an explicit endpoint pair returns `400 TOPIC_RELATION_DIRECTION_REQUIRED`; endpoints that are not exactly the stored pair (including cross-workspace topics) return `400 TOPIC_RELATION_DIRECTION_MISMATCH`. Duplicate and cycle checks run against the requested orientation and return `409 TOPIC_RELATION_EXISTS` / `409 TOPIC_RELATION_CYCLE`.

### P2-T03.6 Authorization matrix

| Operation | OWNER | ADMIN | MEMBER | Non-member |
|---|---|---|---|---|
| Read topics/hierarchy/graph/papers | Yes | Yes | Yes | 404 |
| Create topic | Yes | Yes | Yes | 404 |
| Rename/update metadata | Yes | Yes | No (403) | 404 |
| Move/reparent/reorder | Yes | Yes | No (403) | 404 |
| Archive/restore | Yes | Yes | No (403) | 404 |
| Create semantic relationship | Yes | Yes | Yes | 404 |
| Update/delete semantic relationship | Yes | Yes | Creator only | 404 |
| Associate/remove paper-topic | Yes | Yes | Yes | 404 |
| Read graph | Yes | Yes | Yes | 404 |

An archived workspace is read-only for every role; the context resolver returns `403 WORKSPACE_ARCHIVED` for writes.

### P2-T03.7 Concurrency and transaction boundaries

- Structural topic writes (create, rename, update, move, archive, restore) run in one transaction with `pg_advisory_xact_lock(hashtext(workspaceId))`.
- Semantic edge creation/type changes use the same lock, then a recursive cycle check for `PREREQUISITE_OF`; unique constraints are the final duplicate guard. A symmetric → directional type change requires the caller's explicit orientation before duplicate/cycle validation.
- Archive generates one UUID for the operation and applies it only to previously visible subtree rows. Restore filters by `(workspaceId, archiveBatchId)`, so independently archived descendants and overlapping operations keep their own identity. Concurrent archive/restore serialises under the lock.
- Two concurrent reciprocal hierarchy moves serialise; one succeeds and the other gets `409 TOPIC_CYCLE`.
- Concurrent duplicate semantic edges are resolved by the unique key; one gets `409 TOPIC_RELATION_EXISTS`.
- Paper-topic association is a single row protected by `WorkspacePaperTopic`'s composite primary key; no broad lock is taken.
- Database FKs/CHECKs remain the final integrity boundary. The only invariant not expressible in the schema is hierarchy/prerequisite cycle-freedom, documented as application + advisory-lock enforcement.

### P2-T03.8 Graph retrieval

`GET /topics/[topicId]/graph` performs a deterministic BFS over hierarchy and/or selected semantic edge types.

- `depth` defaults to 2 and is clamped to `0…10`; `limit` defaults to 100 and is clamped to `1…200`.
- Traversal is bounded by those API budgets; the stored graph has no such maximum.
- Semantic edges are traversed in both directions regardless of `PREREQUISITE_OF` direction; each returned edge retains `sourceTopicId`, `targetTopicId`, `type`, `directed` and `symmetric`.
- Hierarchy edges are returned as `kind: "hierarchy"`, `type: "parent_child"`; semantic edges as `kind: "semantic"`.
- Nodes are ordered by BFS distance, then case-insensitive name, then id. Edges are ordered hierarchy-first, then type/source/target.
- `nodeLimitReached`, `depthLimitReached` and `truncated` describe the response budget only.
- Queries are batched per BFS level (no per-node N+1), always filter by `workspaceId`, and hide archived nodes unless `includeArchived=true`.

### P2-T03.9 Known limitations

- Hierarchy/prerequisite cycle-freedom is application-enforced under the advisory lock; direct SQL can bypass it (same documented pattern as P2-T01).
- Cached `depth` is maintained by the service; direct SQL that changes `parentId` without recomputing depth leaves a stale cache. The database bounds it only at `>= 0`.
- After P2-T03 begins allowing topic renames, the P2-T02 backfill should not be re-run in a workspace whose legacy arrays still contain the old names: it would recreate the old topic. P2-T05/T06 own the final legacy deprecation/freeze decision.
- Legacy archived rows have `archiveBatchId = NULL`; restore treats them individually instead of guessing historical batch membership. An operator restoring a large pre-P2-T03.1 subtree therefore restores its rows one at a time.
- No UI, AI inference, graph visualization, embeddings, background processing or legacy-field removal is part of P2-T03.

### P2-T03.10 P2-T03.1 archive batch identity and direction safety

- Migration `20261125160000_topic_archive_batch` additively introduces nullable `Topic.archiveBatchId`, the `(workspaceId, archiveBatchId)` index, and `CHECK (archiveBatchId IS NULL OR archivedAt IS NOT NULL)`. It performs no data rewrite: visible rows stay visible, archived rows keep `archivedAt`, and every pre-existing row gets `archiveBatchId = NULL`.
- Each archive request generates a fresh UUID (`randomUUID`), independent of the timestamp. It is applied only to subtree rows that were visible at that moment (`archivedAt IS NULL`), so an already archived descendant is never reassigned.
- Restore uses the target row's `archiveBatchId` as operation identity, not `archivedAt`. It clears every row in the same workspace with that exact batch id; rows belonging to another archive operation keep their state. A legacy row (`archiveBatchId = NULL`) is restored alone.
- `PATCH /topic-relations/[relationId]` accepts optional `sourceTopicId`/`targetTopicId`. `RELATED_TO → PREREQUISITE_OF` requires them; they must match the stored endpoint pair (in either orientation), and the supplied orientation becomes the new direction. Missing direction returns `400 TOPIC_RELATION_DIRECTION_REQUIRED`; a different pair returns `400 TOPIC_RELATION_DIRECTION_MISMATCH`.
- Duplicate detection and prerequisite-cycle reachability run against the requested orientation inside the same workspace advisory-lock transaction. `PREREQUISITE_OF → RELATED_TO` canonicalises back to `sourceTopicId < targetTopicId`.


### P2-T05 — Legacy dual-write, topic filtering and canonical classification

P2-T05 is application-layer only; there is no schema or migration change.

- **Canonical classification.** `getExistingTopics()` exposes active Topic candidates as `{id, name, path}`. `assignTopics()` asks the model for `{topicIds, newTopicNames}`; `packages/core/src/topic-classification.ts` rejects unknown ids, normalizes names, reuses an existing identity, and caps the result at three. The server resolves links/new roots atomically under the workspace advisory lock.
- **Dual-write.** `packages/db/src/paper-topics.ts` inserts `WorkspacePaperTopic` rows (`ON CONFLICT`/`skipDuplicates`) and updates the legacy `WorkspacePaper.tags` projection to canonical Topic names. `replace` recomputes tags after resolution; `fill` adds links but preserves non-empty curated tags. Upload, ingest, save/revive and digest-analysis paths use this helper.
- **New root suggestions.** A suggested name is normalized with the P2-T02 rules and reused if any topic has that identity (including an archived root); otherwise one root Topic is created. No parent is invented and no existing topic is unarchived or renamed.
- **Filtering.** `getTopicSubtreeIds()` returns an active topic plus active descendants; `?topic=<id>` filters `WorkspacePaper` rows through canonical `WorkspacePaperTopic` links. Unknown, archived or cross-workspace ids yield no results without disclosing existence. `?tag=` remains unchanged for compatibility.
- **Library UI.** Canonical chips and a selected-topic breadcrumb link to `/library?topic=…`; papers without canonical links fall back to the legacy tag chips. The legacy tag row remains until P2-T06 decides deprecation.
- **Archived behavior.** Archived topics are not classification candidates and their links are hidden from active chips/filters. An explicitly resolved archived identity may still be reused as canonical storage when a legacy/backfill write names it.

### P2-T06 — P2 closure and legacy-array decision

P2-T06 is a validation/closure task; it adds **no schema or migration**.

**Decision:** keep `ResearchPreferences.topics`, `ResearchPreferences.keywords` and `WorkspacePaper.tags` as compatibility projections. Do not drop or deprecate them in P2. They are still read by `?tag=` and legacy chip fallback and are still written by P2-T05 dual-write. Removing them requires a separately approved, backed-up cutover after every active workspace has a successful P2-T02 backfill and the dual-write has survived a full release cycle. P2-T06 does not authorize that destructive migration.

P2's boundary remains Topic nodes, the parent-child hierarchy, typed `TopicRelation` edges, paper-topic links and bounded graph retrieval. It is not the later P5 knowledge graph: no generic `KnowledgeRelation`, graph database, AI relationship inference or graph builder is part of P2.

See `P2-TOPIC-HIERARCHY.md` and `P2-T06-REPORT.md`.

**Entity index**

| New (this design) | Existing (preserved, extended) |
|---|---|
| Session, AuditLog, Citation | User, Workspace, WorkspaceMembership, Invitation, PasswordReset |
| Project, ResearchArea | Paper, WorkspacePaper, PaperFile, PaperFileExtract (legacy) |
| Document, DocumentVersion, ExtractionJob, DocumentChunk, Embedding | Label, Annotation, AnnotationLabel, WorkspacePaperLabel, Comment |
| ReadingReport, Finding, FindingRelation | LlmConfig, ResearchPreferences, PaperAnalysis |
| Discussion, Task, TaskAssignment | DailyDigest, PaperDirection, ConferenceEntry, Researcher* |
| Conversation, ConversationMessage | ReadingStateRecord, ResearcherDigest |

> **P2-T01 amendment:** `Topic` and `WorkspacePaperTopic` are now implemented as the canonical workspace hierarchy (see the P2-T01 amendment below). The historical `ResearchArea` / `PaperResearchArea` entries in this index and in §3.5–3.6 remain design text for a later roadmap slice; they are not the P2 schema.

---

## 1. Tenancy and access-control conventions

1. **Global vs. tenant-scoped.** `Paper`, `Document`, `DocumentVersion`, `DocumentChunk`, `ExtractionJob` (extract/chunk types) are **global** — content-addressed and shared across workspaces, exactly like the existing `Paper`/`PaperFile`. Everything else carries `workspaceId`.
2. **Derived access.** Global document entities are gated through the existing `canAccessPaper(workspaceId, paperId)` (`lib/paper-access.ts`). You never query a chunk without first resolving the allowed paper set.
3. **Vector-layer isolation.** `Embedding` carries `workspaceId`, so vector search filters `WHERE workspaceId = $current` in SQL — defense in depth beneath the paper-access check.
4. **Four-tenancy composite FK.** Rows that hang off a library entry keep the existing pattern `(workspaceId, anchorPaperId) → WorkspacePaper(workspaceId, paperId)`, so removing a paper cascades exactly the right rows (as `Annotation`/`Comment` do today).
5. **404, not 403,** on cross-tenant access attempts (avoids existence oracles; matches current behavior).
6. **RBAC predicates** live in `packages/core/permissions.ts` (Prisma-free, unit-tested) and are called by every mutation route.

### 1.1 Permission predicates (target set)

```
Existing (unchanged):  canManageWorkspaceSettings, canRemovePaper,
                       canDeleteAnnotation, canModifyComment

New (packages/core/permissions.ts):
  canManageProjects(role)          → owner | admin
  canManageResearchAreas(role)     → owner | admin
  canAssignTasks(role)             → owner | admin
  canEditOwnedContent(role, isAuthor) → author | admin | owner   (reports, findings, discussions)
  canViewResearchOutput(role)      → any workspace member          (reports, findings)
  canPublishToDiscussion(role)     → any workspace member
  canManageAiConfig(role)          → alias of canManageWorkspaceSettings
```

---

## 2. Identity, session, and audit

### 2.1 `Session` (new)

**Purpose.** Server-side record that makes sessions *expirable* and *revocable*. Today the HMAC cookie is stateless with no expiry — a stolen cookie is valid until `AUTH_SECRET` rotates.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id @default(cuid()) | Embedded (signed) in the cookie payload |
| `userId` | String → User | cascade on delete |
| `currentWorkspaceId` | String? → Workspace | **server-side**, updated on workspace switch (no cookie re-sign needed) |
| `expiresAt` | DateTime | sliding window; default 30 days, renewed on activity |
| `revokedAt` | DateTime? | set on logout / "sign out everywhere" / admin revoke |
| `createdAt` | DateTime | |
| `lastSeenAt` | DateTime | throttled write (e.g. ≥60 s apart) to avoid write amplification |
| `ip`, `userAgent` | String? | audit/revoke UX only |

- **Cookie payload** becomes `{ userId, sessionId, exp }`, HMAC-signed exactly as today (`session.ts`). Signature verification stays identical; we add a `Session` row lookup.
- **Indexes:** `@@index([userId])`, `@@index([expiresAt])`.
- **Read path:** parse cookie → `timingSafeEqual` signature → load `Session` by `id` → reject if `revokedAt` or `expiresAt < now()` → read `currentWorkspaceId`.
- **Why server-side `currentWorkspaceId`:** switching workspaces becomes one UPDATE (survives cookie refresh) and an admin can relocate/revoke a session without re-issuing a token.

### 2.2 `AuditLog` (new)

**Purpose.** Append-only record of security- and collaboration-relevant actions.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String? → Workspace | null for auth events (login/reset) |
| `actorId` | String? → User | null for system/cron |
| `action` | String | e.g. `session.login`, `member.role_changed`, `llm.key_read`, `finding.published`, `task.assigned`, `paper.deleted` |
| `targetType` / `targetId` | String? | `user`, `workspace`, `paper`, `finding`, … |
| `metadata` | Json? | non-secret detail (old→new role, counts) — **never** API keys or tokens |
| `ip` / `userAgent` | String? | |
| `createdAt` | DateTime | |

- **Indexes:** `@@index([workspaceId, createdAt])`, `@@index([actorId, createdAt])`, `@@index([action])`.
- **Rule:** `metadata` must never contain secrets. `AuditLog` is insert-only; no update/delete routes.

### 2.3 `Citation` (new — required by the RAG design)

**Purpose.** A *verifiable source location* attached to an AI answer, finding, or report. This is the artifact that makes RAG answers auditable and navigable.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | tenant scope |
| `ownerType` | enum `CitationOwner` | `conversation_message` \| `finding` \| `report` \| `discussion` |
| `ownerId` | String | app-enforced FK (polymorphic owner — same caveat as `Comment.parent`, documented in schema) |
| `sourceType` | enum `CitationSource` | `chunk` \| `annotation` \| `paper` |
| `documentChunkId` | String? → DocumentChunk | exactly one of the three source FKs set |
| `annotationId` | String? → Annotation | reuse an existing human highlight as the source |
| `paperId` | String? → Paper | whole-paper citation (coarse) |
| `pageNumber` | Int? | 1-based page the quote lives on |
| `quotedText` | String? | the exact span the model was given |
| `bbox` | Json? | page-relative rect `{x,y,w,h}` in PDF points (from Docling block provenance) |
| `charStart` / `charEnd` | Int? | offsets within the chunk text, for precise span highlighting |
| `sectionPath` | String? | e.g. `4.2 Methodology` (for display) |
| `provider` | enum | `llm` \| `human` |
| `model` | String? | which model asserted it |
| `createdAt` | DateTime | |

- **Constraints:** `CHECK` at most one of (`documentChunkId`,`annotationId`,`paperId`) is non-null **and** it matches `sourceType`.
- **Indexes:** `@@index([ownerType, ownerId])`, `@@index([workspaceId, documentChunkId])`.
- **Navigation:** the UI converts `pageNumber`+`bbox` into the existing `ScaledPosition` highlight and calls `registerScrollToPage`/`registerScrollToAnnotation` — the exact primitive proven by `annotation-jump.spec.ts`.

### 2.4 Session / auth flow changes (no new tables beyond `Session`)

- `login`, `logout`, `reset-password`, `invitations/accept` create/revoke `Session` rows and set `expiresAt`.
- `getCurrentUser()` resolves: cookie → `Session` (expiry/revocation) → `currentWorkspaceId` → `WorkspaceMembership(userId, workspaceId)` → `CurrentUser { id, email, name, workspaceId, role }`.
- **Multi-workspace:** a user may hold several `WorkspaceMembership` rows; the active one is `Session.currentWorkspaceId`. A workspace switcher in `AppShell` issues `POST /api/session/workspace { workspaceId }` → validates membership → `UPDATE Session.currentWorkspaceId`.

---

## 3. Workspace, membership, project

### 3.1 `WorkspaceMembership` (existing — needs mutation paths)

Unchanged schema. **New routes required** (currently absent): `PATCH /api/members/[userId] { role }`, `DELETE /api/members/[userId]`. Guard: only `owner|admin`; the last owner cannot be demoted or removed. Every change writes an `AuditLog` row.

### 3.2 `Project` (new)

**Purpose.** A collaboration container — groups papers, reports, findings, and tasks that belong to one research effort (a grant, a paper draft, a study). **Flat in v1** (no `parentId`); the hierarchy is `ResearchArea`'s job (see ADR-004 — one tree keeps the mental model clean; Project nesting can be added later without touching ResearchArea).

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `name` | String | |
| `description` | String? | |
| `archived` | Boolean @default(false) | archived projects hide from pickers, keep data |
| `order` | Int @default(0) | manual ordering |
| `createdById` | String? → User | SetNull |
| `createdAt` / `updatedAt` | DateTime | |

- **Indexes:** `@@index([workspaceId, archived, order])`.
- **Relations:** `workspacePapers WorkspacePaper[]`, `reports`, `findings`, `tasks`, `members ProjectMember[]` (future).
- **Access:** view = workspace member; manage (`canManageProjects`) = owner/admin.

### 3.3 `ProjectMember` (new — **deferred**, ADR-005)

Specified now so the shape is settled, **not created in Phase 1**. v1 project access = workspace membership.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `projectId` → Project, `userId` → User | | `@@unique([projectId, userId])` |
| `role` | enum `ProjectRole` | `lead` \| `contributor` \| `viewer` |
| `createdAt` | DateTime | |

**Trigger to build it:** the first feature requiring *restricted* project access (e.g. a private sub-project). Adding it later is purely additive (nullable on the consuming side).

### 3.4 `WorkspacePaper` (existing — extended)

Add one nullable FK:

| Field | Type | Notes |
|---|---|---|
| `projectId` | String? → Project | **null = library root** (preserves every existing row; no backfill) |

- FK is **composite-tenancy-safe:** `(workspaceId, projectId) → Project(workspaceId, id)` (requires `Project @@unique([workspaceId, id])`, an extra index that guarantees the project belongs to the same workspace).
- New indexes: `@@index([workspaceId, projectId])`.

### 3.5 `ResearchArea` (new — the Research Tree)

**Purpose.** The hierarchical classification tree. Answers "where does this live in the field?" Adjacency list + recursive CTE (Prisma/Postgres handle this natively).

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `parentId` | String? → ResearchArea (self) | **null = root**; `onDelete: Restrict` (block deleting a non-empty area) or `SetNull`+reparent (chosen: **Restrict**, force explicit move) |
| `name` | String | |
| `description` | String? | |
| `color` | String? | display |
| `order` | Int @default(0) | sibling ordering |
| `createdAt` / `updatedAt` | DateTime | |

- **Indexes:** `@@index([workspaceId, parentId])`, `@@index([workspaceId, order])`.
- **Composite unique for FKs:** `@@unique([workspaceId, id])` — lets `PaperResearchArea` reference `(workspaceId, researchAreaId)` so a paper can only link to an area in its own workspace (structural tenancy).
- **Sibling uniqueness:** `@@unique([workspaceId, parentId, name])` — note Postgres treats `NULL` `parentId` as distinct, so *root-level* name uniqueness is **not** enforced by this; enforce it in `core` (or a partial index `WHERE parentId IS NULL`). Documented explicitly to avoid a false sense of guarantee.
- **Depth cap:** enforced in `packages/core` (e.g. max depth 8) so UI and CTEs stay simple.
- **Cycle prevention:** enforced in `core` on reparent (walk up the target ancestor chain before allowing a move).
- **Access:** view = member; create/rename/delete/reorder = `canManageResearchAreas` (owner/admin).

**Association with papers and tasks (per the brief):**

- **Papers → ResearchArea: many-to-many** via join `PaperResearchArea` (a paper genuinely spans topical areas; a taxonomy is not a folder).
- **Tasks → ResearchArea: single nullable** `Task.researchAreaId` (a task lives in one place in the tree; keeps progress rollups simple).

### 3.6 `PaperResearchArea` (new join)

| Field | Type | Notes |
|---|---|---|
| `workspaceId` | String | |
| `paperId` | String | |
| `researchAreaId` | String → ResearchArea | cascade |

- `@@id([workspaceId, paperId, researchAreaId])`.
- FK to `WorkspacePaper` composite `(workspaceId, paperId)` → cascades when a paper leaves the library.
- FK to `ResearchArea` includes `workspaceId` via `ResearchArea @@unique([workspaceId, id])` so a paper can only be linked to an area **in the same workspace** (structural tenancy, not convention).
- `@@index([researchAreaId])`, `@@index([workspaceId, paperId])`.

---

## 4. Document intelligence entities

### 4.1 `Document` (new — global)

**Purpose.** The logical document we extract. v1: 1:1 with a `Paper` (every document is a paper's PDF). Global and content-shared, mirroring `Paper`.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `paperId` | String @unique → Paper | cascade; **1:1 in v1** |
| `currentVersionId` | String? → DocumentVersion | the live version for retrieval |
| `createdAt` / `updatedAt` | DateTime | |

- Access derived: `canAccessPaper(workspaceId, paper.paperId)`.
- **Future extension (documented, not built):** standalone non-paper documents add a nullable `workspaceId` and become tenant-scoped. v1 does not need this.

### 4.2 `DocumentVersion` (new — global)

**Purpose.** A specific revision of the document's bytes + its extraction lifecycle. Enables **reprocessing and version management** (re-upload, improved Docling output, new chunking) without destroying prior results.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `documentId` | String → Document | cascade |
| `version` | Int | 1-based, monotonic per document; `@@unique([documentId, version])` |
| `paperFileId` | String? @unique → PaperFile | **link to the existing stored bytes** — `PaperFile` stays the physical object record (no risky migration of upload/storage/snapshot code) |
| `sha256` | String | content hash (denormalized from `PaperFile` for cheap dedup checks) |
| `pageCount` | Int? | |
| `status` | enum `ExtractionStatus` | `pending` \| `processing` \| `ready` \| `failed` — **the authoritative extraction status going forward** (`PaperFile.status` is deprecated for this purpose, kept for backward compat) |
| `extractor` | String? | e.g. `docling@2.x` — records which pipeline produced it |
| `createdAt` | DateTime | |

- **Indexes:** `@@index([documentId, status])`, `@@index([sha256])`.
- **Why link to `PaperFile` instead of replacing it:** `PaperFile` is wired into `pdf-snapshot`, `storage`, and the upload path (all working, tested). Wrapping it with a version layer is additive and zero-risk; renaming it would be a high-touch migration of the strongest feature (ADR-008).

### 4.3 `ExtractionJob` (new — the document-pipeline job record)

**Purpose.** Domain record of one async pipeline step, with its own status machine, retries, and idempotency. The queue (see ADR-003: Postgres `SKIP LOCKED`, **not** Redis) dispatches work; `ExtractionJob` is the source of truth for *what happened*.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `documentVersionId` | String → DocumentVersion | cascade |
| `type` | enum `ExtractionJobType` | `extract` \| `chunk` \| `embed` |
| `workspaceId` | String? | **only set for `embed`** (embeddings are tenant-scoped); null for extract/chunk |
| `status` | enum `JobStatus` | `queued` \| `running` \| `succeeded` \| `failed` \| `dead` |
| `attempts` | Int @default(0) | increments per try; `dead` after max (e.g. 5) |
| `lastError` | String? | truncated, no secrets |
| `startedAt` / `finishedAt` | DateTime? | |
| `runAt` | DateTime | scheduled time (exponential backoff target) |
| `lockedAt` / `lockedBy` | DateTime? / String? | **claim/lock — same pattern as `DailyDigest.lockedAt`** |
| `createdAt` | DateTime | |

- **Idempotency:** `@@unique([documentVersionId, type, workspaceId])` (workspaceId nulls are distinct in Postgres — use a partial unique or a sentinel for `embed`; documented in the migration). A duplicate enqueue is a no-op, exactly like the digest's first-writer-wins.
- **Indexes:** `@@index([status, runAt])`, `@@index([documentVersionId, type])`.
- **Claim:** `UPDATE ... SET status='running', lockedAt=now() WHERE id=? AND status IN ('queued','failed') AND (lockedAt IS NULL OR lockedAt < now() - interval '10 min')` — conditional `updateMany`, the proven pattern from `daily-digest.ts:384`.

### 4.4 `DocumentChunk` (new — global)

**Purpose.** A page- and region-aware span of extracted text — the unit of retrieval and the anchor of every citation.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `documentVersionId` | String → DocumentVersion | cascade |
| `extractionJobId` | String? → ExtractionJob | provenance of the run that made it |
| `ord` | Int | order within the version; `@@unique([documentVersionId, ord])` |
| `text` | String | the chunk body |
| `blockKind` | enum `BlockKind` | `paragraph` \| `heading` \| `table` \| `figure` \| `list` \| `code` |
| `pageNumber` | Int | **start page** (1-based) — provenance |
| `endPage` | Int | page where the chunk ends (≠ pageNumber when a block spans pages) |
| `sectionPath` | String? | heading breadcrumb, e.g. `3 Related Work > 3.1 …` |
| `bbox` | Json? | page-relative `{x,y,w,h}` in PDF points for `pageNumber` (from Docling provenance) |
| `charStart` / `charEnd` | Int? | offsets of the chunk within its source block, for precise span highlighting |
| `tokenCount` | Int | for budgeting |
| `searchVector` | tsvector | GIN index — **lexical (sparse) retrieval** half of hybrid search |

- **Indexes:** GIN on `searchVector`; `@@index([documentVersionId, pageNumber])`.
- **Chunking rules (see `DOCUMENT_INTELLIGENCE.md`):** page-preserving (a chunk never silently crosses a page boundary unless the source block does), ~512 tokens target with ~64 overlap, tables kept atomic (or split by row with header repetition), `sectionPath` carried through.
- **Access:** derived via `documentVersion → document → paper → canAccessPaper`.

### 4.5 `Embedding` (new — **workspace-scoped**)

**Purpose.** The dense half of hybrid search. Scoped per workspace so (a) vector search is tenant-filtered in SQL and (b) each workspace can use its own embedding model.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade — **tenant filter** |
| `chunkId` | String → DocumentChunk | cascade |
| `model` | String | embedding model identifier |
| `dimensions` | Int | vector width |
| `vector` | Unsupported("vector(n)") | pgvector column |
| `createdAt` | DateTime | |

- **Unique:** `@@unique([workspaceId, chunkId, model])` — idempotent re-embedding; changing the model creates new rows rather than clobbering.
- **Index:** HNSW on `vector` (cosine). *Note:* pgvector ANN with a `workspaceId` pre-filter is imperfect at scale; for self-hosted sizes (thousands–hundreds of thousands of vectors) exact filtered search is correct and fast. If outgrown, switch to per-workspace partial indexes or iterative index scans (documented in `AI_RAG_ARCHITECTURE.md`).
- **Trigger:** enqueue `embed` job when (a) a chunk set becomes ready for a workspace holding the paper, and (b) a paper is saved into a workspace.
- **Config:** add nullable `embeddingModel String?` to `LlmConfig` (per-workspace), falling back to a deployment-level `EMBEDDING_MODEL` env.

---

## 5. Research outputs

### 5.1 `ReadingReport` (new)

**Purpose.** A structured reading report — per paper, per project, or standalone.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `projectId` | String? → Project | SetNull |
| `paperId` | String? → Paper | SetNull — a single-paper report |
| `researchAreaId` | String? → ResearchArea | SetNull — where it sits in the tree |
| `authorId` | String → User | |
| `title` | String | |
| `body` | String | Markdown (rendered by existing `markdown-renderer.tsx`) |
| `status` | enum `ReportStatus` | `draft` \| `in_review` \| `published` |
| `createdAt` / `updatedAt` | DateTime | |

- **Constraint:** at least one of (`paperId`, `projectId`) non-null (a report is about something) — `CHECK`.
- **Indexes:** `@@index([workspaceId, status])`, `@@index([projectId])`, `@@index([paperId])`.
- **Access:** view = member; edit/delete = `canEditOwnedContent(role, isAuthor)`.

### 5.2 `Finding` (new — the Knowledge Graph node)

**Purpose.** An atomic, citable research claim. The node of the knowledge graph.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `reportId` | String? → ReadingReport | SetNull — a finding may belong to a report or stand alone |
| `paperId` | String? → Paper | SetNull |
| `researchAreaId` | String? → ResearchArea | SetNull — lets the graph be sliced by tree position |
| `projectId` | String? → Project | SetNull |
| `authorId` | String → User | |
| `statement` | String | the claim, one sentence |
| `detail` | String? | supporting elaboration (Markdown) |
| `status` | enum `FindingStatus` | `draft` \| `published` |
| `provenance` | enum `Provenance` | `human` \| `ai_assisted` — **LLM-derived findings are visibly marked** |
| `confidence` | Float? | 0–1, when `ai_assisted` |
| `createdAt` / `updatedAt` | DateTime | |

- **Indexes:** `@@index([workspaceId, status])`, `@@index([paperId])`, `@@index([researchAreaId])`, `@@index([reportId])`.
- **Access:** view = member; edit/delete = `canEditOwnedContent(role, isAuthor)`.
- Citations attach via `Citation.ownerType='finding'`.

### 5.3 `FindingRelation` (new — the Knowledge Graph edge, first-class)

**Purpose.** A typed, directed relationship between two findings. **First-class rows, not text or JSON** (explicit brief requirement).

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `fromFindingId` | String → Finding | cascade |
| `toFindingId` | String → Finding | cascade |
| `kind` | enum `FindingRelationKind` | `supports` \| `contradicts` \| `extends` \| `related_to` \| `derived_from` |
| `provenance` | enum `Provenance` | `human` \| `llm` |
| `confidence` | Float? | 0–1 when `llm` |
| `createdById` | String? → User | null for automated extraction |
| `createdAt` | DateTime | |

- **Constraints:** `CHECK (fromFindingId <> toFindingId)` (no self-loops).
- **Idempotency / rebuild:** `@@unique([fromFindingId, toFindingId, kind, provenance])` — an LLM rebuild inserts only missing edges (mirrors the digest's seal pattern); a human and an LLM may independently assert the same relation without colliding.
- **Indexes:** `@@index([fromFindingId])`, `@@index([toFindingId])`, `@@index([workspaceId, kind])`.
- **Append-only:** edges are added/removed by explicit action; automated builds never delete human edges.
- **Access:** create = member (human) or worker (llm); delete = author/admin.

> **v2 P5 vision note (PROPOSED, not APPROVED):** this §5.2/§5.3 finding-only graph is the historical blueprint. The v2 vision requires additional node types (`Paper`, `Topic`, `Researcher`, `Note`, `Finding`, `Project`, `Research Task`) and relationship types, with `Paper` participating through the existing `Paper`/`WorkspacePaper` pair (no second Paper entity). The recommended shape is typed canonical entities + a provenance-bearing `KnowledgeRelation` edge table + a read-time graph projection (`(entityType, entityId)` → node), **not** a universal generic `KnowledgeNode` table. See `P0-product-decisions.md` v4 §0V.12, ADR-016 in `ARCHITECTURAL_DECISIONS.md`. Relationship provenance must distinguish `HUMAN` from `AI_SUGGESTED` and human-review `status=proposed|verified`; AI edges never auto-verify. Source/evidence fields, Workspace isolation and D-02 visibility apply to every traversal.

### 5.4 `Discussion` (new — shared research deliberation)

**Purpose.** Threaded discussion on a **finding, report, or task**, and the landing surface for *published* AI answers. Distinct from the existing `Comment`, which remains the paper/annotation thread (see ADR-009 — do not touch the strongest feature).

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `anchorFindingId` | String? → Finding | **exactly one anchor set** (CHECK) |
| `anchorReportId` | String? → ReadingReport | |
| `anchorTaskId` | String? → Task | |
| `authorId` | String → User | |
| `parentId` | String? → Discussion (self) | threading, `onDelete: Cascade` |
| `body` | String | Markdown |
| `pageNumber` / `quotedText` | Int? / String? | when quoting a paper region |
| `createdAt` / `updatedAt` | DateTime | |

- **Constraint:** `CHECK` exactly one of the three anchors non-null (and consistent with `parentId` — a reply inherits its root's anchor, enforced in `core`).
- **Indexes:** `@@index([workspaceId, anchorFindingId])`, `@@index([anchorReportId])`, `@@index([anchorTaskId])`, `@@index([parentId])`.
- **Access:** view = member; create = `canPublishToDiscussion` (any member); edit/delete = `canEditOwnedContent(role, isAuthor)`.
- **Relation to existing `Comment`:** same threading shape and permission semantics; different anchor set. A future consolidation (migrate `Comment` → `Discussion`) is optional and **not** on the critical path.

### 5.5 Existing `Comment` / `Annotation` — preserved

- `Annotation` (text + area highlights, `position` as `ScaledPosition`, `areaImage`) — **unchanged**. It is the rendering primitive citations reuse.
- `Comment` (threaded, optional `annotationId`, composite FK to `WorkspacePaper`) — **unchanged**; continues to own paper & annotation threads.
- Planned hygiene (later phase): move `Annotation.areaImage` base64 PNGs from Postgres to object storage.

---

## 6. Tasks

### 6.1 `Task` (new)

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `projectId` | String? → Project | SetNull |
| `researchAreaId` | String? → ResearchArea | SetNull — task's place in the tree |
| `title` | String | |
| `description` | String? | Markdown |
| `status` | enum `TaskStatus` | `todo` \| `in_progress` \| `blocked` \| `done` |
| `priority` | enum `TaskPriority` | `low` \| `medium` \| `high` \| `urgent` (default `medium`) |
| `dueAt` | DateTime? | deadline |
| `sourcePaperId` | String? → Paper | SetNull — "assign from a paper" |
| `sourceFindingId` | String? → Finding | SetNull — "assign from a finding" |
| `sourceReportId` | String? → ReadingReport | SetNull |
| `createdById` | String → User | |
| `createdAt` / `updatedAt` | DateTime | |

- **Constraint:** at most one `source*` non-null (`CHECK`).
- **Indexes:** `@@index([workspaceId, status])`, `@@index([projectId, status])`, `@@index([researchAreaId])`, `@@index([dueAt])`, `@@index([workspaceId, dueAt])`.
- **Progress rollups** are computed in queries (count by status per project/assignee), not stored — avoids a consistency burden at v1 scale.
- **Access:** view = member; create/edit = member; assign to others = `canAssignTasks` (owner/admin); delete = creator/admin.

### 6.2 `TaskAssignment` (new)

**Purpose.** Many-to-many task↔user with assignment provenance (a task can have several assignees; records who assigned whom).

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `taskId` | String → Task | cascade |
| `assigneeId` | String → User | cascade |
| `assignedById` | String? → User | SetNull |
| `role` | enum `AssignmentRole` | `assignee` \| `reviewer` (default `assignee`) |
| `createdAt` | DateTime | |

- **Unique:** `@@unique([taskId, assigneeId, role])` — idempotent assignment.
- **Indexes:** `@@index([assigneeId])`, `@@index([taskId])`.
- **Notifications** reuse `packages/core/notify.ts`.

---

## 7. AI conversations (three scopes, private by default)

### 7.1 `Conversation` (new)

**Purpose.** One private AI conversation, scoped to paper / project / workspace. Replaces `PaperChatMessage` (which lacks `workspaceId` — risk S5 — and cannot represent project/workspace scope).

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade — **fixes S5** |
| `userId` | String → User | cascade — **private by default**: a conversation belongs to exactly one user |
| `scope` | enum `ConversationScope` | `paper` \| `project` \| `workspace` |
| `paperId` | String? → Paper | SetNull (scope=`paper`) |
| `projectId` | String? → Project | SetNull (scope=`project`) |
| `title` | String? | |
| `createdAt` / `updatedAt` | DateTime | |

- **Constraint:** `CHECK` the non-null FK matches `scope`.
- **Indexes:** `@@index([workspaceId, userId, updatedAt])`, `@@index([paperId, userId])`.
- **Privacy:** there is no "shared conversation." Publishing is an explicit action that creates a `Finding` or a `Discussion` row referencing the source message.

### 7.2 `ConversationMessage` (new)

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `conversationId` | String → Conversation | cascade |
| `role` | enum `MessageRole` | `user` \| `assistant` |
| `content` | String | |
| `model` | String? | |
| `createdAt` | DateTime | |

- **Index:** `@@index([conversationId, createdAt])`.
- Citations attach via `Citation.ownerType='conversation_message'`.

### 7.3 Legacy `PaperChatMessage`

- **Migration:** one-time — group existing rows by `(paperId, userId)` into a `Conversation(scope='paper')`, backfill `workspaceId` from the user's membership (for multi-membership users, prefer the workspace where `WorkspacePaper` exists for the paper; fall back to oldest membership — **flagged for human approval**, see roadmap risks). Then drop `PaperChatMessage`.
- Until the migration runs, a compatibility reader keeps old rows readable.

---

## 8. Entity-relationship overview

```
User ──< Session
  │ ├──< WorkspaceMembership >── Workspace ──< Invitation
  │      │                        │
  │      │                        ├──< Project ──< ProjectMember(future) 
  │      │                        │      └──< WorkspacePaper.projectId (nullable)
  │      │                        ├──< ResearchArea (self-tree via parentId)
  │      │                        │      └──< PaperResearchArea >── WorkspacePaper
  │      │                        ├──< LlmConfig (+embeddingModel)
  │      │                        ├──< ReadingReport ──< Finding ──< FindingRelation >── Finding
  │      │                        │        │                  └──< Citation(owner=finding)
  │      │                        ├──< Discussion (anchor: finding|report|task)
  │      │                        ├──< Task ──< TaskAssignment >── User
  │      │                        ├──< Conversation (scope: paper|project|workspace)
  │      │                        │        └──< ConversationMessage ──< Citation(owner=msg)
  │      │                        └──< AuditLog
  │      │
  │      └──< WorkspacePaper >── Paper (GLOBAL) ──< PaperFile ──< DocumentVersion >── Document
  │               │                                                  │
  │               ├──< Annotation ──< Citation(source=annotation)     ├──< ExtractionJob
  │               ├──< Comment (paper/annotation threads, unchanged)  ├──< DocumentChunk ──< Embedding (per workspace)
  │               └──< ReadingStateRecord                             └── (chunk → citation source)
  │
  └──< Annotation.author / Comment.author / Finding.author / …
```

**Tree projection:** `ResearchArea.parentId` (+ `WorkspacePaper.researchAreaId`, `Task.researchAreaId`).
**Graph projection (historical):** `Finding` nodes + `FindingRelation` edges. **v2 update (PROPOSED):** canonical typed entities projected as `(entityType, entityId)` nodes + provenance-bearing `KnowledgeRelation` edges; activities, personal reading state and task progress are not graph nodes (P0 v4 §0V.12 / ADR-016).
**Shared domain:** `Workspace · Project · Paper · WorkspacePaper · Document/Chunk · ReadingReport · Finding · Annotation · Task`.

---

## 9. Migration strategy (additive only)

| Phase | Migration contents | Backfill / risk |
|---|---|---|
| 1 | `Session`, `AuditLog`; `WorkspacePaper.projectId`; `Project`; `ResearchArea`; `PaperResearchArea` | `projectId` nullable → **zero backfill** |
| 2 | `Document`, `DocumentVersion`, `ExtractionJob`, `DocumentChunk`, `Embedding`; `CREATE EXTENSION vector`; `LlmConfig.embeddingModel` | lazy: `Document`/`Version` created on first extraction; existing `PaperFileExtract` kept as chat fallback |
| 3 | `ReadingReport`, `Finding`, `FindingRelation`, `Citation`, `Discussion` | none (new tables) |
| 4 | `Task`, `TaskAssignment`; `Conversation`, `ConversationMessage` | chat migration (§7.3) — **human-approved edge cases** |
| 5 | `CREATE EXTENSION vector` pre-flight + HNSW index; GIN on `DocumentChunk.searchVector` | verify superuser/extension rights on target DB |

**Rules:** never edit an applied migration; keep `packages/core` Prisma-free; every new predicate gets unit tests; every new route gets a `safeParse` (400 on bad input) and a membership check.
