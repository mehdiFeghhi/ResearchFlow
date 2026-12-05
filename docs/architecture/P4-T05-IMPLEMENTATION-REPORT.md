# P4-T05 — Activity Feed Integration and Assignment Notifications

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
> **Later status (P4-T07):** departure/attribution hardening for task children is now implemented in `P4-T07-IMPLEMENTATION-REPORT.md`; activity semantics are unchanged.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** P4-T05 only: human ResearchTask Activity events, in-app assignment notification feed, cursor pagination, D-11 actor retention. No P4-T06, reviewer, Knowledge Graph or Phase 5 work.

Related: `P4-ARCHITECTURE-ASSESSMENT.md`, `P4-IMPLEMENTATION-PLAN.md`, `P4-T01`–`P4-T04` reports.

---

## 1. Implemented functionality

- Distinct `RESEARCH_TASK_*` Activity events for human task operations.
- Transactional emission for task create/update/status/archive, assignment/reassignment/unassignment, dependency add/remove, deliverable submit/withdraw.
- Assignment notification through the existing in-app Activity Feed.
- Assignment closure event when a member is removed.
- D-11 actor retention: immutable `actorNameSnapshot`; actor FK becomes `SET NULL`.
- Cursor-paginated, Workspace-scoped Activity Feed with stable ordering.
- Recent task activity panel on `/tasks` with localized descriptions and loading/empty/error states.
- Sanitized, allowlisted metadata with no task titles, descriptions, deliverable text, annotation quotes, paths, URLs or credentials.

No external email/push provider was added; the approved specification keeps that out of scope.

---

## 2. Event taxonomy

| Event | Emitted by | Metadata allowlist |
|---|---|---|
| `RESEARCH_TASK_CREATED` | task create | `status` |
| `RESEARCH_TASK_UPDATED` | task detail update | `fields` |
| `RESEARCH_TASK_STATUS_CHANGED` | transition | `fromStatus`, `toStatus` |
| `RESEARCH_TASK_ASSIGNED` | assign/reassign | `assigneeId`, `previousAssigneeId?`, `reassigned` |
| `RESEARCH_TASK_UNASSIGNED` | unassign/member removal | `assigneeId`, `reason` |
| `RESEARCH_TASK_ARCHIVED` | archive | `reason` |
| `RESEARCH_TASK_DEPENDENCY_ADDED` | dependency add | `dependencyId`, `dependsOnTaskId` |
| `RESEARCH_TASK_DEPENDENCY_REMOVED` | dependency remove | `dependencyId`, `dependsOnTaskId` |
| `RESEARCH_TASK_DELIVERABLE_SUBMITTED` | deliverable submit | `deliverableId`, `kind`, anchor ids |
| `RESEARCH_TASK_DELIVERABLE_WITHDRAWN` | deliverable withdraw | `deliverableId`, `kind`, `reason` |

All use `resourceType = "research_task"` and `resourceId = taskId`.

### Separation from BackgroundTask

The machine vocabulary remains `TASK_CREATED`, `TASK_COMPLETED`, `TASK_FAILED`, `TASK_CANCELLED` with `resourceType` values such as `task`/`background_task`. No machine event was renamed, reused or overloaded. Tests assert that `RESEARCH_TASK_*` events are distinct and that a machine `TASK_CREATED` row remains separately filterable.

---

## 3. Database and migration

### Schema

- `ActivityType` gains the ten `RESEARCH_TASK_*` values (`packages/db/prisma/schema.prisma:141-184`).
- `Activity.actorId` is nullable; `Activity.actor` uses `ON DELETE SET NULL`.
- `Activity.actorNameSnapshot String?` retains attribution.
- `Activity` indexes unchanged; cursor ordering uses `(createdAt desc, id desc)`.

### Migration

`packages/db/prisma/migrations/20261129160000_p4t05_task_activity/migration.sql`:

- Adds all ten enum values.
- Adds `actorNameSnapshot`.
- Backfills existing rows from `User.name` with `Former member` fallback (never email).
- Alters `actorId` nullable and replaces the actor FK with `ON DELETE SET NULL`.

No task, assignment, dependency or deliverable semantics changed.

---

## 4. Transactional and duplicate-event guarantees

| Operation | Transaction behavior |
|---|---|
| Create task | Task + `RESEARCH_TASK_CREATED` in one `$transaction`. |
| Update task | Conditional update + event in one transaction; no event if update count ≠ 1. |
| Transition | Conditional status update + event in one transaction; no event on invalid/racing transition. |
| Archive | Conditional archive + event; already-archived no-op emits nothing. |
| Assign/reassign | Membership validation, close old assignment, create new, emit assignment event in one transaction. Identical repeat assignment emits nothing. |
| Unassign | Close active row + event; already unassigned emits nothing. |
| Dependency add/remove | Edge mutation + event in the advisory-lock transaction. Duplicate/cycle failure emits nothing. |
| Deliverable submit/withdraw | Deliverable mutation + event in the same transaction; repeated withdrawal emits nothing. |
| Member removal | Membership deletion (and DB assignment closure trigger) + `RESEARCH_TASK_UNASSIGNED` events in the same transaction. |
| Failed/rolled-back mutation | No event row, because the event insert shares the transaction. |

Assignment notifications are transactionally coupled to the assignment operation and cannot appear for a failed request.

---

## 5. Assignment notification behavior

The approved specification says “optionally notify an assignee” and explicitly keeps email/push out of scope. The implemented notification surface is the existing in-app Activity Feed:

- `RESEARCH_TASK_ASSIGNED` is created for every successful new assignment/reassignment.
- The assignee sees the event in the `/tasks` activity panel; the UI shows “assigned you a task” when `metadata.assigneeId` equals the current user.
- `RESEARCH_TASK_UNASSIGNED` is created for manual unassignment and membership removal (`reason="member_removed"`).
- Identical assignment repeats do not create duplicate notifications.
- No external delivery mechanism was invented; Feishu remains scoped to the existing daily-digest flow.
- The feed is Workspace-member scoped; departed members cannot access it.

**Limitation:** there is no per-user notification inbox/read state. The Activity Feed is the approved lightweight delivery channel.

---

## 6. Activity Feed API/UI

### API

Existing `GET /api/activities` was extended, not duplicated:

- New `RESEARCH_TASK_*` values accepted by the type filter.
- `resourceType=research_task` selects the human task feed.
- Cursor pagination over `(createdAt, id)` with `nextCursor`.
- Stable descending order, bounded limit (max 200).
- Workspace-scoped via the existing authenticated context.
- Invalid/tampered cursors return 400.

### UI

`apps/web/components/research-task-activity.tsx`:

- Recent task activity panel on `/tasks`.
- Localized event descriptions.
- Actor name snapshot with `Former member` fallback.
- Loading, empty, error/retry and load-more states.
- No title/description/deliverable text displayed because metadata intentionally excludes it.
- Assignment-to-current-user wording.

`/tasks` now renders the activity panel above `ResearchTaskPanel`.

---

## 7. Tests and exact results

### Added/updated coverage

| Layer | File | Coverage |
|---|---|---|
| Activity taxonomy/metadata | `apps/web/lib/research-task-activity.test.ts` (3) | 10 `RESEARCH_TASK_*` types, no machine overlap, content/secret stripping, actor snapshot. |
| Activity pagination | `apps/web/lib/background/activities.test.ts` | bounded page + canonical cursor + order. |
| Activities API | `apps/web/app/api/activities/route.test.ts` | existing filters, new pagination, invalid cursor, new types. |
| Workspace removal | `apps/web/lib/workspace-management.test.ts` | assignment closure emits `RESEARCH_TASK_UNASSIGNED` with actor snapshot. |
| Real PostgreSQL | `apps/web/lib/research-task-activity.db.test.ts` (7) | created/updated/status/archive, assignment/reassignment/no-op/unassign, dependency/deliverable events, failed mutation no event, member removal, actor deletion retention, Workspace isolation, pagination, machine event separation. |
| Localization | `apps/web/app/messages.test.ts` | every activity type has en/zh labels. |
| E2E | `apps/web/tests/research-tasks.spec.ts` (3) | dependency, deliverable, assignment + in-app notification feed. |

### Exact final results

```bash
DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
DIRECT_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
P3_T06_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t05_test \
P4_T01_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t05_test \
P4_T02_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t05_test \
P4_T03_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t05_test \
P4_T04_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t05_test \
P4_T05_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t05_test \
pnpm -r test
```

| Check | Result |
|---|---|
| `packages/core` | **12 files, 89 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 tests skipped** |
| `apps/web` | **96 files, 941 passed; 2 files / 17 tests skipped** |
| **Full suite** | **1069 passed, 104 skipped, 0 failed** |
| `pnpm -r lint` | **4 packages, 0 errors** |
| Production build | **compiled successfully** |
| `prisma migrate status` | **42 migrations, database up to date** |
| `prisma migrate diff` | **empty migration** |
| `git diff --check` | **clean** |
| Playwright research-task specs | **3 passed, 0 failed, 0 skipped** |

Skipped tests were **not** counted as passed. The 87 skipped `packages/db` tests and 17 skipped `apps/web` tests are gated by separate database/environment variables. The full Playwright suite was not run; only `tests/research-tasks.spec.ts` ran.

---

## 8. Security and Workspace-isolation assessment

| Check | Result |
|---|---|
| Workspace scope | PASS — Activity reads use the route/session Workspace; no cross-Workspace rows. |
| Actor attribution | PASS — immutable `actorNameSnapshot`; actor deletion sets FK null but keeps history. |
| D-11 retention | PASS — actor deletion test proves event survives with snapshot. |
| Metadata sanitization | PASS — allowlist rejects titles, descriptions, text, quotes, paths, URLs and credentials. |
| Failed mutation | PASS — no event on duplicate/cycle/invalid transition. |
| Duplicate events | PASS — idempotent assignment/withdrawal no-ops and unique dependency failures emit nothing. |
| Departed member access | PASS — membership resolver denies access; activity rows remain historical. |
| Machine/human separation | PASS — `TASK_*` and `RESEARCH_TASK_*` remain separate and separately filterable. |
| Notification authorization | PASS — only in-app Workspace feed; no external recipient or email address handling. |
| BackgroundTask | PASS — no worker/queue/state changes. |

---

## 9. Known limitations

1. **No external email/push notifications.** The approved spec keeps them out of scope; the in-app Activity Feed is the notification surface.
2. **No per-user notification inbox/read state.** Activity is workspace-visible, not a personalized read/unread store.
3. **Disabled-membership closure** is enforced by the existing DB trigger, but there is no application route that disables a membership, so no `RESEARCH_TASK_UNASSIGNED` event is emitted for a direct DB status change. Member removal/leave is covered.
4. **Activity metadata intentionally excludes task titles/content.** Feed descriptions are event-level, not a task-title timeline; metadata privacy takes precedence.
5. **Feed retention** remains the existing operational Activity policy; no new cleanup job was added.
6. **Full Playwright suite not run.** Only the three research-task specs ran; known P3 T07-4 fixture failures remain out of scope.
7. **P3 T06-1/T07-3/T07-4 remain open** and documented.
8. **P3 annotation/comment actor snapshots remain a P3-T08 dependency.** P4-T05 only adds the Activity actor snapshot required for its feed.

---

## 10. Changed files (P4-T05 delta)

```text
packages/db/prisma/schema.prisma
packages/db/prisma/migrations/20261129160000_p4t05_task_activity/
apps/web/lib/background/activities.ts
apps/web/lib/background/activities.test.ts
apps/web/lib/research-task-activity.ts
apps/web/lib/research-task-activity.test.ts
apps/web/lib/research-task-activity.db.test.ts
apps/web/lib/research-tasks.ts
apps/web/lib/research-tasks.db.test.ts
apps/web/lib/research-task-dependencies.db.test.ts
apps/web/lib/research-task-deliverables.db.test.ts
apps/web/lib/workspace-management.ts
apps/web/lib/workspace-management.test.ts
apps/web/app/api/activities/route.ts
apps/web/app/api/activities/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/archive/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/assignment/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/archive/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/assignment/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]/route.test.ts
apps/web/components/research-task-activity.tsx
apps/web/app/(dashboard)/tasks/page.tsx
apps/web/tests/research-tasks.spec.ts
apps/web/app/messages.test.ts
apps/web/messages/en.json
apps/web/messages/zh.json
docs/architecture/DATA_MODEL.md
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
docs/architecture/P4-IMPLEMENTATION-PLAN.md
docs/architecture/P4-T04-IMPLEMENTATION-REPORT.md
docs/architecture/P4-T05-IMPLEMENTATION-REPORT.md
```

All prior P3-T07-2 and P4-T01–T04 work remains present and uncommitted.

---

## 11. Remaining Phase 4 tasks

- **P4-T06** — task review (still decision-gated by D-05b).
- **P4-T07** — departure/attribution hardening for task children.
- **P4-T08** — board/progress rollups.
- **P4-T09** — P4 closure.

**Recommended next task:** **P4-T07** — departure/attribution hardening. It is independently deliverable, does not require the D-05b reviewer decision, and completes the D-11 story already started by T05 actor snapshots. P4-T08 remains available after T07.

P4-T06, P4-T07 and P4-T08 were **not** started in this execution.
