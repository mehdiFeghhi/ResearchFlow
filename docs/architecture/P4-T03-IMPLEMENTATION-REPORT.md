# P4-T03 — Task Dependencies: Implementation Report

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
> **Later status (P4-T04):** typed deliverable submission is now implemented in `P4-T04-IMPLEMENTATION-REPORT.md`; dependency behavior is unchanged.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** P4-T03 only: Workspace-scoped task dependencies, cycle rejection, blocked-by/blocking summaries, API, UI and tests. No P4-T04, P4-T05, P4-T06, multi-assignee, reviewer, Knowledge Graph or Phase 5 work.

Related: `P4-ARCHITECTURE-ASSESSMENT.md`, `P4-IMPLEMENTATION-PLAN.md`, `P4-T01-IMPLEMENTATION-REPORT.md`, `P4-T02-IMPLEMENTATION-REPORT.md`.

---

## 1. Implemented functionality

A Workspace member can now:

1. add “task B depends on task A” inside one Workspace;
2. see bounded “Blocked by” and “Blocks” chips on task cards;
3. remove a dependency from the dependent task;
4. receive explicit errors for self, duplicate, archived-endpoint and cycle attempts;
5. continue using assignment, transitions and archive without behavior changes.

Dependency mutations are creator or OWNER/ADMIN only. Being the assignee or being able to transition a task does **not** grant dependency rights.

---

## 2. Policy and scope decisions

| Question | Resolution | Source |
|---|---|---|
| Dependency add/remove authority | Creator or OWNER/ADMIN, via `canManageTaskDependencies`, which reuses `canEditResearchTask`. | P4-T03 plan; existing P4 task ownership convention. |
| Read authority | All ACTIVE Workspace members. | P4-T03 plan. |
| Cross-Workspace dependencies | Forbidden. | D-07; P4-T03 plan. |
| Cycle policy | Acyclic graph; reject direct, transitive and concurrent cycles. | P4-T03 acceptance criteria. |
| Archive behavior | Archive retains dependency rows; new mutations on archived tasks are rejected. | P4-T03 plan; no hard-delete task API. |
| Status effect | **None.** Adding/removing a dependency never changes task status. | P4-T03 plan. |
| Assignee rights | No dependency-management rights from assignment/transition. | P4-T03 authorization note; task prompt’s explicit restriction. |

No new product decision was invented. `TaskDependency` was already specified by D-05a and the P4 plan.

---

## 3. Database changes and migration

### 3.1 Model

`packages/db/prisma/schema.prisma:906-923`:

- `id`, `workspaceId`, `taskId`, `dependsOnTaskId`;
- nullable `createdById` → `User` `SetNull`;
- `createdByNameSnapshot`;
- `createdAt`;
- composite FKs:
  - `(workspaceId, taskId) → ResearchTask(workspaceId, id)`;
  - `(workspaceId, dependsOnTaskId) → ResearchTask(workspaceId, id)`;
- unique `(workspaceId, taskId, dependsOnTaskId)`;
- indexes for dependency direction, task direction and workspace time.

`ResearchTask` now exposes `dependencies` and `dependents` relations (`schema.prisma:841-842`).

### 3.2 Migration

`packages/db/prisma/migrations/20261129140000_p4t03_task_dependencies/migration.sql` (additive):

| Lines | Change |
|---|---|
| `17` | Create `TaskDependency`. |
| `30-31` | `CHECK (taskId <> dependsOnTaskId)`. |
| `33-35` | Non-blank creator snapshot CHECK. |
| `38-51` | Unique and directional indexes. |
| `53-71` | Workspace and both composite task FKs; creator `SetNull`. |
| `75-117` | `task_dependency_cycle_guard` recursive trigger. |
| `119-123` | `BEFORE INSERT OR UPDATE` cycle trigger. |

No existing table, column, `BackgroundTask` field, worker or execution transition was changed.

### 3.3 Archive/delete behavior

- Archive is the only task-removal API; it sets `archivedAt` and **keeps** dependency rows.
- Adding/removing dependencies on an archived task returns `409 TASK_ARCHIVED`.
- GET dependency summaries remain readable for archived tasks as history.
- Hard deletion of a ResearchTask or Workspace cascades dependency rows; no application hard-delete path exists.

---

## 4. Cycle detection strategy

Three layers:

1. **Per-Workspace advisory lock**  
   `pg_advisory_xact_lock(hashtext(workspaceId))` serializes cooperative dependency writes, matching the Topic graph’s transaction strategy.

2. **Recursive reachability query**  
   For a proposed edge `A → B` (`A.taskId`, `B.dependsOnTaskId`), the service follows existing dependency edges from `B`. If `A` is reachable, adding the edge would create a cycle and the transaction returns `409 TASK_DEPENDENCY_CYCLE`.

3. **Database trigger**  
   `task_dependency_cycle_guard` repeats the recursive check in `BEFORE INSERT OR UPDATE`, so bypassing the service cannot persist an obvious cycle.

Self-edges are rejected by:
- pure `isTaskDependencySelf` check (`400 TASK_DEPENDENCY_SELF`);
- database CHECK;
- database trigger.

Duplicates are rejected by:
- friendly pre-check (`409 TASK_DEPENDENCY_EXISTS`);
- unique index;
- unique-violation mapping during concurrency.

Concurrency test: two opposite-edge inserts (`A → B` and `B → A`) run concurrently. The advisory lock serializes them; exactly one survives. The database test asserts exactly one edge and one `409 TASK_DEPENDENCY_CYCLE`.

**Caveat:** the advisory lock is the concurrency authority for cooperative application writers. A direct external DB writer that bypasses the lock relies on the trigger, which is acyclic for already-visible rows but cannot fully serialize two uncommitted direct inserts under READ COMMITTED. This is documented as an operational limitation.

---

## 5. API endpoints

### 5.1 Summary

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/w/[workspaceId]/research-tasks/[taskId]/dependencies` | Bounded `blockedBy` and `blocks` summary. |
| `POST` | `/api/w/[workspaceId]/research-tasks/[taskId]/dependencies` | Add `{ dependsOnTaskId }` (201). |
| `DELETE` | `/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]` | Remove one scoped edge. |

Route files:

- `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/route.ts:23,48`
- `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]/route.ts:16`

### 5.2 Response and error contract

- All routes use server-side `resolveApiWorkspace`; no client Workspace id is trusted.
- Bodies use strict Zod schemas; unknown fields are `400 INVALID_INPUT`.
- Errors use `{ error, code }`.
- Stable codes:
  - `TASK_NOT_FOUND` (404)
  - `TASK_ARCHIVED` (409)
  - `TASK_DEPENDENCY_SELF` (400)
  - `TASK_DEPENDENCY_EXISTS` (409)
  - `TASK_DEPENDENCY_CYCLE` (409)
  - `TASK_DEPENDENCY_NOT_FOUND` (404)
- Cross-Workspace task/dependency ids are uniform 404s.
- Task DTOs now include bounded `blockedBy`/`blocks` arrays; the limit is `TASK_DEPENDENCY_SUMMARY_LIMIT = 10` per direction.

### 5.3 Authorization

| Actor | Read | Add/remove | Notes |
|---|---|---|---|
| OWNER | ✓ | ✓ | |
| ADMIN | ✓ | ✓ | |
| MEMBER creator | ✓ | ✓ own task | |
| MEMBER assignee | ✓ | – 403 | Assignment/transition rights do not grant dependency rights. |
| MEMBER unrelated | ✓ | – 403 | |
| Non-member | 404 | 404 | |
| Unauthenticated | 401 | 401 | |

The task-level check uses `findResearchTaskForWrite` tenant scoping plus `canManageTaskDependencies`; the service re-validates both tasks and their Workspace.

---

## 6. UI changes

`apps/web/components/research-task-panel.tsx`:

- Task cards show `data-task-id` for stable E2E selection.
- Bounded “Blocked by” and “Blocks” chips (`:581-619`).
- Creator/OWNER/ADMIN sees a “Depends on task” picker and remove controls; assignees do not.
- Picker candidates are the currently loaded, non-archived tasks excluding self and already-linked tasks (`dependencyCandidates` in `apps/web/lib/research-task-ui.ts`).
- Cycle, duplicate, self, archived and generic errors are shown with localized messages.
- Archived tasks show dependency history but no mutation controls.
- Existing assignment, transition, archive, loading, empty and error states continue to work.

Localization keys added symmetrically to `en.json` and `zh.json`:

`blockedBy`, `blocks`, `noDependencies`, `dependencyPicker`, `addDependency`, `removeDependency`, `dependencyCycle`, `dependencyExists`, `dependencySelf`, `dependencyArchived`, `dependencyError`, `archivedTask`.

---

## 7. Tests and exact results

### 7.1 Tests added/updated

| Layer | File | Coverage |
|---|---|---|
| Core | `packages/core/tests/research-tasks.test.ts` | Dependency authority, self-edge helper, summary bound. |
| API add/list | `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/route.test.ts` (7) | Member read, creator/admin add, unrelated/assignee denial, invalid body, missing/archived task, error mapping. |
| API remove | `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]/route.test.ts` (5) | Creator/admin removal, assignee denial, non-member, missing/archived, scoped error. |
| DB integration | `apps/web/lib/research-task-dependencies.db.test.ts` (6) | Create/summary/no status change, self/duplicate/cross-workspace/archived, direct/transitive/DB-trigger cycles, concurrent opposite edges, scoped removal/archive history, creator snapshot retention. |
| UI helper | `apps/web/lib/research-task-ui.test.ts` | Candidate filtering and dependency DTO fields. |
| E2E | `apps/web/tests/research-tasks.spec.ts` (2) | Owner adds/removes dependency; cycle is reported; assignment flow still passes. |

### 7.2 Exact final results

```bash
DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
DIRECT_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
P3_T06_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t03_test \
P4_T01_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t03_test \
P4_T02_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t03_test \
P4_T03_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t03_test \
pnpm -r test
```

| Check | Result |
|---|---|
| `packages/core` | **12 files, 88 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 tests skipped** |
| `apps/web` | **91 files, 912 passed; 2 files / 17 tests skipped** |
| **Full suite** | **1039 passed, 104 skipped, 0 failed** |
| `pnpm -r lint` | **4 packages, 0 errors** |
| Production build | **compiled successfully** |
| `prisma migrate status` | **40 migrations, database up to date** |
| `prisma migrate diff` | **empty migration** |
| `git diff --check` | **clean** |
| P4-T03 Playwright specs | **2 passed, 0 failed, 0 skipped** |

Skipped tests were **not** counted as passed. The 87 skipped `packages/db` tests and 17 skipped `apps/web` tests are gated by separate database/environment variables. The full Playwright suite was not run; only the two research-task specs were executed.

---

## 8. Security and Workspace-isolation assessment

| Check | Result |
|---|---|
| Route Workspace authority | PASS — `resolveApiWorkspace`; no client Workspace id used. |
| Cross-Workspace task | PASS — composite FKs and service queries include `workspaceId`; 404/DB rejection. |
| Cross-Workspace dependency id | PASS — DELETE scopes by `(workspaceId, taskId, dependencyId)`. |
| Authorization | PASS — creator or OWNER/ADMIN only; assignee does not gain dependency rights. |
| Non-member | PASS — resolver 404 before task/dependency existence checks. |
| Self-edge | PASS — pure check + CHECK + trigger. |
| Duplicate | PASS — pre-check + unique index + P2002 mapping. |
| Cycle | PASS — advisory-lock transaction + recursive query + DB trigger. |
| Archived endpoints | PASS — add/remove rejected; history readable. |
| History retention | PASS — archive keeps rows; creator snapshot survives user deletion. |
| Status mutation | PASS — dependency add/remove leaves `status`/`completedAt` untouched. |
| BackgroundTask | PASS — no worker, queue, claim or machine-state change. |
| Regression | PASS — full suite green; assignment and transitions unchanged. |

---

## 9. Known limitations

1. **Candidate picker is bounded to loaded tasks.** It uses the currently loaded, non-archived task list; tasks beyond the current cursor page are not offered until loaded. A dedicated bounded task-options endpoint is a future improvement.
2. **Summary arrays are capped at 10 per direction.** No total count or full history UI is exposed.
3. **No dependency types/predicates, scheduling or automatic status changes.** The edge is a single boolean dependency.
4. **No Activity/AuditEvent emission.** P4-T05 owns Activity integration.
5. **No assignment/review/deliverable behavior changed.**
6. **Cooperative-writer concurrency only.** Application writes are serialized by the advisory lock. Direct external DB writers that bypass it rely on the trigger; two uncommitted direct inserts are not fully serialized under READ COMMITTED.
7. **Full Playwright suite not run.** Only `tests/research-tasks.spec.ts` (2 tests) ran; known P3 T07-4 HTTP-fixture failures remain out of scope.
8. **P3 T06-1/T07-3/T07-4 remain open** and documented; no unrelated LOW fix was bundled.

---

## 10. Changed files (P4-T03 delta)

```text
packages/db/prisma/schema.prisma
packages/db/prisma/migrations/20261129140000_p4t03_task_dependencies/
packages/core/src/research-tasks.ts
packages/core/tests/research-tasks.test.ts
apps/web/lib/research-tasks.ts
apps/web/lib/research-task-ui.ts
apps/web/lib/research-task-ui.test.ts
apps/web/lib/research-task-dependencies.db.test.ts
apps/web/components/research-task-panel.tsx
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]/route.test.ts
apps/web/tests/research-tasks.spec.ts
apps/web/messages/en.json
apps/web/messages/zh.json
docs/architecture/DATA_MODEL.md
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
docs/architecture/P4-IMPLEMENTATION-PLAN.md
docs/architecture/P4-T02-IMPLEMENTATION-REPORT.md
docs/architecture/P4-T03-IMPLEMENTATION-REPORT.md
```

P3-T07-2, P4-T01 and P4-T02 changes remain untouched and uncommitted.

---

## 11. Remaining Phase 4 tasks

- **P4-T04** — deliverable submission.
- **P4-T05** — Activity Feed integration and assignment notifications.
- **P4-T06** — task review (decision-gated by D-05b).
- **P4-T07** — departure/attribution hardening for task children.
- **P4-T08** — board/progress rollups.
- **P4-T09** — P4 closure.

**Recommended next task:** P4-T04, because P4-T02 assignment is now implemented and the deliverable anchors are the next approved dependency in the plan. P4-T03 was the last independent task before deliverables.
