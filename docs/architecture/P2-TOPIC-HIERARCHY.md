# P2 Topic Hierarchy — Implementation & Operations

**Status:** P2 complete (T01, T02, T03, T03.1, T04, T05, T06)
**Last updated:** 2026-11-26
**Scope:** workspace-scoped Topic hierarchy, typed semantic TopicRelation edges, paper-topic associations, dual-write/filtering/classification, UI, and P2 closure.

P2 is a PostgreSQL + Prisma research-topic substrate. It is **not** the later P5 knowledge graph: P2 stores Topic nodes, a parent-child hierarchy, typed `TopicRelation` edges and paper-topic links only. It does not add `KnowledgeRelation`, graph-database storage, AI relationship inference or a general graph visualization backend.

---

## 1. Data model

| Entity | Meaning | Tenancy |
|---|---|---|
| `Topic` | Canonical workspace knowledge node; adjacency-list hierarchy via `parentId`; cached non-negative `depth` | `workspaceId`, composite self-FK and composite paper/topic FKs |
| `TopicRelation` | Typed semantic edge (`RELATED_TO`, `PREREQUISITE_OF`) independent of parentage | both endpoints proven in the same workspace by composite FKs |
| `WorkspacePaperTopic` | Classification of a workspace paper under a Topic | composite FKs to `WorkspacePaper` and `Topic`, both workspace-scoped |
| `WorkspacePaper.tags` | Legacy compatibility projection of topic names; still read by `?tag=` | same workspace paper row |
| `ResearchPreferences.topics/keywords` | Legacy flat inputs retained for compatibility/backfill | workspace row |

Key invariants:

- Topic identity is `(workspaceId, id)`, with a per-workspace unique `slug` and case-insensitive sibling/root name uniqueness.
- `RELATED_TO` is symmetric and stored with `sourceTopicId < targetTopicId`; a database CHECK enforces the canonical order.
- `PREREQUISITE_OF` is directional, acyclic, and uses `(source,target)` uniqueness. Cycle checks run under the workspace advisory lock.
- Archive/restore uses the explicit `archiveBatchId` operation UUID (P2-T03.1), not timestamps.
- `Topic.depth` is cached metadata, not a domain cap; hierarchy depth is unbounded.
- No hard-delete endpoint for Topic. Archive is the destructive-looking action.

See `DATA_MODEL.md` for full columns, indexes and constraints.

---

## 2. Authorization matrix

All routes live under `/api/w/[workspaceId]`; the route workspace is authoritative. Non-members receive `404`; an archived workspace is readable but all writes return `403`.

| Operation | OWNER | ADMIN | MEMBER | Non-member |
|---|---|---|---|---|
| Read topics/tree/hierarchy/graph/papers | Yes | Yes | Yes | 404 |
| Create topic | Yes | Yes | Yes | 404 |
| Rename/edit metadata | Yes | Yes | No (403) | 404 |
| Move/reparent/reorder | Yes | Yes | No (403) | 404 |
| Archive/restore | Yes | Yes | No (403) | 404 |
| Create semantic relation | Yes | Yes | Yes | 404 |
| Update/delete semantic relation | Yes | Yes | Creator only | 404 |
| Associate/remove paper-topic | Yes | Yes | Yes | 404 |

Client UI hides unauthorized controls, but the API is the enforcement point. Cross-workspace Topic/relation/paper ids return `404`, never `403`.

---

## 3. Migration and upgrade procedure

P2 migrations are additive:

1. `20261124150000_topic_hierarchy`
2. `20261125120000_topic_graph_relations`
3. `20261125160000_topic_archive_batch`

No completed migration is edited. The P2 chain is part of the full 35-migration history at closure.

Recommended upgrade:

```bash
# 1. Back up the database and verify the target backup.
# 2. Rehearse on a disposable PostgreSQL database:
DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy \
  --schema prisma/schema.prisma

# 3. Confirm no drift against the Prisma datamodel:
pnpm --filter @paper-viewer/db exec prisma migrate diff \
  --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script

# 4. Apply to the deployment with the normal migration mechanism.
# 5. Re-run migrate deploy: it must report no pending migrations (idempotent).
```

P2-T02 backfill is separate and operator-run; it is idempotent and additive:

```bash
pnpm --filter @paper-viewer/db backfill:topics -- --dry-run --report=/tmp/topics-dry.json
pnpm --filter @paper-viewer/db backfill:topics -- --apply --workspace=<workspaceId>
```

Do not re-run the legacy backfill after topics have been renamed while old names remain in legacy arrays; use the P2-T02 report and the P2-T05 dual-write instead until P2-T06's deprecation criteria are satisfied.

---

## 4. Legacy array decision (P2-T06)

**Decision: do not deprecate or remove `ResearchPreferences.topics`, `ResearchPreferences.keywords` or `WorkspacePaper.tags` in P2.**

Reasons:

- Existing deployments may contain rows that have not been backfilled.
- `?tag=` and legacy chip fallbacks remain part of the compatibility contract for one release.
- P2-T05 writes a bounded canonical-name projection into `WorkspacePaper.tags`; removing the arrays requires a verified, irreversible cutover that is outside P2-T06 scope.

A future removal requires, at minimum:

1. every active workspace has a successful P2-T02 backfill report;
2. P2-T05 dual-write has run for a full release cycle with no legacy-only read/write path;
3. a separate approved migration with backup and rehearsal;
4. an explicit product decision that `?tag=` and legacy chip fallback can be retired.

P2-T06 does **not** authorize a destructive migration. The arrays remain preserved and written as a compatibility projection.

---

## 5. P5 boundary

P2 stops at:

- canonical Topic nodes and hierarchy;
- typed `TopicRelation` edges (`RELATED_TO`, `PREREQUISITE_OF`);
- bounded graph retrieval UI and APIs;
- paper-topic classification/dual-write/filtering.

P5 may later project these into the broader knowledge graph. P2 deliberately does not introduce a generic `KnowledgeRelation`, Neo4j/graph DB, embeddings-based relationship inference, or an AI graph builder. The hierarchy is a navigation/classification substrate, not a claim that P2 is the P5 graph.

---

## 6. Operational notes and limitations

- Multi-row cycle prevention is application-enforced under the workspace advisory lock; direct SQL can bypass it.
- Cached `depth` is maintained by the service; direct SQL parent changes can leave it stale (database enforces only `>= 0`).
- Legacy archived Topics without `archiveBatchId` restore one row at a time.
- Legacy-only papers are not returned by `?topic=` until backfilled or projected by a new save/analysis.
- Graph/tree traversal limits are API budgets (`depth <= 10`, nodes <= 200 for graph), not storage caps.
- PDF rendering and some clipboard/e-mail browser tests require environment-specific Playwright/PDF/mail setup; failures there are tooling-dependent, not P2 authorization failures.

---

## 7. Verification at closure

- Full P2 migration chain applied on a fresh PostgreSQL database; re-apply is a no-op; `prisma migrate diff` reports no difference.
- P2-T01/T02/T03/T05 real-PostgreSQL suites pass.
- P2-T04 and P2-T05 targeted Playwright flows pass; the full browser suite has documented environment-only failures.
- Topic API authorization/isolation matrix covered by route unit tests and P2-T06 Playwright API tests.
- `pnpm -r lint`, production build and `git diff --check` pass at closure.

For exact command output and results, see `P2-T06-REPORT.md` and the per-task reports.
