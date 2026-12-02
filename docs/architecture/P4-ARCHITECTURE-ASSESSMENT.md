# P4 — Human Research Task Management: Architecture Assessment

**Status:** Assessment complete; P4-T01–T05 and P4-T07–T09 implemented/closed. P4-T06 remains decision-gated, as recorded below.
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Mode:** Repository inspection, authoritative-document review and incremental implementation. No Git commit or push was performed.

Related documents: `P4-IMPLEMENTATION-PLAN.md`, `P4-T01-IMPLEMENTATION-REPORT.md`, `P3-T07-2-FIX-REPORT.md`.

---

## 1. Executive summary

P4 is **ready to proceed incrementally**, subject to the clarifications in §10. The repository has no human task domain today, and `BackgroundTask` is structurally unsuitable for one. D-05a (`P0-product-decisions.md:283`) approves a separate human `ResearchTask` domain as technical direction; D-05b (`:284`) keeps reviewers, multi-assignee and cross-workspace tasks deferred. D-07 (`:285`) requires Workspace-scoped rows and composite tenant integrity. D-11 (`:288`) requires creator attribution to survive departure.

The first task, **P4-T01**, is a vertical foundation slice: the `ResearchTask` table, pure lifecycle rules, Workspace-scoped create/list/detail/update/transition/archive APIs, and a minimal localized task surface. It deliberately contains **no assignment, dependency, deliverable, review, reviewer, multi-assignee or cross-workspace feature**. Those are planned as separate tasks in `P4-IMPLEMENTATION-PLAN.md`.

P3 residual finding **T07-2 (MEDIUM)** was independently reproduced in the source and is fixed in this change set (`apps/web/components/contribution-panel.tsx:38-65`, `apps/web/lib/contribution-ui.ts:119-149`). The unrelated LOW/INFORMATIONAL findings T06-1, T07-3 and T07-4 remain open and are documented in §9; they were not silently marked fixed.

---

## 2. Authoritative documents and repository verification

### 2.1 Documents reviewed

| Document | Relevant content |
|---|---|
| `docs/architecture/DEVELOPMENT_ROADMAP.md` | Historical roadmap; its Phase 6 is the human-task phase. The ResearchFlow P-series labels are separate from that roadmap numbering. |
| `docs/architecture/IMPLEMENTATION_PLAN.md` | Task granularity and definition of done; historical Phase 6 outline (`:176`). |
| `docs/architecture/ARCHITECTURAL_DECISIONS.md` | ADR-001/003/005/007/019; ADR-005 recommends a separate task aggregate (`:545-550`). |
| `docs/architecture/SYSTEM_ARCHITECTURE.md` | Monolith + worker boundary, PostgreSQL single source of truth, server-authoritative authorization (`:21-33`). |
| `docs/architecture/DATA_MODEL.md` | Historical `Task`/`TaskAssignment` proposal (`:795-834`); it predates the actual P2 `Topic` substrate and must not be copied literally. |
| `docs/architecture/P0-product-decisions.md` | D-05a/D-05b/D-07/D-11 status (`:283-288`), authorization matrix (`:606-637`), task ownership (`:676`), visibility scope (`:682`), D-19 (`:948`). |
| `docs/architecture/P1-T08-product-architecture-assessment.md` | Pillar 4 and ADR-05 (`:189-197`, `:545-550`), P4 scope (`:652-663`). |
| `docs/architecture/P3-ROADMAP.md` | P3 closure and residual-finding context. |
| `docs/architecture/P3-T06-T07-INDEPENDENT-AUDIT-REPORT.md` | T06-1/T07-1/T07-2/T07-3/T07-4 findings (`:44`, `:50-87`, `:171-181`). |
| `docs/architecture/P3-T07-1-FIX-AND-RE-AUDIT-REPORT.md` | T07-1 verified fixed; T07-2/3/4 explicitly left open (`:139-143`). |

### 2.2 Verified repository state

- `git rev-parse HEAD` = `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`; branch = `feat/llm-api-key-encryption`; working tree was clean before this change set.
- No `ResearchTask`, `TaskAssignment`, `TaskDependency`, `TaskDeliverable` or `TaskReview` model existed. The only task model was `BackgroundTask` (`packages/db/prisma/schema.prisma:771-800`).
- `BackgroundTask` carries worker-only fields (`status`, `idempotencyKey`, `runAfter`, `attempts`, `maxAttempts`, `lockedAt`, `lockedBy`, `queuedAt`, `startedAt`, `finishedAt`, `lastError`, `result`) and machine `TaskStatus` values (`schema.prisma:98-105`).
- The current `TaskStatus` enum is **not** reusable for human workflow: `PENDING|QUEUED|RUNNING|COMPLETED|FAILED|CANCELLED` describes worker execution, not `TODO|IN_PROGRESS|BLOCKED|DONE`.
- P2's real classification substrate is `Topic` / `WorkspacePaperTopic` (`schema.prisma:518-599`), not `Project` or `ResearchArea`.
- P3's contribution/attribution layer is `Annotation`/`Comment` + `Activity` + `AuditEvent` (`schema.prisma:665-737`, `:848-880`), with central visibility predicates in `packages/core/src/visibility.ts:25-68`.
- There is no user-facing human-task page. `/api/tasks` is the machine queue (`apps/web/app/api/tasks/route.ts:1-111`), so P4 must use a different route namespace.

**Conclusion:** both the boundary and the implementation target are confirmed by direct repository evidence, not only by historical reports.

---

## 3. Architectural boundary — two independent task systems

### 3.1 BackgroundTask (do not change)

```text
BackgroundTask
  purpose          machine-executable job
  producer         API enqueues a registered handler
  executor         scripts/task-worker.ts + lib/background/*
  lifecycle        PENDING → QUEUED → RUNNING → COMPLETED|FAILED; retry/stale recovery
  concurrency      claims/leases via lockedAt/lockedBy
  data             sanitized machine payload/result only
  UI               task status only; no human ownership/deadline/review
```

Evidence: `packages/db/prisma/schema.prisma:771-800`, `apps/web/lib/background/task-state.ts`, `apps/web/app/api/tasks/route.ts:1-111`.

### 3.2 ResearchTask (new P4 domain)

```text
ResearchTask
  purpose          human research work
  producers        Workspace members
  executors        people (assignment arrives in P4-T02)
  lifecycle        TODO → IN_PROGRESS → BLOCKED → DONE|CANCELLED
  concurrency      optimistic status predicate, not worker leases
  data             title/description/priority/deadline + immutable creator snapshot
  UI               dedicated task surface, not the worker queue
```

### 3.3 Enforced boundaries

1. No P4 file imports `lib/background/*` or queries `BackgroundTask`.
2. No `BackgroundTask` state transition, worker handler, claim query or table is modified.
3. Human status values live in `ResearchTaskStatus`, not `TaskStatus`.
4. Activity events for P4 will use new distinct event types, not the existing machine `TASK_CREATED|TASK_COMPLETED` vocabulary (planned P4-T05).
5. The Graph/Workspace AI may navigate or read task metadata later (D-19) but must not replace the task UI or merge the domains.

---

## 4. Required domain assessment

### 4.1 Entity relationship overview

```text
Workspace
  └── ResearchTask (Workspace-scoped aggregate root)
        ├── TaskAssignment   (P4-T02; one active assignee initially, multi-assignee deferred)
        ├── TaskDependency   (P4-T03; task-to-task edges, cycle-checked)
        ├── TaskDeliverable  (P4-T04; one explicit typed anchor per deliverable)
        └── TaskReview       (decision-gated by D-05b; not authorized yet)

Workspace
  ├── WorkspacePaper → Paper             (existing paper anchor)
  ├── Topic / WorkspacePaperTopic        (existing classification)
  └── Annotation                          (existing contribution anchor)
```

### 4.2 `ResearchTask`

| Property | Decision |
|---|---|
| Purpose | The aggregate root for human research work in one Workspace. |
| Ownership | Workspace-owned tenant row. Creator attribution is separate and immutable. |
| Key fields (T01) | `id`, `workspaceId`, `title`, `description`, `status`, `priority`, `dueAt`, `createdById`, `createdByNameSnapshot`, `completedAt`, `archivedAt`, timestamps. |
| Tenant integrity | `workspaceId → Workspace(id)` cascade; `@@unique([workspaceId, id])` is the composite anchor for all future children (`schema.prisma:818-840`). |
| Lifecycle | `TODO → IN_PROGRESS → DONE`; `TODO|IN_PROGRESS|BLOCKED → CANCELLED`; `BLOCKED → TODO|IN_PROGRESS`; `DONE`/`CANCELLED` terminal in T01. |
| Priority | `LOW|MEDIUM|HIGH|URGENT`, default `MEDIUM`. |
| Due date | Nullable UTC instant. A calendar date is stored as the end of that UTC day by the UI helper. |
| Deletion | Soft archive only. No hard-delete route; no cascade from User. |
| Creator departure | `createdById` nullable + `ON DELETE SET NULL`; `createdByNameSnapshot` is retained (D-11). |
| Visibility | Workspace-visible to all ACTIVE members. No `PERSONAL` task field: P0 §9 (`:682`) excludes tasks from per-resource visibility. "My tasks" will be an assignment filter, not a second tenant. |
| Authorization | Read/create: any ACTIVE member. Edit/transition/archive: creator or OWNER/ADMIN in T01. Assignee transition rights arrive with P4-T02. |
| Pagination | Cursor over `(createdAt DESC, id DESC)`, default 50, max 100. |
| Filters | `status`, `priority`, `includeArchived`. Assignment/member/due filters arrive with P4-T02. |

**Why no `IN_REVIEW` in T01:** D-05b (`P0-product-decisions.md:284`) defers reviewers. Adding a review state before a reviewer identity and review record exist would encode an unapproved workflow. It is a normal additive enum extension when P4-T06 is authorized.

### 4.3 `TaskAssignment`

Status: **implemented in P4-T02. Multi-assignee and reviewers remain deferred by D-05b.**

| Property | Implemented shape |
|---|---|
| Purpose | Who is expected to do the task, and who assigned them, including history. |
| Ownership | Workspace-owned row; user is a reference, not the tenant owner. |
| Fields | `id`, `workspaceId`, `taskId`, `assigneeId?`, `assigneeMembershipId?`, `assigneeNameSnapshot`, `assignedById?`, `assignedByNameSnapshot`, `createdAt`, `removedAt?`. |
| Tenant integrity | Composite FK `(workspaceId, taskId) → ResearchTask(workspaceId, id)`; `assigneeMembershipId → WorkspaceMembership(id)` plus a DB trigger rejecting a membership from another Workspace or a non-ACTIVE membership. |
| Single-assignee constraint | Partial unique index `(workspaceId, taskId) WHERE removedAt IS NULL AND assigneeMembershipId IS NOT NULL`. Multi-assignee remains impossible. |
| History | Reassignment closes the previous row (`removedAt`) and inserts a new row; unassignment closes the active row. Rows and snapshots are never deleted. |
| Departure | Deleting or disabling a membership closes the active assignment; `assigneeId` remains for the historical user reference, `assigneeMembershipId` becomes null. Deleting a user nulls the user FKs but retains snapshots. |
| Authorization | **Resolved by existing policy:** `canAssignTasks(role) → owner | admin` from `DATA_MODEL.md` §1.1/§6.1. Ordinary members cannot assign, including themselves. The current assignee may transition their own task, but cannot edit details or archive unless also creator/OWNER/ADMIN. |
| Deferred | Multiple assignees, reviewers, per-assignee roles, assignment-history UI. |

**Policy note:** the earlier open clarification is closed by reuse, not by a new decision. `DATA_MODEL.md:415` already defines `canAssignTasks(role) → owner | admin`, and `:817` says “assign to others = owner/admin”. The implementation follows that exactly.

### 4.4 `TaskDependency`

Status: **implemented in P4-T03.**

| Property | Implemented shape |
|---|---|
| Purpose | Express "task B depends on task A" inside one Workspace. |
| Fields | `id`, `workspaceId`, `taskId`, `dependsOnTaskId`, nullable `createdById`, `createdByNameSnapshot`, `createdAt`. |
| Tenant integrity | Both endpoints use composite FKs to `ResearchTask(workspaceId, id)`, proving same-Workspace membership at the database level. |
| Constraints | Unique `(workspaceId, taskId, dependsOnTaskId)`; `CHECK (taskId <> dependsOnTaskId)`; recursive DB cycle trigger; per-Workspace advisory lock in the service. |
| Lifecycle | Add/remove dependency only. Archiving a task retains its dependency rows but blocks new mutations. No automatic status change. |
| Authorization | Add/remove: creator or OWNER/ADMIN (`canManageTaskDependencies`); read: all active members. Assignee/transition rights do not grant dependency rights. |
| Deferred | Cross-workspace dependencies, dependency types/predicates, automatic scheduling, a dedicated all-task options endpoint. |

### 4.5 `TaskDeliverable`

Status: **implemented in P4-T04.**

D-05a allows a deliverable to reference research entities. The repository has `WorkspacePaper`, `Topic`, `WorkspacePaperTopic` and `Annotation`; it does **not** have an approved `Finding` or `Note` model (P3 G01/G02 remain `NEEDS PRODUCT OWNER APPROVAL`, `P3-ROADMAP.md:252-282`). The implemented model uses explicit typed columns, not a polymorphic `entityType/entityId` pair:

| Property | Implemented shape |
|---|---|
| Purpose | A concrete output submitted against a task: paper, annotation, topic, or free text. |
| Fields | `id`, `workspaceId`, `taskId`, `kind`, `status`, `paperId?`, `annotationId?`, `topicId?`, `text?`, `submittedById?`, `submittedByNameSnapshot`, `withdrawnById?`, `withdrawnByNameSnapshot?`, `withdrawnAt?`, timestamps. |
| Integrity | `paperId` → `WorkspacePaper(workspaceId, paperId)`; `(paperId, annotationId)` → `Annotation(workspaceId, paperId, id)`; `topicId` → `Topic(workspaceId, id)`. The `TaskDeliverable_anchor_shape` CHECK permits exactly one kind-specific shape; anchor FKs use `NO ACTION`. |
| No polymorphism | No `refType/refId`, no JSON blob, no second Paper/Topic entity. |
| Withdrawal | Soft `ACTIVE → WITHDRAWN` with actor/time snapshots; no hard-delete API. Multiple deliverables per task are allowed; replacement means withdraw then submit. |
| Deferred | `Finding`/`Note` deliverables, file uploads, review decisions. |
| Authorization | Submit: current assignee, creator or OWNER/ADMIN. Withdraw: submitter, creator or OWNER/ADMIN. Read: members. |

### 4.6 `TaskReview`

Status: **decision-gated; not authorized for implementation.** D-05b explicitly defers reviewers/approvers.

| Property | Proposed shape, contingent on approval |
|---|---|
| Purpose | Record a human review decision on a submitted deliverable/task. |
| Fields | `id`, `workspaceId`, `taskId`, `deliverableId?`, `reviewerId`, `reviewerNameSnapshot`, `decision`, `comment`, `createdAt`. |
| Integrity | Composite FKs to the same task and deliverable; one review decision per reviewer per submission. |
| Lifecycle | Request review → approve / request changes. Cannot be implemented until the product owner defines who may review and whether self-review is allowed. |
| Deferred | Review assignment, quorum, multi-reviewer approval, reviewer roles, `IN_REVIEW` status. |

**Do not implement T06/TaskReview before an explicit D-05b clarification.** The absence of the table is intentional, not an omission.

---

## 5. Lifecycle and authorization

### 5.1 Human state machine (T01)

| From | Allowed to |
|---|---|
| `TODO` | `IN_PROGRESS`, `BLOCKED`, `CANCELLED` |
| `IN_PROGRESS` | `BLOCKED`, `DONE`, `CANCELLED` |
| `BLOCKED` | `TODO`, `IN_PROGRESS`, `CANCELLED` |
| `DONE` | terminal |
| `CANCELLED` | terminal |

Rules live in `packages/core/src/research-tasks.ts:35-60`; status writes use a conditional `updateMany` predicate so a concurrent transition loses with `409 TASK_CONFLICT` (`apps/web/lib/research-tasks.ts:325-357`).

### 5.2 Authorization matrix (T01)

| Action | OWNER | ADMIN | MEMBER | Non-member | Unauthenticated |
|---|---|---|---|---|---|
| List/read Workspace tasks | ✓ | ✓ | ✓ | 404 | 401 |
| Create task | ✓ | ✓ | ✓ | 404 | 401 |
| Edit own task details | ✓ | ✓ | ✓ | 404 | 401 |
| Edit another member's task details | ✓ | ✓ | – (403) | 404 | 401 |
| Transition own task | ✓ | ✓ | ✓ | 404 | 401 |
| Transition another member's task | ✓ | ✓ | – (403) | 404 | 401 |
| Archive own task | ✓ | ✓ | ✓ | 404 | 401 |
| Archive another member's task | ✓ | ✓ | – (403) | 404 | 401 |
| Read archived task history | ✓ | ✓ | ✓ | 404 | 401 |

Every route resolves the route Workspace id through `resolveApiWorkspace` (`apps/web/lib/api-workspace.ts:9-24`); a client body/query `workspaceId` is never consulted. Reads in an `ARCHIVED` Workspace remain allowed; writes are rejected by the writable context resolver.

### 5.3 Personal versus Workspace visibility

- P0 §9 (`docs/architecture/P0-product-decisions.md:682`) applies `PERSONAL|WORKSPACE` visibility only to annotations, notes, findings, knowledge nodes and inherited comments. It explicitly excludes tasks.
- Therefore a task is **Workspace-scoped by structure**, readable by every ACTIVE member and NOT by non-members. There is no owner/admin override question because there is no `PERSONAL` task.
- "Personal view" is a future assignee filter (`assigneeId = me`), not a separate visibility level. Implementing a private task would require a new product decision.

### 5.4 Member departure and attribution

T01 applies the approved D-11 principle at the schema boundary:

- `ResearchTask.createdById String?` with `ON DELETE SET NULL`;
- `createdByNameSnapshot String` written once at creation (`apps/web/lib/research-tasks.ts:258-279`);
- DTOs always return the snapshot (`apps/web/lib/research-tasks.ts:84-102`);
- no `onDelete: Cascade` from `User`;
- the database rehearsal deletes the creator and proves the task survives with the snapshot (`apps/web/lib/research-tasks.db.test.ts`).

P4-T07 extends the same rule to assignment, dependency, deliverable and Activity attribution. All P4 child rows use nullable `SET NULL` user FKs plus immutable name snapshots; a direct user deletion keeps the rows and closes the active assignment through the membership trigger. P4-T07 also fixes the TaskAssignment membership guard so a legitimate User delete (`assigneeId → NULL` after membership cascade) is not rejected by the live-membership check.

P4 must not claim that all P3 authored content already survives: `Annotation.author`/`Comment.author` still cascade because P3-T08 remains blocked (`P3-ROADMAP.md:176-190`). P4 does not silently fix that unrelated schema debt.

### 5.5 Resume of the prior P3 attribution gap

The P3 audit's D-11 findings concern annotations/comments/activity, not human tasks. P4-T01 does not alter those models. The new task domain is compliant for its own rows; existing P3 content retention remains a P3-T08/T09 dependency.

---

## 6. Functional assessment

| Capability | T01 status | Planned task / notes |
|---|---|---|
| Task creation/editing | Implemented | T01: title/description/priority/dueAt; creator/OWNER/ADMIN edit. |
| Status lifecycle | Implemented | T01 state machine + conditional writes. |
| Priority | Implemented | `LOW|MEDIUM|HIGH|URGENT`. |
| Assignment to Workspace members | Implemented | T02: one active assignee, OWNER/ADMIN authority, ACTIVE same-Workspace membership, retained history. |
| Due dates | Implemented | Nullable UTC instant; UI date input; no reminder yet. |
| Dependencies | Implemented | T03: composite FKs, unique/self constraints, advisory-lock cycle check, DB trigger, blocked-by/blocking UI. |
| Deliverable submission | Implemented | T04: PAPER/ANNOTATION/TOPIC/TEXT anchors, soft withdrawal, visibility-filtered annotation anchors. |
| Review/approval | Not implemented | T06 is decision-gated by D-05b. |
| Activity Feed integration | Implemented | T05: distinct `RESEARCH_TASK_*` events, actor snapshots, sanitized metadata, cursor feed, in-app assignment notification. |
| Personal vs Workspace visibility | Workspace-only by design | No `PERSONAL` task field; assignee filter in T02. |
| Member departure attribution | Implemented for all P4 child rows | Creator, assignee, assigner, dependency creator, deliverable submitter/withdrawer and Activity actor use snapshots + `SetNull`; former-member flags in DTO/UI. |
| Pagination/filtering | Implemented | Cursor + status/priority/includeArchived/assignee; T08 adds overdue and inclusive due-before. |
| Task board / progress rollups | Implemented | T08: five status columns, overdue badge/filter, URL-persisted board/list toggle, and bounded per-status/per-member rollups that exclude archived work. |

---

## 7. Data integrity and constraints

### 7.1 Implemented in P4-T01

| Integrity rule | Mechanism |
|---|---|
| Task belongs to exactly one Workspace | `workspaceId NOT NULL` + FK to `Workspace` |
| Cross-Workspace child references impossible later | `@@unique([workspaceId, id])` (`schema.prisma:835`) |
| Blank titles rejected | DB `CHECK (char_length(btrim(title)) > 0)` (`migration.sql:45-46`) |
| Completion timestamp consistency | DB `CHECK ((status = 'DONE') = (completedAt IS NOT NULL))` (`migration.sql:51-52`) |
| Creator deletion does not erase task | nullable FK + `ON DELETE SET NULL` (`migration.sql:73`) |
| Concurrent transition cannot overwrite | `updateMany` where `status = from` (`research-tasks.ts:325-357`) |
| Soft archive, no hard delete | `archivedAt`; no DELETE route |
| Tenant filter on every read | `workspaceId` in every Prisma query (`research-tasks.ts:183-215`, `:217-237`) |

### 7.2 Implemented by later P4 tasks

- `TaskAssignment` (P4-T02): composite FK, ACTIVE membership check, one active assignee.
- `TaskDependency` (P4-T03): composite FKs both ends, self-edge CHECK, unique edge, transaction-locked cycle check.
- `TaskDeliverable` (P4-T04): explicit typed anchor + CHECK exactly one; no polymorphic reference.
- `TaskReview`: still decision-gated by D-05b (P4-T06 not started).

---

## 8. Activity, audit and notifications

- **Activity Feed** is a sanitized, prunable collaboration feed (`schema.prisma:840-880`, `apps/web/lib/background/activities.ts:39-52`). P4-T05 will add distinct `RESEARCH_TASK_CREATED`, `RESEARCH_TASK_UPDATED`, `RESEARCH_TASK_STATUS_CHANGED`, `RESEARCH_TASK_ASSIGNED`, `RESEARCH_TASK_ARCHIVED` values. It must not reuse `TASK_CREATED|TASK_COMPLETED`, which currently name machine jobs.
- **AuditEvent** is the append-only security log (`schema.prisma:862-877`). Human task edits are product activity, not security audit events; assignment/role-like actions may emit audit only if a later decision requires it. T01 emits neither, so it cannot leak task text into the audit log.
- **Notifications** (`packages/core/src/notify.ts`) are not wired in T01. Assignment notifications arrive with T02; no email is sent by this task.
- **Metadata rule:** if any later task activity is emitted, only ids/scalars (taskId, status, assigneeId) are allowed; never title/description/due-date free text.

**P5-T04 addendum (2026-11-29):** Phase 5 applies the same two-log model. `ReadingReport`/`ResearchFinding` create, update and archive are contribution `Activity` (id-only, WORKSPACE-visible only), while `AuditEvent` remains reserved for sharing/publication and other security/administrative events. Discussion mutations follow the P3 contribution rule. Hidden PERSONAL rows are authorized before permission denial, so mutation probes return `404` rather than an existence-revealing `403`.

---

## 9. P3 residual findings — current status

| ID | Severity | Current status | Evidence / action |
|---|---|---|---|
| T07-2 | MEDIUM | **FIXED in this change set** | Filter options are accumulated from successful pages instead of rebuilt from the transiently empty `items`: `apps/web/components/contribution-panel.tsx:38-39,64-65`; merge helpers `apps/web/lib/contribution-ui.ts:119-149`; regression tests `apps/web/lib/contribution-ui.test.ts` (3 new cases). |
| T06-1 | LOW | **OPEN (documentation)** | `docs/architecture/P3-T06-IMPLEMENTATION-REPORT.md:34` still says "≤ 7"; the audit's actual count is ≥8 with `topicId` (`P3-T06-T07-INDEPENDENT-AUDIT-REPORT.md:44`). Not touched, to avoid rewriting a historical P3 report in a P4 change. |
| T07-3 | LOW | **OPEN (accessibility)** | `apps/web/components/visibility-badge.tsx:23-27` still uses `aria-label` on a generic `<span>`. Not touched; unrelated to P4. |
| T07-4 | INFORMATIONAL | **OPEN (test fixture)** | `apps/web/tests/annotations.spec.ts:44` still serves plain HTTP; `proxy-pdf` requires HTTPS (`apps/web/app/api/papers/[paperId]/proxy-pdf/route.ts:22-27`). Do not weaken the SSRF guard. |

**T07-1** was already verified fixed in `P3-T07-1-FIX-AND-RE-AUDIT-REPORT.md` §8/§10; this assessment re-read the current effect and found no regression. **T07-2 is the only P3 finding resolved here.**

---

## 10. Decisions requiring clarification

These do not block T01; they block or shape later P4 tasks.

1. **D-05b / reviewers (blocks T06).** Who may review a task/deliverable, whether self-review is allowed, and whether approval is per-deliverable or per-task. **Owner: product.**
2. **D-05b / multi-assignee (blocks the assignment expansion after T02).** Confirm tasks remain single-assignee indefinitely or when multi-assignee is approved. T02 enforces one active assignee and leaves the domain ready for an additive replacement of the partial unique index.
3. ~~**Assignment authority (T02).**~~ **Resolved by reuse:** `DATA_MODEL.md` §1.1/§6.1 already defines `canAssignTasks(role) → owner | admin`; T02 enforces it. No new policy was invented.
4. ~~**Task visibility (T02).**~~ **Resolved by existing policy:** tasks are Workspace-visible only, consistent with P0 §9; no `PERSONAL` task field was added.
5. **Deliverable anchors (T04).** Confirm the initial allowed anchors: paper (`WorkspacePaper`), annotation, topic, free-text. `Finding`/`Note` cannot be anchors until P3 G01/G02 are approved and implemented.
6. **Review status (T06).** Whether `IN_REVIEW` is added to `ResearchTaskStatus` or review remains a separate record without changing task status.
7. ~~**Departed assignee (T02).**~~ **Resolved by D-11 reuse:** deleting/disabling a membership closes the active assignment, retains the snapshot/history row, and never deletes the task. Implemented and tested.
8. ~~**Due-date semantics (T08).**~~ **Resolved by T08 implementation:** a UI calendar date is stored as the end of that day UTC (`23:59:59.000Z`); display uses the stored calendar date. A task is overdue only while `TODO`/`IN_PROGRESS`/`BLOCKED` and its stored due instant has passed; `DONE`, `CANCELLED`, undated and archived tasks are never overdue. The overdue badge and `overdue=true` filter are implemented.
9. **Activity/notification scope (T05).** Confirm which task events appear in the shared feed and whether assignment emails are in scope.

---

## 11. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Accidental merge with `BackgroundTask` | Separate table/enums/route/service; no imports from `lib/background`; boundary documented and tested by absence of machine fields. |
| Cross-tenant child references | Composite `(workspaceId, id)` anchor now; every child task uses a composite FK. |
| Creator attribution lost on user deletion | Nullable FK + `SetNull` + immutable snapshot; DB rehearsal deletes the creator. |
| Concurrent status overwrite | Conditional `updateMany` on current status; `409 TASK_CONFLICT`. |
| Unapproved reviewer workflow | T06 is explicitly gated by D-05b; no `IN_REVIEW`/reviewer schema in T01. |
| Scope creep into dependencies/deliverables | T01 contains none; separate plan tasks with explicit acceptance criteria. |
| Activity leakage of task text | T01 emits no Activity; T05 must use an allowlisted id/status metadata builder. |
| Historical P3 docs becoming misleading | New P4/P3-fix reports; historical P3 reports are not rewritten; T06-1/T07-3/T07-4 remain explicitly open. |

---

## 12. Readiness verdict

**P4 architecture readiness: READY for incremental delivery.**

- The domain boundary is confirmed and implemented without touching `BackgroundTask`.
- The approved D-05a direction is satisfied for the first slice.
- D-07 tenant discipline is structural in the new table and service.
- D-11 creator attribution is preserved for new tasks.
- P4-T02 single-assignee assignment is implemented with existing `canAssignTasks` authority, DB-enforced same-Workspace membership, retained history and departure closure.
- P4-T03 task dependencies are implemented with composite tenant FKs, a DB cycle trigger, advisory-lock transactional cycle detection and bounded blocked-by/blocking summaries.
- P4-T04 typed deliverables are implemented with explicit PAPER/ANNOTATION/TOPIC/TEXT columns, composite tenant FKs, soft withdrawal and submitter/withdrawer snapshots.
- P4-T05 human-task activity is implemented with distinct `RESEARCH_TASK_*` events, sanitized metadata, D-11 actor snapshots and an in-app assignment notification feed.
- P4-T07 departure hardening is implemented: all P4 child rows survive voluntary leave, administrator removal and user deletion with snapshots; the membership guard no longer blocks legitimate account deletion.
- D-05b-dependent capabilities (multi-assignee, reviewers) are explicitly deferred, not invented.
- P3-T07-2 is fixed; other residual findings remain tracked.

**Not ready / not authorized:** TaskAssignment, TaskDependency, TaskDeliverable, TaskReview, reviewers, multi-assignee, cross-workspace tasks, and Activity/notification integration. Each requires its named P4 task and, for T06, a D-05b product decision.
