# M1 — Worker Reliability and Operational Safety

**Scope:** background task lease fencing, poison-task bounding, graceful shutdown semantics,
and durable audit-spool draining.
**Implementation branch/PR:** `fix/m1-worker-reliability` (M1 workstream A).
**Migration:** `packages/db/prisma/migrations/20261216210000_m1_background_task_lease_fencing/migration.sql`
(additive `BackgroundTask.lockToken TEXT NULL`).

## 1. Lease fencing

### Problem

Previously a task claim recorded only `lockedBy` and `lockedAt`, and completion/failure
used `where: { id, status }`. If a worker paused longer than `TASK_STALE_AFTER_MS`, another
worker could recover and reclaim the row; the original worker could still commit a result,
overwrite the new owner's state, or schedule a retry. Lease expiry was advisory rather than
an ownership boundary.

### Implementation

- `claimTask` generates a fresh UUID `lockToken` per claim, persisted with
  `status = RUNNING`, `lockedBy = workerId`, `lockedAt = now`, and increments `attempts`.
- Completion, failure, retry, and progress updates require the exact lease token and owner
  in the SQL `WHERE` predicate (`status`, `id`, `lockToken`, and normally `lockedBy`).
  A stale worker's conditional update matches zero rows and returns `false`/`{ count: 0 }`.
- The worker discards a late result or late failure when the fenced transition fails:
  it logs `task_result_discarded`, records no completion/failure activity, and does not
  schedule a retry.
- Heartbeats remain restricted to `id IN active`, `status = RUNNING`, and
  `lockedBy = workerId`; once another worker reclaims a task, the old worker's heartbeat
  cannot update the new owner's row.
- Cancellation still clears the lock fields and sets `CANCELLED`; a later worker completion
  fails the `status = RUNNING` predicate and can never resurrect the cancelled task.
- Graceful shutdown releases only rows still `RUNNING` and owned by that worker's unique
  `workerId`, clearing `lockToken`. Work that outlives the grace period is requeued for
  another worker (documented at-least-once semantics; handlers must remain idempotent).
- Prisma schema/client validation and migration apply normally; migration is additive and
  compatible with a rolling app/worker update because old rows simply have `lockToken NULL`
  and are still claimable/recoverable.

## 2. Poison-task / retry bounds

- Handler failures follow the existing bounded lifecycle: `attempts` is incremented at
  claim; the task is retried with capped exponential backoff (1s, 2s, 4s, ... capped at 60s)
  while `attempts < maxAttempts`; at `attempts >= maxAttempts` it ends `FAILED` with
  `lastError` (sanitized) and a `TASK_FAILED` activity record.
- Stale recovery now enforces the same bound: `requeueStaleTasks` selects stale `RUNNING`
  rows (up to 100 per pass) and:
  - if `attempts >= maxAttempts`, marks the row terminal `FAILED`, sets `finishedAt`, clears
    lock fields, stores the diagnostic
    `Task lease expired on attempt N/M; marked FAILED to stop poison-task retries`, and
    increments the `exhausted` counter (worker logs `task_poisoned`);
  - otherwise requeues it to `PENDING` with cleared locks and progress message
    `recovered after worker restart`.
- Recovery updates are conditional on row id, status, stale threshold, and prior lock token,
  so concurrent recoverers cannot double-process or overwrite a live reclaim.
- `TASK_MAX_ATTEMPTS` (default 3; 1–10) controls the default for newly created tasks and can
  be overridden per task by API callers within the same bounds (`maxAttempts` on the row).
- Operators can find terminal failures via `BackgroundTask` rows with `status = FAILED`
  (`lastError`, `progressMessage`, `attempts`, `maxAttempts`, timestamps) and the metrics
  endpoint's background-task counts. Recovery from a terminal failure requires fixing the
  cause and creating a new task/reprocessing the resource; there is no silent infinite retry.

## 3. Audit-spool lifecycle and draining

### Durability and idempotency

- `spoolAuditEvent` writes one complete JSON line and `fsync`s it before returning. Each new
  entry includes a random UUID `spoolId`.
- `drainAuditSpool` writes `id = spoolId` on the `AuditEvent` insert. If an earlier drain
  committed the row but crashed before rewriting the file, retrying hits Prisma `P2002`
  (unique primary key) and is counted as `deduplicated`/delivered instead of creating a
  duplicate row. Legacy entries without `spoolId` retain documented at-least-once semantics.
- Successful and deduplicated lines are removed; failed lines, unattempted lines (drain
  limit), and corrupt/unparseable lines are kept verbatim on disk. Rewrites write a temp
  file, `fsync` it, then atomically rename. A file containing only corrupt lines is retained.
- Writers and the drainer use short atomic mkdir locks (`.jsonl.lock` and a global
  `.audit-spool-drain.lock`, stale after 30s/120s respectively) and bounded waits, preventing
  append/rewrite races and concurrent drainers. A drain that cannot acquire the global lock
  returns an error (`audit spool drain already in progress`) and touches nothing.
- Drain results expose `drained`, `deduplicated`, `failed`, `remaining`, and up to ten
  sanitized error summaries. `AuditDeliveryError` still surfaces spool failure to
  security-critical callers; ordinary callers use `recordAuditSafe`.

### Authorization and execution paths

- **Operator CLI:** `pnpm audit:spool:drain` (or the same TypeScript script with the
  deployment's `DATABASE_URL`/spool directory). There is no unauthenticated HTTP endpoint;
  authority is the operator's filesystem access to the spool and database credentials.
  Run it as the same service account that owns `AUDIT_SPOOL_DIR`.
- **Task worker (automatic):** the production worker runs a drain on startup and periodically
  (`AUDIT_SPOOL_DRAIN_INTERVAL_MS`, default 60,000 ms, minimum enabled 5,000 ms, `0`
  disables; max 3,600,000). It logs a structured `audit_spool_drain` result when anything was
  drained, deduplicated, failed, or skipped. The Compose `app` and `worker` services share
  the `app_logs` volume and `AUDIT_SPOOL_DIR=/app/logs/audit-spool`; host-native units share
  `/var/lib/researchflow/logs/audit-spool`.
- **Observability:** `/api/health` reports `auditSpoolPending` and `status: "degraded"` when
  pending entries exist; `/api/metrics` exposes the backlog count; drain logs are structured
  JSON. Drain failures are non-fatal to task processing and retry next interval.
- **No silent loss:** if both PostgreSQL and the spool write fail, callers receive
  `AuditDeliveryError` with `spooled: false`; ordinary wrappers log a critical event.

## 4. Configuration

| Variable | Default | Meaning |
|---|---|---|
| `TASK_WORKER_CONCURRENCY` | 2 | Concurrent task handlers per worker |
| `TASK_POLL_INTERVAL_MS` | 1000 | Poll/claim interval |
| `TASK_STALE_AFTER_MS` | 120000 | Lease expiry threshold for stale recovery |
| `TASK_HEARTBEAT_MS` | 15000 | Heartbeat refresh interval (clamped to stale/2) |
| `TASK_SHUTDOWN_GRACE_MS` | 25000 | Graceful shutdown wait before releasing locks |
| `TASK_MAX_ATTEMPTS` | 3 | Default attempts for new tasks; stale recovery also stops here |
| `AUDIT_SPOOL_DIR` | `$LOG_DIR/audit-spool` or tmp | Durable spool directory shared by app/worker |
| `AUDIT_SPOOL_DRAIN_INTERVAL_MS` | 60000 | Worker drain interval; 0 disables automatic drain |
| `TASK_STALE_AFTER_MS`/DB load | — | Stale passes process up to 100 rows each |

## 5. Tests and evidence executed in M1

- Unit suites (Vitest, in-memory store/worker):
  - `apps/web/lib/background/store.test.ts`
  - `apps/web/lib/background/worker.test.ts`
  - `apps/web/lib/logging/audit-spool.test.ts`
  - Result: **3 files passed, 31 tests passed** (includes lease-token fencing rejection for
    completion/failure/retry/progress, stale worker result discard, poison task terminal
    failure, max-attempt retry stop, spool `P2002` dedupe, corrupt-line preservation,
    concurrent-drain lock, interval parsing).
- Real PostgreSQL 16 integration test
  (`apps/web/lib/background/store.db.test.ts`, gated by `BACKGROUND_TEST_DATABASE_URL` in CI):
  - Applied all migrations including the new fencing migration to disposable
    `rf_m1_worker_test`.
  - Result: **1 file passed, 3 tests passed** (concurrent claim yields one owner; stale
    token completion/failure rejected after re-claim; stale poison task ends `FAILED`).
- `pnpm -r lint` — PASS.
- CI `PostgreSQL migrations and DB-gated tests` runs `store.db.test.ts` with
  `BACKGROUND_TEST_DATABASE_URL=$SUITE_DATABASE_URL` and exercises fresh migration history.

## 6. Remaining limitations

- Task handlers are still awaited without abort signals; graceful shutdown waits the
  configured grace period and then requeues work, so a handler that outlives the grace window
  can execute twice (documented at-least-once contract; handlers rely on idempotency keys and
  natural uniqueness).
- The spool filesystem is local/volume storage; a lost host disk is outside database backup
  scope. Drain uses one directory at a time as configured.
- A worker process killed abruptly mid-drain leaves a lock directory until the stale timeout
  (up to 120s for the global drain lock; 30s for a file lock), then the next pass recovers.
- AuditEvent rows with legacy spool entries (pre-M1, no `spoolId`) can duplicate on an
  ambiguous commit; new entries are deduplicated by primary key.

## 7. Final-candidate verification (2026-12-17, `f94316a`)

- Targeted worker/spool suites on a fresh disposable PostgreSQL database with all 82 migrations: `store.test.ts`, `worker.test.ts`, `audit-spool.test.ts`, `store.db.test.ts` — **4 files / 34 tests passed** (31 unit tests including fencing/dedupe/corrupt-line/lock/interval parsing + 3 real-DB concurrency/fencing/poison tests).
- Full DB-gated suites on the final code tree: `packages/db` **33 files / 315 tests passed**; `apps/web` **266 files passed / 6 skipped, 2,359 tests passed / 21 skipped**.
- Fresh migration count is **82** (additive `BackgroundTask.lockToken` migration included) with 0 failed and zero drift; upgrade rehearsal **80 → 82** preserved the fixture with `failedMigrations: 0` and `drift: none`.
- Required CI check `PostgreSQL migrations and DB-gated tests` passed on final `main` `f94316a`, including `BACKGROUND_TEST_DATABASE_URL` tests.
- PR #39 fixed the test harness `psql` URI query-parameter incompatibility (`psqlConnectionUrl` strips Prisma-only `?schema=public` only for the `psql` subprocess); disposable-database guards and production authentication semantics are unchanged. Both previously failing migration rehearsal tests pass independently, together, and in the full `packages/db` suite.
