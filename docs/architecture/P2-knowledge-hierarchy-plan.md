# P2 — Knowledge Hierarchy: Implementation Plan

**Status:** P2 complete. **P2-T01 through P2-T06 are implemented, including the P2-T03.1 archive/direction follow-up and the P2-T04 independent audit.** Future work remains outside this phase.
**Scope owner:** ResearchFlow Phase P2, first slice of the roadmap's Phase 2 ("Multi-Workspace, Projects, and the Research Tree").
**Baseline:** P1 Workspace Foundation as closed in `P1-CLOSURE-REPORT.md`.
**Non-goal:** Neo4j or any second datastore. P2 is PostgreSQL + Prisma, building on the existing workspace tenancy model.

---

## 1. Objective

Replace the current flat, denormalized topic representation (`String[]` columns and free-text tags) with a structured, **workspace-scoped** knowledge hierarchy:

- first-class topics and subtopics;
- explicit parent/child relationships with cycle protection;
- workspace ownership on every node and every paper association;
- create / edit / move / archive / delete operations;
- many-to-many paper-to-topic associations;
- hierarchy-aware navigation, search and filtering;
- migration of existing flat topic/tag data without breaking current library behavior;
- a foundation that the later Knowledge Graph (P5) can project from typed entities, not a second graph store.

The hierarchy is a **navigation and classification substrate**, not a new authorization boundary. Every topic operation resolves the caller's workspace through the existing `getWorkspaceContext()` / `resolveApiWorkspace()` path.

---

## 2. Current state (verified in the P1 codebase)

| Area | Current representation | Constraint |
|---|---|---|
| Workspace research interests | `ResearchPreferences.topics String[]`, `keywords String[]`, `excludedTopics String[]` | No canonical identity; duplicates and casing differ per workspace. |
| Paper classification | `WorkspacePaper.tags String[]` | Free text; no parent/child; no rename or merge. |
| AI classification | `lib/topics.ts` `getExistingTopics()` reads preferences + visible paper tags; `assignTopics()` asks the LLM to reuse strings | The model can drift into synonyms; no stable topic id. |
| Library filter | `?tag=<string>` uses Prisma `tags: { has: tag }` | String equality only; no subtree filtering. |
| Digest / ingest | `lib/daily-digest.ts` and `app/api/papers/ingest/route.ts` write `WorkspacePaper.tags` and `PaperAnalysis.keywords` | Must keep working unchanged during migration. |
| Tenant model | `WorkspacePaper(workspaceId, paperId)`, composite FKs to it | The natural anchor for topic associations. |
| Authorization | `getWorkspaceContext()` (route id authoritative), `canManageWorkspaceSettings()` | Topic routes must not invent a second tenancy path. |

There is **no** `Topic` model, no topic API, and no topic management UI today. The only "tree" code in the repo is the future design text in `DEVELOPMENT_ROADMAP.md`, not an implementation.

---

## 3. Architecture decisions for P2

### 3.1 Topic is a first-class relational model

A standalone `Topic` table, not an enum, JSON array, or a generic polymorphic node table.

Why:
- stable ids for paper associations, deep links, rename and merge;
- database-enforced workspace scoping and parent integrity;
- a typed substrate for the later Knowledge Graph projection;
- no second `Paper` entity and no universal `KnowledgeNode` store.

### 3.2 Self-referential parent/child with composite workspace FK

```prisma
model Topic {
  id          String   @id @default(cuid())
  workspaceId String
  parentId    String?
  name        String
  slug        String
  description String?
  sortOrder   Int      @default(0)
  depth       Int      @default(0)
  archivedAt  DateTime?
  archiveBatchId String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  parent    Topic?    @relation("TopicTree", fields: [workspaceId, parentId], references: [workspaceId, id], onDelete: Restrict)
  children  Topic[]   @relation("TopicTree")

  paperLinks WorkspacePaperTopic[]

  @@unique([workspaceId, id])
  @@unique([workspaceId, parentId, name])
  @@index([workspaceId, parentId, sortOrder])
  @@index([workspaceId, archivedAt])
  @@index([workspaceId, archiveBatchId])
}
```

Notes:
- `@@unique([workspaceId, id])` is required for the composite self-FK; it also lets every child relation carry `workspaceId`.
- The composite parent FK makes a cross-workspace parent impossible at the database level, matching the existing `PaperFile`/`PaperChatMessage` pattern.
- `parentId` is nullable for roots. PostgreSQL treats `NULL` values as distinct, so `@@unique([workspaceId, parentId, name])` does **not** prevent duplicate root names. The migration adds a raw-SQL partial unique index:
  `CREATE UNIQUE INDEX topic_root_name_unique ON "Topic" ("workspaceId", lower("name")) WHERE "parentId" IS NULL;`
  and a sibling unique index for non-roots on `(workspaceId, parentId, lower(name))`.
- Case-insensitive uniqueness uses `lower(name)` in raw SQL; Prisma's generated uniqueness remains a second, stricter guard.

### 3.3 Cycle, depth and ordering policy

- `depth` is cached for query cost and display; it is **not** trusted as the source of truth for cycle safety.
- Every create/move runs in one transaction and re-walks ancestors using a recursive CTE or an application loop inside the transaction:
  - reject `parentId === id`;
  - reject any move whose target is a descendant of the moving node;
  - recompute `depth` for the moved subtree.
- **No domain-level maximum depth.** P2-T03 removed the former `MAX_TOPIC_DEPTH = 8` cap and the `depth <= 8` CHECK. A hierarchy can be arbitrarily deep; API graph/tree traversal limits are execution budgets, not schema restrictions.
- Serialize structural writes per workspace with a PostgreSQL advisory lock in the transaction (`pg_advisory_xact_lock(hashtext(workspaceId))`) so two concurrent moves cannot create a cycle between them. Reads take no lock.
- A database trigger is **not** required for P2, but `CHECK (depth >= 0)` and the composite FK are. The application check remains the primary enforcement; the DB check is defence in depth.
- `sortOrder` is a non-unique integer; ties fall back to `lower(name)`. Reordering writes a contiguous range for the affected siblings.

### 3.4 Paper-to-topic association

```prisma
model WorkspacePaperTopic {
  workspaceId String
  paperId     String
  topicId     String
  createdAt   DateTime @default(now())

  workspacePaper WorkspacePaper @relation(fields: [workspaceId, paperId], references: [workspaceId, paperId], onDelete: Cascade)
  topic          Topic          @relation(fields: [workspaceId, topicId], references: [workspaceId, id], onDelete: Cascade)

  @@id([workspaceId, paperId, topicId])
  @@index([workspaceId, topicId])
}
```

- The composite FKs prove both sides belong to the same workspace.
- A paper may have several topics; a topic may hold many papers.
- Deleting a `WorkspacePaper` cascades its topic links; archiving a topic keeps links for history but hides them from navigation.
- `WorkspacePaper.tags` remains readable during P2 as a compatibility view; writes go to both the legacy array and the join table until the final deprecation step.

### 3.5 Migration of existing flat data

Migration is additive and idempotent:

1. For every workspace, collect values from:
   - `ResearchPreferences.topics`,
   - `ResearchPreferences.keywords`, and
   - `WorkspacePaper.tags` (ascending `WorkspacePaper.id`, then array order).
2. Clean each value: Unicode NFC, control/format characters removed, whitespace collapsed, trimmed. Reject empty, non-string, over-200-code-point and malformed-Unicode values with a report entry; never truncate or merge them.
3. Normalize for identity: `lower(cleaned display name)`. Preserve the first display casing seen per workspace in source priority order: topics → keywords → tags. Only exact normalized identity merges; different strings are never merged, even if they are synonyms.
4. Create a **root** `Topic` per distinct value (no inferred hierarchy). Guessing parentage from string content is explicitly forbidden.
5. Create `WorkspacePaperTopic` rows for every paper tag. One paper gets at most one link per canonical topic.
6. Leave the legacy arrays untouched. They are read-only compatibility for older paths, not a second source of truth.
7. Idempotency key: canonical `lower(name)` (P2-T01 partial unique index) plus a deterministic slug `<ASCII base>-<40-bit stable hash of identity>`. The hash suffix makes the slug independent of processing order and batch size. Inserts use `ON CONFLICT DO NOTHING`; association inserts use the composite primary key; each batch runs in a transaction holding `pg_advisory_xact_lock(hashtext(workspaceId))`.
8. Preferences rows whose workspace no longer exists are reported and skipped. No ownership is ever guessed.

No row is deleted. No parent is invented. A workspace with zero topics stays empty. Re-running after success inserts nothing; re-running after an interruption safely reuses committed batches.

### 3.6 Deletion semantics

- **Archive** (`archivedAt` + operation-scoped `archiveBatchId`) is the default destructive-looking action: hides the topic and its subtree from navigation/search, keeps paper links and history. Restoring a topic restores exactly its archive operation; an independently archived descendant keeps its own batch.
- **Hard delete** is operator-only and only when the topic has no children and no paper links (or after explicit reassignment). The API exposes archive, not silent cascade deletion.
- Deleting/reparenting a node never silently deletes a paper association.

### 3.7 Search and filtering

- Topic search: `lower(name) LIKE '%q%'` with a trigram index (`pg_trgm`) when available; otherwise the existing simple `contains` path. No new search service.
- Paper filter: `?topic=<id>` includes the topic **and its descendants** (recursive CTE resolved server-side, depth-capped).
- `?tag=<string>` remains supported for one release: it resolves to the matching topic(s) by normalized name and otherwise falls back to the legacy array filter.
- The library page continues to rank/fold topic chips; hierarchical mode adds breadcrumb and expand/collapse but does not remove the flat chip view.

### 3.8 Authorization

| Operation | Required role | Rationale |
|---|---|---|
| Read tree / topic / topic papers / graph | Any ACTIVE member of the workspace | Topics are shared library metadata. |
| Create topic under a visible parent | Any ACTIVE member | Classification is part of normal library work. |
| Assign/unassign an existing topic on a paper | Any ACTIVE member | Same as editing tags today. |
| Rename topic / update metadata | OWNER or ADMIN | Renames affect every member's navigation. |
| Move / reorder topic | OWNER or ADMIN | Structural changes need a stable curator. |
| Archive / restore topic | OWNER or ADMIN | Destructive-looking operation. |
| Create semantic relationship | Any ACTIVE member | Knowledge curation is shared library work. |
| Update / delete semantic relationship | Creator or OWNER/ADMIN | Mirrors comment/annotation moderation; owners can curate the shared graph. |
| Hard delete | OWNER only, operator tooling | Not exposed in the normal UI. |

All routes resolve the workspace through the route id and re-check membership/status on every request. Non-members get `404`. Archived workspaces are read-only (`resolveApiWorkspace(..., { writable: true })` rejects writes).

### 3.9 AI integration boundary

- `getExistingTopics()` returns canonical topic **paths** (e.g. `LLM Serving / KV Cache`) plus ids, not a flat string soup.
- The classifier may only **reuse** an existing topic id or suggest a new root name. It may not invent a parent.
- Suggestions are accepted through the same server-side validation as a human create; no LLM response is trusted as authorization or as a hierarchy structure.
- Until P2-T05 lands, the legacy array path remains the fallback so ingest and daily digest never fail because of the new model.

---

## 4. Staged implementation

### P2-T01 — Topic domain model and schema

**Scope:** additive Prisma schema for `Topic` and `WorkspacePaperTopic`; migration with composite FKs, indexes, partial unique indexes, depth check; regenerate client.
**Dependencies:** none (P1 closed).
**Files:** `packages/db/prisma/schema.prisma`, new `packages/db/prisma/migrations/<ts>_topic_hierarchy/migration.sql`, `packages/core/src/topic-tree.ts` (pure validation helpers).
**API/data implications:** no route changes yet; no backfill yet.
**Authorization:** none at this stage.
**Tests/acceptance:**
- migration applies to a fresh disposable DB and to a DB seeded with legacy arrays;
- `prisma migrate diff` empty;
- `packages/core` unit tests: cycle detection, self-parent rejection, depth cap (historical P2-T01; removed in P2-T03), sibling case-insensitive uniqueness, move-subtree depth recomputation;
- composite FK rejects a cross-workspace parent (SQL-level test).

**Implementation status (2026-11-24): COMPLETE.** Migration `20261124150000_topic_hierarchy`; see `P2-T01-REPORT.md` and `DATA_MODEL.md` §“P2-T01 — Canonical topic hierarchy”.

Decisions made during implementation:

- `Topic` carries `createdById` (`ON DELETE SET NULL`), matching the P1 creator-attribution convention, and a per-workspace unique `slug` for P2-T02 idempotency.
- The parent self-FK is `ON DELETE RESTRICT`; the database `CHECK` blocks self-parenting and depth outside `[0, 8]`. **Superseded by P2-T03:** the upper bound was removed; the current CHECK is only `depth >= 0`.
- `WorkspacePaperTopic.topic` is **`ON DELETE RESTRICT`**, not `CASCADE`, so a topic with paper associations cannot be hard-deleted silently. `WorkspacePaperTopic.workspacePaper` remains `CASCADE` because a paper leaving the library removes only the association row.
- Case-insensitive root/sibling uniqueness and the depth/self-parent checks are raw SQL in the migration (Prisma cannot express them); `prisma migrate diff` ignores these raw objects, and zero drift was verified.
- Multi-row cycle prevention is **application-level** (`packages/core/src/topic-tree.ts`), with the transactional advisory-lock enforcement explicitly deferred to P2-T03. The migration does not install a cycle trigger.
- No backfill, API, UI, filtering, dual-write, AI or legacy-field removal is included.

### P2-T02 — Legacy data migration and compatibility

**Scope:** deterministic, idempotent, workspace-scoped backfill of `Topic` roots and `WorkspacePaperTopic` rows from `ResearchPreferences.topics`, `ResearchPreferences.keywords` and `WorkspacePaper.tags`. Dual-write is explicitly deferred to P2-T05 by the P2-T02 task scope.
**Dependencies:** P2-T01.
**Files (implemented):** `packages/core/src/topic-backfill.ts` (normalization, identity, slug), `packages/db/src/topic-backfill.ts` (locked, batched engine), `packages/db/scripts/backfill-topics.ts` (operator CLI), `apps/web/lib/topic-hierarchy.ts` (application re-export), corresponding core and real-PostgreSQL tests.
**Data model implications:** roots only; no invented parent; legacy arrays retained; no schema or migration change.
**Authorization:** script is operator-run with an optional workspace filter; not an HTTP surface.
**Tests/acceptance:**
- mixed case/duplicate/blank/NULL tags produce one topic per normalized identity and one link per paper/topic pair;
- re-running creates zero new rows, including after a partial failure;
- a workspace with no tags creates no topics;
- identical names/tags in different workspaces stay isolated;
- concurrent runs cannot create duplicate logical topics or links;
- dry run writes nothing and reports the same plan;
- no legacy row/array is deleted or modified.

**Implementation status (2026-11-25): COMPLETE.** Normalization identity is `lower(NFC, whitespace-collapsed, trimmed display name)`; slugs are `<ASCII base>-<40-bit FNV-1a hash of identity>`; display precedence is topics → keywords → tags; each batch locks the workspace and uses database uniqueness as the final arbiter. See `P2-T02-REPORT.md` and `DATA_MODEL.md` §“P2-T02 — Legacy topic backfill”.

Decisions made during implementation:

- The backfill is an operator CLI, not a SQL migration. It defaults to dry-run and requires `--apply` to write.
- Keywords become roots, not a separate entity. They merge with topics only on exact case-insensitive normalized identity; synonyms are not silently merged.
- `ResearchPreferences` has no workspace FK, so orphan preference rows are reported and skipped. `WorkspacePaper` orphans are structurally impossible because of its FK.
- Dry-run is a real planning pass, not a rolled-back write. It remembers planned topics per workspace so cross-batch duplicates count as reuse.
- No new index, table or migration was needed; P2-T01's partial unique indexes and composite keys are the invariants.
- No dual-write, API, UI, filtering, AI integration or legacy deprecation is included; those remain P2-T03–T06.

### P2-T03 — Topic graph model, relationship APIs and paper associations

**Scope:** workspace-scoped Topic CRUD; retained hierarchy with no domain depth cap; typed semantic `TopicRelation` edges; graph retrieval; paper-topic association APIs; authorization, validation, transactions and concurrency.
**Dependencies:** P2-T01/T02.
**Implementation files:** `packages/core/src/topic-graph.ts` (relation rules, traversal limits), `packages/db/src/topic-graph.ts` (transactional service), `apps/web/lib/topic-service.ts` (application re-export), `apps/web/app/api/w/[workspaceId]/topics/**`, `.../topic-relations/**`, `.../papers/[paperId]/topics/**`; migration `20261125120000_topic_graph_relations`.
**Data model implications:** additive `TopicRelation` table + enum; the old `depth <= 8` CHECK is replaced by `depth >= 0`; no existing Topic, hierarchy, paper association or P2-T02 data is removed.
**Authorization:** table in §3.8; `resolveApiWorkspace` with `writable: true` for mutations; OWNER/ADMIN checks server-side; semantic-edge update/delete uses creator-or-moderator; non-member 404; archived workspace 403 on writes.
**Tests/acceptance:**
- topic CRUD, duplicate/invalid input, archive/restore subtree, cross-workspace isolation;
- hierarchy assign/remove/move, self/cycle rejection, deep (>8) hierarchies, subtree depth recomputation, concurrent reciprocal moves;
- semantic edge creation/list/update/delete; symmetric canonicalisation; directional prerequisite semantics; duplicate/self/cross-workspace rejection; prerequisite-cycle rejection while symmetric cycles are allowed;
- graph nodes/edges, mixed hierarchy+semantic, type filtering, traversal limits, archived filtering, workspace isolation;
- paper-topic association create/list/remove from both directions, duplicates, cross-workspace rejection;
- real PostgreSQL integration tests for constraints and locking; route authorization tests; full lint/test/type validation.

**Implementation status (2026-11-25): COMPLETE.** See `P2-T03-REPORT.md` and `DATA_MODEL.md` §“P2-T03 — Topic graph, relationships and APIs”.

Decisions made during implementation:

- The graph uses a dedicated `TopicRelation` edge table; `parentId` remains the single hierarchy edge and is not overloaded for semantic relations.
- Initial semantic vocabulary is deliberately minimal: `RELATED_TO` (symmetric, cycles allowed) and `PREREQUISITE_OF` (directional, cycles forbidden). New types are additive enum values, not a schema redesign.
- `RELATED_TO` is stored in canonical `sourceTopicId < targetTopicId` order, backed by a database CHECK, so A↔B and B↔A cannot both exist.
- The domain-level `MAX_TOPIC_DEPTH = 8` and `depth <= 8` CHECK are removed. `depth` remains a non-negative cached hierarchy hint; the graph/tree API clamps traversal to `10` levels and `200` nodes purely for response safety.
- Structural topic writes and semantic edge writes share the existing per-workspace advisory lock; hierarchy/prerequisite cycle checks are path-guarded recursive SQL, so a corrupted cycle cannot hang a request. Database FKs/CHECKs/unique keys remain the final integrity boundary.
- Archive marks previously visible rows in the subtree with one operation UUID (`archiveBatchId`) and a timestamp; restore clears exactly that batch, so independently archived children and overlapping operations are not resurrected or merged.
- Changing a symmetric `RELATED_TO` edge to directional `PREREQUISITE_OF` requires explicit `sourceTopicId`/`targetTopicId`. The stored canonical order is never silently reused as user intent.
- Paper-topic associations are added/removed one at a time; no full-replace endpoint silently deletes curated associations.
- No UI, AI classification/inference, graph visualization, embeddings, background graph jobs, dual-write or legacy deprecation is included; those remain P2-T04–T06.

### P2-T03.1 — Archive batch integrity and relationship direction safety

**Status (2026-11-25): COMPLETE.** Maintenance follow-up to P2-T03; no product scope or P2-T04 work.

- Migration `20261125160000_topic_archive_batch` adds nullable `Topic.archiveBatchId`, an index on `(workspaceId, archiveBatchId)`, and a CHECK that a batch id requires `archivedAt`. It is additive and does not rewrite existing archive timestamps.
- Every archive operation generates a fresh UUID and applies it only to rows that were visible in the subtree. Already archived descendants keep their earlier operation id.
- Restore uses `archiveBatchId` as operation identity. Independently archived descendants and overlapping archive operations are untouched. Legacy archived rows (`archiveBatchId = NULL`) are restored individually because their historical batch cannot be reconstructed.
- `PATCH /topic-relations/[relationId]` accepts optional `sourceTopicId`/`targetTopicId`. A `RELATED_TO → PREREQUISITE_OF` conversion requires the explicit pair, rejects a different pair, and then runs duplicate/cycle validation in the requested orientation under the workspace lock. `PREREQUISITE_OF → RELATED_TO` canonicalises the pair.
- Real-PostgreSQL tests cover same-millisecond archives, overlapping batches, concurrent archive/restore, legacy rows, workspace isolation, forward/reverse conversion, duplicate/cycle rejection and concurrent type changes.
- See `P2-T03.1-REPORT.md`.

### P2-T04 — Hierarchy UI and semantic graph exploration

**Scope:** workspace Topic hierarchy browser with expand/collapse, breadcrumbs, detail panel, create/edit/move/archive/restore flows; a separate bounded semantic-graph explorer with type filtering, node selection and relationship management.
**Dependencies:** P2-T03/T03.1.
**Files:** `apps/web/app/(dashboard)/topics/page.tsx`, `.../topics/graph/page.tsx`, `.../topics/loading.tsx`, `apps/web/components/topics/**`, `apps/web/lib/topic-ui.ts`, `apps/web/lib/topic-client.ts`, `apps/web/messages/{en,zh}.json`, `apps/web/components/app-shell.tsx`.
**API implications:** consumes the existing tree/hierarchy/CRUD/graph/relation/paper endpoints; no client-trusted workspace id and no schema change.
**Authorization:** UI renders only role-permitted controls and shows an archived-workspace read-only state; the server remains authoritative.
**Tests/acceptance:**
- Playwright: browse/expand/select, create → edit → move → archive → restore;
- semantic graph renders symmetric vs directed edges; node selection and bounded controls work;
- `RELATED_TO → PREREQUISITE_OF` requires a radio-selected direction before update;
- duplicate, cycle and permission/error responses map to actionable copy;
- tree/graph helpers and static views covered by Vitest; no unbounded graph request.

**Implementation status (2026-11-25): COMPLETE.** See `P2-T04-REPORT.md`.

Implementation decisions:

- Hierarchy and graph are separate routes under `/topics` and `/topics/graph`, sharing only Topic selection/display primitives. The graph sets `includeHierarchy=false`, so `parentId` edges are never conflated with `TopicRelation` edges.
- The project had no graph library; a lightweight deterministic SVG radial layout was added instead of a new dependency. Directed edges use an arrow marker, symmetric edges use a dashed line, and both the legend and accessible edge text state the type.
- Hierarchy loads the workspace topic list once per server render and expands branches in client state, so expanding a branch issues no extra request. Mutations call the existing APIs and refresh the affected server data via `router.refresh()`.
- No P2-T05 dual-write/filtering/AI classification or P2-T06 deprecation work is included.

### P2-T05 — Paper-topic association, filtering and AI classification

**Scope:** dual-write tags + join rows on save/ingest/daily-digest; `?topic=` subtree filter; `getExistingTopics()`/`assignTopics()` use canonical topics; library chip/breadcrumb integration.
**Dependencies:** P2-T02/T03/T04.
**Files:** `apps/web/lib/topics.ts`, `apps/web/lib/paper-text.ts`-adjacent save/ingest paths, `apps/web/lib/daily-digest.ts`, `apps/web/app/api/papers/route.ts`, `apps/web/app/api/papers/ingest/route.ts`, `apps/web/app/(dashboard)/library/page.tsx`.
**Data model implications:** the legacy array remains a compatibility projection; a later P2-T06 decision records when writes can stop.
**Authorization:** existing save/ingest paths keep their checks; topic assignment validates topic workspace.
**Tests/acceptance:**
- saving a paper with AI topics writes both the legacy tags and the join rows;
- ingest without an LLM still classifies via keywords;
- `?topic=<parent>` returns papers in descendants, capped and deterministic;
- `?tag=` remains byte-compatible for one release;
- no duplicate links on retry/idempotent save;
- cross-workspace topic association is impossible.

**Implementation status (2026-11-25): COMPLETE.** See `P2-T05-REPORT.md`.

Decisions made during implementation:

- `packages/core/src/topic-classification.ts` validates model output against canonical candidates. Unknown ids are discarded, names use the P2-T02 normalization, and a name matching an existing Topic reuses its id. The model returns `{topicIds, newTopicNames}`; it never receives or invents a parent id.
- `packages/db/src/paper-topics.ts` owns the dual-write. It resolves active ids and new root names under the same per-workspace advisory lock as P2-T02/T03, inserts `WorkspacePaperTopic` with duplicate protection, and projects canonical names into the legacy `WorkspacePaper.tags` array (bounded to 3). `fill` preserves curated tags; `replace` recomputes the projection.
- Upload, ingest, save/revive and digest-analysis tag writes all use that helper. Legacy arrays remain; no destructive migration or deprecation is included.
- `getExistingTopics()` now returns `{id, name, path}` canonical candidates; `assignTopics()` validates the model response and falls back to source keywords when the provider/payload is unusable.
- Library `?topic=` uses `getTopicSubtreeIds` (active topic + active descendants). `?tag=` remains byte-compatible. Canonical chips/breadcrumbs use Topic ids; legacy tags are a fallback for papers without links.
- Archived topics are not offered as classification candidates; an existing archived root can be reused by name without being resurrected. Archived links are hidden from the active library filter/chips.

### P2-T06 — Validation, security and integration closure

**Scope:** full regression, disposable-DB migration rehearsal, E2E, documentation, decision on when to deprecate the legacy arrays, P2 exit report.
**Dependencies:** P2-T01–T05.
**Files:** `docs/architecture/P2-TOPIC-HIERARCHY.md`, `docs/architecture/DATA_MODEL.md`, tests.
**Tests/acceptance:**
- full lint + test suite, fresh DB 30+ migrations, zero drift;
- Playwright workspace isolation + hierarchy flows;
- `/api/w/[workspaceId]/topics` authorization matrix;
- migration re-run is idempotent;
- paper save/ingest/daily-digest regressions green;
- explicit note that hierarchy is **not** the P5 knowledge graph and that graph relations remain a later, typed projection.

**Implementation status (2026-11-26): COMPLETE.** See `P2-T06-REPORT.md` and `P2-TOPIC-HIERARCHY.md`.

Closure decisions:

- P2 migrations remain the additive 3-migration chain inside the 35-migration total history; fresh apply, re-apply and schema diff are part of closure evidence.
- Legacy arrays are retained as compatibility projections. No destructive removal is authorized in P2; a future cutover needs a verified backfill, a full dual-write release cycle and a separate approved migration.
- Topic authorization is covered by route unit tests plus a P2-T06 Playwright API matrix (owner/admin/member/outsider, cross-workspace and archived workspace).
- P2 is explicitly not the P5 knowledge graph. Only Topic nodes, hierarchy, typed relation edges, paper links and bounded retrieval are in scope.

---

## 5. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Cycles created by concurrent moves | Transaction + per-workspace advisory lock + path-guarded recursive check; core unit tests + real-DB concurrency test. |
| Duplicate root names (Postgres NULL uniqueness) | Raw partial unique index on `(workspaceId, lower(name)) WHERE parentId IS NULL`. |
| Legacy arrays become a second source of truth | Dual-write only during P2; a single helper owns both; deprecation decision in P2-T06. |
| Cross-workspace leak through a topic id | Composite FKs + route workspace context + 404 semantics; E2E non-member test. |
| AI invents structure | Classifier may only reuse an id or suggest a root name; human/server validation creates nodes. |
| Deep graphs degrade queries | No domain depth cap; API traversal budgets (depth <= 10, nodes <= 200), per-level batched queries, cached `depth` for navigation only. |
| Prerequisite cycles through semantic edges | Directional type rule + locked recursive path check; symmetric `RELATED_TO` cycles intentionally allowed. |
| Large backfill blocks writes | Idempotent, batched per workspace, operator-run during a low-traffic window; no destructive step. |
| Scope creep into P5 graph | P2 stores Topic nodes, hierarchy, typed TopicRelation edges and paper links only; no generic `KnowledgeRelation`, no graph DB, no AI inference/visualization. |

---

## 6. Definition of done for P2

1. A workspace member can create a topic tree, nest subtopics, rename/move/archive according to role, and see it in navigation.
2. Every paper-topic link is workspace-scoped at the database level.
3. Existing flat tags continue to work and are deterministically represented in the hierarchy.
4. No cross-workspace topic, paper or association is readable or writable.
5. Cycles are impossible through the API, arbitrarily deep hierarchies are supported, and a concurrent-move test proves the lock.
6. The migration is additive, idempotent and tested on a disposable database.
7. Full lint/test/E2E and workspace-isolation suites pass.
8. Documentation records the model, authorization matrix, migration procedure and the boundary with the later P5 graph.
