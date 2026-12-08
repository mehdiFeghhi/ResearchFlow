# T3-5 — Embedding Infrastructure Implementation Report

**Status:** `IMPLEMENTED — MODEL-INDEPENDENT` · verified against disposable PostgreSQL and deterministic in-process providers/sinks
**Date:** 2026-12-08
**Scope:** Canonical embedding metadata, compatibility/input fingerprints, generation lifecycle, durable outbox, provider contract, worker handler, observability.
**Not in scope:** Real model selection, real Qdrant verification.

---

## 1. What was implemented

| Area | Implementation |
|---|---|
| Schema | `EmbeddingGeneration`, `Embedding`, `EmbeddingGenerationStatus`, `EmbeddingSyncStatus`; additive `EmbeddingConfig.modelRevision/distanceMetric/normalization`; composite unique on `DocumentChunk` for tenant integrity. |
| Migration | `packages/db/prisma/migrations/20261208160000_t3_5_embedding_metadata/migration.sql` (additive; composite FKs, CHECKs, immutability/transition triggers). |
| Identity | `packages/db/src/embedding-identity.ts` — canonical JSON, `sha256` compatibility fingerprint, `sha256` input fingerprint, RFC 4122 UUIDv5 point id. |
| Metadata service | `packages/db/src/embeddings.ts` — `planEmbeddingGeneration`, delivery claim, batch listing, progress counters, `finalizeEmbeddingGeneration`, `failEmbeddingGeneration`, requeue, current-generation lookup, outbox paging. |
| Provider | `apps/web/lib/embedding/provider.ts` — provider-neutral adapter, exact count/dimension/finiteness validation, L2 normalization, deterministic test provider. |
| Worker | `apps/web/lib/embedding/index-task-handler.ts` — `embedding.index`; claims one generation, verifies the active contract, embeds/synchronizes in bounded batches, marks READY only when complete. |
| Integration | `apps/web/lib/documents/document-task-handlers.ts` — after `activateGeneration`, best-effort planning of the embedding generation + delivery task; failure never fails the committed document generation. |
| Config | `EmbeddingConfig` now carries an immutable revision and vector contract; settings API accepts/preserves them. |
| Observability | Structured events for planning, batch start/completion, READY, failure, supersession, upsert failure. |

## 2. Contracts

### 2.1 Compatibility fingerprint

```
compatibility = { schemaVersion, provider, model, modelRevision,
                  dimensions, distanceMetric, normalization, representationType }
configFingerprint = "sha256:" + hex(sha256(canonicalJson(compatibility)))[0:32]
collectionName    = "rf_chunks_" + <first 16 hex>
```

Only vector-space parameters are included. Endpoint, batch size and timeouts are **not** part of compatibility; they are recorded in the optional `configHash` for audit.

### 2.2 Embedding identity and uniqueness

- Generation: `@@unique([workspaceId, chunkSetId, configFingerprint])`.
- Embedding: `@@unique([workspaceId, embeddingGenerationId, documentChunkId])`.
- Point id: `@@unique([workspaceId, qdrantPointId])`.
- `inputFingerprint` is verification metadata, not a uniqueness key (identical chunk text is legitimate).

### 2.3 Input fingerprint

```
inputFingerprint = "sha256:" + sha256(canonicalJson({ representationType, chunkerVersion, text }))
```

The exact stored `DocumentChunk.text` is hashed; Unicode and whitespace are **not** normalized here because the canonical chunk text is already immutable.

### 2.4 Point identity

```
pointId = UUIDv5("3f6b1c2a-9d4e-4f8b-8a71-6c5d2e1f0a9b",
                 `${workspaceId}:${embeddingGenerationId}:${documentChunkId}`)
```

Independent of database row ids; retries and reconciliations re-upsert the same point.

## 3. Generation lifecycle

```
PENDING ──► EMBEDDING ──► SYNCING ──► READY ──► SUPERSEDED
   │            │            │
   └────────────┴────────────┴──► FAILED ──► PENDING (retry)
```

`READY` is database-enforced: `expectedChunkCount > 0` and `syncedChunkCount = expectedChunkCount`. A generation cannot become READY because a subset of chunks succeeded.

Currentness is **derived**, not stored as a second pointer:

1. generation `status = READY`;
2. generation `chunkSetId = DocumentVersion.activeChunkSetId`;
3. generation `configFingerprint` = active Workspace config fingerprint;
4. every embedding row `syncStatus = UPSERTED`.

A failed replacement never moves currentness: the previous READY generation remains READY.

## 4. Durable outbox

`planEmbeddingGeneration` commits, in one PostgreSQL transaction:

1. the generation row;
2. one `Embedding` row per canonical chunk (`syncStatus = PENDING`);
3. one `BackgroundTask` (`embedding.index`, idempotency key `t3-5:embed:<generationId>`).

`Embedding.syncStatus` is the durable outbox. A lost task can be recreated; losing it never loses work. Delivery is at-least-once and idempotent by point id.

## 5. Batching and failure behavior

- Batch size is configurable (default 32, hard cap 256 for provider batches).
- Count, dimensions, finiteness and normalization are validated before any upsert.
- Partial batch success is not claimed: a sink failure marks the batch rows FAILED and the generation FAILED; retry resumes from PENDING/FAILED rows.
- A provider or sink outage degrades to lexical retrieval; canonical metadata is untouched.
- A worker crash while a generation is `EMBEDDING`/`SYNCING` is recoverable after a 10-minute staleness boundary (or via reconciliation).
- Empty chunk sets are rejected at planning time; a READY ChunkSet is database-guaranteed to contain chunks.

## 6. Integration

The canonical chain is unchanged:

`ExtractionRun → ExtractedPage → ExtractionBlock → ChunkSet → DocumentChunk → activateGeneration`.

After `activateGeneration`, the chunk handler calls `planEmbeddingGeneration` best-effort. If that call fails, the document generation remains valid and reconciliation later plans the missing generation for the active chunk set. No PDF re-extraction, second chunker, or second activation pointer was added.

## 7. Tests

| Test | Result |
|---|---|
| `packages/db/tests/embedding-identity.test.ts` | 13 passed (fingerprint determinism, sensitivity, UUIDv5 reference vector) |
| `packages/db/tests/embedding-metadata.db.test.ts` | 9 passed against disposable PostgreSQL (planning, idempotency, tenant rejection, FK/trigger invariants, READY completeness, supersession, failed replacement) |
| `apps/web/lib/embedding/provider.test.ts` | 7 passed (count/dimension/finiteness/normalization) |
| `apps/web/lib/embedding/index-task-handler.db.test.ts` | 9 passed (full chain, idempotency, sink outage recovery, config change rejection, cross-Workspace rejection, reconciliation repair/orphans, superseded retention, missing-generation planning) |

## 8. Known limitations

- No production embedding model is selected. `modelRevision` defaults to the explicit `unpinned` placeholder; the operator must pin a real revision before production use.
- Real provider execution is not verified (no endpoint available); a deterministic provider is used for tests.
- Superseded-row retention cleanup (the 7-day rollback window) is not automated; superseded rows/points are retained and protected from reconciliation deletion.
- `embedding.generate` (P1-T06) remains a separate legacy validation path; it still discards vectors. T3-5 uses the new `embedding.index` path over canonical chunks.
