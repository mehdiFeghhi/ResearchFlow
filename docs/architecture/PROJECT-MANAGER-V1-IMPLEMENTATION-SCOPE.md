# Project Manager V1 — Implementation Scope and Contract

**Document type:** Implementation contract and implementation record
**Status:** `APPROVED CONTRACT`, `IMPLEMENTED (NOT INDEPENDENTLY ACCEPTED)` — independent acceptance is a separate mission
**Date:** 2026-12-07 (extended 2026-12-08 for Project Leadership; implementation recorded 2026-12-08)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Baseline branch / HEAD:** `feat/t3-3-chunk-persistence` / `5ed4cfe5561743d3bd87b0040abbc7c04b02ce05` (contract); implementation committed separately
**Authority:** `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` §5A (`PD-PM-01`–`PD-PM-06`) and §5B (`PD-PM-07`–`PD-PM-10`) plus the existing canonical architecture in `PD-05`, `PD-08`, `PD-11`, `ADR-004`, `ADR-005`, `D-11`, `D-20`, and the accepted WF-3A Task Manager.
**Readiness basis:** `docs/architecture/PROJECT-MANAGER-READINESS-AND-ARCHITECTURE-ASSESSMENT.md` (verdict `READY`, extended 2026-12-08).

> **Authorization rule.** This contract defines what a future Project Manager V1
> implementation must build, and what it must not build. It authorized no source,
> schema, migration, API, route, component, test, commit, or push in the mission
> that produced it. A separate implementation mission explicitly cited this
> document and the ten `PD-PM` decisions; its evidence is recorded in §17.
> **Implementation complete does not mean independently accepted.**

## 0. Terminology

| Term | Meaning | Not to be confused with |
|---|---|---|
| **Project Manager** | The product surface and this implementation contract. | A person, a Workspace role, or a permission bundle. |
| **Project Lead** | The optional person assigned to coordinate and monitor one Project. | Workspace OWNER/ADMIN, Task creator, or Task assignee. |
| **Workspace Role** | `OWNER`, `ADMIN`, or `MEMBER`, the Workspace authorization model. | Project Lead responsibility. |
| **Task Creator** | The user who created a Task and holds existing creator permissions. | Project Lead. |
| **Task Assignee** | The user responsible for executing a Task. | Project Lead. |
| **Project Owner** | Not a V1 term. "Owner" remains the Workspace OWNER role or canonical resource ownership. | Project Lead. |

A user may be a Project Lead of Project A, a regular contributor in Project B,
and lead several Projects. None of those positions changes the user's Workspace
role.

---

## 1. Purpose and status

Project Manager V1 turns the existing flat, Workspace-owned `Project` into a
structured management surface that composes canonical `Project`,
`WorkspacePaper`, `LibraryResourceProject`, `ResearchTask`, and `Activity`
records. It adds one optional Task-to-Project association, one optional Project
Lead responsibility, and a Workspace-authoritative Project list/detail
experience.

It does **not** create a new project model, a new task model, a ProjectMember
system, a project Journey node, project-specific time tracking, or a second task
management surface.

| Item | Status |
|---|---|
| Product decisions `PD-PM-01`–`PD-PM-10` | `APPROVED` |
| V1 implementation contract (this document) | `APPROVED` |
| `ResearchTask.projectId` schema | **IMPLEMENTED** |
| Project Lead schema (`leadMembershipId`, `leadNameSnapshot`) | **IMPLEMENTED** |
| Project list/detail routes | **IMPLEMENTED** |
| Project activity events | **IMPLEMENTED** |
| Task Manager project filter/badge/selector | **IMPLEMENTED** |
| Project Manager implementation authorization | **COMPLETED IN THE IMPLEMENTATION MISSION** |
| Independent acceptance | **PENDING — separate mission** |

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
| `PD-PM-07` | Optional zero-or-one Project Lead per Project, referencing an existing Workspace member; a user may lead multiple Projects; no role change, no ProjectMember, no duplicate ownership. |
| `PD-PM-08` | Project leadership is a responsibility, not a Workspace authorization grant; no role, Task-predicate, private-resource, tenant, archive, or destructive-operation bypass. |
| `PD-PM-09` | Project Lead coordinates and monitors the Project; progress stays derived from canonical Tasks; existing Task predicates remain authoritative; unsupported operations are documented limitations. |
| `PD-PM-10` | Lead assignment requires an existing same-Workspace member; non-member/cross-Workspace assignment is prohibited; removal does not delete Project/Tasks; archived Projects freeze new assignments and retain history. |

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
7. Optional Project Lead assignment: same-Workspace membership validation,
   assignment/reassignment/removal by OWNER/ADMIN, visible lead, historical
   snapshot, and leadership Activity events.
8. Workspace-authoritative Project list/detail UI at the approved routes.
9. Server-side authorization, tenant isolation, archive, delete, and
   concurrency enforcement.
10. Tests: unit, DB integration, API authorization, concurrency, pagination,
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
- Each row shows the Project Lead when assigned, and an explicit "Unassigned"
  state when not. A disabled/removed lead is shown as a former lead with the
  retained name snapshot, never as an active authority.

#### Required columns

| Column | Source | Notes |
|---|---|---|
| Project | `Project.name` + link to detail | Stable project ID in the link. |
| Project Lead | `leadMembershipId` + `leadNameSnapshot` | Name or "Unassigned"; former state labeled. |
| Status | `archived` | `Active` or `Archived`; no invented completed status. |
| Tasks | derived task counts | Total/active/completed; see §6.5. |
| Papers | visibility-filtered `WorkspacePaper` count | Uses the viewer's Library read scope. |
| Updated | `Project.updatedAt` | UTC instant rendered locally. |
| Actions | permission-derived | Open, Edit, Archive/Restore, Delete when eligible; lead assignment is an OWNER/ADMIN detail action. |

No separate "owner/responsible researcher" field exists. `createdById` is not a
product owner concept. The Project Lead is the only responsible-person identity
in V1.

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
- Assign/reassign/remove Project Lead: OWNER/ADMIN on an active Project.
- Archive/Restore: OWNER/ADMIN.
- Delete: OWNER/ADMIN and only when the Project is completely empty and
  unreferenced; the UI must treat `canDelete` as advisory and the server as
  authoritative.
- MEMBER sees no management controls, including lead assignment.

### 4.2 Project Detail

**Route:** `/w/[workspaceId]/projects/[projectId]`

**Purpose:** A bounded Project home that composes the Project overview, canonical
Tasks, visible Papers, and Project Activity without duplicating canonical
records.

#### Required sections

1. **Overview**
   - Project name, description, archived badge, created/updated metadata.
   - **Project Lead**: current lead name, active/former state, and an
     explicit "Unassigned" state. OWNER/ADMIN see the assign/reassign/remove
     control; MEMBER sees a read-only lead identity.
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

### 4.4 Project Lead presentation

**Purpose:** Make the responsible lead visible without implying a permission
bundle.

- The Project list shows a Project Lead column with the lead name or
  "Unassigned".
- The Project detail Overview shows the lead identity and state.
- The lead is labeled **Project Lead**, never "Project Owner" and never
  "Project Manager".
- The lead's Workspace role may be shown as context, but it must not be implied
  that leadership changes the role.
- An active lead is displayed with an active member identity.
- A disabled membership is displayed as a former lead and marked unavailable;
  no active authority is implied.
- A deleted membership is displayed through the retained `leadNameSnapshot` as
  a historical/former lead with no active profile link.
- A Project with no lead displays "Unassigned"; this is a normal state, not an
  error.
- Archived Projects retain the lead identity or historical snapshot and do not
  show assignment controls.
- The Project Lead is also visible in the Project Activity feed through
  assignment/reassignment/removal events.
- The UI does not show a lead-only management action that the server would
  reject. The server remains authoritative.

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

Project Lead assignment does not alter progress definitions, counts, or the Task
set. A lead is a responsibility label, not a progress input.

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

Project Lead assignment takes the same Workspace advisory lock, then locks the
target `WorkspaceMembership` row `FOR SHARE`, then locks the Project row
`FOR UPDATE`. Membership disable/delete holds the membership row and its trigger
updates led Projects, preserving the membership → Project order. The Workspace
advisory lock serializes Project writes, so task association, archive/delete,
paper filing, and lead assignment cannot interleave per Workspace.

Under this lock order:

- two moves serialize; the second observes the first result and records an
  accurate from/to pair;
- archive versus association serializes; an association that committed first
  leaves a preserved historical link, and an archive that committed first
  rejects the new association with `409 PROJECT_ARCHIVED`;
- delete versus association serializes; if the association wins, delete sees a
  dependent and returns `409 PROJECT_NOT_EMPTY`; if delete wins, the association
  sees a missing Project and returns `404 PROJECT_NOT_FOUND`;
- lead assignment versus membership disable/delete serializes; a disabled
  membership cannot remain a live lead;
- lead assignment versus archive serializes; no lead is assigned to an archived
  Project;
- the same-target no-op is idempotent and emits no duplicate event.

### 6.8 Project Lead representation

#### Schema

```prisma
model Project {
  // ...existing fields...
  /// Optional per-Project leadership. Null means no current lead.
  leadMembershipId String?
  /// D-11 durable attribution. Retained when the membership is disabled/deleted.
  leadNameSnapshot String?

  leadMembership WorkspaceMembership? @relation(
    "ProjectLead",
    fields: [leadMembershipId],
    references: [id],
    onDelete: SetNull
  )

  @@index([workspaceId, leadMembershipId])
}

model WorkspaceMembership {
  // ...existing fields...
  ledProjects Project[] @relation("ProjectLead")
}
```

#### Why this shape

- A Project has zero or one current lead, so one nullable reference is the
  smallest correct representation. No join table and no `ProjectMember`.
- The reference is a `WorkspaceMembership`, not an arbitrary `User` ID, because
  leadership is a Workspace-scoped responsibility. A user who is not a member
  cannot be assigned.
- `leadNameSnapshot` follows the D-11 attribution pattern used by Tasks and
  project-created-by references. It preserves a human-readable identity after a
  user or membership leaves.
- A **simple scalar FK plus a same-Workspace ACTIVE guard trigger** is used
  rather than a composite FK. A composite FK with `ON DELETE SET NULL` would
  attempt to null the non-null `workspaceId` column, which is invalid. The
  existing `TaskAssignment.assigneeMembershipId` model uses the same convention:
  simple membership FK, `SET NULL`, and a database trigger enforcing the same
  Workspace and `ACTIVE` status. A scalar FK alone is **not** sufficient.
- No `leadUserId` is stored. The membership reference is the canonical identity;
  the service resolves the user ID for DTOs. After membership deletion, the
  snapshot remains and the live user reference is intentionally absent.

#### Required database rules

1. `Project.leadMembershipId` is nullable; `NULL` means no current lead.
2. `Project.leadMembershipId -> WorkspaceMembership(id) ON DELETE SET NULL`.
3. A `BEFORE INSERT OR UPDATE OF "workspaceId", "leadMembershipId"` trigger on
   `Project`:
   - returns `NEW` when `leadMembershipId` is `NULL`;
   - resolves the membership row;
   - rejects a missing membership with a foreign-key-style error;
   - rejects a membership from another Workspace;
   - rejects a non-`ACTIVE` membership;
   - otherwise allows the write.
4. A `BEFORE DELETE` and `BEFORE UPDATE OF "status"` trigger on
   `WorkspaceMembership` (when the new status is `DISABLED`) that:
   - sets `leadMembershipId = NULL` on every Project currently led by that
     membership;
   - **retains** `leadNameSnapshot` as the historical attribution;
   - does not delete the Project, its Tasks, or its Activity.
5. A CHECK constraint:
   `leadMembershipId IS NULL OR (leadNameSnapshot IS NOT NULL AND char_length(btrim(leadNameSnapshot)) > 0)`.
   This guarantees a live lead always has a durable name snapshot.
6. No unique constraint on `leadMembershipId`: a user may lead multiple Projects.
7. No `ProjectMember` table, project role enum, or membership row is created.

#### Snapshot semantics

| State | `leadMembershipId` | `leadNameSnapshot` | UI |
|---|---|---|---|
| Never assigned | `NULL` | `NULL` | "Unassigned" |
| Active lead | membership ID | lead name at assignment | Lead name + active identity |
| Lead membership disabled | `NULL` after trigger | retained | "Former lead" / unavailable |
| Lead membership deleted | `NULL` after `SET NULL`/trigger | retained | Historical lead name |
| Explicitly removed | `NULL` | `NULL` | "Unassigned"; Activity retains history |
| Archived Project with active lead | membership ID | retained | Lead name, no assignment control |
| Archived Project with departed lead | `NULL` | retained | Historical lead, read-only |

The service sets both fields on assignment/reassignment. An explicit removal
clears both and emits `PROJECT_LEAD_REMOVED`. A membership disable/delete clears
only the live reference and preserves the snapshot, because the Project did not
choose to remove the person; the person left or was disabled. The Project DTO
therefore reports `ACTIVE` for a live membership and `FORMER` for a retained
snapshot with no live reference; the distinction between "disabled" and
"deleted" is a membership-lifecycle detail, not a Project Lead state.

#### Index

`@@index([workspaceId, leadMembershipId])` supports:

- the Project list/detail join to the membership;
- "Projects led by this membership" lookups for the future, without committing
  to a lead filter in V1;
- the membership-cleanup trigger's `WHERE leadMembershipId = OLD.id` update.

No additional unique index is required.

#### Migration behavior

- One additive migration adds the two nullable columns, the FK, the index, the
  CHECK, and the two triggers.
- No backfill: existing Projects have `leadMembershipId = NULL` and
  `leadNameSnapshot = NULL`.
- No existing Project, Task, Paper, or Activity row is rewritten.
- The migration must be verified on a disposable PostgreSQL database.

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

### 7.5 Project Lead assignment and lifecycle

| Operation | Actor | Rules |
|---|---|---|
| Assign lead | OWNER/ADMIN | Active Project; target is an `ACTIVE` member of the same Workspace; set `leadMembershipId` + `leadNameSnapshot`; emit `PROJECT_LEAD_ASSIGNED`. |
| Reassign lead | OWNER/ADMIN | Active Project; target is an `ACTIVE` member of the same Workspace; replace both fields; emit `PROJECT_LEAD_REASSIGNED` with from/to. |
| Remove lead | OWNER/ADMIN | Active Project; clear both fields; emit `PROJECT_LEAD_REMOVED`; do not touch Tasks or the Project. |
| Read lead | Any active member | Active and archived Projects. |
| Assign/reassign/remove on archived Project | — | **Rejected**; the lead is frozen while archived. |
| Membership disabled | Membership lifecycle | Trigger clears `leadMembershipId`, retains `leadNameSnapshot`; no new lead is selected automatically. |
| Membership deleted | Membership lifecycle | FK/trigger clears `leadMembershipId`, retains `leadNameSnapshot`. |
| Project restored | OWNER/ADMIN | Lead assignment becomes editable again; an active stored lead remains, a snapshot-only lead requires a new assignment. |
| Project deleted | OWNER/ADMIN | Only an empty, unreferenced Project; lead assignment does not change deletion eligibility. |

#### Assignment validation

1. Resolve the authoritative route Workspace and require a writable Workspace.
2. Require `canManageProjects(role)`; a Project Lead who is a MEMBER cannot
   assign or reassign leadership.
3. Lock the Project row and the target `WorkspaceMembership` row (see §6.7 and
   §9.11).
4. The target membership must exist, belong to the route Workspace, and have
   `status = ACTIVE`.
5. A missing, foreign, disabled, or non-member target returns
   `404 LEAD_MEMBERSHIP_NOT_FOUND` (uniform not-found semantics).
6. The Project must be active; archived Projects return `409 PROJECT_ARCHIVED`.
7. The target may be the current lead (idempotent no-op) or a different active
   member (reassignment).
8. Set `leadMembershipId` and `leadNameSnapshot` atomically; never write one
   without the other when assigning.
9. Emit exactly one leadership Activity event when the value actually changes.
10. Return the updated Project DTO with the lead representation.

#### Documented V1 limitation: coordination without assignment authority

A MEMBER Project Lead can coordinate and monitor, but cannot assign Tasks,
reassign another member's Tasks, edit another member's Task details, archive or
delete the Project, or perform other OWNER/ADMIN operations. Those operations
remain governed by `canAssignTasks`, `canEditResearchTask`,
`canArchiveResearchTask`, and `canManageProjects`. This is an intentional V1
boundary, not a bug and not a reason to add a permission bypass. If the product
later wants Project Leads to assign Tasks, that requires a separate authorization
decision and tests; it is **not** part of `PD-PM-07`–`PD-PM-10`.

#### Archived Project behavior

- No assign, reassign, or remove while archived.
- The current lead reference or historical `leadNameSnapshot` remains readable.
- The lead's membership may still be disabled/deleted by the membership
  lifecycle; the trigger preserves the snapshot.
- Restore re-enables OWNER/ADMIN assignment.
- Project archive never changes the lead's Workspace role or Task identities.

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
- `PROJECT_LEAD_ASSIGNED`
- `PROJECT_LEAD_REASSIGNED`
- `PROJECT_LEAD_REMOVED`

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
| `PROJECT_LEAD_ASSIGNED` | `project` | project ID | `toMembershipId` | Project gains a lead. |
| `PROJECT_LEAD_REASSIGNED` | `project` | project ID | `fromMembershipId`, `toMembershipId` | Lead changes from one member to another. |
| `PROJECT_LEAD_REMOVED` | `project` | project ID | `fromMembershipId` | Lead is explicitly removed. |

Metadata values are IDs or booleans only. Project names, descriptions, Task
titles, Paper titles, lead names, and user content are never copied into
metadata. Actor attribution uses the existing actor snapshot behavior.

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

### 8.6 Project Lead activity

- Assigning a lead emits `PROJECT_LEAD_ASSIGNED` with `toMembershipId`.
- Reassigning emits `PROJECT_LEAD_REASSIGNED` with
  `fromMembershipId`/`toMembershipId`.
- Explicit removal emits `PROJECT_LEAD_REMOVED` with `fromMembershipId`.
- Metadata never includes the lead's name, email, avatar, Task title, or Project
  description. The Project DTO carries the current/historical display name.
- Membership disable/delete does not manufacture a user-attributed leadership
  Activity event in V1. The membership lifecycle and the retained
  `leadNameSnapshot` preserve the historical state. If policy later requires an
  explicit departure event, it must be added deliberately with an actor or
  system-actor convention.
- The Activity feed ordering, pagination, and Workspace filtering are the same as
  the other Project events.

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
| `LEAD_MEMBERSHIP_NOT_FOUND` | 404 | Missing, foreign, non-member, or disabled lead membership. |
| `PROJECT_ARCHIVED` | 409 | New association or lead change on an archived Project. |
| `TASK_ARCHIVED` | 409 | Mutation of an archived Task. |
| `PROJECT_NOT_EMPTY` | 409 | Hard delete blocked by dependents. |

### 9.2 Endpoint summary

| Method | Route | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/w/[workspaceId]/projects` | `canViewProjects` | Bounded Project list with search, archived filter, cursor, counts. |
| `POST` | `/api/w/[workspaceId]/projects` | `canManageProjects` | Create Project. |
| `GET` | `/api/w/[workspaceId]/projects/[projectId]` | `canViewProjects` | Project overview DTO with derived counts and permissions. |
| `PATCH` | `/api/w/[workspaceId]/projects/[projectId]` | `canManageProjects` | Edit metadata, archive, restore, and assign/reassign/remove the Project Lead. |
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

type ProjectLeadSummary = {
  membershipId: string | null; // null when the membership was disabled/deleted
  userId: string | null;       // null when the membership was disabled/deleted
  name: string;                // current name or leadNameSnapshot
  state: "ACTIVE" | "FORMER";  // FORMER = historical snapshot, no live authority
} | null;                      // null = never assigned or explicitly removed

type ProjectListRow = {
  id: string;
  name: string;
  description: string | null;
  archived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  lead: ProjectLeadSummary;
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
- `lead` is resolved in the same bounded query/join; no per-row lead query.
- `canDelete` is advisory and derived from the same bounded aggregate (Tasks,
  Papers, Library references); it must not introduce a per-row query. DELETE
  re-checks under lock.
- No Project description or lead name is copied into Activity metadata by this
  endpoint.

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

Rules: OWNER/ADMIN; writable Workspace; emits `PROJECT_CREATED`. Project Lead is
assigned after creation through the `PATCH` endpoint; `POST` does not accept
`leadMembershipId` in V1. This keeps creation and leadership assignment separate
and lets the Project start in the valid "Unassigned" state.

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
  lead: ProjectLeadSummary;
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
    canAssignLead: boolean;
  };
};
```

Rules: any active member; archived Projects are readable; foreign/missing →
`404 PROJECT_NOT_FOUND`; no unbounded relation include. `canAssociateTask` is
advisory: true for an active Project when the viewer has an active membership,
false for an archived Project; the Task endpoint remains authoritative.
`canAssignLead` is advisory: true only for OWNER/ADMIN on an active Project; the
`PATCH` endpoint remains authoritative.

### 9.6 `PATCH /api/w/[workspaceId]/projects/[projectId]`

Request:

```ts
type UpdateProjectBody = {
  name?: string;
  description?: string | null;
  archived?: boolean;
  sortOrder?: number;
  leadMembershipId?: string | null;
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
- `leadMembershipId` is an optional assignment field:
  - omitted: no lead change;
  - string: assign/reassign to that membership;
  - `null`: explicitly remove the current lead.
- `leadMembershipId` is only valid on an active Project. If the request also
  archives the Project (`archived: true`), the lead field is rejected with
  `400 INVALID_INPUT`; archive and lead assignment are separate operations.
- Restore and lead assignment are also separate operations: restore first, then
  assign. This avoids a request that both unarchives and assigns in one step.
- `leadMembershipId` must reference an `ACTIVE` membership in the route
  Workspace. A missing, foreign, non-member, or disabled membership returns
  `404 LEAD_MEMBERSHIP_NOT_FOUND`.
- Assigning the same membership is an idempotent no-op and emits no duplicate
  event.
- Explicit removal clears `leadMembershipId` and `leadNameSnapshot` and emits
  `PROJECT_LEAD_REMOVED`.
- Assignment/reassignment writes both `leadMembershipId` and
  `leadNameSnapshot` atomically and emits `PROJECT_LEAD_ASSIGNED` or
  `PROJECT_LEAD_REASSIGNED`.
- Archive/restore and lead assignment lock the Project row and target membership
  row in the documented order (§6.7, §9.11).
- Archived Projects may be renamed/described/reordered and restored, but the
  lead cannot be assigned, reassigned, or removed until restored.
- A Project Lead who is a MEMBER cannot use this field; `canManageProjects`
  remains OWNER/ADMIN.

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

### 9.11 Project Lead API and concurrency

Project Lead assignment uses the existing Project `PATCH` endpoint. No separate
Project Lead route is introduced in V1; this avoids endpoint proliferation and
keeps the Project update transaction in one place. The Project list/detail DTOs
expose the lead summary.

Request body:

```ts
{ "leadMembershipId": "membership-id" } // assign or reassign
{ "leadMembershipId": null }            // remove current lead
```

Response: the updated `ProjectOverviewDto` with `lead`.

Authorization:

- `canManageProjects` (OWNER/ADMIN) only.
- A MEMBER Project Lead cannot assign/reassign/remove leadership.
- Archived Project → `409 PROJECT_ARCHIVED`.
- Archived Workspace → rejected by `resolveApiWorkspace(..., { writable: true })`.
- Foreign/missing/disabled membership → `404 LEAD_MEMBERSHIP_NOT_FOUND`.

Validation:

- `leadMembershipId` must be a non-empty string or `null`.
- The membership must be in the route Workspace and `status = ACTIVE`.
- A non-member user ID is not accepted; the API takes a membership ID, not a
  user ID. A caller that supplies a user ID receives `404
  LEAD_MEMBERSHIP_NOT_FOUND` (or `400 INVALID_INPUT` if it is not a string).
- The target may be the current lead (no-op) or a different active member.

Transaction and lock order:

1. Resolve the route Workspace and require writable access.
2. Acquire the per-Workspace transaction advisory lock
   (`pg_advisory_xact_lock(hashtext(workspaceId))`).
3. Lock the target `WorkspaceMembership` row `FOR SHARE` and require
   `workspaceId = routeWorkspaceId` and `status = ACTIVE`.
4. Lock the Project row `FOR UPDATE` and require `archived = false`.
5. Read the current lead, set/clear the lead fields, and write one Activity event
   in the same transaction.
6. Commit.

The membership-first order matches the membership-disable trigger, which holds
the membership row and then updates led Projects. The workspace advisory lock
serializes Project writes, so archive, delete, task association, and lead
assignment cannot interleave. The database guard trigger is the final defence if
the service check is bypassed.

Concurrency expectations:

- Two assignments serialize; the second observes the first lead and emits the
  correct reassignment event.
- Membership disable/delete concurrent with assignment:
  - if assignment commits first, the disable trigger clears the live reference
    and retains the snapshot;
  - if disable commits first, the assignment sees a non-ACTIVE membership and
    returns `404 LEAD_MEMBERSHIP_NOT_FOUND`.
- Archive concurrent with lead assignment: archive and assignment take the same
  workspace advisory lock; the later operation sees the archived state and
  rejects the lead change with `409 PROJECT_ARCHIVED`.
- Same-target assignment is idempotent and emits no duplicate event.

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

### 10.6 Project Lead integration

- Project list/detail shows the lead using the shared Project DTO; no separate
  lead store or client cache.
- The lead assignment control is part of the Project detail edit/manage surface,
  available only to OWNER/ADMIN on an active Project.
- The control lists active Workspace memberships; disabled/removed members are
  not selectable.
- The current lead remains visible for context when editing, even if the viewer
  is a MEMBER.
- Task Manager, Journey, and Library do not gain a "lead" permission or a lead
  filter in V1. The lead is a Project responsibility, not a task-assignment
  switch.
- Project Tasks continue to use the canonical Task Manager; a lead who lacks
  task-edit authority sees the same read/transition boundaries as any member.
- The Project Activity section shows leadership events; the Task activity feed is
  unchanged.
- No lead-specific notification, digest, or assignment workflow is introduced in
  V1.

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
| Assign/reassign/remove Project Lead | Yes | Yes | No |
| Act as Project Lead (coordinate/monitor) | Yes, if assigned | Yes, if assigned | Yes, if assigned |
| Gain Task assignment via lead | No new grant | No new grant | No new grant |
| Project membership / roles | — | — | — (no ProjectMember in V1) |

Project Lead is not a column in this role matrix because it is not a Workspace
role. A MEMBER who is assigned as lead has exactly the MEMBER row plus the
visible responsibility; the lead does not gain OWNER/ADMIN actions.

### 11.3 Archived Workspace

- Reads may remain available under the existing rules.
- All Project and Task writes fail because `resolveApiWorkspace(...,
  { writable: true })` rejects an archived Workspace.
- No client-only disablement is accepted as the security boundary.

### 11.4 Archived Project

- Readable; excluded from active selectors.
- New Task association → `409 PROJECT_ARCHIVED`.
- New Project-scoped work → rejected.
- Lead assignment/reassignment/removal → rejected while archived.
- The existing lead reference or historical `leadNameSnapshot` remains readable.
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
- foreign or non-member `leadMembershipId` in Project update;
- a disabled membership as `leadMembershipId`;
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
- No Project name, description, Task title, Paper title, lead name, quote, body,
  URL, path, credential, or personal content.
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

### 11.11 Project Lead authorization boundary

- Project Lead is a responsibility assignment, not a role and not a permission
  bundle.
- Assignment/reassignment/removal requires `canManageProjects` (OWNER/ADMIN).
- A MEMBER Project Lead cannot assign Tasks, edit another member's Task, archive
  or delete the Project, or perform OWNER/ADMIN operations.
- A Project Lead does not gain access to private Papers, personal annotations,
  reports, findings, discussions, or other D-02 content.
- A Project Lead is subject to the same archived Workspace and archived Project
  restrictions as any member.
- The existing `canAssignTasks`, `canEditResearchTask`,
  `canTransitionResearchTaskAsActor`, `canArchiveResearchTask`, and
  `canManageProjects` predicates remain authoritative.
- No `lead` check is inserted into Task authorization. If a future product
  decision wants lead-specific task authority, it must be an explicit,
  separately approved authorization change with tests; it is not part of V1.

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
- Add nullable `Project.leadMembershipId` and `leadNameSnapshot`; the membership
  FK with `SET NULL`; the `(workspaceId, leadMembershipId)` index; the CHECK; and
  the same-Workspace/ACTIVE guard and membership-cleanup triggers.
- Change `LibraryResourceProject.project` from `Cascade` to `Restrict`.
- Add the eleven `PROJECT_*` `ActivityType` values, including the three
  leadership events.
- Add pure helpers in `packages/core`:
  - project list/search validation;
  - task-project association permission wrapper;
  - archived-project association rule;
  - Project Lead assignment/removal permission wrapper;
  - lead name snapshot normalization;
  - progress bucket reuse;
  - Activity metadata allowlist.
- No backfill.

**Dependencies:** approved V1 contract; WF-3A accepted.
**Likely files/domains:** `packages/db/prisma/schema.prisma`, a new additive
migration, `packages/core/src/projects.ts` (or equivalent), core tests.
**Schema/API/UI:** schema, enums, and triggers only; no API/UI.
**Security:** composite Workspace FK for Tasks; same-Workspace/ACTIVE membership
guard for leads; `RESTRICT`; no cross-Workspace data.
**Tests:** migration on disposable DB; existing Tasks `projectId = NULL`; existing
Projects have no lead; FK rejects cross-Workspace task association; lead guard
rejects foreign/non-member/disabled membership; membership disable/delete clears
the live lead and retains the snapshot; delete with Tasks/references rejected;
enum validation.
**Acceptance:** `prisma validate`; migration applies cleanly; schema parity check;
existing tests still pass.
**Complexity:** MEDIUM.
**Exit:** reviewed additive migration and pure tests; no behavior change.

### Stage 2 — Project read services and lifecycle APIs

**Objective:** Deliver the Project list/detail read models and lifecycle writes.

**Scope:**
- Cursor list with `q`, archived filter, bounded limit, stable order.
- Visible paper count, derived task counts, and Project Lead summary without
  N+1.
- Project overview DTO, permissions, and lead state.
- Create/edit/archive/restore.
- Assign/reassign/remove Project Lead in the update transaction with membership
  validation and leadership Activity emission.
- Empty-only delete with lock and dependent counts.
- Project Activity read API and metadata normalizer.
- Project lifecycle and leadership Activity emission.

**Dependencies:** Stage 1.
**Likely files/domains:** `apps/web/lib/projects.ts`,
`apps/web/lib/project-api.ts`, project route handlers, activity helper, tests.
**Schema/API/UI:** no schema; new/extended Project APIs.
**Security:** OWNER/ADMIN writes; workspace-wide reads; uniform 404; archived
Workspace write rejection; same-Workspace ACTIVE lead membership; lead grants no
extra authorization; lock order.
**Tests:** permissions matrix; foreign IDs; foreign/disabled lead membership;
search/pagination; counts; archive idempotency; lead assignment/reassignment/
removal; lead no-op; delete refusal; activity metadata; concurrency
archive/delete/lead-assignment.
**Acceptance:** API contract in §9 passes; no unbounded query; no content or lead
name in metadata.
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
- Project Lead column with assigned/unassigned/former states.
- Empty/loading/error/archived/no-access states.
- Localization and 390 px behavior.

**Dependencies:** Stage 2.
**Likely files/domains:** new route tree under `apps/web/app/w/[workspaceId]/projects`,
Project Manager components, message catalogs, UI tests.
**Schema/API/UI:** UI only.
**Security:** no client-trusted authorization; actions hidden only as a courtesy.
**Tests:** component/UI tests; Playwright list flows; lead column states;
accessibility basics.
**Acceptance:** list contract and states pass at desktop and mobile widths.
**Complexity:** MEDIUM.
**Exit:** list accepted; detail route not required yet.

### Stage 5 — Project Detail UI and Task integration UI

**Objective:** Deliver the Project home and connect it to the canonical Task
Manager.

**Scope:**
- `/w/[workspaceId]/projects/[projectId]` page.
- Overview, Tasks, Papers, Activity sections.
- Project Lead identity, unassigned/former states, and OWNER/ADMIN
  assign/reassign/remove control.
- Project Task table links to the accepted Task Manager.
- Create Task from Project; move/unfile from the canonical selector.
- Task Manager Project filter/column/selector.
- Archived read-only/association-restricted states, including frozen lead
  assignment.

**Dependencies:** Stages 2–4.
**Likely files/domains:** project detail route/components, Task Manager
components, message catalogs, Playwright tests.
**Schema/API/UI:** UI only.
**Security:** re-check server responses; do not infer permission from UI; lead is
a responsibility, not a permission bundle.
**Tests:** detail sections; lead assign/reassign/remove; unassigned/former
states; task create/move; archived Project; paper visibility; activity; mobile.
**Acceptance:** §4.2, §4.4, §5, and §10 pass; no duplicate task detail.
**Complexity:** MEDIUM/HIGH.
**Exit:** end-to-end Project Manager V1 usable.

### Stage 6 — Hardening and acceptance

**Objective:** Prove the contract and protect accepted behavior.

**Scope:**
- Full authorization matrix and negative tests.
- Concurrency races: archive vs association, delete vs association, paper filing
  vs archive, lead assignment vs membership disable, lead assignment vs archive.
- Pagination/search bounds and count parity.
- Activity metadata audit, including leadership events.
- WF-3A regression suite.
- Playwright desktop/mobile acceptance.
- Documentation and final change audit.

**Dependencies:** Stages 1–5.
**Likely files/domains:** test suites, docs, no new product surface.
**Schema/API/UI:** none expected; fix-only.
**Security:** no P0/P1 security or integrity finding; no lead permission bypass.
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

### 13.9 Project Leadership

61. A Project may have zero or one Project Lead; zero leads is a valid state.
62. A Workspace MEMBER can be assigned as Project Lead without any change to
    their Workspace role.
63. A user can lead multiple Projects and remain a regular contributor in other
    Projects.
64. Assigning a lead requires an `ACTIVE` member of the same Workspace; a
    non-member, foreign membership, or disabled membership is rejected with
    `404 LEAD_MEMBERSHIP_NOT_FOUND`.
65. Cross-Workspace lead assignment is impossible at the database boundary and
    is rejected by the API even with manipulated IDs.
66. Only OWNER/ADMIN can assign, reassign, or remove a Project Lead; a MEMBER
    lead cannot self-assign or reassign leadership.
67. A Project Lead receives no implicit Workspace OWNER/ADMIN privileges.
68. A Project Lead receives no implicit Task assignment, Task edit, Task archive,
    or transition authority beyond the existing creator/assignee rules.
69. A Project Lead receives no access to private resources, personal annotations,
    reports, findings, discussions, or other D-02 content.
70. A Project Lead is subject to Workspace tenant isolation and archived
    Workspace/Project restrictions with no exception.
71. Removing a lead does not delete the Project, its Tasks, or its history.
72. Changing a lead does not rewrite historical Task creator or assignee
    identities.
73. An archived Project cannot receive a new lead assignment, reassignment, or
    removal; its lead reference or historical snapshot remains readable.
74. Membership disable/delete clears the live lead reference and retains
    `leadNameSnapshot`; the Project can be reassigned by OWNER/ADMIN.
75. The Project list and detail show an active, disabled/former, removed, or
    unassigned lead state truthfully.
76. Lead assignment/reassignment/removal emit the correct Activity event with
    `fromMembershipId`/`toMembershipId` only; no lead name, email, or Project
    content is copied into metadata.
77. Concurrent lead assignment and membership disable serialize safely; the lead
    cannot remain live after the membership is disabled.
78. Concurrent lead assignment and Project archive serialize safely; no lead is
    assigned to an archived Project.
79. No `ProjectMember`, project role, project invitation, or duplicate
    Project/Task ownership model exists.
80. No editable duplicate Project progress or Task ownership is introduced for
    the lead.

---

## 14. Explicit exclusions

Project Manager V1 must **not** introduce:

- `ProjectMember`, project roles, project invitations, or project-specific
  privacy.
- More than one Project Lead per Project.
- Project Lead as a Workspace role, a permission bundle, or an implicit
  OWNER/ADMIN grant.
- Lead-specific Task assignment, Task edit, Task archive, or destructive
  authority.
- An automatic lead-change notification, digest, escalation, or approval
  workflow.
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
- Cross-Workspace Projects or cross-Workspace Task/Lead association.
- Changes to Workspace membership, roles, `TASK_PARTICIPANTS`, or the L1b Task
  Manager principal.
- Changes to the accepted WF-3A Task lifecycle, assignment, dependency,
  deliverable, activity, or draft-safety behavior beyond the additive Project
  field, filter, and lead responsibility.

---

## 15. Open non-blocking items and traceability

| Item | Status | Effect on V1 |
|---|---|---|
| `UQ-06` Task Manager UI naming vs L1b principal | `PROPOSED` | Copy-only; use "Projects"/"Project Manager" for the Project surface; do not conflate the L1b principal. |
| `UQ-10` formal definition of "open" | `PROPOSED` | V1 uses `archived = false` for open Projects and existing active Task statuses; no new persisted semantics. |
| `UQ-13` graph library | `DEFERRED` | No graph in V1. |
| `UQ-14` ProjectMember | `DEFERRED` | Excluded from V1 by `PD-PM-02`. |
| `UQ-22` lead permissions | `RESOLVED` | Project Lead grants no additional Task authority; existing predicates remain. |
| `UQ-23` departed lead | `RESOLVED` | Membership disable/delete clears the live reference and retains the snapshot. |
| `UQ-24` archived lead | `RESOLVED` | Archived Projects freeze assignment and retain history. |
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
| Project Lead | `PD-PM-07`–`PD-PM-10`; `WorkspaceMembership`; D-11 snapshot; `TaskAssignment` same-Workspace guard precedent. |
| Lead authorization boundary | `PD-PM-08`; `PD-PM-09`; `canManageProjects`, `canAssignTasks`, `canEditResearchTask` unchanged. |
| Lead lifecycle | `PD-PM-10`; `PD-PM-04` archive; `D-20`; membership disable/delete conventions. |
| Activity | `PD-PM-04`; `PD-PM-07`–`PD-PM-10`; existing `Activity`/`recordActivity` and task-activity allowlist. |
| Security | `PD-PM-02`; `PD-PM-08`; WF-3A tenant-isolation and route patterns. |

---

## 16. Definition of done

Project Manager V1 is done only when:

1. The additive schema, composite FK, Project Lead columns/FK/index/CHECK/
   triggers, indexes, event enums, and `LibraryResourceProject` restriction are
   applied and verified on a disposable database.
2. Project list/detail/activity APIs, lead assignment through `PATCH`, and the
   extended Task APIs implement §9.
3. The Workspace-authoritative list and detail UI implement §4 and §10,
   including assigned/unassigned/former lead states and OWNER/ADMIN assignment
   controls.
4. Every acceptance criterion in §13 passes, including §13.9 Project Leadership.
5. WF-3A and Journey regression suites remain green.
6. No excluded item from §14 exists.
7. An independent acceptance report records the result.
8. This contract is updated only with implementation evidence, not with
   unapproved scope.

**Implementation of Project Manager is not authorized until a separate mission
explicitly starts it from this contract.**

---

## 17. Implementation record (2026-12-08)

This section records what the implementation mission built. It is evidence, not
an independent acceptance verdict. **Implementation complete does not mean
independently accepted.**

### 17.1 Schema and migration

Migration `packages/db/prisma/migrations/20261208120000_project_manager_v1` is
forward-only and additive except for the approved `LibraryResourceProject`
cascade hardening:

- `ResearchTask.projectId TEXT NULL`.
- Composite FK `(workspaceId, projectId) -> Project(workspaceId, id)`
  `ON DELETE RESTRICT`.
- Indexes `(workspaceId, projectId, createdAt)` and
  `(workspaceId, projectId, archivedAt, status)`.
- `Project.leadMembershipId TEXT NULL` and `Project.leadNameSnapshot TEXT NULL`.
- `Project_leadMembershipId_fkey -> WorkspaceMembership(id) ON DELETE SET NULL`.
- `Project` index `(workspaceId, leadMembershipId)`.
- `Project_lead_snapshot_check`: a live lead requires a non-blank snapshot.
- `Project_lead_membership_guard` BEFORE INSERT/UPDATE trigger enforces
  same-Workspace, ACTIVE membership.
- `WorkspaceMembership_clear_project_lead_on_delete` and
  `..._on_disable` clear the live reference and retain the snapshot. The
  disable trigger returns `NEW` so the status transition is not cancelled.
- `LibraryResourceProject.workspaceId_projectId_fkey` changed
  `CASCADE -> RESTRICT`.
- Eleven `PROJECT_*` `ActivityType` values added.

No backfill. Existing Tasks have `projectId = NULL`; existing Projects have no
lead. Fresh migration, upgrade from the previous migration head, and schema
parity were verified on disposable PostgreSQL databases.

### 17.2 Services and APIs

Implemented in `apps/web/lib/projects.ts`, `apps/web/lib/research-tasks.ts`,
`apps/web/lib/project-activity.ts`, and `packages/core/src/projects.ts`:

- Bounded Project list with search, archived filter, keyset cursor, derived Task
  counts and a Project Lead summary.
- Project overview DTO with derived counts and permission flags.
- Create, edit, archive, restore and empty-only delete.
- Assign/reassign/remove Project Lead inside the Project update transaction.
- Project Activity read with an explicit metadata allowlist.
- Task create with optional Project, move, unfile, Project filter and Task DTO
  `projectId`/`project` summary.
- Lock order: `pg_advisory_xact_lock(hashtext(workspaceId))` → Project Lead
  target membership `FOR SHARE` → Project `FOR UPDATE`; Task association locks
  the Project then the Task. Paper filing locks the workspace and Project before
  re-checking `archived`.
- Activity events: `PROJECT_CREATED`, `PROJECT_UPDATED`, `PROJECT_ARCHIVED`,
  `PROJECT_RESTORED`, `PROJECT_DELETED`, `PROJECT_TASK_ASSOCIATED`,
  `PROJECT_TASK_MOVED`, `PROJECT_TASK_REMOVED`, `PROJECT_LEAD_ASSIGNED`,
  `PROJECT_LEAD_REASSIGNED`, `PROJECT_LEAD_REMOVED`. Metadata contains ids and
  field names only.

Routes:

- `GET/POST /api/w/[workspaceId]/projects`
- `GET/PATCH/DELETE /api/w/[workspaceId]/projects/[projectId]`
- `GET /api/w/[workspaceId]/projects/[projectId]/activity`
- Existing Task routes gained optional `projectId` on create/update/list.

### 17.3 UI

- `/w/[workspaceId]/projects` table-first list with search, archived filter,
  pagination, derived counts, Project Lead column and OWNER/ADMIN controls.
- `/w/[workspaceId]/projects/[projectId]` detail with overview, derived
  progress, canonical Task links, visible Papers, Project Lead control and
  Project Activity.
- Legacy `/projects` redirects to the Workspace-authoritative route.
- Task Manager gained a Project filter, Project column/badge, create-form
  Project selector and detail Project selector.
- Workspace navigation points to the canonical Project route.
- Empty/loading/error states and a 390 px-safe scrolling table are present.

### 17.4 Tests and verification

- `packages/core/tests/projects.test.ts` — pure authorization/lifecycle rules.
- `packages/db/tests/project-manager-migration.test.ts` — static migration guard
  plus gated live column/FK/trigger/CHECK/enum checks.
- `apps/web/lib/projects.db.test.ts` — Project list/counts, tenant isolation,
  lead assignment/reassignment/removal, departed lead snapshot, archived
  Project rules, deletion hardening and privacy-safe Activity.
- `apps/web/lib/research-tasks-project.db.test.ts` — Task association, move,
  unfile, cross-Workspace/archived rejection, concurrent moves and Activity.
- Route tests for Project list/detail/activity and the extended Task routes.
- Existing WF-3A Task, Journey, Library and membership suites remain part of the
  regression gate.

Runtime verification performed for this record:

- `prisma validate` and `prisma generate`.
- Fresh migration apply on a disposable database.
- Upgrade apply on a database containing the previous migration head plus
  existing Project/Task rows.
- `prisma migrate diff --exit-code` parity check.
- Core, DB, web unit and gated Project/Task database suites.
- Production `next build`.
- `git diff --check`.

### 17.5 Deferred / not claimed

- Independent acceptance is **not** performed; a separate audit is required.
- No `ProjectMember`, project roles, multi-lead model, duplicate progress,
  Project Journey node, time tracking, notification workflow or lead-specific
  Task authority exists.
- A MEMBER Project Lead still cannot assign Tasks. That remains a documented V1
  limitation, not a bug.
- Playwright browser coverage for the new Project surfaces is added as a
  regression spec, but independent acceptance still owns the final verdict.
