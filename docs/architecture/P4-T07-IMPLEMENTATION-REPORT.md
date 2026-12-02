# P4-T07 — Departure and Attribution Hardening for Task Children

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** P4-T07 only: departure/attribution guarantees for ResearchTask children. No P4-T06 reviewer workflow, TaskReview, multi-assignee, Knowledge Graph or Phase 5 work.

Related: `P4-IMPLEMENTATION-PLAN.md` §P4-T07, `P4-ARCHITECTURE-ASSESSMENT.md` §5.4, `DATA_MODEL.md` §10.6, P4-T01–T05 reports.

---

## 1. Exact scope and acceptance criteria

The authoritative P4-T07 plan requires:

1. assignment, deliverable and (if implemented) review attribution to survive member departure;
2. no reassignment or deletion of historical records;
3. nullable user FKs + immutable name snapshots on all P4 child rows;
4. a departed user's assignment to become unassigned;
5. serializers to return snapshots, with “Former member” display and no blank author states;
6. departed users cannot act; active members can read history; no impersonation;
7. P4 history to survive user deletion; existing P1/P2/P3 suites to remain green;
8. no P3 annotation/comment retention policy to change.

**Review was not implemented (P4-T06 remains decision-gated), so TaskReview is not part of this task's data changes.**

Acceptance results:

| Acceptance criterion | Result |
|---|---|
| No P4 history deleted when a member leaves | **PASS** — voluntary leave and admin removal tests preserve all child rows. |
| Attribution displayed after departure/deletion | **PASS** — snapshots + `formerMember` flags in DTO/UI. |
| No P3 content policy silently changed | **PASS** — no annotation/comment retention changes. |
| Assignment becomes unassigned on departure | **PASS** — membership trigger closes active row; DTO assignee null. |
| Departed user cannot act | **PASS** — membership removal invalidates context; routes already require active membership. |
| Direct user deletion retains child rows | **PASS** — DB test deletes user and verifies task, assignment, dependency, deliverable and activity retention. |
| No duplicate departure event | **PASS** — repeated leave rejected before event; one unassigned event per assignment. |
| Cross-Workspace isolation | **PASS** — DB test verifies WS2 activity/task data is not in WS1. |

---

## 2. Entities and fields affected

| Entity | Historical identity | FK behavior | Snapshot |
|---|---|---|---|
| `ResearchTask` | creator | `createdById` nullable `SET NULL` | `createdByNameSnapshot` |
| `TaskAssignment` | assignee, assigner | `assigneeId`/`assignedById` nullable `SET NULL`; `assigneeMembershipId` `SET NULL` | `assigneeNameSnapshot`, `assignedByNameSnapshot` |
| `TaskDependency` | creator | `createdById` nullable `SET NULL` | `createdByNameSnapshot` |
| `TaskDeliverable` | submitter, withdrawer | `submittedById`/`withdrawnById` nullable `SET NULL` | `submittedByNameSnapshot`, `withdrawnByNameSnapshot` |
| `Activity` | actor | `actorId` nullable `SET NULL` | `actorNameSnapshot` |

DTO changes:

- `createdBy`, `assignee`, `submittedBy`, `withdrawnBy` now include `formerMember: boolean`.
- `formerMember` is `true` exactly when the corresponding identity FK is `null`.
- Historical names always come from snapshots; they are never re-derived from a current user row.

---

## 3. Departure behavior before and after

### Before

- P4-T02–T05 already used nullable user FKs + snapshots.
- However, deleting a User with an active assignment could fail:
  1. User deletion cascades `WorkspaceMembership`.
  2. The membership trigger closes the assignment.
  3. PostgreSQL then applies `TaskAssignment.assigneeId → NULL`.
  4. The P4-T02 membership guard saw a non-null `assigneeMembershipId` pointing at the already-deleted membership and raised `TaskAssignment assignee membership does not exist`.
- Result: a legitimate account deletion could be blocked by a live assignment, even though the desired D-11 state was valid.

### After

- P4-T07 migration updates `task_assignment_membership_guard`:
  - skips the live-membership check when `assigneeId` is `NULL`;
  - still enforces same-Workspace, ACTIVE membership and user-id matching for every live assignment.
- User deletion now:
  - cascades the membership;
  - closes the active assignment;
  - nulls assignee/assigner user FKs;
  - retains assignment history and snapshots;
  - retains task, dependency, deliverable and activity rows.
- Voluntary leave and administrator removal continue to use `removeMember`:
  - assignment closed and `RESEARCH_TASK_UNASSIGNED` emitted with `reason="member_removed"`;
  - task children retained;
  - no reassignment.
- Repeated leave/removal fails with `MEMBER_NOT_FOUND` before emitting another event.

---

## 4. Attribution and snapshot policy

- Snapshot is written at creation/submission/assignment time and never updated by later operations.
- D-11 name-only policy: never email; fallback for missing old names is `Former member`.
- DTOs never return blank attribution:
  - if the user exists, FK id + snapshot name;
  - if the user is deleted, `id=null`, snapshot name, `formerMember=true`.
- UI appends localized “former member”:
  - created-by / assignee,
  - deliverable submitter / withdrawer,
  - activity actor.
- Assignment departure remains visibly unassigned (`assignee=null`, “Unassigned”), not a fake current user.
- No historical identity is reassigned to an active member.

---

## 5. Database integrity and migration

New additive migration:

`packages/db/prisma/migrations/20261129170000_p4t07_departure_attribution/migration.sql`

- Replaces only the `task_assignment_membership_guard` function.
- Skips validation when `NEW.assigneeId IS NULL`.
- Keeps:
  - membership existence check for live assignments;
  - same-Workspace check;
  - ACTIVE membership check;
  - `assigneeId` ↔ membership user match.

No table/column removal, no destructive migration, no change to existing applied migrations, no P3 model changes.

---

## 6. API and authorization

No new endpoints and no relaxed authorization.

- All ResearchTask routes continue to resolve the Workspace server-side and require active membership.
- A departed user's membership is deleted; the context resolver returns no access.
- Historical rows are readable by active Workspace members only.
- Cross-Workspace access remains 404.
- Assignment authority remains the existing `canAssignTasks` OWNER/ADMIN policy.

### Documented discrepancy

P4-T07 plan line 203 says “only OWNER/ADMIN/creator can reassign”. The approved P4-T02 policy (DATA_MODEL §1.1/§6.1) is OWNER/ADMIN only, and P4-T02 explicitly documented that ordinary members cannot assign or self-claim.

P4-T07 did **not** silently change that authorization rule. Allowing a member creator to reassign requires a product decision; it is recorded as an unresolved discrepancy, not treated as an implementation failure of departure/attribution.

---

## 7. Activity Feed and BackgroundTask compatibility

- P4-T05 `RESEARCH_TASK_*` events are unchanged.
- Member removal still emits `RESEARCH_TASK_UNASSIGNED` with `reason="member_removed"` in the same transaction as membership deletion.
- Repeated departure attempts emit nothing.
- Activity actor deletion retention (`actorId=null`, snapshot intact) is verified.
- No `TASK_*` machine event was touched or reused.
- No BackgroundTask worker/queue/state change.

---

## 8. Tests and exact results

### P4-T07-specific coverage

`apps/web/lib/research-task-departure.db.test.ts` (4 tests):

1. Voluntary leave:
   - assignment closed;
   - dependency, deliverable and task creator retained;
   - `RESEARCH_TASK_UNASSIGNED` emitted once;
   - repeated leave rejected without another event;
   - direct user deletion retains every child row with null FKs + snapshots;
   - DTO `formerMember` flags true.
2. Administrator removal:
   - assignment closed;
   - history retained;
   - unassignment event attributed to the removing owner.
3. Direct user deletion:
   - active assignment closed by membership cascade;
   - deliverable retained with snapshot;
   - task retained.
4. Cross-Workspace isolation:
   - WS2 task activity not visible in WS1.

### Regression coverage

- P4-T01 task lifecycle: 9 DB tests.
- P4-T02 assignment/reassignment: 5 assignment-focused DB tests.
- P4-T03 dependencies/cycles: 6 DB tests.
- P4-T04 typed deliverables: 6 DB tests.
- P4-T05 activity events: 7 DB tests.
- Route/API authorization and validation suites.
- Playwright: 4/4 passed, including former-member deliverable display.
- Localization: en/zh key parity.

### Full suite

```bash
DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
DIRECT_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
P3_T06_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t07_test \
P4_T01_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t07_test \
P4_T02_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t07_test \
P4_T03_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t07_test \
P4_T04_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t07_test \
P4_T05_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t07_test \
P4_T07_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t07_test \
pnpm -r test
```

| Check | Result |
|---|---|
| `packages/core` | **12 files, 89 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 tests skipped** |
| `apps/web` | **97 files, 945 passed; 2 files / 17 tests skipped** |
| **Full suite** | **1073 passed, 104 skipped, 0 failed** |
| `pnpm -r lint` | **4 packages, 0 errors** |
| Production build | **compiled successfully** |
| `prisma migrate status` | **43 migrations, database up to date** |
| `prisma migrate diff` | **empty migration** |
| `git diff --check` | **clean** |
| Playwright research-task specs | **4 passed, 0 failed, 0 skipped** |

Skipped tests were **not** counted as passed. The 104 skips are gated database/environment suites. The full Playwright suite was not run; only `tests/research-tasks.spec.ts` ran.

---

## 9. Known limitations and unresolved issues

1. **P3 annotation/comment retention remains a P3-T08/T09 dependency.** If a user authored an annotation referenced by an `ANNOTATION` deliverable, the P3 `Annotation.author` cascade plus the deliverable anchor `NO ACTION` can block user deletion. P4 does not modify P3 annotation/comment cascades.
2. **Assignment authority discrepancy.** P4-T07 plan wording says creator may reassign; the implemented/approved P4-T02 policy is OWNER/ADMIN-only. This requires a product decision; it was not silently changed.
3. **Direct disabled-membership state** is closed by the DB trigger, but no application route disables memberships, so no departure Activity event is emitted for that path. Member removal/leave is covered.
4. **No legal-erasure/anonymization policy.** D-11 retain-and-archive remains; no anonymization or hard-delete workflow was added.
5. **No P4-T06 review/TaskReview.** Reviewer attribution is intentionally absent because P4-T06 is decision-gated.
6. **Full Playwright suite not run.** Only the four research-task specs ran; known P3 T07-4 fixture failures remain out of scope.
7. **P3 T06-1/T07-3/T07-4 remain open.**
8. **Activity feed is the only notification surface.** No external email/push provider was added.

---

## 10. Changed files (P4-T07 delta)

```text
packages/db/prisma/migrations/20261129170000_p4t07_departure_attribution/
apps/web/lib/research-tasks.ts
apps/web/lib/research-task-ui.ts
apps/web/lib/research-task-departure.db.test.ts
apps/web/lib/research-tasks.db.test.ts
apps/web/components/research-task-panel.tsx
apps/web/components/research-task-activity.tsx
apps/web/tests/research-tasks.spec.ts
apps/web/messages/en.json
apps/web/messages/zh.json
docs/architecture/DATA_MODEL.md
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
docs/architecture/P4-IMPLEMENTATION-PLAN.md
docs/architecture/P4-T05-IMPLEMENTATION-REPORT.md
docs/architecture/P4-T07-IMPLEMENTATION-REPORT.md
```

All prior P3-T07-2 and P4-T01–T05 changes remain present and preserved.

---

## 11. Recommended next task

**P4-T08 — Board, progress rollups and final list ergonomics.**

Reasons:

- It is independent of the D-05b reviewer gate that still blocks P4-T06.
- P4-T01/T02 assignment data is now stable.
- It can reuse the existing task list filters and DTO summaries.
- P4-T09 closure follows after T08.

P4-T06 remains decision-gated; P4-T08 was not started.

---

## 12. Git state

- Branch: `feat/llm-api-key-encryption`
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` — unchanged
- Origin preserved
- Working tree: **dirty** with preserved P3/P4 work plus P4-T07 changes
- Staged: **0**
- Commit/push/reset/clean/stash/rebase: **not executed**
- `git diff --check`: **clean**

Disposable test databases were dropped after verification.
