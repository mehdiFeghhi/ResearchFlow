# T3-6 R-01 Independent Concurrency Re-audit

**Verdict:** `PASS`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc`
**Audit mode:** Strictly read-only. No source, test, schema, migration,
configuration or existing documentation was modified. The only file added is
this report.
**Inputs:** `docs/architecture/T3-6-R01-REMEDIATION-IMPLEMENTATION-REPORT.md`,
`docs/architecture/T3-6-P2-REMEDIATION-INDEPENDENT-RE-AUDIT.md`.

---

## 1. Executive Verdict

`R-01` is independently verified as resolved.

The original defect was a forced reprocess racing with backfill orphan recovery
and creating two active `document.extract` tasks for the same `DocumentVersion`.
I reproduced the corrected behavior against a fresh disposable PostgreSQL
database with the published migration history using the real production
functions: the forced-vs-backfill scenario produced exactly **one** task in
**5/5** repetitions, and every other required concurrency probe also produced a
single active operation per version.

The advisory lock is real and correctly scoped:

- the key is the deterministic `(workspaceId, documentId, documentVersionId)`
  triple, not a request ID or idempotency key;
- the active lookup, exact-key lookup and insert all execute inside one
  transaction that holds `pg_advisory_xact_lock` on that key;
- no production path inserts a `document.extract` task outside that locked
  transaction;
- lock ordering is document-version allocation first (own transaction), then
  extraction (separate transaction); the two are never nested.

No new P0/P1/P2 defect was found. The only observations are the documented
non-blocking boundaries (32-bit lock-key hashing, direct external inserts with
arbitrary keys, and the established "forced request reuses active work"
contract), none of which is a correctness defect in the supported lifecycle.

---

## 2. Branch and HEAD

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc` |
| Expected baseline ancestor | yes |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Staged files | 0 |
| Tracked modified files | 35 (pre-existing set plus the remediation `store.ts` edit) |
| Untracked entries before this report | 47 |
| Schema diff | 0 lines |
| Migration changes | 0 |
| `git diff --check` | clean |

The remediation remains uncommitted working-tree work on the expected baseline;
no commit, push, stage, branch switch, reset, clean, stash, rebase or merge
exists.

---

## 3. Root Cause Confirmation

The implementation report's root cause is correct. Before the fix,
`enqueueExtractionTask` did three unlocked steps:

1. `findActiveExtractionTask` (read);
2. `findUnique` on `(workspaceId, idempotencyKey)`;
3. `createTask` (insert guarded only by the unique index).

A forced reprocess used the `:force:<nonce>` key and backfill used the base
`t3-6:extract:<ws>:<version>:<sha>:<configHash>` key. Both could pass the active
read before either committed; because the keys differed, the unique constraint
could not collapse them, and two `PENDING` tasks committed for one version. The
same check existed in `reprocessDocument` as an optimization, but the real race
was the non-atomic `enqueueExtractionTask` boundary.

The remediation's logical boundary — one active extraction operation per
`(workspaceId, documentId, documentVersionId)` — is the right invariant and is
independent of the requested idempotency key.

---

## 4. Advisory Lock Correctness

Inspected in `apps/web/lib/documents/document-lifecycle.ts`:

| Check | Result |
|---|---|
| Deterministic key | `extractionLockKey` returns `t3-6:extract:<workspaceId>:<documentId>:<documentVersionId>` for every call. |
| Same boundary for all paths | The only production creators of `document.extract` are the two `enqueueExtractionTask` call sites (`enqueuePaperFileProcessing` and `reprocessDocument`). `document-task-handlers.ts` creates `document.chunk` tasks; `packages/db/src/embeddings.ts` creates `EMBEDDING_INDEX_TASK_TYPE`; neither is an extraction task. |
| Active lookup + exact lookup + insert under one lock | Lines 185–257: `pg_advisory_xact_lock` is the first statement in the transaction; `findActiveExtractionTask(tx, …)`, the exact-key `tx.backgroundTask.findUnique`, and `createTask(tx, …)` all follow inside the same transaction. |
| Transaction-scoped semantics | The SQL uses `pg_advisory_xact_lock`, not `pg_advisory_lock`. It is released on commit or rollback and cannot leak across pooled connections. |
| Transaction remains open through the decision | Prisma's interactive `$transaction` callback returns only after the task was created or an existing task was selected; the lock releases on the subsequent commit. |
| No unlocked insert | No other production path creates a `document.extract` `BackgroundTask`. The insertion is inside the locked transaction. |
| No request-only / key-only scope | The lock string contains only Workspace, Document and DocumentVersion. `forceNonce`, `retryToken` and the idempotency key are not part of it. |
| Lock ordering | `createDocumentVersionForFile` takes its own transaction-scoped advisory lock on `t3-6:document-version:<documentId>` and commits before `enqueueExtractionTask` is called. The extraction transaction takes no Document/DocumentVersion row locks. There is no nested acquisition and therefore no lock-order inversion. |

### Direct lock-contention probe

Two independent Prisma connections against the disposable database:

```json
{
  "deterministicHash": true,
  "distinctKeyHash": true,
  "heldWhileHeld": false,
  "otherKeyHeldWhileHeld": true,
  "acquirableAfterCommit": true
}
```

While one transaction held `pg_advisory_xact_lock(hashtext(key))`, a second
connection could not acquire the same key but could acquire a different key, and
the same key became acquirable again after the holder committed. This confirms
determinism, distinctness and transaction-scoped release.

---

## 5. Transaction and Lock Ordering

- Version allocation: `pg_advisory_xact_lock(hashtext('t3-6:document-version:<documentId>'))`
  in `createDocumentVersionForFile`'s transaction, committed before enqueue.
- Extraction enqueue: `pg_advisory_xact_lock(hashtext('t3-6:extract:<ws>:<doc>:<version>'))`
  in a separate transaction.

No caller invokes `enqueueExtractionTask` while the version-allocation
transaction is still open. The extraction transaction locks no `Document` or
`DocumentVersion` rows, so it cannot deadlock with the monotonic activation path
(`Document`/`DocumentVersion` `FOR UPDATE`). The concurrent-batch,
concurrent-version and activation probes completed without deadlocks or
timeouts.

---

## 6. Forced and Non-Forced Behavior

Independently observed with the real functions:

| Scenario | Result |
|---|---|
| No active task + forced | New forced task, `QUEUED` |
| Active base-key task + forced | Existing task reused, `IN_PROGRESS`, same task ID, one task |
| Active forced task + backfill | Backfill skipped (`enqueued: 0`), one task |
| Two forced requests, different `requestId` | One task; one `QUEUED`, one `IN_PROGRESS` |
| Forced vs non-forced | One task; one `QUEUED`, one `IN_PROGRESS` |
| Same `requestId` duplicate race | One task; both `QUEUED`; same task ID (existing contract) |
| Forced after terminal `FAILED` | New `PENDING` task; old `FAILED` preserved; version still `PENDING` |
| Forced after successful READY | New task; version stays `READY`; current pointer preserved |
| Retryable `PENDING` task (future `runAfter`) | Reused; `runAfter` and retry policy preserved |
| Settled `COMPLETED` prior task | New forced task created; exactly one active remains |

Force is not disabled: a settled prior operation does not block a legitimate
future forced request, and a forced request with no active work creates a forced
task. Concurrent forced requests are serialized onto one active operation, which
is the approved contract.

---

## 7. Concurrency Probe Results

Fresh disposable database `r01_audit_1796829325` with all 65 migrations applied.
Probes used `PrismaClient`, `enqueuePaperFileProcessing`, `reprocessDocument`,
`enqueueExtractionTask`, `runBackfillBatch`, `findBackfillCandidates`,
`transitionTask`, `requeueStaleTasks` and `createTask` directly against real
PostgreSQL; no mock replaced the advisory lock, transaction, uniqueness
constraint or task rows.

### 7.1 Forced reprocess vs orphan recovery — repeated 5 times

```
run 0: tasks=1, state=IN_PROGRESS, statuses=[PENDING]
run 1: tasks=1, state=QUEUED,      statuses=[PENDING]
run 2: tasks=1, state=QUEUED,      statuses=[PENDING]
run 3: tasks=1, state=QUEUED,      statuses=[PENDING]
run 4: tasks=1, state=QUEUED,      statuses=[PENDING]
```

**5/5 one task.** The pre-remediation audit observed **5/5 two tasks**; the
defect no longer reproduces.

### 7.2 Full probe summary

| Probe | Persisted evidence | Result |
|---|---|---|
| Two forced requests (different IDs) | 1 task, `PENDING`; states `IN_PROGRESS`, `QUEUED` | pass |
| Forced vs non-forced | 1 task, `PENDING`; states `IN_PROGRESS`, `QUEUED` | pass |
| Four concurrent backfill recoveries, one orphan | 1 task, 1 version; batches enqueued `[1,0,0,0]` | pass |
| Forced with an existing active base-key task | 1 task; `IN_PROGRESS`; same task ID | pass |
| Forced after terminal failure | 2 rows: 1 `FAILED`, 1 `PENDING`; version `PENDING` | pass |
| Forced after successful READY | 1 new `PENDING` task; version `READY`; current preserved | pass |
| Worker claim vs forced reprocess | 1 task, `RUNNING`; forced `IN_PROGRESS` | pass |
| Lease recovery + backfill + forced | 1 task, `PENDING`; backfill `enqueued: 0`; forced `IN_PROGRESS` | pass |
| Different DocumentVersions of one Document | 2 tasks, 2 distinct versions (1 and 2) | pass |
| Same `requestId` duplicate race | 1 task; both `QUEUED`; same task ID | pass |
| Active forced task, then backfill | 1 task; backfill `enqueued: 0` | pass |
| Retryable task (future `runAfter`) | 1 task reused; `runAfter` preserved | pass |
| Settled `COMPLETED` task, then forced | 2 rows total; 1 new `PENDING`; new task ID | pass |
| Backfill still recovers an orphan (F-02) | 1 discovery, 1 enqueue, 1 task; version `PENDING` | pass |

### 7.3 Duplicate-active check

Database-wide query for `document.extract` tasks in `PENDING`/`QUEUED`/`RUNNING`
grouped by `payload.documentVersionId` returned **0** versions with more than one
active task in both the audit database and the shared disposable test database.

---

## 8. Persisted Task-State Evidence

The probes inspected actual rows, not just return values:

- Forced-vs-orphan runs: one `PENDING` row whose `payload.documentVersionId`
  matched the orphan version; no second row.
- Two-forced and forced-vs-non-forced: one `PENDING` row for the target version.
- Terminal case: `FAILED` and `PENDING` rows both exist for the same version, but
  only one is active; the old terminal row is not mutated into the new one.
- Success case: the new row exists while the version remains `READY` and
  `Document.currentVersionId` still points at the successful version.
- Claim race: the single row is `RUNNING` under the worker lock; no duplicate.
- Lease race: the single row is requeued/reused; no duplicate; no new version.
- Different-version probe: two rows with distinct version IDs, version numbers
  `[1, 2]`.
- Same-request duplicate: one row, both calls returned its ID.

---

## 9. P2002 and Rollback Behavior

`createTask` gained an optional `throwOnConflict` flag
(`apps/web/lib/background/store.ts`). When set, a `(workspaceId, idempotencyKey)`
unique violation is rethrown so the enclosing interactive transaction rolls back
cleanly; `enqueueExtractionTask` retries once and observes the committed row on
the next pass. The default (`throwOnConflict` absent/false) still performs the
original read-back and is unchanged for chunk and other task creation.

Independent checks:

| Check | Evidence |
|---|---|
| Default behavior unchanged | Two `createTask` calls with the same key returned the same row; 1 persisted row |
| Conflict retry converges | A synthetic external-writer simulation used a different `documentId` (hence a different lock key) with the same version and base key; both calls returned the same task ID and exactly 1 row persisted |
| No partial row after conflict | The losing transaction persisted nothing; the same-key row count is 1 |
| No unrelated task returned | The retry returned the same-key task, not another version's task |
| Bounded retry | `for (let attempt = 0; attempt < 2; attempt += 1)`; a second conflict is thrown, never looped indefinitely |
| No pre-commit visibility | The second caller blocks on `pg_advisory_xact_lock` until the winner commits, then reads the committed row; the lock probe confirmed the held/keyed behavior |
| Terminal does not block permanently | `FAILED` and `COMPLETED` prior attempts both allowed a new forced task |

Boundary: a direct external writer that inserts a `document.extract` row with an
arbitrary idempotency key (not the service key scheme) is outside the lifecycle
service and cannot be prevented by the per-version lock. The supported service
boundary is `enqueueExtractionTask`; all production callers use it.

---

## 10. Regression Results

Official suites, run independently:

| Suite | Result |
|---|---|
| T3-6 lifecycle DB (`t3-6-lifecycle.db.test.ts`; 42 pre-existing + 13 R-01) | **55 passed** |
| F-01 unit (`document-processing-status.test.ts`) | **14 passed** |
| F-01 UI (`paper-processing-status.test.tsx`) | **6 passed** |
| Task store (`store.test.ts`) | **8 passed** |
| Worker (`worker.test.ts`) | **11 passed** |
| Reprocess route (`route.test.ts`) | **4 passed** |
| Focused unit/UI/store/worker/route combined | **43 passed** |
| Web DB handlers/integration/audit/paper-file (5 files) | **49 passed** |
| Package DB (generation, chunk, extraction, embedding, tenancy, OCR; 6 files) | **86 passed** |
| Full web suite | **156 files passed / 35 skipped; 1271 tests passed / 366 skipped (1637)** |
| `tsc` `@paper-viewer/db` | clean |
| `tsc` `@paper-viewer/web` | clean |
| `pnpm -r lint` | 4/4 workspace projects clean |
| `prisma validate` | valid |
| `prisma migrate status` | 65 migrations, up to date |
| Production `next build` | succeeded |
| `git diff --check` | clean |

The T3-6 suite confirms F-01 and F-02 remain fixed: the READY current-version
precedence tests, the orphan recovery tests, the failed-newer-version
non-displacement test, and the backfill candidate/limit/isolation tests all
passed. The new R-01 tests are included in the 55.

The full-run skips are the pre-existing database suites that require explicit
disposable-database environment variables; those suites were executed separately
above. Not run / not exercised: real S3/MinIO, a live worker process with real
lease expiry and graceful shutdown, Qdrant, Docling/OCR/VLM, an embedding
provider, and browser E2E.

---

## 11. Remaining Limitations

- **32-bit lock hashing:** `hashtext` can collide, which would briefly serialize
  two unrelated versions. It cannot create duplicate work, lose a task or
  corrupt a version. Non-blocking P3 observation.
- **External arbitrary-key writers:** a direct database insert with a key
  outside the service scheme bypasses the lock. The service path and the
  same-key conflict retry are safe; arbitrary external inserters are outside the
  supported boundary.
- **Forced requests reuse active work:** when any active task exists, a forced
  request returns the established `IN_PROGRESS` contract and reuses that task
  rather than preempting it. This is intentional and is what preserves the
  one-active-operation invariant.
- **Duplicate-submission asymmetry:** a same-`requestId` duplicate that arrives
  after the first request committed is reported `IN_PROGRESS` by the existing
  outer active check, while a racing duplicate is reported `QUEUED`. Both reuse
  the same single task; the asymmetry predates the remediation and is not a new
  defect.
- **Legacy rows:** the remediation prevents new duplicates but does not
  retroactively merge duplicate active rows created before it. The audit found
  zero such rows in both databases.
- `R-02` and `R-03` remain out of scope P3 findings and were not reopened.

No P0/P1/P2 finding was introduced by the remediation.

---

## 12. Git Preservation Evidence

| Item | Result |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` (unchanged) |
| HEAD | `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc` (unchanged) |
| Staged files | 0 |
| Commit / push / merge / rebase / branch switch | none |
| Reset / clean / stash / discard | none |
| Tracked modified files | 35 (pre-existing set, unchanged by this audit) |
| Untracked entries before this report | 47 (pre-existing) |
| `docs/product/` | four files, untouched |
| Schema diff / migration changes | 0 / 0 |
| Deletions | none |
| `git diff --check` | clean |
| Files added by this audit | only `docs/architecture/T3-6-R01-REMEDIATION-INDEPENDENT-RE-AUDIT.md` |

The temporary probe files used to obtain the evidence were created under a
dot-prefixed name inside `apps/web`, executed, and removed before this report;
no probe artifact remains in the working tree.

---

## Final Decision

**`PASS`**

- R-01 is independently verified as resolved: forced reprocess and orphan
  recovery persist exactly one active extraction task per version, including
  **5/5** repetitions of the original forced-vs-backfill failure scenario.
- Advisory locking, transaction boundaries and lock ordering are correct.
- Forced and non-forced semantics, retryable/terminal behavior, claim/lease
  interaction, cross-version and P2002/rollback behavior all pass independent
  real-PostgreSQL probes.
- F-01/F-02 regressions remain green; no new P0/P1/P2 was found.

No commit, push, stage, branch switch, reset, clean, stash, rebase or merge was
performed. The audit stops here.
