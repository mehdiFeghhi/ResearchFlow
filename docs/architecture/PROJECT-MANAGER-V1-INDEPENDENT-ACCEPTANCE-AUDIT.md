# Project Manager V1 — Independent Acceptance Audit

**Document type:** Independent acceptance audit (read-only; no fixes implemented)
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Audited implementation commit:** `9d507890054612bd171e2f13c7e130a55f5bd3c8`
**Audited documentation commit:** `eceeb991c9b06c6e1ac5edb4450dbe17409555a6`
**Audit HEAD / upstream:** `eceeb991c9b06c6e1ac5edb4450dbe17409555a6` / equal
**Verdict:** **CONDITIONAL PASS**

---

## 1. Executive verdict

**CONDITIONAL PASS — no P0/P1 security or data-integrity defect found; two P2 UI/state defects and a set of P3 contract/coverage gaps remain.**

The Project Manager V1 data, tenancy, authorization, lifecycle, concurrency and
activity contracts are substantially implemented and independently verified. I
found **no cross-Workspace access, authorization bypass, permission escalation,
data-loss path, or Project Lead permission bundle**. Direct SQL probes confirmed
that the composite tenant foreign keys, the Project Lead guard, the snapshot CHECK,
the membership cleanup triggers, and the deletion restrictions behave as
intended. Concurrent archive/association, association/delete, lead/disable,
reassign/delete, paper filing/delete and Library-reference/delete probes did not
produce an invariant violation.

The implementation is **not unconditionally acceptable** because two P2 UI
defects were reproduced in a real browser:

1. Archiving a Project from the default Project list **leaves the archived row
   visible in the active list** until a reload, contrary to the default
   active-list exclusion in `PD-PM-04`.
2. The Project Activity feed **does not refresh after a Project Lead assignment
   or other Project mutation**, so the user's own event is invisible until the
   page is reloaded.

The remaining findings are P3: a required Tasks-column value is not displayed,
a filtered-empty state is mislabeled, Task→Project navigation is one-way, the
Project detail has no explicit “Create task” action, two tables lack accessible
names, list requests can race, cursors are not query-bound, the compatibility
list silently caps at 500, the membership-cleanup trigger does a full Project
table scan, repeated same-value metadata PATCHes emit duplicate activity, the
delete-confirmation copy is stale, dates use UTC slices rather than local
rendering, the global activity type filter omits Project types, and several
regression paths lack automated tests.

### Finding summary

| Severity | Count |
|---|---:|
| P0 | 0 |
| P1 | 0 |
| P2 | 2 |
| P3 | 14 |

---

## 2. Baseline and audit methodology

### 2.1 Git state verified before audit

| Item | Verified value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `eceeb991c9b06c6e1ac5edb4450dbe17409555a6` |
| Upstream | `origin/feat/t3-3-chunk-persistence` at the same SHA |
| Working tree | clean except pre-existing untracked `docs/product/` |
| Implementation commit | `9d50789` present |
| Documentation commit | `eceeb99` present |
| `git diff --check` | exit 0 |

No reset, clean, stash, branch switch, commit, push, or implementation edit was
performed. The only file created by this audit is this report. Pre-existing
untracked `docs/product/` was preserved.

### 2.2 Sources inspected

- `docs/architecture/PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`
- `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` §5A/§5B/§13/§17
- `docs/architecture/PROJECT-MANAGER-READINESS-AND-ARCHITECTURE-ASSESSMENT.md`
- `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md`
- Both implementation commit diffs (`9d50789`, `eceeb99`)
- `packages/db/prisma/schema.prisma` and
  `packages/db/prisma/migrations/20261208120000_project_manager_v1/migration.sql`
- `packages/core/src/projects.ts` and its tests
- `apps/web/lib/projects.ts`, `apps/web/lib/project-activity.ts`,
  `apps/web/lib/research-tasks.ts`
- Project and Task API routes, tests, pages and components
- Activity, Library, Journey, Workspace membership and permission code
- Existing Project/Task/Journey/Library/contribution/share tests

### 2.3 Independent evidence

| Method | What was performed |
|---|---|
| Source review | Read the actual implementation, not the implementation report’s claims. |
| Fresh database | Created `paper_viewer_pmv1_audit_app_test` and `paper_viewer_pmv1_audit_suite_test`; applied all 61 migrations. |
| Upgrade database | Applied all migrations before `20261208120000_project_manager_v1`, inserted a legacy Project and standalone Task, then applied the new migration. |
| Adversarial SQL | Probed cross-Workspace lead assignment, disabled/foreign membership, snapshot CHECK, membership disable/delete, cross-Workspace Task FK, and deletion restrictions. |
| Ad-hoc concurrency | Ran repeated races for association/delete, move/archive, lead/disable, reassign/delete, paper/delete and Library-reference/delete. |
| Service probes | Exercised Lead lifecycle, membership departure, archived freeze, pagination/search, private-paper counts, task no-op moves, Activity privacy and hostile metadata. |
| HTTP/API | Ran route tests and browser/API flows for owner/member Project access, foreign IDs, archived restrictions and Task Manager integration. |
| Browser probes | Used Playwright Chromium directly to reproduce archive-row state and Project Activity staleness. |
| Regression | Ran core, DB, web, lint, Prisma validation, build, and relevant Playwright suites on disposable databases. |

---

## 3. Product contract verification

### 3.1 PD-PM-01 — Task-to-Project association

**Verified.**

- A Task has a nullable `projectId`; standalone Tasks remain valid.
- The composite FK `(workspaceId, projectId) → Project(workspaceId, id)` makes a
  cross-Workspace association impossible.
- Move/unfile updates only `projectId`; identity, creator, assignments,
  dependencies, deliverables and discussions are untouched.
- Removing a Task from a Project does not delete it.
- Project progress is derived from canonical `ResearchTask` rows; no persisted
  percentage or duplicate Task ownership exists.
- No `ProjectTask` model or duplicate Task model exists.

### 3.2 PD-PM-02 — Existing Workspace/Task authorization

**Verified.**

- Members read Projects; OWNER/ADMIN create/edit/archive/restore/delete.
- Task movement uses `canEditResearchTask`; the current assignee does not gain
  Project-move authority.
- No `ProjectMember`, project role or project-level privacy exists.
- Server-side route checks were inspected and exercised.

### 3.3 PD-PM-03 — Workspace-authoritative routes

**Verified.**

- Canonical Project pages and APIs use the explicit route Workspace.
- Legacy `/projects` redirects rather than implementing a second surface.
- No new Project API falls back to the session-default Workspace.

### 3.4 PD-PM-04 — Archived Project behavior

**Verified in the data/API layer; one UI state defect.**

- Archived Projects remain readable by direct link and archived filter.
- New Task association, Task creation in the Project, paper filing, Library
  Project reference creation and Lead changes are rejected.
- Existing Tasks, Papers, references and Activity remain readable.
- No cascade archive/delete of Tasks.
- **P2-01:** the Project list keeps an archived row in the default active view
  after the archive action.

### 3.5 PD-PM-05 — Deletion policy

**Verified.**

- Deletion requires zero Tasks (including archived), zero `WorkspacePaper` rows,
  zero `LibraryResourceProject` rows (including soft-removed), under lock.
- `ResearchTask.project`, `WorkspacePaper.project`, and
  `LibraryResourceProject.project` use `RESTRICT`.
- `P2003` maps to `PROJECT_NOT_EMPTY`.
- Empty Project deletion emits `PROJECT_DELETED` and Activity survives.

### 3.6 PD-PM-06 — Sequencing

**Verified.** T3-4a scope is preserved; no unrelated implementation was changed.

### 3.7 PD-PM-07 — Flexible Project Leadership

**Verified.**

- Zero-or-one Project Lead via nullable `leadMembershipId`.
- One membership can lead multiple Projects (no unique constraint).
- Lead assignment does not change the Workspace role.
- No `ProjectMember` or duplicate Project/Task ownership.

### 3.8 PD-PM-08 — Leadership is not authorization

**Verified.**

- A MEMBER Project Lead remains `member` in the database.
- A MEMBER Lead cannot PATCH Project metadata or leadership (403).
- No Task predicate was changed to consult the lead.
- No private-resource, tenant, archived or destructive-operation bypass exists.

### 3.9 PD-PM-09 — Operational responsibilities

**Verified for V1.**

- Lead is visible in list, detail and Activity.
- Project progress remains derived from canonical Tasks.
- The documented “coordination without assignment authority” limitation is
  correctly implemented and documented.

### 3.10 PD-PM-10 — Assignment and lifecycle

**Verified.**

- Same-Workspace ACTIVE membership is enforced by service and trigger.
- Foreign, missing, non-member and disabled memberships return
  `404 LEAD_MEMBERSHIP_NOT_FOUND`.
- Reassignment, explicit removal, membership disable/delete, archived freeze and
  restore were exercised.
- Membership disable/delete clears the live reference and retains the snapshot.
- Removing a lead never deletes the Project, its Tasks or its history.

---

## 4. Database and migration audit

### 4.1 Fresh migration

- All **61** migrations applied successfully.
- `_prisma_migrations` had **0** unfinished rows.
- `prisma migrate diff --exit-code` reported **No difference detected**.

### 4.2 Upgrade migration

- Applied the pre-`20261208120000_project_manager_v1` migration head to a fresh
  disposable database.
- Inserted a legacy Project and a standalone ResearchTask.
- Applied the new migration.
- Legacy Task preserved with `projectId = NULL`.
- Legacy Project preserved with `leadMembershipId = NULL` and
  `leadNameSnapshot = NULL`.
- Upgrade completed with 0 failed migrations.

### 4.3 Constraints and indexes

Verified directly in PostgreSQL:

| Item | Result |
|---|---|
| `ResearchTask_workspaceId_projectId_fkey` | composite FK, `ON DELETE RESTRICT` (`confdeltype = r`) |
| `LibraryResourceProject_workspaceId_projectId_fkey` | `ON DELETE RESTRICT` (`r`) |
| `Project_leadMembershipId_fkey` | `ON DELETE SET NULL` (`n`) |
| `Project_lead_snapshot_check` | present and matches the required expression |
| `Project_lead_membership_guard` | present |
| Workspace membership delete cleanup trigger | present |
| Workspace membership disable cleanup trigger | present |
| `Project_workspaceId_leadMembershipId_idx` | present |
| ResearchTask Project indexes | present |
| 11 `PROJECT_*` enum values | present |

### 4.4 Direct-SQL probes

| Probe | Result |
|---|---|
| Cross-Workspace lead assignment | rejected: `ProjectLeadMembershipWorkspaceMismatch` |
| Disabled membership as lead | rejected: `ProjectLeadMembershipNotActive` |
| Live lead with null snapshot | rejected by `Project_lead_snapshot_check` |
| Membership disable | live lead cleared; snapshot retained |
| Membership delete | live lead cleared; snapshot retained |
| Cross-Workspace Task Project FK | rejected |
| Delete Project with Task | rejected |
| Delete Project with Library reference | rejected |

### 4.5 Database-enforced versus service-enforced rules

The archived-Project freeze (no new Task/Library/Lead work) and the “empty-only
delete” rule are service-enforced, backed by FKs. A direct database mutation can
associate a Task with an archived Project; the approved database-rule section did
not require an archive trigger. This is a documented operational boundary, not a
P1 finding. All app routes and alternate service paths inspected enforce it.

### 4.6 Finding

**P3-09** identifies that the membership cleanup trigger scans the full Project
table because its `WHERE` omits `workspaceId`, so the contract’s claim that the
composite index supports that query is incorrect. `EXPLAIN` with 5,000 Project
rows showed a sequential scan; adding the Workspace predicate used the composite
index.

---

## 5. Security and authorization audit

### 5.1 Verified controls

- Every new Project page/API resolves the authoritative route Workspace.
- Foreign Project IDs return uniform `404 PROJECT_NOT_FOUND`.
- Foreign Task IDs return `404 TASK_NOT_FOUND` through the canonical task paths.
- Foreign/non-member/disabled Lead membership returns
  `404 LEAD_MEMBERSHIP_NOT_FOUND`.
- Archived Workspace writes are rejected by writable context resolution.
- OWNER/ADMIN-only Project writes; MEMBER read-only.
- Task movement remains creator-or-OWNER/ADMIN; assignee-only authority did not
  change.
- Project access never grants access to `PRIVATE` Library resources. A private
  paper filed in a Project produced `paperCount = 1` for its owner and `0` for a
  MEMBER; paper refs followed the same rule.
- Project Activity metadata contains IDs / field names only. A hostile injected
  Activity row with `name` and `title` keys was stripped by the read allowlist;
  no Project name, Task title, description or Lead name leaked.
- No IDOR path was found in Project list/detail/update/delete/activity or Task
  association.

### 5.2 Authorization matrix verified

| Action | OWNER | ADMIN | MEMBER | Project Lead MEMBER |
|---|---:|---:|---:|---:|
| Read Projects/Activity | Yes | Yes | Yes | Yes |
| Create/edit/archive/restore/delete Project | Yes | Yes | No | No |
| Assign/reassign/remove Lead | Yes | Yes | No | No |
| Create Task | Yes | Yes | Yes | Yes |
| Move own Task | Yes | Yes | Yes | Yes |
| Move another member’s Task | Yes | Yes | No | No |
| Assign Tasks | Yes | Yes | No | No |
| Access private Library resource | Per Library scope | Per Library scope | Per Library scope | Per Library scope |

No P0/P1 authorization finding.

---

## 6. Concurrency and data-integrity audit

Repeated disposable-database races were run with the real service functions:

| Race | Iterations | Result |
|---|---:|---|
| Task association vs Project deletion | 6 | no orphan Task, no deleted Project with Task; either create succeeded and Project survived, or delete succeeded and create returned `PROJECT_NOT_FOUND` |
| Task move vs destination archive | 6 | move rejected with `PROJECT_ARCHIVED` when archive won; no invalid destination state |
| Lead assignment vs membership disable | 8 | disabled membership never remained a live lead |
| Lead reassignment vs membership deletion | 6 | no dangling live lead; delete and reassign serialized correctly |
| Paper filing vs Project deletion | 6 | no filing lost; no Project deleted while filing succeeded |
| Library reference create vs Project deletion | 6 | no reference lost; no Project deleted with an active reference |

No invariant violation was observed.

Lock-order review:

- Association/archive/delete/paper filing share the per-Workspace advisory lock.
- Task association locks the destination Project before the Task.
- Lead assignment locks Workspace advisory → membership `FOR SHARE` → Project
  `FOR UPDATE`.
- Membership disable/delete holds the membership row and its trigger updates
  Projects in the same membership → Project order.
- No observed deadlock.

No P0/P1 concurrency finding.

---

## 7. API audit

| Area | Result |
|---|---|
| Workspace-authoritative routing | verified |
| No session fallback | verified for new routes/pages |
| OWNER/ADMIN vs MEMBER | verified |
| Cross-Workspace denial | verified |
| Foreign Project/Task/Lead IDs | uniform 404 behavior verified |
| Archived Project behavior | service/API verified |
| Private resource visibility | verified with `PRIVATE` Library resource |
| Cursor integrity | malformed cursor → `400 INVALID_INPUT` |
| Bounded pagination | 25 default, 100 max; 30-project pagination had no gaps/duplicates |
| Empty/unknown fields | strict Zod schemas; 400 |
| Activity metadata | allowlist verified |
| Error codes | `PROJECT_ARCHIVED`, `LEAD_MEMBERSHIP_NOT_FOUND`, `PROJECT_NOT_EMPTY`, `INVALID_INPUT` verified |
| Task `projectId` validation | foreign/missing Project → 404; archived destination → 409; same-project no-op emits no event |

**P3-07:** cursors encode only `archived/sortOrder/name/id`; they are not bound to
the Workspace or `q/includeArchived` query context. Workspace predicates prevent
cross-tenant reading, but reusing a cursor with different filters can skip or
duplicate rows.

---

## 8. Frontend and integration audit

### Verified

- Workspace Project list and detail render with search, archived filter,
  pagination, derived counts, Lead display and management controls.
- Project creation, edit, archive/restore and empty-only delete work.
- Project Lead assignment/reassignment/removal works through the detail control.
- MEMBER Lead sees read-only Project detail and receives 403 on management APIs.
- Archived Project remains readable; Lead changes return 409.
- Task Manager Project filter/column/badge/selectors work.
- Project→Task deep link opens the canonical Task Manager with the task selected.
- Project creation from Project detail pre-fills the Task Manager create Project.
- Journey code has no Project-node coupling; Journey task navigation is unchanged.
- Loading/error/empty states exist; the list table scrolls inside its container.
- Existing Project filing and Library integration still pass.

### Confirmed UI defects

- **P2-01:** archive leaves the row in the default active list.
- **P2-02:** Project Activity does not refresh after a mutation.
- **P3-01:** Tasks column omits the completed count.
- **P3-02:** Task Manager filtered-empty state is misclassified.
- **P3-03:** no Task→Project navigation from Task detail.
- **P3-04:** no explicit “Create task” action on Project detail.
- **P3-05:** Project tables lack accessible names/captions.
- **P3-06:** Project list fetch requests can race.

No cross-Project draft contamination was found in the new Project UI; the
existing Task detail draft protections remain intact.

---

## 9. Activity audit

Verified events:

- `PROJECT_CREATED`
- `PROJECT_UPDATED`
- `PROJECT_ARCHIVED`
- `PROJECT_RESTORED`
- `PROJECT_DELETED`
- `PROJECT_TASK_ASSOCIATED`
- `PROJECT_TASK_MOVED`
- `PROJECT_TASK_REMOVED`
- `PROJECT_LEAD_ASSIGNED`
- `PROJECT_LEAD_REASSIGNED`
- `PROJECT_LEAD_REMOVED`

Verified properties:

- Correct actor ID and Workspace.
- Correct Project `resourceId`.
- IDs/field names only in metadata.
- No title/name/description leakage.
- Task association from/to IDs correct.
- Lead from/to membership IDs correct.
- No duplicate event for a same-Lead assignment.
- Historical Activity survives Project deletion.
- Project Activity is Workspace- and Project-scoped and paginated.
- Membership disable/delete does not manufacture a user-attributed event;
  snapshot and Activity history remain.

**P2-02** is the client refresh defect: server data is correct, but the visible
feed does not refetch after a mutation.

**P3-10** is a server-side duplicate-event edge: a PATCH that repeats the same
Project name/description/sort value still emits `PROJECT_UPDATED` because the
service records provided fields without comparing current values.

---

## 10. Test results and skipped-suite analysis

### 10.1 Executed results

| Suite | Result |
|---|---|
| `@paper-viewer/core lint` | passed |
| `@paper-viewer/db lint` | passed |
| `@paper-viewer/web lint` | passed |
| Core tests | **162 passed** |
| DB tests, all DB envs | **271 passed, 1 skipped** |
| DB skipped upgrade test re-run on dedicated disposable upgrade DB | **1 passed** |
| Web tests, all DB envs | **1,411 passed, 31 skipped** |
| The 31 skipped web tests (contributions + annotation share) re-run with `P3_T05`/`P3_T06` | **31 passed** |
| Project Manager + Project filing Playwright | **10 passed** |
| `pnpm build` | passed |
| `prisma validate` | passed |
| Fresh migration / upgrade / parity | passed |

No Project Manager-relevant suite remains skipped.

### 10.2 Skipped-suite analysis

- The DB skip was `annotation-visibility-upgrade.test.ts`, which requires
  `P3_T01_UPGRADE_DATABASE_URL` and a database name containing
  `p3t01_upgrade`. It is unrelated to Project Manager; I ran it separately on a
  dedicated disposable upgrade database and it passed.
- The 31 web skips were two P3 contribution/share suites whose dedicated
  `P3_T06`/`P3_T05` variables were not in the broad env export. Both passed when
  rerun.
- The full Playwright suite (all specs) was not re-run; the relevant Project
  Manager and existing Project-filing specs passed, and other surfaces were
  covered by unit/DB suites. This is a residual coverage limitation, not a
  Project Manager-specific failure.

### 10.3 Coverage gaps found

**P3-14:** the committed suite lacks:

- an automated upgrade test for `20261208120000_project_manager_v1`;
- automated races for Lead/disable, Lead/delete, archive/association,
  delete/association, paper/delete and Library-reference/delete (I verified them
  manually; regression protection is absent);
- route-level tests for the new `projectId` Task request field;
- browser tests for archive-row removal and Activity refresh;
- browser tests for Project list search/pagination filters and the completed-task
  column.

---

## 11. Regression audit

| Surface | Result |
|---|---|
| WF-1 Journey | No Project coupling introduced; Journey suites passed. |
| WF-1.1 security remediation | Existing security/authorization suites passed. |
| WF-2.1 bounded pagination | Project pagination bounded; unrelated suites passed. |
| WF-3A Task Manager | Existing task suites and E2E passed; Project additions additive. |
| Research Library L1a | Library-access/security/reference suites passed; private-paper Project counts verified. |
| Existing Project filing | `project-filing.spec.ts` passed. |
| Workspace membership lifecycle | Lead departure/disable/delete verified; membership suites passed. |
| Discussion and Activity | Full web/DB suites passed; Activity metadata allowlist verified. |
| Paper authorization/identity | Existing suites passed. |

No regression was found.

---

## 12. Findings

### P0 — Critical

None.

### P1 — Serious

None.

### P2 — Significant

#### P2-01 — Archiving a Project leaves it visible in the default active list

- **Severity:** P2
- **Files:** `apps/web/components/project-manager.tsx:147-158`
- **Reproduction:** sign in as OWNER; open `/w/{workspaceId}/projects` with
  “Include archived” unchecked; archive a Project; wait for the `PATCH 200` and
  the server refresh.
- **Expected:** The Project disappears from the default list, because `PD-PM-04`
  and §4.1 exclude archived Projects from the default active view.
- **Actual:** The row remains visible with the “Archived” badge. `setArchived`
  replaces the row in client state but never removes it, and `router.refresh()`
  does not reset the client component’s `page` state.
- **Evidence:** Browser probe: `PATCH_STATUS 200`, `ROW_BEFORE 1`, `ROW_AFTER 1`,
  `ARCHIVED_BADGE_VISIBLE true`, `PROJECT_LINK_VISIBLE 1`.
- **Impact:** The active list contradicts persisted state until reload; pagination
  and result counts become misleading.
- **Recommended direction:** After a successful archive while
  `includeArchived` is false, remove the row; or re-run `load(true)` instead of
  patching state in place.

#### P2-02 — Project Activity does not refresh after a Project mutation

- **Severity:** P2
- **Files:** `apps/web/components/project-activity.tsx:68-73`;
  `apps/web/components/project-detail-actions.tsx:67`
- **Reproduction:** open an empty-activity Project detail; assign a MEMBER as
  Project Lead; wait for `PATCH 200` and 1.8 seconds.
- **Expected:** `PROJECT_LEAD_ASSIGNED` appears in the Activity feed without a
  full page reload.
- **Actual:** The Lead display updates, but the feed still says “No activity yet.”
  `ProjectActivity` loads only on mount; `router.refresh()` does not change its
  `[load]` dependency and no project event bus refetches it.
- **Evidence:** Browser probe: `PATCH_STATUS 200`; `ACTIVITY_BEFORE` and
  `ACTIVITY_AFTER` both `“还没有动态。”`; Lead section showed `Audit Member`;
  `STALE true`.
- **Impact:** The Activity section hides the user’s own lifecycle/Lead events
  until reload, undermining the Project Activity contract.
- **Recommended direction:** Emit a Project event after mutations and subscribe
  in `ProjectActivity`; or pass a revision/refresh key; or re-fetch after
  successful mutation.

### P3 — Minor / coverage / accessibility

#### P3-01 — Project list Tasks column omits completed count

- **Files:** `apps/web/components/project-manager.tsx:374-379`
- **Expected:** Contract §4.1 requires total/active/completed derived counts.
- **Actual:** UI shows only `{active} active / {total} total`; `completed` exists in
  the DTO but is not displayed.
- **Impact:** Required Project list information is missing.
- **Recommended direction:** Display total, active and completed (or all DTO
  counts) in the Tasks column.

#### P3-02 — Project filter is omitted from Task Manager active-filter state

- **Files:** `apps/web/components/research-task-panel.tsx:566-573`
- **Expected:** A Project-filtered empty result shows the filtered-empty message.
- **Actual:** `filters.projectId` is not included in `hasActiveFilters`, so the
  panel can show the unfiltered “empty workspace” copy.
- **Impact:** Misleading empty state during Project filtering.
- **Recommended direction:** Include `filters.projectId !== undefined`.

#### P3-03 — No Task-detail → Project navigation

- **Files:** `apps/web/components/task-detail.tsx:76-96`;
  `apps/web/components/task-detail-actions.tsx:346-364`
- **Expected:** Contract §10.2 requires navigation from Project to canonical Task
  detail and vice versa.
- **Actual:** Project → Task detail works; Task detail shows the Project selector
  only inside edit mode, and the Task Manager Project cell is plain text.
- **Impact:** One-way navigation; users cannot jump from a Task to its Project.
- **Recommended direction:** Show a Project badge/link in the Task detail header
  and link Project names in the Task Manager table.

#### P3-04 — Project detail has no explicit “Create task” action

- **Files:** `apps/web/app/w/[workspaceId]/projects/[projectId]/page.tsx:140-146`
- **Expected:** Contract §4.2 names a Create task action that pre-fills the
  Project.
- **Actual:** The section offers only “Open in Task Manager”; the create form is
  prefilled through the URL, but there is no explicit create action on Project
  detail.
- **Impact:** Partial contract/UX gap.
- **Recommended direction:** Add a Create task link/button pointing at the
  canonical Task Manager create flow with the Project preselected.

#### P3-05 — Project tables lack accessible names

- **Files:** `apps/web/components/project-manager.tsx:270`;
  `apps/web/app/w/[workspaceId]/projects/[projectId]/page.tsx:152`
- **Expected:** Acceptance §13.8 #57 requires accessible table names and headers.
- **Actual:** Headers and `scope` exist, but the Project list/detail tables have no
  `aria-label`, `aria-labelledby` or `<caption>`.
- **Impact:** Accessibility contract gap.
- **Recommended direction:** Add a labelled caption or `aria-label` to each new
  table.

#### P3-06 — Project list requests can resolve out of order

- **Files:** `apps/web/components/project-manager.tsx:54-87`
- **Expected:** Rapid search/archived toggles should render only the latest
  request.
- **Actual:** There is no request sequence token or abort; a slower earlier
  response can overwrite a newer result.
- **Impact:** Transiently wrong search/filter results.
- **Recommended direction:** Match the Task panel’s request-id/AbortController
  pattern.

#### P3-07 — Project cursor is not bound to Workspace/query context

- **Files:** `apps/web/lib/projects.ts:244-249`, `272-285`
- **Expected:** Cursor should be bound to the Workspace and relevant query
  context.
- **Actual:** Cursor contains only `archived/sortOrder/name/id`. Workspace
  predicates prevent cross-tenant leakage, but replaying a cursor with a different
  `q` or archived setting can skip/duplicate rows.
- **Impact:** API cursor correctness for non-UI clients.
- **Recommended direction:** Include a query-context hash and validate it.

#### P3-08 — Compatibility `listProjects` silently caps at 500

- **Files:** `apps/web/lib/projects.ts:518-534`
- **Expected:** Bounded but no silent truncation for pickers.
- **Actual:** It fetches at most five pages of 100; Projects beyond 500 are
  omitted from the Library/Paper pickers.
- **Impact:** Large Workspace picker incompleteness.
- **Recommended direction:** Continue pagination with a documented hard cap and a
  surfaced truncation signal, or give pickers dedicated paged endpoints.

#### P3-09 — Membership cleanup trigger performs a full Project table scan

- **Files:** `packages/db/prisma/migrations/20261208120000_project_manager_v1/migration.sql:109-119`
- **Expected:** Contract §6.8 says the `(workspaceId, leadMembershipId)` index
  supports the cleanup update.
- **Actual:** The trigger uses `WHERE "leadMembershipId" = OLD."id"` without the
  leading `workspaceId`. With 5,000 Projects, `EXPLAIN` showed a sequential scan;
  adding the Workspace predicate used
  `Project_workspaceId_leadMembershipId_idx`.
- **Impact:** Membership disable/delete cost scales with all Projects in the
  database.
- **Recommended direction:** Add `AND "workspaceId" = OLD."workspaceId"` to the
  trigger update, or add a standalone `leadMembershipId` index.

#### P3-10 — Same-value metadata PATCH emits duplicate Project activity

- **Files:** `apps/web/lib/projects.ts:695-716`, `820-828`
- **Expected:** `PROJECT_UPDATED` is emitted only when metadata actually changes.
- **Actual:** Supplying a field pushes its name into `changedFields` without
  comparing the current value, so repeating the same name/description/sort emits
  an event.
- **Impact:** Activity noise under idempotent retries or repeated saves.
- **Recommended direction:** Compare against the locked Project row and emit only
  for real changes.

#### P3-11 — Delete confirmation copy is stale

- **Files:** `apps/web/messages/en.json:266`, `apps/web/messages/zh.json:266`
- **Expected:** Copy should reflect deletion blocked by Tasks, Papers and Library
  references.
- **Actual:** It still says deletion is only allowed while the Project contains
  no papers.
- **Impact:** Misleading destructive-action copy.
- **Recommended direction:** Update both messages.

#### P3-12 — Project dates use UTC slices instead of local rendering

- **Files:** `apps/web/components/project-manager.tsx:382`;
  `apps/web/app/w/[workspaceId]/projects/[projectId]/page.tsx:102`
- **Expected:** §4.1 says the UTC instant is rendered locally.
- **Actual:** `updatedAt.slice(0, 10)` displays the UTC date directly.
- **Impact:** Wrong day near local midnight.
- **Recommended direction:** Use the existing locale-aware `TimeStamp`/formatter.

#### P3-13 — Global activity type filter omits Project events

- **Files:** `apps/web/app/api/activities/route.ts:12-36`
- **Expected:** A general Activity feed should know the new Project event
  vocabulary.
- **Actual:** `PROJECT_*` values are absent from the global `type` enum; filtering
  the global endpoint by a Project type returns 400 even though Project rows are
  returned unfiltered.
- **Impact:** Integration/API gap outside the Project-specific Activity endpoint.
- **Recommended direction:** Add the 11 Project types to the global filter enum.

#### P3-14 — Regression protection gaps

- **Files/tests:** `packages/db/tests/project-manager-migration.test.ts`;
  `apps/web/lib/projects.db.test.ts`;
  `apps/web/lib/research-tasks-project.db.test.ts`;
  `apps/web/tests/project-manager.spec.ts`;
  Task route tests.
- **Missing:** automated upgrade coverage, most concurrency races, route-level
  `projectId` tests, archive-row/activity-refresh browser tests, list
  search/pagination browser tests, and completed-count UI coverage.
- **Impact:** The defects in P2-01/P2-02 and the cleanup-index issue are not
  protected by the committed suite.
- **Recommended direction:** Add the specific tests named above.

---

## 13. Acceptance verdict

### **CONDITIONAL PASS**

- **P0:** 0
- **P1:** 0
- **P2:** 2
- **P3:** 14

The security, tenant-isolation, authorization, schema, migration, lifecycle,
concurrency and Activity-data contracts are satisfied. No unresolved P0/P1 defect
exists.

Conditional acceptance is justified. **Unconditional acceptance is not yet
justified** because the default active Project list can show an archived Project
(P2-01) and Project Activity stays stale after mutations (P2-02), and because the
P3 contract/accessibility/coverage gaps remain open.

**Project Manager V1 is ready for conditional acceptance, subject to remediation
of P2-01 and P2-02 and scheduling of the P3 items. It is not ready for
unconditional acceptance.**

---

## 14. Remaining limitations and recommended order

1. Fix P2-01 (remove archived row from the default list or reload the page data).
2. Fix P2-02 (refresh/invalidate Project Activity after mutations).
3. Fix P3-09 (Workspace predicate in the cleanup trigger) before large-scale
   membership operations.
4. Address the small contract/accessibility gaps: P3-01–P3-05, P3-07, P3-08.
5. Add the missing regression tests (P3-14).
6. Continue to treat the following as documented boundaries, not defects:
   - archived Project association/Lead freeze is service-enforced; direct
     database bypass is outside the approved DB-rule set;
   - a MEMBER Project Lead has no Task-assignment authority;
   - no `ProjectMember`, project roles, multi-lead, Project Journey node, time
     tracking, duplicate progress or duplicate Task ownership exists;
   - no independent acceptance beyond this report is claimed.

---

## 15. Audit constraints honored

- No application source was modified.
- No test was modified.
- No Prisma schema or migration was modified.
- No implementation defect was fixed.
- No file was staged, committed, pushed or merged.
- No reset, clean, stash or discard was performed.
- The only file created by this audit is this report.
- Pre-existing untracked `docs/product/` was preserved.

---

*End of independent acceptance audit.*
