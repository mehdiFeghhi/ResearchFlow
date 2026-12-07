# Project Manager Readiness and Architecture Assessment

**Document type:** Product, architecture, and implementation-readiness assessment; implementation recorded separately, independent acceptance pending
**Date:** 2026-12-07 (implementation record added 2026-12-08)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Assessed HEAD / upstream:** `e1e4e3ba0b8dbbeb89f1e138527e9f7ba29d36f2` / equal (extended 2026-12-08 at `860a3db`; implementation recorded after `5ed4cfe`)
**WF-3A status:** Accepted (independent acceptance verdict `PASS`, published at `e1e4e3b`)
**Readiness verdict:** **READY** (updated 2026-12-07 after all six Project Manager blocking decisions were approved; extended 2026-12-08 for Project Leadership)
**Implementation status:** **IMPLEMENTED (2026-12-08), NOT INDEPENDENTLY ACCEPTED** — the evidence is recorded in `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` §17. Readiness and acceptance remain separate verdicts.

> **Amendment (2026-12-07).** The Product Owner explicitly approved all six
> Project Manager recommendations in the decision package: `PD-PM-01`–`PD-PM-06`
> in `WF-0-PRODUCT-DECISION-REGISTER.md` §5A. The original `READY WITH
> CONSTRAINTS` verdict, decision matrix, risks, and technical gaps are preserved
> below; this amendment updates their status where the decisions now resolve a
> blocker. Approval is **not** implementation. Project Manager still requires a
> separate, scoped implementation mission using
> `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`.

> **Amendment (2026-12-08).** The Product Owner approved four Project Leadership
> decisions, `PD-PM-07`–`PD-PM-10`, in `WF-0-PRODUCT-DECISION-REGISTER.md` §5B.
> They add an optional per-Project Lead responsibility, not a Workspace role, not
> a permission bundle, and not a `ProjectMember` system. The V1 contract now
> includes the lead schema, API, activity, lifecycle, and tests. Readiness remains
> `READY`.

> **Implementation record (2026-12-08).** The separately authorized Project
> Manager V1 implementation mission delivered the schema, migration, services,
> APIs, UI and tests described in `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`
> §17. This assessment's readiness verdict is unchanged. Implementation is
> **not** independent acceptance; a separate audit still owns that verdict.

---

## 1. Executive summary

ResearchFlow does **not** need a new project model. It already has a flat,
Workspace-owned `Project` that groups papers through
`WorkspacePaper.projectId`, plus a Project CRUD API and a small management
list. The missing capability is the **structured Project Manager interface**
approved by `PD-05`/`PD-08`, and its integration with the already-accepted
`ResearchTask` manager.

The technical path is clear and additive:

1. Add a single nullable canonical `ResearchTask.projectId` association with a
   composite Workspace FK.
2. Make Project Manager a Workspace-authoritative table + project detail surface
   that composes canonical `Project`, `WorkspacePaper`, `ResearchTask`, and
   `Activity` records.
3. Reuse the accepted Task Manager service, detail surface, status/assignment/
   dependency/deliverable rules, and activity feed. Do not introduce a second
   task model, a project membership model, or a project Journey node.
4. Keep Project as a flat scope: any active Workspace member can read it;
   OWNER/ADMIN manage it; paper filing is ordinary member library curation; task
   association follows task-edit authority.
5. Defer ProjectMember, project roles, direct report/finding associations,
   project-level deliverable aggregation, Project graph view, project templates,
   derived-project lineage, and time tracking.

The assessment found **no P0 security or tenant-isolation defect** in the
current Project implementation. The current code already uses route-Workspace
authorization, composite tenant FKs for paper filing, 404 semantics for foreign
IDs, and read-time Library visibility filtering.

At the time of the original assessment, implementation was **not authorized to
start** because several product decisions were explicitly `BLOCKED` or
`PROPOSED`:

- `UQ-04` — the canonical task-project association was `BLOCKED`; this is the
  central Project Manager capability.
- `UQ-02` — the definition of “manager” and management scope was `BLOCKED`; the
  current implementation uses Owner/Admin plus task creator/assignee rules.
- `UQ-05` / `UQ-06` — Project Manager IA placement and naming remained proposed.
- Archived-project behavior for **tasks** had no approved decision; only the
  paper-filing behavior was approved (`D-20`).
- The repository roadmap said T3-4a was the next implementation task; this
  mission selects Project Manager instead.

**Update (2026-12-07): every one of those blockers is now resolved by an explicit
Product Owner decision.** `PD-PM-01` approves the nullable task-project
association; `PD-PM-02` approves existing-role Project/Task authorization and
excludes `ProjectMember`; `PD-PM-03` approves the Workspace-authoritative
Project routes; `PD-PM-04` approves archived-Project behavior; `PD-PM-05`
approves the empty-only deletion policy; `PD-PM-06` resequences Project Manager
before T3-4a. The remaining `UQ-06` copy question is non-blocking for Project
Manager.

The first release is therefore **READY** for a separately authorized
implementation mission. "READY" means the product contract and prerequisites are
decided and the technical path is additive; it does **not** mean Project Manager
is implemented. The implementation contract is
`docs/architecture/PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`.

---

## 2. Git baseline and inspection scope

### 2.1 Verified baseline

| Item | Verified value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `e1e4e3ba0b8dbbeb89f1e138527e9f7ba29d36f2` |
| Upstream | `origin/feat/t3-3-chunk-persistence` at the same SHA |
| Tracked working-tree diff | Empty |
| Staged changes | None |
| Pre-existing untracked evidence | `T3-4A-SCOPE-AND-READINESS-REPORT.md`, `WF-0-PRODUCT-DECISION-REGISTER.md`, `WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md`, `docs/product/` |
| Accepted WF-3A commit | `e1e4e3ba0b8dbbeb89f1e138527e9f7ba29d36f2` |

No branch switch, reset, clean, stash, merge, commit, or push was performed.
The pre-existing untracked documents were read but not modified.

### 2.2 Documents reconciled

- `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md`
- `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md`
- `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md`
- `docs/product/RESEARCHFLOW-PRODUCT-VISION.md`
- `docs/product/RESEARCHFLOW-UX-ARCHITECTURE.md`
- `docs/product/RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md`
- `docs/product/RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md`
- `docs/architecture/ARCHITECTURAL_DECISIONS.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md`
- WF-1/WF-2.1/WF-3A implementation and acceptance reports.

### 2.3 Implementation inspected

- `packages/db/prisma/schema.prisma`
- `packages/core/src/permissions.ts`
- `packages/core/src/research-tasks.ts`
- `apps/web/lib/projects.ts`
- `apps/web/lib/project-api.ts`
- `apps/web/lib/research-tasks.ts`
- `apps/web/lib/research-task-activity.ts`
- `apps/web/lib/journey.ts`
- Project APIs under `apps/web/app/api/w/[workspaceId]/projects/**`
- Paper-project filing route and picker
- `apps/web/app/(dashboard)/projects/page.tsx`
- `apps/web/components/project-manager.tsx`
- `apps/web/components/project-picker.tsx`
- Workspace Task route and Task Manager components
- Journey schema/service and existing project/task/Journey tests.

This is a source and architecture assessment. No application test suite or
database migration was executed for this report.

---

## 3. Product concept boundaries

### 3.1 Boundary model

| Concept | Intended responsibility | Not responsible for |
|---|---|---|
| **Workspace** | Tenant, membership, authorization, and collaboration boundary. Owns Projects, papers, tasks, Library resources, Journey paths, reports, findings, activity. | Project-level membership or a second tenancy layer. |
| **Project** | Flat Workspace-owned scope for one research effort. Groups papers and (after approval) tasks; carries lifecycle/archive state, optional Project Lead, and derived progress. | Being a tenant, a membership boundary, a Journey node, a task model, or a generic folder tree. |
| **ResearchTask** | Canonical human work item with status, priority, assignee, dependencies, deliverables, discussion, activity. | Being owned by a Project or sharing the Journey’s state machine. |
| **Project Lead** | Optional per-Project responsibility for coordination and monitoring. Visible responsible person. | A Workspace role, a permission bundle, a ProjectMember entity, or a replacement for Task creator/assignee authority. |
| **Task Manager** | Structured management view over canonical `ResearchTask`. | Creating a second task model or a project membership role. |
| **Project Manager** | Structured management view over canonical `Project`, composing papers, tasks, activity, Project Lead, and derived progress. | Creating a second Project, a ProjectMember system, or a separate task manager. |
| **Research Journey** | Researcher-owned trajectory over canonical entities, including tasks. | Representing a Project as a node or using Project membership as path membership. |
| **Library / canonical resources** | Workspace-owned Paper/WorkspacePaper/LibraryResource, annotations, topics, reports, findings, documents. | Being copied into a Project merely to appear in a project view. |
| **Activity** | Shared collaboration events for canonical changes. | A security audit replacement or a content store. |
| **TimeEntry (future)** | Native time attribution to Workspace, optional Project, optional Task. | A prerequisite for Project Manager or a reason to add a parallel Project model. |

### 3.2 What is approved versus proposed

`PD-05` approves structured Task Manager and Project Manager interfaces.
`PD-08` approves table-primary management with a secondary management graph.
`PD-11` approves canonical reuse: no duplicate Task/Project/Paper model.
`ADR-004` makes Project flat and `ADR-005` defers `ProjectMember`.

The **task-project association is now approved but not implemented**.
`PD-PM-01` approves one nullable `ResearchTask.projectId` with a composite
Workspace FK and zero-or-one Project. `WF-0-PRODUCT-DECISION-REGISTER.md` §13
records `UQ-04` as resolved by that decision. `DATA_MODEL.md` §3.2 still
describes the pre-approval state: reports/findings/tasks do not carry a project
FK and adding one was future work. The schema confirms the implementation gap.

The **Project Lead responsibility is now approved but not implemented**.
`PD-PM-07`–`PD-PM-10` approve an optional per-Project lead referencing an
existing Workspace member, with no role change and no `ProjectMember`. The
schema has no lead field and the current Project DTO/UI has no lead identity.
This is a product-contract addition, not a current capability.

Do not treat the product documents’ project-scope composition sketches as
implemented functionality.

---

## 4. Existing implementation inventory

### 4.1 Project model and lifecycle

| Capability | Evidence | Status |
|---|---|---|
| Flat Workspace-owned Project | `packages/db/prisma/schema.prisma:754-775` | **IMPLEMENTED** |
| Name, description, archive boolean, manual sort order, creator id, timestamps | Same model; limits in `apps/web/lib/projects.ts:19-21` | **IMPLEMENTED** |
| No `ProjectMember` | Schema and `ADR-005`; no member model | **IMPLEMENTED AS DEFERRED** |
| Project read is Workspace-wide | `canViewProjects` in `packages/core/src/permissions.ts:17-24`; service lookup by `workspaceId` | **IMPLEMENTED** |
| Project management is OWNER/ADMIN | `canManageProjects`; every project write route checks it | **IMPLEMENTED** |
| Archive is a boolean, not a status/history object | `Project.archived`; no `archivedAt` | **IMPLEMENTED WITH GAP** (historical archive time not stored) |
| Project creator has no name snapshot | `Project.createdById` only; no `createdByNameSnapshot` | **GAP** for durable attribution |
| Project owner/responsible researcher field | None | **NOT APPROVED / NOT IMPLEMENTED** |
| Optional Project Lead | No `leadMembershipId`/`leadNameSnapshot`; no lead in DTO/UI | **APPROVED** by `PD-PM-07`–`PD-PM-10`; **NOT IMPLEMENTED** |

### 4.2 Project APIs and service

| Capability | Evidence | Status |
|---|---|---|
| List projects | `apps/web/lib/projects.ts:118-139`; `GET /api/w/[ws]/projects` | **IMPLEMENTED** |
| Include/exclude archived | `includeArchived` query; default hides archived | **IMPLEMENTED** |
| Get one project | `apps/web/lib/projects.ts:141-161`; `GET /api/w/[ws]/projects/[id]` | **IMPLEMENTED** |
| Create/update/archive/restore/delete | `apps/web/lib/projects.ts:163-268`; project routes | **IMPLEMENTED** |
| Hard delete only empty project | Service counts `workspacePapers`; FK `RESTRICT` | **IMPLEMENTED** for papers |
| File/unfile paper | `apps/web/lib/projects.ts:278-314`; paper-project route | **IMPLEMENTED** |
| Reject filing into archived project | `PROJECT_ARCHIVED` 409 | **IMPLEMENTED** (single-request check) |
| Cross-Workspace project/paper denial | Workspace-qualified lookups; composite FK; tests | **IMPLEMENTED** |
| Project list pagination/search | None; `listProjects` returns all matching rows | **GAP** |
| Accurate project task progress | No task-project relation; no project task counts | **GAP** |
| Project activity/audit events | No `PROJECT_*` ActivityType/AuditAction; project writes emit none | **GAP** |
| Project detail DTO | None; only project + paper count | **GAP** |

### 4.3 Project UI

| Capability | Evidence | Status |
|---|---|---|
| `/projects` CRUD list | `apps/web/app/(dashboard)/projects/page.tsx`; `project-manager.tsx` | **IMPLEMENTED (small CRUD)** |
| Workspace-authoritative Project page | No `apps/web/app/w/[workspaceId]/projects/**` | **GAP** |
| Project detail/home | No `/projects/[projectId]` route | **GAP** |
| Table-first Project Manager | Current UI is a vertical admin list, not a structured table | **IMPLEMENTED WITH GAP** |
| Project search/filter/pagination | Current list has no search, no cursor, no table columns | **GAP** |
| Project-level task progress/rollups | None | **GAP** |
| Project activity section | None | **GAP** |

### 4.4 Paper/resource association

| Capability | Evidence | Status |
|---|---|---|
| Paper home filing | `WorkspacePaper.projectId` nullable; composite FK | **IMPLEMENTED** |
| Re-file replaces previous project; unfiling null | `DATA_MODEL.md` §3.4; service | **IMPLEMENTED** |
| Library resource project references | `LibraryResourceProject` append-only reference history | **IMPLEMENTED** |
| Project references are non-granting | `DATA_MODEL.md`; Library reference service | **IMPLEMENTED** |
| Project never broadens paper visibility | `libraryResourceReadScopeWhere` in project service | **IMPLEMENTED** |
| Reports/findings direct project association | No `projectId` on `ReadingReport`/`ResearchFinding` | **NOT IMPLEMENTED** |
| Deliverables direct project association | `TaskDeliverable` is task-scoped only | **NOT IMPLEMENTED** |

Important distinction: `WorkspacePaper.projectId` is the **home filing**
(one project per paper in a Workspace). `LibraryResourceProject` is append-only
**reference history**. They must not be collapsed into a new project-resource
join table.

### 4.5 ResearchTask and Task Manager

| Capability | Evidence | Status |
|---|---|---|
| Canonical human task | `ResearchTask` schema | **IMPLEMENTED** |
| Lifecycle status/priority/due date | `packages/core/src/research-tasks.ts` | **IMPLEMENTED** |
| Single active assignment + history | `TaskAssignment`; DB trigger/partial unique index | **IMPLEMENTED** |
| Dependencies + cycle checks | `TaskDependency`; service advisory lock | **IMPLEMENTED** |
| Deliverables + withdrawal | `TaskDeliverable`; typed anchors | **IMPLEMENTED** |
| Task activity | `research-task-activity.ts`; task activity API | **IMPLEMENTED** |
| Workspace-authoritative Task Manager route | `/w/[workspaceId]/work/tasks` | **IMPLEMENTED** |
| Task detail, filters, progress, pagination | WF-3A services/UI | **IMPLEMENTED** |
| Task-project association | `ResearchTask` has no `projectId` | **ABSENT** |
| Task filter by project | `ResearchTaskFilters` has no project filter | **ABSENT** |
| Project badge/link on task | Task DTO has no project summary | **ABSENT** |
| Project-level task rollups | No project aggregation | **ABSENT** |

### 4.6 Journey

| Capability | Evidence | Status |
|---|---|---|
| Workspace-scoped paths and ordered nodes | `JourneyPath`, `JourneyPathNode` | **IMPLEMENTED** |
| Canonical node types `PAPER/TASK/TOPIC/REPORT/FINDING` | `JourneyEntityType` | **IMPLEMENTED** |
| Project as a Journey node | Not an enum value; no project target loader | **NOT IMPLEMENTED (by design)** |
| Project scope on a path | No `projectId` on `JourneyPath` | **NOT IMPLEMENTED** |
| Task node link to Task Manager | `apps/web/lib/journey.ts:486-495` | **IMPLEMENTED** |

Project is a scope/container, not a Journey node. This is consistent with
`PD-11`, `PD-12`, the UX architecture’s “Projects are scopes, not silos,” and
`WV-14`’s proposed direction.

### 4.7 Time tracking

| Capability | Evidence | Status |
|---|---|---|
| `TimeEntry` model/API/UI | None in schema or routes | **NOT IMPLEMENTED** |
| Native time architecture | `SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md` | **ASSESSMENT ONLY** |
| Solidtime/Kimai dependency | Not adopted | **NOT APPROVED** |
| UD1–UD13 decisions | Unresolved | **BLOCKED** |

---

## 5. Decision matrix

Status values in this matrix are: `APPROVED`, `PROPOSED`, `DEFERRED`,
`BLOCKED`, `SUPERSEDED`, `IMPLEMENTED`, `IMPLEMENTED WITH GAP`.

> **Matrix amendment (2026-12-07).** The `Status` column now records the
> **decision state**, not delivery. `APPROVED`/`RESOLVED` means the Product Owner
> has decided the question; the `Current implementation` column records what
> actually exists. No row marked `APPROVED` should be read as implemented.

| ID | Question | Status | Existing decision | Evidence | Current implementation | Conflict/gap | Recommendation | Requires user decision? |
|---|---|---|---|---|---|---|---|---|
| `PM-Q01` | Is Project a flat Workspace container, not a hierarchy or membership boundary? | IMPLEMENTED | `APPROVED` via `ADR-004`/`ADR-005`; `PD-05` calls it a management view, not a new model | `ARCHITECTURAL_DECISIONS.md` §ADR-004/005; `DATA_MODEL.md` §3.2 | `Project` is flat; no `ProjectMember`; `WorkspacePaper.projectId` only | None | Keep flat; do not add nesting or ProjectMember in v1 | No |
| `PM-Q02` | Is a structured Project Manager interface required? | IMPLEMENTED WITH GAP | `APPROVED` by `PD-05` | `WF-0` §5.5 | Current `/projects` is a small CRUD list | Interface exists in name, not structured form | Build a table-first Project Manager over canonical `Project` | No |
| `PM-Q03` | Who can read and manage Projects? | RESOLVED | View = any ACTIVE member; manage = OWNER/ADMIN (`PD-PM-02`) | `permissions.ts:17-30`; `WF-0` §5.6/§5A.2 | Enforced in service/routes | Manager definition was `UQ-02` BLOCKED; now resolved | Use workspace-wide read and OWNER/ADMIN management for v1; no new role | No — `PD-PM-02` |
| `PM-Q04` | Is there a canonical task-project association? | APPROVED | `PD-PM-01` approves one nullable `ResearchTask.projectId`; not implemented | `WF-0` §5A.1; schema | No `ResearchTask.projectId` yet | Project cannot yet authoritatively compose tasks | Add one nullable `ResearchTask.projectId` + composite FK; no duplicate ProjectTask model | No — `PD-PM-01` |
| `PM-Q05` | Can a Task belong to zero, one, or many Projects? | APPROVED | `PD-PM-01`: zero or one Project in V1 | `WF-0` §5A.1 | None | Multi-project tasks would require a join model and more complex rollups | Zero or one Project; revisit many-to-many only if explicitly required | No — `PD-PM-01` |
| `PM-Q06` | Where does Project Manager live in the IA? | APPROVED | `PD-PM-03`: `/w/[workspaceId]/projects` + detail | `WF-0` §5A.3 | `/projects` is a top-level nav item; no Workspace route | Broader nav/IA remains open | Add the two Workspace routes; retain Projects as a scope entry, not a new product silo | No — `PD-PM-03` |
| `PM-Q07` | What is the user-facing name? | PROPOSED | Project routes are approved; Task Manager principal naming is `UQ-06` | `WF-0` §5.5/§13/§5A.3 | Current nav says “Projects”; Task UI says “Tasks” | Internal component name `ProjectManager` is not a user-facing decision | Use “Projects”/“Project workspace” in UI; reserve “Task Manager” for the L1b principal | No for Project Manager — copy-only |
| `PM-Q08` | What does a Project contain in v1? | APPROVED | `PD-PM-01`/`PD-PM-04`: papers/resources + associated Tasks now approved | `WF-0` §5.5/§5.8/§5A | Papers via `WorkspacePaper.projectId`; references via `LibraryResourceProject`; no tasks | Task composition approved but not implemented; reports/findings have no project FK | V1: overview, tasks, papers, activity, derived counts. No ProjectMember, no direct reports/findings, no time | No — `PD-PM-01`/`04` |
| `PM-Q09` | Is Project lifecycle just active/archived? | APPROVED | `PD-PM-04`; `D-20` approves archived paper lifecycle | `P0` D-20; `WF-0` §5A.4 | Boolean `archived`; archive/restore API | No `archivedAt`; no task-archive cascade | Keep boolean archived in v1; show Active/Archived; do not invent a completed status | No — `PD-PM-04` |
| `PM-Q10` | What happens to Tasks when a Project is archived? | APPROVED | `PD-PM-04`: no new associations; existing Tasks readable/preserved; task lifecycle independent | `WF-0` §5A.4 | No task-project link | Implementation pending | Keep existing Tasks readable and governed by task rules; reject new association; allow move out/unfile | No — `PD-PM-04` |
| `PM-Q11` | Can an archived Project accept new papers/tasks? | APPROVED | Papers: no (D-20); tasks: no (`PD-PM-04`) | `P0` D-20; `WF-0` §5A.4 | Paper filing rejects `PROJECT_ARCHIVED`; no task filing yet | Task behavior must be implemented | Reject new task association with `409 PROJECT_ARCHIVED`; preserve existing links; restore re-enables | No — `PD-PM-04` |
| `PM-Q12` | Can an archived Project be edited? | APPROVED | `PD-PM-04`: OWNER/ADMIN may edit metadata and restore; no new project-scoped work | `P0` D-20; `WF-0` §5A.4 | `updateProject` allows rename/description/restore while archived | No explicit server rule for task association yet | Block new content associations; allow OWNER/ADMIN metadata edit and restore | No — `PD-PM-04` |
| `PM-Q13` | What happens when a Project with tasks is hard-deleted? | APPROVED | `PD-PM-05`: hard delete prohibited when dependents exist; archive instead | `WF-0` §5A.5; `projects.ts`; schema | Paper non-empty -> `409 PROJECT_NOT_EMPTY`; task FK absent; `LibraryResourceProject` currently cascades | Tasks/references could be lost without the approved rule | Block hard delete when papers, tasks, or references exist; `RESTRICT` FKs; archive is normal retirement | No — `PD-PM-05` |
| `PM-Q14` | Should progress be persisted on Project? | APPROVED | `PD-PM-04` derived progress; no persisted percentage | `WF-0` §5A.4 | `Project` has no progress fields; Task progress exists | Persisted progress would drift | Derive counts from canonical tasks; no persisted progress column | No |
| `PM-Q15` | How is project activity/audit represented? | IMPLEMENTED WITH GAP | `PD-PM-04` requires preserved Activity; V1 contract defines events | `WF-0` §5.6/§5A.4 | No `PROJECT_*` ActivityType; project writes emit nothing | Management actions are not discoverable in the activity feed | Add allowlisted Project Activity events in V1; see V1 contract; no content in metadata | No — implementation detail |
| `PM-Q16` | Is `ProjectMember` or a project role needed? | DEFERRED | `DEFERRED` by `ADR-005`; `UQ-14` | `ARCHITECTURAL_DECISIONS.md` §ADR-005; `DATA_MODEL.md` §3.3 | No ProjectMember | Adding it now would create a second RBAC model | Do not add in v1; workspace membership remains project access | No |
| `PM-Q17` | Should Project have an owner/responsible researcher field? | DEFERRED | Not approved | `ADR-005`; `Project` has only `createdById` | No owner/responsible field; no creator name snapshot | A list/detail “owner” column cannot be authoritative | Omit owner/responsible in v1; management is OWNER/ADMIN. If required later, add an explicit owner + D-11 snapshot decision | **Yes** if required |
| `PM-Q18` | Should reports/findings be directly associated with Projects? | DEFERRED | `DEFERRED`/not implemented; `DATA_MODEL.md` sketches are future | `ReadingReport`/`ResearchFinding` have no `projectId` | No direct relation | Project detail cannot truthfully show reports/findings | Exclude in v1; show papers only. A direct project association is a separate additive decision | **Yes** for future |
| `PM-Q19` | Should deliverables be aggregated at project level? | DEFERRED | Not approved | `TaskDeliverable` is task-scoped | Only task detail has deliverables | Aggregation needs a new query and visibility rules, not a new model | Defer to phase 2; derive through tasks if approved | **Yes** |
| `PM-Q20` | Is Project a Journey node or Journey scope? | IMPLEMENTED | Project is not a node (`PD-11`/`PD-12`; UX §2.4); Journey is distinct | `JourneyEntityType` has no Project; `JourneyPath` has no project | Task nodes link to Task Manager; no project node | Adding a Project node would conflate management and trajectory | Keep Project out of Journey; task nodes remain canonical; project context can be a future inspector badge, not a node | No (existing decision) |
| `PM-Q21` | What is the Project list/pagination contract? | IMPLEMENTED WITH GAP | `PD-08` requires table scale and stable URL state | `WF-0` §5.8 | `listProjects` is unbounded; no search/cursor | Large Workspaces can return all projects and all visible paper ids | Add bounded cursor pagination, search, archived filter, accurate counts; cap `limit` | No (implementation quality) |
| `PM-Q22` | Does Project name need uniqueness? | IMPLEMENTED WITH GAP | Not decided; current duplicates allowed | `T2-2-IMPLEMENTATION-REPORT.md` (Project model section); `projects.ts` has no unique name | Duplicates allowed | Duplicate names can confuse a table but IDs are stable | Keep duplicates in v1; add a clear project id/link; revisit uniqueness with product approval | **Yes** if uniqueness desired |
| `PM-Q23` | How should future TimeEntry reference Project/Task? | BLOCKED | `UD1`–`UD13` unresolved; Solidtime assessment recommends native optional project/task | `SOLIDTIME…` §6.7, §11.2 | No TimeEntry model | Time attribution can drift if task moves projects | Native TimeEntry with Workspace + optional Project + optional Task; store project attribution at entry time; block Project hard delete when time exists | **Yes** (UD1–UD13 later) |
| `PM-Q24` | Should external time tools be integrated? | DEFERRED | Assessment only: use Solidtime as reference, not a dependency | `SOLIDTIME…` §12 | No integration | A deployed Solidtime/Kimai would duplicate Project/Task/Organization concepts | Keep external integration optional and out of Project Manager v1 | **Yes** if desired |
| `PM-Q25` | What is the implementation sequence relative to T3-4a? | RESOLVED | `PD-PM-06` approves Project Manager before T3-4a; T3-4a scope preserved | `DEVELOPMENT_ROADMAP.md:106`; `IMPLEMENTATION_PLAN.md:184`; `WF-0` §5A.6 | Project Manager not started; T3-4a not started | Sequencing conflict is now resolved | Project Manager V1 first, then T3-4a; see `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` | No — `PD-PM-06` |
| `PM-Q26` | Is there an optional Project Lead? | APPROVED | `PD-PM-07`: zero-or-one lead per Project; same-Workspace member; user may lead multiple Projects | `WF-0` §5B.1; `Project`; `WorkspaceMembership` | No lead field, DTO, or UI | Projects have no responsible-person identity | Add optional lead reference + name snapshot; no ProjectMember | No — `PD-PM-07` |
| `PM-Q27` | Does Project Lead grant Workspace or Task authority? | RESOLVED | `PD-PM-08`: no role, Task-predicate, private-resource, tenant, archive, or destructive-operation bypass | `WF-0` §5B.2; `permissions.ts`; `canAssignTasks`; `canEditResearchTask` | No lead exists; current predicates are role/task based | Leadership could be mistaken for a permission bundle | Keep all existing predicates authoritative; document coordination limitations | No — `PD-PM-08` |
| `PM-Q28` | What does a Project Lead do? | APPROVED | `PD-PM-09`: coordinate, monitor Tasks, review derived progress, help coordinate, be visible, update assignment subject to `PD-PM-02` | `WF-0` §5B.3; derived progress | No lead surface | No defined responsibility | Show lead in list/detail/activity; no duplicate progress or task ownership | No — `PD-PM-09` |
| `PM-Q29` | How is lead assignment/lifecycle handled? | APPROVED | `PD-PM-10`: same-Workspace ACTIVE member; zero-or-one; removal keeps Project/Tasks; archived freezes new assignment; history retained | `WF-0` §5B.4; `D-11`; `D-20`; membership conventions | No lead schema/lifecycle | Cross-Workspace/non-member assignment would be possible without a guard | Add lead membership ref + snapshot + guard/cleanup triggers; archived freeze | No — `PD-PM-10` |

---

## 6. Current architecture and domain relationships

```text
Workspace (tenant/security boundary)
├── WorkspaceMembership (owner | admin | member)
├── Project (flat; archived boolean)
│   ├── WorkspacePaper.projectId (home filing; one project per paper)
│   ├── LibraryResourceProject (append-only reference history; non-granting)
│   └── leadMembershipId (optional Project Lead; not a role)
├── ResearchTask (canonical human task)
│   ├── TaskAssignment (single active + history)
│   ├── TaskDependency (task-to-task, cycle-checked)
│   ├── TaskDeliverable (task-scoped typed anchor)
│   ├── Discussion (TASK anchor)
│   └── Activity (research_task resource)
├── ReadingReport / ResearchFinding (no projectId)
├── LibraryResource / WorkspacePaper (paper visibility)
├── JourneyPath
│   └── JourneyPathNode (PAPER | TASK | TOPIC | REPORT | FINDING)
└── Activity / AuditEvent

Missing in this diagram:
  ResearchTask.projectId  (the task-project association)
  Project.leadMembershipId / leadNameSnapshot (the Project Lead)
  Project activity types
  Project detail DTO/route
  TimeEntry
```

### 6.1 Verified current behavior

- `Project` is Workspace-scoped and flat; no `ProjectMember`.
- Project read is workspace-wide; create/update/archive/restore/delete are
  OWNER/ADMIN.
- Paper filing is a single nullable `WorkspacePaper.projectId`; cross-Workspace
  filings are blocked by a composite FK; archived projects reject new filings.
- A project never grants paper access; project paper reads use the Library
  read-scope predicate.
- Tasks are workspace-readable and independent of Projects today; the optional
  association is approved by `PD-PM-01` but not implemented.
- Task edit is creator/OWNER/ADMIN; assignment is OWNER/ADMIN; assignee may
  transition; dependencies are creator/OWNER/ADMIN; deliverables are
  creator/assignee/OWNER/ADMIN.
- Journey task nodes resolve to
  `/w/<workspaceId>/work/tasks?task=<taskId>`.
- Project is not a Journey entity type and has no project scope on a path.
- No Project activity events exist.
- No Project Lead field, DTO, or UI exists; `leadMembershipId`/`leadNameSnapshot` are approved but unimplemented.
- No project detail route exists; `/projects` is session-default, not
  Workspace-authoritative.

### 6.2 Documentation/implementation discrepancies

| Discrepancy | Evidence | Consequence |
|---|---|---|
| `DATA_MODEL.md` historical sketches show `projectId` on reports/findings, but the schema does not | `DATA_MODEL.md` §5/§6 vs `schema.prisma` `ReadingReport`/`ResearchFinding` | Do not build a Project detail reports/findings tab without a new decision. |
| `WF-0` says no task-project link and `UQ-04` was `BLOCKED`; product docs assume project task composition | `WF-0` §5.5/§13; `RESEARCHFLOW-UX-ARCHITECTURE.md` §9.18; `RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md` WF-4 | `PD-PM-01` now approves the association; the central Project Manager capability is decided but not implemented. |
| `WF-0` says current Project page is a small CRUD list; current nav still exposes it as a destination | `WF-0` §3.2; `app-shell.tsx` | Project Manager routes are now approved by `PD-PM-03`; the broader nav/IA remains open. |
| Roadmap said T3-4a was next; WORKSTATION plan said Task/Project management next | `DEVELOPMENT_ROADMAP.md:106`; `IMPLEMENTATION_PLAN.md:184`; `WORKSTATION…` §15 | Resolved by `PD-PM-06`: Project Manager V1 precedes T3-4a; T3-4a scope preserved. |
| Project has no creator name snapshot | `Project.createdById`; D-11 snapshot pattern used elsewhere | Creator attribution is not durable after user deletion. |
| Project list is unbounded | `listProjects` returns all rows and includes all visible paper ids | Scale/payload risk for the Project Manager table. |

---

## 7. Recommended Project Manager product model

### 7.1 Definition

A **Project** is a flat, Workspace-owned research scope that groups a bounded
body of work: home-filed papers, associated canonical Tasks, and project
activity. It is not a tenant, not a membership boundary, not a task model, and
not a Journey node.

A Project may be:

- created by OWNER/ADMIN;
- read by any active Workspace member;
- renamed, reordered, archived, restored, and (when empty) deleted by
  OWNER/ADMIN;
- associated with papers by any active member (existing paper-curation rule);
- associated with Tasks using the task-edit authority proposed below.

### 7.2 Task-project relationship recommendation

**Recommended v1: single nullable `ResearchTask.projectId`.**

Why this is the smallest model:

- Mirrors the existing `WorkspacePaper.projectId` home-filing model.
- Keeps a task in zero or one Project; a task can be unfiled.
- Makes project task filters and rollups simple and indexable.
- Requires one additive nullable column and one composite FK; no backfill.
- Preserves `PD-11`: no duplicate ProjectTask model.
- Allows a Task to move between Projects by updating one field, with full
  activity history.

Alternative considered:

| Alternative | Assessment |
|---|---|
| `ProjectTask` join table (task in many projects) | Flexible but more complex authorization, rollups, and UI; no approved multi-project requirement. Defer. |
| Tags/JSON on Task | Rejected: not queryable with integrity, cannot enforce tenant/project FK, violates canonical relation guidance. |
| Project as a task owner / second task model | Rejected: duplicates `ResearchTask`, violates `PD-11`. |

**Decision status:** `UQ-04` is resolved by `PD-PM-01`, which approves this
zero-or-one design. The schema change is not implemented in this mission.

### 7.3 Project lifecycle recommendation

- Keep `Project.archived` boolean; do not invent a completed status in v1.
- Active project: visible in active pickers; accepts papers and new task
  associations.
- Archived project: readable, hidden from active project pickers, rejects new
  paper filings and new task associations; preserves existing papers/tasks and
  historical links; remains retrievable through direct ID and project detail.
- Restore returns it to active.
- Hard delete only when the project has no papers, no tasks, and no future time
  entries; otherwise `409 PROJECT_NOT_EMPTY` and archive is the normal action.
- Do not cascade archive to Tasks. Tasks are canonical work items with their own
  lifecycle; a project archive is a scope decision, not a task cancellation.

The paper half of this is approved (`D-20`); the task half is approved by
`PD-PM-04`. Implementation remains pending.

### 7.4 Progress and reporting

Derive all project progress from canonical tasks:

- total tasks (optionally excluding archived tasks by default);
- active tasks = `TODO` + `IN_PROGRESS` + `BLOCKED`;
- completed tasks = `DONE`;
- cancelled tasks = `CANCELLED`;
- overdue tasks = active with `dueAt < now`;
- unassigned tasks if useful;
- no persisted percentage or composite productivity score in v1.

Use the existing Task progress semantics (`RESEARCH_TASK_ACTIVE_STATUSES`,
`isResearchTaskOverdue`) so the Project Manager cannot disagree with the Task
Manager. Project progress must be computed from the same filtered task set used
by the project task table.

### 7.5 Project Lead recommendation

`PD-PM-07`–`PD-PM-10` add an optional per-Project Lead:

- zero or one lead per Project;
- the lead references an existing `WorkspaceMembership` in the same Workspace;
- a user may lead multiple Projects;
- the lead is visible in the Project list/detail and Activity;
- assignment/reassignment/removal is OWNER/ADMIN only;
- the lead receives no Workspace role change and no implicit Task authority;
- removal does not delete the Project or its Tasks;
- archived Projects freeze new assignment and retain the reference or name
  snapshot.

The recommended schema is a nullable `leadMembershipId` plus an immutable
`leadNameSnapshot`, with a simple membership FK and a same-Workspace/ACTIVE guard
trigger. A composite FK with `SET NULL` is not used because it would null the
non-null `workspaceId`; the existing `TaskAssignment` membership guard is the
precedent. The full contract is in
`PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` §6.8.

**Documented V1 limitation:** a MEMBER Project Lead can coordinate and monitor,
but cannot assign Tasks, edit another member's Task, archive/delete the Project,
or bypass private-resource or archived restrictions. Those operations remain
governed by the existing predicates. A future lead-specific authorization would
require a separate decision.

---

## 8. Proposed UX and first-release scope

### 8.1 IA and routes

Recommended:

- `/w/[workspaceId]/projects` — Workspace-authoritative Project Manager table.
- `/w/[workspaceId]/projects/[projectId]` — Project detail/home.
- Keep `/projects` as a legacy/session-default fallback during migration, or
  redirect it to the current Workspace route; do not create a second project
  model.
- Add a Project filter to the Task Manager URL:
  `/w/[workspaceId]/work/tasks?project=<projectId>`.
- Project detail task rows link to the canonical Task Manager selected task
  (`?task=<taskId>`), never a second task detail.

This is `UQ-05` (resolved by `PD-PM-03`) and `UQ-06` (copy-only, still open).
The route is otherwise consistent with the accepted WF-3A
Workspace-authoritative pattern.

### 8.2 Project list

Recommended table columns:

| Column | Source |
|---|---|
| Project | `Project.name` + link to detail |
| Project Lead | `leadMembershipId` + `leadNameSnapshot`, or "Unassigned"; former/disabled labeled |
| Status | `Active` / `Archived` from `archived` |
| Tasks | total, active, completed counts (derived) |
| Papers | visible home-filed `WorkspacePaper` count for viewer |
| Updated | `Project.updatedAt` |
| Created by | only if the product approves a durable attribution field; otherwise omit |
| Actions | Open, Edit, Archive/Restore, Delete when empty; lead assignment is an OWNER/ADMIN detail action |

Features:

- case-insensitive search over name/description;
- archived filter (default active only);
- sort by sortOrder/name/updated;
- bounded cursor pagination and accurate filtered totals;
- empty, loading, error, archived, no-access states;
- responsive 390 px table with contained horizontal scrolling;
- accessible table name and keyboard-accessible row actions.

The first release satisfies `PD-08`'s **table-primary** requirement. The
approved secondary management graph remains follow-up `PM-F1`; it is not
claimed complete in v1.

### 8.3 Project detail

Recommended first-release sections:

1. **Overview**: name, description, archived badge, created/updated metadata,
   Project Lead identity (or "Unassigned"), task counts/progress, paper count,
   actions permitted by role, and OWNER/ADMIN lead assignment.
2. **Tasks**: bounded table/list backed by the canonical task service filtered
   by project; row opens the canonical Task Manager detail; create task action
   pre-fills the project.
3. **Papers**: first page of visible home-filed papers plus a link to the
   existing Library project scope; do not copy paper content.
4. **Activity**: project lifecycle events, task-project association events, and
   Project Lead assignment/reassignment/removal events; no project description
   or lead name in metadata.

Not in first release: Members (no ProjectMember), Journey (no project node),
Reports/Findings (no direct project FK), Deliverables aggregation (task-scoped),
Time (no TimeEntry), project graph (secondary graph follow-up), templates,
lineage.

### 8.4 Task integration

- Task creation accepts optional `projectId`; a project must be active and in
  the route Workspace.
- Task update may set/clear `projectId`; the task must not be archived; moving
  into an archived project is rejected; moving out/unfiling is allowed.
- Task Manager gets a project filter and a project badge/column.
- Task detail gets a project selector (active projects; current archived project
  remains visible for unfiling) and a project link.
- Project task counts refresh when task events occur; reuse the accepted
  `research-task-events` source-aware pattern rather than a new store.
- Cross-project task dependencies remain allowed (they are work dependencies,
  not project membership).
- No bulk reassignment in v1 unless explicitly approved.

### 8.5 Authorization matrix for Project Manager

| Action | OWNER | ADMIN | MEMBER | Evidence/decision |
|---|---:|---:|---:|---|
| View project list/detail | Yes | Yes | Yes | `canViewProjects` |
| Create project | Yes | Yes | No | `canManageProjects` |
| Rename/describe/reorder project | Yes | Yes | No | `canManageProjects` |
| Archive/restore project | Yes | Yes | No | `canManageProjects` |
| Delete empty project | Yes | Yes | No | `canManageProjects` |
| File/unfile paper | Yes | Yes | Yes | `canFilePaperToProject` / existing curation rule |
| Create task with project | Yes | Yes | Yes (own task) | `canCreateResearchTask`; proposed |
| Move another user's task between projects | Yes | Yes | No | `canEditResearchTask` (creator/OWNER/ADMIN) |
| Move own task between projects | Yes | Yes | Yes | creator owns task |
| View project activity | Yes | Yes | Yes | Workspace member |
| Assign/reassign/remove Project Lead | Yes | Yes | No | `canManageProjects`; `PD-PM-10` |
| Act as Project Lead | Yes, if assigned | Yes, if assigned | Yes, if assigned | Responsibility only; no role change |
| Assign tasks as Project Lead | No new grant | No new grant | No new grant | `canAssignTasks` remains OWNER/ADMIN |
| Manage project members | — | — | — | **No ProjectMember in v1** |

The task association rule is approved by `PD-PM-02`. It keeps management
authority aligned with existing task editing and avoids inventing a
project-manager role. `PD-PM-08`/`PD-PM-09` keep Project Lead outside the
authorization matrix: it is not a role and grants no new permission.

---

## 9. Project/Task lifecycle and archive behavior

### 9.1 State model

```text
Project:  ACTIVE  <--restore--  ARCHIVED
             |                      |
             +---- archive ---------+

Task: TODO <-> IN_PROGRESS <-> BLOCKED
  |             |                |
  +--> CANCELLED +--> DONE <------+
  (DONE/CANCELLED terminal; archive is a separate Task.archivedAt state)
```

Project archive and Task archive are independent. Project archive is a scope
lifecycle; Task archive is a canonical task lifecycle.

### 9.2 Matrix

| Event | Project | Project Lead | Papers | Tasks | Journey | Future time |
|---|---|---|---|---|---|---|
| Project archived | Readable, hidden from active pickers, no new associations | Frozen; no assign/reassign/remove; reference/snapshot retained | Existing filings remain; no new filings | Existing links remain; no new task associations; task rules still apply | Task nodes unchanged | Historical entries remain; no new project entries |
| Project restored | Active again | Assignment editable again; snapshot-only lead requires assignment | Filing allowed | New associations allowed | Unchanged | New entries allowed |
| Project deleted | Only when empty of papers/tasks/time | No effect on eligibility; history in Activity | No cascade; `RESTRICT` | No cascade; `RESTRICT` | No effect | Blocked if time exists |
| Workspace archived | All project writes blocked | Read-only | Read-only | Read-only | Read-only | Read-only |
| Task archived | No effect on Project | No effect | No effect | Task read-only; project link retained | Task node remains subject to read/visibility | Existing time remains |

Project Lead assignment does not change the lifecycle of Papers, Tasks, or time.
A disabled/deleted lead membership clears the live reference but retains the
name snapshot; archived Projects do not receive new lead assignments.

The exact “Task in archived Project may still be edited” rule is a **new
decision**; the recommendation above preserves task lifecycle independence and
prevents silent data loss. If the Product Owner wants archived Projects to make
their Tasks read-only, that is a different, larger decision and must be
implemented as task-level policy, not by hiding UI only.

---

## 10. Authorization and tenant-isolation assessment

### 10.1 Current controls verified

- Project routes resolve the authoritative route Workspace via
  `resolveApiWorkspace`; Project IDs are workspace-qualified.
- `getProject`, `updateProject`, `deleteProject`, paper filing, and project
  retrieval all include `workspaceId`.
- `WorkspacePaper.projectId` uses
  `(workspaceId, projectId) -> Project(workspaceId, id)` with `RESTRICT`.
- Foreign project/paper IDs return `404 PROJECT_NOT_FOUND` /
  `PAPER_NOT_FOUND`; no session-default fallback in the API.
- Project paper queries use `libraryResourceReadScopeWhere`; project access
  does not broaden Library access.
- Project view is any active member; management is OWNER/ADMIN.
- Archived Workspace writes are rejected by `resolveApiWorkspace(..., { writable: true })`.

### 10.2 Required controls for the project-task association

The new association must enforce all of the following:

1. `ResearchTask.projectId` uses a composite FK
   `(workspaceId, projectId) -> Project(workspaceId, id)`; a cross-Workspace
   project ID must be impossible at the database boundary.
2. The API must validate the project in the route Workspace before update and
   return a uniform `404 PROJECT_NOT_FOUND` for missing/foreign projects.
3. A task in another Workspace must return `404 TASK_NOT_FOUND`.
4. Archived Project: reject new association with `409 PROJECT_ARCHIVED`;
   allow clearing/removing an existing association from an archived Project if
   approved.
5. Archived Task: reject all task mutations, including project changes.
6. Archived Workspace: reject all writes.
7. A Project association must not grant access to a Private paper, personal
   annotation, report, finding, or discussion. Paper/project visibility remains
   independent.
8. Activity metadata must be allowlisted; project names/descriptions/task titles
   must not be copied into Activity metadata.
9. Project list/detail counts must be visibility-filtered for papers and
   task-readable for tasks.
10. Project Lead uses a nullable `WorkspaceMembership` reference plus
    `leadNameSnapshot`; a database guard trigger enforces same-Workspace
    `ACTIVE` membership because a composite FK with `SET NULL` would null the
    non-null `workspaceId`.
11. The API must reject a missing/foreign/non-member/disabled lead membership
    with uniform `404 LEAD_MEMBERSHIP_NOT_FOUND`; archived Projects reject lead
    changes with `409 PROJECT_ARCHIVED`.
12. Lead assignment must not change Workspace roles or add a Task authorization
    predicate.

### 10.3 TOCTOU and concurrency risks

The current paper-filing flow checks `project.archived` and then updates the
paper in separate statements (`apps/web/lib/projects.ts:293-309`). A concurrent
archive can occur between the check and the update. The same pattern would be
worse for task association because Project Manager is expected to be a
multi-user surface.

Required design:

- Perform project association inside a transaction.
- Lock the Project row (`SELECT ... FOR UPDATE`) before checking `archived` and
  updating the task.
- Make Project archive/restore also lock the Project row in its transaction.
- For delete, count associations and rely on `RESTRICT` as a second line of
  defence; map `P2003` to `PROJECT_NOT_EMPTY`.
- Use one lock order (Project then Task) for every association/archive/delete
  path to avoid deadlocks.
- For lead assignment, take the Workspace advisory lock, lock the target
  membership `FOR SHARE`, then lock the Project row `FOR UPDATE`; a membership
  disable/delete holds the membership row and its trigger updates led Projects.
- Add concurrency tests that race archive vs association, delete vs association,
  lead assignment vs membership disable, and lead assignment vs archive.

The same locking pattern should be applied to the existing paper-filing path as
a small hardening change, because `D-20` requires “no new filings” once a
Project is archived.

### 10.4 Cross-Workspace negative cases

Every new Project Manager route must test:

- foreign project id in list/detail/update/delete;
- foreign task id in project task section;
- project id from another Workspace in task create/update;
- task id from another Workspace in project filter;
- paper id from another Workspace in project paper section;
- foreign, non-member, or disabled lead membership in project update;
- direct API calls that bypass UI hiding;
- archived Workspace mutations;
- former/disabled member session.

---

## 11. Proposed canonical data model

This section is design only. **No migration is authorized or implemented.**

### 11.1 Task-project association

```prisma
model ResearchTask {
  // ...existing fields...
  projectId String?

  project Project? @relation(
    fields: [workspaceId, projectId],
    references: [workspaceId, id],
    onDelete: Restrict
  )

  @@index([workspaceId, projectId, createdAt])
  @@index([workspaceId, projectId, archivedAt, status])
}

model Project {
  // ...existing fields...
  tasks ResearchTask[]
}
```

**Why necessary:** Project Manager cannot compose tasks without a canonical
association. **Current schema:** absent. **Migration:** additive, nullable
column + composite FK + two indexes; existing rows stay `NULL` (no backfill).
**Integrity:** composite FK prevents cross-Workspace; `onDelete: Restrict`
prevents silent project deletion; app rejects archived projects.
**Backward compatible:** yes; old clients omit the field, old tasks remain
unfiled.

### 11.2 Project list/detail read model

No new table. Add service-level DTOs and queries:

- project row: id, name, description, archived, sortOrder, updatedAt, paper
  count, task counts;
- project detail: project row + bounded task page + bounded paper page + project
  activity page;
- all counts derived, not persisted.

Project list query needs:

- `workspaceId` predicate;
- `archived` filter;
- case-insensitive name/description search;
- deterministic order by `(sortOrder, name, id)` or `(updatedAt, id)`;
- bounded limit with cursor;
- one task `groupBy` or aggregate for counts, not N+1 per project;
- visible paper count using the viewer's Library scope.

### 11.3 Activity and audit additions

Proposed additive enum values, not a new table:

```text
ActivityType:
  PROJECT_CREATED
  PROJECT_UPDATED
  PROJECT_ARCHIVED
  PROJECT_RESTORED
  PROJECT_DELETED
  RESEARCH_TASK_PROJECT_CHANGED   (or reuse RESEARCH_TASK_UPDATED + projectId metadata)
```

If `AuditEvent` is used for management actions, add matching `AuditAction`
values. Keep `targetType = "project"`, `targetId = projectId`, actor snapshots,
and allowlisted metadata. Add `projectId` to the task activity metadata
allowlist if using a task event for association changes.

### 11.4 Optional fields deliberately not recommended for v1

| Field | Why deferred |
|---|---|
| `Project.createdByNameSnapshot` | Useful for durable creator attribution but not required if Project Manager omits a creator column; add with a backfill decision if needed. |
| `Project.archivedAt` / `archivedByNameSnapshot` | Activity events provide time/actor; add only if lifecycle reporting requires it. |
| `Project.ownerId` / responsible researcher | No approved owner concept; would be a new project-management decision, not infer from `createdById`. |
| `ReadingReport.projectId` / `ResearchFinding.projectId` | No approved direct association; they can still be reached through a paper. Add only with a separate product/architecture decision. |
| `ProjectMember` / `ProjectRole` | Deferred by `ADR-005`; no current consumer. |
| `ProjectTask` join table | Only if multi-project tasks are explicitly approved. |
| `TimeEntry` | Separate time-tracking phase; UD1–UD13 unresolved. |

### 11.5 Index and query bounds

Recommended indexes:

- `ResearchTask @@index([workspaceId, projectId, createdAt])` for project task
  pages/filters.
- `ResearchTask @@index([workspaceId, projectId, archivedAt, status])` for
  progress rollups.
- `Project @@index([workspaceId, archived, sortOrder])` already exists; add
  name/id components only if the chosen cursor/sort requires it.
- `WorkspacePaper @@index([workspaceId, projectId])` already exists.

All list endpoints must cap page size (recommended 100), validate cursors, and
return stable next cursors. Project detail sections must each be independently
bounded; no unbounded relation include.

### 11.6 Project Lead model

```prisma
model Project {
  // ...existing fields...
  leadMembershipId String?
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

Why this is the correct shape:

- One nullable membership reference gives zero-or-one lead without a join table.
- `leadNameSnapshot` follows D-11 and preserves attribution when the membership
  is disabled or deleted.
- The membership FK uses `SET NULL`. A composite `(workspaceId, leadMembershipId)`
  FK with `SET NULL` would attempt to null the non-null `workspaceId`, so the
  established `TaskAssignment` convention is used instead: simple membership FK
  plus a database trigger that enforces same-Workspace and `ACTIVE` status.
- A `BEFORE DELETE` and `BEFORE UPDATE OF status` trigger on `WorkspaceMembership`
  clears the live lead reference and retains the name snapshot. It does not
  delete the Project, its Tasks, or its Activity.
- No unique index on `leadMembershipId`: a user may lead multiple Projects.
- No `ProjectMember` table or project role is created.
- New assignments require an `ACTIVE` member; archived Projects freeze the lead.
- The Project list/detail read includes the lead in the same bounded query; no
  per-row lead query.

---

## 12. Time-tracking architectural implications

Time tracking is **not** part of Project Manager v1 and no `TimeEntry` model is
approved. The existing assessment is clear: build natively later; use Solidtime
as a reference, not a dependency; do not import its Organization/Member/
ProjectMember/Client model.

### 12.1 Minimum decisions Project Manager should not foreclose

| Question | Recommended direction |
|---|---|
| Is Workspace always on a time entry? | Yes; Workspace is the tenant boundary. |
| Is Project always on a time entry? | No; optional. General Workspace time is valid. |
| Is Task always on a time entry? | No; optional. A Task is the most specific work context when present. |
| Can a time entry be Project-only? | Yes, for general project work. |
| Can a time entry be Task-only? | Yes; Project can be derived/blank depending on decision. |
| When a Task has a Project, must TimeEntry.projectId match? | Recommend storing project attribution at entry time and not silently rewriting historical entries when a task moves. If enforcing match, reject mismatch explicitly. |
| What happens when Project/Task is archived? | Existing entries remain readable/aggregatable; no new entries into archived Project/Task if the picker/API hides them; historical reporting remains. |
| Can an archived Project’s time be reported? | Yes, under normal Workspace authorization; archive is not deletion. |
| Can a Project with time entries be hard-deleted? | No; block with `PROJECT_NOT_EMPTY`; archive instead. |
| Is external Solidtime/Kimai integration required? | No; optional and out of v1. |

### 12.2 Minimum future schema shape

The existing assessment proposes:

- `TimeEntry.workspaceId` required;
- `TimeEntry.projectId` optional composite FK;
- `TimeEntry.taskId` optional composite FK;
- UTC `startedAt`/nullable `endedAt`;
- one active timer per user (partial unique index);
- overlap exclusion constraint;
- soft delete + append-only event history;
- report-time aggregation, no stored duration;
- project/task `onDelete: Restrict`.

Project Manager should add `ResearchTask.projectId` now (if approved), but must
not add time fields to Project/Task. Time entries should be a separate model in a
separate workstream.

### 12.3 UD1–UD13 remain blocking

`UD1` timer scope, `UD2` overlap, `UD3` timezone, `UD4` deletion, `UD5`
activity/tags, `UD6` admin visibility, `UD7` saved reports, `UD8` rounding,
`UD9` export, `UD10` breaks, `UD11` user deletion, `UD12` project deletion,
`UD13` privacy/employee monitoring are unresolved. None blocks Project Manager
itself, but the Project model must preserve the future ability to attach time
without rework.

---

## 13. Phased implementation plan

### Phase 0 — Decision and design gate (CLOSED 2026-12-07; extended 2026-12-08)

**Status:** `COMPLETE` as a decision gate. `PD-PM-01`–`PD-PM-06` in `WF-0` §5A
resolve the Project Manager package; `PD-PM-07`–`PD-PM-10` in §5B resolve the
Project Lead package:

1. `UQ-04`: one nullable `ResearchTask.projectId` (zero or one Project) —
   `PD-PM-01`.
2. `UQ-02`: existing OWNER/ADMIN + task creator/assignee; no new role —
   `PD-PM-02`.
3. `UQ-05`: `/w/[workspaceId]/projects` + detail route — `PD-PM-03`; `UQ-06`
   naming remains a copy-only question.
4. Archived-project task behavior — `PD-PM-04`.
5. Project deletion with tasks — `PD-PM-05`.
6. Sequencing — `PD-PM-06`.
7. Optional Project Lead, responsibility-only authorization, operational
   responsibilities, and lifecycle — `PD-PM-07`–`PD-PM-10`.
8. Out-of-scope confirmation — `PD-PM-02` and the V1 contract.

**Dependencies:** none remaining for the decision gate. **Schema:** none in this
mission. **Complexity:** LOW. **Acceptance:** the approved register §5A/§5B plus
`PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`. A separate implementation mission
is still required.

### Phase 1 — Schema and domain rules

**Scope:**

- Add nullable `ResearchTask.projectId` + composite FK + indexes.
- Add nullable `Project.leadMembershipId`/`leadNameSnapshot`, membership FK,
  index, CHECK, and same-Workspace/ACTIVE guard + membership-cleanup triggers.
- Add project activity enum values (task association and leadership events).
- Add pure project lifecycle/association/lead helpers in `packages/core`:
  - project list/filter/search validation;
  - task-project association permission;
  - archived project association rule;
  - lead assignment/removal permission and name-snapshot normalization;
  - progress bucket definitions reuse.
- Update `Project` delete rules for tasks.
- No backfill.

**Dependencies:** Phase 0. **Schema:** one additive migration.
**API/UI:** none. **Security:** DB composite FK; same-Workspace ACTIVE lead
guard; no cross-Workspace.
**Testing:** migration on disposable DB; existing rows `projectId = NULL` and no
lead; cross-Workspace FK rejection; lead guard rejects foreign/non-member/
disabled; delete with task rejected.
**Complexity:** MEDIUM.

### Phase 2 — Services and APIs

**Scope:**

- Project list: cursor pagination, search, archived filter, accurate paper/task
  counts, lead summary, no N+1.
- Project detail DTO/service: overview + lead + bounded task page + bounded
  paper page + project activity page.
- Project lead assign/reassign/remove with membership validation, transaction
  locking, and leadership Activity events.
- Task service: `projectId` filter, project summary in DTO, create/update
  project association, task project change activity.
- Project activity events.
- Project archive/delete transaction locking.
- Task Manager project filter/progress parity.

**Dependencies:** Phase 1. **API changes:** project list/detail; project lead in
`PATCH`; task list `projectId`; task create/update `projectId`.
**Testing:** service/DB/route auth, archived, cross-Workspace, lead membership
validation, concurrency, pagination, counts.
**Complexity:** HIGH.

### Phase 3 — UI

**Scope:**

- `/w/[ws]/projects` table-first list with Project Lead column/states.
- `/w/[ws]/projects/[projectId]` detail with Overview/Tasks/Papers/Activity and
  lead identity/assignment control.
- Task Manager project filter/badge/column.
- Task detail project selector/link.
- Create task from project (prefilled canonical form).
- Archived/empty/loading/error/no-access states; 390 px; localization;
  accessible table name.
- Reuse the source-aware task event for cross-surface refresh; no new store.

**Dependencies:** Phase 2. **UI changes:** project pages/components; lead
assignment; Task Manager project controls.
**Testing:** Playwright end-to-end, accessibility basics, mobile.
**Complexity:** MEDIUM.

### Phase 4 — Verification and documentation

**Scope:** full test matrix, leadership lifecycle/authorization tests,
independent acceptance, docs, no schema drift.
**Dependencies:** Phase 3. **Complexity:** MEDIUM.

### Follow-up phases

| Phase | Scope | Dependencies | Complexity |
|---|---|---|---|
| PM-F1 | Secondary project graph (papers/tasks) per `PD-08` | Approved graph library (`UQ-13`), stable project task data | MEDIUM/HIGH |
| PM-F2 | Project deliverables aggregation | Product approval; visibility rules; task project association | MEDIUM |
| PM-F3 | Direct reports/findings project association | New additive FKs or approved relation; D-02 filtering | MEDIUM/HIGH |
| PM-F4 | Project-specific membership/roles | `ADR-005` reversal, UQ-14, security review | HIGH |
| PM-F5 | Time tracking | UD1–UD13, separate design | HIGH |
| PM-F6 | Project templates / derived-project lineage | `D-21`; separate approval | HIGH |
| PM-F7 | Journey project scope/context | Product decision; Journey model | MEDIUM |
| PM-F8 | Bulk actions, saved views, exports, notifications | UX/product approval | MEDIUM |

### Explicitly excluded from v1

- `ProjectMember`, project roles, project invitations.
- Project as a `JourneyEntityType` or Journey node.
- A second Task, Project, Paper, Deliverable, Time, or generic graph model.
- Direct report/finding project FKs.
- Project-level deliverable submission/withdrawal UI.
- Time tracking and Clockify/Solidtime/Kimai integration.
- Project nesting/hierarchy.
- A separate Project owner/responsible field; the approved Project Lead
  responsibility is the V1 model, with no `ProjectMember` or project role.
- Project templates and derived-project lineage.
- External sharing/public links.
- AI summarization or project-level AI context.

---

## 14. Decision package status

The implementation mission should not have started until these were explicitly
approved or rejected. **As of 2026-12-08, the six Project Manager decisions and
the four Project Leadership decisions are approved:**

1. **Task association (`UQ-04`):** `PD-PM-01` approves one optional `projectId`
   on `ResearchTask`; zero or one project; no join table in v1.
2. **Manager semantics (`UQ-02`):** `PD-PM-02` uses existing Workspace roles for
   v1: any active member reads; OWNER/ADMIN manages projects; task
   creator/OWNER/ADMIN moves tasks; no ProjectMember or new role.
3. **IA and routes (`UQ-05`):** `PD-PM-03` approves
   `/w/[workspaceId]/projects` and the detail route. `UQ-06` user-facing copy
   remains a non-blocking naming question.
4. **Archived task behavior:** `PD-PM-04` approves no new task association into
   an archived Project; existing Tasks remain readable and independently
   writable; move out/unfile allowed.
5. **Deletion:** `PD-PM-05` approves hard delete only for projects with no
   papers, no tasks, no references, and no future time; otherwise archive.
6. **Sequencing:** `PD-PM-06` authorizes Project Manager before T3-4a.
7. **Project Lead:** `PD-PM-07`–`PD-PM-10` approve the optional per-Project
   responsibility, responsibility-only authorization, operational scope, and
   assignment/lifecycle rules.

**Out of scope confirmed:** no ProjectMember, no Project Journey node, no direct
reports/findings project FK, no project deliverable/time scope in v1, no
multi-lead model, and no lead permission bundle.

Remaining non-blockers: `UQ-06` (Task Manager copy), `UQ-10` (formal definition
of "open"; V1 uses canonical statuses), `UQ-13` (graph library; V1 has no graph),
and `UQ-14` (`ProjectMember`, deferred/excluded). `UQ-22`–`UQ-24` are resolved
leadership limitations (no extra Task authority; departed lead snapshot;
archived freeze).

---

## 15. Risk register

| Risk | Severity | Likelihood | Mitigation |
|---|---|---|---|
| Cross-Workspace task/project association by request tampering | High | Low if DB FK used | Composite FK + route Workspace validation + negative tests |
| Concurrent archive/association race | High | Medium | Project row lock in association/archive/delete transactions; race tests |
| Task movement silently changes historical project reporting | Medium | Medium | Activity event with old/new project; future time attribution decision; no silent rewrite |
| Project hard delete loses tasks/papers | High | Low | `RESTRICT` FKs; count checks; `409 PROJECT_NOT_EMPTY`; archive default |
| Duplicate task/project model by scope creep | High | Medium | Enforce `PD-11`; code review; no new ProjectTask/TaskManager models |
| Project Manager becomes a second task app | High | Medium | Reuse Task Manager service/detail; no duplicate status/assignment logic |
| Project Lead mistaken for a Workspace role or permission bundle | High | Medium | `PD-PM-08`; no lead predicate in Task authorization; explicit copy and tests |
| Cross-Workspace or non-member lead assignment | High | Low if guard used | Membership reference + same-Workspace/ACTIVE guard trigger + API validation + negative tests |
| Lead membership disabled while assignment is in flight | Medium | Medium | Lock target membership `FOR SHARE`; membership-cleanup trigger; race tests |
| Lead assignment silently bypasses Task authorization | High | Low | No lead check in `canAssignTasks`/`canEditResearchTask`; regression tests |
| Archived Project lead mutated | Medium | Medium | Reject lead changes while archived; freeze history; tests |
| Reports/findings composed without a real relation | Medium | Medium | Exclude v1; do not infer from paper membership |
| Unbounded project list / N+1 paper counts | Medium | High | Cursor pagination; groupBy/aggregate; bounded page size; load tests |
| Project creator/owner attribution unavailable | Low/Medium | Medium | Omit owner; use activity actor snapshots; separate future owner decision |
| Archived project metadata becomes inconsistent | Medium | Medium | Explicit archived mutation matrix; tests |
| Journey/Project confusion | Medium | Medium | Project is not a node; no Project membership; no path scope |
| Time tracking forecloses project attribution | Medium | Low/Medium | Optional Project/Task composite FKs; no project fields on time; future UD decisions |
| IA creates a seventh silo | Medium | Medium | Workspace project scope + table; explicit UQ-05 decision |
| Paper filing TOCTOU with archive | Medium | Low | Apply same lock pattern to existing filing path |
| Project name duplicates confuse users | Low | Medium | Stable IDs/links; no uniqueness change without decision |
| Roadmap resequencing without authorization | Medium | Low | Resolved by `PD-PM-06`; sequencing is now explicit and T3-4a scope is preserved. |

---

## 16. Testing and acceptance strategy

### 16.1 Unit tests

- Project permissions: view/manage/create/archive/restore/delete/file paper.
- Task-project association permission: creator/OWNER/ADMIN; assignee cannot
  move; member cannot move another's task.
- Archived project/task/workspace rules.
- Project name/description/sort/search validation.
- Progress bucket definitions reuse (active/completed/overdue).
- Activity metadata allowlist (`projectId`, old/new project, no content).

### 16.2 Database integration tests

- Additive migration on a disposable DB; existing tasks have `projectId = NULL`.
- Composite FK rejects cross-Workspace project association at DB level.
- `onDelete: Restrict` prevents deleting a project with tasks.
- Archived project association rejected; unfiling allowed.
- Project deletion with papers/tasks returns `PROJECT_NOT_EMPTY`.
- Concurrent archive vs association; concurrent move vs delete.
- Index/query plan sanity for project task list and progress.

### 16.3 API authorization tests

- OWNER/ADMIN/MEMBER matrix for all project routes.
- Foreign project/task/Workspace IDs return uniform 404.
- Archived Workspace writes 403.
- Archived project writes/associations 409.
- Direct API calls bypassing UI hiding.
- Task project filter cannot expose a foreign project's tasks.
- Project detail tasks/papers are visibility-filtered.

### 16.4 Task association and reassignment tests

- Create task with project; create without project.
- Move task between active projects.
- Unfile task.
- Move task into archived project -> 409.
- Move task out of archived project -> allowed (if approved).
- Archived task cannot be moved.
- Task in project A does not disappear from project B logic.
- Cross-project dependencies remain valid.
- Repeated move is idempotent or last-writer-wins with activity.

### 16.5 Pagination and progress tests

- Project list cursor traversal with 200+ projects; no duplicates/omissions.
- Search/filter/archived combinations and accurate totals.
- Project task page boundaries and stable cursor under add/remove churn.
- Counts match Task Manager filtered counts for the same project.
- Archived tasks excluded/included consistently.
- Page size cap and malformed cursor 400.
- No N+1 paper/task count query regression.

### 16.6 Journey and resource visibility tests

- Project is not a Journey entity type; task node still resolves to Task
  Manager.
- Adding a task to a project does not change Journey visibility.
- Project pages do not reveal Private papers/personal annotations/reports.
- Project paper list respects Library read scope.
- Task deliverables remain task-scoped and visibility-filtered.
- Project deletion/archive does not break Journey task links.

### 16.7 Activity/audit tests

- Project create/update/archive/restore/delete emit events with actor snapshots.
- Task project change emits old/new project IDs but no project description/task
  title.
- Activity feed ordering/pagination.
- No activity leak for a foreign Workspace/project.

### 16.8 Playwright end-to-end

- Project list create/search/archive/restore/delete (empty).
- Project detail overview/tasks/papers/activity.
- Create task from project; task appears in project and Task Manager.
- Move task between projects; project counts update.
- Archived project: readable, no new task/paper; restore.
- Task Manager project filter and project badge.
- Task detail project selector/link.
- Foreign project/Workspace denial.
- 390 px table/detail without page-level horizontal overflow.
- Empty/loading/error/no-access states.
- No duplicate task detail or second task model.

### 16.9 Project leadership tests

- Project can have zero or one lead; unassigned is valid.
- MEMBER can be assigned as lead without a Workspace role change.
- User can lead multiple Projects and remain a contributor elsewhere.
- Same-Workspace ACTIVE membership required; non-member, foreign, disabled
  membership rejected with `404 LEAD_MEMBERSHIP_NOT_FOUND`.
- Cross-Workspace assignment rejected by the guard trigger and API.
- Only OWNER/ADMIN can assign/reassign/remove.
- MEMBER lead cannot self-assign, reassign, assign Tasks, edit another member's
  Task, archive/delete the Project, or bypass private/archived restrictions.
- Removing a lead does not delete the Project or Tasks and does not rewrite Task
  creator/assignee snapshots.
- Archived Project rejects lead changes and retains the reference/snapshot.
- Membership disable/delete clears the live reference and retains the name
  snapshot.
- Concurrent lead assignment vs membership disable and vs archive is safe.
- Lead Activity events carry IDs only, no names.

### 16.10 Regression protection for WF-3A

Run and keep green:

- task draft safety (P1);
- Task Manager cross-surface refresh (P2-01);
- activity actor contract (P2-02);
- archived discussion (P2-03);
- deliverable/dependency pagination and withdrawal (P2-04);
- Task Manager authorization/tenant isolation;
- Journey task navigation;
- existing Project filing tests.

### 16.11 Measurable acceptance criteria

The first release is accepted only when:

1. A Workspace-authoritative project list and detail route exist; foreign IDs
   are 404 and no session default is used on the new pages.
2. OWNER/ADMIN can create/edit/archive/restore/delete empty projects; MEMBER can
   read; unauthorized mutations are 403/404 server-side.
3. A Task can be created with or without a Project, moved between active
   Projects, and unfiled; cross-Workspace project/task IDs fail 404.
4. A Task cannot be filed into an archived Project; existing links remain
   readable; restore re-enables filing.
5. Project task counts/progress equal the canonical Task Manager counts for the
   same project and filters.
6. Project detail tasks/papers/activity are bounded, paginated, and
   visibility-filtered.
7. Project CRUD and task-project changes emit activity with allowlisted
   metadata.
8. Deleting a project with papers/tasks/time returns `PROJECT_NOT_EMPTY`; archive
   preserves records.
9. Project/Task/Paper canonical models are reused; no duplicate ProjectTask,
   Task, Project, Paper, or Time model exists.
10. WF-3A regression suites and the new Project Manager tests pass; no P0/P1
    security or data-integrity finding remains.
11. Project is not a Journey node; Journey task links still resolve.
12. 390 px and accessible table behavior are verified.
13. A Project can have zero or one lead; a MEMBER can lead without a role change;
    a user can lead multiple Projects.
14. Cross-Workspace, non-member, and disabled-membership lead assignments fail
    with uniform 404 semantics; archived Projects reject lead changes.
15. Project Lead grants no Workspace role, Task assignment/edit authority,
    private-resource access, tenant bypass, or destructive authority.
16. Removing a lead preserves the Project, Tasks, and historical Task
    creator/assignee identities.
17. Lead assignment/reassignment/removal emits privacy-safe Activity events with
    IDs only.
18. Concurrent lead assignment vs membership disable and vs archive is safe.

---

## 17. Explicit out-of-scope items

- Implement Project Manager, Task association, Project Lead, or migrations in
  this mission.
- ProjectMember, project roles, project invitations, project-specific privacy.
- More than one Project Lead per Project, or a lead permission bundle.
- Project as a Journey node or a Journey path scope.
- Generic graph node/edge store; project graph in v1.
- Direct `ReadingReport.projectId` / `ResearchFinding.projectId`.
- Project-level deliverable aggregation or submission.
- Time tracking, Clockify/Solidtime/Kimai integration, time UI, time reports.
- Project templates, clones, derived-project lineage (`D-21`).
- Project nesting/hierarchy.
- Multi-project tasks (unless UQ-04 is decided otherwise).
- Bulk project or task actions, saved views, exports, notifications.
- AI project summaries or AI context assembly.
- Changes to Workspace membership, roles, or `TASK_PARTICIPANTS`.
- Any change to the accepted WF-3A task model, lifecycle, or draft-safety
  behavior.

---

## 18. Final readiness verdict

### **READY**

The architecture is additive and technically coherent. The current Project
model already provides the correct tenant, lifecycle, paper-filing, and
permission foundation. The accepted Task Manager provides the canonical task
service, detail, progress, activity, and security patterns that Project Manager
must reuse.

**All six original blocking decisions are now approved** by
`PD-PM-01`–`PD-PM-06`, and the four Project Leadership decisions are approved by
`PD-PM-07`–`PD-PM-10`. The V1 contract is defined in
`PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`. The sequence is Project Manager V1
first, then T3-4a with its scope preserved.

"READY" is a decision-and-contract verdict, not an implementation claim. The
first release required a separate implementation authorization and delivered:

1. one optional `ResearchTask.projectId` association with a composite Workspace
   FK and indexes (PD-PM-01);
2. existing-role management semantics and no ProjectMember (PD-PM-02);
3. Workspace-authoritative project list/detail routes (PD-PM-03);
4. archived-project task behavior (PD-PM-04);
5. task-aware project deletion with archive as the normal path (PD-PM-05);
6. the approved Project Manager-first sequence (PD-PM-06);
7. an optional per-Project Lead referencing an existing same-Workspace member,
   with no role change and no ProjectMember (PD-PM-07);
8. responsibility-only leadership with no implicit Workspace or Task
   authorization (PD-PM-08);
9. coordination/monitoring responsibilities with derived progress and existing
   Task predicates (PD-PM-09);
10. lead assignment/lifecycle with same-Workspace validation, archived freeze,
    and D-11 historical attribution (PD-PM-10).

The known technical gaps, risks, exclusions, and test requirements in §§10–17
remain in force. Implementation evidence is recorded in
`PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` §17. This assessment does not
independently accept the implementation and does not replace the separate
acceptance audit.

Do not add `ProjectMember`, project-specific roles, Project Journey nodes,
direct report/finding project FKs, project time fields, a multi-lead model, a
lead permission bundle, or a duplicate task model.

---

*End of assessment.*
