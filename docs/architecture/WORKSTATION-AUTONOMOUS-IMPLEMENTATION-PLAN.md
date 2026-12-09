# Workstation — Autonomous Implementation Plan

**Status:** `ACTIVE` — implementation plan and progress log
**Date:** 2026-12-06 (amended 2026-12-07 for Project Manager resequencing and 2026-12-08 for Project Leadership)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Baseline branch / HEAD:** `feat/t3-3-chunk-persistence` / `5b4416b` (original plan); current accepted baseline `860a3db` after the Project Manager contract
**Authority:** `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` plus the
approved product direction in `docs/product/`.

> **Amendment note (2026-12-07, extended 2026-12-08).** The Product Owner approved
> `PD-PM-01`–`PD-PM-06` in `WF-0-PRODUCT-DECISION-REGISTER.md` §5A and resequenced
> Project Manager before T3-4a. On 2026-12-08, `PD-PM-07`–`PD-PM-10` in §5B added
> the optional per-Project Lead responsibility to the same V1 contract. The
> original Journey implementation log below is preserved. The current approved
> implementation order is recorded in §16. Project Manager V1 and Project Lead
> were implemented on 2026-12-08 and are **awaiting independent acceptance**; the
> evidence is recorded in `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` §17.

---

## 1. Repository state at start

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `5b4416b feat(chunking): add immutable workspace-scoped chunk persistence` |
| Divergence from `main` | Branch is one commit ahead of `main`; no reverse divergence observed. |
| Tracked working tree | Clean. |
| Untracked pre-existing files | `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md`, `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md`, `docs/product/` |
| Concurrent work | The untracked documents were treated as Product-Owner/concurrent work and were not modified by the original Journey increment. The 2026-12-07 Project Manager amendment now intentionally updates the decision, assessment, roadmap, and scope documents listed in the amendment note above. |

No reset, cleanup, branch switch, commit, or push is performed. The
implementation is additive on the current branch.

---

## 2. Current system architecture

ResearchFlow is a pnpm monorepo:

- `apps/web` — Next.js App Router application, route handlers under
  `/api/w/[workspaceId]/...`, server components for pages.
- `packages/core` — pure, Prisma-free domain predicates and lifecycle helpers.
- `packages/db` — Prisma schema, migrations, database services.
- `packages/storage` — private object storage adapters.

Workspace tenancy is the security boundary. API routes resolve the route
Workspace through `resolveApiWorkspace`, which requires a live ACTIVE
membership. Existing page routes still fall back to the session default, which
is why new Workstation pages must be Workspace-authoritative.

Canonical entities already implemented: `Paper`, `WorkspacePaper`,
`LibraryResource`, `Topic`, `Project`, `ResearchTask`, `TaskAssignment`,
`TaskDependency`, `TaskDeliverable`, `ReadingReport`, `ResearchFinding`,
`Discussion`, `Annotation`, `Comment`, `Activity`, and `AuditEvent`.

## 3. Capabilities already implemented

- Workspace/membership lifecycle, roles (`owner`, `admin`, `member`), archived
  workspace read-only behavior.
- Paper identity, PDF storage/reading, Library catalog and the L1a access
  resolver (`WORKSPACE` and owner-only `PRIVATE`; `TASK_PARTICIPANTS` fails
  closed).
- Topics and the topic-only graph.
- Flat Projects with paper filing through `WorkspacePaper.projectId` and
  append-only Library resource references.
- Human research tasks with lifecycle, single active assignment, dependencies,
  deliverables, progress, and activity.
- Reading reports, findings, D-02 visibility, discussions, publication and
  audit/activity.
- Document Intelligence T3-1/T3-2/T3-3 persistence.

## 4. Missing capabilities relevant to this mission

- No Workstation or Research Journey route.
- No journey path, path-node, or shared-node projection.
- No path-based visualization or contextual inspector.
- No ResearchQuestion, KnowledgeRelation, TimeEntry, or task-project link.
- No task/report/finding/project detail routes.
- No global search/command palette.

## 5. Scope decision for the first coherent increment

The first increment is **Journey Foundation + Workstation entry point**.

It delivers a usable, shared Workspace Journey:

1. Persisted researcher paths with stable color identity.
2. Ordered canonical nodes on a path.
3. Multiple researchers referencing the same canonical resource without
   duplicating it (the shared node is derived at read time).
4. A Workspace-authoritative Journey page with path rail, timeline/canvas,
   inspector, add-node flow, status advance, ordering, and path lifecycle.
5. An API surface for paths, nodes, candidates, and mutations.
6. Security filtering that re-authorizes every node against the Library
   resolver and the existing D-02 visibility predicates.

### 5.1 Deliberate non-goals for this increment

- No generic graph database or graph-node store.
- No `JourneyTask`, `JourneyProject`, `ProjectPaper`, or duplicate Paper model.
- No task-project association in this Journey slice. (`UQ-04` is now approved by
  `PD-PM-01` for Project Manager V1; it is still out of scope for the Journey
  increment.)
- No new Manager role, `ProjectMember`, reviewer workflow, or multi-assignee.
- No private paths (`UQ-07` remains deferred); all Workspace members can see
  each other's path shape. Personal content is still filtered by D-02.
- No `ResearchQuestion`, `KnowledgeRelation`, `TimeEntry`, or AI.
- No branching/merge step model in this slice. Paths are ordered trajectories;
  explicit `JourneyStep` edges are deferred until branching semantics are
  designed.
- No Task Manager or Project Manager redesign in this Journey slice. Project
  Manager V1 is the approved next product workstream (`PD-PM-06`); the Task
  Manager remains the accepted WF-3A surface.

## 6. Architectural decisions

| ID | Decision | Rationale | Status |
|---|---|---|---|
| `JD-01` | One Workspace-scoped Journey environment; path membership is active Workspace membership. | Matches `PD-02` and the mission's shared-path direction; avoids a second membership model. | Implemented |
| `JD-02` | A path is owned by one member and visible to all active members. Only the owner mutates it. | Preserves `PD-02`/`PD-03` and avoids inventing co-editing. | Implemented |
| `JD-03` | Persist `JourneyPath` and ordered `JourneyPathNode`; derive shared nodes at read time by grouping path nodes on `(entityType, entityId)`. | Adds only the trajectory layer; avoids polymorphic `JourneyNode` integrity risk and duplicate canonical rows. | Implemented |
| `JD-04` | Canonical node targets are typed (`PAPER`, `TASK`, `TOPIC`, `REPORT`, `FINDING`) with service-level authorization and no polymorphic DB FK. | PostgreSQL cannot FK a polymorphic column; every read re-authorizes the canonical entity. | Implemented |
| `JD-05` | Path color is a fixed enum key, assigned deterministically from the first unused key among the owner's paths. | Stable, accessible, and no arbitrary hex. | Implemented |
| `JD-06` | Inaccessible nodes are omitted before grouping/counting; no unavailable placeholder is returned. | Prevents existence leaks and keeps counts truthful for the viewer. | Implemented |
| `JD-07` | New pages live under `/w/[workspaceId]/...` and resolve the route Workspace authoritatively. | Satisfies the existing architectural constraint for new page routes. | Implemented |

## 7. Implementation phases

### Phase 1 — Journey schema and pure domain rules

**Objective:** Add the minimal persisted trajectory layer and deterministic
domain helpers.

**Acceptance criteria:**
- Additive migration creates `JourneyPath` and `JourneyPathNode` plus enums.
- Composite Workspace FK prevents cross-Workspace paths.
- Unique `(pathId, entityType, entityId)` prevents duplicate canonical nodes on
  one path.
- No canonical entity table is duplicated.
- Pure color/status/authorization helpers exist in `packages/core` with tests.

### Phase 2 — Journey service and APIs

**Objective:** Provide authorized read/mutation services and route handlers.

**Acceptance criteria:**
- A member can create/rename/archive a path, add/remove/move a node, and change
  a node's journey status.
- Only the path owner can mutate their path.
- A paper node requires Library read access; reports/findings require D-02
  visibility; tasks/topics require Workspace membership.
- Foreign Workspace and inaccessible IDs are indistinguishable from missing.
- Shared nodes are derived, not duplicated.
- Activity rows record path/node changes.

### Phase 3 — Journey Workstation UI

**Objective:** Deliver the first independently usable Workstation surface.

**Acceptance criteria:**
- `/w/[workspaceId]/journey` renders path rail, ordered trajectory, inspector,
  and add-node control.
- Users can see other members' paths and shared participants.
- The page is keyboard-accessible and responsive.
- Empty, loading, error, archived-workspace, and no-path states exist.
- Navigation includes a Journey destination without duplicating existing
  destinations.

### Phase 4 — Verification and documentation

**Objective:** Prove the slice and record the result.

**Acceptance criteria:**
- Core unit tests pass.
- Journey database tests pass against a disposable PostgreSQL database.
- Type checking passes for `core`, `db`, and `web`.
- Relevant existing tests still pass.
- This document is updated with actual files, results, and next steps.

## 8. Security invariants for this slice

1. **Workspace membership** is resolved from the route on every API call.
2. **Path visibility** is Workspace-shared; it never grants canonical access.
3. **Canonical resource access** is re-evaluated per node on every read using
   the Library resolver / task / topic / D-02 predicates.
4. **Content visibility** remains D-02; PERSONAL reports/findings never appear
   in another member's Journey view.
5. **Management authority** is owner-only for path mutation; OWNER/ADMIN gain
   no automatic path authority and no automatic PERSONAL access.
6. **Counts and participants** are computed from the already-filtered visible
   node set.
7. **Cross-Workspace** path IDs and entity IDs are rejected or yield 404.
8. **Archived Workspaces** are read-only; mutations fail at context resolution.
9. **No existence leak:** inaccessible entities are omitted, not labelled.

## 9. Test strategy

| Layer | Test |
|---|---|
| Pure domain | `packages/core/tests/journey.test.ts`: color assignment, status validation, owner/role predicates. |
| Persistence/integration | `apps/web/lib/journey.db.test.ts`: shared paper, D-02 filtering, owner-only mutation, cross-Workspace rejection, archive behavior. |
| Routes | Service-level coverage plus route contract checks where existing conventions allow. |
| Regression | `pnpm -r lint`, targeted existing test suites, `next build` where time permits. |

Database tests are gated by `JOURNEY_TEST_DATABASE_URL` and refuse to run
against a database whose name does not contain `test`, matching the repository's
existing disposable-DB convention.

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Polymorphic node integrity | Validate entity type/existence/access in one service function; omit on read. |
| Authorization leakage through grouping | Filter nodes before counts/participants; test private paper/report cases. |
| Concurrent node ordering | Use a per-path PostgreSQL advisory lock and ordered positions. |
| Shared-node semantics drift into Knowledge Graph | Journey nodes carry no semantic edge; no relation table is introduced. |
| UI scope creep into Task/Project management | Journey page links to canonical surfaces; no second task/project model. |
| Migration risk | Additive only; apply on a fresh disposable DB and run DB tests. |

## 11. Blocker register

| Item | Status | Handling |
|---|---|---|
| Task-project association (`UQ-04`) | `APPROVED` by `PD-PM-01`; not implemented | Project Manager V1 will add one nullable `ResearchTask.projectId`; no duplicate `ProjectTask` model. |
| Manager scope (`UQ-02`) | `RESOLVED` by `PD-PM-02` | Existing Workspace roles and task predicates; no new role or `ProjectMember`. |
| Private paths (`UQ-07`) | Deferred | Shared paths only. |
| Branching/merge journey edges | Deferred | Ordered path only; explicit step graph is a later decision. |
| Task/Project management interfaces (`PD-05`/`PD-08`) | Project Manager `APPROVED` before T3-4a; not implemented | See `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`; separate implementation authorization required. |
| Detail routes for tasks/projects/reports/findings | Project detail route `APPROVED` by `PD-PM-03`; not implemented | Task rows continue to link to the accepted WF-3A Task Manager; reports/findings remain without detail routes. |
| T3-4a sequencing | `APPROVED` by `PD-PM-06` | Project Manager V1 precedes T3-4a; T3-4a scope preserved. |

## 12. Progress log

### 2026-12-06 — Inspection and planning

- Inspected branch/HEAD, working tree, schema, core permissions/visibility,
  Workspace context, Library resolver, task/project services, app shell, and
  existing tests.
- Created this plan.
- No source modification yet.

### 2026-12-06 — Phase 1 complete: Journey schema and pure rules

**Implemented**
- Additive migration `20261206150000_wf1_journey_foundation`:
  - `JourneyEntityType`, `JourneyNodeStatus`, `JourneyColorKey` enums.
  - `JourneyPath` (Workspace, nullable owner + D-11 name snapshot, name,
    fixed `colorKey`, `archivedAt`).
  - `JourneyPathNode` (Workspace composite FK to path, typed canonical
    reference, journey status, position).
  - Additive `ActivityType` values for Journey events.
  - Database CHECKs for non-blank names/ids and non-negative position.
- `packages/core/src/journey.ts` — palette assignment, entity/status
  validation, owner-only path predicate, path-name normalization.
- `packages/core/tests/journey.test.ts` — 5 tests.

**Files**
- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261206150000_wf1_journey_foundation/migration.sql`
- `packages/core/src/journey.ts`
- `packages/core/tests/journey.test.ts`
- `packages/core/package.json`

### 2026-12-06 — Phase 2 complete: Journey service and APIs

**Implemented**
- `apps/web/lib/journey.ts`:
  - snapshot read with per-node canonical re-authorization;
  - derived shared nodes via grouping `(entityType, entityId)`;
  - filtered counts and participants;
  - accessible candidate lists for Paper/Task/Topic/Report/Finding;
  - path create/update/archive/restore;
  - node add/remove/move/status;
  - per-path advisory lock for ordering;
  - owner-only mutation and cross-Workspace rejection;
  - Activity emission for path/node changes.
- API routes:
  - `GET /api/w/[workspaceId]/journey`
  - `GET /api/w/[workspaceId]/journey/candidates`
  - `POST /api/w/[workspaceId]/journey/paths`
  - `PATCH /api/w/[workspaceId]/journey/paths/[pathId]`
  - `POST /api/w/[workspaceId]/journey/paths/[pathId]/nodes`
  - `PATCH|DELETE /api/w/[workspaceId]/journey/paths/[pathId]/nodes/[nodeId]`
  - `POST /api/w/[workspaceId]/journey/paths/[pathId]/nodes/[nodeId]/move`
- `apps/web/lib/journey.db.test.ts` — 10 real-PostgreSQL tests covering shared
  paper, D-02 filtering, Library filtering, owner-only mutation, idempotent
  add, ordering, status, removal, archive visibility, and activity.
- `apps/web/app/api/w/[workspaceId]/journey/route.test.ts` — 6 route contract
  tests.

### 2026-12-06 — Phase 3 complete: Journey Workstation UI

**Implemented**
- Workspace-authoritative route tree `/w/[workspaceId]` with no session-default
  fallback.
- `/w/[workspaceId]/journey` page and client Workstation:
  - path rail with owner/color/count and archive visibility;
  - path creation;
  - ordered timeline and team lens;
  - node add from readable canonical resources;
  - inspector with canonical link, status, metadata, participants, move/remove;
  - archived-workspace read-only state;
  - loading and error boundaries.
- App shell Journey destination; Workspace switcher now rewrites a
  `/w/[workspaceId]/...` route when switching Workspaces.
- English and Chinese message catalogs.

### 2026-12-06 — Phase 4 complete: verification

| Check | Command | Result |
|---|---|---|
| Core tests | `pnpm --filter @paper-viewer/core test` | 156 passed. |
| DB unit/static tests | `pnpm --filter @paper-viewer/db test` | 90 passed, 178 DB-gated skipped. |
| Web tests | `pnpm --filter @paper-viewer/web test` | 1140 passed, 242 DB-gated skipped. |
| Journey DB tests | `JOURNEY_TEST_DATABASE_URL=… vitest run lib/journey.db.test.ts` | 10 passed on fresh PostgreSQL. |
| Journey route tests | `vitest run 'app/api/w/[workspaceId]/journey/route.test.ts'` | 6 passed. |
| Type checking/lint | `pnpm -r lint` | All workspaces passed. |
| Prisma schema | `prisma validate` | Valid. |
| Migration parity | `prisma migrate diff --from-url <test-db> --to-schema-datamodel … --exit-code` | No difference. |
| Production build | `pnpm --filter @paper-viewer/web build` | Succeeded; `/w/[workspaceId]/journey` present. |

**Fresh disposable database used:** `paper_viewer_wf1_test` (created, all
migrations applied, dropped/recreated only for verification). The main local
database was not reset or altered by this work.

---

## 13. Implemented / not implemented classification

### Implemented and tested
- Persisted Journey paths and ordered canonical nodes.
- Shared-node derivation without duplicate canonical resources.
- Path color assignment and owner-only mutation.
- Resource-level re-authorization for Paper/Task/Topic/Report/Finding.
- D-02 filtering and Library access filtering on read and add.
- Cross-Workspace rejection.
- Path archive/restore and owner-only archived visibility.
- Journey Workstation page, team lens, inspector, add/status/move/remove.
- Workspace-authoritative route and Workspace-switching behavior.
- Activity events for Journey mutations.

### Implemented but not fully verified
- Responsive visual behavior across all six named breakpoints. The layout is
  responsive by construction and the production build succeeds, but no
  Playwright screenshot pass was run in this session.
- Browser keyboard traversal of the new canvas beyond native button/select
  semantics. No browser session was available; the DOM uses semantic lists,
  buttons, labels, and `aria-pressed`.

### Planned but not implemented
- Explicit `JourneyStep` branching/merge edges. Paths are ordered trajectories.
- `ResearchQuestion`, `KnowledgeRelation`, `TimeEntry`, task-project link.
- Task/Project detail routes and full Task/Project Manager tables.
- Journey actions that create canonical work directly from a node.
- Global search and command palette.
- Graph/timeline view modes beyond ordered list and team lens.

### Blocked by product decision
- Private paths (`UQ-07`).
- Journey membership/multiplicity (`UQ-01`).
- Project membership (`ADR-005` / `UQ-14`; explicitly excluded from Project Manager V1 by `PD-PM-02`).

### Resolved after this log was first written
- Task-project association (`UQ-04`) — approved by `PD-PM-01`, not implemented.
- Manager definition/scope (`UQ-02`) — resolved by `PD-PM-02`, not implemented.
- Project Manager IA/routes (`UQ-05`) — resolved by `PD-PM-03`, not implemented.
- Project Manager versus T3-4a sequencing (`PM-Q25`) — resolved by `PD-PM-06`.

---

## 14. Known limitations

- The Journey node query is not paginated per path. It is suitable for an MVP
  but a very large path should gain a bounded window before scale testing.
- A path owner who loses read access to a canonical entity no longer sees that
  node and cannot remove it through the UI. The server still accepts an opaque
  node-id removal without re-authorizing the canonical entity, but there is no
  discovery surface for hidden memberships. Canonical hard deletion can leave an
  orphan membership row; cleanup requires a future owner-safe lifecycle surface
  or reconciliation job.
- Shared-node grouping is read-time; there is no persisted `JourneyNode` and
  therefore no stable shared-node URL yet.
- The ordered path is not a full branch/merge trajectory graph. PD-10's
  separation from `TaskDependency` is preserved, but branch semantics are
  deferred.
- Task/Topic/Report/Finding inspector links currently point to existing
  surfaces because the corresponding detail routes do not exist yet.

---

## 15. Next recommended action

The approved next implementation workstream is **Project Manager V1**, not
WF-2.1 and not T3-4a. The contract is
`docs/architecture/PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`.

Recommended order:

1. **Project Manager V1** — nullable `ResearchTask.projectId`, Workspace Project
   list/detail routes, project task composition, derived progress, project
   activity, and server-enforced archive/delete policy. Implemented 2026-12-08;
   independent acceptance is the next gate. See §16 and
   `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` §17.
2. **Independent acceptance of Project Manager V1** — a separate audit mission.
3. **T3-4a** — the page-aware `unpdf` extraction worker, unchanged in scope.
   It resumes as the next **document-intelligence** task after Project Manager
   V1 is accepted.
4. **WF-2.1 Journey strengthening** remains a separate proposed track. It is not
   a prerequisite for Project Manager and is not authorized ahead of it by
   `PD-PM-06`.
5. After those, continue the Phase 3 sequence (T3-4b, T3-5, T3-5a, T3-6, …).

The existing Journey limitations in §14 remain accurate and are not resolved by
the Project Manager decision package.

---

## 16. Approved sequencing — Project Manager before T3-4a

**Authority:** `PD-PM-06`, `PD-PM-01`–`PD-PM-05`; `WF-0` §5A.

### 16.1 Sequence

| Position | Workstream | Status | Dependency rationale |
|---:|---|---|---|
| 0 | WF-3A Task Manager | **Accepted** at `e1e4e3b` | Provides the canonical task service, detail surface, progress, activity, and tenant-isolation pattern Project Manager reuses. |
| 1 | Project Manager V1 | **Implemented 2026-12-08; independent acceptance pending** | Depends only on the accepted Task Manager and the existing flat Project model. The task association is additive and Workspace-scoped. |
| 2 | T3-4a page-aware `unpdf` extraction worker | **Approved scope preserved; not implemented** | Independent document-intelligence workstream; it does not depend on Project Manager and Project Manager does not depend on it. |
| 3+ | T3-4b, T3-5, T3-5a, T3-6, … | Unchanged roadmap | Resume the Phase 3 sequence after T3-4a. |

**Project Lead note (2026-12-08):** `PD-PM-07`–`PD-PM-10` add the optional
per-Project Lead responsibility to Project Manager V1. This does not change the
sequence, dependencies, or T3-4a scope; it is part of the same V1 contract in
`PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`. It is not a Workspace role and does
not add a `ProjectMember` system.

### 16.2 Why this order is safe

- Project Manager reuses the accepted `ResearchTask` model and service; it does
  not modify Task lifecycle, assignment, dependencies, deliverables, or
  draft-safety behavior.
- The only schema change is one nullable `ResearchTask.projectId` plus indexes
  and a composite FK; existing Tasks remain valid with `projectId = NULL`.
- T3-4a is backend document extraction and has no dependency on Project,
  Project Manager, or task-project association.
- Reordering does not change T3-4a's technical scope: no new worker process, no
  second queue, no schema migration, and no entity extraction.

### 16.3 Authorization boundary

- Project Manager V1 source, schema, migration, API and UI were authorized by the
  separate implementation mission that recorded its evidence in
  `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` §17. That mission is complete; its
  independent acceptance is still pending.
- T3-4a is not deleted, deferred indefinitely, or reduced in scope.
- WF-2.1 Journey strengthening is not promoted ahead of Project Manager.
- No `ProjectMember`, project role, Project Journey node, direct
  report/finding project FK, project time field, or duplicate task/project model
  was authorized or implemented.

---

*This log is updated after each completed phase.*
