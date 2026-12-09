# WF-3A — Remediation Implementation and Verification Report

**Document type:** Remediation implementation, disposition, and verification report
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Baseline HEAD:** `ddc0b4077e6eec54517aa1d2bc810e1efded67e8`
**Original independent audit:** `docs/architecture/WF-3A-INDEPENDENT-ACCEPTANCE-AUDIT.md` (unchanged)
**Status:** Remediation implemented and verified; **independent acceptance is not claimed**.

---

## 1. Executive summary

The original independent audit returned **FAIL** on two P1 cross-task
data-integrity defects and four P2 functional defects.

This remediation:

- fixed both P1 defects with entity-bound draft state, explicit target capture,
  operation generations, task-scoped remounts, and discard notices;
- fixed all four P2 findings;
- resolved or explicitly deferred every P3 finding;
- added durable regression coverage for the P1/P2 behavior, including persisted
  database assertions;
- preserved Workspace tenancy, canonical `ResearchTask` ownership, existing
  authorization predicates, and all product boundaries;
- introduced **no schema or migration changes**.

The implementation is ready for a **fresh independent acceptance audit**; it is
not itself an independent acceptance.

---

## 2. Repository state and preservation

| Item | Verified value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD at remediation start | `ddc0b4077e6eec54517aa1d2bc810e1efded67e8` |
| Original audit | `WF-3A-INDEPENDENT-ACCEPTANCE-AUDIT.md`, preserved unchanged |
| Implementation commit | `54e81e6a633555aaedc767e06a57ea2dd901c6e3` |
| Preserved untracked work | `T3-4A-SCOPE-AND-READINESS-REPORT.md`, `WF-0-PRODUCT-DECISION-REGISTER.md`, `WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md`, `docs/product/` |
| Schema/migration change | None |
| Development database | Read-only; remained at 54 migrations with no `JourneyPath` table |

No `git reset --hard`, `git clean`, stash, branch switch, rebase, merge into
`main`, force push, or history rewrite was performed.

---

## 3. P1 remediation

### 3.1 `WF3A-AUDIT-P1-01` — cross-task edit draft overwrite

**Root cause.** `TaskDetailActions` kept `editing` and all draft fields when the
selected `task` prop changed. The save request used the newly selected
`task.id` with the old task's field state. A visual remount alone would not have
fixed stale asynchronous completions.

**Implementation.**

- Added explicit draft ownership:
  - `draftTaskId` state identifies the task the current draft belongs to.
  - `currentTaskIdRef` and `previousTaskIdRef` make async completions compare
    against the current selection synchronously.
  - `operationIdRef` invalidates pending operations after a task switch.
- A task-id change now:
  - invalidates pending operations;
  - closes the edit form;
  - resets title/description/priority/due to the new task;
  - resets `draftTaskId` to the new task;
  - displays an explicit “unsaved draft discarded” notice when a draft existed.
- Save uses `draftTaskId`, not the current `task.id`, and aborts if the draft
  target no longer matches the current selection.
- Assignment/transition/archive operations capture their target task ID and
  ignore responses whose operation generation was invalidated by a switch.
- `TaskDetailActions` is intentionally not keyed by task ID so the explicit
  discard notice survives the switch; state safety comes from the target/ref
  logic above, not only a visual remount.
- A static note tells users that drafts are discarded when switching tasks.

**Files:** `apps/web/components/task-detail-actions.tsx`,
`apps/web/components/task-detail.tsx`, `apps/web/messages/en.json`,
`apps/web/messages/zh.json`.

**Regression coverage:** `apps/web/tests/task-draft-safety.spec.ts` covers
A → B, A → B → A, pending save during switching, failure/retry, and persisted
database assertions.

### 3.2 `WF3A-AUDIT-P1-02` — cross-task deliverable submission

**Root cause.** The deliverable form's local draft state survived task selection
changes, while submission used the newly selected `taskId`.

**Implementation.**

- Added `draftTaskIdRef`, `currentTaskIdRef`, and `operationIdRef`.
- A task-id change clears the draft, kind, anchor selections, error/submitted
  state, and invalidates pending work.
- Submission uses the captured originating task ID, never a newly selected ID.
- Responses are ignored unless the operation generation and current task still
  match.
- The detail tree keys the deliverables/dependency/discussion/activity
  components by task ID as a second structural safeguard.
- A static discard note is shown in the form.

**Files:** `apps/web/components/research-task-deliverable-form.tsx`,
`apps/web/components/task-deliverables.tsx`,
`apps/web/components/task-detail.tsx`, `apps/web/messages/*.json`.

**Regression coverage:** pending submission during task switching verifies the
deliverable is created on the **source** task and never on the target.

---

## 4. P2 remediation

### 4.1 `WF3A-AUDIT-P2-01` — cross-surface stale state

- Added `TaskDetailLive`, a client boundary around the server-rendered detail
  that subscribes to task-change events from the panel and calls
  `router.refresh()`.
- Extended the event contract with `source` and optional `taskId`:
  - panel-originated events are ignored by the panel listener to avoid duplicate
    self-reloads;
  - detail-originated events are ignored by `TaskDetailLive` because detail
    actions already refresh directly.
- The panel, detail actions, dependency editor, deliverable form, and withdraw
  control all use the explicit source-aware event.
- The selected task, URL state, filters, and view are preserved.

**Files:** `apps/web/components/task-detail-live.tsx`,
`apps/web/lib/research-task-events.ts`,
`apps/web/components/research-task-panel.tsx`,
`apps/web/components/task-detail-actions.tsx`,
`apps/web/components/task-dependency-editor.tsx`,
`apps/web/components/task-deliverable-controls.tsx`,
`apps/web/app/w/[workspaceId]/work/tasks/page.tsx`.

**Regression coverage:** `task-draft-safety.spec.ts` verifies a list-view
transition updates the selected detail to `进行中`.

### 4.2 `WF3A-AUDIT-P2-02` — activity DTO/UI contract mismatch

- Added `apps/web/lib/research-task-activity-contract.ts` with one explicit
  actor-bearing item type and a normalizer for:
  - the task-scoped endpoint (`actor: { id, name, formerMember }`);
  - the legacy global endpoint (`actorId`/`actorNameSnapshot`).
- The UI now displays `activity.actor.name` and `formerMember`.
- The server no longer emits the English `"Former member"` fallback; an
  unavailable name is empty and the client localizes it.
- Added contract tests and a browser assertion that owner/member actions show
  the actual actor.

**Files:** `apps/web/lib/research-task-activity-contract.ts`,
`apps/web/lib/research-task-activity-contract.test.ts`,
`apps/web/lib/research-tasks.ts`,
`apps/web/components/research-task-activity.tsx`,
`apps/web/tests/task-manager.spec.ts`.

### 4.3 `WF3A-AUDIT-P2-03` — archived-task discussion failure

- The canonical TASK discussion anchor still requires `archivedAt: null`; no
  canonical authorization was weakened.
- The detail now hides `DiscussionThread` for archived tasks and shows an
  explicit `archivedDiscussionUnavailable` message instead of a failing loader.
- Active-task discussions are unchanged.
- Archive mutation remains server-rejected by the canonical discussion route.

**Files:** `apps/web/components/task-detail.tsx`,
`apps/web/messages/en.json`, `apps/web/messages/zh.json`,
`apps/web/tests/task-manager.spec.ts`.

### 4.4 `WF3A-AUDIT-P2-04` — silent deliverable/dependency truncation

- Added accurate totals to `ResearchTaskDto` via relation `_count`
  (`deliverableTotal`, `blockedByTotal`, `blocksTotal`) without a schema change.
- Added bounded cursor pages:
  - `GET /api/w/[ws]/research-tasks/[taskId]/deliverables?cursor&limit`
    returns `{ items, nextCursor, limit, total }`;
  - `GET /api/w/[ws]/research-tasks/[taskId]/dependencies?direction=blockedBy|blocks&cursor&limit`
    returns a directional page. The existing no-query summary remains
    backward-compatible.
- Added `TaskDeliverables` with first-page rendering, load-more, accurate
  totals, withdrawal for every loaded record, and the existing submission form.
- Extended `TaskDependencyEditor` with independent pages for both directions,
  load-more, accurate totals, and the same canonical add/remove routes.
- The table now displays true totals rather than capped array lengths.
- Additional server page queries occur only when a task is selected.

**Files:** `apps/web/lib/research-tasks.ts`,
`apps/web/lib/research-task-ui.ts`,
`apps/web/components/task-deliverables.tsx`,
`apps/web/components/task-dependency-editor.tsx`,
`apps/web/components/task-detail.tsx`,
`apps/web/components/research-task-panel.tsx`,
`apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/route.ts`,
`apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/route.ts`,
`apps/web/app/w/[workspaceId]/work/tasks/page.tsx`.

**Regression coverage:**

- DB test with 25 deliverables and 13 dependencies verifies page 1/2 totals,
  cursors, unique rows, and accurate DTO totals.
- Route tests verify page query parsing and malformed input.
- Playwright verifies 25 deliverables and 25 dependencies are discoverable
  through load-more and that the table shows the true `25` counts.

---

## 5. P3 dispositions

| Finding | Disposition | Detail |
|---|---|---|
| P3-01 pagination not URL-persisted | **Deferred** | Cursor restoration requires a multi-page reload design; the page/filter/task selection state remains shareable. Corrected in the report rather than fabricating a partial cursor URL. |
| P3-02 member options unbounded | **Deferred** | A large-team member picker needs a searchable directory endpoint/product decision. Adding a silent hard cap would hide assignable members. |
| P3-03 archive idempotent 200 | **Documented, not changed** | The existing canonical archive service is intentionally idempotent and creates no activity on re-archive. The implementation report's blanket “writes rejected” wording is corrected here. |
| P3-04 private resources in deliverable picker | **Fixed** | `loadResearchTaskAnchorOptions` now offers only `WORKSPACE` papers/annotations, matching the canonical deliverable validator. DB regression added. |
| P3-05 activity cursor not task-bound | **Deferred** | Existing activity cursor contract; every page is re-authorized against the task and Workspace. Hardening is separate. |
| P3-06 search wildcard/no FTS index | **Deferred** | No schema/index change was justified; wildcard behavior is consistent between list and progress. Documented as a search-semantics/scale limitation. |
| P3-07 accessibility gaps | **Partially fixed** | The table now has a localized accessible name. Focus/escape restoration and full screen-reader coverage remain a follow-up. |
| P3-08 duplicate event fetches / unconditional anchors | **Partially fixed** | Source-aware events remove panel self-reload and duplicate detail refresh. Lazy anchor loading remains a larger UX/API change. |
| P3-09 legacy `/tasks` empty Actions column | **Fixed** | The Actions header/cell is rendered only when a task base path exists. |
| P3-10 missing regression coverage | **Fixed** | New P1/P2/P3 coverage listed in section 6. |
| P3-11 activity fallback English | **Fixed** | The contract carries an empty name and the UI localizes it. |
| P3-12 selected task beyond first page invisible | **Deferred** | Detail selection works by URL; adding a task focus/backfill query is a separate UX enhancement. |

---

## 6. Verification

All commands were run from `/home/mehd/Researcher_Lab/paper-viewer`.
Disposable databases `wf3a_remediation_test` (and a temporary performance
dataset inside it) were used and dropped. The development database was not
mutated.

| Check | Result |
|---|---|
| Core tests | 17 files, **156 passed** |
| DB tests | 14 files, **90 passed / 178 skipped** |
| Web tests | 140 files, **1171 passed / 260 skipped** |
| Type checking / lint | core, storage, db, web **passed** |
| Prisma validate | **valid** |
| Migrations | **60 found; up to date** |
| Migration diff | **empty** |
| Production build | **succeeded**; `/w/[workspaceId]/work/tasks` present |
| Targeted Task/Journey/Discussion DB + Journey route | **58 passed** (14 + 24 + 7 + 13) |
| Playwright WF-3A draft safety | **8 passed** |
| Playwright task manager + existing tasks + board + Journey | **26 passed** |
| `git diff --check` | clean |

### 6.1 New durable regression coverage

- `tests/task-draft-safety.spec.ts`:
  - edit draft discarded on A → B;
  - A → B → A and reload;
  - deliverable draft cleared and target-only submission;
  - list mutation refreshes detail;
  - 25 deliverables / 25 dependencies load-more and true table counts;
  - pending save during switch targets source;
  - failed save retry;
  - pending deliverable during switch targets source.
- `tests/task-manager.spec.ts`:
  - actual activity actor display;
  - archived discussion explicit unavailable message;
  - existing table/search/selection/foreign/mobile coverage.
- `lib/research-tasks.db.test.ts`:
  - 25/13 page cursor and totals;
  - WORKSPACE-only deliverable anchor filtering.
- `lib/research-task-activity-contract.test.ts`:
  - task DTO and legacy global activity normalization.
- Route tests for both paginated endpoints.

### 6.2 Pagination performance

On a seeded 200-deliverable / 200-dependency task (disposable database, warm
request after initial compile):

| Request | Result |
|---|---|
| Deliverables `limit=100` | **~36–66 ms**, 31,157 bytes, `total=200`, 100 items, next cursor |
| Dependencies `blockedBy&limit=100` | **~31–49 ms**, 14,781 bytes, `total=200`, 100 items, next cursor |
| Malformed cursor | `400` |

All page sizes are capped at 100; totals and next cursors are explicit.

---

## 7. Security and data-integrity review

- Workspace-authoritative routing and all existing authorization predicates
  remain unchanged.
- New paginated routes resolve the route Workspace and re-verify the task in
  that Workspace before reading rows.
- Deferred/FAIL-safe behavior is preserved for archived tasks, archived
  Workspaces, foreign Workspace IDs, foreign task IDs, and activity anchoring.
- P1 forms now bind drafts and mutations to the originating task ID; a pending
  operation cannot retarget a new selection.
- Activity actor contract contains no new content; metadata remains allowlisted.
- Deliverable anchor options now match the canonical `WORKSPACE`-only validation
  rather than offering unusable private anchors.
- No duplicate Task/Project/Deliverable model, no schema change, and no
  authorization weakening.

---

## 8. Remaining limitations / deferred work

1. URL cursor persistence (P3-01).
2. Large-team searchable member directory (P3-02).
3. Archive re-archive idempotency remains intentionally accepted (P3-03).
4. Activity cursor task/viewer binding (P3-05).
5. Search wildcard semantics and FTS/trigram index (P3-06).
6. Focus/escape restoration and full screen-reader coverage (P3-07).
7. Lazy anchor/member loading; residual event-driven refresh queries (P3-08).
8. Task focus/backfill for a selected task beyond the first bounded page
   (P3-12).
9. The L1b Task Manager principal remains unimplemented; the interface is not
   the principal.
10. Project Manager, task-project association, time tracking, knowledge graph,
    and AI remain outside WF-3A.

---

## 9. Independent re-audit acceptance criteria

A fresh independent audit should verify at least:

1. **P1 safety:** edit and deliverable drafts cannot write to a newly selected
   task under A → B, A → B → A, rapid selection changes, pending save,
   pending deliverable submission, reload/re-entry, or failure/retry.
2. **P2-01:** list/board mutations refresh status/assignee/dependency and
   deliverable state in the selected detail without an event loop.
3. **P2-02:** activity actor names are correct for task-scoped and legacy
   activity responses; former members are labelled without English leakage.
4. **P2-03:** archived task detail shows an explicit unavailable discussion
   state and no failing loader; canonical anchor authorization is unchanged.
5. **P2-04:** >20 deliverables and >10 dependencies are discoverable and
   withdrawable/removable; totals in the DTO/table are accurate; pagination is
   bounded and cursor-validated.
6. **Security:** foreign Workspace/task IDs, member/assignee/admin boundaries,
   private anchors, archived Workspace writes, and activity tenant isolation
   still fail closed.
7. **Regression:** core, db, web, targeted DB, lint, Prisma validation/migration
   parity, production build, and all relevant Playwright suites pass.

---

## 10. Audit-report immutability

`docs/architecture/WF-3A-INDEPENDENT-ACCEPTANCE-AUDIT.md` was not modified. Its
original FAIL findings remain the historical evidence against which this
remediation is measured.

---

*End of remediation report.*
