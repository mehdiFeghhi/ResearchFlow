# T3-6 R-01 Forced Reprocess Concurrency Remediation

**Verdict:** `PASS`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc`
**Finding input:** `docs/architecture/T3-6-P2-REMEDIATION-INDEPENDENT-RE-AUDIT.md` (`R-01`)
**Related artifacts:**
`docs/architecture/T3-6-INDEPENDENT-ACCEPTANCE-AUDIT.md`,
`docs/architecture/T3-6-P2-REMEDIATION-IMPLEMENTATION-REPORT.md`.

> This mission remediates only `R-01`. It does not change `R-02`, `R-03`, status
> precedence, UI behavior, storage, OCR, embeddings, Qdrant or retrieval, does
> not start T3-7, does not change the Prisma schema or migrations, and does not
> commit, push, stage, branch-switch, reset, clean, stash, rebase or merge.
> Every pre-existing modified and untracked file is preserved.

---

## 1. Executive Verdict

`R-01` is fixed.

The original audit reproduced a **forced reprocess racing with backfill orphan
recovery** creating **two active `document.extract` tasks** for the same
`DocumentVersion` in 5/5 PostgreSQL probes (one `:force:<nonce>` key and one base
key). After this remediation the same real-function scenario persists exactly
**one** task, and the same race repeated 5/5 times passed.

The correction is a transaction-scoped PostgreSQL advisory lock that makes the
"is an extraction already active for this version?" check and the task insert a
single serialized operation. It does not rely on matching idempotency keys, does
not remove forced reprocessing, does not add a queue/table/migration, and does
not weaken the existing unique-constraint or lease/retry semantics.

No P0/P1/P2 defect was found in the remediated behavior.

---

## 2. Root Cause

Before the fix, `enqueueExtractionTask`
(`apps/web/lib/documents/document-lifecycle.ts`) performed three independent
statements:

1. `findActiveExtractionTask` — an unlocked read.
2. `findUnique` on `(workspaceId, idempotencyKey)`.
3. `createTask` — an insert guarded only by the unique index.

Backfill recovery (`enqueuePaperFileProcessing`) and a forced reprocess
(`reprocessDocument`) executed those steps concurrently for the same
`DocumentVersion`. Both could observe "no active task" before either committed.
The forced path then used `:force:<nonce>` while backfill used the base key
`t3-6:extract:<ws>:<version>:<sha>:<configHash>`. Because the keys differed, the
`(workspaceId, idempotencyKey)` unique constraint could not converge them, so
both inserts committed. The result was two `PENDING` tasks for one version.

The non-forced race already converged because both callers used the same base
key and `createTask` read back the winner on `P2002`. The defect was therefore
specific to the *different-key* forced race, but the underlying problem was that
the active-check and insert were not atomic for any caller.

---

## 3. Logical Uniqueness Boundary

The invariant is:

> For one `(workspaceId, documentId, documentVersionId)` there is at most one
> active extraction operation (`PENDING`, `QUEUED` or `RUNNING`) at a time.

The synchronization key is therefore:

```
t3-6:extract:<workspaceId>:<documentId>:<documentVersionId>
```

It is intentionally finer than the existing Document lock used for version
allocation and coarser than one task row: it covers every ingestion, backfill,
non-forced reprocess and forced reprocess that targets the same immutable
version, regardless of the requested idempotency key.

The existing `(workspaceId, idempotencyKey)` unique index remains the durable
de-duplication boundary for a **settled** attempt (completed, failed or
cancelled). It is no longer the primary boundary for concurrent active work.

---

## 4. Locking and Transaction Design

`enqueueExtractionTask` now runs the check and insert inside one Prisma
interactive transaction:

```ts
await db.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${extractionLockKey(input)}))`;

  const active = await findActiveExtractionTask(tx, input);
  if (active) {
    return { task: active, deduplicated: true, sameOperation: ... };
  }

  const existing = await tx.backgroundTask.findUnique({ ... exact key ... });
  if (existing) {
    return { task: existing, deduplicated: true, sameOperation: true };
  }

  const task = await createTask(tx, { ...extraction task..., throwOnConflict: true });
  return { task, deduplicated: false };
}, { maxWait: 10_000, timeout: 30_000 });
```

Why this shape:

- `pg_advisory_xact_lock` is released automatically on commit or rollback; there
  is no session lock leakage across pooled connections.
- The active lookup, exact-key lookup and insert all execute on the same
  transaction/connection while the lock is held, so a racing caller cannot
  interleave between them.
- The `throwOnConflict` option was added to `createTask`
  (`apps/web/lib/background/store.ts`). A unique violation inside an interactive
  transaction aborts the transaction, so a read-back inside that transaction
  would fail. Instead, the conflict is rethrown and the whole transaction is
  retried once; the next pass observes the committed row through the active or
  exact-key lookup.
- Under the advisory lock a same-version unique conflict is unreachable for the
  normal application paths, because every extraction-task creator uses this
  function. The bounded retry is a defensive path for an external writer that
  bypasses the lock.

### Lock acquisition order

1. `createDocumentVersionForFile` takes
   `pg_advisory_xact_lock(hashtext('t3-6:document-version:<documentId>'))`
   inside its own transaction and commits.
2. `enqueueExtractionTask` then takes
   `pg_advisory_xact_lock(hashtext('t3-6:extract:<ws>:<doc>:<version>'))`
   inside a separate transaction.

The two locks are **never nested**: version allocation completes before enqueue
starts in both `enqueuePaperFileProcessing` and `reprocessDocument`. No path
takes the extraction lock and then requests the document-version lock, so there
is no lock-order inversion or deadlock cycle. The extraction transaction also
does not lock `Document` or `DocumentVersion` rows, so it cannot deadlock with
the monotonic activation path (`Document`/`DocumentVersion` `FOR UPDATE`).

---

## 5. Forced and Non-Forced Semantics

### Forced reprocess

- No active task for the version: creates a new task with the
  `:force:<requestId | randomUUID>` key. A settled prior attempt never blocks a
  legitimate future forced request.
- A different operation is active for the version: returns `IN_PROGRESS` and
  reuses that task. The forced request does not create concurrent active work
  and does not preempt running work; this matches the established API contract
  (`409 reprocess_in_progress`).
- A duplicate submission of the **same** forced `requestId` that races itself
  still returns `QUEUED` with the same task, preserving the existing
  idempotent-duplicate contract.

### Non-forced reprocess

- First reprocess of a version uses the same base key as ingestion and backfill,
  so a non-forced reprocess racing with orphan recovery converges on one task.
- A version that already has a task keeps a deterministic retry token
  (`retry:<count+1>`), preserving independent retry identity.
- A READY version with a successful same-config run remains an idempotent
  `NOOP` unless forced.

### Active / retryable / terminal behavior

| Existing task state | Behavior |
|---|---|
| `PENDING` (active) | Reused; no new task |
| `QUEUED` (active) | Reused; no new task |
| `RUNNING` (active) | Reused; no new task; claim/lease untouched |
| `PENDING` with future `runAfter` (retryable) | Still active; reused; retry policy untouched |
| `COMPLETED` / `FAILED` / `CANCELLED` (terminal) | Not active; exact-key reuse dedups, forced creates new, non-forced uses the retry token |
| Backfill orphan policy | Unchanged: a `PENDING` version with **no** task is recovered; a version with any task (active, retryable or terminal) is excluded |

`R-02`/`R-03` and the F-02 terminal-task policy are unchanged.

---

## 6. PostgreSQL Concurrency Evidence

All evidence used a disposable PostgreSQL database with the full 65-migration
history. The advisory lock, unique constraint, transaction boundaries and task
rows were real; no mock replaced them.

New suite: `T3-6 R-01 forced reprocess concurrency`
(`apps/web/lib/documents/t3-6-lifecycle.db.test.ts`), 13 tests:

| # | Test | Assertion |
|---|---|---|
| 1 | Forced reprocess races orphan recovery | exactly 1 task for the orphan version; 1 version |
| 2 | Two forced requests race (different `requestId`) | exactly 1 task; one `QUEUED`, one `IN_PROGRESS` |
| 3 | Forced races non-forced | exactly 1 task; one `QUEUED`, one `IN_PROGRESS` |
| 4 | Forced with an already active task | reuses that task; `IN_PROGRESS`; 1 task |
| 5 | Forced after terminal failure | new `PENDING` task; old `FAILED` preserved; 1 active |
| 6 | Forced after success | new task; current version stays `READY` and current |
| 7 | Repeated forced requests | only the first creates; later calls reuse; 1 task |
| 8 | Worker claim races forced reprocess | 1 task; claim wins/keeps `RUNNING`; no duplicate |
| 9 | Cross-Workspace isolation | each Workspace gets its own one task; no cross-association |
| 10 | Settled prior forced operation | later forced request creates a new task; exactly 1 active |
| 11 | Lease expiry + backfill + forced race | 1 task; backfill enqueues 0; forced `IN_PROGRESS` |
| 12 | Concurrent new-byte allocation | versions 1 and 2; one task per version; no duplicate digest |
| 13 | Backfill races READY activation | backfill enqueues 0; activation succeeds monotonically; 0 tasks |

### Original defect reproduction, repeated

The exact scenario from the independent re-audit (real `runBackfillBatch` +
real `reprocessDocument({ force: true })` for a fresh orphan) was run five
separate times:

```
Test Files  1 passed (1)   Tests  1 passed | 53 skipped (54)
Test Files  1 passed (1)   Tests  1 passed | 53 skipped (54)
Test Files  1 passed (1)   Tests  1 passed | 53 skipped (54)
Test Files  1 passed (1)   Tests  1 passed | 53 skipped (54)
Test Files  1 passed (1)   Tests  1 passed | 53 skipped (54)
```

That is **5/5 one task**, versus the pre-remediation **5/5 two tasks**.

---

## 7. Regression Test Results

All commands were run from `/home/mehd/Researcher_Lab/paper-viewer` against the
disposable database (`T3_6_TEST_DATABASE_URL`), with
`DATABASE_URL=postgresql://mehd@localhost:5432/postgres`.

| Suite | Result |
|---|---|
| T3-6 lifecycle DB (`t3-6-lifecycle.db.test.ts`, 42 pre-existing + 13 R-01) | **55 passed** |
| F-01 unit (`document-processing-status.test.ts`) | **14 passed** |
| F-01 UI (`paper-processing-status.test.tsx`) | **6 passed** |
| Task store (`store.test.ts`) | **8 passed** |
| Reprocess route (`route.test.ts`) | **4 passed** |
| Focused unit/UI/store/route combined | **32 passed** |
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

The 35 skipped files / 366 skipped tests in the full run are the pre-existing
database suites that require explicit disposable-database environment
variables; they were run separately above. The 13 new tests account for the
difference from the previous 353 skipped count.

---

## 8. Schema / Migration Verification

- `git diff -- packages/db/prisma/schema.prisma` is empty (0 lines).
- `git status --porcelain -- packages/db/prisma/migrations` is empty.
- `prisma validate` reports the schema is valid.
- `prisma migrate status` reports 65 migrations and an up-to-date database.

No schema, migration, enum or queue table change was made. The invariant is
enforced with the existing `BackgroundTask` table plus a PostgreSQL advisory
lock.

---

## 9. Remaining Limitations

- **Not exercised:** real S3/MinIO object lifecycle, a live worker process with
  lease expiry and graceful shutdown, real Qdrant and an embedding provider,
  Docling/OCR/VLM services and browser-level end-to-end flow. The lease-recovery
  primitive (`requeueStaleTasks`) was exercised directly against PostgreSQL, not
  through a live worker.
- **Hash collisions:** the advisory key uses `hashtext` (32-bit). A collision
  only serializes two unrelated versions briefly; it cannot create duplicate
  work, lose a task or corrupt a version.
- **Forced requests do not preempt active work:** if any active task exists for
  the version, a forced request returns `IN_PROGRESS` and reuses it. This is the
  established contract and is what prevents concurrent active work. It is not a
  no-op: a forced request after the prior attempt settles creates a new task.
- **External writers:** a writer that inserts a `document.extract` row directly,
  bypassing `enqueueExtractionTask`, bypasses the advisory lock. The unique
  constraint plus the one-retry conflict path still converge such a writer, but
  directly inserted rows with arbitrary keys are outside the supported service
  boundary.
- **Duplicate-submission asymmetry:** a same-`requestId` duplicate that arrives
  after the first request committed is reported `IN_PROGRESS` by the existing
  outer active check, while a racing duplicate is reported `QUEUED`. This
  asymmetry predates the remediation and is preserved for compatibility; both
  outcomes reuse the same single task.
- `R-02` and `R-03` remain open P3 findings and are deliberately untouched.

---

## 10. Exact Changed Files

| File | Change |
|---|---|
| `apps/web/lib/documents/document-lifecycle.ts` | Added `extractionLockKey`, `isUniqueViolation`, `sameOperation`; wrapped the active-check + exact-key lookup + insert in a transaction-scoped advisory lock with a bounded `P2002` retry; mapped duplicate-same-operation reuse to `QUEUED` and different active work to `IN_PROGRESS`. |
| `apps/web/lib/background/store.ts` | Added optional `throwOnConflict` to `CreateTaskInput`; when set, rethrows a `P2002` instead of reading back inside a possibly aborted transaction. Default behavior is unchanged. |
| `apps/web/lib/documents/t3-6-lifecycle.db.test.ts` | Added the 13-test `T3-6 R-01 forced reprocess concurrency` PostgreSQL suite. |
| `docs/architecture/T3-6-R01-REMEDIATION-IMPLEMENTATION-REPORT.md` | This report (new file). |

`document-lifecycle.ts` and `t3-6-lifecycle.db.test.ts` were already-untracked
T3-6 files; `store.ts` was previously tracked and unmodified. No other file was
edited.

---

## 11. Git Preservation Evidence

Captured after implementation and validation:

| Item | Result |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` (unchanged) |
| HEAD | `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc` (unchanged) |
| Staged files | 0 |
| Commit / push / merge / rebase / branch switch | none |
| Reset / clean / stash / discard | none |
| Tracked modified files | 35 (the pre-existing set plus this mission's `store.ts` edit) |
| Untracked entries | 46 before this report (pre-existing T3-6 work), plus this report |
| Deletions | none |
| `docs/product/` | four files, untouched |
| Schema diff / migration changes | 0 / 0 |
| `git diff --check` | clean |

Temporary probes were not added to the tree for this remediation; the evidence
comes from the committed test suite and the repeated `-t` filtered run above.

---

## Final Decision

**`PASS`**

`R-01` is fixed: concurrent forced reprocess and orphan recovery no longer create
duplicate active extraction tasks for the same `DocumentVersion`. The original
5/5 two-task defect is now 5/5 one-task, all required concurrency tests pass
against real PostgreSQL, existing F-01/F-02 and T3-4a/T3-5 regressions pass, and
no schema or migration change was required.

No commit, push, stage, branch switch, reset, clean, stash, rebase or merge was
performed. Implementation stops here; this report does not perform an
independent re-audit.
