# T3-5a — Qdrant Integration Implementation Report

**Status:** `IMPLEMENTED — MODEL-INDEPENDENT`; transport and collection contracts verified with unit tests and an in-memory sink. **Real Qdrant is not installed in this environment and is not claimed as verified.**
**Date:** 2026-12-08

---

## 1. Implemented surface

| File | Responsibility |
|---|---|
| `apps/web/lib/qdrant/config.ts` | Server-only endpoint/API-key resolution; HTTPS or explicitly trusted private host; API key mandatory. |
| `apps/web/lib/qdrant/client.ts` | SSRF-safe REST client: health, collection lookup/create, payload indexes, upsert, delete, tenant-filtered scroll/count. Bounded retries. |
| `apps/web/lib/embedding/sink.ts` | Sink boundary, payload builder, Qdrant sink, truthful unavailable sink, in-memory test sink. |
| `apps/web/lib/embedding/reconcile.ts` | Idempotent reconciliation/repair, orphan cleanup, missing-generation planning, `embedding.reconcile` handler. |
| `apps/web/app/api/cron/embedding-reconcile/route.ts` | Daily enqueue of one reconcile task per active Workspace with an embedding config. |
| `apps/web/scripts/task-worker.ts` | Registers `embedding.index` and `embedding.reconcile`. |

## 2. Collection contract

- One collection per **compatibility fingerprint** (`rf_chunks_<16 hex>`), never per Workspace in V1.
- A single unnamed dense vector; `size` and `distance` are fixed at creation.
- An existing collection is reused only when size and distance match; otherwise delivery fails (`EMBEDDING_SINK_INCOMPATIBLE`) instead of mixing vector spaces.
- Payload indexes: `workspaceId` (keyword, `is_tenant: true`), `documentId`, `documentVersionId`, `chunkSetId`, `documentChunkId`, `embeddingGenerationId`, `embeddingId`, `representationType`, `configFingerprint`, `model`, `dimensions`.
- Indexes are created before ingest and re-asserted idempotently.

## 3. Point and payload contract

Deterministic UUIDv5 point id (see T3-5 report). Payload contains identifiers and compatibility metadata only:

```json
{
  "schemaVersion": 1,
  "workspaceId": "ws_...",
  "documentId": "doc_...",
  "documentVersionId": "dv_...",
  "chunkSetId": "cs_...",
  "documentChunkId": "chunk_...",
  "embeddingGenerationId": "eg_...",
  "embeddingId": "emb_...",
  "representationType": "chunk",
  "provider": "openai-compatible",
  "model": "<configured>",
  "modelRevision": "<configured>",
  "dimensions": 1024,
  "distanceMetric": "Cosine",
  "normalization": "provider",
  "configFingerprint": "sha256:...",
  "pageNumber": 7,
  "createdAt": "2026-12-08T..."
}
```

No document text and no vector values appear in PostgreSQL metadata or Qdrant payload beyond the vector itself.

## 4. Tenant isolation

- Every upsert is built from an authorized generation.
- Every scroll/count carries a mandatory `workspaceId` filter; the generation-scoped methods also carry `embeddingGenerationId`.
- A workspace-wide orphan scan uses only `workspaceId` (never an unfiltered scan).
- The in-memory test sink throws if a tenant filter is missing.
- The application remains the authorization authority; Qdrant filters are defense in depth, not the primary control.

## 5. Failure behavior

- Qdrant disabled/unreachable → `UnavailableEmbeddingSink` or `QdrantError`; generation becomes FAILED; previous READY generation remains current; retrieval falls back to lexical.
- Timeout after acceptance → retry re-upserts the same point id.
- Database failure after Qdrant success → row remains PENDING; retry re-upserts.
- Partial batch → rows FAILED, generation FAILED; retry resumes.
- Duplicate delivery → idempotent point id.

## 6. Reconciliation

`reconcileWorkspace`:

1. plans any missing generation for an activated chunk set and active fingerprint;
2. compares canonical point ids and payload identity against Qdrant per generation;
3. resets affected rows to PENDING and requeues the delivery task;
4. scans each used collection for Workspace points whose generation/point has no canonical row and deletes them (bounded, dry-run supported);
5. never classifies a **SUPERSEDED** generation's points as orphans (retention is protected);
6. never crosses a Workspace boundary.

## 7. Verified vs unverified

| Claim | Status |
|---|---|
| Request shapes, collection validation, retry classification, key redaction | **Unit-tested** (`apps/web/lib/qdrant/client.test.ts`, 8 tests) |
| Collection/sink contract, tenant filtering, orphan detection, superseded retention | **Tested with in-memory sink + disposable PostgreSQL** |
| Real Qdrant v1.20.x startup, actual HTTP responses, snapshot/restore | **NOT VERIFIED — no Qdrant in this environment** |
| Real embedding provider | **NOT VERIFIED — no endpoint** |

## 8. Operational notes

- Required env: `QDRANT_URL`, `QDRANT_API_KEY`; for loopback also `QDRANT_ALLOW_PRIVATE_NETWORK=true` and `QDRANT_TRUSTED_HOSTS=<exact host>`.
- Qdrant is never exposed to the browser.
- Snapshot/rebuild guidance is in `EMBEDDING-QDRANT-OPERATIONS-RUNBOOK.md`.
