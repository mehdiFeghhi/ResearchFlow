# P4 — Human Research Task Management: Implementation Plan

**Status:** Plan approved for incremental delivery; **P4-T01–P4-T05, P4-T07, P4-T08 and P4-T09 implemented**, P4-T06 remains decision-gated. P4 is closed for the approved scope (`P4-CLOSURE-REPORT.md`).
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Governing decisions:** D-05a approved as technical direction (`P0-product-decisions.md:283`); D-05b deferred (`:284`); D-07 (`:285`); D-11 (`:288`); P0 §9 task ownership (`:676`) and visibility exclusion (`:682`); D-19 layer separation (`:948`).

Related: `P4-ARCHITECTURE-ASSESSMENT.md`, `P4-T01-IMPLEMENTATION-REPORT.md`, `P3-T07-2-FIX-REPORT.md`.

---

## 1. Planning rules

1. One task = one independently implementable and testable unit. No task bundles unrelated capabilities.
2. Every task is additive and preserves P1/P2/P3 behavior.
3. `ResearchTask` never imports from `lib/background/*`, never queries `BackgroundTask`, and never changes worker claims, leases, retries or `TaskStatus`.
4. Every route resolves the route Workspace id server-side (`resolveApiWorkspace`) and returns `404` for non-members.
5. Every new list endpoint has cursor pagination and an explicit `limit` cap.
6. Every mutation validates with Zod `safeParse`; no raw request `.parse`.
7. Every child table references `ResearchTask(workspaceId, id)` by composite FK. No polymorphic `refType/refId`.
8. D-05b features (reviewers, multi-assignee, cross-workspace tasks) are not implemented until explicitly approved.
9. Tests ship with the task; skipped tests are never counted as passed.
10. No applied migration is edited.

---

## 2. Dependency graph

```text
P4-T01 (core task lifecycle, API, minimal UI)          [DONE]
   ├── P4-T02 (single-assignee assignment)             [DONE]
   │      ├── P4-T04 (deliverable submission)             [DONE]
   │      └── P4-T08 (board/rollups/my-tasks)       [DONE]
   ├── P4-T03 (task dependencies)                      [DONE]
   ├── P4-T05 (activity feed integration)              [DONE]
   │      └── P4-T06 (review — decision-gated)  ── requires D-05b approval
   └── P4-T07 (departure/attribution hardening)         [DONE]
P4-T01…T08 ── P4-T09 (closure)
```

Critical path: `T01 → T02 → T04 → T08 → T09`. T03/T05/T07 are parallelizable after T01. T06 must not start until D-05b is clarified.

---

## 3. First task — smallest independently deliverable slice

**P4-T01** is the first task. It is the smallest *usable* vertical slice, not a schema-only fragment:

- a schema-only migration would be independently mergeable but would not exercise authorization, API conventions, localization or transactional integrity;
- a full assignment/dependency/deliverable/review scope would be an uncontrolled phase-wide change;
- T01 therefore delivers exactly one task object with create/list/detail/edit/transition/archive, one minimal UI, and no child entities.

The next smallest increment is **P4-T02** (single-assignee assignment), because assignment is the first capability that changes who may transition a task and is a prerequisite for "my tasks" and deliverable ownership.

---

## 4. Tasks

### P4-T01 — ResearchTask core foundation

**Status:** `IMPLEMENTED` (see `P4-T01-IMPLEMENTATION-REPORT.md`).

1. **Objective.** Introduce the human task aggregate root, pure lifecycle rules, Workspace-scoped CRUD/transition/archive APIs, and a minimal localized task surface without touching `BackgroundTask`.
2. **Dependencies.** None beyond approved D-05a/D-07/D-11 and the existing P1 Workspace resolver.
3. **Database changes.**
   - Add `ResearchTaskStatus` (`TODO|IN_PROGRESS|BLOCKED|DONE|CANCELLED`) and `ResearchTaskPriority` (`LOW|MEDIUM|HIGH|URGENT`).
   - Add `ResearchTask`: `id`, `workspaceId`, `title`, `description`, `status`, `priority`, `dueAt`, nullable `createdById`, `createdByNameSnapshot`, `completedAt`, `archivedAt`, timestamps.
   - `workspaceId → Workspace` cascade; `createdById → User` `SetNull`; `@@unique([workspaceId, id])`; indexes `(workspaceId,status,dueAt)`, `(workspaceId,priority)`, `(workspaceId,archivedAt)`, `(workspaceId,createdAt)`.
   - Checks: non-blank title; `DONE` ⇔ `completedAt` non-null.
   - Additive migration `20261129120000_p4t01_research_tasks`.
4. **API changes.**
   - `GET|POST /api/w/[workspaceId]/research-tasks`.
   - `GET|PATCH /api/w/[workspaceId]/research-tasks/[taskId]`.
   - `POST /api/w/[workspaceId]/research-tasks/[taskId]/transition`.
   - `POST /api/w/[workspaceId]/research-tasks/[taskId]/archive`.
   - Stable `{ error, code }` shape; cursor pagination; no hard delete.
5. **UI changes.** `/tasks` server page; client panel with create form, status/priority/archived filters, cursor "load more", status actions and archive; nav item; en/zh copy.
6. **Authorization requirements.** Active member read/create; creator or OWNER/ADMIN edit/transition/archive; non-member `404`; archived workspace reads only; unauthenticated `401`.
7. **Tests.** Core state-machine/authorization unit tests; route authorization/validation tests; real-PostgreSQL constraints, tenant isolation, service lifecycle, cursor, archive and creator-deletion retention tests; localization enum coverage.
8. **Acceptance criteria.**
   - A member can create, list, read, edit, transition and archive a Workspace task.
   - Another Workspace's task is invisible (404) and cannot be updated.
   - No `BackgroundTask` row is created or modified by any P4 route.
   - Creator deletion retains the task and snapshot.
   - Full suite, typecheck, build, migration status/diff and `git diff --check` pass.
9. **Out of scope.** Assignment, dependencies, deliverables, reviews, reviewers, multi-assignee, cross-workspace tasks, Activity/notification emission, hard delete.

---

### P4-T02 — Single-assignee assignment to Workspace members

**Status:** `IMPLEMENTED` (see `P4-T02-IMPLEMENTATION-REPORT.md`).

1. **Objective.** Let a task be assigned to exactly one ACTIVE Workspace member, with immutable assigner/assignee snapshots, retained assignment history and a "my tasks" filter; defer multi-assignee per D-05b.
2. **Dependencies.** P4-T01. **Policy resolved by reuse:** assignment authority is the existing `canAssignTasks(role) → owner | admin` target policy in `DATA_MODEL.md` §1.1/§6.1; task visibility is Workspace-only per P0 §9. No new authorization rule was invented.
3. **Database changes.**
   - Add `TaskAssignment`: `id`, `workspaceId`, `taskId`, `assigneeId?`, `assigneeMembershipId?`, `assigneeNameSnapshot`, `assignedById?`, `assignedByNameSnapshot`, `createdAt`, `removedAt?`.
   - Composite FK `(workspaceId, taskId) → ResearchTask(workspaceId, id)`.
   - `assigneeMembershipId → WorkspaceMembership(id)` `SetNull`; `assigneeId`/`assignedById → User` `SetNull`.
   - Partial unique index for one active assignment per task (`WHERE removedAt IS NULL AND assigneeMembershipId IS NOT NULL`).
   - DB trigger rejects an assignee membership from another Workspace or a non-ACTIVE membership.
   - DB triggers close the active assignment (retaining the row and snapshots) when the membership is deleted or disabled.
4. **API changes.**
   - `POST /api/w/[workspaceId]/research-tasks/[taskId]/assignment` (assign/reassign).
   - `DELETE /api/w/[workspaceId]/research-tasks/[taskId]/assignment` (unassign; history retained).
   - `GET /research-tasks?assigneeId=me|unassigned|<userId>`.
   - Task DTO includes `assignee: { id, name } | null`; `id` is nullable only for a departed user.
5. **UI changes.** OWNER/ADMIN member picker (ACTIVE members only), assignee label on task cards, "My tasks"/"Unassigned"/member filters, mutation feedback; en/zh copy. Ordinary members see the assignee but no assignment control.
6. **Authorization requirements.** Assign/reassign/unassign: OWNER/ADMIN only via `canAssignTasks`; assignee must be an ACTIVE member of the route Workspace; cross-workspace user/task `404`; assignee may transition their own task but cannot edit details or archive unless also creator/OWNER/ADMIN.
7. **Tests.** Membership matrix (owner/admin/member/non-member/disabled); cross-workspace assignee rejection at API and DB trigger; reassignment idempotency/history; concurrent assignment; departed/disabled membership closure with snapshots; "my tasks"/unassigned filtering; route validation; localization.
8. **Acceptance criteria.** A task has at most one active assignee; "my tasks" returns only the viewer's assigned tasks; a non-member cannot be assigned; assignment never changes task tenancy; assignment history survives departure; multi-assignee remains impossible.
9. **Out of scope.** Multiple assignees, reviewers, notifications (T05), assignment-history UI.

---

### P4-T03 — Task dependencies

**Status:** `IMPLEMENTED` (see `P4-T03-IMPLEMENTATION-REPORT.md`).

1. **Objective.** Express "task B depends on task A" inside one Workspace, with cycle rejection and a blocked-by/blocking UI.
2. **Dependencies.** P4-T01. Independent of T02; implementing it did not change assignment behavior.
3. **Database changes.**
   - Add `TaskDependency`: `id`, `workspaceId`, `taskId`, `dependsOnTaskId`, `createdById?`, `createdByNameSnapshot`, `createdAt`.
   - Composite FKs both endpoints to `ResearchTask(workspaceId, id)`.
   - Unique `(workspaceId, taskId, dependsOnTaskId)`; `CHECK (taskId <> dependsOnTaskId)`.
   - Recursive DB trigger rejects cycles as a final guard; task/workspace hard deletion cascades, archived tasks retain rows.
4. **API changes.**
   - `GET|POST /api/w/[workspaceId]/research-tasks/[taskId]/dependencies`.
   - `DELETE /api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]`.
   - Task DTOs include bounded `blockedBy` and `blocks` summaries; dependency list response returns both directions.
5. **UI changes.** "Depends on" picker limited to currently loaded, same-Workspace, non-archived tasks; blocked-by/blocking chips; remove control; cycle/duplicate/self errors; no automatic status mutation.
6. **Authorization requirements.** Read: all active members. Add/remove: creator or OWNER/ADMIN (`canManageTaskDependencies`); assignee/transition rights do not grant dependency rights; both tasks must be in the route Workspace; non-member `404`; archived tasks cannot be mutated.
7. **Tests.** Self-edge, duplicate, direct/transitive/database-trigger cycle, cross-workspace endpoint and DB FK rejection, archived task rejection, concurrent opposite-edge mutation, scoped removal, history retention, creator snapshot retention, route authorization/validation, UI helper and E2E.
8. **Acceptance criteria.** No cycle can be created, including concurrently; dependencies never cross Workspaces; archiving retains dependency history; add/remove does not change task status; all authorization and error contracts hold.
9. **Out of scope.** Dependency types/predicates, cross-workspace dependencies, automatic scheduling, a dedicated task-options endpoint.

---

### P4-T04 — Deliverable submission

**Status:** `IMPLEMENTED` (see `P4-T04-IMPLEMENTATION-REPORT.md`).

1. **Objective.** Let an authorized member submit a concrete deliverable against a task using explicit typed anchors, with no polymorphic reference.
2. **Dependencies.** P4-T01, P4-T02. Allowed anchors resolved by the approved plan: `PAPER|ANNOTATION|TOPIC|TEXT`; `Finding`/`Note` remain unavailable.
3. **Database changes.**
   - Add `TaskDeliverable`: `id`, `workspaceId`, `taskId`, `kind`, `status`, nullable `paperId`/`annotationId`/`topicId`, `text`, submitter/withdrawer snapshots, timestamps.
   - Composite FKs: `(workspaceId,paperId) → WorkspacePaper`; `(workspaceId,paperId,annotationId) → Annotation` (with an additive Annotation unique target); `(workspaceId,topicId) → Topic`.
   - `CHECK` exactly one typed anchor shape; `TEXT` requires non-blank text; withdrawal status/time consistency; anchor FKs `NoAction`.
4. **API changes.**
   - `GET|POST /api/w/[workspaceId]/research-tasks/[taskId]/deliverables`.
   - `POST .../[deliverableId]/withdraw` (soft status), no hard delete.
   - Validate the referenced anchor is in the same Workspace before insert; annotation validation is visibility-filtered.
5. **UI changes.** Deliverable form with type selector and bounded server-loaded anchors; list with anchor deep links, submitter/withdrawer snapshots and withdrawal state; en/zh copy.
6. **Authorization requirements.** Submit: current assignee, creator or OWNER/ADMIN; withdraw: submitter, creator or OWNER/ADMIN; read: members; non-member `404`; cross-workspace/hidden anchor `404`; no `Finding`/`Note` anchor until approved.
7. **Tests.** Anchor-type integrity; cross-workspace paper/topic/annotation rejection; exactly-one CHECK; duplicate/multiple behavior; concurrent withdrawal; submitter withdrawal; task archive behavior; submitter departure retention; route validation; DB integration; UI/E2E.
8. **Acceptance criteria.** A deliverable points to exactly one existing same-Workspace anchor; a cross-workspace id cannot be stored; no polymorphic column exists; deliverables survive submitter departure with attribution.
9. **Out of scope.** Finding/Note anchors, file uploads, review decisions, markdown rendering beyond existing safe renderer.

---

### P4-T05 — Activity Feed integration and assignment notifications

**Status:** `IMPLEMENTED` (see `P4-T05-IMPLEMENTATION-REPORT.md`).

1. **Objective.** Emit sanitized human-task Activity events with distinct semantics from machine task events, and deliver assignment notifications through the in-app Activity Feed.
2. **Dependencies.** P4-T01–P4-T04 for the covered operations.
3. **Database changes.** Additive `ActivityType` values: `RESEARCH_TASK_CREATED`, `UPDATED`, `STATUS_CHANGED`, `ASSIGNED`, `UNASSIGNED`, `ARCHIVED`, `DEPENDENCY_ADDED`, `DEPENDENCY_REMOVED`, `DELIVERABLE_SUBMITTED`, `DELIVERABLE_WITHDRAWN`. `Activity.actorId` becomes nullable with `SetNull`; `actorNameSnapshot` is added/backfilled for D-11 retention. No reuse of the machine `TASK_*` vocabulary.
4. **API changes.** No new read endpoint: `/api/activities` now supports the new types plus cursor pagination; task mutation routes emit in the same transaction.
5. **UI changes.** Recent task activity panel on `/tasks` with localized descriptions, actor snapshots, cursor "load more", loading/empty/error states. No title/description/deliverable text in metadata.
6. **Authorization requirements.** Emit only after a successful authorized mutation; no event for failed/rolled-back actions; metadata allowlist only ids/status/small flags. Activity reads remain Workspace-member scoped.
7. **Tests.** Emission per mutation; no emission on failure/rollback; assignment/reassignment/unassignment/departure; metadata sanitization; actor deletion retention; pagination/order; cross-workspace isolation; machine/human separation; UI/E2E.
8. **Acceptance criteria.** Human task events appear in the feed with distinct labels and actor attribution; assignment notifications appear in-app for the assignee; machine task rows are unaffected; no content leakage; history survives member departure.
9. **Out of scope.** Email/push notifications; Activity-derived task state; retention cleanup jobs.

---

### P4-T06 — Task review and approval

**Status:** `DECISION-GATED — DO NOT START` (D-05b reviewers deferred; clarification 1/6).

1. **Objective.** Record human review of a submitted deliverable/task, only after the product owner defines reviewers and the approval rule.
2. **Dependencies.** P4-T04, explicit D-05b approval, clarification 1/6.
3. **Database changes.** Proposed `TaskReview` (`workspaceId`, `taskId`, `deliverableId?`, reviewer snapshot, `decision`, `comment`, timestamps) and, only if approved, `IN_REVIEW` in `ResearchTaskStatus`. No schema may be created before approval.
4. **API changes.** Proposed request-review / approve / request-changes endpoints; no speculative implementation.
5. **UI changes.** Review controls visible only to authorized reviewers; review history; distinct approved/changes-requested states.
6. **Authorization requirements.** Reviewer must be an ACTIVE member and must not be the submitter if self-review is disallowed; OWNER/ADMIN override only if explicitly approved.
7. **Tests.** Reviewer matrix, self-review rule, duplicate review, cross-workspace, archived task, status transition, audit/activity.
8. **Acceptance criteria.** Exactly the approved review policy is enforced; no reviewer identity is invented; a non-reviewer cannot approve.
9. **Out of scope.** Quorum, multi-reviewer, reviewer assignment, external review.

---

### P4-T07 — Departure and attribution hardening for task children

**Status:** `IMPLEMENTED` (see `P4-T07-IMPLEMENTATION-REPORT.md`).

1. **Objective.** Ensure assignment, dependency, deliverable and Activity attribution survives member departure without reassigning ownership or deleting history.
2. **Dependencies.** P4-T02, P4-T03, P4-T04, P4-T05; P4-T06 was **not** implemented and is not required for this task.
3. **Database changes.** P4-T02–T05 already provided nullable `SET NULL` user FKs and immutable snapshots. P4-T07 fixes the TaskAssignment membership guard so legitimate User deletion (`assigneeId → NULL` after membership cascade) is accepted; no schema columns were removed or weakened. No changes to P3 annotation/comment cascades.
4. **API changes.** A departed user's assignment becomes unassigned; DTOs always return snapshots and explicit `formerMember` flags; no author-only action remains available to a departed user.
5. **UI changes.** “Former member” attribution suffix on created-by, assignee, deliverable submitter/withdrawer and activity actor; unassigned state preserved; no blank author states.
6. **Authorization requirements.** Departed user cannot act; active members can read history; assignment authority remains the existing `canAssignTasks` OWNER/ADMIN policy (see report for the T07-plan “creator” wording discrepancy); no impersonation.
7. **Tests.** Voluntary leave, administrator removal, direct user deletion, repeated departure, active assignment closure, child-row/snapshot retention, cross-workspace isolation, existing P1/P2/P3/P4 suites.
8. **Acceptance criteria.** No P4 history is deleted when a member leaves; attribution is displayed; no P3 content policy is silently changed.
9. **Out of scope.** P3-T08/T09 annotation/comment retention; legal erasure; anonymization policy; reviewer/multi-assignee work.

---

### P4-T08 — Board, progress rollups and final list ergonomics

**Status:** `IMPLEMENTED` (see `P4-T08-IMPLEMENTATION-REPORT.md`).

1. **Objective.** Turn the task list into a usable board with status columns, due/overdue indicators, assignee filters and per-member progress rollups.
2. **Dependencies.** P4-T01, P4-T02 (assignment required for meaningful rollups).
3. **Database changes.** None; rollups are queries, not stored counters. No migration or index was added.
4. **API changes.** List filters now include `overdue` and inclusive `dueBefore` alongside the existing `status`, `priority`, `assigneeId` and `includeArchived`. New read-only `GET /api/w/[workspaceId]/research-tasks/progress` returns bounded status and per-assignee counts under the same filters; archived work is reported separately.
5. **UI changes.** Board/list toggle (URL-persisted); five status columns with accessible headings; overdue badge and filter; "my tasks"/unassigned/member filters; per-member progress table; loading/error/empty states; en/zh copy. No drag-and-drop.
6. **Authorization requirements.** Same read scope; rollups resolve the route Workspace and require active membership. Archived tasks are never counted as active work.
7. **Tests.** Filter combinations; cursor stability; rollup correctness; overdue boundary (end-of-day UTC); accessibility; no N+1 (three fixed aggregate queries); Playwright board flow.
8. **Acceptance criteria.** A member can see the team's task flow and their own assignments; counts match visible tasks; no unbounded query.
9. **Out of scope.** Drag-and-drop (not required), search/creator filters, notifications, calendar integration.

---

### P4-T09 — P4 closure

**Status:** `IMPLEMENTED` (see `P4-CLOSURE-REPORT.md`). P4 is closed for the approved scope; P4-T06 remains decision-gated.

1. **Objective.** Close P4 with evidence, docs, migration rehearsal and a clean regression baseline.
2. **Dependencies.** P4-T01–T08; T06 only if approved.
3. **Database changes.** None beyond tasks; verify the full chain from empty and from a pre-P4 database.
4. **API changes.** None.
5. **UI changes.** None.
6. **Authorization requirements.** Re-run the full matrix; no weakening.
7. **Tests.** Full unit/integration/DB/API/E2E; lint/typecheck; production build; fresh-DB migration deploy; `migrate status`; `migrate diff` empty; `git diff --check`.
8. **Acceptance criteria.** All approved acceptance criteria evidenced; skipped tests explicitly listed; docs match behavior; no unresolved HIGH/MEDIUM P4 defect.
9. **Out of scope.** New features; destructive migration; historical decision rewrite.

---

## 5. Definition of done (every task)

- Tests written first where practical and green; failures fixed, not skipped.
- `pnpm -r lint` (TypeScript) clean.
- `pnpm -r test` green; gated DB suites run against a disposable database, with skips reported separately.
- Production build succeeds.
- New migration is additive; `prisma migrate status` clean; `prisma migrate diff` empty.
- `git diff --check` clean.
- Every route has server-side Workspace resolution, membership authorization and Zod `safeParse`.
- No `BackgroundTask` code or table is modified.
- Documentation and exact file/line references updated.

---

## 6. Traceability

| Task | Governing source |
|---|---|
| T01 | D-05a `P0:283`; D-07 `:285`; D-11 `:288`; ADR-005 `ARCHITECTURAL_DECISIONS.md:545-550`; P0 §9 `:676,:682` |
| T02 | D-05a; D-05b `P0:284`; P0 §8 `:636`; clarification 3/4 |
| T03 | D-05a; ADR-003/005 patterns; existing composite-FK discipline `schema.prisma:518-599` |
| T04 | D-05a; P1-T08 `:197`; P3 G01/G02 gate `P3-ROADMAP.md:252-282` |
| T05 | D-08 `P0:272-275`; ADR-008/019; `lib/background/activities.ts` |
| T06 | D-05b `P0:284`; clarification 1/6; **not authorized** |
| T07 | D-11 `P0:288`; P3-T08/T09 status `P3-ROADMAP.md:176-208` |
| T08 | P0 task progress requirement `:188`; roadmap Phase 6 UI (`DEVELOPMENT_ROADMAP.md:109-120`); P4-T08 report |
| T09 | P1/P2/P3 closure-report convention |
