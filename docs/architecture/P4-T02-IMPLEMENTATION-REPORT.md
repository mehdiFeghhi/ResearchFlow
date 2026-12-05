# P4-T02 — Single-Assignee Task Assignment: Implementation Report

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
> **Later status (P4-T03):** task dependencies are now implemented in `P4-T03-IMPLEMENTATION-REPORT.md`; assignment behavior is unchanged.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** P4-T02 only: one active assignee, assignment/reassignment/unassignment, assignment history, membership/tenant integrity, "my tasks" filtering, and the minimal assignment UI. No reviewers, TaskReview, dependencies, deliverables, multi-assignee or notifications.

Related: `P4-ARCHITECTURE-ASSESSMENT.md`, `P4-IMPLEMENTATION-PLAN.md`, `P4-T01-IMPLEMENTATION-REPORT.md`.

---

## 1. Policy decisions reused (no new authorization invented)

| Question | Resolution | Source |
|---|---|---|
| Who may assign a task to another Workspace member? | **OWNER and ADMIN only.** Ordinary members may not assign others or themselves. | Existing `canAssignTasks(role) → owner | admin` in `docs/architecture/DATA_MODEL.md:415`; “assign to others = `canAssignTasks` (owner/admin)” at `:817`. Implemented in `packages/core/src/permissions.ts:15-18`. |
| Task visibility | Workspace-visible to all ACTIVE members; no `PERSONAL` task field. | P0 §9 (`P0-product-decisions.md:682`); already recorded in P4 assessment §5.3. |
| Departed assignee | Close the active assignment; retain the assignment row, assignee/assigner name snapshots and user references where possible; never delete the task. | Approved D-11 retain/no-cascade principle (`P0-product-decisions.md:288`); same policy T01 used for creator attribution. |
| Assignment history | Keep every closed assignment row with `removedAt` and immutable snapshots; reassignment appends, never overwrites. | D-11 attribution principle; P4-T02 plan §3. |
| Multi-assignee | Still deferred by D-05b. The partial unique index makes a second active assignment impossible. | `P0-product-decisions.md:284`. |

**Implication:** a MEMBER who creates a task cannot assign it to a teammate or claim it through the assignment endpoint. This follows the existing DATA_MODEL policy; changing it requires a separate product decision, not a P4 implementation choice.

---

## 2. Database and domain changes

### 2.1 `TaskAssignment` model

`packages/db/prisma/schema.prisma:865-887`:

- `id`, `workspaceId`, `taskId`;
- `assigneeId?` → `User` `SetNull`;
- `assigneeMembershipId?` → `WorkspaceMembership` `SetNull`;
- `assigneeNameSnapshot` (immutable at assignment time);
- `assignedById?` → `User` `SetNull`;
- `assignedByNameSnapshot` (immutable);
- `createdAt`, `removedAt`;
- composite FK `(workspaceId, taskId) → ResearchTask(workspaceId, id)`;
- indexes for task history, assignee history, assignee membership and assigner.

### 2.2 Migration

`packages/db/prisma/migrations/20261129130000_p4t02_task_assignments/migration.sql` (additive):

| Line | Change |
|---|---|
| `22` | Create `TaskAssignment`. |
| `37-43` | Non-blank assignee/assigner snapshot CHECKs. |
| `45-61` | Task/assignee/history indexes. |
| `64-66` | **Partial unique index** for one active assignment per task: `WHERE removedAt IS NULL AND assigneeMembershipId IS NOT NULL`. |
| `69-80` | Workspace, composite task, user and membership FKs. |
| `84-127` | `TaskAssignment_membership_guard` trigger: rejects an assignee membership from another Workspace, a non-ACTIVE membership, or a `userId` that does not match the membership's user. |
| `129-152` | Membership departure triggers: deleting or disabling a membership closes the active assignment (`removedAt`) without deleting history. |

The migration is additive. No existing table, worker, `BackgroundTask` field or state transition was changed.

### 2.3 Assignment lifecycle

```text
unassigned ──assign──▶ active assignment
active ──reassign──▶ old row removedAt + new active row
active ──unassign──▶ old row removedAt
membership deleted/disabled ──▶ active row removedAt, membership FK null, snapshot retained
user deleted ──▶ user FKs null, snapshots/task/history retained
```

Reassignment and unassignment never hard-delete an assignment row.

---

## 3. API and authorization

### 3.1 Routes

| Route | Methods | Notes |
|---|---|---|
| `/api/w/[workspaceId]/research-tasks` | `GET` | Added `assigneeId=me|unassigned|<userId>`; viewer id resolved server-side for `me`. |
| `/api/w/[workspaceId]/research-tasks/[taskId]/assignment` | `POST` | `{ assigneeId }` strict body; assign/reassign. |
| `/api/w/[workspaceId]/research-tasks/[taskId]/assignment` | `DELETE` | Unassign; idempotent, history retained. |

New route file: `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/assignment/route.ts:27,64`.

### 3.2 Authorization matrix

| Actor | Assign/reassign/unassign | Read assignee | Transition own assigned task | Edit details/archive |
|---|---|---|---|---|
| OWNER | ✓ | ✓ | ✓ | ✓ |
| ADMIN | ✓ | ✓ | ✓ | ✓ |
| MEMBER (creator) | – 403 | ✓ | ✓ only when assigned | ✓ only own task |
| MEMBER (assignee) | – 403 | ✓ | ✓ | – |
| MEMBER (unrelated) | – 403 | ✓ | – 403 | – 403 |
| Non-member | 404 | 404 | 404 | 404 |
| Unauthenticated | 401 | 401 | 401 | 401 |

- `resolveApiWorkspace(..., { writable: true })` is used for assignment mutations.
- Assignment authority is checked **before** task lookup, so a member gets 403 without an existence oracle.
- The target must be an ACTIVE `WorkspaceMembership` in the route Workspace; otherwise the service returns a uniform `404 ASSIGNEE_NOT_FOUND`.
- Request bodies use strict Zod schemas; unexpected fields, empty ids and client-supplied workspace ids are 400.
- All service reads/writes include `workspaceId`; the composite task FK prevents cross-Workspace task linking.

### 3.3 Service

`apps/web/lib/research-tasks.ts`:

- `parseResearchTaskQuery` accepts `assigneeId` (`:181`).
- `assignmentWhere` resolves `me`, `unassigned` and explicit user ids (`:219-238`).
- `listResearchTasks` includes the assignee filter and viewer id (`:254`).
- `findResearchTaskForWrite` includes the active assignment for transition authorization (`:326`).
- `assignResearchTask` uses one transaction: verify task/archived, verify ACTIVE membership, close previous active row, insert new row, return DTO (`:509-598`).
- `unassignResearchTask` closes the active row; idempotent when already unassigned (`:600-637`).
- DTO adds `assignee: { id, name } | null` using the immutable name snapshot (`:24-35`, `:112-138`).

`canTransitionResearchTaskAsActor` now accepts the current assignee (`packages/core/src/research-tasks.ts:94-103`) without granting edit/archive rights.

---

## 4. UI changes

`apps/web/components/research-task-panel.tsx`:

- Loads ACTIVE members only for OWNER/ADMIN (`canAssignTasks`), so members never call a route they cannot use.
- Assignee filter: All / My tasks / Unassigned / member choices (`:336-353`).
- Assignee label on every task: “Assigned to …” or “Unassigned” (`:419-423`).
- OWNER/ADMIN assignment picker per task (`:458-474`); changing it calls POST/DELETE.
- Current assignee gets transition buttons but no archive or detail-edit control (`:397-399`, `:435-486`).
- Mutation failure shows the existing action error; assignment under an active assignee filter reloads the filtered list.
- Member list fetch failure degrades to “My tasks”/“Unassigned” and does not break the page.

Localization keys added symmetrically to `apps/web/messages/en.json` and `zh.json`:
`filterAssignee`, `allAssignees`, `myTasks`, `unassigned`, `assignee`, `assignedTo`.

---

## 5. Tests and verification

### 5.1 Tests added/updated

| Layer | File | Coverage |
|---|---|---|
| Core authorization | `packages/core/tests/permissions.test.ts` | `canAssignTasks` owner/admin/member/null. |
| Core lifecycle | `packages/core/tests/research-tasks.test.ts` | Assignee may transition; assignee gains no edit/archive rights. |
| Assignment API | `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/assignment/route.test.ts` (6) | OWNER/ADMIN success, member 403, strict body, missing/cross-tenant 404, archived 409, service error mapping, DELETE. |
| Transition API | `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.test.ts` | Assignee allowed; unrelated member denied. |
| List API | `apps/web/app/api/w/[workspaceId]/research-tasks/route.test.ts` | Assignee filter and viewer id passed to service. |
| UI helper | `apps/web/lib/research-task-ui.test.ts` | assignee/unassigned query params; existing merge/due tests. |
| UI rendering | `apps/web/components/research-task-ui.test.tsx` | Assignee filters and no machine-task endpoint. |
| Real PostgreSQL | `apps/web/lib/research-tasks.db.test.ts` (9 total; 5 assignment-focused) | Assign/reassign history, idempotent repeat, my-tasks isolation, unassigned filter, cross-Workspace member rejection at service and DB trigger, concurrent attempts, membership delete/disable closure with snapshots, creator/assigner deletion retention. |
| E2E | `apps/web/tests/research-tasks.spec.ts` (1) | OWNER assigns via picker; MEMBER sees assignee label, has no picker/archive control, and can start the task. |

### 5.2 Exact final results

All disposable databases were created for this session. Final full run:

```bash
DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
DIRECT_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
P3_T06_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t02_test \
P4_T01_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t02_test \
P4_T02_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t02_test \
pnpm -r test
```

| Check | Result |
|---|---|
| `packages/core` | **12 files, 87 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 tests skipped** |
| `apps/web` | **88 files, 893 passed; 2 files / 17 tests skipped** |
| **Full suite** | **1019 passed, 104 skipped, 0 failed** |
| `pnpm -r lint` | **4 packages, 0 errors** |
| Production build | **compiled successfully** |
| `prisma migrate status` | **39 migrations, database up to date** |
| `prisma migrate diff` | **empty migration** |
| `git diff --check` | **clean** |
| P4-T02 Playwright spec | **1 passed, 0 failed, 0 skipped** |

Skipped tests were **not** counted as passed. The 87 skipped `packages/db` tests and 17 skipped `apps/web` tests are gated by separate database/environment variables not configured for this run. The full Playwright suite was not run; only the new P4-T02 assignment spec was executed.

---

## 6. Security and tenant-isolation assessment

| Check | Result |
|---|---|
| Route workspace authoritative | PASS — assignment route uses `resolveApiWorkspace`; client workspace ids are rejected by strict schemas and never used. |
| Non-member access | PASS — resolver returns 404 before any task/actor logic. |
| Assignment authority | PASS — `canAssignTasks` OWNER/ADMIN only; member gets 403 before task lookup. |
| Assignee membership | PASS — service requires ACTIVE membership in the route Workspace; DB trigger rejects another-Workspace, non-ACTIVE, or user-id-mismatched membership even if the service is bypassed. |
| Cross-workspace task | PASS — composite `(workspaceId, taskId)` FK and every service query include workspaceId. |
| Single active assignee | PASS — partial unique index + transactional close/insert; concurrent DB test ends with exactly one active row. |
| History retention | PASS — reassignment/unassignment/membership departure only set `removedAt`; no hard delete. |
| Attribution on departure | PASS — `assigneeNameSnapshot` and `assignedByNameSnapshot` survive membership/user deletion. |
| Information disclosure | PASS — assignee DTO contains only id/name snapshot; no email, role or membership id exposed. Member picker uses the existing owner/admin-only members route. |
| UI mirrors server | PASS — assignment controls only for `canAssignTasks`; server remains authoritative. |
| BackgroundTask isolation | PASS — no background file, table, worker or state transition was changed. |
| P1/P2/P3 regression | PASS — full suite green; no existing endpoint contract changed except the additive assignee fields/filter. |

---

## 7. Remaining limitations and unresolved decisions

1. **Multi-assignee remains deferred** by D-05b. The partial unique index and service enforce one active assignee.
2. **Members cannot assign, including themselves.** This follows the existing `canAssignTasks` policy. If self-claim is desired, a product decision is required.
3. **Assignment history is retained in the database but not exposed in a UI/API.** The plan marks history UI out of scope.
4. **No Activity/notification emission.** P4-T05 will add distinct research-task events; T02 uses no `TASK_*` machine events.
5. **No reviewer/TaskReview/dependencies/deliverables.** Those remain later tasks; T06 is decision-gated.
6. **Membership departure does not transfer assignments.** It closes them; reassignment is an OWNER/ADMIN action.
7. **Full Playwright suite not run.** Only the new P4-T02 spec was executed; three known P3 HTTP-fixture failures (T07-4) remain out of scope.
8. **P3 T06-1/T07-3/T07-4 remain open** and documented; no unrelated LOW fix was bundled.
9. **No assignment audit event.** Assignment is product activity; audit policy for assignment is not approved. T02 emits neither Activity nor AuditEvent.

---

## 8. Changed files and Git state (not committed)

Branch/HEAD/remotes preserved. Nothing staged, committed or pushed.

### P3-T07-2 stabilization (kept distinguishable)

```text
apps/web/components/contribution-panel.tsx
apps/web/lib/contribution-ui.ts
apps/web/lib/contribution-ui.test.ts
docs/architecture/P3-T07-2-FIX-REPORT.md
```

### P4-T01 foundation

```text
packages/db/prisma/schema.prisma
packages/db/prisma/migrations/20261129120000_p4t01_research_tasks/
packages/core/package.json
packages/core/src/research-tasks.ts
packages/core/tests/research-tasks.test.ts
apps/web/lib/research-tasks.ts
apps/web/lib/research-task-ui.ts
apps/web/lib/research-task-ui.test.ts
apps/web/lib/research-tasks.db.test.ts
apps/web/components/research-task-panel.tsx
apps/web/components/research-task-ui.test.tsx
apps/web/components/app-shell.tsx
apps/web/app/(dashboard)/tasks/page.tsx
apps/web/app/api/w/[workspaceId]/research-tasks/
apps/web/app/messages.test.ts
apps/web/messages/en.json
apps/web/messages/zh.json
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
docs/architecture/P4-IMPLEMENTATION-PLAN.md
docs/architecture/P4-T01-IMPLEMENTATION-REPORT.md
```

### P4-T02 delta

```text
packages/db/prisma/schema.prisma
packages/db/prisma/migrations/20261129130000_p4t02_task_assignments/
packages/core/src/permissions.ts
packages/core/tests/permissions.test.ts
packages/core/src/research-tasks.ts
packages/core/tests/research-tasks.test.ts
apps/web/lib/research-tasks.ts
apps/web/lib/research-task-ui.ts
apps/web/lib/research-task-ui.test.ts
apps/web/lib/research-tasks.db.test.ts
apps/web/components/research-task-panel.tsx
apps/web/components/research-task-ui.test.tsx
apps/web/app/api/w/[workspaceId]/research-tasks/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/assignment/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/assignment/route.test.ts
apps/web/tests/research-tasks.spec.ts
apps/web/messages/en.json
apps/web/messages/zh.json
docs/architecture/DATA_MODEL.md
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
docs/architecture/P4-IMPLEMENTATION-PLAN.md
docs/architecture/P4-T01-IMPLEMENTATION-REPORT.md
docs/architecture/P4-T02-IMPLEMENTATION-REPORT.md
```

Shared files (`schema.prisma`, `research-tasks.ts`, panel, messages, P4 docs) contain both T01 and T02 changes because T01 is still uncommitted. A T02-only commit would require hunk-level staging; explicit authorization is required.

### Proposed commits (not executed)

```bash
# 1. P3 stabilization
git add apps/web/components/contribution-panel.tsx apps/web/lib/contribution-ui.ts \
        apps/web/lib/contribution-ui.test.ts docs/architecture/P3-T07-2-FIX-REPORT.md

# 2. P4-T01 foundation (as previously reported)

# 3. P4-T02 assignment (shared-file hunks require git add -p)
```

No Git command was executed.

---

## 9. Recommended next task

**P4-T03 — Task dependencies** is the next planned independent task. It does not depend on further assignment policy, reuses the same composite-FK/transaction discipline, and avoids the D-05b reviewer gate that blocks P4-T06.

P4-T04 (deliverables) depends on T02 and could follow, but T03 is the smaller and more independent next increment.
