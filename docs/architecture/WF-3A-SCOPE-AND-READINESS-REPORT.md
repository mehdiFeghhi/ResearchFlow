# WF-3A — Workspace Task Manager Scope and Readiness

**Status:** `IMPLEMENTATION AUTHORIZED` — this report defines the coherent next increment and is followed by an implementation report.
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Baseline branch / HEAD:** `feat/t3-3-chunk-persistence` / `b6c3ad06107d47feed379390a6061900489ea99d`
**Authority:** `PD-05` / `PD-08` / `PD-11` in `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md`, the approved Workstation plan, and the product/UX direction in `docs/product/`.

---

## 1. Why this is the next workstream

The Journey foundation and its bounded-read hardening are implemented and
accepted with documented limitations. The active Workstation plan explicitly
names the next product-value phase as Task Management over the canonical
`ResearchTask` aggregate, table-first, with the task-project association left
isolated until `UQ-04` is decided.

The approved product decisions support this ordering:

| Decision | Requirement |
|---|---|
| `PD-01` | The Workstation is the composition layer, not a second data store. |
| `PD-05` | Task Manager and Project Manager are structured management interfaces over canonical entities. |
| `PD-08` | Task and Project management interfaces are primarily table-oriented. |
| `PD-11` | No duplicate Task, Project, Paper, or Deliverable model. |

The task domain already has complete persistence, service, and API layers for
lifecycle, assignment, dependencies, deliverables, progress, and activity. The
missing product increment is a Workspace-authoritative management surface and a
real detail surface that composes those canonical capabilities. No new task,
project, or deliverable model is needed.

## 2. Current state after WF-2.1

Implemented:

- Canonical `ResearchTask` with `TODO/IN_PROGRESS/BLOCKED/DONE/CANCELLED`.
- Single active assignment with history and membership validation.
- Workspace-scoped acyclic dependencies with cycle detection.
- Typed deliverables anchored to Paper, Annotation, Topic, or Text.
- Server-computed overdue, progress, and bounded cursor listing.
- Workspace-scoped APIs for create/read/update/transition/archive,
  assignment, dependencies, and deliverables.
- A session-default `/tasks` board/list panel with inline detail.

Gaps relevant to this increment:

- No Workspace-authoritative Task destination.
- No table-first structured management surface.
- No focused task detail surface or stable task selection URL.
- No task-scoped activity feed exposed through the Workspace route.
- No task search across the bounded list.
- Task discussions exist in schema/API but are not exposed on a task surface.
- Journey task nodes link to the generic `/tasks` route, losing Workspace
  context.

## 3. Scope

### 3.1 In scope

1. **Workspace-authoritative route** `/w/[workspaceId]/work/tasks` with loading
   and error states, resolved from the route Workspace on the server.
2. **Table-first Work surface** over the existing `ResearchTask` list API with:
   - status, priority, assignee, overdue, archived, and text filters;
   - progress rollups;
   - bounded cursor pagination and load-more;
   - table, list, and board presentation;
   - permission-aware actions.
3. **Focused task detail surface** selected by `?task=<id>` within the same
   management page. It is not a separate canonical detail route; task detail
   routes remain `PROPOSED` per the `PD-05` decision boundary.
4. **Task detail composition**: overview, edit, status transitions,
   assignment, dependencies, deliverables, discussion, and activity.
5. **Task-scoped activity API** under `/api/w/[workspaceId]/research-tasks/[taskId]/activity`.
6. **Server-side task search** added to the existing bounded task list and
   progress queries.
7. **Journey integration**: task nodes open the Workspace Task surface at the
   selected task instead of the generic session route.
8. **Authorization, tenancy, archived-workspace, and archived-task behavior**
   consistent with the existing services.
9. **Localization** (English/Simplified Chinese), unit/route/database tests,
   Playwright coverage, and documentation.

### 3.2 Out of scope

- A canonical separate task detail route (`PD-05` says `PROPOSED`).
- Project Manager and task-project association (`UQ-04`, `UQ-05`, `UQ-06`).
- New task, project, assignment, dependency, deliverable, discussion, or
  activity models.
- Multi-assignee, reviewer/approval workflow, or new roles.
- Time tracking, knowledge graph, AI, and Document Intelligence pipeline work.
- Changes to the canonical authorization predicates.

## 4. Architectural decisions

| ID | Decision | Rationale |
|---|---|---|
| `WF3A-01` | The canonical Task Manager surface lives at `/w/[workspaceId]/work/tasks`; the legacy `/tasks` route remains for session-default compatibility. | New Workstation routes must resolve the route Workspace authoritatively. |
| `WF3A-02` | Task selection is URL state (`?task=<id>`), not a separate detail route. | Satisfies stable selection and deep links without crossing the `PD-05` boundary that keeps detail routes `PROPOSED`. |
| `WF3A-03` | Filters and pagination are URL-persisted and server-rendered; the existing client panel remains the interactive list engine. | Shareable state, back/forward behavior, and reuse of tested API behavior. |
| `WF3A-04` | Task search is a bounded `contains` predicate over title/description, applied identically to the list and progress rollups. | Keeps counts truthful without adding schema or indexes. |
| `WF3A-05` | Task-scoped activity is read through a Workspace-scoped endpoint after the task is re-verified in that Workspace. | Avoids the session-default global activity endpoint and preserves tenancy. |
| `WF3A-06` | Detail actions reuse the existing canonical routes and predicates; the UI only hides actions the viewer cannot perform. | No second authorization model. |
| `WF3A-07` | Discussions reuse the existing `DiscussionThread` with a `TASK` anchor. | The schema/API already supports task anchors; this exposes approved capability. |
| `WF3A-08` | Cross-surface refresh uses a same-tab custom event plus `router.refresh()`. | Keeps the selected inspector and the list/progress consistent without a second store. |
| `WF3A-09` | No schema or migration change. | All required persistence exists. |

## 5. Security invariants

1. The route Workspace is authoritative; there is no session-default fallback in
   `/w/[workspaceId]/...`.
2. Every API route re-resolves a live ACTIVE membership.
3. Task reads remain Workspace-wide for active members; writes keep the existing
   creator/assignee/OWNER/ADMIN predicates.
4. The selected task is re-queried with `workspaceId`; a foreign or missing id is
   not found and does not render a leak.
5. Task activity is filtered by `workspaceId` and the verified task id.
6. Deliverable anchors are filtered by the existing Library access resolver.
7. D-02 visibility is unchanged; this increment adds no new personal content
   surface.
8. Archived Workspaces stay read-only; archived tasks stay readable but
   non-mutable.
9. No task title, description, deliverable text, discussion body, or attachment
   is added to Activity metadata.

## 6. Acceptance criteria

- `/w/[ws]/work/tasks` renders only for an authorized member and never falls
  back to another Workspace.
- A member can filter, search, paginate, and switch table/list/board
  presentation.
- A selected task shows its canonical status, priority, due date, creator,
  assignee, dependencies, deliverables, discussion, and activity.
- Permitted mutations work through the existing APIs; forbidden actions are not
  offered.
- A task from another Workspace or a hidden resource does not appear and does
  not produce a distinguishable existence leak.
- Task activity is Workspace-scoped and paginated.
- Journey task nodes open the Work surface with the task selected.
- Existing task, Journey, discussion, activity, and authorization tests remain
  green.
- Type checking, Prisma validation, migration parity, and production build pass.
- No schema/migration change is introduced.

## 7. Verification plan

| Layer | Plan |
|---|---|
| Pure helpers | Task URL state, view parsing, activity label/metadata helpers. |
| Service/database | Search predicate parity, activity tenancy/order/cursor, task detail authorization. |
| Routes | Task activity route validation, authorization, 404 semantics. |
| UI components | Existing task UI tests plus new helper tests. |
| Browser | Playwright: table render, filter/search, select task, owner/admin actions, non-owner controls, private content absence, 390 px. |
| Regression | Core, db, web, Journey DB/route, discussions, lint, Prisma, migration diff, build. |

Database tests use disposable PostgreSQL databases whose names contain `test`;
the development database is never reset or mutated.

---

*This scope report is followed by `WF-3A-TASK-MANAGER-IMPLEMENTATION-REPORT.md`
after implementation and verification.*
