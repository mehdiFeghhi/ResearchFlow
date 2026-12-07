# WF-3A — Workspace Task Manager Implementation and Verification Report

**Document type:** Implementation, verification, and self-audit report
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / baseline HEAD:** `feat/t3-3-chunk-persistence` / `b6c3ad06107d47feed379390a6061900489ea99d`
**Scope report:** `docs/architecture/WF-3A-SCOPE-AND-READINESS-REPORT.md`
**Commit / push:** Recorded after the protected push in the final execution summary.

---

## 1. Original problem and selected scope

The Journey foundation and WF-2.1 bounded-read hardening are accepted. The
active Workstation plan names Task Management over canonical `ResearchTask` as
the next product-value phase, table-first, with the task-project association
isolated until `UQ-04` is decided.

The existing task domain already had complete persistence and APIs, but its
surface was a session-default `/tasks` board/list with inline detail. It had:

- no Workspace-authoritative Task destination;
- no table-first management surface;
- no focused task detail surface or stable selection URL;
- no task-scoped activity endpoint;
- no task search;
- no UI exposure of the existing task discussion capability;
- Journey task links pointing at the generic `/tasks` route.

WF-3A implements the approved Task Manager interface over the existing canonical
aggregate. It does **not** introduce a second task model, a project model, a
task-project association, a new role, multi-assignee behavior, or a reviewer
workflow.

## 2. Architecture and design decisions

| ID | Decision |
|---|---|
| `WF3A-01` | Added `/w/[workspaceId]/work/tasks`; the legacy `/tasks` route remains as a session-default fallback. |
| `WF3A-02` | Task selection is `?task=<id>` inside the management surface, not a new canonical detail route. `PD-05` keeps task detail routes `PROPOSED`. |
| `WF3A-03` | The existing client `ResearchTaskPanel` remains the interactive list engine; the route adds a server-rendered detail surface beside it. |
| `WF3A-04` | Added bounded `q` search over title/description to the list and progress predicates. Search is applied inside `AND` so the keyset cursor `OR` cannot overwrite it. |
| `WF3A-05` | Added a Workspace-scoped task activity endpoint; the session-default global activity endpoint is not used by the new page. |
| `WF3A-06` | Detail actions reuse the existing canonical routes and pure permission predicates. |
| `WF3A-07` | Task discussions reuse `DiscussionThread` with a `TASK` anchor. |
| `WF3A-08` | A namespaced same-tab event keeps the list/progress and detail inspector consistent after a mutation. |
| `WF3A-09` | No schema or migration change. |

The table view is the Workspace default. List and board remain available. The
detail inspector composes overview, status/assignment/edit, dependencies,
deliverables, discussion, and activity.

## 3. Files and subsystems changed

### 3.1 New application files

| Path | Purpose |
|---|---|
| `apps/web/app/w/[workspaceId]/work/tasks/page.tsx` | Workspace-authoritative Task page and selected-task server load. |
| `apps/web/app/w/[workspaceId]/work/tasks/loading.tsx` | Route loading skeleton. |
| `apps/web/app/w/[workspaceId]/work/tasks/error.tsx` | Localized route error boundary. |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/activity/route.ts` | Workspace-scoped task activity endpoint. |
| `apps/web/components/task-detail.tsx` | Server-rendered detail composition. |
| `apps/web/components/task-detail-actions.tsx` | Permission-aware status, assignment, edit, and archive controls. |
| `apps/web/components/task-dependency-editor.tsx` | Task detail dependency lists, server-search picker, add/remove. |
| `apps/web/components/task-deliverable-controls.tsx` | Deliverable submission wrapper and withdraw control. |
| `apps/web/lib/research-task-anchors.ts` | Shared bounded, visibility-filtered anchor and member loaders. |
| `apps/web/lib/research-task-events.ts` | Same-tab task-change event contract. |
| `apps/web/tests/task-manager.spec.ts` | Playwright acceptance suite. |
| `docs/architecture/WF-3A-SCOPE-AND-READINESS-REPORT.md` | Scope and readiness. |
| `docs/architecture/WF-3A-TASK-MANAGER-IMPLEMENTATION-REPORT.md` | This report. |

### 3.2 Modified application files

| Path | Change |
|---|---|
| `apps/web/lib/research-tasks.ts` | `q` filter, list/progress search parity, task activity service and DTOs. |
| `apps/web/lib/research-task-ui.ts` | `q`, table view, work-state parser, selection URL builder. |
| `apps/web/components/research-task-panel.tsx` | Table view, search, task links, selected-row treatment, change events. |
| `apps/web/components/research-task-activity.tsx` | Optional Workspace/task scope and change-event refresh. |
| `apps/web/components/app-shell.tsx` | Workspace-authoritative Task navigation destination. |
| `apps/web/lib/journey.ts` | Journey task target opens the selected Workspace task. |
| `apps/web/app/(dashboard)/tasks/page.tsx` | Uses the shared anchor loader; legacy behavior preserved. |
| `apps/web/messages/en.json` | English Task Manager, detail, search, and activity copy. |
| `apps/web/messages/zh.json` | Simplified Chinese equivalents. |

### 3.3 Tests modified

| Path | Change |
|---|---|
| `apps/web/lib/research-tasks.test.ts` | `q` parsing and bounds. |
| `apps/web/lib/research-tasks.db.test.ts` | Real-PostgreSQL search parity and task activity tenancy/cursor/order. |
| `apps/web/lib/research-task-ui.test.ts` | Table state, selection URL, search query parity. |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/activity/route.test.ts` | Activity route contract, validation, 404, workspace error. |

## 4. Database and migration changes

**None.** The implementation uses existing `ResearchTask`, `TaskAssignment`,
`TaskDependency`, `TaskDeliverable`, `Discussion`, and `Activity` tables.

Verification:

```text
prisma validate: The schema at prisma/schema.prisma is valid
prisma migrate status (fresh wf3a_verify_test): 60 migrations found, up to date
prisma migrate diff (fresh DB -> schema): -- This is an empty migration.
```

No schema, migration, seed, or index file was added or modified.

## 5. Security and authorization guarantees

| Guarantee | Implementation |
|---|---|
| Route Workspace is authoritative | `/w/[workspaceId]/work/tasks` calls `getWorkspaceContext({ routeWorkspaceId, allowSessionDefault: false })`; non-members are redirected. |
| API membership is re-resolved | The activity route uses `resolveApiWorkspace`. |
| Task reads are Workspace-scoped | `getResearchTask` and `listResearchTasks` always filter by `workspaceId`. |
| Foreign task id is not found | The detail load catches `TASK_NOT_FOUND` and renders the same unavailable state as a missing id. Playwright verifies a foreign Workspace task id. |
| Activity is Workspace-scoped | `listResearchTaskActivity` re-verifies the task in the Workspace before reading `Activity` rows. |
| Writes use existing predicates | Edit/archive/dependency/changes use `canEditResearchTask`, `canTransitionResearchTaskAsActor`, `canManageTaskDependencies`, and existing routes. |
| Assignment authority | `canAssignTasks` remains OWNER/ADMIN-only; plain members see no assignee picker. |
| Deliverable authority | `canSubmitTaskDeliverable` and `canWithdrawTaskDeliverable` are unchanged; anchors remain visibility-filtered. |
| D-02 | No new personal-content surface was added; task discussions are Workspace-anchored. |
| Archived task | Readable; edit/transition/archive/dependency/deliverable/discussion-write controls are hidden and server routes still reject writes. |
| Archived Workspace | The detail controls are read-only; canonical write routes still reject at context resolution. |
| No content in activity | The existing allowlisted task activity metadata is reused; no title, description, deliverable text, discussion body, file path, or credential is added. |

No canonical authorization predicate was weakened.

## 6. Test coverage and exact results

All commands were run from `/home/mehd/Researcher_Lab/paper-viewer`.
Disposable PostgreSQL databases were used for database and browser tests; the
development database was not reset, migrated, or mutated by this work.

| Check | Command | Result |
|---|---|---|
| Core unit | `pnpm --filter @paper-viewer/core test` | 17 files, 156 passed |
| DB unit/static | `pnpm --filter @paper-viewer/db test` | 14 files, 90 passed / 178 skipped |
| Web unit | `pnpm --filter @paper-viewer/web test` | 139 files, 1162 passed / 258 skipped |
| Type checking | `pnpm -r lint` | core, storage, db, web passed |
| Prisma | validate / migrate status / migrate diff | valid / 60 up to date / empty |
| Production build | `pnpm --filter @paper-viewer/web build` | succeeded; `/w/[workspaceId]/work/tasks` present |
| Task DB / Journey DB / Discussion DB / Journey route | `vitest run lib/research-tasks.db.test.ts lib/journey.db.test.ts lib/discussions.db.test.ts 'app/api/w/[workspaceId]/journey/route.test.ts'` | 56 passed (12 + 24 + 7 + 13) |
| Playwright WF-3A | `playwright test tests/task-manager.spec.ts` | 6 passed |
| Playwright existing tasks | `playwright test tests/research-tasks.spec.ts tests/research-task-board.spec.ts` | 8 passed |
| Playwright Journey | `playwright test tests/journey.spec.ts` | 4 passed |
| Whitespace | `git diff --check` | clean |

### 6.1 New test coverage

- Task search is applied identically to list and progress counts, including
  title and description matches, archived exclusion/inclusion, and cross-tenant
  isolation.
- Task activity is bounded, ordered, cursor-paginated, Workspace-scoped, rejects
  a foreign task, and rejects a malformed cursor.
- Activity route validation covers missing/invalid `cursor`, `limit` bounds,
  service defaults, 404 mapping, and workspace-resolution failure.
- URL helpers cover `q`, table view, task selection, cursor, and invalid values.
- Playwright covers table rendering, search, clear, selection deep link,
  status transition, assignment, edit, discussion, activity labels, archived
  read-only display, plain-member controls, foreign task/Workspace denial, and
  390 px page-level overflow.

## 7. Performance and boundedness

- The list remains cursor-paginated at the existing 50/100 page contract; the
  new page uses the same bounded list API.
- Search adds an `ILIKE`/`contains` predicate over title and description. There
  is no ranked full-text or trigram index; this is a small-team management
  surface, not a global search replacement.
- Activity is limited to 20 per request (max 100) and cursor-paginated.
- Deliverable anchors and member options remain bounded (200/500 anchors and
  active members respectively).
- No new unbounded query, join explosion, or unbounded response was introduced.

No formal benchmark was run for the new search predicate. A very large
Workspace could require a `pg_trgm`/FTS index; that is recorded as a limitation,
not claimed as solved.

## 8. Known limitations and deferred work

1. **No separate canonical task detail route.** `?task=<id>` is a stable
   selection inside `/w/[ws]/work/tasks`; `PD-05` leaves detail routes
   `PROPOSED`.
2. **No Project Manager and no task-project association.** `UQ-04`, `UQ-05`,
   and `UQ-06` remain open; the Project Manager is a separate approved surface
   and was not implemented here.
3. **Search is substring-based**, not ranked; no dedicated FTS/trigram index.
4. **No user-selected sort order.** The existing `createdAt desc` keyset order
   is preserved. Table columns are display-only.
5. **Table grouping is not a persisted view.** Board groups by status; the table
   uses filters and status columns. Saved views are not implemented.
6. **Cross-panel refresh is same-tab only.** A namespaced custom event plus
   `router.refresh()` keeps the page consistent; other browser tabs are not
   synchronized.
7. **Dependency selection links drop the current filter state** when jumping to
   a dependency task; the selected task itself is stable.
8. **No bulk actions, time tracking, knowledge graph, or AI.** These are outside
   the approved slice.
9. **The L1b Task Manager principal is not implemented and is not implied by
   the UI.** The surface is the approved management interface, not
   `TASK_PARTICIPANTS` access.
10. **Archived Workspace E2E** is covered by existing context/authorization
    tests and the shared write guards, not by a new browser scenario in this
    suite.

## 9. Remaining risks

| Risk | Assessment |
|---|---|
| Substring search cost at scale | Medium at very large task counts; bounded list but unindexed `ILIKE`. |
| Event-driven refresh duplicating list queries after a mutation | Low; bounded and re-requested with the active filters. |
| Stale detail during network failure | Low/medium; actions surface an error and do not optimistically rewrite data. |
| Route placement vs `UQ-05` IA | Implementation uses the Workstation route tree; IA naming/placement remains a product decision. |
| Task detail route expectation | Deliberately deferred to respect the `PD-05` boundary; selection remains deep-linkable. |
| Task activity cursor reuse across tasks | Low; cursors are position tokens and every page is re-authorized, matching the existing activity contract. |

## 10. Independent acceptance test plan

An independent auditor should not rely on this report.

1. **Repository state:** confirm branch/HEAD, no schema/migration diff, and that
   no unrelated user work was modified.
2. **Disposable database:** create a database whose name contains `test`, apply
   all migrations, and seed two users in one Workspace plus a third user in a
   second Workspace with a task.
3. **Authorization:** sign in as the first Workspace member; open
   `/w/<workspaceId>/work/tasks`. Confirm the table renders. Open
   `?task=<foreign-task-id>` and confirm the unavailable state. Sign in as the
   second-Workspace user and confirm `/no-access`.
4. **Search/filter/pagination:** search by a title and a description, verify the
   row set and the progress totals; clear search; switch table/list/board; load
   more.
5. **Selection and detail:** select a task; verify the URL contains `task=`;
   verify overview, status/priority/due, assignee, dependencies, deliverables,
   discussion, and activity.
6. **Mutations:** as creator/OWNER, transition status, assign an active member,
   edit title/description/priority/due, add/remove a dependency, submit/withdraw
   a deliverable, post a discussion message, and confirm the activity feed and
   database state.
7. **Permissions:** as a plain member, confirm no edit/assign/archive controls;
   as the assignee, confirm transition is allowed.
8. **Archived behavior:** open an archived task and confirm history is readable
   while write controls are absent and API writes are rejected.
9. **API probes:** call
   `/api/w/<ws>/research-tasks/<taskId>/activity` with valid, invalid, and
   foreign ids; confirm bounded ordering, `400` for malformed input, and `404`
   for a foreign task.
10. **Regression:** run core, db, web, Journey DB/route, discussion DB, lint,
    Prisma validation/migration parity, production build, and Playwright.
11. **Visual:** verify 390 px page-level horizontal overflow is absent and the
    table scrolls inside its own container.

Expected test data must be isolated and cleaned up. Do not run destructive tests
against the development database.

---

*End of implementation report.*
