# Data Model — Collaborative AI Research Workspace

**Status:** Proposed schema extension (design only — no migrations applied)
**Convention:** Every new tenant-scoped entity carries `workspaceId`. All FKs are explicit. Polymorphic anchoring uses nullable FKs + a `CHECK exactly-one` constraint (never free-text ids or JSON). Additive migrations only; applied migrations are never edited.

## P1 Workspace Foundation — implementation amendment (2026-11-22)

> Historical design below is preserved. This amendment records what was actually shipped after the Product Owner approval in `P0-product-decisions.md` §0A.

- **New migration:** `20261122130000_workspace_foundation` — additive, validated from an empty database; `prisma migrate diff` reports no drift. It adds `Workspace.{status, deletedAt, createdById, slug}`, `WorkspaceMembership.status`, `Invitation.{invitedById, revokedAt}`, `WorkspacePaper.blobUrl`, `PaperFile.ownerWorkspaceId`, `PaperFileExtract.ownerWorkspaceId` (composite unique `(ownerWorkspaceId, paperId)` replaces the global `paperId` unique), `PaperChatMessage.workspaceId`, a `PaperAnalysis.workspace → Workspace` FK, and new `AuditEvent` + `MigrationIssue` tables.
- **Composite tenant FKs (D-07):** `PaperFile(ownerWorkspaceId, paperId) → WorkspacePaper(workspaceId, paperId)` and `PaperChatMessage(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)`, both `ON DELETE CASCADE`. These make cross-workspace references fail at the database level, not only in application code.
- **Backfill:** deterministic only — S3 key prefix → sole-workspace install → verified membership+library pair. Rows that cannot be proven are written to `MigrationIssue` with `AMBIGUOUS_*` reasons and never given a blanket default workspace. `MigrationIssue` also flags every legacy `Paper.blobUrl` for the storage migration. NOT NULL/contract tightening is intentionally deferred until those rows are resolved.
- **Audit (D-08):** `AuditEvent` has no foreign keys; `workspaceName`/`actorName` are immutable snapshots, `workspaceId`/`actorId` nullable, metadata sanitized and content-free. No update/delete API. Append-only.
- **Observability v1 (2026-12-03):** additive `AuditEvent` fields `event` (stable catalog id), `outcome` (`AuditOutcome.SUCCESS/FAILURE/DENIED`, default `SUCCESS`), `subsystem`, `requestId`, `traceId`, `errorCode`; indexes for outcome/event/trace/request. New `AuditAction` values cover paper ingestion/removal, topics, research tasks, deliverables and audit viewing. Existing rows are unchanged; append-only triggers remain in force. Operational logs are **not** stored in PostgreSQL — see `CENTRALIZED-LOGGING-AND-OBSERVABILITY.md`.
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
>
> **P2/T2-2 amendment (2026-11-30):** `Project` and `WorkspacePaper.projectId` are now implemented; see §3.2, §3.4 and §3.7. `ProjectMember` remains deferred (ADR-005), and no Phase 3 document entity was added.
>
> **Phase 3 tenancy amendment (2026-11-30):** the `Document`/`DocumentVersion`/`ExtractionJob`/`DocumentChunk` entries above describe the historical global blueprint. The approved Phase 3 target is Workspace-owned document representations (D-22), `ExtractionRun` instead of a second `ExtractionJob` queue (D-28, technical proposal), immutable chunks with `ChunkSet`, and Workspace-scoped embeddings (D-10b approved; vectors in Qdrant per D-37; infrastructure D-38). See the amendment before §1, `QDRANT_ALIGNMENT.md` and `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`.
>
> **Research Library L1a amendment (2026-12-02):** `LibraryResource`, `LibraryResourceTask`, `LibraryResourceProject` and their enums are implemented as a Workspace-owned catalog/access layer over `WorkspacePaper`; `Paper` remains global identity. This is additive to the models above and does not change document tenancy. See §13 and `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md`.

---

## Phase 3 — Document tenancy amendment (decision gate, 2026-11-30)

> **Status: APPROVED target architecture (`D-22`, 2026-11-30, Product Owner); T3-1 tenancy schema implemented (2026-11-30); T3-2 extraction persistence implemented and remediated (2026-12-05); T3-3 chunk persistence implemented (2026-12-06).** Phase 2 is closed. **`Document`, `DocumentVersion`, the `DocumentVersionStatus` enum, the `PaperFile(ownerWorkspaceId, id)` composite unique and composite tenant FKs now exist** with additive migrations and cross-tenant/cross-Paper database tests (`T3-1-IMPLEMENTATION-REPORT.md`). `DocumentVersion` now carries `paperId`, pinned by composite FKs to both the parent `Document` and the referenced `PaperFile`. **T3-2 adds `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `Document.currentVersionId`, `DocumentVersion.activeExtractionRunId`, `DocumentVersion.extractor`, the extraction state machine, terminal snapshot/provenance immutability, new-run retry semantics, a database-enforced BackgroundTask correlation, a READY current-version guard, success completeness and explicit pointer activation** (`T3-2-IMPLEMENTATION-REPORT.md`, `T3-2-REMEDIATION-REPORT.md`). **T3-3 adds `ChunkSet`, `DocumentChunk`, `DocumentVersion.activeChunkSetId`, the chunk-set state machine, immutable chunk snapshots, GIN-indexed `searchVector`, page-preserving chunking and explicit chunk-set activation** (`T3-3-IMPLEMENTATION-REPORT.md`). **The extraction pointer is stored on `DocumentVersion`, not `Document`:** a Document may have many versions, and the active extraction/chunk generation is a property of one immutable version (D-25). `Document.currentVersionId` selects the version; that version's `activeExtractionRunId` selects its extraction and `activeChunkSetId` selects its chunk generation. Citations, embeddings, retrieval, workers and Qdrant remain **unimplemented** (T3-4+). This amendment reconciles the historical blueprint below with approved decision **D-06c** (private extracted text and every derived representation are Workspace-owned) and the 2026-11-30 Product Owner decisions. Full investigation: `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`; approval record: P0 §0D.
>
> **Authoritative tenancy for Phase 3 (approved):**
>
> - `Paper` remains the **global** bibliographic identity (D-06a: metadata dedupe only, never byte access).
> - `WorkspacePaper`, `PaperFile`, `Document`, `DocumentVersion`, extraction runs/results, extracted pages/blocks, chunks, embeddings and citations are **Workspace-owned** and carry `workspaceId`.
> - A `Document` is the Workspace's representation of a `Paper` (1:1 with `WorkspacePaper` in Phase 3). The same global `Paper` may have one `Document` per Workspace, with independent bytes, versions, extraction and vectors.
> - Cross-Workspace sharing means **shared bibliographic identity only**. It never means shared private bytes, shared extracted text, shared chunks or shared embeddings.
> - Every new parent relationship uses a composite tenant FK `(workspaceId, parentId) → Parent(workspaceId, id)`, extending D-07.
>
> **Approved retrieval and citation semantics:**
>
> - **Active retrieval (D-25):** normal retrieval uses only the active `DocumentVersion`, and within it only the active `ExtractionRun` and active `ChunkSet`, selected by explicit pointers — never by "latest `createdAt`". Historical versions are excluded from candidate generation.
> - **Historical citation resolution (D-25):** citations remain pinned to their original immutable source. Historical resolution resolves directly by pinned IDs and must not silently switch to a newer version or extraction. It is a separate behavior from normal retrieval.
> - **Dependency-based retention (D-26):** a historical version is not eligible for cleanup while any recorded dependency exists (citations, reports, findings, tasks, notes and other persisted artifacts). Archiving does not remove a dependency. Replacing the active version or re-extracting does not delete history. No retention duration is invented; permanent deletion, legal erasure, Workspace deletion and dependency-removal mechanics remain future lifecycle-policy decisions.
> - **Re-anchoring (D-32):** stale citations may be re-anchored only through assisted matching with **mandatory user confirmation**. The system never updates a citation automatically; the original citation/source and the re-anchoring history remain preserved.
> - **Embeddings (D-10b, D-37):** persistence is `APPROVED` (Option C). Persist per-Workspace chunk/document-element embedding **metadata** in PostgreSQL; store the derived **vectors** in **Qdrant** (approved direction D-37). Generate query embeddings on demand, retrieve lexical and dense candidates independently, fuse with RRF, enforce Workspace/version/model/dimensions/`configFingerprint` constraints before similarity results are exposed, and fall back to lexical when embeddings are unavailable. Qdrant is a **derived, rebuildable index**; PostgreSQL remains canonical. The historical pgvector store choice (`D-27`) is **superseded in direction**; Qdrant infrastructure/topology is `D-38` (`DECISION REQUIRED`). See `QDRANT_ALIGNMENT.md` and P0 §0E.2.
>
> **What this amends:** the "global" classification of `Document`, `DocumentVersion`, `DocumentChunk` and `ExtractionJob` in §1 and §4.1–4.5 is the **historical blueprint**. It is preserved below for traceability but must not be implemented literally for private uploads. ADR-012's vector-scoping principle is retained; its "chunks remain global" clause is superseded in scope by ADR-022 (approved). `ExtractionJob` as a second queue is replaced by the existing `BackgroundTask` plus a domain `ExtractionRun` (ADR-025, proposed technical).
>
> **Technical proposals / deferred:** `D-23` is an approved technical standard; `D-24`, `D-28`, `D-29` and `D-31` remain technical proposals; `D-27` is `SUPERSEDED IN DIRECTION` by D-37 (never approved/implemented); `D-21` and `D-30` remain `DEFERRED`; `D-38` (Qdrant infrastructure) is `DECISION REQUIRED`. No `Embedding` vector column, Qdrant collection/index or embedding persistence (T3-5/T3-5a) is authorized until D-38 is finalized. See the report's §11 decision matrix, P0 §0D/§0E and `QDRANT_ALIGNMENT.md`.

---

## 1. Tenancy and access-control conventions

> **Phase 3 amendment (2026-11-30, D-22 approved):** item 1 below is the historical blueprint. For Phase 3, `Document`, `DocumentVersion`, extraction entities, `DocumentChunk` and derived representations are **Workspace-owned**, per D-06c, approved D-22 and `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §4. `Paper` alone remains global. The remaining conventions (derived access, vector isolation, composite tenant FKs, 404-not-403, RBAC predicates) still apply.

1. **Global vs. tenant-scoped (historical blueprint — superseded for Phase 3 document entities).** `Paper`, `Document`, `DocumentVersion`, `DocumentChunk`, `ExtractionJob` (extract/chunk types) are **global** — content-addressed and shared across workspaces, exactly like the existing `Paper`/`PaperFile`. Everything else carries `workspaceId`.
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
  canManageProjects(role)          → owner | admin          [implemented P2/T2-2]
  canViewProjects(role)            → any active member      [implemented P2/T2-2]
  canFilePaperToProject(role)      → any active member      [implemented P2/T2-2]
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

> **Phase 3 amendment (2026-11-30; D-23/D-32 approved):** the coordinate semantics are specified in `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §8 (1-based physical page; Unicode code-point offsets over the pinned `ExtractedPage` snapshot; bbox in PDF points, top-left origin, unrotated page, with stored rotation; multi-region `bboxes`). The citation is pinned to `workspaceId + documentVersionId + extractionRunId + chunkId` and must never silently re-resolve to a newer extraction. `D-23` is an approved technical standard. `D-32` requires assisted re-anchoring with mandatory user confirmation; the original citation/source and re-anchoring history must be preserved.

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

### 3.2 `Project` (implemented P2/T2-2, 2026-11-30)

**Purpose.** A collaboration container — groups papers that belong to one research effort (a grant, a paper draft, a study). **Flat in v1** (no `parentId`); the hierarchy is `Topic` (the implemented `ResearchArea`; see ADR-004/R-05 — one tree keeps the mental model clean; Project nesting can be added later without touching the hierarchy).

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade; required |
| `name` | String | 1–1,000 characters (service-validated) |
| `description` | String? | at most 2,000 characters |
| `archived` | Boolean @default(false) | archived projects hide from default pickers, keep data; readable/retrievable for authorized active members (D-20, approved 2026-11-30) |
| `sortOrder` | Int @default(0) | manual ordering (the documented `order` field, named `sortOrder` to match `Topic`) |
| `createdById` | String? → User | SetNull |
| `createdAt` / `updatedAt` | DateTime | |

- **Indexes:** `@@unique([workspaceId, id])` (composite-FK target), `@@index([workspaceId, archived, sortOrder])`.
- **Relations:** `workspacePapers WorkspacePaper[]`. Reports/findings/tasks do not yet carry a project FK; adding one is future work and must not be inferred from the historical sketches in §5/§6.
- **Access:** view = ACTIVE workspace member; manage (`canManageProjects`) = owner/admin. Filing/unfiling a paper is ordinary library curation, matching `canAssociatePaperTopic` (any ACTIVE member). No `ProjectMember` exists (ADR-005); project access is workspace membership.
- **Deletion:** archive is the normal soft-retirement action and retains every filing. Hard delete is allowed only for an empty project; `WorkspacePaper`'s composite FK is `RESTRICT`, so a project containing papers cannot be deleted silently.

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

- FK is **composite-tenancy-safe:** `(workspaceId, projectId) → Project(workspaceId, id)` (requires `Project @@unique([workspaceId, id])`, an extra index that guarantees the project belongs to the same workspace). The FK is `ON DELETE RESTRICT`; null `projectId` is exempt from the FK (PostgreSQL `MATCH SIMPLE`), which is exactly the library-root case.
- New indexes: `@@index([workspaceId, projectId])`.
- **Implemented P2/T2-2 (2026-11-30):** existing rows keep `projectId = NULL` with no backfill; a paper belongs to at most one project in a workspace (`WorkspacePaper` remains unique on `(workspaceId, paperId)`); filing another project reassigns it.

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

### 3.7 P2/T2-2 implementation amendment — Project model, filing and authorization (2026-11-30)

> This amendment records what shipped. It does not implement any Phase 3 document entity and did not activate D-10b at T2-2 time. **Later amendment (2026-11-30):** the Product Owner approved D-10b (Option C) and D-22; see the Phase 3 amendment above and P0 §0D. No Phase 3 implementation existed when this T2-2 note was written.

**Schema and migration.** One additive migration (`20261130120000_t2_2_projects`) creates `Project`, adds nullable `WorkspacePaper.projectId`, the composite FK and the two indexes above. No applied migration was edited. Existing `WorkspacePaper` rows were verified to survive at `projectId = NULL` on a database migrated from the pre-T2-2 state.

**Filing semantics.**

- A `WorkspacePaper` has zero or one project (`projectId` null = library root). Re-filing replaces the previous project; unfiling writes null.
- Only a `visible` `WorkspacePaper` in the authoritative route workspace can be filed. A foreign/missing paper is `404 PAPER_NOT_FOUND`.
- The project must belong to the same workspace. A foreign/missing project is `404 PROJECT_NOT_FOUND` (never an existence oracle).
- Filing into an archived project is rejected with `409 PROJECT_ARCHIVED`; unfiling is always allowed.
- Any ACTIVE member may file/unfile. This reuses the P2 paper-curation rule (`canAssociatePaperTopic`), not the OWNER/ADMIN structure rule.

**Authorization.**

- Every `/api/w/[workspaceId]/projects…` route resolves the workspace from the route and requires an ACTIVE membership; a former/disabled member gets the existing `404` workspace response.
- Read (`GET`) = `canViewProjects` (any ACTIVE member). Create/rename/archive/restore/reorder/delete = `canManageProjects` (owner/admin).
- Cross-workspace project ids are rejected by the service's workspace-qualified lookup and, structurally, by the composite FK.
- A project never grants paper access: project retrieval reads only visible `WorkspacePaper` rows in the same workspace and does not consult or broaden `canAccessPaper` channels.

**Deletion/retention.**

- Archive is soft and retains all filings; archived projects are hidden from default list/picker queries but remain readable by active members.
- Hard delete is restricted to empty projects. A non-empty project returns `409 PROJECT_NOT_EMPTY`; `WorkspacePaper.workspaceId_projectId_fkey` is `RESTRICT` so a concurrent filing cannot be silently unfiled.
- Deleting a workspace still cascades its projects and papers through the existing workspace FK.

**APIs/UI.**

- `GET/POST /api/w/[workspaceId]/projects`; `GET/PATCH/DELETE /api/w/[workspaceId]/projects/[projectId]`; `GET/PATCH /api/w/[workspaceId]/papers/[paperId]/project`.
- `/projects` management page, paper-page project picker, and a `?project=` library filter with a row badge. Messages are localized in English and Chinese.

**Retrieval.**

- `scope=project` requires `scopeId`; it resolves a workspace-owned project, then queries only visible `WorkspacePaper` rows with that `projectId`. Missing/foreign ids return `404 PROJECT_NOT_FOUND`, never a workspace fallback.
- An empty project returns a deterministic empty result. Archived projects remain readable (direct id) for active members.
- The existing T4-1 bounds are preserved (25 newest project papers, 20 chunks/paper, 400 candidates, 24 dense candidates). Project scope does not implement page-aware chunks/embeddings and does not complete hybrid dense retrieval.

**Unresolved decisions (not silently assumed).**

- **Archived-project retrieval:** **RESOLVED (OPEN-6, D-20, 2026-11-30).** The Product Owner approved Option A: archived Projects remain readable and eligible for authorized retrieval, are hidden from active pickers, reject new filings, preserve records and historical links, and remain subject to normal Workspace membership and Paper visibility authorization. Archive means completion of active project work, not removal from searchable research knowledge. The implementation already matched; no runtime change was needed. See `PHASE-2-CLOSURE-AUDIT.md` §5.5.
- **Filing role:** the documents define project *management* as owner/admin but do not separately define filing; this implementation follows the existing paper-topic curation rule (any active member).
- **Project name uniqueness:** no authoritative constraint exists, so duplicate names are allowed within a workspace; ordering is deterministic by `sortOrder`, name, then id.
- **ResearchArea/PaperResearchArea naming:** **RESOLVED (OPEN-7).** R-05 explicitly approves `Topic` as the authoritative knowledge organization substrate and forbids a parallel hierarchy; the implementation remains `Topic`/`WorkspacePaperTopic`, and the roadmap/plan wording was corrected by `PHASE-2-CLOSURE-AUDIT.md`. No schema rename was performed.
- **Derived Research Projects / Research Lineage:** registered for future design only (P0 `D-21`, ADR-021, `FUTURE-RESEARCH-LINEAGE.md`). No lineage schema, `DERIVED_FROM` relation, cloning, finding versioning or cross-Workspace reference is implemented or authorized.

---

## 4. Document intelligence entities

> **Phase 3 amendment (2026-11-30, D-22 approved; T3-2 implemented 2026-12-05):** the tenancy labels in §4.1–4.3 (`global`) and the "chunks remain global" assumption in §4.4 are the historical blueprint. The approved target is **Workspace-owned** `Document`, `DocumentVersion`, extraction runs/pages/blocks, `ChunkSet`, `DocumentChunk` and `Citation`, with `Embedding` Workspace-owned as §4.5 already states. **T3-2 now implements the extraction runs/pages/blocks slice; `Document.currentVersionId` and `DocumentVersion.activeExtractionRunId` are explicit pointers.** `ChunkSet`/`DocumentChunk`, citations, embeddings and retrieval remain later tasks. See §4.2A, the amendment above and `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §4–§6. The field lists below remain useful as design detail, but no `Document` may be shared across Workspaces for private uploads.

### 4.1 `Document` (**implemented in T3-1** — **Workspace-owned**; historical heading said global)

**Purpose.** The Workspace's logical document representation of one `Paper`. In Phase 3 it is 1:1 with a `WorkspacePaper`; the same global `Paper` may have one `Document` per Workspace, each with its own bytes and extraction lifecycle. Historical blueprint: global and content-shared, mirroring `Paper` — **not** implementable for private uploads under D-06c.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | **Phase 3 tenant owner**; cascade |
| `paperId` | String | global `Paper` id; the composite FK to `WorkspacePaper(workspaceId, paperId)` enforces that the same Workspace has the Paper |
| `currentVersionId` | String? → DocumentVersion | **Implemented in T3-2.** Explicit active-version pointer; nullable until a READY version is activated. Composite FK `(workspaceId, id, currentVersionId) → DocumentVersion(workspaceId, documentId, id)` proves same Workspace and same Document. Never inferred from `createdAt`/version number. |
| `createdAt` / `updatedAt` | DateTime | |

- **Unique:** `@@unique([workspaceId, paperId])` — one document representation per Paper per Workspace in Phase 3; `@@unique([workspaceId, id, paperId])` is the T3-1 follow-up composite target carrying Paper identity into `DocumentVersion`.
- **Composite tenant FK:** `(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)`; cascade.
- **Access:** active membership + `canAccessPaper(workspaceId, paperId)`.
- **T3-1 implementation:** `id`, `workspaceId`, `paperId`, timestamps, the workspace FK, the composite `WorkspacePaper` FK and the unique indexes exist. T3-2 adds `currentVersionId` and its same-Workspace/same-Document composite FK plus a READY-status trigger.
- **Historical blueprint:** `paperId @unique`, no `workspaceId`, global — superseded by D-06c/D-22. The same global `Paper` may now have one `Document` per Workspace.

### 4.2 `DocumentVersion` (**implemented in T3-1** — **Workspace-owned**; historical heading said global)

> **Phase 3 amendment:** a version belongs to a Workspace `Document` and references that Workspace's `PaperFile`. It is not shared across Workspaces. `paperFileId` is required.
>
> **T3-1 follow-up invariant:** a version must reference a `PaperFile` belonging to the **same Workspace and the same Paper** as its parent `Document`. The database enforces this through `DocumentVersion.paperId` plus two composite FKs: `(workspaceId, documentId, paperId) → Document(workspaceId, id, paperId)` and `(workspaceId, paperId, paperFileId) → PaperFile(ownerWorkspaceId, paperId, id)`. `paperId` is intentionally redundant with `Document.paperId`; both FKs pin it so it cannot drift.

**Purpose.** A specific revision of the document's bytes + its extraction lifecycle. Enables **reprocessing and version management** (re-upload, improved Docling output, new chunking) without destroying prior results.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | **Phase 3 tenant owner**; cascade |
| `documentId` | String → Document | composite with `workspaceId` and `paperId` |
| `paperId` | String → Document / PaperFile | T3-1 follow-up; redundant with `Document.paperId`, required by both Paper-identity composite FKs |
| `version` | Int | 1-based, monotonic per document; `@@unique([documentId, version])` |
| `paperFileId` | String → PaperFile | **required**; Workspace-owned bytes from the same Paper; composite with `workspaceId` and `paperId` |
| `sha256` | String | content hash (denormalized from `PaperFile` for cheap dedup checks) |
| `pageCount` | Int? | |
| `status` | enum `DocumentVersionStatus` | `PENDING` \| `PROCESSING` \| `READY` \| `FAILED` — version lifecycle, distinct from `PaperFile.status` |
| `activeExtractionRunId` | String? → ExtractionRun | **Implemented in T3-2.** Explicit active-extraction pointer; nullable until a SUCCEEDED run is explicitly activated. Composite FK `(workspaceId, id, activeExtractionRunId) → ExtractionRun(workspaceId, documentVersionId, id)` proves same Workspace **and** same version. A database trigger rejects a non-SUCCEEDED target. |
| `activeChunkSetId` | String? → ChunkSet | **Implemented in T3-3.** Explicit active-chunk-set pointer; nullable until a READY generation is explicitly activated. Composite FK `(workspaceId, id, activeChunkSetId) → ChunkSet(workspaceId, documentVersionId, id)` proves same Workspace **and** same version. A database trigger requires the target to be READY and built from the currently active `ExtractionRun`. |
| `extractor` | String? | **Implemented in T3-2.** Denormalized active engine label for display (e.g. `unpdf@1.6.2`); set by activation, never used for selection. |
| `createdAt` / `updatedAt` | DateTime | |

- **Composite tenant + Paper FKs:** `(workspaceId, documentId, paperId) → Document(workspaceId, id, paperId)`; `(workspaceId, paperId, paperFileId) → PaperFile(ownerWorkspaceId, paperId, id)`.
- **T3-1 implementation:** `id`, `workspaceId`, `documentId`, `paperId`, `version`, `paperFileId`, `sha256`, `pageCount`, `status`, timestamps, the composite foreign keys, unique constraints and the positive-version CHECK exist. **T3-2 adds `activeExtractionRunId`, `extractor`, the same-version composite pointer FK, the SUCCEEDED-status activation trigger and the `(workspaceId, documentId, id)` composite target. T3-3 adds `activeChunkSetId`, its same-version composite pointer FK, the READY+active-run activation trigger and the `(workspaceId, documentVersionId, id)` ChunkSet target.**
- **Indexes:** `@@unique([documentId, version])`, `@@unique([workspaceId, id])`, `@@index([documentId, status])`, `@@index([workspaceId, documentId])`, `@@index([workspaceId, paperFileId])`.
- **Historical blueprint:** `paperFileId String? @unique`, no `workspaceId`, status as the extraction truth. Superseded by D-22/D-24.
- **Why link to `PaperFile` instead of replacing it:** `PaperFile` is wired into `pdf-snapshot`, `storage`, and the upload path (all working, tested). Wrapping it with a version layer is additive and zero-risk; renaming it would be a high-touch migration of the strongest feature (ADR-008).

### 4.2A `ExtractionRun`, `ExtractedPage`, `ExtractionBlock` (**implemented in T3-2** — Workspace-owned)

> **Status: implemented 2026-12-05.** Additive migration `20261205120000_t3_2_extraction_persistence`; real-PostgreSQL tests in `packages/db/tests/extraction-persistence.db.test.ts`; report: `T3-2-IMPLEMENTATION-REPORT.md`. This subsection is authoritative for T3-2 fields. T3-3/T3-4 consume the same rows; they do not create a parallel extraction model.

#### `ExtractionRun`

One domain extraction attempt and its provenance. The executable queue is the existing `BackgroundTask`; this table does **not** claim, lease or retry work.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | Stable run identity. |
| `workspaceId` | String → Workspace | Tenant owner; cascade. |
| `documentVersionId` | String → DocumentVersion | Composite tenant FK `(workspaceId, documentVersionId) → DocumentVersion(workspaceId, id)`; cascade. |
| `kind` | String @default("extract") | Domain step label reserved for T3-4. |
| `status` | enum `ExtractionRunStatus` | `QUEUED` \| `RUNNING` \| `SUCCEEDED` \| `FAILED`; database trigger requires a new row to start `QUEUED` and enforces the transition map. |
| `backgroundTaskId` | String? | Optional correlation to the existing queue row; database-enforced composite FK `(workspaceId, backgroundTaskId) → BackgroundTask(workspaceId, id)` (NULL is allowed). |
| `idempotencyKey` | String? | Optional domain idempotency key; `@@unique([workspaceId, idempotencyKey])`. |
| `engine` / `engineVersion` | String? | Provenance (e.g. `unpdf` / `1.6.2`). |
| `configHash` | String? | Hash of engine/config options, never document content. |
| `error` | String? | Sanitized, bounded diagnostic; never extracted text or credentials. |
| `startedAt` / `finishedAt` | DateTime? | Domain timing. |
| `createdAt` / `updatedAt` | DateTime | |

- **Indexes:** `(workspaceId, documentVersionId, status)`, `(workspaceId, documentVersionId, createdAt)`, `(workspaceId, backgroundTaskId)`.
- **Composite targets:** `(workspaceId, id)` for children and `(workspaceId, documentVersionId, id)` for the active pointer.
- **Lifecycle:** only `QUEUED → RUNNING`, `QUEUED → FAILED`, `RUNNING → SUCCEEDED`, `RUNNING → FAILED` are allowed. `SUCCEEDED` and `FAILED` are terminal. A retry creates a **new** `ExtractionRun`; a failed run is never returned to `RUNNING`. Creation is never activation. A `SUCCEEDED` run requires at least one `ExtractedPage`.
- **Immutability:** identity/provenance fields are immutable from creation; `startedAt` is write-once (only `QUEUED → RUNNING` may initialize it; terminal transitions preserve it; pre-execution `QUEUED → FAILED` keeps it NULL). Terminal states freeze status, error and timestamps. Direct deletion of a completed run is rejected unless an approved retention operation is added; Document/Workspace lifecycle cascades remain possible.

#### `ExtractedPage`

Immutable page snapshot of one run.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | Tenant owner; cascade. |
| `extractionRunId` | String → ExtractionRun | Composite tenant FK; cascade. |
| `pageNumber` | Int | 1-based physical page; `CHECK > 0`; unique per run. |
| `widthPt` / `heightPt` | Float | PDF points; `CHECK > 0`. |
| `rotation` | Int @default(0) | `0|90|180|270` CHECK. |
| `text` | String | Verbatim snapshot; write-once trigger. |
| `textSha256` | String | Drift detector; write-once trigger. |
| `pageLabel` | String? | Display only; never used for resolution. |
| `createdAt` | DateTime | |

- **Uniques:** `(workspaceId, id)`, `(workspaceId, extractionRunId, id)`, `(workspaceId, extractionRunId, pageNumber)`.
- **Immutability:** text, geometry, rotation, identity and `textSha256` cannot be updated. `pageLabel` is display-only and may be corrected only while the parent run is `RUNNING`. After the run becomes `SUCCEEDED` or `FAILED`, INSERT/UPDATE/DELETE are rejected by a database trigger; the parent run row is locked so page writes serialize with the success transition. Cascade deletion from an explicitly deleted Document/Workspace remains possible.

#### `ExtractionBlock`

Immutable structural unit consumed by T3-3 chunking.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | Tenant owner; cascade. |
| `extractionRunId` | String → ExtractionRun | Composite tenant FK; cascade. |
| `pageId` | String → ExtractedPage | Composite FK `(workspaceId, extractionRunId, pageId) → ExtractedPage(workspaceId, extractionRunId, id)`; cascade. |
| `ord` | Int | Deterministic order within the run; `CHECK >= 0`; unique per run. |
| `kind` | enum `BlockKind` | `PARAGRAPH` \| `HEADING` \| `TABLE` \| `FIGURE` \| `LIST` \| `CODE`. |
| `text` | String | Write-once. |
| `bbox` | Json? | Page-relative rect in PDF points (top-left origin, unrotated page). |
| `sectionPath` | String? | Display breadcrumb. |
| `charStart` / `charEnd` | Int? | Unicode code-point offsets in the pinned page snapshot; range CHECK. |
| `tableMeta` | Json? | Optional table metadata. |
| `createdAt` | DateTime | |

- **Uniques:** `(workspaceId, id)`, `(workspaceId, extractionRunId, ord)`.
- **Index:** `(workspaceId, extractionRunId, pageId, ord)`.
- **Immutability:** all content/identity fields are write-once. INSERT/UPDATE/DELETE is permitted only while the parent run is `RUNNING`; completed/failed snapshots are immutable. Deletion is permitted only through an explicit parent Document/Workspace lifecycle cascade until an approved retention operation is implemented.

#### Active extraction resolution

`Document.currentVersionId` → `DocumentVersion.activeExtractionRunId` → `ExtractionRun`. Both pointers are nullable and explicit. There is **no** `MAX(createdAt)`, latest-insert or version-number selection of the active extraction. Activation is a separate transaction that locks the version and run rows and atomically updates the pointer; concurrent activations serialize to one consistent pointer. The previous pointer remains valid while a new run is queued/running/failed.

**Current-version invariant (T3-2 remediation):** if `Document.currentVersionId` is non-NULL, the referenced version must remain `READY`. The pointer write locks the version row; a `DocumentVersion` status update cannot move a currently referenced version out of `READY`.

**Retry semantics (T3-2 remediation):** a retry creates a new `ExtractionRun` (new identity, new provenance, `QUEUED`); the failed run remains terminal with its pages/blocks and sanitized error intact. There is no `FAILED → RUNNING` transition.

### 4.3 `ExtractionJob` (historical blueprint — **not the recommended Phase 3 queue**)

> **Phase 3 amendment:** do **not** add a second queue. Reuse the existing `BackgroundTask` (claim/lease/retry/idempotency) and add a Workspace-owned `ExtractionRun` domain record for provenance and result identity (`D-28`/ADR-025). The `ExtractionJob` field list below is preserved as historical design input; its `workspaceId` rule ("only set for embed") is obsolete because every Phase 3 extraction entity is Workspace-owned.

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

### 4.4 `ChunkSet` and `DocumentChunk` (**implemented in T3-3** — **Workspace-owned**; historical heading said global)

> **Status: implemented 2026-12-06.** Additive migration `20261206120000_t3_3_chunk_persistence`; real-PostgreSQL tests in `packages/db/tests/chunk-persistence.db.test.ts`; pure-chunker unit tests in `packages/core/tests/chunking.test.ts`; report: `T3-3-IMPLEMENTATION-REPORT.md`. Chunks belong to a Workspace-owned `ChunkSet` and are immutable once written. `DocumentChunk.id` is the canonical citation identity; a deterministic `chunkKey` is only a reproducibility/idempotency helper. Cross-Workspace chunk sharing is prohibited. See `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §6.

#### `ChunkSet`

One immutable chunking generation for a `DocumentVersion`. It is built only from a `SUCCEEDED` `ExtractionRun` of the same Workspace and version.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | Generation identity. |
| `workspaceId` | String → Workspace | Tenant owner; cascade. |
| `documentVersionId` | String → DocumentVersion | Composite tenant FK `(workspaceId, documentVersionId) → DocumentVersion(workspaceId, id)`; cascade. |
| `extractionRunId` | String → ExtractionRun | Composite FK `(workspaceId, documentVersionId, extractionRunId) → ExtractionRun(workspaceId, documentVersionId, id)`; the source run must be `SUCCEEDED`. |
| `chunkerVersion` | String | Algorithm version, e.g. `t3-3.3`; any output-affecting change must bump it. |
| `configHash` | String | Hash of the numeric chunking budget; never document content. |
| `status` | enum `ChunkSetStatus` | `BUILDING` \| `READY` \| `FAILED`; a new row must start `BUILDING`. |
| `error` | String? | Sanitized, bounded failure diagnostic; never chunk/page text or credentials. |
| `finishedAt` | DateTime? | Set on `READY`/`FAILED`. |
| `createdAt` / `updatedAt` | DateTime | `updatedAt` is frozen once the set reaches a terminal state. |

- **Uniques:** `(workspaceId, id)`, `(workspaceId, documentVersionId, id)` (active-pointer target), `(workspaceId, id, documentVersionId, extractionRunId)` (chunk consistency target).
- **Lifecycle:** only `BUILDING → READY` and `BUILDING → FAILED` are allowed. Terminal generations are fully immutable. `READY` requires at least one `DocumentChunk`. Direct deletion of a completed set is rejected unless it is a parent lifecycle cascade; old generations are retained (D-26).
- **Activation:** `DocumentVersion.activeChunkSetId` is the only selection mechanism. It must point at a `READY` set of the same Workspace/version built from the currently active `ExtractionRun`. Never inferred from `createdAt`, `ord` or insertion order.

#### `DocumentChunk`

**Purpose.** A page- and region-aware span of extracted text — the unit of retrieval and the anchor of every citation. It is immutable once written.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | **canonical citation identity**; immutable |
| `workspaceId` | String → Workspace | **Phase 3 tenant owner**; cascade |
| `chunkSetId` | String → ChunkSet | composite with `workspaceId`, `documentVersionId`, `extractionRunId` |
| `documentVersionId` | String → DocumentVersion | composite with `workspaceId`; pinned to the chunk set |
| `extractionRunId` | String → ExtractionRun | provenance of the successful run that made it; pinned to the chunk set |
| `pageId` | String → ExtractedPage | composite FK `(workspaceId, extractionRunId, pageId, pageNumber) → ExtractedPage(workspaceId, extractionRunId, id, pageNumber)`; start page |
| `ord` | Int | deterministic order within the set; `@@unique([workspaceId, chunkSetId, ord])` |
| `text` | String | the chunk body; write-once |
| `blockKind` | enum `BlockKind` | `PARAGRAPH` \| `HEADING` \| `TABLE` \| `FIGURE` \| `LIST` \| `CODE` |
| `pageNumber` | Int | **start page** (1-based) — pinned to the referenced page row by the composite FK |
| `endPage` | Int | page where the chunk ends; `CHECK endPage = pageNumber` in T3-3 because blocks are single-page |
| `sectionPath` | String? | heading breadcrumb, e.g. `3 Related Work > 3.1 …` |
| `bbox` | Json? | page-relative `{x,y,w,h}` in PDF points for `pageNumber` |
| `charStart` / `charEnd` | Int? | **Unicode code-point** offsets within the pinned page snapshot. `null` when the chunk is non-contiguous synthetic text: an oversized-table piece with a repeated header, a chunk spanning source blocks whose gap is not exactly the generated separator, or any chunk whose text cannot be proven to be an exact source slice |
| `tokenCount` | Int | deterministic token-budget estimate; `CHECK > 0` |
| `chunkKey` | String | deterministic reproducibility helper; **not** the citation identity; `@@unique([workspaceId, chunkSetId, chunkKey])` |
| `searchVector` | tsvector | derived from `text` by trigger with the `'simple'` configuration; GIN index — lexical half reserved for T3-7 |
| `createdAt` | DateTime | |

- **Composite FK to `ChunkSet`:** `(workspaceId, chunkSetId, documentVersionId, extractionRunId) → ChunkSet(workspaceId, id, documentVersionId, extractionRunId)`. This single FK proves the chunk's set, version and run all agree.
- **Indexes:** GIN on `searchVector`; `(workspaceId, documentVersionId)`; `(workspaceId, chunkSetId, pageNumber)`.
- **Immutability:** INSERT/DELETE only while the parent `ChunkSet` is `BUILDING`; the parent row is locked `FOR UPDATE`, so a write and the `BUILDING → READY` transition serialize. UPDATE is rejected unconditionally. Completed snapshots are immutable.
- **Chunking rules (see `DOCUMENT_INTELLIGENCE.md` / `packages/core/src/chunking.ts`):** page-preserving (a chunk never crosses a page in T3-3), ~512 tokens target with ~64 overlap, tables kept atomic or split by row with header repetition, headings attach to following content without invalidating an atomic table boundary, `sectionPath`/bbox/code-point offsets carried through.
- **Access:** active membership → `WorkspacePaper`/`Document`; never query by `chunkId` alone.
- **Historical blueprint:** global row, `extractionJobId`, offsets called "within its source block". The Phase 3 amendment makes the row Workspace-owned, immutable, code-point offset based, and anchored to `ChunkSet`/`ExtractionRun`.

### 4.5 `Embedding` (new — **workspace-scoped**)

> **Phase 3 amendment (2026-11-30; D-10b approved — Option C; D-37 Qdrant direction):** persistence is approved at the product/retrieval-architecture level. Store `model`, `dimensions` and `configFingerprint` on every PostgreSQL metadata row, enforce all three plus `workspaceId` and the active `chunkSetId`/document-version scope **before** similarity results are exposed, and never compare vectors from incompatible models. Generate lexical and dense candidates independently and fuse with RRF; degrade to lexical when embeddings are unavailable. **PostgreSQL is canonical; Qdrant stores the derived vectors and indexes.** The historical pgvector store choice (`D-27`/ADR-010) is **superseded in direction** and must not be implemented. Qdrant deployment/collection/payload/sync/re-index/backup/ops is `D-38` (`DECISION REQUIRED`) and must be finalized before T3-5/T3-5a. The implementation uses the existing `EmbeddingConfig`, not `LlmConfig.embeddingModel`/env (that part of the text below is stale). See `QDRANT_ALIGNMENT.md`, `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §7 and P0 §0D.3/§0E.2.

**Purpose.** The dense half of hybrid search. PostgreSQL holds canonical embedding **metadata** (ownership, element/chunk identity, model, dimensions, fingerprint); Qdrant holds the derived **vectors** and indexes. Scoped per workspace so retrieval is tenant-filtered before results are exposed and each workspace can use its own embedding model.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade — **tenant filter** |
| `chunkId` | String → DocumentChunk | composite with `workspaceId`; element/chunk identity remains canonical in PostgreSQL |
| `model` | String | embedding model identifier |
| `dimensions` | Int | vector width |
| `configFingerprint` | String | `sha256(provider | baseUrl | model | dimensions)` |
| `vector` | Unsupported("vector") | **Historical pgvector column — not the selected target. Do not create it.** Vectors are stored in Qdrant. |
| `createdAt` | DateTime | |

- **Unique:** `@@unique([workspaceId, chunkId, model, dimensions, configFingerprint])` — idempotent re-embedding; changing the model creates new metadata rows rather than clobbering.
- **Filter before similarity:** `workspaceId`, active `chunkSetId`/document-version scope, `configFingerprint`, `model`, `dimensions`. Never mix vectors from different models/dimensions. Qdrant payload filters or a pre-resolved allowed-ID set are required; exact mechanism is `D-38`.
- **Qdrant reference (PROPOSED; `D-38`):** the metadata row will need a stable Qdrant collection/point reference so the derived vector can be rebuilt and reconciled. Exact fields, collection topology (named vectors vs separate collections), payload schema and indexing strategy are **not decided**.
- **Index:** Qdrant owns the dense index. Do not create a pgvector/HNSW index. Index type, collection layout, rebuild/re-index and backup/recovery are `D-38`.
- **Trigger:** enqueue `document.embed` (via `BackgroundTask`) when a chunk set becomes ready for a Workspace holding the paper, and when a paper is saved into a new Workspace.
- **Config:** use the existing per-Workspace `EmbeddingConfig` (encrypted, destination-bound). The historical `LlmConfig.embeddingModel`/deployment-env fallback is stale and not implemented.
- **Approval gate:** `D-10b` is **approved** (2026-11-30, Option C); Qdrant is the approved **direction** (`D-37`). No `Embedding` vector column, Qdrant collection/index, embedding persistence (T3-5) or Qdrant integration (T3-5a) may be created until `D-38` is finalized by engineering/ops and infrastructure readiness is confirmed.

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
  │               ├──< Annotation ──< Citation(source=annotation)     ├──< ExtractionRun ──< ExtractedPage / ExtractionBlock
  │               ├──< Comment (paper/annotation threads, unchanged)  ├──< ChunkSet ──< DocumentChunk ──< Embedding (per workspace)
  │               └──< ReadingStateRecord                             └── active pointers: currentVersionId / activeExtractionRunId / activeChunkSetId
  │
  └──< Annotation.author / Comment.author / Finding.author / …
```

**Tree projection:** `ResearchArea.parentId` (+ `WorkspacePaper.researchAreaId`, `Task.researchAreaId`).
**Graph projection (historical):** `Finding` nodes + `FindingRelation` edges. **v2 update (PROPOSED):** canonical typed entities projected as `(entityType, entityId)` nodes + provenance-bearing `KnowledgeRelation` edges; activities, personal reading state and task progress are not graph nodes (P0 v4 §0V.12 / ADR-016).
**Document hierarchy (2026-11-30, PROPOSED schema):** `DocumentElement` parent/child + `DocumentElementRelation` typed intra-document edges, scoped to one Workspace-owned document/version. This is **separate** from the cross-paper graph and must not be merged with it (§12, ADR-037).
**Agent runtime (2026-11-30, PROPOSED schema):** `AgentIdentity` (User-owned), `AgentSession`, `AgentMemory` (`USER` or `WORKSPACE` scope), `AgentSkill` (private User-owned). See §12.
**Shared domain:** `Workspace · Project · Paper · WorkspacePaper · Document/Element/Chunk · ReadingReport · Finding · Annotation · Task`.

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

> **2026-11-30 note:** this table is the historical Phase 1–5 target and does **not** assign migration numbers to the proposed document-hierarchy or Agent Runtime entities in §12. `CREATE EXTENSION vector` and the pgvector/HNSW row are historical; Qdrant is the intended vector store (`D-37`), with topology/retirement in `D-38`. No migration in this task.

---

## 10. P4 implementation amendment (2026-11-29)

> **Delivery status (committed C6, 2026-12-02):** P4 overall is **`CLOSED WITH DOCUMENTED GATE`**. P4-T01–T05, T07 and T08 are **DONE**; P4-T09 closure is complete; **P4-T06 is `DECISION-GATED / NOT STARTED`** (D-05b reviewer/approval/multi-assignee policy). This amendment documents the implemented data structures only; it does not imply that T06 or its review/approval workflow exists. See `P4-CLOSURE-REPORT.md`.

The target `Task`/`TaskAssignment` sketch in §6 is historical and assumes `Project`/`ResearchArea`, which were not implemented. The actual P4 human-task domain is:

### 10.1 `ResearchTask` (P4-T01)

Workspace-scoped aggregate root. Fields: `id`, `workspaceId`, `title`, `description`, `status` (`TODO|IN_PROGRESS|BLOCKED|DONE|CANCELLED`), `priority` (`LOW|MEDIUM|HIGH|URGENT`), `dueAt`, nullable `createdById` (`SetNull`), immutable `createdByNameSnapshot`, `completedAt`, `archivedAt`, timestamps. `@@unique([workspaceId,id])` is the composite anchor; no `PERSONAL` visibility field (tasks are Workspace-visible per P0 §9).

### 10.2 `TaskAssignment` (P4-T02)

Workspace-scoped single-assignee history:

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `taskId` | String | composite FK with `workspaceId` → `ResearchTask(workspaceId,id)` |
| `assigneeId` | String? → User | `SetNull`; historical user reference |
| `assigneeMembershipId` | String? → WorkspaceMembership | `SetNull`; active membership proof |
| `assigneeNameSnapshot` | String | immutable name at assignment |
| `assignedById` | String? → User | `SetNull` |
| `assignedByNameSnapshot` | String | immutable assigner name |
| `createdAt` / `removedAt` | DateTime | history row; never hard-deleted by a user delete |

- **One active assignee:** partial unique index on `(workspaceId, taskId)` where `removedAt IS NULL AND assigneeMembershipId IS NOT NULL`.
- **Same-Workspace ACTIVE member:** DB trigger rejects a membership from another Workspace, a non-ACTIVE membership, or a user id that does not match the membership; API returns a uniform `404 ASSIGNEE_NOT_FOUND`.
- **Assignment authority:** existing `canAssignTasks(role) → owner | admin` policy; ordinary members cannot assign.
- **Departure:** deleting or disabling the membership closes the active row (trigger), retains snapshots, and never deletes the task. A user delete nulls user FKs but keeps `assigneeNameSnapshot`/`assignedByNameSnapshot`.
- **Deferred:** multi-assignee, reviewers, `TaskReview`, assignment-history UI.

P4-T02 implementation report: `P4-T02-IMPLEMENTATION-REPORT.md`.

### 10.3 `TaskDependency` (P4-T03)

Workspace-scoped directed edge meaning “`taskId` depends on `dependsOnTaskId`”:

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `taskId` | String | composite FK with `workspaceId` → `ResearchTask(workspaceId,id)` |
| `dependsOnTaskId` | String | composite FK with `workspaceId` → `ResearchTask(workspaceId,id)` |
| `createdById` | String? → User | `SetNull` |
| `createdByNameSnapshot` | String | immutable creator name |
| `createdAt` | DateTime | |

- **Constraints:** unique `(workspaceId, taskId, dependsOnTaskId)`; `CHECK (taskId <> dependsOnTaskId)`; recursive DB cycle trigger; per-Workspace `pg_advisory_xact_lock` in the service before cycle detection.
- **Tenant isolation:** both endpoints must exist in the same Workspace through composite FKs; a cross-Workspace id fails at the database boundary.
- **Archive/delete:** archiving retains rows but blocks new dependency mutations; hard deletion cascades only when the task/Workspace is purged.
- **Authorization:** creator or OWNER/ADMIN (`canManageTaskDependencies`); assignees and members with transition rights do not gain dependency rights. Reads are available to active members.
- **UI:** bounded `blockedBy`/`blocks` summaries on task DTOs plus add/remove controls. No automatic task-status change.

P4-T03 implementation report: `P4-T03-IMPLEMENTATION-REPORT.md`.

### 10.4 `TaskDeliverable` (P4-T04)

Workspace-scoped deliverable with **explicit typed anchors** — no polymorphic `entityType/entityId`:

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `taskId` | String | composite FK with `workspaceId` → `ResearchTask(workspaceId,id)` |
| `kind` | enum `TaskDeliverableKind` | `PAPER|ANNOTATION|TOPIC|TEXT` |
| `status` | enum `TaskDeliverableStatus` | `ACTIVE|WITHDRAWN` |
| `paperId` | String? | required for PAPER and ANNOTATION |
| `annotationId` | String? | required for ANNOTATION |
| `topicId` | String? | required for TOPIC |
| `text` | String? | required non-blank for TEXT |
| `submittedById` | String? → User | `SetNull` |
| `submittedByNameSnapshot` | String | immutable |
| `withdrawnById` | String? → User | `SetNull` |
| `withdrawnByNameSnapshot` | String? | immutable withdrawal actor |
| `withdrawnAt` | DateTime? | soft-withdrawal timestamp |

- **Anchor integrity:** `(workspaceId,paperId)` → `WorkspacePaper`; `(workspaceId,paperId,annotationId)` → `Annotation` (an additive unique target on `(workspaceId,paperId,id)`); `(workspaceId,topicId)` → `Topic`. A CHECK enforces exactly one anchor shape. Anchor FKs use `NO ACTION`.
- **No polymorphism:** no generic entity type/id column or JSON anchor.
- **Lifecycle:** multiple active deliverables per task are allowed. Withdrawal is soft (`WITHDRAWN` + actor/time); no hard delete. Replacement = withdraw then submit.
- **Authorization:** submit = current assignee, creator or OWNER/ADMIN; withdraw = submitter, creator or OWNER/ADMIN; read = members.
- **Visibility:** annotation anchors are validated with the central annotation visibility predicate, so another member's `PERSONAL` annotation cannot be published through a deliverable.
- **Deferred:** `Finding`/`Note` anchors, file uploads and review decisions.

P4-T04 implementation report: `P4-T04-IMPLEMENTATION-REPORT.md`.

### 10.5 `Activity` — P4-T05 human-task events (P4-T05)

The existing `Activity` feed is reused; no parallel notification system was introduced.

- **New `ActivityType` values:** `RESEARCH_TASK_CREATED`, `RESEARCH_TASK_UPDATED`, `RESEARCH_TASK_STATUS_CHANGED`, `RESEARCH_TASK_ASSIGNED`, `RESEARCH_TASK_UNASSIGNED`, `RESEARCH_TASK_ARCHIVED`, `RESEARCH_TASK_DEPENDENCY_ADDED`, `RESEARCH_TASK_DEPENDENCY_REMOVED`, `RESEARCH_TASK_DELIVERABLE_SUBMITTED`, `RESEARCH_TASK_DELIVERABLE_WITHDRAWN`.
- **D-11 retention:** `Activity.actorId` is nullable with `ON DELETE SET NULL`; `actorNameSnapshot` is written at event time and backfilled for existing rows (`Former member` fallback, never email).
- **Metadata allowlist:** ids/statuses/small flags only (`status`, `fromStatus`, `toStatus`, `assigneeId`, `previousAssigneeId`, `reassigned`, `dependencyId`, `dependsOnTaskId`, `deliverableId`, `kind`, anchor ids, `reason`, `fields`). No title, description, deliverable text, annotation quote, path, URL or credential.
- **Transactional emission:** task create/update/status/archive/assign/unassign/dependency/deliverable mutations emit in the same database transaction as the mutation. Failed/rolled-back mutations emit nothing.
- **Assignment notification:** the in-app Activity Feed is the notification surface (`RESEARCH_TASK_ASSIGNED`/`UNASSIGNED`); external email/push remains out of scope.
- **Feed API:** existing `/api/activities` supports the new types, Workspace scope, `resourceType=research_task`, cursor pagination and stable `(createdAt desc, id desc)` ordering.

P4-T05 implementation report: `P4-T05-IMPLEMENTATION-REPORT.md`.

### 10.6 Departure and attribution hardening (P4-T07)

All P4 child rows use nullable user FKs + immutable name snapshots:

| Entity | Historical identities | Deletion behavior |
|---|---|---|
| `ResearchTask` | `createdById?` + `createdByNameSnapshot` | User delete → FK null, task retained |
| `TaskAssignment` | `assigneeId?` + `assigneeNameSnapshot`; `assignedById?` + `assignedByNameSnapshot` | Membership delete closes active row; user delete nulls user FKs; row/snapshots retained |
| `TaskDependency` | `createdById?` + `createdByNameSnapshot` | User delete → FK null; edge retained |
| `TaskDeliverable` | `submittedById?` + `submittedByNameSnapshot`; `withdrawnById?` + `withdrawnByNameSnapshot` | User delete → FKs null; row/snapshots retained |
| `Activity` | `actorId?` + `actorNameSnapshot` | User delete → FK null; event retained |

DTOs expose `formerMember: true` when an attribution FK is null, and the UI appends a localized “former member” suffix. No historical identity is reassigned or fabricated.

**Migration fix:** `task_assignment_membership_guard` now skips the live-membership check when `assigneeId` is NULL. This allows legitimate User deletion after the membership cascade without weakening the same-Workspace ACTIVE membership rule for live assignments.

**Not changed:** P3 `Annotation.author`/`Comment.author` cascades remain a P3-T08/T09 dependency; P4 does not alter them. Assignment authority remains the existing OWNER/ADMIN `canAssignTasks` policy; the T07 plan wording mentioning “creator” is documented as a discrepancy requiring a product decision.

P4-T07 implementation report: `P4-T07-IMPLEMENTATION-REPORT.md`.

### 10.7 Progress rollups and board semantics (P4-T08)

No table, column, enum or index was added. Progress is derived from the authoritative `ResearchTask` rows.

**Metric definitions (all Workspace-scoped, all filters applied):**

| Metric | Definition | Exclusions |
|---|---|---|
| `tasks` | Count of matching, non-archived tasks (sum of `byStatus`) | Archived |
| `active` | `TODO + IN_PROGRESS + BLOCKED` | `DONE`, `CANCELLED`, archived |
| `completed` | `DONE` | Archived |
| `blocked` | Explicit status `BLOCKED` (not a derived dependency flag) | `DONE`, `CANCELLED`, archived |
| `cancelled` | `CANCELLED` | Archived |
| `overdue` | Active status and `dueAt` non-null and `dueAt < now` | `DONE`, `CANCELLED`, undated, archived |
| `unassigned` | Matching tasks with no active `TaskAssignment` | Archived |
| `byStatus` | Count per `ResearchTaskStatus` | Archived |
| `byAssignee` | Per active assignee plus an explicit unassigned bucket: `total`, `active`, `completed`, `blocked`, `cancelled`, `overdue` | Archived |
| `archivedExcluded` | Matching archived tasks, reported separately | Never added to any active/completed/blocked/overdue metric |

- **No double counting:** `TaskAssignment` is joined only on `removedAt IS NULL AND assigneeMembershipId IS NOT NULL`; the P4-T02 partial unique index guarantees at most one active row per task. Historical assignment rows are retained but not joined, so they cannot multiply counts.
- **Assignment vs completion:** assignment contributes only to attribution/grouping; it never marks a task complete. Deliverable existence never implies completion.
- **Archived tasks:** always excluded from progress even when the list has `includeArchived=true`; the UI reports the excluded count separately.
- **Due-date/overdue boundary:** a UI calendar date is stored at the end of that UTC day (`23:59:59.000Z`); a task is not overdue at the start of its due day.
- **Query strategy:** three fixed queries per rollup request — `groupBy(status)`, archived `count`, and one aggregate SQL query grouped by active assignee. Cost is bounded by Workspace tasks and membership cardinality, not by per-task queries or application-memory row scans.
- **Board:** five status columns from the existing status model, using the same server list/progress filters. No drag-and-drop; transitions use the existing conditional transition API and retain its 422/409 behavior.

P4-T08 implementation report: `P4-T08-IMPLEMENTATION-REPORT.md`.

---

## 11. P5 implementation amendment — Reading Reports and Findings (P5-T01)

> **Delivery status (committed C6, 2026-12-02):** P5 overall is **`PARTIAL`**. The T5-1–T5-4 task-level implementation evidence below remains valid, but the **Citation/Conversation substrate is absent**: `Citation`, `DocumentChunk`, `Conversation` and `ConversationMessage` do not exist. Citation attachment/resolution and AI-answer publishing with `provenance=ai_assisted` are **`BLOCKED`**, and T5-5 is gated/partial. Do not read this amendment as a completed Phase 5. See `P5-CLOSURE-REPORT.md`.

The historical §5 sketch assumed `Project`/`ResearchArea` and a `Citation` owner model that do not exist in this repository. P5-T01 implements the first bounded slice without inventing those dependencies.

### 11.1 `ReadingReport`

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `paperId` | String? | composite FK `(workspaceId, paperId) → WorkspacePaper`; `NO ACTION` |
| `authorId` | String? → User | `SetNull`; immutable `authorNameSnapshot` |
| `title` / `body` | String | non-blank title; Markdown body |
| `status` | `ReadingReportStatus` | `DRAFT | PUBLISHED` |
| `visibility` | `Visibility` | default `WORKSPACE`; `PERSONAL` is author-only |
| `sharedAt` | DateTime? | set only by explicit `PERSONAL → WORKSPACE` share |
| `publishedAt` | DateTime? | `CHECK ((status='PUBLISHED') = (publishedAt IS NOT NULL))` |
| `archivedAt` | DateTime? | soft archive; no application hard delete |

- Composite `@@unique([workspaceId,id])`.
- Indexes: `(workspaceId,status,updatedAt)`, `(workspaceId,archivedAt)`, `(workspaceId,paperId)`, `(workspaceId,visibility,authorId)`, `(authorId)`.
- Standalone reports are allowed because `Project`/`ResearchArea` never landed. No invented project FK.

### 11.2 `ResearchFinding`

Atomic research claim / future graph node.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `reportId` | String? | composite FK to `ReadingReport(workspaceId,id)`; cascade |
| `paperId` | String? | composite FK to `WorkspacePaper`; `NO ACTION` |
| `authorId` | String? → User | `SetNull` + `authorNameSnapshot` |
| `statement` / `detail` | String / String? | non-blank statement; Markdown detail |
| `status` | `ResearchFindingStatus` | `DRAFT | PUBLISHED` |
| `provenance` | `ResearchFindingProvenance` | `HUMAN | AI_ASSISTED`; visible label |
| `confidence` | Float? | `CHECK 0..1` |
| `visibility` / `sharedAt` | Visibility / DateTime? | same D-02 rules as reports |
| `publishedAt` / `archivedAt` | DateTime? | publication and soft archive |

- Composite `@@unique([workspaceId,id])`; indexes mirror reports plus `(workspaceId,reportId)`.

### 11.3 `FindingRelation`

Typed first-class edge prepared for the future graph phase; **no graph API or generic node table is implemented**.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `fromFindingId` / `toFindingId` | String | composite FKs to `ResearchFinding(workspaceId,id)`; cascade |
| `kind` | `FindingRelationKind` | `SUPPORTS | CONTRADICTS | EXTENDS | RELATED_TO | DERIVED_FROM` |
| `provenance` | `FindingRelationProvenance` | `HUMAN | AI_SUGGESTED` |
| `confidence` | Float? | `CHECK 0..1` |
| `createdById` / `createdByNameSnapshot` | User? / String | D-11 retention |

- `CHECK (fromFindingId <> toFindingId)`.
- Unique `(workspaceId, fromFindingId, toFindingId, kind, provenance)` — human and AI assertions are distinct; AI edges never auto-verify.
- Indexes: `(workspaceId,kind)`, `(workspaceId,fromFindingId)`, `(workspaceId,toFindingId)`, `(createdById)`.

### 11.4 Visibility, attribution and lifecycle

- D-02 applies to both reports and findings: `WORKSPACE` readable by active members; `PERSONAL` readable only by the author. OWNER/ADMIN get no automatic personal access.
- New rows default to `WORKSPACE` per D-02b. The share endpoint is author-only, one-way, emits `Activity(CONTENT_SHARED)` + `AuditEvent(CONTENT_SHARED)` with id-only metadata.
- D-11: author FKs are nullable `SetNull`; snapshots preserve display attribution. No authorship transfer.
- Publication is `DRAFT → PUBLISHED` only in this slice; no reopen/review state is invented.
- Archive is soft. No application hard-delete route exists.
- Cross-Workspace report/paper anchors are rejected by composite FKs and service validation.

P5-T01 implementation report: `P5-T01-IMPLEMENTATION-REPORT.md`.

### 11.5 `Discussion` (P5-T03)

ADR-009 keeps `Comment` unchanged for paper/annotation threads and adds a second, explicitly anchored thread table.

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `anchorReportId` | String? | composite FK `(workspaceId, anchorReportId) → ReadingReport`; cascade |
| `anchorFindingId` | String? | composite FK `(workspaceId, anchorFindingId) → ResearchFinding`; cascade |
| `anchorTaskId` | String? | composite FK `(workspaceId, anchorTaskId) → ResearchTask`; cascade |
| `authorId` / `authorNameSnapshot` | String? → User / String | `SetNull` + immutable D-11 snapshot |
| `parentId` | String? → Discussion | self thread; composite `(workspaceId, parentId)` FK with `NO ACTION` |
| `body` | String | Markdown; non-blank while live |
| `pageNumber` / `quotedText` | Int? / String? | optional quote anchor |
| `deletedAt` | DateTime? | tombstone; body is cleared, replies retained |
| `createdAt` / `updatedAt` | DateTime | |

- `CHECK` exactly one of the three anchors is non-null, and no self-parent.
- Replies must carry the same anchor as their parent; this is enforced by a database trigger **and** the service.
- Indexes: `(workspaceId, anchorReportId, createdAt, id)`, `(workspaceId, anchorFindingId, createdAt, id)`, `(workspaceId, anchorTaskId, createdAt, id)`, `(workspaceId, parentId)`, `(authorId)`.
- No `visibility` column: effective visibility is inherited from the anchor. A PERSONAL report/finding stays author-only; OWNER/ADMIN get no automatic access. Task anchors are Workspace-visible.
- Read = active member who can read the anchor. Create/reply = any member who can read the anchor (`canPublishToDiscussion`). Edit/delete = author, or OWNER/ADMIN only for WORKSPACE anchors.
- Delete is a tombstone, not a cascade: the body, quoted text and page reference are cleared, `deletedAt` is set, and replies plus attribution survive. No application hard-delete route exists.
- WORKSPACE-anchored mutations emit `Activity(DISCUSSION_CREATED|UPDATED|DELETED)` with id-only metadata. PERSONAL-anchored mutations emit no shared Activity.
- Bounded cursor pagination is ordered deterministically by `(createdAt asc, id asc)`; the API cap is 100.

### 11.6 Publication events (P5-T03)

Publication remains the P5-T01 contract: an explicit, one-way `DRAFT → PUBLISHED` status transition with `publishedAt`; it does **not** change D-02 visibility and is idempotent on repeat. T5-3 adds auditability without changing that lifecycle:

- A real transition writes `AuditEvent(CONTENT_PUBLISHED)` with id-only metadata.
- A transition of WORKSPACE-visible content also writes `Activity(CONTENT_PUBLISHED)`. A PERSONAL publication writes the audit row only, so it does not appear in the member feed.
- No event is written when the row is already `PUBLISHED`, when authorization fails, or when the conditional update loses a race.
- `PUBLISHED` is not equivalent to `WORKSPACE`; sharing remains the separate author-only D-02 action.

### 11.7 Permissions and audit completion (P5-T04)

T5-4 closes the Phase 5 permission/audit gaps without changing the approved D-02/D-11 model.

**Permission rules**

- Updates, archive, publish and share first authorize the row through the central visibility predicate. Another author's PERSONAL row therefore returns `404` (no existence oracle), not `403`.
- A non-author may mutate WORKSPACE content only where the existing role rule allows it (`OWNER/ADMIN`); an ordinary member receives `403`. Sharing remains author-only.
- Archived content cannot be shared or published; archive itself remains idempotent and soft.
- A finding's `reportId` anchor is itself a protected read: creating or moving a finding onto an inaccessible PERSONAL report is rejected with `404`.
- A finding may be WORKSPACE-visible while anchored to the author's PERSONAL report. The finding's `report` projection is serialized only when the viewer can read that report; the raw relation fields never reach the client.
- A report's `findingCount` counts only findings the viewer can read. Filtering findings by an inaccessible PERSONAL report returns an empty page rather than an existence oracle.
- Discussion update/delete inherits the same anchor-first rule as read/create; a hidden PERSONAL anchor yields `404`.

**Activity rules**

`READING_REPORT_CREATED`, `READING_REPORT_UPDATED`, `READING_REPORT_ARCHIVED`, `RESEARCH_FINDING_CREATED`, `RESEARCH_FINDING_UPDATED` and `RESEARCH_FINDING_ARCHIVED` are contribution activity, not security audit. They are emitted only for WORKSPACE-visible rows, with id-only metadata (`{reportId}` / `{findingId}`), and in the same transaction as the mutation. PERSONAL mutations and failed/lost-race updates emit nothing. Repeated archive emits no duplicate.

**Audit rules**

Sharing and publication keep the two-log `CONTENT_SHARED` / `CONTENT_PUBLISHED` rows already established in P5-T01/P5-T03. Report/finding/discussion CRUD deliberately writes no `AuditEvent`: the P3/D-08 two-log model assigns contribution mutations to `Activity` and reserves `AuditEvent` for security/administrative events. Audit metadata remains id-only, actor/workspace snapshots are immutable, and the audit read route remains OWNER-only and bounded.

**FindingRelation**

`FindingRelation` remains schema-only (no mutation or traversal API). Its composite tenant FKs and unique edge key remain the integrity boundary; graph API permissions and relation audit are deferred to the graph task.

---

## 12. Document hierarchy and Agent Runtime — PROPOSED data-model implications (2026-11-30)

> **STATUS: PROPOSED TECHNICAL DESIGN — NOT APPROVED SCHEMA.** This section records data-model implications of approved requirements/directions (`D-33`–`D-47`). It is **not** an approved schema, does not create Prisma models, and authorizes **no migration**. Field names, relations, enums and indexes are illustrative proposals for a later design/implementation task. The approved parts are the ownership, provenance, isolation and boundary requirements stated here and in P0 §0E. If this section conflicts with an approved decision, the approved decision governs.

> **M0 Agent Decision Freeze (2026-12-11).** The Agent entity names and memory scopes below are **superseded as the implementation baseline** by `AGENT-ARCHITECTURE-DECISIONS.md` and `AGENT-SECURITY-CONTRACT.md`:
>
> - `AgentIdentity`/`AgentProfile` → `Agent` (user-owned in v1; `ownerType USER|WORKSPACE|SYSTEM` reserved).
> - `AgentSession`/`AgentTurn` → `AgentConversation` + `AgentMessage` + `AgentRun` + `AgentStep` + `AgentToolCall` + `AgentApproval` + `AgentArtifact` + `AgentRunEvent`.
> - `AgentMemory` has **three** scopes: `USER`, `USER_WORKSPACE` (user-private, workspace-contextual), `WORKSPACE` (shared, deferred). The earlier “Workspace research memory = User + Workspace” wording means `USER_WORKSPACE`, not shared memory.
> - `AgentSkill` is user-owned in v1; Workspace skills are deferred. `AgentSkillVersion` is the immutable version row.
> - Conversations are bound to one Workspace in v1; cross-Workspace conversation display is deferred.
>
> This remains **not an approved schema**. The final conceptual model is in `audits/M0-FINAL-REPORT.md` §7 and `AGENT-IMPLEMENTATION-ROADMAP.md` M9-A/M9-C.

> **M0-R1 Hermes adoption (2026-12-11).** ResearchFlow adopts Hermes Agent v1.0.0 as the runtime. The canonical Agent entities above remain ResearchFlow-owned in PostgreSQL. Hermes adds **runtime-local** SQLite tables (`sessions`, `messages`, FTS5, leases, compression locks) that are **not** canonical and are **not** modeled in Prisma. The integration adds mapping fields to the conceptual model:
>
> - `AgentConversation.hermesSessionId` — unique; maps to the Hermes session.
> - `AgentRun.hermesRunId`, `runtimeVersion`, `runtimeStatus`, `retryOfRunId` — runtime correlation/recovery.
> - `AgentStep.hermesStepId?`, `AgentToolCall.hermesToolCallId?`, `gatewayRequestId?`, `idempotencyKey`.
> - `AgentRunEvent.source` (`HERMES`/`RESEARCHFLOW`), `hermesEventSeq?`, `eventType` — append-only mirror.
> - `AgentMemory`/`AgentSkill` remain ResearchFlow canonical; Hermes built-in memory is disabled and skills are curated prompt-only.
>
> Hermes SQLite is per-user, runtime-local, rebuildable from PostgreSQL canonical history, and never read directly by ResearchFlow services. The final integration model is in `HERMES-INTEGRATION-ARCHITECTURE.md` §7–§9.

### 12.1 Ownership summary

| Data | Owner | Scope | Notes |
|---|---|---|---|
| `Paper` | Global | Bibliographic identity | Metadata dedupe only; no private bytes/derived data (`D-06a`/`D-22`) |
| `Document`, `DocumentVersion`, extraction runs/pages/blocks | Workspace | Per Workspace | `workspaceId` + composite tenant FKs |
| Document element hierarchy / element relationships | Workspace | Per Workspace/document | **Document-level**, not cross-paper graph (`D-34`, ADR-037) |
| Semantic enrichment / LLM interpretations | Workspace | Per Workspace/document | Provenance + model identity + epistemic status; never replaces source |
| Representation / chunk / embedding metadata | Workspace | Per Workspace/document/version | Canonical metadata in PostgreSQL |
| Qdrant points/vectors | Derived | Mirrors canonical representations | Rebuildable; not a source of truth (`D-37`) |
| `Citation` | Workspace | Pinned to Workspace/version/run | `D-23`/`D-25`/`D-32` unchanged |
| Agent identity | User | Global across that user's Workspaces | Not Workspace-owned (`D-41`) |
| Agent session / turns | User (Agent) | Per session; Workspace-tagged content | Must respect Workspace access boundaries (`D-47`) |
| Global personal memory | User | Across that user's Workspaces | No silent Workspace content promotion (`D-43`/`D-44`) |
| Workspace research memory | User + Workspace | Isolated per Workspace | Never cross-Workspace (`D-43`) |
| Workspace knowledge (papers/topics/findings/reports/discussions) | Workspace | Shared per authorization | Existing D-02/D-07 rules |
| Private Skill | User | Private to that user | No automatic sharing (`D-42`) |

### 12.2 Hierarchical document model (PROPOSED)

#### `DocumentElement` (proposed)

| Field | Type (illustrative) | Notes |
|---|---|---|
| `id` | String @id | Stable within a document/version generation |
| `workspaceId` | String | **Required tenant owner** |
| `documentId` / `documentVersionId` / `extractionRunId` | String | Composite tenant FKs; pin to generation |
| `parentId` | String? | Self-FK within the same Workspace/document/version; null for root |
| `ord` | Int | Deterministic sibling order; unique per `(parentId, ord)` |
| `elementType` | enum/string | Extensible: root/section/paragraph/concept/claim/method/experiment/table/figure/equation/caption/limitation/future_work/… |
| `text` | String? | Source text for this element; write-once per generation |
| `pageNumber` / `endPage` | Int? | 1-based physical page(s) |
| `bbox` / `bboxes` | Json? | PDF-point region(s); multi-region array |
| `charStart` / `charEnd` | Int? | Unicode code-point offsets in the pinned page snapshot |
| `sectionPath` | String? | Breadcrumb for display/filtering |
| `sourceKind` | enum | `EXTRACTED` / `LAYOUT_DERIVED` / `USER_CORRECTED` |
| `confidence` | Float? | Only for derived/extracted estimates where meaningful |
| `metadata` | Json? | Bounded, sanitized, no secrets |
| `createdAt` / `updatedAt` | DateTime | |

Rules:

- `parentId` must reference an element in the **same** Workspace/document/version; cross-document/cross-Workspace parents are invalid.
- No fixed depth cap in the model; query/ingest traversal must bound depth and node counts.
- Cycle prevention is mandatory (same discipline as the Topic tree).
- Source `text` is immutable within an extraction generation. User corrections are separate rows/fields with attribution, not silent source overwrite.
- Deletion/retention follows `D-26`; elements referenced by citations/artifacts are not destructively pruned while dependencies exist.
- Hierarchy is Workspace-owned; cross-Workspace element reuse is prohibited.

#### `DocumentElementRelation` (proposed)

| Field | Type (illustrative) | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String | Required |
| `documentId` / `documentVersionId` | String | Scoping/generation |
| `subjectElementId` / `objectElementId` | String | Composite tenant FKs to `DocumentElement` |
| `kind` | enum/string | Extensible: `DISCUSSES`, `VISUALIZES`, `SUPPORTS`, `CONTRADICTS`, `DEFINES`, `REFERS_TO`, `EVIDENCE_FOR`, `CAPTION_OF`, … |
| `origin` | enum | `EXTRACTED` / `LLM_INFERRED` / `USER_CONFIRMED` / `USER_CORRECTED` |
| `status` | enum | `PROPOSED` / `CONFIRMED` / `REJECTED` (semantics per origin) |
| `confidence` | Float? | Only meaningful for inferred |
| `provenance` | Json? | Source element ids, run id, page/bbox/quote, model/config reference |
| `createdById` | String? | User for confirmations/corrections; null/system for extraction |
| `createdAt` / `updatedAt` | DateTime | |

Rules:

- Both endpoints must belong to the same Workspace/document/version; no cross-Workspace relation.
- `origin=LLM_INFERRED` is never treated as verified fact; status/confidence must be returned to the UI/Agent.
- Re-running enrichment is idempotent where deterministic and must not silently overwrite user-confirmed/corrected relations.
- **These are intra-document relationships.** They are not `KnowledgeRelation` edges and must not be merged into the cross-paper Knowledge Graph (ADR-037).

#### `DocumentEnrichment` (proposed)

An additive record for LLM-generated interpretations: target element/relation, enrichment type (summary/role/concept/claim/description/explanation), generated text, source references, model/provider/config fingerprint, prompt/version reference, confidence/status, createdAt. It never replaces `DocumentElement.text` or extraction output; re-enrichment creates a new record/generation with provenance. LLM unavailability leaves the structural model intact (`D-35`).

### 12.3 Structure-aware representations and embeddings (PROPOSED)

#### `DocumentRepresentation` (proposed)

| Field | Type (illustrative) | Notes |
|---|---|---|
| `id` | String @id | Canonical representation identity |
| `workspaceId` | String | Required |
| `documentId` / `documentVersionId` / `extractionRunId` | String | Version pinning |
| `chunkSetId` / generation | String? | For chunk-based generations |
| `elementId` | String? | Source element(s) |
| `representationType` | enum/string | `PAPER_SUMMARY`, `SECTION_SUMMARY`, `PASSAGE`, `TABLE`, `FIGURE`, `EQUATION`, `CONCEPT`, `CLAIM`, … |
| `text` | String | Representation text; generated content labelled |
| `sectionPath` | String? | Structural context |
| `sourceProvenance` | Json | Page/bbox/quote/element ids |
| `generationKind` | enum | `EXTRACTED` / `GENERATED` / `USER_CONFIRMED` |
| `embeddingConfigFingerprint` | String? | Compatibility identity if embedded |
| `createdAt` | DateTime | |

Rules:

- Not every representation must be embedded (`D-36`); representation selection is a technical assessment.
- Embedding metadata records `model`, `dimensions`, `configFingerprint`; incompatible spaces are never compared.
- PostgreSQL is canonical; Qdrant points map to `DocumentRepresentation`/element ids and are rebuildable (`D-37`).
- Normal retrieval uses active `DocumentVersion`/`ExtractionRun`/`ChunkSet` pointers (`D-25`), never "latest by createdAt".
- Historical representations/citations obey `D-26`; no automatic destructive prune.

#### Qdrant (derived; no schema in this document)

- Point payload (illustrative): `workspaceId`, `documentId`, `documentVersionId`, `extractionRunId`, `chunkSetId`, `representationId`, `elementId`, `representationType`, `sectionPath`, model/dimensions/fingerprint, provenance handle.
- Qdrant is **not** the source of truth; collection topology/point schema/sync/re-index/rebuild are `D-38` (`QDRANT_ALIGNMENT.md`).
- Mandatory filters before similarity: Workspace, active version/run/set, representation type, embedding compatibility, authorized documents.
- No Qdrant-only citation/hierarchy/relationship data.

### 12.4 Agent identity, sessions, memory and Skills (PROPOSED)

#### `AgentIdentity` / `AgentProfile` (proposed)

| Field | Type (illustrative) | Notes |
|---|---|---|
| `id` | String @id | Agent identity |
| `userId` | String @unique | **One identity per User**; User-owned, not Workspace-owned |
| `displayName` | String? | |
| `personality` / `behaviorConfig` | Json? | Bounded/sanitized |
| `preferences` | Json? | Personal preferences; no Workspace-private content by default |
| `status` | enum | active/disabled |
| `createdAt` / `updatedAt` | DateTime | |

Rules: no Workspace FK on identity; Workspace membership is not inherited by identity; access is always via authorized tools. Agent-specific secrets/config are server-side and never stored in prompts/memory.

#### `AgentSession` / `AgentTurn` (proposed)

- Session belongs to one `AgentIdentity`/`userId`.
- Turns may be tagged with the Workspace context in which they occurred.
- Session retrieval must respect current membership/Workspace boundaries; Workspace A turns must not be surfaced in Workspace B unless the same user is currently authorized **and** the session policy explicitly allows cross-Workspace display (`D-44`/`D-47` — DECISION REQUIRED).
- Session history is not global memory and is not automatically promoted.

#### `AgentMemory` (proposed)

| Field | Type (illustrative) | Notes |
|---|---|---|
| `id` | String @id | |
| `userId` | String | Owner |
| `scope` | enum | `USER` (`GLOBAL_PERSONAL`) or `WORKSPACE` (`RESEARCH`) |
| `workspaceId` | String? | **Required for `WORKSPACE`; null for `USER`**; enforce with CHECK |
| `kind` | enum/string | preference/interest/hypothesis/decision/finding/context/… |
| `content` | String | Bounded; no secrets |
| `source` | enum/Json | `USER_STATED` / `AGENT_DERIVED` / `PROMOTED`; provenance |
| `status` | enum | active/archived/pending-review |
| `createdAt` / `updatedAt` | DateTime | |

Mandatory constraints:

- `scope=USER` ⇒ `workspaceId IS NULL`; `scope=WORKSPACE` ⇒ `workspaceId IS NOT NULL`.
- Global personal memory reads must include `userId = actingUser` only.
- Workspace research memory reads must include `userId = actingUser AND workspaceId = currentWorkspace` only.
- No query may union Workspace memory across Workspaces for context assembly.
- Workspace-derived content cannot be written with `scope=USER` without an explicit promotion record/authorization (`D-44`).
- No automatic promotion/synchronization job may exist.
- Memory must not contain another user's private data, private Skills or cross-Workspace content.
- Retention/deletion/encryption/audit remain `D-44` decisions.

#### `AgentMemoryPromotion` (proposed, only if `D-44` approves promotion)

Records explicit user-authorized promotion of a specific Workspace memory item into global personal memory: source workspace/memory id, target memory id, actor, timestamp, consent/audit reference, content hash. No bulk/automatic promotion; no cross-Workspace sync.

#### `AgentSkill` (proposed)

| Field | Type (illustrative) | Notes |
|---|---|---|
| `id` | String @id | |
| `ownerUserId` | String | **User-owned private Skill**; server-side ownership enforcement |
| `name` / `description` | String | |
| `instructions` / `content` | String | Skill definition; treat as untrusted input |
| `version` | Int/String | |
| `status` | enum | draft/active/archived |
| `createdAt` / `updatedAt` | DateTime | |

Rules:

- No `workspaceId` ownership. Optional Workspace context must not change ownership.
- Reads/writes require `ownerUserId = actingUser`; no other user, Workspace member or Agent may read it.
- A Skill cannot grant permissions; tool calls re-authorize as the user.
- Skill sharing/publishing/collaborative management is out of scope; do not add sharing columns/endpoints by implication.
- Skill execution is **not** authorized by this document.

#### Agent tool invocation/audit (proposed)

Sanitized records for tool name, acting user, Workspace, resource ids/handles, authorization outcome, latency/status, and correlation/session id. No document text, prompts, secrets or cross-tenant identifiers. Agent-generated persistent writes must emit the domain's normal audit/activity events (`D-47`).

### 12.5 Cross-cutting invariants

1. Every document-derived row carries `workspaceId` and uses composite tenant FKs where a tenant parent exists (`D-07`/`D-22`).
2. Element/relationship/representation queries never accept a bare id without Workspace authorization.
3. User-owned Agent identity/Skills/memory never use `workspaceId` as their ownership key.
4. Workspace research memory is keyed by `(userId, workspaceId)` and cannot be read with only `userId`.
5. Qdrant is filtered before similarity and is never an authorization source.
6. LLM-inferred content/relationships retain provenance/epistemic status and are not silently verified.
7. Historical data referenced by citations/artifacts is retained (`D-26`); no automatic destructive prune.
8. Agent prompts/profile names/directory separation are not security controls.
9. No schema in this section is approved; a future migration requires its own design and authorization.

### 12.6 Migration strategy

**None in this task.** This section sketches a target only. A future additive migration must be separately designed, reviewed against `D-07`/`D-22`, tested for cross-Workspace isolation, and must not edit applied migrations. The historical migration table in §9 is unchanged and does not include these proposed entities.

---

## 13. Research Library implementation amendment (L1a, 2026-12-02)

> **Status: `PASS` — L1a is formally closed for the WORKSPACE-only release** (`RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md`, L1a-11R.1, 2026-12-02). The entities below are **implemented** additive schema, not proposals. `PRIVATE` is **not activated**; `TASK_PARTICIPANTS` is **not implemented**; L1b has **not started**. No Task Manager, non-paper resource, second document pipeline, graph, Qdrant or Agent table exists in L1a.

### 13.1 Identity and tenancy

- `Paper` remains the **global bibliographic identity**; it is not made private by a Library resource.
- `LibraryResource` is the **Workspace-owned catalog/access wrapper** for one saved paper. It is unique per `(workspaceId, paperId)` and is reachable only through `WorkspacePaper(workspaceId, paperId)`.
- A composite FK `(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)` proves that a resource wraps a Paper the Workspace actually owns. A foreign Workspace has no `WorkspacePaper`, `LibraryResource` or private `PaperFile`, so cross-Workspace rows are impossible/absent at the database boundary.
- L1 is **paper-backed only**: `paperId` is required and `category = PAPER`; the other category enum values are declared but not creatable in L1a.

### 13.2 `LibraryResource`

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade; tenant owner |
| `category` | `LibraryResourceCategory` | `PAPER` only in L1; `BOOK`/`TECHNICAL_REPORT`/`DATASET`/`DOCUMENTATION`/`OTHER` are reserved |
| `title` | String | paper-derived catalog title |
| `description` | String? | editable metadata |
| `ownerId` | String? → User | `SetNull`; ownership is explicit and nullable |
| `ownerNameSnapshot` | String | immutable D-11 attribution |
| `accessScope` | `LibraryAccessScope` | enum declares `WORKSPACE`/`PRIVATE`/`TASK_PARTICIPANTS`; **only `WORKSPACE` is usable in L1a** |
| `state` | `LibraryResourceState` | `ACTIVE`/`ARCHIVED`; archive is the only retirement |
| `archivedAt` | DateTime? | |
| `paperId` | String | composite with `workspaceId` to `WorkspacePaper` |
| `createdAt` / `updatedAt` | DateTime | |

- **Unique:** `@@unique([workspaceId, paperId])` (one resource per Workspace/Paper); `@@unique([workspaceId, id])` (composite target for references).
- **Indexes:** `(workspaceId, category, state)`, `(workspaceId, accessScope, state)`, `(workspaceId, ownerId)`, `(workspaceId, state, updatedAt)`.
- **Relationship to document intelligence:** a `LibraryResource` is **not** a `Document`/`DocumentVersion`. The latter are the Workspace-owned document representation (T3-1); the resource is catalog/access metadata over the same `WorkspacePaper`. Neither replaces the other.

### 13.3 Task and Project references

Both are Workspace-owned, append-only reference-history tables. They never copy content, create a `DocumentVersion`, change ownership or grant access.

| Entity | Fields | Integrity |
|---|---|---|
| `LibraryResourceTask` | `id`, `workspaceId`, `resourceId`, `taskId`, `createdById?`/`createdByNameSnapshot`, `createdAt`, `removedById?`/`removedByNameSnapshot?`, `removedAt?` | composite `(workspaceId, resourceId)` → `LibraryResource`; `(workspaceId, taskId)` → `ResearchTask`; one active row per `(workspaceId, resourceId, taskId)` via a partial unique index; removal is soft and attributed |
| `LibraryResourceProject` | `id`, `workspaceId`, `resourceId`, `projectId`, same attribution/removal fields | composite `(workspaceId, resourceId)` → `LibraryResource`; `(workspaceId, projectId)` → `Project`; one active row per pair; removal is soft and attributed |

- References are **history**, not access grants. A Project reference never grants library access. A Task reference is relevant to `TASK_PARTICIPANTS` only in L1b; in L1a that scope is unavailable.
- `WorkspacePaper.projectId` remains a **separate home filing** and is not converted into or unified with Library references.
- The L1b `TaskManager` representation is **not implemented**; it is a proposed L1b design only and must not be treated as part of the current schema.

### 13.4 Authorization, lifecycle and retention

- A single server-side resolver (`apps/web/lib/library-access.ts`) is the policy source; list surfaces use its query predicate and detail/file/mutation surfaces call it before returning metadata or bytes. No client-supplied workspace, role, owner or scope is trusted.
- **`WORKSPACE`** is implemented: any ACTIVE member reads; owner or `OWNER`/`ADMIN` manages core metadata/archive/ownership; any ACTIVE member curates Topic links; archived resources remain readable per scope but read-only.
- **`PRIVATE`** is an approved design but **not activated**: no creation/transition path exists, and the catalog/release gate is WORKSPACE-only. If later activated, it is owner-only with no `OWNER`/`ADMIN` override and no new shared references.
- **`TASK_PARTICIPANTS`** is an approved design but **not implemented**: the resolver fails closed. L1b requires `TaskManager`, the exhaustive eligible set `Creator ∪ Active Assignees ∪ Task Manager`, union across qualifying tasks, request-time revocation, and the RT-01–RT-16 security suite.
- Archive/restore synchronizes `LibraryResource.state` and `WorkspacePaper.state` transactionally. There is no hard delete, purge or destructive cascade in L1. Owner departure follows the per-scope policy and preserves D-11 snapshots; D-26 dependency-based retention continues to apply.
- References are soft-removed and retain attribution. Removing the last Task reference from a future `TASK_PARTICIPANTS` resource must preserve the stored scope and fall back to owner-only; it must never auto-transition to `PRIVATE`.

### 13.5 L1a boundary

L1a does **not** implement `PRIVATE`, `TASK_PARTICIPANTS`, `TaskManager`, `LibraryResourceTopic`, non-paper resources, a second reader/upload pipeline, hard delete, cross-Workspace sharing, Qdrant, embeddings, Agent tools or Knowledge Graph integration. L1b has not started. No Time Tracking/`TimeEntry` or Solidtime-derived table is present or approved; `UD1`–`UD13` remain unresolved in `SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md`. See `RESEARCH_LIBRARY_L0_DECISION_GATE.md` §13.4 and `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md` §9.
