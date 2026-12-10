# M8 — Context-Aware Research Work Journal

**Status:** Implemented and verified
**Date:** 2026-12-11
**Baseline:** `11a7845` (M7 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant (unchanged)

M8 makes time tracking a first-class part of ResearchFlow. It records actual
work against the existing Workspace → Project → ResearchTask hierarchy, keeps a
reviewable activity journal, suggests context from the page the user is on, and
reports recorded, confirmed and pending time.

The central distinction is deliberate:

- **Observed context time** — the application context was visible. This is
  presence, not proof of work.
- **Tracked time** — a timer, a context-assisted start, or a manual entry
  created a canonical session.
- **Confirmed time** — the user reviewed and accepted a tracked session.

Observed presence never becomes tracked or confirmed time automatically.

---

## 1. Domain model

```text
Workspace
  ├─ ActivityCategory          (workspace-scoped categories)
  ├─ ActivitySession           (work record; open row = running timer)
  │    ├─ ActivitySessionContext   (Paper / Topic / Library resource / explicit context)
  │    └─ ActivitySessionEvent     (append-only operational history)
  ├─ ActivityPresence          (observed context presence, separate from time)
  └─ Project
       └─ ResearchTask
            └─ ActivitySession   (optional direct FK)

User
  └─ ActivityPreference        (idle policy, context assistance)
```

Existing `Workspace`, `User`, `Project`, `ResearchTask`, `TaskAssignment`,
`Paper`, `Topic`, `LibraryResource`, `Activity` and `AuditEvent` remain
canonical. M8 adds no parallel Project, Task, User or Workspace model.

### ActivitySession

| Column group | Columns |
|---|---|
| Identity | `id`, `workspaceId`, `actorType`, `actorKey`, `userId`, `userNameSnapshot`, `userEmailSnapshot`, `createdById`, `createdByNameSnapshot` |
| Work | `description`, `categoryId`, `startedAt`, `endedAt`, `pausedAt`, `resumedAt`, `accumulatedSeconds`, `timezone` |
| Classification | `source` (`MANUAL`, `TIMER`, `CONTEXT_ASSISTED`) |
| Review | `reviewStatus` (`PENDING_REVIEW`, `CONFIRMED`), `confirmedAt`, `confirmedById`, `flaggedReason` |
| Association | `projectId`, `taskId` |
| History | `version`, `deletedAt`, `deletedById`, `deletedByNameSnapshot`, `createdAt`, `updatedAt` |

`endedAt = NULL` means the session is open (running or paused). There is no
separate active-timer table.

`accumulatedSeconds` is active time already banked. While running
(`pausedAt = NULL`, `resumedAt` set), the current segment is
`now - resumedAt`; it is banked on pause/stop. A paused session contributes only
banked time. The client never persists elapsed time.

### ActivitySessionContext

Additional research context attached to a session. `contextType` is one of
`WORKSPACE`, `PROJECT`, `TASK`, `PAPER`, `TOPIC`, `LIBRARY_RESOURCE`.
`contextId` is always non-null; WORKSPACE uses the workspace id. A trigger proves
the referenced row belongs to the same Workspace. Primary Project/Task live on
the session itself; this table records related resources.

### ActivitySessionEvent

Append-only: `CREATED`, `STARTED`, `PAUSED`, `RESUMED`, `COMPLETED`,
`CONTEXT_ADDED`, `CONTEXT_CHANGED`, `CONTEXT_REMOVED`, `DESCRIPTION_UPDATED`,
`CATEGORY_CHANGED`, `CORRECTED`, `REASSIGNED`, `SPLIT`, `MERGED`, `CONFIRMED`,
`REOPENED`, `FLAGGED`, `DELETED`, `RESTORED`, `IDLE_DETECTED`, `IDLE_PAUSED`.
Triggers reject UPDATE, DELETE and TRUNCATE.

### ActivityCategory

Workspace-scoped. Defaults (Reading, Literature Review, Annotation, Writing,
Experiment, Planning, Discussion, Review, Documentation, Other) are seeded
lazily. Users can add custom categories. Categories are archived, not hard
deleted while referenced.

### ActivityPresence

`(workspaceId, userId, contextType, contextId)` unique row with
`observedSeconds`, `lastHeartbeatAt`, `visible` and `route`. The client sends a
heartbeat while the tab is visible; the server banks at most 120 seconds per
heartbeat. Observed seconds are reported separately and never added to a session.

### ActivityPreference

Per user: `idleAction` (`OFF`, `ASK`, `PAUSE`), `idleThresholdSeconds`
(60–86400), `idleGraceSeconds` (0–3600), `contextAssistEnabled`,
`autoSwitchContext`.

### Actor model and future Hermes compatibility

`actorType` is `HUMAN` or `AGENT`. `actorKey` is the canonical uniqueness
identity:

```text
human:<userId>     # M8
agent:<agentId>    # future Hermes actor
```

A future Hermes execution record can create an `ActivitySession` with
`actorType = AGENT`, `actorKey = agent:<id>`, and its own attribution columns
without changing the timer, review, journal or reporting model. M8 does **not**
implement Hermes, agent authentication, agent execution or agent identity
management. Human APIs always write `HUMAN`; `actorType`, `actorKey` and
`userId` are immutable after creation and cannot be supplied by the client.

---

## 2. State machine

Execution state is derived; review state is stored.

```text
(no session)
   │ start
   ▼
RUNNING ──pause──▶ PAUSED ──resume──▶ RUNNING
   │                  │
   └──────stop────────┴──────▶ COMPLETED
                                  │
                                  ├─ confirm ─▶ reviewStatus = CONFIRMED
                                  ├─ reopen  ─▶ reviewStatus = PENDING_REVIEW
                                  ├─ split   ─▶ two COMPLETED, PENDING_REVIEW
                                  ├─ merge   ─▶ one COMPLETED, PENDING_REVIEW
                                  ├─ edit    ─▶ COMPLETED (CORRECTED)
                                  └─ delete  ─▶ soft-deleted
```

- `RUNNING`: `endedAt = NULL`, `pausedAt = NULL`, `resumedAt` set.
- `PAUSED`: `endedAt = NULL`, `pausedAt` set, `resumedAt = NULL`.
- `COMPLETED`: `endedAt` set, `pausedAt = NULL`.

A database CHECK makes impossible combinations unrepresentable.

Manual entries are always completed and start `CONFIRMED`. Timer and
context-assisted sessions start `PENDING_REVIEW`.

---

## 3. Concurrency and integrity

### One open session per actor

```sql
CREATE UNIQUE INDEX "ActivitySession_one_active_per_actor"
  ON "ActivitySession" ("actorKey")
  WHERE "endedAt" IS NULL AND "deletedAt" IS NULL;
```

A second Start returns `409 TIMER_ALREADY_RUNNING`. Concurrent Starts produce
one winner; the loser gets the same conflict. No silent stop occurs.

### No overlapping completed sessions per actor

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_no_overlap"
  EXCLUDE USING gist (
    "actorKey" WITH =,
    tsrange("startedAt", "endedAt", '[)') WITH &&
  )
  WHERE ("endedAt" IS NOT NULL AND "deletedAt" IS NULL);
```

Half-open `[start, end)` allows adjacent sessions. Manual entries and completed
timer sessions share the constraint. A running session is excluded from the
constraint because its end is not known.

### Other constraints

- `endedAt >= startedAt`.
- Manual entries must be completed and have positive duration.
- `accumulatedSeconds >= 0`.
- HUMAN sessions require `userId` and `actorKey = 'human:' || userId`.
- Pause-state CHECK.
- Confirmed sessions require `confirmedAt`.
- Task-linked sessions must agree with the Task's current Project when both are
  supplied (trigger); composite FKs prove the Workspace.
- Actor/workspace/source identity is immutable after creation (trigger).
- Context rows are validated against the same Workspace (trigger).

### Stop semantics

Stop is a conditional update on `endedAt IS NULL` plus the optimistic `version`.
A concurrent Stop that loses the update re-reads the completed row and returns
it (idempotent). A sequential retry with no open timer returns
`409 TIMER_NOT_RUNNING` and creates no duplicate.

### Split/merge

- Split is allowed on completed sessions; both parts must be at least one
  second. The original is shortened; a new session is inserted; both return to
  `PENDING_REVIEW`.
- Merge requires the same owner, Project, Task, category, source, and exactly
  adjacent intervals. The later row is soft-deleted first, then the earlier row
  is extended, so the exclusion constraint cannot collide.

---

## 4. Context resolver

`packages/core/src/activity-tracking.ts` exposes
`resolveRouteContext({ pathname, search, workspaceId })`.

| Route | Resolved context | Confidence |
|---|---|---|
| `/w/:ws/projects/:projectId` | PROJECT | explicit |
| `/w/:ws/work/tasks?task=:id` | TASK | explicit |
| `/w/:ws/work/tasks?project=:id` | PROJECT | explicit |
| `/papers/:id` | PAPER | explicit |
| `/library/:id` | LIBRARY_RESOURCE | explicit |
| `/topics?topic=:id` | TOPIC | explicit |
| other Workspace route | WORKSPACE | inferred |

Rules:

- Opening a Paper identifies the Paper, never a Task.
- A generic page does not fabricate a Project or Task.
- The server re-validates every id before persisting.
- A context suggestion is shown while a timer runs. "Switch activity" changes
  the primary Project/Task only after explicit confirmation; "Attach as context"
  adds a related resource.
- `autoSwitchContext` only auto-attaches Paper/Topic/Library context; it never
  silently reassigns a Task.

---

## 5. Observed, tracked and confirmed time

| Concept | Source | Affects session duration? | Affects reports? |
|---|---|---|---|
| Observed context time | `ActivityPresence` heartbeats | No | Reported separately as `observedSeconds` |
| Tracked time | `ActivitySession` (timer/manual/context-assisted) | Yes | Yes |
| Confirmed time | `reviewStatus = CONFIRMED` | Yes | Yes, as confirmed |

A visible tab is not proof of work. Presence is capped at 120 seconds per
heartbeat and never converted into tracked time. The user must start a timer,
accept a context-assisted start, or create a manual entry.

### Idle policy

Idle detection uses only application-native signals inside ResearchFlow:
`pointerdown`, `keydown`, `mousemove`, and page visibility. No OS process,
keystroke, mouse, screenshot, browser-history or cross-application monitoring
exists.

The user chooses `OFF`, `ASK` or `PAUSE`, with a threshold and grace period.
`PAUSE` banks the running segment and pauses visibly; `ASK` shows a prompt.
Dismissing `ASK` suppresses it until the next interaction. Recorded time is
never erased.

---

## 6. Manual entry semantics

Two modes:

1. **Duration** — a date/start plus hours/minutes; the server computes `endedAt`.
2. **Start/end** — explicit timestamps.

Validation: `end > start`, at least one second, at most 24 hours. The server
computes duration; the client cannot submit a duration that contradicts the
timestamps.

Manual entries start `CONFIRMED` because they are an explicit user statement.
They still obey the overlap constraint.

---

## 7. Editing, deletion and review

| Capability | MEMBER | OWNER/ADMIN |
|---|---|---|
| View own sessions | ✅ | ✅ |
| View all Workspace sessions | ❌ | ✅ |
| Create own timer/manual entry | ✅ | ✅ |
| Edit own entry | ✅ | ✅ |
| Edit another member's entry | ❌ | ✅ + AuditEvent |
| Delete own entry (soft) | ✅ | ✅ |
| Delete another member's entry | ❌ | ✅ + AuditEvent |
| Confirm/reopen own entry | ✅ | ✅ |
| Confirm/reopen another member's entry | ❌ | ✅ |
| Split/merge own entry | ✅ | ✅ |
| Workspace report | ❌ | ✅ |
| Project/Task report totals | ✅ | ✅ |
| Project/Task by-member breakdown | own row only | all members |

Editing a completed session recomputes duration, re-checks overlap and writes
`CORRECTED` or `REASSIGNED` with the changed field names. Deletion is soft;
restore is explicit and re-checks overlap. `ActivitySessionEvent` preserves the
history; OWNER/ADMIN moderation also writes an `AuditEvent`.

Archived Projects/Tasks keep historical sessions but reject new activity.
`CANCELLED` tasks reject new activity; `DONE` tasks remain available for
retrospective logging. Moving a Task to another Project does not rewrite
historical `projectId`; new entries derive the Task's current Project.

---

## 8. Assigned Task allocation

`GET /api/w/{workspaceId}/activity/assigned-tasks` returns the caller's active
`TaskAssignment` rows, including:

- Task title, status, priority, due date, archived flag.
- Parent Project.
- Assignment timestamp and assigner snapshot.
- The caller's confirmed and pending seconds.
- Up to three recent sessions.

The start dialog and manual form use this endpoint. Selecting a Task derives its
Project server-side; a Task from another Workspace returns `404`.

---

## 9. Reporting

`getActivityReport` aggregates canonical sessions in PostgreSQL. Duration:

```sql
CASE
  WHEN endedAt IS NOT NULL THEN accumulatedSeconds
  WHEN pausedAt IS NULL AND resumedAt IS NOT NULL
    THEN accumulatedSeconds + GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now - resumedAt))))::int
  ELSE accumulatedSeconds
END
```

Scopes and filters:

- Personal (own sessions).
- Project (totals for members; by-member for OWNER/ADMIN).
- Task (totals for members; by-member for OWNER/ADMIN).
- Workspace (OWNER/ADMIN only).
- Date range: today, yesterday, this week, last week, this month, custom.
- Project, Task, category, member, source, review status.

Metrics: recorded, confirmed, pending, session count, average session, unassigned,
observed presence. Groups: Project, Task, member, category, source, day, week.

CSV export uses the same authorization and filters, bounded to 10,000 rows.

The dashboard shows today's recorded/confirmed/pending, pending-review count,
unassigned time, by-project/by-category and recent sessions. It is visibility
for research management, not productivity scoring or employee ranking.

---

## 10. Timezone strategy

- Persisted instants are UTC.
- Each session stores the IANA timezone in effect when it was recorded.
- Report presets/custom dates are resolved in the requested timezone with a
  dependency-free, two-pass DST-aware conversion.
- Grouping uses PostgreSQL `AT TIME ZONE`, so DST inside the range is respected.
- A user moving timezone does not rewrite historical local days; a report can
  still be generated in another timezone by explicit request.
- Journal date filters use UTC day boundaries. This is a documented limitation;
  reports are timezone-correct.

---

## 11. API surface

All routes are under `/api/w/[workspaceId]/activity/` and resolve the workspace
server-side.

| Method | Path | Purpose |
|---|---|---|
| GET | `/timer` | Active session + preference + server clock |
| PATCH | `/timer` | Description/category/Project/Task/context on the active session |
| POST | `/timer/start` | Start a timer (TIMER or CONTEXT_ASSISTED) |
| POST | `/timer/pause` | Pause |
| POST | `/timer/resume` | Resume |
| POST | `/timer/stop` | Stop (optional idle marker) |
| GET | `/sessions` | Bounded, filtered journal |
| POST | `/sessions` | Manual entry (duration or range) |
| GET | `/sessions/[id]` | One session |
| PATCH | `/sessions/[id]` | Correct/reassign/flag |
| DELETE | `/sessions/[id]` | Soft delete |
| POST | `/sessions/[id]/confirm` | Confirm |
| POST | `/sessions/[id]/reopen` | Reopen |
| POST | `/sessions/[id]/flag` | Flag |
| POST | `/sessions/[id]/split` | Split |
| POST | `/sessions/[id]/merge` | Merge with an adjacent session |
| POST/DELETE | `/sessions/[id]/contexts` | Attach/remove related context |
| GET | `/sessions/[id]/events` | Append-only event history |
| POST | `/sessions/confirm-bulk` | Confirm up to 100 sessions |
| GET/POST | `/categories` | List/create categories |
| GET/PATCH | `/preferences` | Idle/context preferences |
| GET | `/assigned-tasks` | Assigned Task selector data |
| POST | `/presence` | Observed context heartbeat |
| GET | `/reports` | Aggregated report |
| GET | `/reports/export` | CSV export |
| GET | `/dashboard` | Monitoring summary |

Error codes include `TIMER_ALREADY_RUNNING`, `TIMER_NOT_RUNNING`,
`TIMER_STATE_CONFLICT`, `SESSION_OVERLAP`, `SESSION_VERSION_CONFLICT`,
`PROJECT_ARCHIVED`, `TASK_ARCHIVED`, `TASK_CANCELLED`,
`TASK_PROJECT_MISMATCH`, `SPLIT_INVALID`, `MERGE_INVALID` and
`SESSION_NOT_FOUND`.

---

## 12. UI navigation

- The global tracker sits in the application header on every Workspace route.
  It shows the elapsed clock, running/paused state, current Task/Project and
  pause/resume/stop; "Start activity" opens the context-aware start dialog.
- `/w/[workspaceId]/activity` is the Research Work Journal: today's summary,
  active timer, manual entry, review queue, filters, journal table, corrections,
  split/merge, confirmation and tracking settings.
- `/w/[workspaceId]/activity/reports` is the reporting surface with scope,
  period, Project, Task, category, member, source and review filters, grouped
  tables, daily distribution and CSV export.
- Project detail includes a monthly activity summary (recorded/confirmed/
  pending/unassigned, by Task, by member, recent sessions).
- Task detail includes a monthly tracked-time summary and recent sessions.
- Navigation adds "Activity" for Workspace contexts.

---

## 13. Local development setup

Prerequisites: PostgreSQL and the existing project environment. No new service
is required.

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @paper-viewer/db prisma:generate
DATABASE_URL="postgresql://…/researchflow_dev" \
DIRECT_URL="postgresql://…/researchflow_dev" \
corepack pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma
```

The M8 migration installs `btree_gist` for the exclusion constraint. The
database role must be allowed to create the extension (or an operator must
install it first).

Disposable test databases used during verification:

```bash
createdb m8_app_test
createdb m8_e2e_test
```

Run the tests:

```bash
# Unit/component/route
DATABASE_URL=…/m8_app_test AUTH_SECRET=… INGEST_API_KEY=… \
  corepack pnpm --filter @paper-viewer/web test

# Real PostgreSQL (service + constraints)
DATABASE_URL=…/m8_e2e_test M8_TEST_DATABASE_URL=…/m8_e2e_test \
  AUTH_SECRET=… INGEST_API_KEY=… \
  corepack pnpm --filter @paper-viewer/web exec vitest run lib/activity/activity.db.test.ts

# Browser
corepack pnpm dev
DATABASE_URL=…/m8_app_test AUTH_SECRET=… INGEST_API_KEY=… \
  corepack pnpm --filter @paper-viewer/web exec playwright test tests/activity-journal.spec.ts
```

---

## 14. Known limitations

1. Journal date filters use UTC day boundaries; reports use the requested IANA
   timezone. The report surface is the timezone-correct one.
2. Project and Task summaries show **this month**, not all-time totals. This is
   deliberate: it keeps the summary query bounded.
3. Split/merge are implemented and database-tested; the browser E2E does not
   exercise the split/merge dialogs.
4. CSV export is implemented and its link is browser-verified; the downloaded
   file is not asserted in E2E.
5. Idle auto-pause is unit-tested and wired to the client; the E2E does not wait
   through a real 15-minute idle threshold.
6. Observed presence is recorded and reported separately; it is not used to
   auto-start timers or to infer confirmed work.
7. `AGENT` is a future-compatible discriminator only. No agent runtime,
   authentication, execution or Hermes integration exists.
8. `btree_gist` must be available; the migration attempts to create it.
9. Manual entries are confirmed immediately by product decision. A workspace
   that requires review of manual entries would need a policy toggle in a later
   phase.
10. Merge is intentionally conservative: only directly adjacent sessions with
    identical owner/context/source/category can be merged.
