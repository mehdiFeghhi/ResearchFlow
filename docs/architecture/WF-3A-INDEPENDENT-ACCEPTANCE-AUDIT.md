# WF-3A — Independent Acceptance Audit

**Document type:** Independent acceptance audit (read-only; no fixes implemented)
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Audited implementation commit:** `54e81e6a633555aaedc767e06a57ea2dd901c6e3`
**Final publication commit at audit start:** `ddc0b4077e6eec54517aa1d2bc810e1efded67e8`
**Audit HEAD / upstream:** `ddc0b4077e6eec54517aa1d2bc810e1efded67e8` / equal
**Verdict:** **FAIL**

---

## 1. Executive verdict

**FAIL — not accepted.**

The security and tenancy model is sound. I found **no P0 or P1 authorization,
tenant-isolation, or cross-Workspace defect**. Foreign Workspace access, foreign
task IDs, member/assignee boundaries, archived-Workspace writes, activity tenant
isolation, dependency authorization, deliverable authorization, and private
anchor filtering all held under direct API and browser probes.

The implementation nevertheless has **two confirmed P1 data-integrity defects**:

1. An unsaved task-edit form keeps its values when the selected task changes, and
   saving then writes the **new** task with the **old task's** title,
   description, priority, and due date. I reproduced a real wrong-task
   overwrite in the database.
2. An unsaved deliverable draft likewise survives task selection changes and can
   be submitted to the **new** task. I reproduced a deliverable created on the
   wrong task.

These are user-authorized but wrong-entity writes. They are correctness and
data-integrity failures, not tenant-isolation bypasses. Under the stated
classification, confirmed wrong-entity persisted mutation is **P1**.

There are also four P2 findings and a set of bounded P3 findings, including a
task-activity contract mismatch that misattributes every actor, an archived-task
discussion section that renders a hard error, a one-way cross-surface refresh,
and silent truncation of deliverables/dependencies.

**This audit does not accept the implementation.** The committed tests pass, but
they do not cover the P1/P2 behaviors below.

### Finding summary

| Severity | Count |
|---|---:|
| P0 | 0 |
| P1 | 2 |
| P2 | 4 |
| P3 | 12 |

---

## 2. Scope and baseline

### 2.1 Git state verified before audit

| Item | Verified value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `ddc0b4077e6eec54517aa1d2bc810e1efded67e8` |
| Upstream | `origin/feat/t3-3-chunk-persistence` at the same SHA |
| Divergence | `0 0` |
| Implementation commit present | `54e81e6a633555aaedc767e06a57ea2dd901c6e3` |
| Tracked working tree | Clean |
| Preserved untracked work | `T3-4A-SCOPE-AND-READINESS-REPORT.md`, `WF-0-PRODUCT-DECISION-REGISTER.md`, `WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md`, `docs/product/` |
| Schema/migration change in WF-3A | None |

No reset, clean, stash, branch switch, commit, or push was performed. No
application, schema, migration, or existing test file was modified. The only
file created by this audit is this report.

### 2.2 Sources inspected

- `docs/architecture/WF-3A-SCOPE-AND-READINESS-REPORT.md`
- `docs/architecture/WF-3A-TASK-MANAGER-IMPLEMENTATION-REPORT.md`
- `docs/architecture/WF-3A-FINAL-COMMIT-AND-PUSH-REPORT.md`
- `PD-05`, `PD-08`, `PD-11` in
  `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md`
- `DATA_MODEL.md` P4 human-task sections
- `packages/core/src/research-tasks.ts`
- `apps/web/lib/research-tasks.ts`
- `apps/web/lib/research-task-ui.ts`
- `apps/web/lib/research-task-anchors.ts`
- `apps/web/lib/research-task-events.ts`
- `apps/web/lib/discussions.ts`
- `apps/web/app/w/[workspaceId]/work/tasks/**`
- `apps/web/app/api/w/[workspaceId]/research-tasks/**`
- `apps/web/app/api/w/[workspaceId]/discussions/**`
- `apps/web/components/task-*.tsx`
- `apps/web/components/research-task-*.tsx`
- Existing task, Journey, discussion, and authorization tests.

---

## 3. Verification methodology

### 3.1 Independent evidence

| Method | What was done |
|---|---|
| Source review | Read the actual implementation and canonical dependencies; did not rely on report prose. |
| Disposable database | Created `wf3a_audit_test`, applied all 60 migrations, seeded owner/member/admin/outsider, active/archived tasks, dependencies, deliverables, a private paper, discussions, 25 activity rows, and 5,000+ tasks for scale probes. |
| HTTP probes | Logged in as owner, member, admin, and outsider; called the real Next.js routes with cookies; checked status codes, bodies, and direct database effects. |
| Browser probes | Used Playwright Chromium directly (not only the committed spec) to reproduce UI state, navigation, discussion, activity, view, empty/error, and 390 px behavior. |
| Database inspection | Queried the disposable database after browser actions to verify whether wrong-task writes actually persisted. |
| Regression | Re-ran core, db, web, lint, Prisma, build, targeted DB suites, and Playwright suites on a fresh disposable database. |
| Development DB | Read-only check only: remained at 54 migrations with no `JourneyPath` table. |

Audit databases `wf3a_audit_test` and `wf3a_audit_verify_test` were dropped after
evidence collection.

### 3.2 Important distinction

The committed implementation tests are **implementation verification**, not
independent acceptance. They all pass, but they do not cover the confirmed P1
cross-task draft behavior, the activity actor contract, the archived-task
discussion UI, truncation, URL pagination, or the one-way refresh. Those
findings come from independent source/API/browser/database evidence.

---

## 4. Security and tenancy audit

### 4.1 Verified positive results

| Check | Independent result |
|---|---|
| New page route resolves the route Workspace | `getWorkspaceContext({ routeWorkspaceId, allowSessionDefault: false })`; verified in code and by outsider redirect. |
| No session-default fallback on `/w/[ws]/work/tasks` | Outsider with their own default Workspace was redirected to `/no-access` for the target Workspace. |
| Foreign Workspace API denial | `GET /api/w/<otherWs>/research-tasks` returned `404`. |
| Foreign task ID denial | `GET /api/w/<ws>/research-tasks/<foreignTask>` returned `404 TASK_NOT_FOUND`. |
| Missing vs foreign task page | Both rendered the same “Task not available” state; neither rendered the foreign title. |
| Activity tenant isolation | Foreign task activity returned `404`; foreign Workspace activity returned `404`. |
| Journey task integration | Created a Journey path/node and verified the target href is `/w/<ws>/work/tasks?task=<id>`. |
| Member cannot edit another's task | `PATCH` returned `403`. |
| Member cannot transition a non-assigned task | `POST /transition` returned `403`. |
| Member cannot archive another's task | `POST /archive` returned `403`. |
| Member cannot assign | `POST /assignment` returned `403`. |
| Member cannot mutate dependencies on another's task | `POST /dependencies` returned `403`. |
| Non-assignee cannot submit a deliverable | `POST /deliverables` returned `403`. |
| Assignee can transition but cannot edit details | Transition `200`; PATCH `403`. |
| Assignee can submit a deliverable but not manage dependencies | Deliverable `201`; dependency `403`. |
| Assignee cannot withdraw another's deliverable | `403`. |
| OWNER/ADMIN can edit and assign | Independent owner and admin probes returned `200`; admin foreign Workspace access returned `404`. |
| Private paper deliverable anchor | The task DTO returned `paper: null`; member page HTML did not contain the private title. |
| Archived Workspace read-only | Page rendered the read-only marker; task creation returned `403` “Workspace is archived and read-only”. |
| Archived task writes | PATCH `409`, transition `409`, dependency `409`, deliverable `409`. Archive was idempotent `200` (P3-03). |
| Archived task discussion read/write | Both returned `404 DISCUSSION_ANCHOR_NOT_FOUND` (canonical behavior; UI impact is P2-03). |
| Active task discussion | Owner/member read and member post succeeded; foreign TASK anchor returned `404`. |
| Dependency integrity | Cycle `409`, self `400`, duplicate `409`; service advisory lock and recursive check inspected. |
| Activity metadata | No task title, description, deliverable text, or discussion body in task activity; metadata is allowlisted. |
| Direct API bypass attempts | All hidden-control bypass attempts were denied by the server routes, not by UI hiding. |

### 4.2 Security conclusion

**No P0/P1 security or authorization finding.** The UI hides controls, but the
server routes independently enforce the canonical predicates. No IDOR/BOLA,
cross-Workspace, private-anchor, or archived-Workspace write bypass was found.

Residual security/privacy notes are P3: activity cursors are position tokens
rather than task/viewer-bound; task activity metadata includes canonical
resource IDs (not content); and private resources are filtered from the task DTO
and member HTML.

---

## 5. Data-integrity and domain correctness audit

### 5.1 Verified positive results

- Status transitions are conditional; invalid/stale transitions return `422`
  or `409`. Existing DB tests cover the stale-transition case.
- Assignment keeps one active assignment and validates ACTIVE membership.
- Dependency creation is Self/duplicate/cycle safe and uses the per-Workspace
  advisory lock.
- Deliverables validate the typed anchor again on the server; private and
  cross-Workspace anchors fail closed.
- Archived tasks remain readable; PATCH/transition/dependency/deliverable writes
  are rejected.
- Activity rows are generated for create/update/transition/assign/dependency/
  deliverable events and contain no task body text.
- No duplicate Task/Project/Deliverable model was introduced.
- Journey task targets use the canonical Task Manager route and the same task
  ID.
- Existing task, Journey, discussion, and Journey route DB suites passed.

### 5.2 Confirmed defects

The P1 findings below are independent reproductions, not hypothetical risks.
The task-related P2/P3 findings are detailed in the register.

---

## 6. Search, pagination, and performance

### 6.1 Search and progress parity

Independent probes compared `GET /research-tasks?…` with
`GET /research-tasks/progress?…`:

| Query | List | Progress | Result |
|---|---:|---:|---|
| `q=audit` | 2 | 2 | parity |
| `q=needle-one` | 1 | 1 | parity |
| `q=100%` | 2 | 2 | parity |
| `q=100_` | 2 | 2 | parity |
| `q=ALPHA` | 1 | 1 | parity |
| `status=TODO` | 4 | 4 | parity |
| `priority=HIGH` | 1 | 1 | parity |
| `overdue=true` | 1 | 1 | parity |
| `assigneeId=unassigned` | 4 | 4 | parity |
| `q=audit&status=TODO` | 2 | 2 | parity |

Search is case-insensitive and covers title and description. `%` and `_` act as
SQL wildcards in both paths; this is consistent but is a UX semantics risk
(P3-06).

### 6.2 Pagination

- Cursor traversal over 5,064 active tasks returned **102 pages, 5,064 rows,
  5,064 unique IDs, 4.0 s**.
- Search + cursor with archived inclusion returned 3 unique matches over 2
  pages.
- Activity pagination returned **25 rows in 3 pages** with 25 unique IDs.
- Task list load-more in the browser changed 50 visible rows to 64; the URL did
  **not** change (P3-01).

### 6.3 Scale measurements

With 5,000+ tasks in the disposable Workspace:

| Request | Measured |
|---|---|
| Task search `q=bulkperf…&limit=50` | 67 ms, 22,304 bytes |
| Task progress `q=bulkperf…` | 55 ms, 390 bytes |
| Task list `limit=50` | 30 ms, 22,304 bytes |
| `/w/<ws>/work/tasks` HTML | 129 ms, 115,675 bytes |

No N+1 or stack-depth failure was observed at this scale. Search uses
`ILIKE '%…%'` without a trigram/FTS index; 5,000 rows remained fast, but a much
larger Workspace remains a documented risk.

---

## 7. Browser and UX audit

### 7.1 Positive results

- Table, list, and board views render and switch.
- Search applies and clears; empty state renders.
- A task can be selected through `?task=<id>`; refresh/reload works.
- Browser Back after task selection removes the selection.
- Owner/admin edit, transition, assignment, dependency, deliverable, discussion,
  and activity controls work.
- Member-facing pages omit owner/admin controls.
- Foreign Workspace redirects to `/no-access`.
- Foreign task ID shows the same unavailable state as a missing ID.
- Archived task renders as read-only history and hides mutation controls.
- Archived Workspace renders read-only.
- 390 px page-level horizontal overflow measured `0`.
- Loading skeleton, list error state, empty state, and retry path exist.
- Activity load-more works (20 → 28 rows in the audit data).
- Keyboard focus to the search field and Enter submission work.

### 7.2 Confirmed browser defects

- Archived task detail shows `讨论 / 无法加载讨论。 / 重试` (P2-03).
- Activity actors show `已离开的成员` for every event although the API returns
  actual actor objects (P2-02).
- Panel list mutation leaves the selected detail at `待办` while the list row is
  `IN_PROGRESS` (P2-01).
- Editing task A then navigating to task B leaves A's values in B's edit form;
  saving overwrites B (P1-01).
- Filling a deliverable on A then navigating to B leaves the draft; submitting
  creates it on B (P1-02).
- Task list pagination is client-only and not URL-persisted (P3-01).
- A selected task beyond the first 50 is not visible in the table/highlighted
  unless a filter brings it into the page (P3-12).

---

## 8. Regression results

All commands were run independently from
`/home/mehd/Researcher_Lab/paper-viewer` on the audited HEAD.

| Check | Exact result |
|---|---|
| Core tests | 17 files, **156 passed** |
| DB tests | 14 files, **90 passed / 178 skipped** |
| Web tests | 139 files, **1162 passed / 258 skipped** |
| Type checking / lint | core, storage, db, web **passed** |
| Prisma validate | **valid** |
| Migrations on fresh DB | **60 found; up to date** |
| Migration diff | **empty** |
| Production build | **succeeded**; `/w/[workspaceId]/work/tasks` present |
| Task/Journey/Discussion DB + Journey route | **56 passed** (12 + 24 + 7 + 13) |
| Playwright (audit run: WF-3A + existing tasks + board + Journey) | **18 passed** |
| `git diff --check` | clean |

The committed suites pass, but they are insufficient for acceptance because they
do not cover the P1/P2 behaviors found above.

---

## 9. Finding register

### 9.1 P0 — Critical

**None.**

### 9.2 P1 — High severity

#### `WF3A-AUDIT-P1-01` — Cross-task edit draft can overwrite the newly selected task

| Field | Detail |
|---|---|
| Severity | **P1 — data-integrity/correctness** |
| Location | `apps/web/components/task-detail-actions.tsx:49-67` (edit state, early return while `editing`); `:137-161` (save uses current `task.id` with local state); `apps/web/app/w/[workspaceId]/work/tasks/page.tsx:103-113` (no per-task key) |
| Reproduction | Seed tasks A and B with A depending on B. Open `?task=A`, click **编辑详情**, change the title to `OVERWRITTEN TARGET B`, click the dependency link to B, then click **保存**. |
| Evidence | Browser showed B's detail header while the edit input still held A's value. After save, the database row for B had `title = "OVERWRITTEN TARGET B"`. |
| Impact | A user can silently overwrite a different task's title, description, priority, and due date. This is confirmed persisted wrong-entity data mutation. |
| Why P1 | Wrong-entity persisted writes are a high-severity correctness/data-integrity failure. It is user-authorized and same-Workspace, but that does not make the target write correct. |
| Remediation | Reset/remount the detail client subtree when `task.id` changes, e.g. `key={task.id}` around the detail or an explicit effect that clears `editing` and reloads all form state on task-id change. Add an E2E regression that navigates A → B while editing and verifies B remains unchanged. |

#### `WF3A-AUDIT-P1-02` — Cross-task deliverable draft can be submitted to the newly selected task

| Field | Detail |
|---|---|
| Severity | **P1 — data-integrity/correctness** |
| Location | `apps/web/components/research-task-deliverable-form.tsx:31-38` (draft state has no task-id reset); `apps/web/components/task-deliverable-controls.tsx:13-35` (wrapper); `apps/web/components/task-detail.tsx:191-192` (form rendered without a task-scoped key) |
| Reproduction | Open task A, type `WRONG TASK DELIVERABLE` in the text deliverable form, click the dependency link to B, then click **提交成果**. |
| Evidence | Target form retained the draft; the submitted `TaskDeliverable.taskId` was B, not A. |
| Impact | A deliverable is created on the wrong task. The content and attribution can be wrong; this is persisted wrong-entity data. |
| Remediation | Key/reset the deliverable form by task ID (or remount the entire detail subtree); clear drafts on selection change. Add an E2E regression. |

### 9.3 P2 — Important

#### `WF3A-AUDIT-P2-01` — Cross-surface refresh is one-way; panel mutations leave the detail stale

| Field | Detail |
|---|---|
| Severity | **P2 — functional/reliability** |
| Location | `apps/web/components/research-task-panel.tsx:204-210` (panel listens and reloads list/progress), `:267,300,348,375,406,438` (panel emits events); `apps/web/components/task-detail.tsx:25-66` (no client event subscription); `apps/web/components/research-task-activity.tsx:73-80` (only the activity feed subscribes) |
| Reproduction | Select task B in the detail; switch to list view; use the list card's **开始** button. The list row becomes `IN_PROGRESS`, while the detail remains `待办` and still offers **开始**. |
| Evidence | Browser output: `BEFORE_DETAIL_STATUS: "待办"`, `AFTER_DETAIL_STATUS: "待办"`, `LIST_ROW_STATUS_AFTER_MUTATION: IN_PROGRESS`. |
| Impact | The inspector shows stale status, assignee, dependencies, and deliverable state and can offer actions the server will reject or that no longer match the task. It contradicts `WF3A-08`. |
| Remediation | Add a client wrapper around the server-rendered detail that subscribes to `RESEARCH_TASKS_CHANGED_EVENT` and calls `router.refresh()`, or make the panel emit plus refresh the page. Add an E2E test for list → detail and detail → list consistency. |

#### `WF3A-AUDIT-P2-02` — Task activity response and UI contract mismatch misattributes every actor

| Field | Detail |
|---|---|
| Severity | **P2 — functional/attribution** |
| Location | `apps/web/lib/research-tasks.ts:1726-1742` returns `actor: { id, name, formerMember }`; `apps/web/components/research-task-activity.tsx:8-16,121-126` expects `actorId` and `actorNameSnapshot` |
| Reproduction | Open any task detail with activity. The feed shows `已离开的成员` for owner/member actions. The API response actually contains the correct `actor.name`. |
| Evidence | Browser feed text showed `已离开的成员 更改了任务状态`; direct API response contained `actor: { id, name: "Audit Member", formerMember: false }`. |
| Impact | Activity attribution is misleading; the audit trail appears to say every event was performed by a former member. This is especially damaging in a collaboration surface. |
| Remediation | Either map the new DTO to the existing `actorId`/`actorNameSnapshot` client type or update `ResearchTaskActivity` to consume `actor`. Add an E2E assertion for actor names, not only event labels. |

#### `WF3A-AUDIT-P2-03` — Archived task detail renders a failing discussion section

| Field | Detail |
|---|---|
| Severity | **P2 — functional/UX** |
| Location | `apps/web/components/task-detail.tsx:196-209` renders `DiscussionThread` unconditionally; `apps/web/lib/discussions.ts:206-215` requires `archivedAt: null` for a TASK anchor |
| Reproduction | Open `?task=<archivedTaskId>` and wait for the discussion section. |
| Evidence | Browser text: `讨论 / 无法加载讨论。 / 重试`. Direct TASK discussion read returned `404 DISCUSSION_ANCHOR_NOT_FOUND`. |
| Impact | The archived detail surface presents a broken section and cannot show existing discussion history. It undermines the claimed “archived task readable history” behavior. |
| Remediation | Hide the thread for archived tasks with an explicit read-only/unavailable note, or implement approved read-only discussion history for archived tasks. Add a browser test for an archived task discussion. |

#### `WF3A-AUDIT-P2-04` — Deliverables and dependencies are silently truncated; counts and management are incomplete

| Field | Detail |
|---|---|
| Severity | **P2 — functional/data completeness** |
| Location | `packages/core/src/research-tasks.ts:30-38` (`TASK_DEPENDENCY_SUMMARY_LIMIT = 10`, `TASK_DELIVERABLE_SUMMARY_LIMIT = 20`); `apps/web/lib/research-tasks.ts:228-245` selects at most those rows; `apps/web/components/research-task-panel.tsx:1007-1013` uses truncated arrays as counts; `apps/web/components/task-detail.tsx:125-129,160-180` renders only the truncated arrays |
| Reproduction | Seed 28 deliverables and 13 dependencies for one task. The API/detail shows 20 deliverables and 10 dependencies; the table counts show 20/10. One member-submitted deliverable was outside the first 20 and could not be discovered or withdrawn through the UI. |
| Evidence | Database counts: `deliverables=28`, `dependencies=13`; task API counts: `deliverables=20`, `blockedBy=10`. |
| Impact | Users may believe the lists and counts are complete; hidden active deliverables cannot be withdrawn through the UI, and hidden blockers are not visible. This is material for a management surface. |
| Remediation | Add bounded, paginated deliverable/dependency endpoints or expand the detail DTO with explicit `hasMore`/total metadata and a “showing X of Y” control. Do not present a capped array as a complete count. Add tests with >20 deliverables and >10 dependencies. |

### 9.4 P3 — UX, maintainability, and bounded risks

#### `WF3A-AUDIT-P3-01` — List pagination is not URL-persisted; scope/report claim overstated

- `buildResearchTaskListSearch` (`apps/web/lib/research-task-ui.ts:229-236`)
  includes only view and filters; `cursor` is excluded.
- The panel's load-more calls `load(filters, cursor, "more")` without updating
  the URL (`apps/web/components/research-task-panel.tsx:1386-1393`).
- Browser evidence: 50 rows → 64 rows after load-more; URL remained
  `…?view=table`.
- The scope report/`WF3A-03` says filters **and pagination** are URL-persisted.
  This is inaccurate and means refresh/back/forward cannot restore the loaded
  page.
- **Remediation:** add `cursor` to URL state or correct the documented claim.
  Add a browser test.

#### `WF3A-AUDIT-P3-02` — Member options are unbounded; report claims a bound

- `loadResearchTaskMemberOptions` (`apps/web/lib/research-task-anchors.ts:73-80`)
  queries all ACTIVE memberships with no `take` limit and returns every row to
  the owner/admin page.
- The implementation report section 7 says member options remain bounded.
- **Impact:** a very large Workspace can produce a large RSC payload and slow
  owner/admin page loads. This was not measured at member scale, so it is a
  performance risk rather than a confirmed large-scale failure.
- **Remediation:** add a bounded member search/select endpoint or cap the initial
  picker with an explicit search; correct the report.

#### `WF3A-AUDIT-P3-03` — Archive endpoint is idempotently successful for an already archived task

- `archiveResearchTask` (`apps/web/lib/research-tasks.ts:962-996`) returns the
  existing archived task with no new activity when the conditional update
  affects zero rows.
- Direct owner `POST /archive` on the archived task returned `200`.
- The implementation report says archived tasks are non-mutable and “server
  routes still reject writes.” The archive endpoint is an idempotent no-op, not
  a state-changing write; the statement is too broad.
- **Remediation:** either document the idempotent archive explicitly or return a
  consistent `409 TASK_ARCHIVED`; test both archive and re-archive behavior.

#### `WF3A-AUDIT-P3-04` — Private resources appear in the owner's deliverable picker but are rejected by canonical validation

- `loadResearchTaskAnchorOptions` includes `PRIVATE` resources for their owner
  (`apps/web/lib/research-task-anchors.ts:24-46`).
- `validateDeliverableAnchor` accepts only `accessScope === "WORKSPACE"`
  (`apps/web/lib/research-tasks.ts:1416-1433`), returning `404
  DELIVERABLE_ANCHOR_NOT_FOUND` for a private paper even when the owner selects
  it.
- Browser/DB evidence: owner page contained the private title; owner POST for
  that paper returned `404`.
- **Remediation:** filter the picker to WORKSPACE anchors or support private
  anchors explicitly. Add a UI test that every offered anchor is submittable.

#### `WF3A-AUDIT-P3-05` — Activity cursors are not viewer- or task-bound

- `listResearchTaskActivity` cursor state
  (`apps/web/lib/research-tasks.ts:1691-1697`) is a position token only; a cursor
  can be replayed against another task or viewer.
- Every page re-verifies Workspace/task, so this is not a cross-tenant leak, but
  it permits cursor confusion and exposes page-window behavior.
- **Remediation:** bind the cursor to `(workspaceId, taskId)` (and optionally
  viewer) or document the position-token contract and add a cross-task cursor
  test.

#### `WF3A-AUDIT-P3-06` — Search wildcard semantics and missing FTS/trigram index

- `q` uses Prisma `contains` and raw `ILIKE '%…%'`
  (`apps/web/lib/research-tasks.ts:500-515,622-628`).
- `_` and `%` act as wildcards; `q=_` matched four tasks in the audit data.
- Parity between list and progress held, including `%`/`_` probes.
- At 5,000 tasks, search was 67 ms; a larger Workspace may require a
  `pg_trgm`/FTS index.
- **Remediation:** document the wildcard semantics or escape user input; add an
  index/benchmark if large Workspaces are in scope.

#### `WF3A-AUDIT-P3-07` — Accessibility coverage gaps

- The task table has no `<caption>` or `aria-label`
  (`apps/web/components/research-task-panel.tsx:945`).
- The detail inspector has no Escape/close behavior or focus restoration; the
  mobile inspector sits below the table rather than behaving as a sheet.
- Keyboard search/Enter works and controls have labels; however, no committed
  keyboard/screen-reader E2E or axe pass exists.
- **Remediation:** add an accessible table name, focus management, Escape
  handling, and committed keyboard/screen-reader checks.

#### `WF3A-AUDIT-P3-08` — Page loads anchors/member options unconditionally; event refresh duplicates queries

- `apps/web/app/w/[workspaceId]/work/tasks/page.tsx:52-56` loads 200–500
  anchors and member options on every page request, even when no task is
  selected.
- The panel's event listener reloads list and progress on every task event
  (`research-task-panel.tsx:204-210`), and panel-originated mutations also emit
  an event, producing duplicate fetches.
- **Impact:** bounded but avoidable extra work; not observed as a failure at
  5,000 tasks (129 ms page).
- **Remediation:** lazy-load anchors/member options when the detail is opened or
  a form is used; suppress self-originated event reloads.

#### `WF3A-AUDIT-P3-09` — Legacy `/tasks` table view has an empty Actions column

- The table always renders the Actions header, but `openHref` is null when
  `taskBasePath` is absent (`research-task-panel.tsx:1019-1023`). The legacy
  `/tasks` route has no `taskBasePath`, so its new table view has no open/action
  affordance.
- **Remediation:** hide the Actions column when no task base path exists, or
  provide a legacy detail link.

#### `WF3A-AUDIT-P3-10` — Test coverage does not cover the confirmed behaviors

- Missing committed tests for: cross-task edit/deliverable drafts, activity
  actor contract, archived discussion UI, panel→detail refresh, truncation
  beyond 20/10, URL pagination, member-option bounds, and private-anchor
  picker/submit consistency.
- The `task-manager.spec.ts` test checks activity labels but not actor names, so
  P2-02 passed.
- The archived-task test checks the badge/no controls but not the discussion
  error, so P2-03 passed.
- **Remediation:** add these tests and make them fail against the current HEAD
  before fixing.

#### `WF3A-AUDIT-P3-11` — Activity actor fallback is server-side English

- `listResearchTaskActivity` falls back to `"Former member"` in the server DTO
  (`apps/web/lib/research-tasks.ts:1737`). After P2-02 is corrected, this string
  can appear in Chinese UI.
- **Remediation:** return a flag/null and localize in the client.

#### `WF3A-AUDIT-P3-12` — Selected task beyond the first bounded page is not visible in the table

- With 5,000+ tasks, opening `?task=<oldTask>` loads the detail but the table's
  first 50 rows do not contain the selected task and there is no task focus/
  backfill query analogous to Journey's focus page.
- **Impact:** the detail works, but the manager loses list context; the selected
  row is not highlighted until a filter/search brings it in.
- **Remediation:** add a bounded focus query/page for the selected task or
  explicitly document the behavior.

#### Documentation accuracy (covered by P3-01/02/03 and the report)

The implementation/scope report overstates:
- URL-persisted pagination (P3-01);
- bounded member options (P3-02);
- blanket rejection of archived-task writes (P3-03);
- cross-surface refresh (P2-01);
- completeness of deliverables/dependencies (P2-04).

These claims should be corrected regardless of the code fixes.

---

## 10. Explicit acceptance conditions

The implementation cannot be accepted in its current state.

### Mandatory before re-audit

1. **Fix P1-01 and P1-02.** Remount or reset the detail edit and deliverable
   form state when the selected task changes. Add browser tests that:
   - edit task A, navigate to B, and verify B is unchanged;
   - fill a deliverable on A, navigate to B, and verify B receives no draft.
2. **Fix P2-01.** Make panel→detail refresh bidirectional and add a list→detail
   consistency test.
3. **Fix P2-02.** Align the task-activity DTO/UI contract and assert actor names
   in a browser/API test.
4. **Fix P2-03.** Hide or explicitly handle archived-task discussion history;
   add a browser test.
5. **Fix P2-04.** Provide complete/paginated deliverables and dependencies or
   explicit `showing X of Y` truncation with accurate counts; test >20/>10.
6. Re-run the full regression matrix and the independent probes in this report.

### Required product/documentation decisions

- Decide whether private resources may be deliverable anchors; align the picker
  and validator accordingly (P3-04).
- Decide whether archive on an archived task is a `200` idempotent no-op or a
  `409`; correct the report (P3-03).
- Correct the URL-pagination and bounded-member claims or implement them
  (P3-01/P3-02).

### Recommended before broad rollout

- Add accessibility tests, table caption/aria naming, Escape/focus restoration
  (P3-07).
- Bound or search member options (P3-02).
- Add cursor binding (P3-05) and search wildcard/index documentation (P3-06).
- Reduce duplicate event-driven fetches and lazy-load anchors (P3-08).
- Add the missing regression tests (P3-10) and localize activity fallback
  (P3-11).

---

## 11. Recommended next steps

1. Treat P1-01/P1-02 as a single state-keying fix: key the detail subtree by
   `task.id` and clear drafts on selection change.
2. Fix P2-01/P2-02/P2-03/P2-04 and add the regression tests listed above.
3. Correct the implementation/scope report claims for pagination, member bounds,
   archive semantics, and cross-surface refresh.
4. Re-run:
   - core/db/web tests,
   - targeted task/Journey/discussion DB tests,
   - lint, Prisma validate/status/diff, production build,
   - Playwright WF-3A, existing task, board, and Journey suites,
   - the independent HTTP/browser probes in this report.
5. Request a new independent acceptance audit against the fixed commit.

---

## 12. Audit boundary and preservation

- No application code, schema, migration, existing test, or committed file was
  modified.
- No commit or push was performed.
- Temporary verification scripts lived under `/tmp/opencode`.
- Disposable databases `wf3a_audit_test` and `wf3a_audit_verify_test` were used
  and dropped.
- The development database remained at 54 migrations with no `JourneyPath`
  table.
- The existing untracked product/architecture documents were preserved.
- The only repository file added by this audit is this report.

---

## Appendix A — Key independent probe outputs

```text
BEFORE_DETAIL_STATUS: "待办"
AFTER_DETAIL_STATUS: "待办"
DETAIL_START_BUTTONS_AFTER_PANEL_MUTATION: 1
LIST_ROW_STATUS_AFTER_MUTATION: IN_PROGRESS

ARCHIVED_DISCUSSION_TEXT: "讨论\n\n无法加载讨论。\n\n重试"

Edit draft: title input "SHOULD_NOT_LEAK" persisted after navigating from
  task A to task B; saving changed B.title to "OVERWRITTEN TARGET B".

Deliverable draft: "WRONG TASK DELIVERABLE" persisted after navigating from
  A to B; submitting created a TaskDeliverable with taskId = B.

Database: deliverables=28, dependencies=13
API: deliverables=20, blockedBy=10

Pagination: before 50 rows, after load-more 64 rows; URL unchanged:
  /w/<ws>/work/tasks?view=table

Archive of an already archived task: HTTP 200 (idempotent no-op).
Private paper in owner picker: present in page HTML; POST returned
  404 DELIVERABLE_ANCHOR_NOT_FOUND.

Activity API actor: {"id":"...","name":"Audit Owner","formerMember":false}
Activity UI: "已离开的成员 分配了任务"
```

## Appendix B — Independent regression counts

```text
Core:       17 files, 156 passed
DB:         14 passed / 13 skipped files; 90 passed / 178 skipped tests
Web:        139 passed / 30 skipped files; 1162 passed / 258 skipped tests
DB target:  research-tasks 12, journey 24, discussions 7, journey route 13
Playwright: 18 passed (WF-3A 6, existing tasks 8, Journey 4)
Lint:       core, storage, db, web passed
Prisma:     valid; 60 migrations; empty diff
Build:      succeeded; /w/[workspaceId]/work/tasks present
```

---

*End of independent acceptance audit.*
