# Project Manager V1 — Implementation Scope and Contract

**Document type:** Implementation contract for a future, separately authorized mission
**Status:** `APPROVED CONTRACT` — **implementation is NOT authorized by this document**
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Baseline branch / HEAD:** `feat/t3-3-chunk-persistence` / `e1e4e3ba0b8dbbeb89f1e138527e9f7ba29d36f2` (WF-3A accepted)
**Authority:** `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` §5A (`PD-PM-01`–`PD-PM-06`) plus the existing canonical architecture in `PD-05`, `PD-08`, `PD-11`, `ADR-004`, `ADR-005`, `D-20`, and the accepted WF-3A Task Manager.
**Readiness basis:** `docs/architecture/PROJECT-MANAGER-READINESS-AND-ARCHITECTURE-ASSESSMENT.md` (verdict `READY`, 2026-12-07).

> **Authorization rule.** This contract defines what a future Project Manager V1
> implementation must build, and what it must not build. It authorizes no source,
> schema, migration, API, route, component, test, commit, or push in the mission
> that produced it. A separate implementation mission must explicitly cite this
> document and the six `PD-PM` decisions before writing code.

---

## 1. Purpose and status

Project Manager V1 turns the existing flat, Workspace-owned `Project` into a
structured management surface that composes canonical `Project`,
`WorkspacePaper`, `LibraryResourceProject`, `ResearchTask`, and `Activity`
records. It adds one optional Task-to-Project association and a
Workspace-authoritative Project list/detail experience.

It does **not** create a new project model, a new task model, a ProjectMember
system, a project Journey node, project-specific time tracking, or a second task
management surface.

| Item | Status |
|---|---|
| Product decisions `PD-PM-01`–`PD-PM-06` | `APPROVED` |
| V1 implementation contract (this document) | `APPROVED` |
| `ResearchTask.projectId` schema | **NOT IMPLEMENTED** |
| Project list/detail routes | **NOT IMPLEMENTED** |
| Project activity events | **NOT IMPLEMENTED** |
| Task Manager project filter/badge | **NOT IMPLEMENTED** |
| Project Manager implementation authorization | **PENDING — separate mission** |

---

## 2. Approved decision inputs

| Decision | Contract effect |
|---|---|
| `PD-PM-01` | `ResearchTask` remains canonical; zero-or-one nullable Project association; Workspace-scoped composite FK; no duplicate `ProjectTask` model. |
| `PD-PM-02` | Any active member reads Projects; OWNER/ADMIN manage Projects; task creator/OWNER/ADMIN move Tasks; no `ProjectMember` or project role; server-side enforcement. |
| `PD-PM-03` | Canonical routes `/w/[workspaceId]/projects` and `/w/[workspaceId]/projects/[projectId]`; no session-default fallback; preserve WF-3A Task Manager routes. |
| `PD-PM-04` | Archived Projects remain readable/retrievable, leave active selectors, reject new associations, preserve history. |
| `PD-PM-05` | Hard delete only for a completely empty, unreferenced Project; otherwise archive; database and service enforcement. |
| `PD-PM-06` | Project Manager V1 precedes T3-4a; T3-4a scope is preserved and follows. |

---

## 3. Scope summary

### 3.1 In scope

1. One nullable `ResearchTask.projectId` with a composite Workspace FK and
   supporting indexes; no backfill.
2. Project list and detail read models with derived task counts and
   visibility-filtered paper counts.
3. Project lifecycle: create, edit, archive, restore, archived retrieval, and
   empty-only delete.
4. Task creation with an optional Project, association, movement, and removal.
5. Task Manager project filter, project badge/column, and project selector.
6. Project lifecycle and task-association Activity events with privacy-safe
   metadata.
7. Workspace-authoritative Project list/detail UI at the approved routes.
8. Server-side authorization, tenant isolation, archive, delete, and
   concurrency enforcement.
9. Tests: unit, DB integration, API authorization, concurrency, pagination,
   Playwright, and WF-3A regression.

### 3.2 Out of scope

See §14. In summary: `ProjectMember`, project roles, duplicate Task/Project
models, direct Project ownership of Papers/Reports/Findings/Topics, Project
Journey nodes, time tracking, project templates, advanced reporting, the
secondary Project graph, and cross-Workspace Projects.

---

## 4. Product surfaces

### 4.1 Project List

**Route:** `/w/[workspaceId]/projects`

**Purpose:** A Workspace-authoritative, table-first list of Projects with
bounded search, filtering, pagination, derived progress, and role-appropriate
management controls.

#### Required behavior

- Resolve the route Workspace through the authoritative server context. No
  session-default fallback.
- Any active Workspace member may read the list.
- OWNER/ADMIN see create, edit, archive/restore, and eligible-delete controls.
- MEMBER sees read-only rows and may open a Project detail.
- Default view excludes archived Projects.
- An explicit archived filter can show archived Projects, which remain readable.
- Search is case-insensitive over Project name and description, bounded to 200
  characters.
- Pagination is bounded and cursor-based; no unbounded query.
- The list must not issue an N+1 query per Project for paper or task counts.

#### Required columns

| Column | Source | Notes |
|---|---|---|
| Project | `Project.name` + link to detail | Stable project ID in the link. |
| Status | `archived` | `Active` or `Archived`; no invented completed status. |
| Tasks | derived task counts | Total/active/completed; see §6.5. |
| Papers | visibility-filtered `WorkspacePaper` count | Uses the viewer's Library read scope. |
| Updated | `Project.updatedAt` | UTC instant rendered locally. |
| Actions | permission-derived | Open, Edit, Archive/Restore, Delete when eligible. |

No "owner/responsible researcher" column in V1; no durable Project owner field
exists and `createdById` is not a product owner concept.

#### Required states

- Loading: stable table skeleton or equivalent; no layout jump.
- Empty (no Projects): explanation and, for OWNER/ADMIN, a create action.
- Empty search result: clear query state and a reset action.
- Error: recoverable error state with retry.
- Archived Workspace: read-only list; mutations disabled.
- No access: the route Workspace is not accessible; standard Workspace denial.
- Long list: pagination with stable cursor and page-size cap.

#### Management controls

- Create Project: OWNER/ADMIN.
- Edit Project metadata: OWNER/ADMIN.
- Archive/Restore: OWNER/ADMIN.
- Delete: OWNER/ADMIN and only when the Project is completely empty and
  unreferenced; the UI must treat `canDelete` as advisory and the server as
  authoritative.
- MEMBER sees no management controls.

### 4.2 Project Detail

**Route:** `/w/[workspaceId]/projects/[projectId]`

**Purpose:** A bounded Project home that composes the Project overview, canonical
Tasks, visible Papers, and Project Activity without duplicating canonical
records.

#### Required sections

1. **Overview**
   - Project name, description, archived badge, created/updated metadata.
   - Derived task progress and task counts.
   - Visibility-filtered paper count and a link to the Library project scope.
   - Management actions permitted by role.
   - Delete is shown only when eligible; otherwise Archive is the offered action.

2. **Tasks**
   - Bounded table/list of canonical Tasks associated with this Project.
   - Rows open the accepted WF-3A Task Manager with the task selected
     (`/w/[workspaceId]/work/tasks?task=<taskId>`). No second task detail route.
   - "Create task" action pre-fills the Project.
   - Default excludes archived Tasks; archived Tasks remain available through the
     Task Manager, not silently deleted.
   - Project task filters, sorting, and pagination reuse the Task Manager service
     and URL conventions.

3. **Papers**
   - First bounded page of visible home-filed Papers using the existing
     `listLibraryCatalog({ projectId })` service.
   - Link to the existing Library project scope.
   - No paper content is copied into Project records.
   - No new Project-Paper join model; `WorkspacePaper.projectId` remains the
     home filing and `LibraryResourceProject` remains append-only reference
     history.

4. **Activity**
   - Project lifecycle events and task-association events.
   - Cursor-paginated, privacy-safe metadata (§8).
   - Archived Projects remain readable, including their historical Activity.

#### Archival presentation

- Archived Project detail displays an explicit archived badge and keeps all
  historical sections readable.
- New Task association is unavailable.
- Existing Tasks remain readable and link to the canonical Task Manager.
- Moving a Task out of the archived Project or unfiling it is available to an
  actor with task-edit authority.
- OWNER/ADMIN may edit metadata and restore; permissions are re-checked
  server-side.

### 4.3 States and accessibility

Every surface must define:

- empty, loading, partial-error, error, no-access, archived, and
  archived-Workspace states;
- one `<h1>`, landmarks, skip link, and accessible names;
- keyboard-operable table rows, row actions, filters, and pagination;
- visible focus and no keyboard trap;
- table headers and scope;
- contrast, target sizes, and reduced-motion respect;
- responsive behavior at 390, 640, 768, 1024, 1280, and 1440 px; the 390 px
  table uses contained horizontal scrolling rather than page-level overflow;
- English and Chinese message catalogs where the existing surface is localized.

---

## 5. Task integration

### 5.1 Operations

| Operation | Entry point | Required permission | Result |
|---|---|---|---|
| Create a Task in a Project | `POST /api/w/[workspaceId]/research-tasks` with `projectId` | `canCreateResearchTask` (active member) | New canonical Task with `projectId`; creator is the actor. |
| Create a standalone Task | Same endpoint without `projectId` | `canCreateResearchTask` | `projectId = NULL`; standalone Task remains valid. |
| Associate an existing eligible Task | `PATCH /api/w/[workspaceId]/research-tasks/[taskId]` with `projectId` | `canEditResearchTask(role, isCreator)` | Task moves from `NULL` to the Project. |
| Move a Task between Projects | Same PATCH with a different `projectId` | `canEditResearchTask` | One field update; from/to recorded in Activity. |
| Remove a Task from a Project | Same PATCH with `projectId: null` | `canEditResearchTask` | Task becomes standalone; no deletion. |

The current assignee does **not** gain project-move authority. Assignment keeps
its existing transition rights only. OWNER/ADMIN may move any Task in the
Workspace; a MEMBER may move only a Task they created.

### 5.2 Validation and side effects

For every create/associate/move/remove:

1. Resolve the authoritative route Workspace and require an active membership.
2. Require a writable Workspace; archived Workspaces reject all writes.
3. Resolve the Task in the route Workspace. A foreign or missing Task returns
   `404 TASK_NOT_FOUND`.
4. If `projectId` is non-null, resolve the Project in the route Workspace. A
   foreign or missing Project returns `404 PROJECT_NOT_FOUND`.
5. If the Task is archived, reject the change with `409 TASK_ARCHIVED`; archived
   Tasks are historical and read-only.
6. If the destination Project is archived and the association is new or a move,
   reject with `409 PROJECT_ARCHIVED`.
7. Removing an association (`projectId: null`) or moving out of an archived
   Project is allowed for an authorized actor.
8. If the requested `projectId` equals the current `projectId`, treat the call as
   an idempotent no-op; return the current Task without a duplicate Activity
   event.
9. Update only `ResearchTask.projectId`. Preserve title, description, status,
   priority, due date, creator attribution, assignment history, dependencies,
   deliverables, discussions, and Library references.
10. Emit exactly one project association Activity event when the value actually
    changes (§8).
11. Return the canonical Task DTO with a nullable `project` summary.
12. Refresh the Project and Task Manager surfaces through the existing
    source-aware task change event and a Project data revalidation; do not create
    a second client store.

Cross-project Task dependencies remain allowed: they are work dependencies, not
Project membership. A Task moving between Projects does not delete or rewrite
dependencies, deliverables, assignments, or discussions.

### 5.3 Task DTO extension

The existing Task DTO gains:

```ts
type ResearchTaskProjectSummary = {
  id: string;
  name: string;
  archived: boolean;
};

type ResearchTaskDto = {
  // ...existing fields...
  projectId: string | null;
  project: ResearchTaskProjectSummary | null;
};
```

A Task with `projectId = NULL` returns `projectId: null` and `project: null`.
No other Task field changes meaning.

### 5.4 Task filters

`ResearchTaskFilters` gains an optional `projectId`:

- `GET /api/w/[workspaceId]/research-tasks?projectId=<projectId>` returns the
  Project's Tasks.
- The Project must belong to the route Workspace; foreign/missing IDs return
  `404 PROJECT_NOT_FOUND`.
- An archived Project is still filterable so its historical Tasks remain
  readable.
- The filter composes with the existing status, priority, assignee, search,
  archived, cursor, and limit filters.
- The Task Manager accepts `?project=<projectId>` as the UI filter alias and
  links to the canonical Task Manager with the Project selected.

---

## 6. Data model

### 6.1 ResearchTask association

Add to `ResearchTask`:

```prisma
projectId String?

project Project? @relation(
  fields: [workspaceId, projectId],
  references: [workspaceId, id],
  onDelete: Restrict
)
```

Add to `Project`:

```prisma
tasks ResearchTask[]
```

`Project` already has `@@unique([workspaceId, id])`, which is the composite anchor
for the FK. `ResearchTask` already has `@@unique([workspaceId, id])`.

### 6.2 Foreign-key strategy and Workspace integrity

- The FK is composite: `(workspaceId, projectId) -> Project(workspaceId, id)`.
- A Project from another Workspace cannot be referenced even if a request
  supplies its ID. The database rejects it before the application can accept it.
- `onDelete: Restrict` prevents a Project with Tasks from being hard-deleted.
- `projectId` is nullable; `NULL` is the normal standalone-Task state.
- No polymorphic association, no tags, no JSON, and no duplicate `ProjectTask`
  model.

### 6.3 Required indexes

```prisma
@@index([workspaceId, projectId, createdAt])
@@index([workspaceId, projectId, archivedAt, status])
```

The first supports bounded Project Task pages and stable ordering. The second
supports derived progress rollups. Existing `Project`
`@@index([workspaceId, archived, sortOrder])` and `WorkspacePaper`
`@@index([workspaceId, projectId])` remain.

### 6.4 Migration behavior

- One additive migration adds the nullable column, the composite FK, and the two
  indexes.
- No backfill: every existing `ResearchTask` keeps `projectId = NULL`.
- No data is rewritten, renamed, or deleted.
- The migration must be applied to a disposable PostgreSQL database and checked
  with `prisma migrate diff` for schema parity.
- Existing Tasks remain valid and readable before and after the migration.
- Old clients that omit `projectId` continue to work; the field is optional.

### 6.5 Progress derivation

Project progress is derived from canonical `ResearchTask` records. There is no
persisted percentage, score, or independently editable progress field.

Use the existing canonical semantics:

- active = `TODO`, `IN_PROGRESS`, `BLOCKED` (`RESEARCH_TASK_ACTIVE_STATUSES`);
- completed = `DONE`;
- cancelled = `CANCELLED`;
- overdue = active with `dueAt < now`, using the existing
  `isResearchTaskOverdue` behavior;
- total = non-archived Tasks by default;
- archived Tasks are excluded from default progress and remain readable through
  the Task Manager;
- unassigned = active Tasks with no active assignment, if displayed.

Project counts and the Project Task table must use the same filtered Task set, so
the Project Manager cannot disagree with the Task Manager for the same filters.
Use one aggregate/`groupBy` query per page, not N+1 queries.

### 6.6 Deletion constraints and the existing cascade gap

`WorkspacePaper.project` already uses `onDelete: Restrict`.
`ResearchTask.project` will use `onDelete: Restrict`.
`LibraryResourceProject.project` currently uses `onDelete: Cascade`. That is
weaker than `PD-PM-05` because a hard delete would erase append-only reference
history.

The V1 migration must change `LibraryResourceProject.project` to
`onDelete: Restrict` (or an equivalent database-enforced restriction) and the
service must count all `LibraryResourceProject` rows, including soft-removed
rows. This is a constraint change, not a data migration.

Deletion eligibility is: zero Tasks (including archived Tasks), zero
`WorkspacePaper` rows, zero `LibraryResourceProject` rows, and zero future
`TimeEntry` rows. Any nonzero dependent count returns
`409 PROJECT_NOT_EMPTY`.

### 6.7 Concurrent association changes

All association writes use one lock order:

1. per-Workspace transaction advisory lock:
   `pg_advisory_xact_lock(hashtext(workspaceId))`;
2. Project row `SELECT ... FOR UPDATE`;
3. Task row `SELECT ... FOR UPDATE`.

Project archive, restore, and delete use the same Workspace advisory lock and
lock the Project row before checking state or counting dependents. Paper filing
adds the Project row lock before checking `archived` and updating
`WorkspacePaper.projectId`, closing the existing paper-filing TOCTOU window.

Under this lock order:

- two moves serialize; the second observes the first result and records an
  accurate from/to pair;
- archive versus association serializes; an association that committed first
  leaves a preserved historical link, and an archive that committed first
  rejects the new association with `409 PROJECT_ARCHIVED`;
- delete versus association serializes; if the association wins, delete sees a
  dependent and returns `409 PROJECT_NOT_EMPTY`; if delete wins, the association
  sees a missing Project and returns `404 PROJECT_NOT_FOUND`;
- the same-target no-op is idempotent and emits no duplicate event.

---

## 7. Project lifecycle

### 7.1 States

```text
Project:  ACTIVE (archived = false)  <--restore--  ARCHIVED (archived = true)
               |                                        |
               +-------------- archive -----------------+
```

There is no `COMPLETED` status in V1. Archive is a scope lifecycle, not a Task
cancellation.

### 7.2 Operations

| Operation | Actor | Rules |
|---|---|---|
| Create | OWNER/ADMIN | Writable Workspace; name and description validation; no ProjectMember. |
| Edit metadata | OWNER/ADMIN | Name, description, sort order; allowed while archived; no new associations. |
| Archive | OWNER/ADMIN | Idempotent; hides from active selectors; preserves all records; emits Activity. |
| Restore | OWNER/ADMIN | Returns to active; re-enables new associations; emits Activity. |
| Read | Any active member | Active and archived Projects; archived retrieval by direct ID or archived filter. |
| Delete | OWNER/ADMIN | Only when completely empty and unreferenced; otherwise `409 PROJECT_NOT_EMPTY`; archive is the normal path. |

### 7.3 Archived Project behavior

- Readable and retrievable by direct ID.
- Excluded from default active selectors and pickers.
- Cannot receive a new Task association.
- Cannot accept new Project-scoped work.
- Existing Tasks, Deliverables, Activity, Papers, and Library references are
  preserved and readable.
- No cascade archive or deletion of Tasks.
- Existing Tasks continue under the canonical Task lifecycle and permissions;
  Project archive does not freeze them.
- Moving a Task out or unfiling it is allowed for an authorized actor.
- Restore returns the Project to active and re-enables association.
- No silent deletion or inaccessibility.

### 7.4 Historical preservation

- No Project operation deletes a Paper, Task, Deliverable, Discussion,
  Annotation, Report, Finding, topic, or Library reference.
- Project deletion is limited to a completely empty, unreferenced record.
- Activity rows survive Project deletion because Activity has no Project FK; the
  row records the project ID and actor snapshot only.
- Project archive does not change Library visibility or canonical resource
  ownership.

---

## 8. Activity and audit

### 8.1 Existing Activity architecture

Project events use the existing `Activity` table and `recordActivity` service.
They do not introduce a new event store. `Activity` already supports:

- `workspaceId`, `actorId`, optional `actorNameSnapshot`;
- `type`, `resourceType`, `resourceId`;
- sanitized `metadata` JSON;
- Workspace/type/resource indexes.

The existing task activity contract shows the required discipline: flat,
allowlisted metadata containing IDs, statuses, and tiny structural flags only.
No title, description, body, quote, path, URL, credential, or Project content is
admitted.

### 8.2 Required ActivityType additions

Add these enum values in the V1 migration:

- `PROJECT_CREATED`
- `PROJECT_UPDATED`
- `PROJECT_ARCHIVED`
- `PROJECT_RESTORED`
- `PROJECT_DELETED`
- `PROJECT_TASK_ASSOCIATED`
- `PROJECT_TASK_MOVED`
- `PROJECT_TASK_REMOVED`

No new table is required.

### 8.3 Event contract

| Event | `resourceType` | `resourceId` | Allowed metadata | When emitted |
|---|---|---|---|---|
| `PROJECT_CREATED` | `project` | project ID | — | Project created. |
| `PROJECT_UPDATED` | `project` | project ID | `fields` (e.g. `name,description,sortOrder`) | Metadata changed. |
| `PROJECT_ARCHIVED` | `project` | project ID | — | Active → archived. |
| `PROJECT_RESTORED` | `project` | project ID | — | Archived → active. |
| `PROJECT_DELETED` | `project` | project ID | — | Empty Project deleted. |
| `PROJECT_TASK_ASSOCIATED` | `project` | destination project ID | `taskId`, `toProjectId` | Task moves from no Project to a Project. |
| `PROJECT_TASK_MOVED` | `project` | destination project ID | `taskId`, `fromProjectId`, `toProjectId` | Task moves between Projects. |
| `PROJECT_TASK_REMOVED` | `project` | source project ID | `taskId`, `fromProjectId` | Task is unfiled. |

Metadata values are IDs or booleans only. Project names, descriptions, Task
titles, Paper titles, and user content are never copied into metadata. Actor
attribution uses the existing actor snapshot behavior.

### 8.4 AuditEvent

V1 does **not** require `AuditEvent` additions. Project lifecycle is product
collaboration activity, not a security audit event. If a later security policy
requires audit for Project deletion or role-sensitive actions, it must add
`AuditAction` values in a separate, explicitly authorized change. Do not
silently duplicate every Activity event into AuditEvent.

### 8.5 Visibility

- Any active Workspace member may read Project Activity.
- Archived Project Activity remains readable.
- Activity is Workspace-scoped; a foreign Workspace sees nothing.
- The feed must not reveal an inaccessible Project or Task through metadata.
- Counts and pagination are computed from the already-authorized set.

---

## 9. API contract

### 9.1 Shared conventions

- All routes are under `/api/w/[workspaceId]/...`.
- Resolve the route Workspace with `resolveApiWorkspace`; writes use
  `{ writable: true }`.
- Role checks are server-side and use the existing core predicates.
- Request bodies use strict Zod schemas.
- Foreign or missing IDs return uniform 404 semantics; never an existence oracle.
- Archived Workspace writes fail during context resolution.
- Pagination is bounded and cursor-based.
- Error responses use `{ error, code }` with the stable codes below.

| Code | HTTP | Meaning |
|---|---:|---|
| `INVALID_INPUT` | 400 | Malformed body, query, cursor, or limit. |
| `FORBIDDEN` | 403 | Authenticated but not authorized; or archived Workspace write. |
| `PROJECT_NOT_FOUND` | 404 | Missing or foreign Project. |
| `TASK_NOT_FOUND` | 404 | Missing or foreign Task. |
| `PAPER_NOT_FOUND` | 404 | Missing or foreign Paper. |
| `PROJECT_ARCHIVED` | 409 | New association into an archived Project. |
| `TASK_ARCHIVED` | 409 | Mutation of an archived Task. |
| `PROJECT_NOT_EMPTY` | 409 | Hard delete blocked by dependents. |

### 9.2 Endpoint summary

| Method | Route | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/w/[workspaceId]/projects` | `canViewProjects` | Bounded Project list with search, archived filter, cursor, counts. |
| `POST` | `/api/w/[workspaceId]/projects` | `canManageProjects` | Create Project. |
| `GET` | `/api/w/[workspaceId]/projects/[projectId]` | `canViewProjects` | Project overview DTO with derived counts and permissions. |
| `PATCH` | `/api/w/[workspaceId]/projects/[projectId]` | `canManageProjects` | Edit metadata, archive, restore. |
| `DELETE` | `/api/w/[workspaceId]/projects/[projectId]` | `canManageProjects` | Delete only an empty, unreferenced Project. |
| `GET` | `/api/w/[workspaceId]/projects/[projectId]/activity` | `canViewProjects` | Bounded Project Activity feed. |
| `GET` | `/api/w/[workspaceId]/research-tasks?projectId=…` | `canReadResearchTasks` | Canonical Task list filtered by Project. |
| `POST` | `/api/w/[workspaceId]/research-tasks` | `canCreateResearchTask` | Create Task with optional `projectId`. |
| `PATCH` | `/api/w/[workspaceId]/research-tasks/[taskId]` | `canEditResearchTask` | Edit Task and set/move/clear `projectId`. |
| `PATCH` | `/api/w/[workspaceId]/papers/[paperId]/project` | `canFilePaperToProject` | Existing paper filing; unchanged contract, lock hardened. |

No new Project-Paper endpoint is required. Project detail paper lists use the
existing `listLibraryCatalog({ projectId })` server service. No new Task detail
endpoint is required; Project Tasks link to the accepted Task Manager.

### 9.3 `GET /api/w/[workspaceId]/projects`

Query parameters:

| Parameter | Type | Default | Rules |
|---|---|---|---|
| `q` | string | — | Trimmed, max 200; case-insensitive name/description search. |
| `includeArchived` | boolean | `false` | `true`/`1` includes archived. A `status=archived` alias may be supported. |
| `cursor` | string | — | Opaque cursor; malformed → 400. |
| `limit` | integer | 25 | 1–100; capped server-side. |

Response `200`:

```ts
type ProjectListResponse = {
  projects: ProjectListRow[];
  nextCursor: string | null;
  limit: number;
};

type ProjectListRow = {
  id: string;
  name: string;
  description: string | null;
  archived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  paperCount: number;
  taskCounts: {
    total: number;
    active: number;
    completed: number;
    cancelled: number;
    overdue: number;
    unassigned: number;
  };
  canManage: boolean;
  canDelete: boolean;
};
```

Rules:

- Order: `archived asc`, `sortOrder asc`, `name asc`, `id asc`.
- Search and archived filter apply before pagination.
- `paperCount` uses `libraryResourceReadScopeWhere(viewerId)`.
- Task counts are one aggregate/groupBy for the page, not N+1.
- `canDelete` is advisory and derived from the same bounded aggregate (Tasks,
  Papers, Library references); it must not introduce a per-row query. DELETE
  re-checks under lock.
- No Project description is copied into Activity metadata by this endpoint.

### 9.4 `POST /api/w/[workspaceId]/projects`

Request:

```ts
type CreateProjectBody = {
  name: string;              // 1..1000 after trim
  description?: string | null; // max 2000
  sortOrder?: number;        // integer 0..1_000_000
};
```

Response `201`: `{ project: ProjectOverviewDto }`.

Rules: OWNER/ADMIN; writable Workspace; emits `PROJECT_CREATED`.

### 9.5 `GET /api/w/[workspaceId]/projects/[projectId]`

Response `200`:

```ts
type ProjectOverviewDto = {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  archived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  paperCount: number;
  taskCounts: {
    total: number;
    active: number;
    completed: number;
    cancelled: number;
    overdue: number;
    unassigned: number;
  };
  permissions: {
    canManage: boolean;
    canDelete: boolean;
    canAssociateTask: boolean;
  };
};
```

Rules: any active member; archived Projects are readable; foreign/missing →
`404 PROJECT_NOT_FOUND`; no unbounded relation include. `canAssociateTask` is
advisory: true for an active Project when the viewer has an active membership,
false for an archived Project; the Task endpoint remains authoritative.

### 9.6 `PATCH /api/w/[workspaceId]/projects/[projectId]`

Request:

```ts
type UpdateProjectBody = {
  name?: string;
  description?: string | null;
  archived?: boolean;
  sortOrder?: number;
};
```

At least one field is required. Response `200`: `{ project: ProjectOverviewDto }`.

Rules:

- OWNER/ADMIN; writable Workspace.
- `archived: true` on an active Project emits `PROJECT_ARCHIVED`.
- `archived: false` on an archived Project emits `PROJECT_RESTORED`.
- Repeating the current archived value is idempotent and emits no duplicate
  lifecycle event.
- Metadata edits emit `PROJECT_UPDATED` with field names only.
- Archive/restore lock the Project row before checking/applying state.
- Archived Projects may be renamed/described/reordered and restored.

### 9.7 `DELETE /api/w/[workspaceId]/projects/[projectId]`

Response `200`: `{ deleted: true }`.

Rules:

- OWNER/ADMIN; writable Workspace.
- Lock the Project row and count Tasks, WorkspacePapers,
  LibraryResourceProject rows, and future TimeEntry rows.
- Any dependent → `409 PROJECT_NOT_EMPTY`.
- Database `RESTRICT` is the second line of defence; map `P2003` to
  `PROJECT_NOT_EMPTY`.
- Emit `PROJECT_DELETED` before the row is removed; the Activity row survives.
- Never rely on UI eligibility.

### 9.8 `GET /api/w/[workspaceId]/projects/[projectId]/activity`

Query: `cursor` (opaque), `limit` (default 50, max 100).

Response `200`:

```ts
type ProjectActivityResponse = {
  activities: Array<{
    id: string;
    type: string;
    actor: { id: string | null; name: string; formerMember: boolean };
    metadata: Record<string, string | number | boolean | null> | null;
    createdAt: string;
  }>;
  nextCursor: string | null;
  limit: number;
};
```

Rules:

- Any active member; archived Project readable.
- `resourceType = "project"` and `resourceId = projectId`.
- Foreign/missing Project → `404 PROJECT_NOT_FOUND`.
- Cursor ordered by `(createdAt desc, id desc)`.
- Metadata normalized through an explicit allowlist; unknown keys dropped.

### 9.9 Task endpoints

`POST /api/w/[workspaceId]/research-tasks` body gains optional
`projectId?: string`. `PATCH /api/w/[workspaceId]/research-tasks/[taskId]` body
gains optional `projectId?: string | null`. `GET` gains optional `projectId`.
All other Task request/response fields keep their accepted WF-3A behavior.

Validation sequence and errors are those in §5.2 and §9.1. The Task response
adds the nullable `project` summary from §5.3.

### 9.10 Existing paper filing

`PATCH /api/w/[workspaceId]/papers/[paperId]/project` keeps its request/response
contract and permission. The implementation must add the Project row lock before
the `archived` check, matching the association lock order. No new filing model
is introduced.

---

## 10. UX and integration

### 10.1 Workspace navigation

- Add the Workspace-authoritative Projects entry pointing to
  `/w/[workspaceId]/projects`.
- Keep the legacy `/projects` path only as a migration fallback/redirect until
  the new route is accepted; it must not be the canonical implementation.
- Do not create a second navigation tree or a project silo.
- Preserve the accepted Journey and Task Manager destinations.

### 10.2 Task Manager integration

- Add a Project filter to `/w/[workspaceId]/work/tasks` via
  `?project=<projectId>`.
- Add a Project column or badge to task rows, using the canonical Task DTO.
- Add a Project selector to the Task detail inspector:
  - active Projects only for a new association;
  - the current archived Project remains visible for unfiling/moving out;
  - no selector for an archived Task.
- Creating a Task from a Project pre-fills the Project in the canonical create
  form.
- Reuse the existing source-aware `research-task-events` refresh; do not add a
  second client store.
- Do not duplicate Task status, assignment, dependency, deliverable, or
  draft-safety logic.

### 10.3 Research Journey integration

- Project remains **not** a `JourneyEntityType` and not a Journey node.
- Journey Task nodes continue to resolve to the accepted Task Manager.
- Adding a Task to a Project does not change Journey visibility.
- Project archive/delete does not break Journey Task links; a deleted Project
  only removes the Project row, never the Task.
- No Project Journey scope, color, path, or trajectory overlay in V1.

### 10.4 Paper filing and Library integration

- `WorkspacePaper.projectId` remains the single home filing.
- `LibraryResourceProject` remains append-only reference history.
- Project Manager does not create a `ProjectPaper` join model.
- Project paper counts and lists use the existing Library read scope.
- Filing/unfiling keeps the existing member curation rule and the existing API.
- A Project association never grants access to a Private or inaccessible Paper.

### 10.5 No duplicate task management

- Project Tasks are canonical `ResearchTask` rows.
- Project Task rows link to `/w/[workspaceId]/work/tasks?task=<taskId>`.
- No `/w/[workspaceId]/projects/[projectId]/tasks/[taskId]` route.
- No second Task table, status machine, assignment logic, dependency logic, or
  deliverable model.

---

## 11. Security and data integrity contract

### 11.1 Workspace isolation

- Every read and write resolves the route Workspace and requires a live ACTIVE
  membership.
- Every Project, Task, and Paper lookup is Workspace-qualified.
- Composite FKs make cross-Workspace Project association impossible.
- Foreign/missing IDs return uniform 404 semantics.
- No new Project route falls back to the session-default Workspace.

### 11.2 Role behavior

| Action | OWNER | ADMIN | MEMBER |
|---|---:|---:|---:|
| Read Project list/detail/activity | Yes | Yes | Yes |
| Create Project | Yes | Yes | No |
| Edit Project metadata / sort | Yes | Yes | No |
| Archive / restore Project | Yes | Yes | No |
| Delete eligible empty Project | Yes | Yes | No |
| File/unfile Paper (existing rule) | Yes | Yes | Yes |
| Create Task with Project | Yes | Yes | Yes (own Task) |
| Move own Task between Projects | Yes | Yes | Yes |
| Move another member's Task | Yes | Yes | No |
| View Project Activity | Yes | Yes | Yes |
| Project membership / roles | — | — | — (no ProjectMember in V1) |

### 11.3 Archived Workspace

- Reads may remain available under the existing rules.
- All Project and Task writes fail because `resolveApiWorkspace(...,
  { writable: true })` rejects an archived Workspace.
- No client-only disablement is accepted as the security boundary.

### 11.4 Archived Project

- Readable; excluded from active selectors.
- New Task association → `409 PROJECT_ARCHIVED`.
- New Project-scoped work → rejected.
- Existing Tasks stay readable; their canonical lifecycle continues.
- Move out/unfile is allowed.
- Metadata edit/restore is OWNER/ADMIN only.
- No cascade archive or deletion of Tasks.

### 11.5 Cross-Workspace rejection

Negative tests must cover:

- foreign Project ID in list/detail/update/delete;
- foreign Task ID in the Project Task section;
- foreign Project ID in Task create/update;
- foreign Task ID in a Project filter;
- foreign Paper ID in the Project Paper section;
- direct API calls that bypass UI hiding;
- archived Workspace mutations;
- former/disabled member sessions.

### 11.6 Deletion restrictions

- Service counts all dependents before delete.
- `ResearchTask.project` and `WorkspacePaper.project` use `RESTRICT`.
- `LibraryResourceProject.project` is hardened from `Cascade` to `Restrict`.
- `P2003` maps to `PROJECT_NOT_EMPTY`.
- The UI may hide the action, but the server and database are authoritative.

### 11.7 TOCTOU and concurrency

- Use the lock order in §6.7 for association, archive/restore, delete, and paper
  filing.
- Lock the Project row before checking `archived`.
- Lock the Task row before updating `projectId`.
- Use one lock order everywhere to avoid deadlocks.
- Concurrency tests must race archive vs association and delete vs association.
- The existing paper-filing path receives the same Project lock because `D-20`
  requires no new filings after archive.

### 11.8 Activity metadata

- IDs, statuses, booleans, and field names only.
- No Project name, description, Task title, Paper title, quote, body, URL, path,
  credential, or personal content.
- Actor snapshot follows the existing D-11 behavior.
- Foreign Workspace Activity is never returned.

### 11.9 Canonical resource authorization

- Project access is not Paper access.
- Project access is not annotation/report/finding/discussion access.
- Project association never widens Library visibility.
- OWNER/ADMIN gain no automatic `PERSONAL` content access.
- Project counts, task counts, and Activity are computed from the authorized
  set, not the full table.

### 11.10 No weaker authorization path

The implementation must use the same or stronger authorization than the accepted
WF-3A Task Manager:

- route Workspace resolution;
- server-side role and task predicates;
- Workspace-qualified queries;
- composite tenant FKs;
- uniform 404 semantics;
- activity metadata allowlists;
- archived-task/workspace write rejection.

---

## 12. Implementation phases

Each phase is additive, independently reviewable, and independently verifiable.
Do not collapse phases into one unreviewable change.

### Stage 1 — Schema, enums, and pure domain rules

**Objective:** Add the approved association and event vocabulary without changing
behavior.

**Scope:**
- Add nullable `ResearchTask.projectId`, `Project.tasks`, composite FK,
  `onDelete: Restrict`, and the two indexes.
- Change `LibraryResourceProject.project` from `Cascade` to `Restrict`.
- Add the eight `PROJECT_*` `ActivityType` values.
- Add pure helpers in `packages/core`:
  - project list/search validation;
  - task-project association permission wrapper;
  - archived-project association rule;
  - progress bucket reuse;
  - Activity metadata allowlist.
- No backfill.

**Dependencies:** approved V1 contract; WF-3A accepted.
**Likely files/domains:** `packages/db/prisma/schema.prisma`, a new additive
migration, `packages/core/src/projects.ts` (or equivalent), core tests.
**Schema/API/UI:** schema and enums only; no API/UI.
**Security:** composite Workspace FK; `RESTRICT`; no cross-Workspace data.
**Tests:** migration on disposable DB; existing Tasks `projectId = NULL`; FK
rejects cross-Workspace; delete with Tasks/references rejected; enum validation.
**Acceptance:** `prisma validate`; migration applies cleanly; schema parity check;
existing tests still pass.
**Complexity:** MEDIUM.
**Exit:** reviewed additive migration and pure tests; no behavior change.

### Stage 2 — Project read services and lifecycle APIs

**Objective:** Deliver the Project list/detail read models and lifecycle writes.

**Scope:**
- Cursor list with `q`, archived filter, bounded limit, stable order.
- Visible paper count and derived task counts without N+1.
- Project overview DTO and permissions.
- Create/edit/archive/restore.
- Empty-only delete with lock and dependent counts.
- Project Activity read API and metadata normalizer.
- Project lifecycle Activity emission.

**Dependencies:** Stage 1.
**Likely files/domains:** `apps/web/lib/projects.ts`,
`apps/web/lib/project-api.ts`, project route handlers, activity helper, tests.
**Schema/API/UI:** no schema; new/extended Project APIs.
**Security:** OWNER/ADMIN writes; workspace-wide reads; uniform 404; archived
Workspace write rejection; lock order.
**Tests:** permissions matrix; foreign IDs; search/pagination; counts; archive
idempotency; delete refusal; activity metadata; concurrency archive/delete.
**Acceptance:** API contract in §9 passes; no unbounded query; no content in
metadata.
**Complexity:** HIGH.
**Exit:** Project APIs accepted independently of UI.

### Stage 3 — Task association service and API

**Objective:** Implement create/associate/move/remove without changing canonical
Task behavior.

**Scope:**
- Extend Task create/update/detail/list DTOs and filters.
- `setResearchTaskProject` with workspace advisory lock, Project lock, Task lock,
  archive checks, no-op idempotency, and one Activity event.
- Preserve assignment, dependencies, deliverables, discussions, and draft safety.
- Refresh via existing task events.
- Harden the existing paper-filing lock.

**Dependencies:** Stage 1; Stage 2 for Project lookup/activity.
**Likely files/domains:** `apps/web/lib/research-tasks.ts`,
`apps/web/lib/research-task-activity.ts`, task route handlers,
`apps/web/lib/projects.ts` (paper lock), tests.
**Schema/API/UI:** no schema; extended Task APIs.
**Security:** `canEditResearchTask`; no assignee move right; archived Task/Project
rejection; cross-Workspace 404; concurrency.
**Tests:** create with/without Project; associate/move/unfile; archived
source/destination; foreign IDs; concurrent move; activity from/to; WF-3A
regression.
**Acceptance:** §5 and §9.9 pass; no Task field changes meaning.
**Complexity:** HIGH.
**Exit:** Task association accepted before Project UI depends on it.

### Stage 4 — Project List UI

**Objective:** Deliver the Workspace-authoritative Project list.

**Scope:**
- `/w/[workspaceId]/projects` page and components.
- Table, search, archived filter, pagination, counts, row actions.
- Create/edit/archive/restore/delete flows.
- Empty/loading/error/archived/no-access states.
- Localization and 390 px behavior.

**Dependencies:** Stage 2.
**Likely files/domains:** new route tree under `apps/web/app/w/[workspaceId]/projects`,
Project Manager components, message catalogs, UI tests.
**Schema/API/UI:** UI only.
**Security:** no client-trusted authorization; actions hidden only as a courtesy.
**Tests:** component/UI tests; Playwright list flows; accessibility basics.
**Acceptance:** list contract and states pass at desktop and mobile widths.
**Complexity:** MEDIUM.
**Exit:** list accepted; detail route not required yet.

### Stage 5 — Project Detail UI and Task integration UI

**Objective:** Deliver the Project home and connect it to the canonical Task
Manager.

**Scope:**
- `/w/[workspaceId]/projects/[projectId]` page.
- Overview, Tasks, Papers, Activity sections.
- Project Task table links to the accepted Task Manager.
- Create Task from Project; move/unfile from the canonical selector.
- Task Manager Project filter/column/selector.
- Archived read-only/association-restricted states.

**Dependencies:** Stages 2–4.
**Likely files/domains:** project detail route/components, Task Manager
components, message catalogs, Playwright tests.
**Schema/API/UI:** UI only.
**Security:** re-check server responses; do not infer permission from UI.
**Tests:** detail sections; task create/move; archived Project; paper visibility;
activity; mobile.
**Acceptance:** §4.2, §5, and §10 pass; no duplicate task detail.
**Complexity:** MEDIUM/HIGH.
**Exit:** end-to-end Project Manager V1 usable.

### Stage 6 — Hardening and acceptance

**Objective:** Prove the contract and protect accepted behavior.

**Scope:**
- Full authorization matrix and negative tests.
- Concurrency races: archive vs association, delete vs association, paper filing
  vs archive.
- Pagination/search bounds and count parity.
- Activity metadata audit.
- WF-3A regression suite.
- Playwright desktop/mobile acceptance.
- Documentation and final change audit.

**Dependencies:** Stages 1–5.
**Likely files/domains:** test suites, docs, no new product surface.
**Schema/API/UI:** none expected; fix-only.
**Security:** no P0/P1 security or integrity finding.
**Tests:** all suites green; disposable DB migration; build; typecheck.
**Acceptance:** §13 acceptance criteria all pass.
**Complexity:** MEDIUM.
**Exit:** independent acceptance; implementation report.

---

## 13. Acceptance criteria

Project Manager V1 is accepted only when all of the following are demonstrably
true.

### 13.1 Tenant and authorization

1. Every Project route resolves the explicit route Workspace; no session-default
   fallback exists on the new pages or APIs.
2. A foreign or missing Project ID returns `404 PROJECT_NOT_FOUND` uniformly in
   list/detail/update/delete/activity/task-filter paths.
3. A foreign or missing Task ID returns `404 TASK_NOT_FOUND` uniformly.
4. A foreign or missing Paper ID in Project filing/reading returns the existing
   uniform not-found semantics.
5. OWNER/ADMIN can create, edit, archive, restore, and delete eligible Projects;
   MEMBER can read and receives no management action.
6. A MEMBER can move only a Task they created; the current assignee cannot move
   a Task merely by being assigned.
7. Archived Workspace writes are rejected server-side, including direct API
   calls that bypass UI hiding.
8. No `ProjectMember`, project role, project invitation, or project-level
   privacy exists.

### 13.2 Task-project association

9. A Task can be created with a Project and without a Project.
10. A standalone Task remains valid and visible; `projectId = NULL` is normal.
11. An existing eligible Task can be associated with a Project, moved between
    active Projects, and unfiled.
12. A Task can never belong to more than one Project.
13. A cross-Workspace Project association is rejected at the database boundary
    and by the API, even with manipulated request IDs.
14. A new association or move into an archived Project returns
    `409 PROJECT_ARCHIVED`.
15. Moving out of an archived Project or unfiling is allowed.
16. An archived Task cannot be moved, associated, or unfiled.
17. Repeated association to the same Project is an idempotent no-op with no
    duplicate Activity event.
18. Assignment, creator attribution, dependencies, deliverables, discussions, and
    draft safety are preserved through association changes.
19. Cross-project Task dependencies remain valid.
20. Project and Task Manager views refresh consistently after a change.

### 13.3 Data integrity

21. Existing Tasks migrate without data loss; every pre-existing Task has
    `projectId = NULL` after the additive migration.
22. The composite FK `(workspaceId, projectId) -> Project(workspaceId, id)` exists
    and is enforced.
23. `ResearchTask.project` and `WorkspacePaper.project` use `RESTRICT`.
24. `LibraryResourceProject.project` no longer cascades on Project delete.
25. Deleting a Project with Tasks, Papers, or Library references returns
    `PROJECT_NOT_EMPTY`; archive remains available.
26. Deleting a completely empty, unreferenced Project succeeds for OWNER/ADMIN
    and emits `PROJECT_DELETED`.
27. No duplicate `ProjectTask`, Task, Project, Paper, Deliverable, or Time model
    exists.
28. No persisted Project progress field exists; progress is derived from
    canonical Tasks.

### 13.4 Lifecycle and history

29. An archived Project remains readable and retrievable by direct ID and
    archived filter.
30. An archived Project is excluded from the default active list and active
    selectors.
31. An archived Project cannot receive new Task associations or other new
    Project-scoped work.
32. Existing Tasks, Deliverables, Papers, Activity, and references remain readable
    after Project archive.
33. Project archive does not cascade-archive or delete Tasks.
34. Restore re-enables association and returns the Project to the active list.
35. Project deletion or archive does not break Journey Task links.
36. Project deletion is not possible through UI-only edits or a direct API call
    that bypasses UI hiding.

### 13.5 Activity

37. Project create/update/archive/restore/delete emit the required Activity
    events with actor snapshots.
38. Task association/move/removal emit the required from/to IDs.
39. Activity metadata contains no Project name, description, Task title, Paper
    title, quote, body, URL, path, or credential.
40. Project Activity is Workspace-scoped, cursor-paginated, and does not reveal a
    foreign Workspace or inaccessible Project.

### 13.6 Progress and pagination

41. Project task counts equal the canonical Task Manager counts for the same
    Project and filters.
42. Active/completed/cancelled/overdue definitions reuse the existing canonical
    task semantics.
43. Archived Tasks are excluded from default progress and remain readable through
    the Task Manager.
44. Project list search, archived filter, sorting, and cursor traversal are
    bounded and stable with 200+ Projects.
45. No N+1 paper-count or task-count query exists.
46. Malformed cursors and invalid limits return `400 INVALID_INPUT`.
47. Page size is capped at 100.

### 13.7 Concurrency and security

48. Concurrent archive versus association serializes safely; no association is
    accepted after archive commits.
49. Concurrent delete versus association serializes safely; no dependent is lost.
50. Concurrent paper filing versus archive serializes safely.
51. Lock order is consistent across association, archive/restore, delete, and
    paper filing; no deadlock is observed in tests.
52. No Project association grants access to a Private or inaccessible Paper,
    annotation, report, finding, or discussion.
53. Project counts and Activity are visibility-filtered for the viewer.
54. No P0/P1 security or data-integrity finding remains open.

### 13.8 UX and regression

55. Browser workflows pass at desktop and 390 px mobile width without page-level
    horizontal overflow.
56. Empty, loading, error, archived, no-access, and archived-Workspace states
    exist.
57. Tables are keyboard-operable with accessible names and headers.
58. Task Manager behavior, routing, draft safety, activity contract, archived
    discussion, deliverable/dependency pagination, and tenant isolation remain
    intact.
59. Journey Task navigation and visibility remain intact.
60. No second Task detail surface or duplicate task-management logic exists.

---

## 14. Explicit exclusions

Project Manager V1 must **not** introduce:

- `ProjectMember`, project roles, project invitations, or project-specific
  privacy.
- A duplicate Task model, `ProjectTask` join model, or second project model.
- Direct Project ownership of Papers, Reports, Findings, Topics, Documents, or
  Library resources. Project composes canonical records; it does not own them.
- A Project Journey node, Project path scope, or Journey color/status.
- Time tracking, timers, time entries, time reports, Clockify/Solidtime/Kimai
  integration, or Project-specific time fields.
- Advanced project templates, clones, derived-project lineage, or nesting.
- Unapproved reporting systems, productivity scores, persisted progress, or
  analytics dashboards.
- The secondary Project graph view (follow-up, not V1).
- Direct `ReadingReport.projectId` or `ResearchFinding.projectId` association.
- Project-level deliverable submission/withdrawal or aggregation.
- Bulk actions, saved views, exports, notifications, or public links.
- AI project summaries or project-level AI context assembly.
- Cross-Workspace Projects or cross-Workspace Task association.
- Changes to Workspace membership, roles, `TASK_PARTICIPANTS`, or the L1b Task
  Manager principal.
- Changes to the accepted WF-3A Task lifecycle, assignment, dependency,
  deliverable, activity, or draft-safety behavior beyond the additive Project
  field and filter.

---

## 15. Open non-blocking items and traceability

| Item | Status | Effect on V1 |
|---|---|---|
| `UQ-06` Task Manager UI naming vs L1b principal | `PROPOSED` | Copy-only; use "Projects"/"Project Manager" for the Project surface; do not conflate the L1b principal. |
| `UQ-10` formal definition of "open" | `PROPOSED` | V1 uses `archived = false` for open Projects and existing active Task statuses; no new persisted semantics. |
| `UQ-13` graph library | `DEFERRED` | No graph in V1. |
| `UQ-14` ProjectMember | `DEFERRED` | Excluded from V1 by `PD-PM-02`. |
| `UQ-01`/`UQ-07` Journey membership/private paths | unresolved/deferred | No effect on Project Manager V1. |
| `UQ-08`/`UQ-09` Journey projection/Project graph edges | `PROPOSED` | No effect on V1; Project graph is a follow-up. |
| Time decisions (`UD1`–`UD13`) | `BLOCKED` | No effect on V1; time is excluded. |

### 15.1 Traceability

| Contract area | Approved decision / evidence |
|---|---|
| Optional Task-Project association | `PD-PM-01`; `PD-11`; `ADR-004`; `WorkspacePaper.projectId` precedent. |
| Authorization | `PD-PM-02`; `canViewProjects`, `canManageProjects`, `canEditResearchTask`, `canCreateResearchTask`. |
| Routes | `PD-PM-03`; accepted WF-3A `/w/[workspaceId]/work/tasks`. |
| Archived behavior | `PD-PM-04`; `D-20`. |
| Deletion | `PD-PM-05`; existing `RESTRICT` FKs; `LibraryResourceProject` hardening. |
| Sequencing | `PD-PM-06`; `T3-4A-SCOPE-AND-READINESS-REPORT.md` scope preserved. |
| Progress | `PD-PM-04`; `RESEARCH_TASK_ACTIVE_STATUSES`; `isResearchTaskOverdue`. |
| Activity | `PD-PM-04`; existing `Activity`/`recordActivity` and task-activity allowlist. |
| Security | `PD-PM-02`; WF-3A tenant-isolation and route patterns. |

---

## 16. Definition of done

Project Manager V1 is done only when:

1. The additive schema, composite FK, indexes, event enums, and
   `LibraryResourceProject` restriction are applied and verified on a disposable
   database.
2. Project list/detail/activity APIs and the extended Task APIs implement §9.
3. The Workspace-authoritative list and detail UI implement §4 and §10.
4. Every acceptance criterion in §13 passes.
5. WF-3A and Journey regression suites remain green.
6. No excluded item from §14 exists.
7. An independent acceptance report records the result.
8. This contract is updated only with implementation evidence, not with
   unapproved scope.

**Implementation of Project Manager is not authorized until a separate mission
explicitly starts it from this contract.**
