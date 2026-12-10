# M8 Final Verification — Context-Aware Research Work Journal

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m8` (isolated worktree)
**Feature branch:** `feat/m8-time-tracking`
**Integration branch:** `main`
**Baseline:** `11a784580ec14edebf3cb48f20ed0bb9fa1b8a5e` (M7 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant (unchanged)

> M8 is a context-aware activity and research-work-journal phase. It does not
> change retrieval ranking, chunking, extraction, embeddings, Qdrant, PDF
> storage, or the existing Project/Task/Workspace permission model.

---

## 1. Final verdict

**`PASS WITH DOCUMENTED LIMITATIONS`**

The central workflow was demonstrated in a real browser against real
PostgreSQL:

```text
sign in
  → open a Project
  → start a context-assisted activity
  → open an assigned Task; accept the context suggestion
  → open a Paper; attach it as related context
  → refresh; the timer survives
  → pause / resume / stop
  → confirm the tracked session in the journal
  → create a manual duration entry
  → correct it / delete it
  → inspect Project and Task time summaries
  → run a project-scoped report and verify the CSV link
```

A second Workspace was rejected for the session, a cross-workspace Project
start, and a cross-workspace project report.

The verdict is not unconditional PASS because split/merge, CSV download, and
real-threshold idle auto-pause are implemented and unit/database tested but not
exercised end-to-end in the browser. They are listed in §12.

| Acceptance criterion | Result |
|---|---|
| Canonical Activity Session domain exists | **PASS** |
| Context Resolver works with real entities | **PASS** |
| Timer is server-authoritative and persistent | **PASS** |
| Context changes are detected and handled transparently | **PASS** |
| Observed context time is not misrepresented as confirmed work | **PASS** |
| Users can describe and correct activities | **PASS** |
| Activity Journal works | **PASS** |
| Task and Project integrations work | **PASS** |
| Flexible reports work | **PASS** |
| Monitoring dashboard works | **PASS** |
| Workspace and Project authorization enforced | **PASS** |
| Historical corrections auditable | **PASS** |
| Critical concurrency/persistence tests pass | **PASS** |
| Relevant regression tests pass | **PASS** |
| Browser E2E demonstrates the central workflow | **PASS** |
| Documentation complete | **PASS** |
| Commit, push, merge and remote SHA verified | **PASS** (see §13) |

---

## 2. Initial Git/worktree state

```text
main worktree  /home/mehd/Researcher_Lab/paper-viewer-m4   11a7845  clean
feature        /home/mehd/Researcher_Lab/paper-viewer-m8   feat/m8-time-tracking
original       /home/mehd/Researcher_Lab/paper-viewer      ff0436b  dirty (14 unrelated)
```

`origin/main` was `11a784580ec14edebf3cb48f20ed0bb9fa1b8a5e` before M8. No
unrelated work was touched, staged, reset, cleaned or stashed.

---

## 3. Architecture audit findings

- No existing time-tracking domain existed.
- `Workspace`, `WorkspaceMembership`, `User`, `Project`, `ResearchTask`,
  `TaskAssignment`, `Paper`, `Topic`, `LibraryResource`, `Activity` and
  `AuditEvent` are canonical.
- `resolveApiWorkspace()` is the single server tenancy resolver; route workspace
  id is authoritative.
- Composite FKs `(workspaceId, projectId)` and `(workspaceId, taskId)` already
  exist for Project/Task child rows.
- `TaskAssignment` provides one active assignee per Task with `removedAt`
  history.
- `Activity` is a member feed; `AuditEvent` is the immutable security audit.
- `next-intl` catalogs require identical en/zh keys and ICU placeholders.
- No date library exists; M8 adds dependency-free, DST-aware timezone helpers.

---

## 4. Existing functionality reused

- Workspace resolution, roles and archived-workspace read-only behavior.
- Canonical Project and ResearchTask rows and composite tenant FKs.
- `TaskAssignment` for the assigned-task selector.
- `Paper`/`WorkspacePaper`/`LibraryResource` for Paper context validation.
- `Topic` for Topic context.
- `Activity` feed vocabulary (extended with M8 event types).
- `AuditEvent` for OWNER/ADMIN moderation of another member's session.
- Existing App Router, AppShell, Tailwind tokens, i18n and test conventions.

---

## 5. New functionality implemented

### Domain

- `ActivitySession` (open row = running timer).
- `ActivitySessionContext` (related Paper/Topic/Library/Project/Task context).
- `ActivitySessionEvent` (append-only operational history).
- `ActivityCategory` (default + custom, archive).
- `ActivityPresence` (observed context presence).
- `ActivityPreference` (idle/context policy).
- `User.timezone`, `User.weekStartsOn`.

### Engine and services

- Server-authoritative start/pause/resume/stop with pause/resume accounting.
- One active timer per actor; no overlapping completed sessions per actor.
- Manual entries in duration and start/end modes.
- Corrections, reassignment, soft delete/restore, flagging.
- Confirm/reopen and bounded bulk confirmation.
- Split and adjacent merge.
- Context attachment/removal and server-side context validation.
- Presence heartbeat with a 120-second per-heartbeat cap.
- Assigned Task selector with the caller's recorded time and recent sessions.
- Personal/Project/Task/Workspace reports with source/review filters and CSV.
- Dashboard summary.

### UI

- Global tracker in the AppShell header (elapsed, pause/resume/stop, start dialog).
- Context-aware start dialog (Project, assigned Task, category, description,
  current-page context, context-assisted source).
- Context suggestion with explicit switch/attach/dismiss.
- Research Work Journal page: today's summary, timer card, manual entry, review
  queue, filters, table, edit/split/merge/delete/confirm/reopen, settings.
- Reports page with scope/period/filters, grouped tables, daily distribution,
  CSV export.
- Project and Task detail summaries.
- "Activity" navigation entry.
- Idle ASK/PAUSE prompt and visible auto-pause notice.
- Observed presence heartbeat (separate from tracked time).

---

## 6. Final domain model

```text
Workspace
  ├─ ActivityCategory
  ├─ ActivitySession
  │    ├─ ActivitySessionContext
  │    └─ ActivitySessionEvent
  ├─ ActivityPresence
  ├─ Project
  │    └─ ResearchTask
  │         └─ ActivitySession
  └─ WorkspaceMembership → User
       ├─ ActivityPreference
       └─ TaskAssignment
```

`ActivitySession` stores UTC instants, `accumulatedSeconds`, an IANA timezone
snapshot, optional Project/Task FKs, source, review status and soft-delete
fields. `actorType`/`actorKey` distinguish HUMAN now and AGENT later.

---

## 7. Database migration

`packages/db/prisma/migrations/20261211130000_m8_activity_journal/migration.sql`

- Creates `ActivityActorType`, `ActivitySource`, `ActivityReviewStatus`,
  `ActivityContextType`, `ActivityContextSource`, `ActivityIdleAction`,
  `ActivitySessionEventAction`.
- Adds `User.timezone`, `User.weekStartsOn`.
- Creates `ActivityCategory`, `ActivitySession`, `ActivitySessionContext`,
  `ActivitySessionEvent`, `ActivityPresence`, `ActivityPreference`.
- Adds composite FKs to Project/ResearchTask and Workspace/session FKs.
- Adds indexes for Workspace/date/user/project/task/category/review/actor.
- Adds CHECK constraints for time order, manual completion, positive duration,
  actor identity, pause state, confirmation and flagged reason.
- Adds the partial unique active-timer index and the `btree_gist` exclusion
  constraint.
- Adds triggers: task/project consistency, identity immutability, context
  referential integrity, append-only events.
- Extends `ActivityType` and `AuditAction`.

---

## 8. API endpoints

| Method | Path |
|---|---|
| GET/PATCH | `/api/w/[workspaceId]/activity/timer` |
| POST | `/api/w/[workspaceId]/activity/timer/start` |
| POST | `/api/w/[workspaceId]/activity/timer/pause` |
| POST | `/api/w/[workspaceId]/activity/timer/resume` |
| POST | `/api/w/[workspaceId]/activity/timer/stop` |
| GET/POST | `/api/w/[workspaceId]/activity/sessions` |
| GET/PATCH/DELETE | `/api/w/[workspaceId]/activity/sessions/[sessionId]` |
| POST | `/api/w/[workspaceId]/activity/sessions/[sessionId]/confirm` |
| POST | `/api/w/[workspaceId]/activity/sessions/[sessionId]/reopen` |
| POST | `/api/w/[workspaceId]/activity/sessions/[sessionId]/flag` |
| POST | `/api/w/[workspaceId]/activity/sessions/[sessionId]/split` |
| POST | `/api/w/[workspaceId]/activity/sessions/[sessionId]/merge` |
| POST/DELETE | `/api/w/[workspaceId]/activity/sessions/[sessionId]/contexts` |
| GET | `/api/w/[workspaceId]/activity/sessions/[sessionId]/events` |
| POST | `/api/w/[workspaceId]/activity/sessions/confirm-bulk` |
| GET/POST | `/api/w/[workspaceId]/activity/categories` |
| GET/PATCH | `/api/w/[workspaceId]/activity/preferences` |
| GET | `/api/w/[workspaceId]/activity/assigned-tasks` |
| POST | `/api/w/[workspaceId]/activity/presence` |
| GET | `/api/w/[workspaceId]/activity/reports` |
| GET | `/api/w/[workspaceId]/activity/reports/export` |
| GET | `/api/w/[workspaceId]/activity/dashboard` |

---

## 9. Timer state machine and concurrency

```text
RUNNING ──pause──▶ PAUSED ──resume──▶ RUNNING
   └──────────stop──────────▶ COMPLETED ──confirm──▶ CONFIRMED
                                   ▲                    │
                                   └──── reopen ◀───────┘
```

Guarantees:

- Partial unique index → one open session per `actorKey`.
- `EXCLUDE USING gist` → no overlapping completed sessions per actor.
- Stop is a conditional update; concurrent Stop is idempotent; sequential retry
  creates nothing.
- Pause/resume banks each segment exactly once.
- Actor/workspace/source identity immutable; events append-only.
- Project/Task composite FKs and a consistency trigger.

---

## 10. Security and authorization results

| Test | Result |
|---|---|
| Unauthenticated route access | `401` (workspace resolver) |
| Cross-workspace session read | `404` |
| Cross-workspace Project start | `404` |
| Cross-workspace project report | `404` |
| Client-supplied `userId`/`actorType`/`workspaceId` | `400` (strict schema) |
| Guessed session id in another Workspace | `404` |
| Member editing another member's session | `404` |
| Archived Project new activity | `409 PROJECT_ARCHIVED` |
| Archived Task new activity | `409 TASK_ARCHIVED` |
| Cancelled Task new activity | `409 TASK_CANCELLED` |
| Task/Project mismatch | `409 TASK_PROJECT_MISMATCH` |
| Overlapping manual entry | `409 SESSION_OVERLAP` |
| Duplicate active timer | `409 TIMER_ALREADY_RUNNING` |
| Duplicate sequential Stop | `409 TIMER_NOT_RUNNING`, no new row |
| Concurrent Start | one winner, one conflict |
| Workspace report as member | `403` |
| Audit history tampering | append-only triggers reject UPDATE/DELETE/TRUNCATE |
| Cross-workspace context attach | `404 CONTEXT_NOT_FOUND` |

No errors expose SQL, credentials, storage keys or inaccessible content.

---

## 11. Test results

### 11.1 Core

```text
@paper-viewer/core: 223 passed (223)
```

Includes 28 M8 tests: timer arithmetic, pause/resume, manual validation,
overlap, timezone/DST, context resolution, idle policy, split/merge, review,
permissions and default categories.

### 11.2 Web unit/component/route

```text
Test Files  172 passed | 42 skipped (214)
Tests       1449 passed | 443 skipped (1892)
```

Includes:
- `activity-tracking.test.ts` (core)
- `lib/activity/activity.db.test.ts` (skipped without the disposable DB env)
- 11 M8 API route tests
- message parity and all existing suites

### 11.3 Real PostgreSQL

```text
apps/web/lib/activity/activity.db.test.ts
16 passed
```

Covers:
- Persistent start, duplicate Start rejection, concurrent Start serialization.
- Pause/resume accounting and stop.
- Sequential duplicate Stop with no new row.
- Manual range/duration, overlap rejection.
- Cross-workspace Project rejection.
- Confirm/reopen.
- Split and adjacent merge.
- Assigned Task selector totals.
- Report recorded/confirmed/pending totals.
- Workspace isolation.
- Task move historical preservation and new-project derivation.
- Archived Project/Task rejection.
- Assignment removal preserving history.
- Soft delete/restore.

### 11.4 Browser E2E

```text
apps/web/tests/activity-journal.spec.ts
2 passed
```

Main journey: Project context start → Task context suggestion accepted → Paper
attached as context → refresh persistence → pause/resume → stop → journal
confirm → manual duration entry → correction → deletion → Project summary →
Task summary → project-scoped report → CSV link.

Security: another Workspace gets `404` for the session, a cross-workspace
Project start, and a cross-workspace project report.

### 11.5 Regression E2E

```text
activity-journal.spec.ts
workspace-isolation.spec.ts
auth.spec.ts
search-workflow.spec.ts
19 passed
```

### 11.6 Package suites

```text
@paper-viewer/core:    223 passed
@paper-viewer/db:      110 passed | 205 skipped
@paper-viewer/storage:   2 passed
```

### 11.7 Static checks

```text
pnpm -r lint:      PASS
git diff --check:  PASS
```

---

## 12. Known limitations

1. Journal date filters use UTC day boundaries; reports use the requested IANA
   timezone. The report surface is the timezone-correct one.
2. Project and Task summaries show **this month**, not all-time totals.
3. Split/merge are implemented and database-tested; the browser E2E does not
   exercise the split/merge dialogs.
4. CSV export is implemented and its link is browser-verified; the downloaded
   file is not asserted in E2E.
5. Idle auto-pause is unit-tested and wired to the client; the E2E does not wait
   through a real idle threshold.
6. Observed presence is recorded and reported separately; it never auto-starts a
   timer or becomes confirmed work.
7. `AGENT` is a future-compatible discriminator only. No Hermes runtime, agent
   authentication, agent execution or agent identity management exists.
8. `btree_gist` must be available; the migration attempts to create it.
9. Manual entries are confirmed immediately by product decision.
10. Merge is conservative: only directly adjacent sessions with identical
    owner/context/source/category can be merged.
11. No PDF/document content is attached to an activity; the Paper context is a
    reference, not a copy.

---

## 13. Git delivery record

- Feature branch: `feat/m8-time-tracking`
- Baseline `main`: `11a784580ec14edebf3cb48f20ed0bb9fa1b8a5e`
- Feature commit: `c134b375a1cdad883a991747205e785c2bb9091c`
- Feature remote SHA: `c134b375a1cdad883a991747205e785c2bb9091c`
  (`origin/feat/m8-time-tracking`, verified with `git ls-remote`)
- Merge strategy: `git merge --no-ff`
- Merge commit: `62b12de2c46e76d333e1c6e690520eca402c60d6`
- Post-merge tree equality: feature and `main` trees are both
  `34a67ea96aadd807fac428e03799697845850a2e`
- Post-merge checks: `pnpm -r lint` PASS; full web suite PASS
  (1449 passed / 443 skipped); core 223 passed; `git diff --check` PASS.
- Remote `main` after merge: `62b12de2c46e76d333e1c6e690520eca402c60d6`
- A delivery-record documentation commit follows on `main`; the final response
  records the resulting remote SHA.
- No force-push, reset, clean, broad restore, stash or broad add was used.
- The original dirty worktree at `/home/mehd/Researcher_Lab/paper-viewer`
  remains on `feat/m2-multilingual-lexical` at `ff0436b` with its 14 unrelated
  changes preserved.

---

## 14. Documentation paths

- `docs/architecture/audits/M8-EXECUTION-LOG.md`
- `docs/architecture/audits/M8-FINAL-VERIFICATION.md` (this file)
- `docs/architecture/M8-CONTEXT-AWARE-TIME-TRACKING.md`
