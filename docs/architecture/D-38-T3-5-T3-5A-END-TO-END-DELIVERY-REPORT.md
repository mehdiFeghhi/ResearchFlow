# D-38 / T3-5 / T3-5a — End-to-End Delivery Report

**Date:** 2026-12-08
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`
**Verdict:** `CONDITIONAL PASS — IMPLEMENTATION ACCEPTED WITH EXPLICIT INFRASTRUCTURE LIMITATIONS`

> **Publication note (2026-12-08).** This report describes the full local working tree. The controlled publication to `origin/feat/t3-3-chunk-persistence` intentionally excludes pre-existing T3-4a code and the shared decision-register files that also contain T3-4a documentation amendments (`P0-product-decisions.md`, `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`, `DATA_MODEL.md`, `ARCHITECTURAL_DECISIONS.md`), plus the post-activation hook inside the T3-4a `document-task-handlers.ts`. The published T3-5/T3-5a subset is self-contained: reconciliation plans generations for activated chunk sets. See `D-38-T3-5-T3-5A-PUBLICATION-REPORT.md` for the exact manifest and limitations.
>
> **Local follow-up (2026-12-08).** The working tree now integrates activation and embedding planning in one PostgreSQL transaction, removing the post-commit scheduling window. See `T3-4A-T3-5-INTEGRATION-IMPLEMENTATION-REPORT.md`.

---

## 1. Executive summary

The D-38 architecture was reconciled with the repository, resolved for every model-independent question, and implemented end to end:

- canonical `EmbeddingGeneration`/`Embedding` metadata and a database-enforced lifecycle;
- deterministic compatibility/input fingerprints and UUIDv5 point identity;
- a transactional work-row outbox delivered by the existing `BackgroundTask` worker;
- a provider-neutral embedding contract with bounded batching, validation and safe failures;
- a server-side Qdrant client, collection/payload contract and sink;
- safe reconciliation, superseded-generation retention and orphan protection;
- Workspace isolation enforced in PostgreSQL, the worker and every Qdrant filter;
- structured observability and a daily reconciliation cron;
- authoritative documentation updates.

**No P0/P1/P2 acceptance findings remain open.** Real Qdrant and a real production embedding endpoint are not available in this environment; those facts are stated explicitly and are not disguised as verified. The concrete production embedding model remains a user decision and was not invented.

## 2. Initial repository baseline

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Divergence | `0 0` |
| Staged | none |
| Tracked modifications (baseline) | 24 (pre-existing T3-4a work) |
| Untracked entries (baseline) | 64 |
| Working tree entries (baseline) | 57 |
| `docs/product/` | present, untouched |
| Migrations | 64 |
| Runtime | Node 24, pnpm 10.30.3, PostgreSQL 16.14 on loopback; no Docker, no Qdrant |
| Existing embedding path | P1-T06 `embedding.generate`; per-Workspace `EmbeddingConfig`; vectors discarded |
| Existing queue | `BackgroundTask` with Workspace idempotency, optimistic claim, retries, execution-time revalidation |
| Existing generation authority | `DocumentVersion.activeChunkSetId` + `activeExtractionRunId`, flipped by `activateGeneration` |

No reset, clean, stash, branch switch, deletion, staging, commit, push or merge was performed.

## 3. D-38 final decisions

| Domain | Decision |
|---|---|
| Deployment | Native single-node Qdrant v1.20.x, loopback/private, API key mandatory; dedicated host/cluster is the future scale-out path. |
| Collection topology | One collection per vector-space **compatibility fingerprint** (`rf_chunks_<16 hex>`). |
| Workspace isolation | Logical: `workspaceId` in every point + tenant keyword index + backend authorization + mandatory filters + fail-closed sink. |
| PostgreSQL metadata | `EmbeddingGeneration` (generation/compatibility) + `Embedding` (per-chunk outbox); no vectors in PostgreSQL. |
| Uniqueness | Generation `(workspace, chunkSet, configFingerprint)`; embedding `(workspace, generation, chunk)`. |
| Point identity | Deterministic UUIDv5 over `workspace:generation:chunk`. |
| Currentness | Derived from `DocumentVersion.activeChunkSetId` + active config fingerprint + `READY` + all rows `UPSERTED`; no second activation pointer. |
| Supersession | Retain previous READY generation until the replacement is READY, then mark `SUPERSEDED`; failed replacement leaves the old one current. |
| Synchronization | Transactional work-row outbox + one `BackgroundTask`; at-least-once, idempotent, bounded retry. |
| Reconciliation | Periodic idempotent job; repairs missing/mismatched points, plans missing generations, deletes bounded orphans, protects superseded retention. |
| D-27 | Formally `SUPERSEDED` by D-38; its historical record and retained principles are preserved. |
| Phase boundary | T3-5 = metadata/work rows/provider/lifecycle; T3-5a = Qdrant transport/collections/delivery/reconciliation. |
| Production model | **PENDING USER DECISION.** `modelRevision` defaults to the explicit `unpinned` placeholder; no provider/model was invented. |

## 4. D-27 reconciliation

- D-27 is now **`SUPERSEDED` by D-38** in `P0-product-decisions.md`, not silently rewritten.
- Superseded clauses: PostgreSQL/pgvector as the vector store; exact filtered scan as the primary dense strategy; any implication that Qdrant is optional.
- Retained principles: per-Workspace embedding persistence; filter-before-similarity; model/dimension/configuration compatibility; independent dense and lexical candidates; RRF; lexical fallback.
- ADR-010/ADR-024 remain historical; only their pgvector store clause is superseded. ADR-031 records the Qdrant direction.

## 5. Implemented architecture

```
DocumentChunk (canonical, immutable)
    │  activateGeneration
    ▼
DocumentVersion.activeChunkSetId
    │  planEmbeddingGeneration (one PG transaction)
    ▼
EmbeddingGeneration (PENDING) + Embedding rows (PENDING) + BackgroundTask
    │  worker claim; fingerprint re-check
    ▼
provider.embedBatch → validate → sink.upsert (Qdrant)
    │  rows UPSERTED
    ▼
EmbeddingGeneration READY ──► previous READY becomes SUPERSEDED
```

PostgreSQL is authoritative. Qdrant stores derived vectors and minimal identity/compatibility payload. Retrieval (T3-7) will consume the derived currentness rule and fall back to lexical when a generation is not ready.

## 6. Database schema and migrations

Additive migration: `packages/db/prisma/migrations/20261208160000_t3_5_embedding_metadata/migration.sql`.

- `EmbeddingGenerationStatus`: `PENDING, EMBEDDING, SYNC_PENDING, SYNCING, READY, FAILED, SUPERSEDED`.
- `EmbeddingSyncStatus`: `PENDING, UPSERTED, FAILED, DELETED`.
- `EmbeddingGeneration`: Workspace/document/version/run/chunkSet, full compatibility, fingerprint, collection, counts, status, error, sync/supersede timestamps.
- `Embedding`: generation/chunk identity, input fingerprint, denormalized compatibility, collection/point id, sync state, embedded/synced/superseded timestamps.
- `EmbeddingConfig`: added `modelRevision`, `distanceMetric`, `normalization`.
- `DocumentChunk`: added composite unique `(workspaceId, chunkSetId, documentVersionId, id)` used by the embedding FK.
- Composite FKs prove Workspace/version/chunk-set/run consistency; triggers enforce identity immutability, legal state transitions and READY completeness; CHECKs bound dimensions, metrics, normalization, fingerprints and UUIDv5 form.

`prisma validate` and `prisma migrate status` pass on a disposable database with all 65 migrations applied.

## 7. Embedding provider infrastructure

`apps/web/lib/embedding/provider.ts`:

- `EmbeddingProviderAdapter` boundary; production `openai-compatible` reuses the hardened P1-T06 client (SSRF-safe fetch, destination-bound key, redirect rejection, bounded response).
- Exact count, dimension, finiteness and normalization validation.
- `l2` normalization is explicit; zero/non-finite norms fail.
- Deterministic test provider for end-to-end verification; never selected by production configuration.
- Provider failures are typed and bounded; keys are never logged or returned.

## 8. Generation lifecycle

States are explicit and database-enforced. `READY` requires `expectedChunkCount > 0` and `syncedChunkCount = expectedChunkCount`. A failed replacement leaves the previous `READY` generation current. Currentness is derived, never stored as a conflicting pointer.

## 9. Synchronization and outbox

`planEmbeddingGeneration` atomically creates the generation, one `Embedding` row per canonical chunk, and the `embedding.index` task. `Embedding.syncStatus` is the durable outbox. Delivery is at-least-once, idempotent by UUIDv5, resumable after crashes, and bounded by provider batch and worker retry limits. No cross-store atomicity is claimed.

## 10. Qdrant integration

`apps/web/lib/qdrant/{config,client}.ts` and `apps/web/lib/embedding/sink.ts`:

- API-key-only, SSRF-safe REST transport with HTTPS/private-network policy and bounded retries.
- Collection existence/create/validation; incompatible vector size/metric is refused.
- Payload indexes created before ingest, including a tenant index.
- Upsert/delete/scroll/count all require a Workspace filter; generation-scoped operations also require `embeddingGenerationId`.
- No browser access; the endpoint and key are deployment secrets.

## 11. Workspace isolation

- PostgreSQL composite FKs and triggers prove tenant ownership of every metadata row.
- The worker revalidates the Workspace at execution time; `embedding.index`/`embedding.reconcile` are SYSTEM-owned so index consistency does not depend on a creator remaining a member, while the Workspace itself is still revalidated.
- Every Qdrant operation is tenant-filtered; the in-memory test sink throws on a missing tenant filter.
- Cross-Workspace access tests pass. Logical isolation is not claimed to be equivalent to independent physical infrastructure.

## 12. Reconciliation and recovery

`apps/web/lib/embedding/reconcile.ts`:

- plans missing generations for activated chunk sets and the active fingerprint;
- detects missing/mismatched points and requeues the outbox;
- deletes bounded orphans (dry-run supported) only within the Workspace;
- **protects superseded-generation points from orphan deletion**;
- is idempotent and reports drift without exposing text or vectors.

Full recovery: PostgreSQL is canonical; rebuild by re-embedding canonical chunks into the correct fingerprint collection. Snapshot restore is a convenience, not the primary path.

## 13. Observability

Structured events: generation planned/plan failed, batch started/completed, generation ready/failed/superseded, Qdrant upsert failed, reconciliation started/completed/drift, collection ready/incompatible. Identifiers, counts, durations and fingerprints only — never text, vectors or credentials.

## 14. Test results

| Suite | Result |
|---|---|
| Web (all unit/integration tests) | **151 files passed, 32 skipped; 1241 passed, 293 skipped, 0 failed** |
| Core | **19 files, 185 tests passed** |
| DB (full, DB suites skipped without env) | **16 files passed, 16 skipped; 106 passed, 205 skipped, 0 failed** |
| DB T3 chain (individually, disposable PostgreSQL) | T3-1 12, T3-2 33, T3-3 15, T3-4a 11, OCR 6, T3-5 metadata 9, identity 13 — all passed |
| T3-5 end-to-end handler | **9 passed** (full chain, idempotency, outage recovery, config change, cross-Workspace rejection, reconciliation repair/orphans, superseded retention, missing-generation planning) |
| Qdrant client | **8 passed** (request shapes, collection validation, retries, key non-leakage, tenant filter) |
| Provider validation | **7 passed** |
| `pnpm -r lint` (tsc, 4 projects) | **passed** |
| `prisma validate` / `migrate status` | **passed / up to date (65 migrations)** |
| Next.js production build | **passed** |

Tests are run sequentially per DB suite where they share a disposable database; running many DB suites concurrently against one database causes cross-suite interference and is not a code failure.

## 15. Independent acceptance

The implementation was reviewed as a separate pass for data integrity, tenant isolation, concurrency, idempotency, recovery, generation correctness, model compatibility, operational behavior and documentation accuracy.

Findings:

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| A1 | **P1** | Reconciliation could classify retained SUPERSEDED-generation points as orphans and delete them. | Fixed: reconciliation now includes SUPERSEDED generations in point accounting and skips repair/orphan deletion for them; regression test added. |
| A2 | P2 | Activated chunk sets with no generation (e.g., best-effort post-activation planning failed) were not repaired. | Fixed: reconciliation plans the missing generation for the active fingerprint; test added. |
| A3 | P2 | Batch/READY/reconciliation observability was missing. | Fixed: structured events added. |
| A4 | P2 | Settings API could not configure revision/metric/normalization. | Fixed: optional fields added and preserved on update. |
| A5 | P3 | Superseded retention deletion job and real-infrastructure verification remain open. | Documented as known limitations/deferred. |

No P0/P1/P2 findings remain open.

## 16. Remediation history

1. Found the superseded-point deletion risk during acceptance; reproduced with a two-generation test; fixed by including SUPERSEDED in the reconciliation set and guarding repair/deletion; added a regression test.
2. Added missing-generation planning to reconciliation and verified with an activated chunk set.
3. Added observability events and verified tests still pass.
4. Extended the settings API for the new compatibility fields and re-ran its 19 tests.
5. Updated the stale T3-3 schema-boundary assertion (T3-5 legitimately adds `Embedding` in a separate migration) rather than weakening behavior.

## 17. Verified infrastructure

| Claim | Evidence |
|---|---|
| PostgreSQL schema/migration/invariants | Real disposable PostgreSQL 16; migrations applied; DB suites passed |
| Full metadata → provider → sink → READY chain | Real PostgreSQL + deterministic provider + in-memory sink |
| Qdrant request contract | Mocked transport unit tests |
| Tenant isolation | DB composite FKs/triggers + sink filter tests + cross-Workspace tests |
| Next.js build and type checks | Local build/tsc passed |
| Real Qdrant v1.20.x | **NOT VERIFIED — not installed** |
| Real embedding endpoint | **NOT VERIFIED — no endpoint/credentials** |
| Real snapshot/restore drill | **NOT VERIFIED** |

## 18. Known limitations

- Production embedding model/revision/dimensions/metric/normalization remain a user decision; `unpinned` is an explicit placeholder.
- Real Qdrant and real provider behavior, latency and snapshots are unverified.
- Automatic destructive retention of superseded rows/points after a rollback window is not implemented; superseded data is retained and protected.
- Orphan cleanup for collections whose every generation was deleted, and Workspace-deletion Qdrant cleanup, are not automated.
- Reconciliation is a bounded full scan per Workspace/collection; it is appropriate for the initial research-workspace scale, not a million-document multi-tenant cluster.
- `embedding.generate` (P1-T06) remains a separate legacy path and still discards vectors; T3-5 uses `embedding.index`.

## 19. Deferred work

- T3-7 dense retrieval/RRF consumption of the currentness contract.
- Automated retention/cleanup job with explicit review.
- Real Qdrant pilot: startup, ingest/search latency, snapshot/restore, rebuild drill.
- Production model selection and pinned revision.
- Quantization/sharding/scale-out topology.
- UI for embedding generation status.

## 20. Exact changed files

### Mission-added new files

- `apps/web/app/api/cron/embedding-reconcile/route.ts`
- `apps/web/lib/embedding/index-task-handler.ts`
- `apps/web/lib/embedding/index-task-handler.db.test.ts`
- `apps/web/lib/embedding/provider.ts`
- `apps/web/lib/embedding/provider.test.ts`
- `apps/web/lib/embedding/reconcile.ts`
- `apps/web/lib/embedding/sink.ts`
- `apps/web/lib/qdrant/config.ts`
- `apps/web/lib/qdrant/client.ts`
- `apps/web/lib/qdrant/client.test.ts`
- `packages/db/src/embedding-identity.ts`
- `packages/db/src/embeddings.ts`
- `packages/db/tests/embedding-identity.test.ts`
- `packages/db/tests/embedding-metadata.db.test.ts`
- `packages/db/prisma/migrations/20261208160000_t3_5_embedding_metadata/migration.sql`
- `docs/architecture/T3-5-EMBEDDING-INFRASTRUCTURE-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-5A-QDRANT-INTEGRATION-IMPLEMENTATION-REPORT.md`
- `docs/architecture/EMBEDDING-QDRANT-OPERATIONS-RUNBOOK.md`
- `docs/architecture/D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md`

### Mission-modified tracked files

- `.env.example`
- `vercel.json`
- `apps/web/app/api/settings/embedding/route.ts`
- `apps/web/app/api/settings/embedding/route.test.ts`
- `apps/web/lib/background/task-types.ts`
- `apps/web/lib/embedding/client.ts`
- `apps/web/lib/embedding/client.test.ts`
- `apps/web/lib/embedding/config.ts`
- `apps/web/lib/embedding/config.test.ts`
- `apps/web/lib/embedding/types.ts`
- `apps/web/lib/embedding/task-handler.test.ts`
- `apps/web/lib/logging/types.ts`
- `apps/web/scripts/task-worker.ts`
- `docs/EMBEDDING_ARCHITECTURE.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md`
- `docs/architecture/QDRANT_ALIGNMENT.md`
- `docs/architecture/D-38-QDRANT-EMBEDDING-ARCHITECTURE-DECISION-PROPOSAL.md` (status/banner only)
- `packages/db/package.json`
- `packages/db/prisma/schema.prisma`
- `packages/db/tests/chunk-persistence-migration.test.ts`

> `packages/db/prisma/schema.prisma`, `.env.example`, `packages/db/package.json` and several docs already had pre-existing T3-4a modifications; this mission added to them without reverting the existing work.

### Pre-existing work preserved

All T3-4a implementation/audit artifacts, the T3-5 readiness report, the T3-1a pre-flight report, `docs/product/`, `services/`, and unrelated untracked/tracked changes are preserved. No pre-existing file was reverted or cleaned.

## 21. Final Git status

- Branch `feat/t3-3-chunk-persistence`; HEAD `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`; upstream `origin/feat/t3-3-chunk-persistence`; divergence `0 0`.
- Staged: none. No commit, push, merge, reset, clean, stash or branch switch.
- Tracked modifications: 36 (24 pre-existing + mission additions).
- Untracked entries: 83 (pre-existing + mission artifacts).
- `docs/product/`: untouched.
- No Persian text was introduced in mission artifacts.

## 22. Final verdict

**`CONDITIONAL PASS — IMPLEMENTATION ACCEPTED WITH EXPLICIT INFRASTRUCTURE LIMITATIONS`.**

The architecture, database, embedding infrastructure, durable synchronization, Qdrant integration, tenant isolation, reconciliation and documentation are implemented and pass automated verification. Acceptance is conditional only on infrastructure that does not exist in this environment: real Qdrant verification, a real production embedding endpoint/model, and a restore/rebuild drill. Those are stated truthfully rather than fabricated. The concrete production model selection remains a genuine user decision.
