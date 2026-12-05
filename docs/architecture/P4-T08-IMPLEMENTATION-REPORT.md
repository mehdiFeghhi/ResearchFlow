# P4-T08 — Board, Progress Rollups and Final List Ergonomics

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** P4-T08 only: board/list representation, progress rollups, overdue/due-before filters, URL query state and final task-list states. No P4-T06 reviewer workflow, TaskReview, multi-assignee, cross-Workspace task, Knowledge Graph, Phase 5 or external notification work.

Related: `P4-IMPLEMENTATION-PLAN.md` §P4-T08, `P4-ARCHITECTURE-ASSESSMENT.md` §6/§10, `DATA_MODEL.md` §10.7, P4-T01–T05 and P4-T07 reports.

---

## 1. Exact scope

The authoritative P4-T08 plan requires:

1. a board representation of the existing ResearchTask status model;
2. due/overdue indicators with end-of-day UTC semantics;
3. assignee filters that compose with the existing list filters;
4. per-member progress rollups derived from persisted task data;
5. bounded counts that match the visible task set;
6. accessible board/list controls and localized copy;
7. no new status, lifecycle state or database dependency.

Implemented in this change:

- board/list toggle, persisted in the URL (`view=board`);
- five status columns (`TODO`, `IN_PROGRESS`, `BLOCKED`, `DONE`, `CANCELLED`);
- overdue badge on list and board cards; `overdue=true` filter;
- inclusive `dueBefore` list/progress filter;
- workspace-scoped progress endpoint and per-member progress table;
- shareable URL state for view, status, priority, assignee, overdue, due-before and archived filters;
- distinct empty-Workspace vs no-result messages;
- no drag-and-drop (explicitly optional in the plan).

Out of scope and not implemented: drag-and-drop, search, creator filter, dependency-only filter, calendar integration, notifications, reviewer/multi-assignee metrics.

---

## 2. Acceptance criteria and results

| Acceptance criterion | Result |
|---|---|
| A member can see the team's task flow | **PASS** — board groups server tasks into all five status columns; default list view preserved. |
| A member can see their own assignments | **PASS** — existing `assigneeId=me` filter works in list, board and progress. |
| Counts match visible tasks | **PASS** — list and progress share `buildResearchTaskWhere`; DB test compares filtered list rows with rollup totals. |
| No unbounded query | **PASS** — rollups use three fixed aggregate queries, not per-task queries or an application-memory scan. |
| Archived tasks are not active work | **PASS** — all status/active/completed/blocked/overdue metrics exclude `archivedAt`; archived matches are reported separately. |
| No double counting from joins | **PASS** — only the single active assignment row is joined; historical rows are excluded by `removedAt`/membership predicate. |
| Existing status transitions remain authoritative | **PASS** — board buttons call the existing transition API; 422 invalid and 409 stale behavior unchanged. |
| Workspace isolation | **PASS** — routes resolve the route Workspace; DB test verifies another Workspace contributes zero rows/counts. |
| No new status/lifecycle | **PASS** — the existing five statuses are used unchanged. |
| No migration/schema change | **PASS** — no migration or index added. |
| Documentation and tests | **PASS** — this report, plan/assessment/data-model updates, unit/DB/API/E2E tests. |

---

## 3. Board behavior and interactions

- `/tasks` keeps the existing list as the default, so previous task deep links and E2E flows are unchanged.
- The board/list toggle is a labelled button group with `aria-pressed`; the view is stored as `?view=board`.
- The board renders one `<section>` per status with an `aria-labelledby` heading. On mobile the columns stack; at medium/large widths they use a 2/5-column grid.
- Each board card shows: title, priority, overdue badge, archived badge, assignee (including “former member”), due date, blocked-by and blocking titles, and only the transitions allowed from the current status.
- Status transitions use `POST .../transition` with the current status as `from`; there is no client-only status mutation.
- Failed mutations do not optimistically move cards. The previous UI state remains; an alert is shown. This is covered by a Playwright case that intercepts a failed transition and confirms the card stays in its original column and the database status is unchanged. Concurrent stale transitions keep the server’s 409 `TASK_CONFLICT` behavior.
- The existing `busyTaskId` guard prevents duplicate mutation requests.
- The status filter narrows the board to the selected column rather than silently showing an empty set of other columns.
- Archived tasks appear only when “Include archived” is selected. Progress still excludes them and reports the excluded count. In that mode board column headers use the loaded visible count instead of the archived-excluded server total.
- Loading, error (with retry), empty-Workspace and no-result states are distinct and preserve the user’s filters.

---

## 4. Progress metric definitions

All metrics are Workspace-scoped and apply the current filters: `status`, `priority`, `assigneeId` (`me`/`unassigned`/user id), `overdue`, `dueBefore`.

| Metric | Numerator/definition | Exclusions |
|---|---|---|
| `totals.tasks` | Count of matching tasks, equal to the sum of `byStatus` | Archived |
| `totals.active` | `TODO + IN_PROGRESS + BLOCKED` | `DONE`, `CANCELLED`, archived |
| `totals.completed` | `DONE` | Archived |
| `totals.blocked` | Explicit `BLOCKED` status | `DONE`, `CANCELLED`, archived |
| `totals.cancelled` | `CANCELLED` | Archived |
| `totals.overdue` | Active status, `dueAt` non-null, `dueAt < now` | `DONE`, `CANCELLED`, undated, archived |
| `totals.unassigned` | Matching tasks with no active assignment | Archived |
| `byStatus[status]` | Count per status | Archived |
| `byAssignee[]` | One row per active assignee plus an explicit unassigned bucket, with `total`, `active`, `completed`, `blocked`, `cancelled`, `overdue` | Archived |
| `archivedExcluded` | Matching archived tasks, reported separately | Never added to any active metric |

Rules:

- Assignment is attribution only; it does not imply completion.
- Deliverable existence is not completion; only `status = DONE` counts as completed.
- `BLOCKED` is the explicit human status. The system does **not** derive blocked progress from dependency edges because P4-T03 deliberately does not mutate task status when dependencies change.
- Archived tasks are never active, completed, blocked, cancelled or overdue.
- A task is not overdue at the start of its due date: the UI date input stores `23:59:59.000Z`; the boundary is tested at `23:59:58.999Z` (not overdue) and `00:00:00.000Z` the next day (overdue).
- Empty Workspaces return zero totals, zero status counts, an empty assignee list and `archivedExcluded = 0`; there is no division or zero-denominator path.

---

## 5. Query and aggregation strategy

New read-only endpoint:

`GET /api/w/[workspaceId]/research-tasks/progress`

It resolves the route Workspace with `resolveApiWorkspace`, checks active-member read permission and parses the same query contract as the list. It issues exactly three database queries per request:

1. `researchTask.groupBy({ by: ["status"], where })` for status totals;
2. `researchTask.count({ where: archived })` for the separately reported archived count;
3. one aggregate SQL query grouped by the single active assignee, returning per-bucket counters via `COUNT(*) FILTER (...)`.

The assignee join is restricted to `removedAt IS NULL AND assigneeMembershipId IS NOT NULL`. The P4-T02 partial unique index guarantees at most one such row per task, so `(workspaceId,taskId,removedAt)` cannot multiply counts. Historical assignment rows are retained but not joined.

The list and rollups share `buildResearchTaskWhere`, so filter semantics cannot drift. Filter changes reset the list cursor; “load more” only appends list pages and never changes the server totals.

No N+1 pattern exists: the response size is bounded by statuses (5) and assignees, not tasks.

---

## 6. List improvements

- Board/list toggle with URL state.
- Overdue-only checkbox and server `overdue=true` filter.
- Inclusive `dueBefore` API filter.
- Progress summary (overall + per member) with archived exclusion note.
- “Loaded N of total” count when archived rows are not included.
- Distinct empty-Workspace and no-result messages.
- Existing filters (status, priority, assignee, include archived) still compose in the same query.
- Existing deterministic order remains `(createdAt desc, id desc)`, tested with tied timestamps.
- Existing task/deliverable deep links are unchanged.
- Loading/error states keep filter selections; retry reuses them.

Not added because they are not in the approved P4-T08 plan: search, creator filter, dependency-only filter, drag-and-drop.

---

## 7. Authorization and Workspace isolation

- Both list and progress routes call `resolveApiWorkspace(workspaceId)`, which requires an active session and Workspace membership and returns 404 for non-members.
- The route Workspace id is authoritative; `?workspaceId=` spoofing is ignored.
- Every query includes `workspaceId`; the aggregate SQL starts from `t."workspaceId" = $workspaceId`.
- Archived tasks follow existing read rules: list can include them on request; progress always excludes them.
- Assignment authority remains OWNER/ADMIN (`canAssignTasks`); progress does not grant any mutation right.
- Departed members remain display attribution only (`formerMember`, snapshots); they do not regain access.
- Private annotation visibility and P3 deletion policies were not changed.
- No cross-Workspace task support was added.

DB test evidence: WS1 totals are unchanged by WS2 rows; WS2 sees only its own two tasks; an empty WS3 returns zeros.

---

## 8. Performance considerations

- Rollups perform a fixed three queries and never fetch all tasks into application memory.
- Existing indexes support the access paths:
  - `ResearchTask(workspaceId, status, dueAt)` for status/due filters;
  - `ResearchTask(workspaceId, archivedAt)` for archive exclusion;
  - `ResearchTask(workspaceId, createdAt)` for list paging;
  - `TaskAssignment(workspaceId, taskId, removedAt)` and the partial active unique index for the single-assignee join.
- No new index or schema change was necessary. `prisma migrate diff` from the migrated database to the schema is empty.
- Board rendering reuses the already-loaded cursor page; it does not issue a request per column.

---

## 9. Database migrations and indexes

None. P4-T08 is query/UI only. No applied migration was edited and no new database dependency was introduced.

Verification:

- `prisma migrate status`: **43 migrations, database up to date**.
- `prisma migrate diff --from-url <test-db> --to-schema-datamodel prisma/schema.prisma --exit-code`: **No difference detected**.

---

## 10. Tests executed and exact results

### Targeted P4-T08 tests

| Suite | Result |
|---|---|
| `packages/core/tests/research-tasks.test.ts` | **12 passed** (active-status and overdue-boundary cases added) |
| `apps/web/lib/research-tasks.test.ts` | **7 passed** (overdue/due-before query parsing, limit cap, invalid input) |
| `apps/web/lib/research-task-ui.test.ts` | **9 passed** (board grouping, URL round-trip, filter query parity) |
| `apps/web/components/research-task-ui.test.tsx` | **2 passed** (view toggle/progress surface, archived-workspace create) |
| `apps/web/app/messages.test.ts` | **5 passed** (en/zh key and placeholder parity) |
| `apps/web/app/api/w/[workspaceId]/research-tasks/progress/route.test.ts` | **5 passed** |
| `apps/web/lib/research-task-progress.db.test.ts` | **7 passed** (real PostgreSQL) |
| `apps/web/lib/research-tasks.db.test.ts` | **10 passed** (includes stale/invalid board transition) |

### Full suite

Command used (all P4 DB suites pointed at the disposable `paper_viewer_p4t08_test` database):

```bash
P4_T01_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T02_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T03_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T04_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T05_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T07_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T08_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
pnpm -r test
```

| Package | Result |
|---|---|
| `packages/core` | **12 files, 93 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 tests skipped** |
| `apps/web` | **99 files, 947 passed; 3 files / 38 tests skipped** |
| **Full suite** | **1079 passed, 125 skipped, 0 failed** |

### Playwright

| Spec | Result |
|---|---|
| `tests/research-task-board.spec.ts` (new) | **4 passed** — columns, URL state, server transition, overdue/status filter composition, progress counts, failed-mutation state retention |
| `tests/research-tasks.spec.ts` (regression) | **4 passed** — assignment, dependencies/cycles, deliverables/withdrawal, former-member attribution |
| **Total** | **8 passed, 0 failed, 0 skipped** |

The full Playwright suite was not run; only the research-task specs were executed against the disposable database.

### Static and build checks

| Check | Result |
|---|---|
| `pnpm -r lint` | **4 packages, 0 errors** |
| `pnpm -r build` | **compiled successfully** (49 static pages) |
| `prisma migrate status` | **43 migrations, database up to date** |
| `prisma migrate diff` | **No difference detected** |
| `git diff --check` | **clean** |

---

## 11. Skipped tests and reasons

- **125 unit/integration tests skipped** because their database/environment gates were not enabled in this run: P3 topic/visibility DB suites in `packages/db`, contribution/annotation DB suites, and P1/P3 environment-specific suites. They are not counted as passed.
- **P4 DB suites were not skipped** in the full run above; they executed against `paper_viewer_p4t08_test`.
- **The full Playwright suite was not run.** Only `research-task-board.spec.ts` and `research-tasks.spec.ts` ran. This avoids unrelated P3 PDF fixture/environment suites outside P4-T08.

---

## 12. Known limitations

1. **No drag-and-drop.** The plan marks it optional; keyboard/button transitions avoid pointer-only behavior.
2. **Search, creator filter, dependency-only filter and multi-status filter are not added.** They are not in the P4-T08 plan.
3. **Archived work is excluded from progress even when the list includes it.** The UI reports the excluded count; board column counts switch to loaded-visible counts in that mode.
4. **Per-assignee rows grow with membership cardinality**, not task count. There is no arbitrary cap or pagination for the assignee table.
5. **Blocked progress is status-based**, not dependency-derived, matching P4-T03’s rule that dependencies never auto-change task status.
6. **P4-T06 remains decision-gated.** No reviewer or multi-assignee metric exists.
7. **Existing P3-T08/T09 annotation/comment retention debt is unchanged**, as required.
8. **Assignment-authority documentation discrepancy remains open**; this task did not alter OWNER/ADMIN assignment policy.

---

## 13. Changed files (P4-T08 delta)

```text
apps/web/app/api/w/[workspaceId]/research-tasks/progress/route.ts        (new)
apps/web/app/api/w/[workspaceId]/research-tasks/progress/route.test.ts   (new)
apps/web/lib/research-tasks.ts
apps/web/lib/research-tasks.test.ts                                      (new)
apps/web/lib/research-tasks.db.test.ts
apps/web/lib/research-task-progress.db.test.ts                           (new)
apps/web/lib/research-task-ui.ts
apps/web/lib/research-task-ui.test.ts
apps/web/components/research-task-panel.tsx
apps/web/components/research-task-ui.test.tsx
apps/web/messages/en.json
apps/web/messages/zh.json
apps/web/tests/research-task-board.spec.ts                               (new)
packages/core/src/research-tasks.ts
packages/core/tests/research-tasks.test.ts
docs/architecture/P4-T08-IMPLEMENTATION-REPORT.md                       (new)
docs/architecture/P4-IMPLEMENTATION-PLAN.md
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
docs/architecture/DATA_MODEL.md
```

No migration files were added or edited.

---

## 14. Git state at completion

- Branch: `feat/llm-api-key-encryption`
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` (unchanged; no commit)
- Staged files: **none**
- Unstaged/untracked: all pre-existing P3-T07-2 and P4-T01–T07 changes remain, plus the P4-T08 files above.
- No `reset`, `clean`, `stash`, destructive checkout/restore, rebase, commit, push or staging was performed.
- P3-T07-2 and P4-T01–T07 work is preserved.

---

## 15. Recommended next task

**P4-T09 — P4 closure.** P4-T06 remains `DECISION-GATED — DO NOT START` until D-05b reviewer/multi-assignee policy is approved. P4-T09 can rehearse the full migration chain from empty and pre-P4 states, run the complete regression/E2E baseline, and reconcile any remaining documentation drift.
