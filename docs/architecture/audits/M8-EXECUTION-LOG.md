# M8 Execution Log — Context-Aware Research Work Journal

**Status:** COMPLETE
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

## CP0 — Repository and Git audit

Commands:

```bash
git worktree list
git branch --show-current
git rev-parse HEAD
git status --porcelain=v1
git ls-remote origin refs/heads/main
git log --oneline -8
```

Observed at start:

```text
/home/mehd/Researcher_Lab/paper-viewer     ff0436b [feat/m2-multilingual-lexical]  (dirty, unrelated)
/home/mehd/Researcher_Lab/paper-viewer-m4  11a7845 [main]                          (clean)
/home/mehd/Researcher_Lab/paper-viewer-m5  1e143f9 [feat/m5-embedding-service]
/home/mehd/Researcher_Lab/paper-viewer-m6  d1e5184 [feat/m6-e2e-workflow]
/home/mehd/Researcher_Lab/paper-viewer-m7  b600e36 [feat/m7-private-pdf-storage]

origin/main = 11a784580ec14edebf3cb48f20ed0bb9fa1b8a5e
```

M8 was implemented in a new isolated worktree:

```text
/home/mehd/Researcher_Lab/paper-viewer-m8
  branch feat/m8-time-tracking
  HEAD 11a7845
```

No reset, clean, broad restore, stash or broad add was used. The original dirty
worktree at `ff0436b` (14 unrelated changes) was left untouched.

### Scope correction

The first M8 draft was a Clockify-like timer. The authoritative M8 brief was
then replaced by the context-aware Research Work Journal scope. The draft's
timer arithmetic and PostgreSQL concurrency foundation were retained; the
schema, service, API and UI were reworked around `ActivitySession`,
`ActivityContext`, categories, review/confirmation, presence, idle policy and
reports. No incorrect design was preserved merely because it existed.

---

## CP1 — Product and architecture audit

### Existing implementation search

A repository-wide search for `timeentry`, `time_entry`, `timesheet`, `timer`,
`workSession`, `time tracking` found **no existing time-tracking domain code**.
All matches were unrelated timers in the background worker, retrieval deadline
helper and HTTP client.

`docs/architecture/SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md` is an audit
only. M8 follows its native-module recommendation, with the corrected domain
below.

### Canonical entities

| Concern | Existing entity | Finding |
|---|---|---|
| Workspace | `Workspace` | `status` ACTIVE/ARCHIVED, `deletedAt`; archived = read-only. |
| Membership | `WorkspaceMembership` | `(workspaceId, userId)` unique, role OWNER/ADMIN/MEMBER, `status`. |
| User | `User` | `id`, `email`, `name`, `passwordHash`. M8 adds `timezone`, `weekStartsOn`. |
| Project | `Project` | Workspace-scoped, `archived`, optional lead, `@@unique([workspaceId, id])`. |
| ResearchTask | `ResearchTask` | Workspace-scoped, optional `projectId`, statuses, `archivedAt`, `@@unique([workspaceId, id])`. |
| Assignment | `TaskAssignment` | One active assignee per task; membership-scoped; `removedAt` history. |
| Activity | `Activity` | Workspace feed with actor snapshot and `ActivityType` enum. |
| Audit | `AuditEvent` | Immutable security audit, actor/workspace string snapshots. |

### Authorization

- `getWorkspaceContext()` / `resolveApiWorkspace()` are the only tenancy
  resolvers. Route workspace id is authoritative; body/query workspace ids are
  ignored. Foreign workspace → `404`, never an existence oracle.
- `packages/core/src/permissions.ts` holds pure role predicates.
- Composite FKs `(workspaceId, projectId)` / `(workspaceId, taskId)` are the
  structural tenancy guarantee for Workspace-owned child rows.

### Frontend conventions

- App Router, server components for pages, client components for interaction.
- Workspace-authoritative pages under `app/w/[workspaceId]/…`.
- `AppShell` renders the sticky header and navigation.
- Tailwind tokens (`text-ink`, `text-muted`, `border-border`, `bg-surface`,
  `shadow-card`, `bg-accent`).
- `next-intl`; `apps/web/messages/en.json` and `zh.json` must keep identical key
  order and ICU placeholders (`app/messages.test.ts` enforces it).
- Data fetching via `fetch()` against canonical `/api/w/[workspaceId]/…`.

### Date/time

- No date library. M8 adds dependency-free, DST-aware conversion in
  `packages/core/src/activity-tracking.ts` using `Intl`.
- Persisted instants are UTC; each session stores an IANA timezone snapshot.

---

## CP2 — Canonical domain model

### ActivitySession

One row is both a completed work record and, while `endedAt` is `NULL`, the
running timer. There is no second active-timer table.

| Field group | Fields |
|---|---|
| Identity | `id`, `workspaceId`, `actorType`, `actorKey`, `userId`, name/email snapshots |
| Work | `description`, `categoryId`, `startedAt`, `endedAt`, `pausedAt`, `resumedAt`, `accumulatedSeconds`, `timezone` |
| Classification | `source` (`MANUAL`, `TIMER`, `CONTEXT_ASSISTED`) |
| Review | `reviewStatus` (`PENDING_REVIEW`, `CONFIRMED`), `confirmedAt`, `confirmedById`, `flaggedReason` |
| Association | `projectId`, `taskId` (composite FKs to canonical rows) |
| History | `version`, `deletedAt`, `deletedById`, `deletedByNameSnapshot`, timestamps |

Execution state is derived from timestamps; review state is a separate column.
Manual entries start `CONFIRMED`; timer/context-assisted entries start
`PENDING_REVIEW`.

### ActivitySessionContext

Additional research context (Paper, Topic, Library resource, explicit
Project/Task). `contextId` is non-null; WORKSPACE uses the workspace id. A
polymorphic trigger proves the referenced row belongs to the same Workspace.

### ActivitySessionEvent

Append-only operational history: CREATED, STARTED, PAUSED, RESUMED, COMPLETED,
CONTEXT_ADDED/CHANGED/REMOVED, DESCRIPTION_UPDATED, CATEGORY_CHANGED, CORRECTED,
REASSIGNED, SPLIT, MERGED, CONFIRMED, REOPENED, FLAGGED, DELETED, RESTORED,
IDLE_DETECTED, IDLE_PAUSED. Triggers reject UPDATE/DELETE/TRUNCATE.

### ActivityCategory

Workspace-scoped, default categories seeded lazily, custom categories allowed,
archived rather than hard-deleted while referenced.

### ActivityPresence

Observed application context presence. Heartbeats bank at most 120 seconds each;
observed seconds never inflate a session's duration. Presence is separate from
tracked and confirmed time.

### ActivityPreference

Per-user idle action/threshold/grace, context-assist toggle, auto-attach toggle.

### Actor model

`actorType` is `HUMAN | AGENT`; `actorKey` is `human:<userId>` today. A future
Hermes agent uses `agent:<agentId>` without changing the session model. Human
APIs only write HUMAN sessions; `userId`/`actorType` are not accepted from the
client.

---

## CP3 — Timer engine and concurrency

- Start: insert an open session + STARTED event in one transaction. The partial
  unique index permits exactly one open session per `actorKey`; a second Start
  returns `409 TIMER_ALREADY_RUNNING`.
- Pause: bank the running segment (`accumulatedSeconds += now - resumedAt`), set
  `pausedAt`, clear `resumedAt`, write PAUSED.
- Resume: clear `pausedAt`, set `resumedAt = now`; banked time is untouched.
- Stop: conditional `updateMany` where `endedAt IS NULL` and `version` matches;
  computes the final duration server-side, sets `endedAt`, writes COMPLETED.
  A concurrent Stop loses the conditional update and re-reads the completed row
  (idempotent success) or returns a state conflict. A sequential retry returns
  `409 TIMER_NOT_RUNNING` and creates nothing.
- Active retrieval: `GET /activity/timer` returns the session plus
  `serverNow`; the client ticker is anchored to the server duration.
- Recovery: the open row is the canonical state, so refresh, navigation, logout
  and browser restart all recover the timer.

Database guarantees:

```sql
CREATE UNIQUE INDEX "ActivitySession_one_active_per_actor"
  ON "ActivitySession" ("actorKey")
  WHERE "endedAt" IS NULL AND "deletedAt" IS NULL;

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_no_overlap"
  EXCLUDE USING gist (
    "actorKey" WITH =,
    tsrange("startedAt", "endedAt", '[)') WITH &&
  )
  WHERE ("endedAt" IS NOT NULL AND "deletedAt" IS NULL);
```

`btree_gist` is required and is installed by the migration.

---

## CP4 — Context resolver and idle policy

`resolveRouteContext({ pathname, search, workspaceId })` is deterministic:

| Route | Context |
|---|---|
| `/w/:ws/projects/:projectId` | PROJECT (explicit) |
| `/w/:ws/work/tasks?task=:id` | TASK (explicit) |
| `/w/:ws/work/tasks?project=:id` | PROJECT (explicit) |
| `/papers/:id` | PAPER (explicit) |
| `/library/:id` | LIBRARY_RESOURCE (explicit) |
| `/topics?topic=:id` | TOPIC (explicit) |
| any other Workspace route | WORKSPACE (inferred) |

Opening a Paper never fabricates a Task. The server re-validates every context
id against the resolved Workspace before persisting it.

While a timer runs, a different route context produces a suggestion:
- PROJECT/TASK → "Switch activity" changes the primary association only after
  explicit confirmation.
- PAPER/TOPIC/LIBRARY → "Attach as context" adds a related resource.
- Dismiss is remembered for that context.
- `autoSwitchContext` only auto-attaches resource context; it never silently
  reassigns a Task.

Idle detection is in-application only (`pointerdown`, `keydown`, `mousemove`
inside ResearchFlow, plus page visibility). No OS process, keystroke, mouse,
screenshot or cross-application monitoring exists. The user configures OFF,
ASK or PAUSE with a threshold and grace period. Auto-pause is visible and
recorded; no recorded time is erased.

Observed presence is stored in `ActivityPresence`; it never changes session
duration or confirmation.

---

## CP5 — Journal, corrections, confirmation, split/merge

- Description, category, Project, Task and related context can be added to a
  running or completed session.
- Manual entries support **duration** and **start/end** modes.
- Completed sessions can be corrected; the service recomputes duration, checks
  overlap and writes CORRECTED/REASSIGNED with changed field names.
- Confirmation: owner or OWNER/ADMIN; a completed pending session becomes
  CONFIRMED. Reopen returns it to PENDING_REVIEW. Flag records a reason and
  returns the session to review.
- Bulk confirmation is bounded to 100 ids.
- Split: completed sessions only; both parts must be ≥1 second; the original and
  the new part are returned to PENDING_REVIEW and audited.
- Merge: only adjacent, same owner/context/source/category sessions; the later
  row is soft-deleted first so the extended range cannot collide with the
  exclusion constraint.
- Delete is soft; restore is explicit and re-checks overlap.

Editing/deletion policy:

| Actor | Own | Other member |
|---|---|---|
| MEMBER | edit/delete/confirm | denied (404) |
| ADMIN/OWNER | edit/delete/confirm | allowed, plus AuditEvent |

Archived Projects/Tasks keep historical sessions but reject new activity.
`CANCELLED` tasks reject new activity; `DONE` tasks remain available for
retrospective logging. Moving a Task to another Project does not rewrite
historical `projectId`; new entries derive the Task's current Project.

---

## CP6 — Assigned Task allocation

`GET /activity/assigned-tasks` returns the caller's active `TaskAssignment`
rows with title, status, priority, due date, parent Project, assignment
information, the caller's confirmed/pending seconds and up to three recent
sessions. The start dialog and manual form use this endpoint; a Task selection
derives its Project server-side.

---

## CP7 — Reports

`getActivityReport` aggregates in PostgreSQL with a computed duration
(`endedAt` → `accumulatedSeconds`; running → banked + current segment; paused →
banked). It never loads the whole history into application memory.

- Scopes: personal, project, task, workspace.
- Filters: date range, project, task, category, member, source, review status.
- Metrics: recorded, confirmed, pending, session count, average, unassigned,
  observed presence.
- Groups: project, task, member, category, source, day, week.
- Personal scope forces the caller. Project/Task totals are visible to members;
  the by-member breakdown is OWNER/ADMIN only (members see their own row).
  Workspace scope is OWNER/ADMIN only.
- CSV export reuses the same authorization and filters, bounded to 10,000 rows.
- The dashboard shows today's recorded/confirmed/pending, pending-review count,
  unassigned time, by-project/by-category and recent sessions.

Timezone: report presets and custom dates are resolved in the requested IANA
timezone with a two-pass DST-aware conversion; grouping uses SQL
`AT TIME ZONE`. Journal date filters use UTC day boundaries (documented
limitation).

---

## CP8 — Security and data integrity

- Every route resolves the workspace server-side. Body/query workspace ids are
  ignored.
- Every session read filters `workspaceId`; a foreign or guessed id is `404`.
- Project/Task ids use composite FKs; a cross-workspace reference is impossible
  at the database boundary and returns `404` from the service.
- `actorType`, `actorKey`, `userId` and `source` are immutable after creation
  (trigger); human APIs cannot write AGENT sessions.
- `TimeEntry`/session times, Project, Task and duration are server-validated.
- The partial unique index and exclusion constraint are the concurrency
  authority.
- `ActivitySessionEvent` is append-only; OWNER/ADMIN moderation of another
  member's session writes an `AuditEvent`.
- Errors never include SQL, object keys, credentials or inaccessible content.

---

## Implementation files

### Schema and migration

- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261211130000_m8_activity_journal/migration.sql`

### Core domain

- `packages/core/src/activity-tracking.ts`
- `packages/core/tests/activity-tracking.test.ts`
- `packages/core/package.json` (`./activity-tracking` export)

### Web service and API

- `apps/web/lib/activity/types.ts`
- `apps/web/lib/activity/service.ts`
- `apps/web/lib/activity/reports.ts`
- `apps/web/lib/activity/context.ts`
- `apps/web/lib/activity/feed.ts`
- `apps/web/lib/activity/api.ts`
- `apps/web/app/api/w/[workspaceId]/activity/**`

### UI

- `apps/web/components/activity/activity-provider.tsx`
- `apps/web/components/activity/activity-timer-bar.tsx`
- `apps/web/components/activity/activity-workspace.tsx`
- `apps/web/components/activity/activity-reports.tsx`
- `apps/web/components/activity/project-activity-summary.tsx`
- `apps/web/components/activity/task-activity-summary.tsx`
- `apps/web/app/w/[workspaceId]/activity/page.tsx`
- `apps/web/app/w/[workspaceId]/activity/reports/page.tsx`
- `apps/web/app/w/[workspaceId]/activity/error.tsx`
- `apps/web/app/w/[workspaceId]/activity/loading.tsx`
- `apps/web/components/app-shell.tsx` (provider, header bar, nav)
- `apps/web/app/w/[workspaceId]/projects/[projectId]/page.tsx` (summary)
- `apps/web/components/task-detail.tsx` (summary)

### Tests

- `packages/core/tests/activity-tracking.test.ts` (28 tests)
- `apps/web/lib/activity/activity.db.test.ts` (16 real-PostgreSQL tests)
- `apps/web/app/api/w/[workspaceId]/activity/timer/start/route.test.ts` (4)
- `apps/web/app/api/w/[workspaceId]/activity/sessions/route.test.ts` (4)
- `apps/web/app/api/w/[workspaceId]/activity/reports/route.test.ts` (3)
- `apps/web/tests/activity-journal.spec.ts` (2 browser tests)

### Activity vocabulary / audit

- `apps/web/lib/background/activities.ts`
- `apps/web/lib/audit.ts`

---

## Failures encountered and resolutions

| Failure | Root cause | Resolution |
|---|---|---|
| Start dialog Project was empty in the browser | Route context state was applied only in an effect after the dialog opened | Initialize from the resolved route context and keep the effect for navigation |
| Manual entry returned 409 | A task-linked entry with `projectId: null` was compared to the task's Project and rejected as a mismatch | Derive the Project when omitted; reject only an explicit conflicting Project |
| Report Apply button disabled in E2E | Every filter change triggers a load; the test clicked during the request | Wait for the button to be enabled |
| Duplicate active timer race | Sequential test was insufficient | Added a real concurrent Start test; PostgreSQL partial unique index yields one winner |
| Idle ASK prompt reappeared after dismissal | The 15s interval re-set it | Remember dismissal until the next interaction |
| `exactOptionalPropertyTypes` errors | Optional service inputs received explicit `undefined` | Widened optional input types and conditional assignments |
| AuditAction missing M8 values | New audit actions not in the Prisma enum | Added enum values, migration `ALTER TYPE`, and the `AUDIT_EVENTS` map |

---

## Test evidence

### Core

```text
@paper-viewer/core: 223 passed (223)
```

Includes 28 M8 tests: timer arithmetic, pause/resume, state, manual validation,
overlap, timezone/DST, context resolution, idle policy, split/merge, review and
permissions.

### Web unit/component/route

```text
Test Files  172 passed | 42 skipped (214)
Tests       1449 passed | 443 skipped (1892)
```

Includes the M8 route tests, message parity, and all existing suites.

### Real PostgreSQL

```text
apps/web/lib/activity/activity.db.test.ts
16 passed
```

Verified: persistent start, duplicate Start rejection, concurrent Start
serialization, pause/resume accounting, stop, sequential duplicate Stop,
manual range/duration, overlap rejection, cross-workspace rejection,
confirm/reopen, split/merge, assigned tasks, report totals, workspace isolation,
task move historical preservation, archived Task/Project rejection, assignment
removal history, soft delete/restore.

### Browser E2E

```text
apps/web/tests/activity-journal.spec.ts
2 passed
```

The main journey: context-aware start from a Project → switch to an assigned
Task from the context suggestion → attach a Paper as related context → refresh
and confirm persistence → pause/resume → stop → confirm the journal entry →
manual duration entry → correct it → delete it → Project summary → Task summary
→ project-scoped report → CSV link.

The security test: another Workspace gets `404` for the session, a
cross-workspace Project start, and a cross-workspace project report.

### Regression E2E

```text
activity-journal.spec.ts + workspace-isolation.spec.ts + auth.spec.ts + search-workflow.spec.ts
19 passed
```

### Static checks

```text
pnpm -r lint:      PASS
git diff --check:  PASS
```

---

## Git delivery record

- Feature branch: `feat/m8-time-tracking`
- Baseline `main`: `11a784580ec14edebf3cb48f20ed0bb9fa1b8a5e`
- Feature commit: `c134b375a1cdad883a991747205e785c2bb9091c`
  (`feat(activity): add context-aware research work journal`)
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

No force-push, reset, clean, broad restore, stash or broad add was used.

---

## Cleanup

- Dev server stopped after verification.
- Disposable `m8_app_test` / `m8_e2e_test` databases are local-only.
- No credentials, test data, generated clients or local database files are
  committed.
