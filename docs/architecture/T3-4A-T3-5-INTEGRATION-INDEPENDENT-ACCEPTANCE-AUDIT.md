# T3-4a → T3-5 Integration — Independent Acceptance Audit

**Status:** `CONDITIONAL PASS — ACCEPTED WITH DOCUMENTED P3 LIMITATIONS`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Published HEAD during audit:** `b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a`

---

## 1. Executive verdict

The claim that canonical `ChunkSet` activation and embedding-generation planning
share the same PostgreSQL transaction is **true and proven**, not inferred.

The audit independently confirmed:

- `activateGeneration` passes the exact `Prisma.TransactionClient` used for the
  `DocumentVersion.activeChunkSetId` update into `afterActivation`.
- Planning (`planEmbeddingGenerationInTransaction`) performs only PostgreSQL reads
  and writes plus CPU hashing; it opens no nested transaction and performs no
  network, provider, or Qdrant call.
- A separate database connection cannot observe the generation or the pointer
  while the activation transaction is open.
- A failure after outbox materialization rolls back the pointer, generation, all
  outbox rows, and the delivery task together.

The audit also found and fixed **two material defects** that the implementation
report did not cover:

1. **P2 — concurrent planning race.** Two simultaneous planning attempts for the
   same Workspace/ChunkSet/fingerprint could both miss the existing row and one
   aborted with a `P2002` unique-constraint error. Because the activation hook
   runs inside the activation transaction, such a race could abort canonical
   activation. Fixed with a transaction-scoped advisory lock.
2. **P2 — lost outbox rows were unrecoverable.** Reconciliation detected missing
   Qdrant points and orphan points, but did not detect or repair canonical
   `Embedding` rows lost from PostgreSQL. A generation with missing rows could
   never reach `READY` and could remain incorrectly `READY` after external row
   loss. Fixed with an idempotent outbox backfill invoked by reconciliation.

Both fixes have executable regression tests. No P0/P1/P2 finding remains open.

The only remaining limitations are P3 and concern verification breadth, not
correctness.

## 2. Git baseline and final state

| Item | Baseline | Final |
|---|---|---|
| Branch | `feat/t3-3-chunk-persistence` | `feat/t3-3-chunk-persistence` |
| HEAD | `b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a` | `b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a` |
| Upstream | `b71bf36` | `b71bf36` |
| Divergence | `0 0` | `0 0` |
| Staged files | 0 | 0 |
| Tracked modifications | 24 | 25 (`reconcile.ts` added by this audit) |
| Untracked entries | 63 | 65 (audit test + acceptance report added) |
| `docs/product/` | 4 files | 4 files, untouched |

No reset, clean, stash, branch switch, stage, commit, push, merge, or history
rewrite was performed. All pre-existing T3-4a, OCR/Docling, documentation, and
`docs/product/` work is preserved.

## 3. Scope and files inspected

Primary integration boundary:

- `packages/db/src/generation.ts` — activation transaction and `afterActivation`.
- `packages/db/src/embeddings.ts` — planning, outbox, task, lifecycle,
  backfill.
- `apps/web/lib/documents/generation-runtime.ts` — option propagation.
- `apps/web/lib/documents/document-task-handlers.ts` — config resolution,
  same-transaction planning, post-commit logging.
- `apps/web/lib/embedding/reconcile.ts` — independent recovery.
- `apps/web/lib/embedding/index-task-handler.ts` — worker delivery.
- `apps/web/lib/embedding/config.ts` — non-secret contract resolution.
- `apps/web/lib/logging/types.ts` — event constants.
- `packages/db/prisma/schema.prisma` and the full migration chain.
- `packages/db/prisma/migrations/20261206120000_t3_3_chunk_persistence` and
  `.../20261208160000_t3_5_embedding_metadata` — triggers and constraints.
- Existing suites: `document-task-handlers.db.test.ts`,
  `t3-4a-t3-5-integration.db.test.ts`, `index-task-handler.db.test.ts`,
  `generation.db.test.ts`, `embedding-metadata.db.test.ts`,
  `embedding-identity.test.ts`.

## 4. Transaction call-graph evidence

```text
document.chunk handler
  -> generationRuntime.activateGeneration(db, input, options)
     -> activateGeneration(db, params, observer, options)
        -> db.$transaction(async (tx) => {
             SELECT DocumentVersion ... FOR UPDATE
             SELECT ExtractionRun ... FOR UPDATE
             SELECT ChunkSet ... FOR UPDATE
             UPDATE DocumentVersion SET activeExtractionRunId, activeChunkSetId, ...
             options.afterActivation(tx, result)        <-- SAME tx
                -> planEmbeddingInActivation(deps, tx, ...)
                   -> resolveEmbeddingConfigMetadata(workspaceId, tx)  (metadata only, no decrypt)
                   -> planEmbeddingGenerationInTransaction(tx, input)
                      -> pg_advisory_xact_lock(...)
                      -> INSERT EmbeddingGeneration
                      -> INSERT Embedding[] (outbox)
                      -> INSERT/UPDATE BackgroundTask
           }, { maxWait: 10_000, timeout: 30_000 })
```

Confirmed properties:

- **Exact client identity:** the `tx` passed to the hook is the same object used
  for the pointer update (`packages/db/src/generation.ts:281-288`,
  `apps/web/lib/documents/document-task-handlers.ts:958-964`).
- **No nested transaction:** `planEmbeddingGenerationInTransaction` never calls
  `$transaction`; the standalone `planEmbeddingGeneration` wrapper is the only
  caller that opens one (`packages/db/src/embeddings.ts:389-415`).
- **No external I/O:** configuration resolution reads non-secret metadata only
  (`resolveEmbeddingConfigMetadata` does not decrypt the API key); planning reads
  chunks and hashes text locally. No HTTP, Qdrant, or inference call exists in
  the transaction.
- **Scheduling is durable:** the generation, per-chunk outbox rows, and the
  `embedding.index` `BackgroundTask` are ordinary transactional writes.

## 5. Atomicity test results

| Scenario | Result | Evidence |
|---|---|---|
| Active pointer + generation + outbox + task commit together | PASS | Integration test 1 |
| Post-write planning failure rolls back everything | PASS | Integration test 3 (plans fully, then throws) |
| Uncommitted rows invisible to a separate connection | PASS | Audit test 1 |
| Uncommitted pointer invisible to a separate connection | PASS | Audit test 1 |
| No orphan generation/task after rollback | PASS | Integration test 3 asserts zero rows/tasks |
| Activation independent of provider/Qdrant | PASS | Integration test 6; audit test "corrupt credential" |

The post-write rollback test is the strongest proof: the injected planner
materializes the generation, every outbox row, and the task, and only then throws.
After the rejection the persisted database contains no active pointer, no
generation, no outbox row, and no delivery task.

## 6. Concurrency and idempotency results

| Scenario | Result | Evidence |
|---|---|---|
| Two concurrent activations of the same version/chunk set | PASS | Integration test 4 (one generation, one task, exact rows) |
| Two concurrent planning attempts for the same fingerprint | **FAILED → FIXED** | Audit test 5 |
| Duplicate `document.chunk` task delivery | PASS | Audit test 2 |
| Repeated activation after `READY` | PASS | Audit test 3 (no reindex, task not reset) |
| Repeated activation of a retryable `FAILED` generation | PASS | Audit test 4 (status PENDING, task PENDING) |
| Reconciliation concurrent with direct activation | PASS | Audit test 9 (one generation, one task, exact rows) |
| Newer chunk set while older generation indexes | PASS | Integration test 5 (retention/supersession) |

Concurrency controls observed:

- `DocumentVersion` `FOR UPDATE` serializes activations of the same version.
- A transaction-scoped advisory lock keyed by
  `workspaceId:chunkSetId:configFingerprint` serializes planning for the same
  logical generation, converting a would-be `P2002` into a second
  `findUnique` that returns the committed row.
- `EmbeddingGeneration(workspaceId, chunkSetId, configFingerprint)` and
  `Embedding(workspaceId, embeddingGenerationId, documentChunkId)` remain the
  database-level idempotency keys.
- `BackgroundTask(workspaceId, idempotencyKey)` with `t3-5:embed:<generationId>`
  guarantees one delivery task.
- Deterministic UUIDv5 point identity is unchanged.

## 7. Configuration behavior

| Case | Result | Evidence |
|---|---|---|
| A — valid configuration | PASS | Plans generation, outbox, task atomically |
| B — missing configuration | PASS | Activation commits; `not-configured`; no fake generation; reconciliation later plans |
| C — invalid stored contract | PASS | Activation commits; `invalid-config`; no generation; reconciliation retries later |
| D — corrupt encrypted credential | PASS | Activation commits and plans; worker fails safely as `FAILED`; no key material persisted |
| D — corrupt credential, secret leak | PASS | Diagnostic contains no envelope; only `SECRET_ENCRYPTION_ERROR` message |
| E — configuration change | PASS | New fingerprint yields a new generation; worker refuses a mismatched active contract |

`resolveEmbeddingConfigMetadata` deliberately does not decrypt the API key, so an
unusable credential cannot block activation. The worker alone decrypts, and a
decryption failure is caught and marked `FAILED` without affecting canonical
content.

## 8. Generation lifecycle and supersession

| Scenario | Result | Evidence |
|---|---|---|
| Old `READY`, new chunk set activated, new generation planned | PASS | Integration test 5 |
| New generation fails | PASS | Previous `READY` generation retained |
| New generation partially synchronized | PASS | `finalizeEmbeddingGeneration` rejects unless `total = expected` and `synced = expected` |
| New generation fully synchronized | PASS | Integration test 1 reaches `READY` |
| Superseded points protected from orphan deletion | PASS | Reconcile skips superseded generations; published T3-5 test retained |
| READY means complete synchronization | PASS | Database trigger requires `syncedChunkCount = expectedChunkCount` |

No new supersession policy was introduced. `READY` remains a property of complete
synchronization; currentness remains derived from
`DocumentVersion.activeChunkSetId` plus fingerprint plus sync state.

## 9. BackgroundTask and worker results

- Task creation is inside the activation transaction (durable).
- Idempotency key uniqueness prevents duplicate delivery tasks.
- A terminal task is reset only for a non-`READY`/non-`SUPERSEDED` generation, so
  re-planning a failed generation leaves a runnable task while a `READY`
  generation is not reindexed.
- `beginEmbeddingDelivery` uses an atomic conditional `updateMany`; only one
  worker claims a generation. Stale `EMBEDDING`/`SYNCING` rows can be reclaimed
  after `staleBefore`.
- Workspace is taken from the task context and revalidated against canonical
  rows; payloads carry only identifiers.
- Cross-Workspace activation is rejected before any generation is created
  (Integration test 9; zero generations in both Workspaces).

## 10. Reconciliation recovery results

| Recovery case | Result | Evidence |
|---|---|---|
| Active ChunkSet with no generation | PASS | Integration test 2 (after configuration appears) |
| Generation with missing Qdrant point | PASS | Published T3-5 suite |
| Generation with missing outbox rows | **FAILED → FIXED** | Audit tests 6 and 7 |
| Missing generation + concurrent direct activation | PASS | Audit test 9 |
| Point with wrong payload fingerprint | PASS | Published T3-5 suite (requeue) |
| Superseded generation retention | PASS | Published T3-5 suite |
| Missing configuration at activation | PASS | Reconciliation plans after repair |

The new backfill path (`materializeMissingEmbeddingRows`) recreates missing
canonical outbox rows idempotently (`skipDuplicates`), after which the existing
point comparison requeues the generation through the existing task. It never
touches superseded generations and never deletes retained points.

## 11. Transaction duration and resource safety

Measured with the real activation transaction, real PostgreSQL, a deterministic
provider and an in-memory sink (planning only; no external I/O):

| Chunks | Outbox rows | Activation + planning |
|---|---|---|
| 250 | 250 | 91 ms |
| 1,000 | 1,000 | 305 ms |
| 3,000 | 3,000 | 1,437 ms |

Cost scales roughly linearly (~0.45 ms/chunk) because each chunk is hashed and
inserted once. Even an extreme 3,000-chunk document finishes in ~1.4 s, far below
the 30 s `timeout`. The work is bounded by the immutable `ChunkSet` size; there is
no unbounded loop and no chunk truncation. The `maxWait: 10_000` /
`timeout: 30_000` bounds are therefore generous for the research-paper scale,
while still preventing an accidental unbounded transaction.

Measured cost is CPU/DB only. No network or embedding inference occurs inside the
transaction, so provider latency cannot lengthen it.

## 12. Observability findings

- `EMBEDDING_GENERATION_PLANNED` is emitted only after the activation transaction
  commits; a rollback emits no success event.
- `EMBEDDING_GENERATION_NOT_CONFIGURED` distinguishes missing configuration from
  planning failure.
- `EMBEDDING_GENERATION_PLAN_FAILED` covers invalid configuration.
- Existing `CHUNK_SET_READY`, `DOCUMENT_GENERATION_ACTIVATED`,
  `EMBEDDING_GENERATION_READY`, batch, Qdrant-failure, and reconciliation events
  are unchanged.
- Events carry Workspace, document, version, chunk set, generation, task and
  fingerprint identifiers; no text, vectors, credentials, or provider bodies.
- Document activation and vector indexing remain distinct events; activation is
  never reported as successful indexing.
- Missing-row repair surfaces through the existing reconciliation drift event
  (missing/mismatched points) rather than a new event stream.

## 13. Exact test commands and results

Database: disposable PostgreSQL 16 with the full local migration chain
(**65 migrations**, schema up to date). Prisma Client regenerated from the exact
schema under test.

| Suite | Command context | Result |
|---|---|---|
| Integration | `t3-4a-t3-5-integration.db.test.ts` | **9 passed** |
| Independent audit | `t3-4a-t3-5-integration.audit.db.test.ts` | **9 passed** |
| T3-4a handlers | `document-task-handlers.db.test.ts` | **19 passed** |
| T3-5 worker e2e | `index-task-handler.db.test.ts` | **9 passed** |
| Generation activation | `packages/db/tests/generation.db.test.ts` | **11 passed** |
| Embedding metadata | `packages/db/tests/embedding-metadata.db.test.ts` | **9 passed** |
| Embedding identity | `packages/db/tests/embedding-identity.test.ts` | **13 passed** |
| Web full | `apps/web` `vitest run` | **151 files passed / 34 skipped; 1241 passed / 311 skipped / 0 failed** |
| Core full | `packages/core` `vitest run` | **185 passed** |
| DB full | `packages/db` `vitest run` | **106 passed / 205 skipped / 0 failed** |
| Lint/typecheck | `pnpm -r lint` | **passed** (core, storage, db, web) |
| Prisma validate | `prisma validate` | **valid** |
| Migration status | `prisma migrate status` | **65 migrations, up to date** |
| Production build | `pnpm --filter @paper-viewer/web build` | **passed** |
| Whitespace | `git diff --check` | **clean** |

The web full-run skip count increased from 302 to 311 because the new audit suite
contains 9 database tests that skip without a database URL (all 9 pass when run
with a database). No existing test was modified to pass.

## 14. Independent findings by severity

| ID | Severity | Finding | Location | Status |
|---|---|---|---|---|
| A1 | **P2** | Concurrent planning for the same fingerprint could abort with `P2002`; inside activation this could roll back canonical activation. | `packages/db/src/embeddings.ts` planning transaction | **FIXED** (advisory lock) |
| A2 | **P2** | Lost canonical outbox rows were neither detected nor repaired; a generation could never reach `READY`, or could stay `READY` with missing rows. | `apps/web/lib/embedding/reconcile.ts` | **FIXED** (backfill) |
| A3 | P3 | Reconciliation's default backfill dependency uses the module `prisma` client, consistent with existing `planGeneration`/`requeue` defaults; callers overriding `db` should override it too. | `reconcile.ts:176` | Documented |
| A4 | P3 | Hard-lease (`staleBefore`) reclaim is exercised only indirectly; no dedicated adversarial lease-expiry test exists. | `beginEmbeddingDelivery` | Documented |
| A5 | P3 | When configuration is absent at activation, recovery relies on the reconciliation schedule after repair. | Reconciliation design | Documented (unchanged) |

No P0 or P1 finding was identified.

### A1 reproduction (pre-fix)

Two concurrent `planEmbeddingGeneration` calls for the same
Workspace/ChunkSet/fingerprint both read `findUnique → null`, both attempted
`create`, and one rejected with:

```text
Unique constraint failed on the fields: (`workspaceId`,`chunkSetId`,`configFingerprint`)
```

### A2 reproduction (pre-fix)

After deleting one `Embedding` row from an existing generation, reconciliation
left the row count short and the worker failed `finalizeEmbeddingGeneration`
(`GENERATION_INCOMPLETE`). In the `READY` variant, reconciliation could classify
the still-present point as an orphan and delete it while the canonical row
remained missing.

## 15. Defects fixed and regression tests added

### Fix A1 — transaction-scoped planning serialization

- `packages/db/src/embeddings.ts`: acquires
  `pg_advisory_xact_lock(hashtext(workspaceId:chunkSetId:configFingerprint))`
  at the start of planning. The lock is released on commit/rollback; hash
  collisions only over-serialize.
- Regression: `t3-4a-t3-5-integration.audit.db.test.ts` →
  "keeps a single generation when two planning attempts race for the same
  fingerprint" (both resolve; exactly one generation, one task).

### Fix A2 — idempotent outbox backfill

- `packages/db/src/embeddings.ts`: `insertEmbeddingRows` now uses
  `createMany({ skipDuplicates: true })`; new
  `materializeMissingEmbeddingRows` recreates only missing rows for a non-superseded
  generation using the generation's immutable identity.
- `apps/web/lib/embedding/reconcile.ts`: detects `rows.length <
  expectedChunkCount`, backfills, reloads rows, then performs the existing point
  comparison/requeue. `READY → SYNC_PENDING` and task reset are handled by the
  existing requeue path.
- Regressions:
  - "recovers a generation whose outbox rows were partially lost" (PENDING
    generation reaches `READY`).
  - "recovers a READY generation after an outbox row is lost" (`READY` survives,
    row restored, `syncedChunkCount = expectedChunkCount`).

After the fixes, the full 9-test audit suite passes.

## 16. Remaining P3 limitations

1. **Verification breadth.** Real Qdrant v1.20.x, a real embedding endpoint,
   snapshot/restore, and live OCR/Docling infrastructure remain unavailable. No
   claim of real-infrastructure verification is made.
2. **Reconciliation latency for missing configuration.** If configuration is
   absent at activation, planning occurs on the next reconciliation run after the
   configuration is repaired. The state is durable (active chunk set) and
   observable; it is not lost.
3. **Default dependency client.** Callers that override `db` in
   `reconcileWorkspace` should also override `ensureRows`; the default mirrors the
   existing `planGeneration`/`requeue` defaults (`prisma`).
4. **Lease-expiry test coverage.** Stale-claim reclaim is implemented as an atomic
   conditional update but has no dedicated adversarial test.
5. **Daily-scan scale.** Reconciliation remains a bounded full scan per
   Workspace/collection, appropriate for initial research-workspace scale.

None of these undermine the accepted architecture or the transactional claim.

## 17. Mocked versus real infrastructure verification

| Layer | Verification |
|---|---|
| PostgreSQL schema, transactions, triggers, uniqueness, advisory locks | **Real disposable PostgreSQL 16**, full 65-migration chain |
| Activation → planning → outbox → task | **Real PostgreSQL + real canonical services** |
| Outbox backfill and reconciliation | **Real PostgreSQL** |
| Embedding provider | **Deterministic in-process provider** (not a real model) |
| Qdrant | **In-memory sink implementing the same contract** (not a real server) |
| Real Qdrant v1.20.x | **NOT VERIFIED** |
| Real production embedding model/endpoint | **NOT VERIFIED** (model selection pending) |
| Snapshot/restore drill | **NOT VERIFIED** |

## 18. Commit and push status

- No commit, push, merge, reset, clean, stash, or branch switch was performed.
- HEAD and upstream remain `b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a`, divergence
  `0 0`.
- Nothing is staged.
- Final working tree: **25 modified tracked files**, **65 untracked entries**,
  4 untouched files under `docs/product/`.
- This audit added one modified tracked file (`apps/web/lib/embedding/reconcile.ts`)
  and two new untracked artifacts (the audit test and this report); everything
  else is preserved pre-existing work.

## 19. Acceptance criteria

| AC | Status |
|---|---|
| AC-01 automatic durable planning on activation | PASS (same transaction) |
| AC-02 activation independent of provider/Qdrant | PASS |
| AC-03 durable scheduling with recovery | PASS |
| AC-04 idempotent repeated/concurrent execution | PASS (after A1 fix) |
| AC-05 canonical pointer unchanged | PASS |
| AC-06 D-38 currentness/compatibility | PASS |
| AC-07 failed new generation preserves old data | PASS |
| AC-08 READY only after complete synchronization | PASS |
| AC-09 Workspace isolation | PASS |
| AC-10 reconciliation independent recovery | PASS (after A2 fix) |
| AC-11 existing regression suites | PASS |
| AC-12 executable end-to-end pipeline | PASS (external infra mocked) |
| AC-13 no false infrastructure claims | PASS |
| AC-14 English-only artifacts | PASS |
| AC-15 pre-existing work preserved | PASS |

## 20. Final verdict

**`CONDITIONAL PASS — ACCEPTED WITH DOCUMENTED P3 LIMITATIONS`.**

The transactional integration claim is independently proven. Two material
concurrency/recovery defects were found, fixed, and covered by executable
regression tests. No P0/P1/P2 finding remains open. The remaining limitations are
verification-breadth and scale caveats, explicitly separated from code-level
acceptance. Real Qdrant and a real production embedding model are **not**
verified.
