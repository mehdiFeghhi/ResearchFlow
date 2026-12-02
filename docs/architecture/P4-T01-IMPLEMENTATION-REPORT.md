# P4-T01 — ResearchTask Core Foundation: Implementation Report

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
> **Later status (P4-T02):** single-assignee assignment is now implemented in `P4-T02-IMPLEMENTATION-REPORT.md`; limitation 1 below (“No assignment yet”) was true for T01 only.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** The first approved Phase 4 task only: the human `ResearchTask` aggregate root, pure lifecycle rules, Workspace-scoped CRUD/transition/archive APIs, and a minimal localized task surface. No assignment, dependency, deliverable, review, reviewer, multi-assignee or cross-workspace feature.

Related: `P4-ARCHITECTURE-ASSESSMENT.md`, `P4-IMPLEMENTATION-PLAN.md`, `P3-T07-2-FIX-REPORT.md`.

---

## 1. Objective delivered

A Workspace member can now:

1. open a dedicated `/tasks` surface;
2. create a human task with title, optional description, priority and optional due date;
3. list tasks with status/priority/archived filters and cursor pagination;
4. edit task details if they are the creator or OWNER/ADMIN;
5. move a task through the approved human lifecycle;
6. soft-archive a task without deleting history.

No machine `BackgroundTask` row, enum, handler, claim or worker transition is touched.

---

## 2. Architecture boundary verification

| Check | Evidence |
|---|---|
| Separate table | `ResearchTask` at `packages/db/prisma/schema.prisma:818-840`; `BackgroundTask` remains at `:771-800`. |
| Separate enums | `ResearchTaskStatus`/`ResearchTaskPriority` at `schema.prisma:111-126`; machine `TaskStatus` at `:98-105` unchanged. |
| Separate service | `apps/web/lib/research-tasks.ts` has no `lib/background` import and no `BackgroundTask` query. |
| Separate routes | `/api/w/[workspaceId]/research-tasks*`; machine queue remains `/api/tasks*`. |
| No worker changes | No file under `apps/web/lib/background/**` or `apps/web/scripts/task-worker.ts` was modified. |
| No Activity/Audit emission | T01 emits neither, so no machine `TASK_*` event is reused. Activity integration is P4-T05. |

---

## 3. Database changes

### 3.1 Enum and model

- `ResearchTaskStatus`: `TODO|IN_PROGRESS|BLOCKED|DONE|CANCELLED` (`schema.prisma:111-118`).
- `ResearchTaskPriority`: `LOW|MEDIUM|HIGH|URGENT` (`schema.prisma:120-126`).
- `ResearchTask` (`schema.prisma:818-840`):
  - `workspaceId` FK to `Workspace` `ON DELETE CASCADE`;
  - nullable `createdById` FK to `User` `ON DELETE SET NULL`;
  - immutable `createdByNameSnapshot`;
  - `title`, `description`, `status`, `priority`, `dueAt`, `completedAt`, `archivedAt`, timestamps;
  - `@@unique([workspaceId, id])` composite anchor for future P4 children;
  - indexes for `(workspaceId,status,dueAt)`, `(workspaceId,priority)`, `(workspaceId,archivedAt)`, `(workspaceId,createdAt)`.

### 3.2 Migration

`packages/db/prisma/migrations/20261129120000_p4t01_research_tasks/migration.sql` (73 lines, additive only):

- creates both enums and the table;
- `ResearchTask_title_not_blank` CHECK (`:45-46`);
- `ResearchTask_completed_at_matches_status` CHECK (`:51-52`);
- unique/composite index (`:55`);
- status/priority/archive/created indexes (`:58-67`);
- Workspace cascade FK (`:70`);
- User `SET NULL` FK (`:73`).

No existing table, column, row, enum or constraint is altered.

---

## 4. Domain and API implementation

### 4.1 Pure lifecycle

`packages/core/src/research-tasks.ts` (98 lines):

- status/priority vocabularies (`:17-31`);
- transition table (`:35-43`);
- `isTerminalResearchTaskStatus`, `canTransitionResearchTask`, `researchTaskTransitionsFrom` (`:45-61`);
- authorization predicates (`:68-97`):
  - read/create: any active member;
  - edit/transition/archive: creator or OWNER/ADMIN.

D-05b is respected: no `IN_REVIEW`, reviewer or multi-assignee predicate exists.

### 4.2 Workspace-scoped service

`apps/web/lib/research-tasks.ts` (390 lines):

| Function | Lines | Notes |
|---|---|---|
| DTO serializer | `84-102` | Always returns the creator snapshot, never current email/name mutation. |
| Cursor encode/decode | `112-128` | Canonical base64url JSON; tampering rejected with 400. |
| Query parser | `138-181` | `status`, `priority`, `includeArchived`, `cursor`, `limit` (default 50, max 100). |
| `listResearchTasks` | `183-215` | `workspaceId` in every query; keyset `(createdAt desc, id desc)`. |
| `getResearchTask` | `217-237` | Excludes archived unless requested; cross-tenant id is 404. |
| `findResearchTaskForWrite` | `240-247` | Tenant-scoped raw row for the route's authorization check. |
| `createResearchTask` | `258-279` | Trims title; writes creator id + snapshot. |
| `updateResearchTask` | `290-323` | Conditional `updateMany` on `(id,workspaceId,archivedAt=null)`. |
| `transitionResearchTask` | `325-357` | Pure transition check + conditional `updateMany` on current status; `409` on a lost race. |
| `archiveResearchTask` | `360-382` | Soft archive; idempotent for an already archived row; no hard delete. |
| Error mapping | `385-390` | Stable `{ error, code }` response. |

### 4.3 Routes

| File | Lines | Handlers |
|---|---|---|
| `apps/web/app/api/w/[workspaceId]/research-tasks/route.ts` | 75 | `GET` list (`:26`), `POST` create (`:45`). |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/route.ts` | 88 | `GET` detail (`:26`), `PATCH` details (`:45`). |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.ts` | 62 | `POST` status transition (`:23`). |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/archive/route.ts` | 50 | `POST` soft archive (`:19`). |

Every handler:

1. resolves the route Workspace with `resolveApiWorkspace` (writable for mutations);
2. applies the core role/creator predicate;
3. validates with Zod `safeParse` (`.strict()` bodies; unknown fields rejected);
4. scopes every query by the resolved Workspace id;
5. returns the shared `{ error, code }` shape.

There is deliberately **no** `DELETE` handler. A hard delete would destroy task history and has no approved policy.

---

## 5. UI and localization

- Server page: `apps/web/app/(dashboard)/tasks/page.tsx:7-23` resolves context and passes only the authoritative `workspaceId`, `currentUserId`, `role`, `workspaceActive`.
- Client panel: `apps/web/components/research-task-panel.tsx:28-395`:
  - create form with title/description/priority/due date;
  - status/priority/archived filters;
  - cursor "load more";
  - status actions derived from the pure transition table;
  - archive action only when the same creator/OWNER/ADMIN predicate allows it;
  - loading, empty, error, retry and action-error states.
- Navigation: `apps/web/components/app-shell.tsx:30` adds `/tasks`.
- Copy: `apps/web/messages/en.json` and `apps/web/messages/zh.json` add `researchTasks`, `researchTaskStatus`, `researchTaskPriority` and `researchTaskAction`; parity/placeholder tests cover them.

The UI is not the authorization boundary. A manipulated client cannot create, edit, transition or archive outside the server predicates.

---

## 6. Tests and verification

### 6.1 Tests added

| Area | File | Tests |
|---|---|---|
| Core state machine + authorization | `packages/core/tests/research-tasks.test.ts` | 5 |
| List/create route | `apps/web/app/api/w/[workspaceId]/research-tasks/route.test.ts` | 7 |
| Detail/edit route | `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/route.test.ts` | 6 |
| Transition route | `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.test.ts` | 5 |
| Archive route | `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/archive/route.test.ts` | 4 |
| Client helpers | `apps/web/lib/research-task-ui.test.ts` | 4 |
| Panel rendering/archived-workspace gate | `apps/web/components/research-task-ui.test.tsx` | 2 |
| Real PostgreSQL | `apps/web/lib/research-tasks.db.test.ts` | 5 |
| Localization enum coverage | `apps/web/app/messages.test.ts` | 1 new case |

The real-PostgreSQL suite verifies:

- tenant filtering and cross-Workspace invisibility;
- blank-title and completion-consistency CHECKs;
- conditional transition and cross-tenant write refusal;
- creator deletion → task retained with snapshot;
- service cursor paging, status transition, archive and unarchive visibility.

### 6.2 Exact final results

All disposable databases were created for this session. The full run used:

```bash
DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
DIRECT_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
P3_T06_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t01_test \
P4_T01_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t01_test \
pnpm -r test
```

| Package / check | Result |
|---|---|
| `packages/core` | **12 files, 85 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed, 7 files (87 tests) skipped** |
| `apps/web` | **87 files, 880 passed, 2 files (17 tests) skipped** |
| **Full suite** | **1004 passed, 104 skipped, 0 failed** |
| `pnpm -r lint` (TypeScript) | **4 packages, 0 errors** |
| `pnpm --filter @paper-viewer/web build` | **compiled successfully** |
| `prisma migrate status` | **38 migrations, database up to date** |
| `prisma migrate diff` (migrations → schema) | **empty migration** |
| `git diff --check` | **clean** |

Skipped tests were **not** counted as passed. The 87 skipped `packages/db` tests and 17 skipped `apps/web` tests are gated by separate database/environment variables that were not all configured for this run. No test was weakened, deleted or skipped to make this task pass.

### 6.3 Targeted commands also run

```bash
pnpm --filter @paper-viewer/core test
pnpm --filter @paper-viewer/web exec vitest run \
  lib/contribution-ui.test.ts components/contribution-ui.test.tsx app/messages.test.ts
pnpm --filter @paper-viewer/web exec vitest run 'app/api/w/[workspaceId]/research-tasks'
pnpm --filter @paper-viewer/web exec vitest run lib/research-tasks.db.test.ts
```

---

## 7. Security and regression review

| Check | Result |
|---|---|
| Workspace authorization | Route id is authoritative; body/query `workspaceId` is rejected by strict schemas and never used for context. Non-member `404`. |
| Active membership | Resolver re-reads membership/status on every call (`workspace-context.ts`). |
| Archived Workspace | Reads allowed; mutations rejected by writable context. |
| Cross-tenant reads/writes | `workspaceId` in every service query; DB test proves a cross-Workspace update affects 0 rows. |
| Creator/role predicate | Pure predicate used by all write routes; member editing another's task gets 403. |
| Validation | Zod `safeParse`, `.strict()` bodies; unknown fields rejected; cursor canonicalization rejects tampering. |
| Injection/raw SQL | Prisma parameterized queries only. |
| Personal content | No `PERSONAL` task field; no annotation/comment access added. |
| BackgroundTask regression | No background file, enum, table or query changed. |
| Existing P1/P2/P3 behavior | Full suite green; T07-2 targeted tests green; no schema alteration to existing tables. |

---

## 8. Remaining limitations and next work

1. **No assignment yet.** Every task is unassigned; "my tasks" and assignee transitions are P4-T02. Multi-assignee remains deferred by D-05b.
2. **No dependencies/deliverables/reviews.** Planned T03/T04/T06; T06 is decision-gated.
3. **No Activity/notification emission.** Planned T05. T01 avoids reusing machine `TASK_*` events.
4. **No board/rollups.** The current UI is a filtered list; T08 adds the board and progress views.
5. **No hard delete.** Deliberate: archive only.
6. **D-05b clarifications** in `P4-ARCHITECTURE-ASSESSMENT.md` §10 are still required before assignment/review details.
7. **Existing P3 LOW/INFO findings remain open** (T06-1, T07-3, T07-4); T07-2 is fixed in this change set.

---

## 9. Git state and proposed changes (not executed)

Branch and remote were preserved. Nothing was staged, committed, reset, cleaned, stashed or pushed.

- Branch: `feat/llm-api-key-encryption`
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
- Origin: `https://github.com/mehdiFeghhi/ResearchFlow.git`
- Staged: **0**
- `git diff --check`: **clean**

### Proposed commit 1 — P3-T07-2 stabilization

```text
apps/web/components/contribution-panel.tsx
apps/web/lib/contribution-ui.ts
apps/web/lib/contribution-ui.test.ts
docs/architecture/P3-T07-2-FIX-REPORT.md
```

### Proposed commit 2 — P4-T01 ResearchTask foundation

```text
packages/db/prisma/schema.prisma
packages/db/prisma/migrations/20261129120000_p4t01_research_tasks/migration.sql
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
apps/web/app/api/w/[workspaceId]/research-tasks/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/archive/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/archive/route.test.ts
apps/web/app/messages.test.ts
apps/web/messages/en.json
apps/web/messages/zh.json
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
docs/architecture/P4-IMPLEMENTATION-PLAN.md
docs/architecture/P4-T01-IMPLEMENTATION-REPORT.md
```

Proposed commands (not run):

```bash
git add <commit-1 paths> && git diff --cached --check
git commit -m "fix(research): retain P3 contribution filter options during reload"

git add <commit-2 paths> && git diff --cached --check
git commit -m "feat(research): add the human ResearchTask foundation"

git push origin feat/llm-api-key-encryption
```

Explicit authorization is required before any of these commands run.
