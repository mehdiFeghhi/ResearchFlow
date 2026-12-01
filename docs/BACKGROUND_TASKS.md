# P1-T05 — Background Tasks & Activity Infrastructure

This document describes the *foundation* for asynchronous work in ResearchFlow. It adds no AI features: it supplies a durable task queue, an independent worker, status/cancellation APIs, and a general workspace activity feed.

## 1. Architecture decision

| Option considered | Decision |
|---|---|
| **PostgreSQL table + polling worker** | **Chosen.** Already deployed for every self-hosted install; gives durable state, queryable history, and transaction/claim semantics with zero new infrastructure. |
| Redis + BullMQ / external managed queue | Rejected: no application code uses Redis today; would add a mandatory service and contradict the P1-T04 self-hosting goal. |
| Generalize `DailyDigest.lockedAt`/`pendingPaperIds` only | Kept as-is for the digest; it is special-purpose and has no per-task status, retries or history. The new task store reuses its optimistic-claim *pattern*. |
| `after()`-only background work | Still used by the save route for short best-effort work. Unbounded/serverless-hard-kill semantics make it unsuitable for durable tasks; tasks are for work that must survive restarts. |
| PostgreSQL advisory locks | Not needed: a conditional `UPDATE ... WHERE status = …` is connection-independent and already covered by tests. |

## 2. Data model (Prisma, PostgreSQL)

Migration `20261121224847_background_tasks_and_activities` adds:

- `enum TaskStatus { PENDING QUEUED RUNNING COMPLETED FAILED CANCELLED }`
- `enum ActivityType { PAPER_CREATED PAPER_UPDATED PAPER_DELETED PDF_UPLOADED PAPER_PROCESSED AI_ANALYSIS_REQUESTED AI_ANALYSIS_COMPLETED RESEARCH_COLLECTION_MODIFIED USER_SETTINGS_CHANGED TASK_CREATED TASK_COMPLETED TASK_FAILED TASK_CANCELLED }`
- `BackgroundTask`: `id` (cuid), `workspaceId`, `createdById`, `type`, `payload` (JSON), `status`, `idempotencyKey`, `runAfter`, `attempts`, `maxAttempts`, `progress`, `progressMessage`, `lockedAt`, `lockedBy`, `queuedAt`, `startedAt`, `finishedAt`, `lastError`, `result`, timestamps. Unique `(workspaceId, idempotencyKey)`; indexes `(status, runAfter)`, `(workspaceId, createdAt)`, `(workspaceId, type)`.
- `Activity`: `id`, `workspaceId`, `actorId`, `type`, `resourceType`, `resourceId`, `metadata` (JSON), `createdAt`; indexes `(workspaceId, createdAt)`, `(workspaceId, type)`, `(workspaceId, resourceType, resourceId)`.
- Relations to `User` and `Workspace` with `onDelete: Cascade`; all API reads are workspace-scoped.

Both tables are **general application state**, not security audit logs. `metadata`, task `payload`/`result` and error strings pass through `sanitize.ts`: flat scalar keys only (max 20 keys / 4 KB), sensitive key names (`apiKey`, `token`, `secret`, `password`, `authorization`, `cookie`, `webhook`, …) and nested objects are dropped; errors are capped at 200 chars with Bearer tokens, credentials in URLs and key=value secrets redacted.

## 3. Task lifecycle

```
PENDING ──► QUEUED ──► RUNNING ──► COMPLETED   (terminal)
   │           │          │
   │           │          └──────► FAILED ──► PENDING (retry, capped backoff)
   └───────────┴──► CANCELLED ◄────┘          (terminal)
```

- `PENDING → RUNNING`: an eligible row (`runAfter <= now`, unlocked or stale lock) is claimed by a worker via a conditional `updateMany`; the winning worker increments `attempts` and sets `lockedAt`/`lockedBy`/`startedAt`. Losers get `count = 0` and skip the task — **no duplicate execution** across workers.
- `RUNNING → COMPLETED | FAILED`: handlers report progress (`reportProgress`) and return a small JSON result. One failing handler cannot stop the worker loop.
- `FAILED → PENDING`: automatic retry while `attempts < maxAttempts`, with backoff `min(1000 * 2^(attempts-1), 60000)` ms. Final failure writes a sanitized `lastError` and a `TASK_FAILED` activity.
- `RUNNING → PENDING`: **crash recovery only** — any lock older than `TASK_STALE_AFTER_MS` is requeued by the worker's recovery timer (also run at worker start). This means execution is *at least once*; handlers must be idempotent (use `idempotencyKey` / natural keys).
- Cancellation is allowed from `PENDING`, `QUEUED`, `FAILED` (API). A cancelled task is re-checked before execution and before storing results, so a late handler cannot resurrect it. `RUNNING` returns HTTP 409.
- `COMPLETED` and `CANCELLED` are terminal — any transition out of them throws `TaskStateError`.

## 4. Worker

`apps/web/scripts/task-worker.ts` — standalone process, same image as the web app:

```bash
# local (loads .env)
pnpm tasks:worker
# self-hosted Compose (no Docker build changes needed)
docker compose -f docker-compose.prod.yml up -d worker
```

- `createWorker()` polls every `TASK_POLL_INTERVAL_MS`, claims up to `TASK_WORKER_CONCURRENCY` tasks per tick, and runs each handler in isolation.
- **Heartbeats** refresh `lockedAt` for in-flight tasks every `TASK_HEARTBEAT_MS`; the heartbeat interval is clamped below half the stale threshold.
- **Structured logging**: one JSON object per line with `ts`, `worker`, `workerId`, `level`, `event` and task ids/durations — never payloads, keys or stacks.
- **Graceful shutdown** on SIGTERM/SIGINT: stop polling, give in-flight handlers up to `TASK_SHUTDOWN_GRACE_MS`, requeue this worker's `RUNNING` rows, disconnect Prisma, exit 0.
- **Handler registry**: `infrastructure.noop` (a harmless smoke-test handler) plus feature handlers registered explicitly in `scripts/task-worker.ts`. P1-T06 adds `embedding.generate` (`lib/embedding/task-handler.ts`); unknown task types are rejected at creation time by the API, so no arbitrary code execution is possible via the API. Embedding tasks are admin-only and require a `paperId` (see `EMBEDDING_ARCHITECTURE.md`).
- **No new dependency**: the worker uses `tsx`, already present in `packages/db` devDependencies and in the P1-T04 image; the Compose service overrides the image `command` exactly like the existing `migrate` service. No Redis, broker or new worker package.

## 5. APIs

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/tasks` | Create a task (type must be registered; payload sanitized; optional `idempotencyKey`, `runAfter`, `paperId` checked with `canAccessPaper`, `maxAttempts`) → `201 { task }`. `embedding.generate` additionally requires owner/admin and a `paperId`. |
| `GET` | `/api/tasks?status=&type=&limit=` | List tasks; members see only their own, admins see the workspace |
| `GET` | `/api/tasks/:id` | Task status/detail; same ownership rule; public serializer omits locks/workspace internals |
| `POST` | `/api/tasks/:id/cancel` | Cancel an eligible task → `200` or `409` |
| `GET` | `/api/activities?type=&resourceType=&resourceId=&limit=` | Workspace activity feed (newest first, capped at 200) |

All require a signed session; `workspaceId` always comes from `getCurrentUser()`, never from the request. Invalid input yields `400`, missing rows `404`, state conflicts `409`. Errors contain no stack traces or execution internals.

## 6. Operations

**Monitoring:** `docker compose -f docker-compose.prod.yml logs -f worker` (JSON events: `worker_started`, `task_completed`, `task_failed`, `task_retry_scheduled`, `poll_failed`, `heartbeat_failed`, `stale_recovery_failed`, `worker_stopped`). Watch repeated `task_failed` for one type and any `poll_failed`; `GET /api/tasks?status=FAILED` shows sanitized `lastError`.

**Failure recovery:** a crashed worker's tasks are requeued automatically after `TASK_STALE_AFTER_MS` (default 2 min). To force recovery after changing that value, restart the worker. Exhausted tasks remain `FAILED` with `lastError`; an operator can cancel them via the API, fix the underlying issue and enqueue a fresh task with the same `idempotencyKey` (the old row must be cancelled first, since the key is unique per workspace).

**Retention:** nothing is deleted automatically — task/activity history is valuable for debugging and is included in the PostgreSQL backup. If a deployment needs a retention policy, delete old `Activity` rows and terminal `BackgroundTask` rows on a schedule with a `WHERE createdAt < … AND status IN ('COMPLETED','CANCELLED')` guard; do not delete `FAILED`/`RUNNING` rows automatically.

**Scaling:** run more `worker` replicas with `docker compose up -d --scale worker=3`; claims are conditional updates, so each task runs once. Concurrency per process is `TASK_WORKER_CONCURRENCY`.

## 7. Known limitations

- At-least-once execution: handlers must be idempotent; a crash after side effects but before `COMPLETED` will retry the task.
- No per-task hard cancel signal for an already-running handler; cancellation is checked at start and before result persistence.
- No priority lanes or scheduled recurring tasks (a `runAfter` timestamp is supported, scheduling is the caller's job).
- Activity recording is currently emitted by the task lifecycle; wiring additional domain events (paper created, settings changed, …) into existing routes is a follow-up, intentionally outside this task's scope so previously reviewed security code remains untouched.
