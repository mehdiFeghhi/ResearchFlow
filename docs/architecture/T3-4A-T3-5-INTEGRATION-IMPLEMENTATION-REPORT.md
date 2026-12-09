# T3-4a → T3-5 End-to-End Integration Implementation Report

**Status:** `CONDITIONAL PASS — CODE COMPLETE WITH EXPLICIT INFRASTRUCTURE LIMITATIONS`
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Published HEAD at start:** `b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a`

> **Independent acceptance follow-up (2026-12-09).** A subsequent adversarial
> audit found and fixed two additional P2 defects not covered below: a concurrent
> planning race that could abort activation with a `P2002` unique-constraint
> error, and an unrecoverable missing-outbox-row condition in reconciliation.
> See `T3-4A-T3-5-INTEGRATION-INDEPENDENT-ACCEPTANCE-AUDIT.md` for the evidence,
> fixes, and new regression tests. The transactional design described in this
> report is unchanged and was independently confirmed.

---

## 1. Initial baseline and Git state

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a` |
| Upstream | `origin/feat/t3-3-chunk-persistence` at `b71bf36` |
| Divergence | `0 0` |
| Staged | none |
| Tracked modifications | 22 before the mission |
| Untracked entries | 61 before the mission |
| `docs/product/` | 4 files, untouched |

No reset, clean, stash, branch switch, commit, or push was performed. All pre-existing T3-4a work, T3-4a documentation, `services/docling`, and `docs/product/` remain in the working tree.

## 2. Existing architecture and integration gap

The published pipeline was:

```text
ExtractionRun -> ExtractedPage -> ExtractionBlock -> ChunkSet -> DocumentChunk
  -> activateGeneration -> DocumentVersion.activeChunkSetId
```

The published T3-5 implementation could discover an active chunk set without an embedding generation through `embedding.reconcile`, but successful activation did **not** directly schedule planning. A local T3-4a working-tree version had a best-effort post-commit `planEmbeddingGeneration` call; that call ran in a separate transaction and caught failures. A crash between the activation commit and that call left a scheduling gap that only periodic reconciliation repaired.

The integration goal was to remove that gap without making document activation depend on an embedding provider, Qdrant, or any external service.

## 3. Chosen integration design

The existing canonical services were reused; no new model, queue, outbox, pointer, or migration was introduced.

1. `packages/db/src/embeddings.ts` now exposes:
   - `planEmbeddingGenerationInTransaction(tx, input)` — the existing planning body, executed on a caller-supplied `Prisma.TransactionClient`;
   - `planEmbeddingGeneration(db, input)` — the existing standalone wrapper, now implemented through the transaction-aware function.
2. `packages/db/src/generation.ts` adds optional `ActivateGenerationOptions.afterActivation(tx, result)`. It runs inside the same `db.$transaction` as the `DocumentVersion` pointer flip, after the active `ChunkSet` is written, and before commit.
3. `apps/web/lib/documents/generation-runtime.ts` passes the options through to the repository.
4. The `document.chunk` handler passes an `afterActivation` hook that:
   - reads the Workspace `EmbeddingConfig` using the same transaction;
   - validates the stored compatibility contract;
   - calls `planEmbeddingGenerationInTransaction`, which creates the `EmbeddingGeneration`, all per-chunk `Embedding` outbox rows, and the single `embedding.index` `BackgroundTask`.
5. Planning logs are emitted only **after** the activation transaction commits. A rollback is never reported as a successful plan.
6. Provider and Qdrant work remains in the existing asynchronous `embedding.index` worker.

No external call occurs inside the activation transaction.

## 4. Transaction and consistency guarantees

- The active `DocumentVersion.activeChunkSetId` / `activeExtractionRunId` flip and the durable embedding generation/outbox/task commit in **one PostgreSQL transaction**.
- `DocumentVersion` is locked `FOR UPDATE`; concurrent activations of the same version serialize.
- If planning throws after writing some rows, the entire activation transaction rolls back. Executable proof: the integration test intentionally plans fully and then throws; no pointer, generation, outbox row, or task remains.
- The transaction has a bounded `maxWait: 10_000` and `timeout: 30_000`. This accommodates bounded outbox materialization for larger documents without allowing an unbounded transaction.
- No embedding provider, Qdrant, HTTP, or other external dependency participates in the transaction.
- `EmbeddingGeneration` still cannot reach `READY` before every required outbox row is `UPSERTED`; that database trigger and worker rule are unchanged.

## 5. Missing and invalid configuration behavior

| Case | Behavior |
|---|---|
| No `EmbeddingConfig` | Activation commits normally. `embeddingPlanningState = "not-configured"`, an `EMBEDDING_GENERATION_NOT_CONFIGURED` event is emitted, and no fake generation is created. Reconciliation later plans the generation after configuration is added. |
| Invalid/corrupt stored contract (e.g. empty model) | Treated as `"invalid-config"`; activation still commits; no generation is created; a warning is logged; reconciliation can plan after the configuration is fixed. |
| Valid configuration | Generation, outbox rows, and task are created atomically with activation. |
| Configuration changed after planning | The worker re-validates the active fingerprint; a mismatch fails the generation (`EMBEDDING_CONFIG_CHANGED`). The canonical chunk set and document remain valid; reconciliation plans a new compatible generation. |
| Provider failure | The worker marks the generation `FAILED`; activation and canonical content are unaffected. |
| Qdrant failure | The worker preserves metadata and durable retry state; the generation is not marked `READY`; previous READY generation remains current. |

The "not configured" state is observable through the task result/log and through the canonical fact that the active chunk set has no compatible generation. It is recoverable through reconciliation; no second outbox was introduced.

## 6. Idempotency and concurrency guarantees

- Planning reuses `EmbeddingGeneration(workspaceId, chunkSetId, configFingerprint)` and `Embedding(workspaceId, embeddingGenerationId, documentChunkId)` uniqueness.
- The `embedding.index` task uses the existing `t3-5:embed:<generationId>` idempotency key.
- Concurrent activation of the same generation is serialized by the `DocumentVersion` row lock; the second hook returns the same generation/task and does not duplicate rows. Executable proof: two concurrent `activateGeneration` calls with the same hook produce one generation, one task, and exactly `chunkCount` outbox rows.
- `findOrCreateIndexTask` now resets a terminal task (`COMPLETED`/`FAILED`/`CANCELLED`) whenever the generation is not `READY`/`SUPERSEDED`, so re-planning a non-ready generation always leaves a runnable wake-up task. Regression test included.
- Deterministic UUIDv5 point identity and idempotent Qdrant upserts are unchanged.

## 7. Reconciliation and recovery

Reconciliation remains independent and was not made dependent on the direct hook:

- It still plans missing generations for active `ChunkSet`s (the missing-configuration test proves this after configuration is added).
- It still detects missing/mismatched points, resets outbox rows, requeues the delivery task, and deletes bounded orphans.
- It still protects SUPERSEDED generations from orphan deletion.
- The direct hook and reconciliation converge on the same idempotent planning service; either can run first.

## 8. Workspace isolation

- Activation planning uses the authorized task's Workspace and the canonical activated `DocumentVersion`/`ChunkSet` returned by the transaction hook.
- The handler continues to verify the Document → Version → PaperFile chain within the Workspace.
- A cross-Workspace activation payload is rejected before any generation is created; the integration test asserts zero generations in both Workspaces.
- The worker still revalidates the Workspace at execution time. `embedding.index` remains SYSTEM-owned by the published policy, so index consistency does not depend on the original creator remaining a member, while the Workspace itself is revalidated.

## 9. Observability changes

- Added `EMBEDDING_GENERATION_NOT_CONFIGURED`.
- `EMBEDDING_GENERATION_PLANNED` now includes document, version, chunk set, generation, task, `created` flag, and compatibility fingerprint, and is emitted **after** commit.
- `EMBEDDING_GENERATION_PLAN_FAILED` is used for an invalid stored configuration (no thrown error).
- Existing `CHUNK_SET_READY`, `DOCUMENT_GENERATION_ACTIVATED`, `EMBEDDING_GENERATION_READY`, batch, Qdrant-failure, and reconciliation events are unchanged.
- Document activation, embedding planning, embedding completion, and Qdrant synchronization remain distinct states/events. No text, vectors, credentials, or provider bodies are logged.

## 10. Exact files changed

| File | Change |
|---|---|
| `packages/db/src/embeddings.ts` | Extracted transaction-aware planning; exported `EmbeddingTransaction` and `planEmbeddingGenerationInTransaction`; bounded transaction options; terminal task reset for non-ready generations. |
| `packages/db/src/generation.ts` | Added `ActivateGenerationOptions.afterActivation` executed inside the activation transaction; bounded transaction options. |
| `apps/web/lib/documents/generation-runtime.ts` | Passes activation options through. |
| `apps/web/lib/documents/document-task-handlers.ts` | Same-transaction embedding planning, config read/validation, post-commit outcome logging, new result fields. |
| `apps/web/lib/logging/types.ts` | Added `EMBEDDING_GENERATION_NOT_CONFIGURED`. |
| `apps/web/lib/documents/t3-4a-t3-5-integration.db.test.ts` | New 9-test integration suite. |
| `docs/architecture/D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md` | Local follow-up note linking this report. |
| `docs/architecture/T3-4A-T3-5-INTEGRATION-IMPLEMENTATION-REPORT.md` | This report. |

No migration, Prisma schema, Qdrant contract, or embedding model selection was changed.

## 11. Database migrations

**None.** The existing T3-4a and T3-5 schema already supports atomic planning. The integration only changes transaction boundaries and service composition.

## 12. Tests executed and exact results

All database tests used a disposable PostgreSQL database with the full local migration chain (65 migrations, including T3-4a and T3-5).

| Suite | Result |
|---|---|
| New integration suite (`t3-4a-t3-5-integration.db.test.ts`) | **9 passed** |
| T3-4a document handlers (`document-task-handlers.db.test.ts`) | **19 passed** |
| T3-5 worker end-to-end (`index-task-handler.db.test.ts`) | **9 passed** |
| DB generation activation (`generation.db.test.ts`, fresh DB) | **11 passed** |
| DB embedding metadata | **9 passed** |
| Embedding identity | **13 passed** |
| Web full suite | **151 files passed / 33 skipped; 1241 passed / 302 skipped / 0 failed** |
| Core full suite | **185 passed** |
| DB full suite (DB suites skipped without env) | **106 passed / 205 skipped / 0 failed** |
| `pnpm -r lint` (core, storage, db, web) | **passed** |
| `prisma validate` | **passed** |
| `prisma migrate status` | **65 migrations, schema up to date** |
| Next.js production build | **passed** |

The new integration suite covers: atomic activation+planning, full worker delivery to READY, no-configuration activation + later reconciliation, post-write rollback, concurrent activation idempotency, READY retention/supersession, provider/Qdrant failure isolation, invalid-config safety, terminal-task reset, and cross-Workspace rejection.

## 13. Independent review findings

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| R1 | **P1 (integration gap)** | Post-commit best-effort planning could lose scheduling on a crash between activation commit and planning. | Replaced with same-transaction `afterActivation` planning; rollback test proves no divergence. |
| R2 | P2 | A terminal delivery task could be returned for a non-READY generation, leaving it without a runnable wake-up after re-planning. | Reset terminal tasks for non-ready generations; regression test added. |
| R3 | P2 | A corrupt/legacy `EmbeddingConfig` could throw during contract normalization and roll back document activation. | Validate the contract before writes; treat as `invalid-config` and commit activation; regression test added. |
| R4 | P2 | Outbox materialization could exceed the default interactive-transaction timeout for large documents. | Bounded `maxWait`/`timeout` (10s/30s) on activation and standalone planning. |
| R5 | P3 | Reconciliation latency remains the recovery path when configuration is absent at activation. | Documented limitation; no schema change introduced. |

No P0/P1/P2 findings remain open after remediation.

## 14. Defects fixed

1. Removed the non-durable post-commit scheduling window.
2. Ensured a terminal task cannot silently strand a non-ready generation.
3. Ensured invalid stored embedding configuration cannot block canonical activation.
4. Bounded the larger activation transaction.
5. Added executable regression tests for each material fix.

## 15. Remaining limitations

- **No real infrastructure verification.** No Qdrant instance, real embedding endpoint, or snapshot/restore drill was available. The integration was exercised with a deterministic provider and an in-memory sink over real PostgreSQL.
- **No durable "embedding requested" marker without configuration.** When no valid config exists, the state is the active chunk set plus the absence of a compatible generation, surfaced by the task result/log. Recovery depends on the reconciliation schedule (daily cron) after configuration appears.
- **Activation now includes outbox materialization.** It remains PostgreSQL-only and bounded, but very large documents may eventually warrant asynchronous outbox materialization; that would be a T3-5 evolution, not a change made here.
- **Planning DB failure aborts activation.** This is intentional for consistency; the existing chunk-task failure path then marks the version failed and retries. Provider/Qdrant failures never affect activation.
- **Non-production `buildChunkSetFromExtractionRun(activate: true)`** bypasses the combined `activateGeneration` hook. No production caller uses it; the canonical `document.chunk` path uses `activate: false` followed by the hooked activation.
- **SYSTEM-owned embedding tasks** do not require the original creator's membership; Workspace status and tenant scope are still revalidated. This is the published D-38 task policy.

## 16. Mocked versus real infrastructure verification

| Layer | Verification |
|---|---|
| PostgreSQL schema, transactions, triggers, uniqueness | **Real disposable PostgreSQL 16 with the full local migration chain** |
| T3-4a activation → T3-5 planning → outbox → task | **Real PostgreSQL + real canonical services** |
| Embedding provider | **Deterministic in-process provider** (not a real model) |
| Qdrant | **In-memory sink implementing the same contract** (not a real Qdrant server) |
| Qdrant HTTP transport | Unit tests with mocked transport (published T3-5 suite) |
| Real Qdrant v1.20.x | **NOT VERIFIED** |
| Real production embedding model | **NOT VERIFIED** (model selection remains pending) |

## 17. Acceptance criteria

| AC | Status |
|---|---|
| AC-01 automatic durable planning on activation | **PASS** (same transaction) |
| AC-02 activation independent of provider/Qdrant | **PASS** |
| AC-03 durable scheduling + recovery | **PASS** (transactional; reconciliation remains) |
| AC-04 idempotent repeated/concurrent execution | **PASS** |
| AC-05 canonical pointer unchanged | **PASS** |
| AC-06 D-38 currentness/compatibility | **PASS** (unchanged) |
| AC-07 failed new generation preserves old | **PASS** |
| AC-08 READY only after full sync | **PASS** (unchanged trigger/worker) |
| AC-09 Workspace isolation | **PASS** |
| AC-10 reconciliation independent recovery | **PASS** |
| AC-11 existing regression suites | **PASS** |
| AC-12 executable end-to-end pipeline | **PASS** (mocked external infra) |
| AC-13 no false infrastructure claims | **PASS** |
| AC-14 English-only artifacts | **PASS** |
| AC-15 pre-existing work preserved | **PASS** |

## 18. Final verdict

**`CONDITIONAL PASS — CODE COMPLETE WITH EXPLICIT INFRASTRUCTURE LIMITATIONS`.**

The canonical activation path now schedules embedding generations atomically and durably, with no external dependency and with independent reconciliation. All code-level and database-level acceptance criteria pass. The condition is the absence of live Qdrant and real-model verification, which is stated explicitly and not disguised.
