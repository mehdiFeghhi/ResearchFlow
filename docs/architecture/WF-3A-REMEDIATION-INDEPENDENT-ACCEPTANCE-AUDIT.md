# WF-3A — Remediation Independent Acceptance Audit

**Document type:** Fresh independent acceptance audit (read-only; no fixes implemented)
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Audited HEAD / upstream:** `1cdbde432ddad55ae073100b9dde09854b82d77e` / equal
**Remediation commit:** `5c9dca6a16a438d7fab58d2c85dbb52f9f77ce99`
**Evidence commit:** `1cdbde432ddad55ae073100b9dde09854b82d77e`
**Verdict:** **PASS**

---

## 1. Executive verdict

**PASS — WF-3A is accepted.**

The two original P1 wrong-entity data-integrity defects are independently
verified fixed. The fix is not only a visual remount: drafts and mutations carry
an explicit originating task ID, task switches invalidate pending operation
generations, async completions are ignored after a switch, and persisted
database state was inspected after every attack scenario.

All four original P2 defects are independently verified fixed:

- cross-surface list/board/detail refresh is bidirectional and source-aware;
- task-scoped and legacy activity actors render correctly, including localized
  departed-member fallbacks;
- archived task detail shows an explicit unavailable-history state while the
  canonical TASK discussion anchor still rejects archived tasks;
- deliverables and dependencies are fully discoverable through bounded cursor
  pages with accurate totals, and records beyond the old 20/10 limits can be
  withdrawn/removed.

Tenant isolation, role boundaries, archived-state enforcement, private-anchor
filtering, canonical task ownership, and Journey task navigation remain intact.
No new P0, P1, or P2 defect was found.

The deferred P3 items remain genuine bounded UX/scale limitations. None
undermines the approved small-team use case or a mandatory acceptance criterion.

One non-reproducible committed-test flake was observed once and is recorded as a
test-harness hydration-timing observation (P3-N1), not a product defect. It
passed in isolation (8/8) and on a repeated combined run (26/26).

---

## 2. Git baseline and working-tree status

Verified before and after the audit:

| Item | Verified value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `1cdbde432ddad55ae073100b9dde09854b82d77e` |
| Upstream | `origin/feat/t3-3-chunk-persistence` at the same SHA |
| Local/upstream divergence | `0 0` |
| Remediation commit present | `5c9dca6a16a438d7fab58d2c85dbb52f9f77ce99` |
| Evidence commit present | `1cdbde432ddad55ae073100b9dde09854b82d77e` |
| Tracked working-tree diff | Empty |
| `git diff --check` | Clean |
| Preserved untracked work | `T3-4A-SCOPE-AND-READINESS-REPORT.md`, `WF-0-PRODUCT-DECISION-REGISTER.md`, `WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md`, `docs/product/` |
| Schema/migration change in remediation | None (`git show --stat 5c9dca6` has no schema or migration file) |

No reset, clean, stash, branch switch, rebase, commit, or push was performed.

### 2.1 Remediation diff reviewed

The remediation commit changes 26 files: task/detail/form components, task
pagination routes, activity contract and UI, event contract, localization,
Task Manager tests, DB tests, and one Playwright draft-safety suite. The
follow-up evidence commit adds only the remediation report and preserves the
original audit.

### 2.2 Original audit preservation

`docs/architecture/WF-3A-INDEPENDENT-ACCEPTANCE-AUDIT.md` is byte-identical to
the committed historical evidence:

```text
working tree: a87564aaf05f4f6027f95629bbda0f57214ef01ab5911fc81aed6e83256e7ba4
HEAD:         a87564aaf05f4f6027f95629bbda0f57214ef01ab5911fc81aed6e83256e7ba4
```

The original FAIL report was not modified.

---

## 3. Mandatory P1 re-audit

### 3.1 `WF3A-AUDIT-P1-01` — cross-task edit draft overwrite

**Result: VERIFIED FIXED**

Implementation inspected:

- `apps/web/components/task-detail-actions.tsx` keeps `draftTaskId`,
  `currentTaskIdRef`, `previousTaskIdRef`, and `operationIdRef`.
- A task-id change invalidates the operation generation, closes the editor,
  clears busy/error state, resets all fields from the new task, and shows the
  localized “unsaved draft discarded” notice when a draft existed.
- Save uses `draftTaskId` and aborts if it no longer matches the current task.
- Assignment/transition/archive capture the target task ID and ignore responses
  whose generation was invalidated.
- The edit component is intentionally not keyed by task ID so the discard
  notice survives the switch; safety comes from the explicit target/generation
  logic, not only visual remounting.
- The detail’s deliverable/dependency/discussion/activity subtrees are keyed by
  task ID as a second structural safeguard.

Independent browser + database scenarios (all passed):

| Scenario | Independent evidence |
|---|---|
| A → edit → B → save | After navigation, B’s edit form is absent and the discard notice is visible. DB: A and B titles unchanged. |
| A → edit → B → A → save | The draft does not return to A; the reopened editor shows A’s server title. After save and reload, A and B are unchanged. |
| A → edit → B while save is pending | PATCH delayed 1.2 s. DB: the pending title persisted on **A**; B remained unchanged. The new detail showed B, not a stale response. |
| Failure → switch → retry | First PATCH forced to 500. After the error, switching to B discarded the draft; returning to A showed no stale edit form and DB remained unchanged. |
| Navigate away/back and reload | The source and target titles remained correct after reload; no draft state survived. |

Acceptance condition met: no draft originating on A mutated B; no stale
response overwrote the newly selected task; reload state is correct.

### 3.2 `WF3A-AUDIT-P1-02` — cross-task deliverable submission

**Result: VERIFIED FIXED**

Implementation inspected:

- `apps/web/components/research-task-deliverable-form.tsx` binds the draft with
  `draftTaskIdRef` and captures the target at submit time.
- A task change clears kind, anchor selections, text, error/submitted state and
  invalidates pending operations.
- Submission uses the captured source task ID; a response is ignored unless the
  operation generation and current task still match.
- The detail keys the deliverable/dependency/discussion/activity components by
  task ID.
- The server routes continue to resolve the route Workspace, re-verify the task
  in that Workspace, and re-apply canonical submission/withdrawal authorization.

Independent browser + database scenarios (all passed):

| Scenario | Independent evidence |
|---|---|
| A → fill deliverable → B → submit | On B the text area is empty. Submitting B’s own text creates exactly one deliverable on B; none on A. |
| A → submit pending → B | POST delayed 1.2 s. DB: the deliverable was created on **A**; B received none; B’s form stayed empty. |
| A → submit → switch before response | Same delayed response test; the stale response did not update B’s list or show a success message on B. |
| Failure → switch → retry | First POST forced to 500. The draft was discarded on switch; a fresh retry created the deliverable only on A, with none on B. |
| Reload both tasks | Persisted ownership matched the source task for every successful submission. |

Acceptance condition met: deliverables never attached to the non-originating
task; no stale response contaminated another task’s UI; DB ownership matched the
source task.

---

## 4. Mandatory P2 re-audit

### 4.1 `WF3A-AUDIT-P2-01` — cross-surface stale state

**Result: VERIFIED FIXED**

Implementation inspected:

- `task-detail-live.tsx` subscribes to task-change events and calls
  `router.refresh()` for `panel`/`external` events.
- The event contract carries `source`.
- The panel ignores `panel` events (it already reloaded itself) and reloads on
  `detail`/`external` events.
- Detail-originated mutation components call `router.refresh()` directly and
  emit `detail`; the detail boundary ignores them, preventing a self-refresh
  loop.

Independent browser evidence (24-test probe):

- Detail → start → switch to table: the selected row changed to `IN_PROGRESS`
  and the detail showed `进行中`.
- List → mark blocked: the detail changed to `受阻`.
- Board → start: the detail changed to `进行中`.
- Detail → complete: the board card changed to `DONE`.
- No refresh loop or repeated flicker was observed; the panel’s source filter
  prevents panel self-reload duplication.

No panel-only refresh was accepted: both directions were exercised.

### 4.2 `WF3A-AUDIT-P2-02` — activity actor DTO mismatch

**Result: VERIFIED FIXED**

Implementation inspected:

- `research-task-activity-contract.ts` defines one normalized actor-bearing
  item and normalizes both:
  - task-scoped `actor: { id, name, formerMember }`;
  - legacy `actorId` / `actorNameSnapshot`.
- `research-task-activity.tsx` renders `actor.name`, adds a localized
  former-member suffix, and localizes an empty-name fallback.
- The server no longer emits the English `"Former Member"` fallback.

Independent API and browser evidence:

- Task-scoped API returned the live owner as
  `actor: { id: <owner>, name: <owner name>, formerMember: false }`.
- A departed actor returned `id: null`, immutable snapshot name, and
  `formerMember: true`.
- A missing snapshot returned `name: ""` and `formerMember: true`.
- Task feed rendered the live owner without a former-member suffix.
- The departed row rendered `Departed Auditor (已离开成员)`.
- The missing-name row rendered the localized `已离开的成员` fallback, not
  English.
- The legacy `/tasks` surface and `/api/activities` response also rendered and
  exposed real `actorId` / `actorNameSnapshot` values.

No actor was misattributed as a former member when the actor was available.

### 4.3 `WF3A-AUDIT-P2-03` — archived task discussion

**Result: VERIFIED FIXED**

Implementation inspected:

- `task-detail.tsx` hides `DiscussionThread` for archived tasks and renders the
  explicit `archivedDiscussionUnavailable` message.
- `discussions.ts` still resolves a canonical TASK anchor only when
  `archivedAt: null`; no new archived-anchor path was added.
- Direct archived discussion read and write both return
  `404 DISCUSSION_ANCHOR_NOT_FOUND`.

Independent browser evidence:

- Archived task detail showed `已归档任务的讨论历史不可用。`.
- No `无法加载讨论。` error or failing loader was rendered.
- Active task discussion rendered normally with no unavailable message.
- Active TASK discussion read returned `200`.

This is an explicitly unavailable history state, not a silent failure, and
canonical authorization was not weakened.

### 4.4 `WF3A-AUDIT-P2-04` — silent deliverable/dependency truncation

**Result: VERIFIED FIXED**

Implementation inspected:

- `ResearchTaskDto` now carries `deliverableTotal`, `blockedByTotal`, and
  `blocksTotal` from relation `_count`.
- `GET /api/w/[ws]/research-tasks/[taskId]/deliverables?cursor&limit` returns
  `{ items, nextCursor, limit, total }`.
- `GET /api/w/[ws]/research-tasks/[taskId]/dependencies?direction=blockedBy|blocks&cursor&limit`
  returns a directional page; the legacy no-query summary still works.
- Both endpoints cap page size at 100 and reject malformed cursors with `400`.
- `TaskDeliverables` and `TaskDependencyEditor` provide first-page rendering,
  load-more, accurate “showing X / Y” text, and action controls for every loaded
  record.
- The table uses true totals, not capped array lengths.

Independent API evidence with 200 deliverables, 200 blocked-by dependencies, and
25 blocking dependencies:

| Check | Result |
|---|---|
| Deliverables `limit=100` | 2 pages, 200 unique IDs, `total=200`, no duplicates/omissions |
| Dependencies `blockedBy` | 2 pages, 200 unique dependency IDs, `total=200` |
| Dependencies `blocks` | 1 page, 25 unique IDs, `total=25` |
| Malformed cursor | `400 INVALID_INPUT` |
| Oversized `limit=101` | `400 INVALID_INPUT` |
| Invalid direction | `400 INVALID_INPUT` |
| Member read page | `200` |
| Outsider / foreign task or Workspace | `404` |
| Archived task pages | Readable (`200`), totals correct |

Independent stability evidence:

- Page 1 with 5 records was fetched; a new deliverable was added and a remaining
  record was removed before page 2.
- Page 2 returned no duplicate and did not contain the newly added (newer)
  record; the union contained exactly the four surviving original records.
- A fresh first page included the added record and reported the updated total.
- Thus traversal remains stable through add/remove churn without duplicate or
  silently omitted surviving rows.

Independent UI evidence:

- Volume task showed `显示 20 / 200`; nine load-more clicks produced 200 rows and
  the load-more control disappeared.
- Blocked-by section showed `显示 20 / 200` and reached 200 rows.
- Blocking section showed `显示 20 / 25` and reached 25 rows.
- Table row showed `200 个前置 / 25 个后续` and a deliverable count of `200`.
- On a 25/25 task, a record beyond the old 20 limit was withdrawn and the DB
  status became `WITHDRAWN`.
- A dependency beyond the old 10 limit was removed and the API total dropped to
  `24`.
- Archived task lists were readable but had no submit, withdraw, or dependency
  editing controls.

No silent truncation remains. Counts, discovery, and actions are complete for
the loaded and paginated records.

---

## 5. P3 disposition review

| Finding | Disposition | Independent rationale |
|---|---|---|
| P3-01 list pagination not URL-persisted | **DEFERRED — ACCEPTABLE** | Browser confirmed load-more changes 50 → 100 rows while the URL is unchanged, and reload returns to 50. This is a share/refresh UX limitation, not data loss. A URL cursor design can be a separate enhancement. |
| P3-02 member options unbounded | **DEFERRED — ACCEPTABLE** | Source review confirms `loadResearchTaskMemberOptions` still queries all ACTIVE memberships without `take`. It is owner/admin-only data in the current Workspace, a performance/scaling risk, not a tenancy or integrity defect. A searchable member directory is a product/architecture follow-up. |
| P3-03 re-archive idempotent 200 | **DEFERRED — ACCEPTABLE** | Direct owner re-archive of an archived task returned `200` and added no activity. The remediation report now documents this instead of claiming all writes are rejected. It is an idempotent no-op, not a state mutation. |
| P3-04 private resources in deliverable picker | **VERIFIED FIXED** | The picker offered the WORKSPACE paper and not the PRIVATE paper. A direct POST with the private paper ID returned `404 DELIVERABLE_ANCHOR_NOT_FOUND`; the public paper POST returned `201`. Picker and canonical validator now agree. |
| P3-05 activity cursor not task/viewer-bound | **DEFERRED — ACCEPTABLE** | Source review confirms the cursor remains a position token, while every page re-authorizes Workspace and task. No cross-tenant leak; hardening is separate. |
| P3-06 search wildcard semantics / no FTS index | **DEFERRED — ACCEPTABLE** | Source review shows parameterized `contains` search and no new FTS/trigram index. Exact-query list/progress parity held (200 = 200); the query path is a scale limitation, not an acceptance blocker. |
| P3-07 accessibility gaps | **PARTIALLY FIXED / DEFERRED — ACCEPTABLE** | The table now has the localized accessible name `研究任务`, verified by role query. Focus restoration, Escape behavior, and full screen-reader/axe coverage remain unverified/unimplemented. No accessibility acceptance is claimed beyond the table name; 390 px page overflow was 0. |
| P3-08 eager anchors / duplicate event fetches | **PARTIALLY FIXED / DEFERRED — ACCEPTABLE** | Source-aware events remove panel self-reload and detail self-refresh duplication; P2-01 browser probes showed no loop. Anchors/member options are still loaded on page render when no task is selected. Residual eager work is bounded (200/500 anchors) and non-blocking. |
| P3-09 legacy `/tasks` empty Actions column | **VERIFIED FIXED** | Browser verified the legacy table has no `操作` header and no `打开` action links when `taskBasePath` is absent. |
| P3-10 missing regression coverage | **VERIFIED FIXED** | New P1/P2/P3 DB, contract, route, and Playwright coverage exists and was executed independently. |
| P3-11 English activity fallback | **VERIFIED FIXED** | Missing-name activity rendered the localized Chinese fallback; the server no longer emits the English string. |
| P3-12 selected task beyond first page invisible | **DEFERRED — ACCEPTABLE** | Browser verified a selected older task opens its detail while no table row exists in the first bounded page. It is a list-context limitation, not a data or authorization defect; a focus/backfill query is a separate UX enhancement. |

Documentation accuracy: the remediation report explicitly corrects the prior
overstatements for URL pagination, member bounds, archive semantics, and
cross-surface refresh. The original audit remains the unchanged historical
record.

---

## 6. Regression and tenant-isolation results

### 6.1 Security and tenancy

Independent probes confirmed:

| Check | Result |
|---|---|
| Owner reads own Workspace tasks | `200` |
| Owner reads secondary member Workspace | `200` |
| Owner reads foreign Workspace (no membership) | `404` |
| Outsider reads target Workspace list/detail/activity/deliverables/dependencies | `404` |
| Outsider opens a foreign task detail page | No `task-detail`, no foreign title |
| Member reads task detail | `200` |
| Member PATCH owner-created task | `403` |
| Member transition unassigned/non-created task | `403` |
| Member assignment / dependency / deliverable / archive attempt | `403` |
| Assigned member transition | `200` |
| Assigned member submit deliverable | `201` |
| Assigned member PATCH details / manage dependencies | `403` |
| ADMIN edit / assign | `200` |
| ADMIN foreign Workspace | `404` |
| Archived task PATCH / transition / dependency / deliverable | `409` |
| Archived Workspace task creation | `403` |
| Archived Workspace read | `200` |

### 6.2 Archived state, canonical ownership, visibility

- Archived Workspace is read-only server-side, not only by UI hiding.
- Archived tasks remain readable history; every mutation probe returned `409`.
- Canonical TASK discussion authorization still requires `archivedAt: null`.
- Private papers are excluded from the deliverable picker and rejected by the
  canonical anchor validator.
- WORKSPACE papers are accepted by the canonical validator.
- Dependency and deliverable pagination re-verify the route Workspace and task.
- Journey task nodes resolve to
  `/w/<workspaceId>/work/tasks?task=<taskId>` and open the same task detail.
- No cross-Workspace or cross-task resource exposure was found.

### 6.3 Search, pagination, boundaries

- Exact-title search: list 200 / progress 200.
- Percent-containing query: list/progress parity; no new index/semantic change.
- Task-list load-more remains client-only (P3-01).
- Deliverable/dependency cursors are bounded, malformed input is `400`, and
  subsequent pages are re-authorized.
- No duplicate or omitted surviving records under add/remove churn.
- Selected-task-beyond-first-page behavior remains documented P3-12.

---

## 7. Browser and UX verification

Independent Playwright was used, not only the committed specs. Verified:

- Table → selected task → edit → save.
- Board → selected task → status changes; list and board → detail refresh and
  detail → list/board refresh.
- Switching tasks with a dirty edit form and a dirty deliverable form.
- Switching tasks while PATCH/POST requests are pending.
- Save/submit failure followed by a switch and a fresh retry.
- Deliverable load-more to 200 and withdrawal beyond the old 20 limit.
- Dependency load-more in both directions and removal beyond the old 10 limit.
- Activity actor rendering for live, departed, and missing-snapshot actors on
  the task and legacy surfaces.
- Archived task detail and explicit archived-discussion state.
- Journey node → canonical task detail.
- Workspace switch from the UI.
- Foreign task/Workspace denial.
- 390 px viewport: page-level horizontal overflow measured `0`.
- Legacy `/tasks` table name and absent Actions column.

No stale task identity, wrong-task write, duplicate event loop, misleading
success on a switched task, or inaccessible required control was observed.

**Accessibility scope:** only the localized table accessible name and basic
keyboard/role selectors were verified. A full focus-order, Escape, screen-reader,
and axe audit was not performed; that remains P3-07.

---

## 8. Automated verification

All commands ran from `/home/mehd/Researcher_Lab/paper-viewer` against the
audited HEAD. Database suites used disposable databases.

| Check | Exact independent result |
|---|---|
| Core tests | 17 files, **156 passed** |
| DB package tests, DB-gated with disposable suite DB | 26 files passed plus 1 correctly-named upgrade DB test; **267 passed** + **1 passed** upgrade = 268 tests |
| Web tests, full DB-gated | 170 files, **1431 passed, 0 skipped** |
| Targeted Task/Journey/Discussion DB + Journey route | **58 passed** (14 + 24 + 7 + 13) |
| Type checking / lint | core, storage, db, web **passed** |
| Prisma validate | **valid** |
| Migrations on disposable DB | **60 found; up to date** |
| Migration diff | **empty** |
| Production build | **succeeded**; `/w/[workspaceId]/work/tasks` present |
| Independent Playwright probe | **24 passed / 24** |
| Committed Playwright (draft safety, task manager, tasks, board, Journey) | **26 passed / 26** |
| `git diff --check` | **clean** |

### 8.1 Skipped tests and environment notes

- A first packages/db run without DB test variables matched the historical
  baseline (`90 passed / 178 skipped`); this is expected gating, not a failure.
- When all DB-gated variables were enabled, the full packages/db run passed 267
  tests. One upgrade suite was initially pointed at a suite DB whose name did
  not contain the safety-required `p3t01_upgrade`; its own guard failed closed.
  After creating the correctly named disposable upgrade DB, the test passed
  (1/1). This was test-environment setup, not a product failure.
- The full web run with DB gates enabled had **no skipped tests** (1431 passed).
- One combined committed Playwright run had one non-reproducible failure in
  `task-draft-safety.spec.ts` (“a list mutation refreshes the selected detail”):
  the view-toggle click did not take effect before the assertion. The same spec
  passed 8/8 in isolation, and the combined 26-test run passed on repeat. This is
  recorded as P3-N1 (hydration/timing test robustness), not a product
  data-integrity defect.

---

## 9. Database safety evidence

| Item | Evidence |
|---|---|
| Development DB | `paper_viewer_l1a09_e2e` remained at **54 migrations**, **0** tasks, **0** deliverables before and after the audit |
| Disposable app DB | `wf3a_reaudit_test`, created from migrations, seeded only for independent probes, then dropped |
| Disposable suite DB | `wf3a_reaudit_suite_test`, created from migrations, used for DB-gated suites, then dropped |
| Disposable upgrade DB | `wf3a_reaudit_p3t01_upgrade_test`, created/migrated for the destructive upgrade test, then dropped |
| No schema/migration edits | Confirmed in the remediation commit stat and final `git status` |
| No development DB migration/reset | Confirmed by unchanged migration count and zero task/deliverable rows |
| Cleanup | All `wf3a_reaudit%` databases removed; temporary scripts/specs removed |

The 200-deliverable / 200-dependency volume and all independent browser probes
ran only against `wf3a_reaudit_test`.

---

## 10. New findings

### P3-N1 — Committed draft-safety view-toggle test can race hydration

- **Severity:** P3 (test robustness; no product/data impact reproduced)
- **Where:** `apps/web/tests/task-draft-safety.spec.ts`, “a list mutation
  refreshes the selected detail”
- **Observation:** In one combined five-spec run, the `列表` click was accepted
  by Playwright but did not change the view before the row assertion. The table
  remained selected. The test has no explicit wait for the toggle’s
  `aria-pressed`/hydration state.
- **Reproduction:** 1 occurrence in the first combined run; not reproduced in an
  isolated 8/8 run or the repeated combined 26/26 run.
- **Impact:** Test reliability under slow dev compilation. No application source
  or data path was implicated; the independent probe suite explicitly waited for
  view state and passed P2-01.
- **Suggested follow-up (not implemented):** wait for the view toggle’s pressed
  state or for the list container before locating rows.

### No new P0/P1/P2 findings

No wrong-entity write, tenant-isolation bypass, authorization weakening, silent
record hiding, or unauthorized mutation was found in the remediation.

---

## 11. Remaining limitations and acceptance implications

1. **P3-01 URL cursor persistence** — list load-more is not shareable/reloadable.
   Does not affect data completeness or integrity. **Acceptable.**
2. **P3-02 unbounded member options** — owner/admin page payload can grow with
   team size. Current small-team scope is bounded and no tenancy leak exists.
   **Acceptable; product decision for a searchable directory remains.**
3. **P3-03 idempotent re-archive** — intentional `200` no-op, documented.
   **Acceptable.**
4. **P3-05 activity cursor binding** — position token, but every page is
   re-authorized. **Acceptable; hardening follow-up.**
5. **P3-06 search semantics/index** — no FTS/trigram index; list/progress parity
   held. **Acceptable at current scale.**
6. **P3-07 accessibility** — focus/Escape/full screen-reader coverage remains.
   The table name is fixed; no broader accessibility claim is made.
   **Acceptable for WF-3A; separate accessibility work.**
7. **P3-08 eager anchor/member loading and residual event queries** —
   source-aware events fixed the loop; eager bounded loading remains.
   **Acceptable.**
8. **P3-12 selected task beyond first page** — detail works; list context is
   missing until a filter/search brings the row in. **Acceptable UX follow-up.**
9. **P3-N1 test hydration race** — test robustness only. **Acceptable.**
10. **L1b Task Manager principal** remains unimplemented by design; the
    interface is not the principal. **Outside WF-3A.**

None of these invalidates a P1/P2 acceptance gate, and none requires
reclassifying a security or data-integrity defect as deferred P3.

---

## 12. Final Git handling

The only persistent change made by this audit is this report:

```text
docs/architecture/WF-3A-REMEDIATION-INDEPENDENT-ACCEPTANCE-AUDIT.md
```

Final state:

- No application source, existing test, schema, or migration file modified.
- Original audit report byte-identical to HEAD.
- Unrelated untracked documents preserved.
- Temporary probe spec, debug spec, seed script, and generated test-result
  artifacts removed.
- `git diff --check` clean.
- No commit or push performed.

Exact working-tree status at completion:

```text
## feat/t3-3-chunk-persistence...origin/feat/t3-3-chunk-persistence
?? docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md
?? docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md
?? docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md
?? docs/product/
?? docs/architecture/WF-3A-REMEDIATION-INDEPENDENT-ACCEPTANCE-AUDIT.md
```

---

## 13. Acceptance statement

**WF-3A is ACCEPTED.**

Both original P1 wrong-task write defects are independently verified fixed; all
four original P2 defects work end-to-end; tenant isolation and authorization
remain intact; no new P0/P1/P2 defect was found; and the deferred P3 items are
bounded, documented, and non-blocking for the approved small-team use case.

The independent evidence, not the implementation team’s claims or the passing
suites alone, supports this verdict.

---

*End of independent remediation acceptance audit.*
