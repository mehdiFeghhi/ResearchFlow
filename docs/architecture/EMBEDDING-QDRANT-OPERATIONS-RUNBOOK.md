# Embedding and Qdrant Operations Runbook

**Applies to:** T3-5/T3-5a (D-38). PostgreSQL is canonical; Qdrant is a derived, rebuildable index.

---

## 1. Deployment checklist

1. Install Qdrant **v1.20.x** (pin the exact version) as an unprivileged service on the target host.
2. Bind to `127.0.0.1` (or a private interface), never a public address.
3. Set a strong `QDRANT_API_KEY`. Qdrant is **not** secure by default.
4. If remote, enable TLS and restrict the network boundary to ResearchFlow workers.
5. Store data on a local ext4 block device (the pre-flight host has only ~6.1 GB free on `/home`; use the root volume or an attached disk).
6. Configure daily snapshots to a target separate from the data volume.
7. Set the ResearchFlow environment:

```env
QDRANT_URL="http://127.0.0.1:6333"
QDRANT_API_KEY="<strong-secret>"
QDRANT_TIMEOUT_MS="15000"
QDRANT_ALLOW_PRIVATE_NETWORK="true"
QDRANT_TRUSTED_HOSTS="127.0.0.1"
```

A public HTTPS Qdrant uses `QDRANT_ALLOW_PRIVATE_NETWORK="false"` and an empty trusted-host list.

## 2. Health and readiness

- `GET /collections` must return `200` with the API key.
- `/api/health` remains the application health contract; Qdrant availability is reported through embedding generation state and worker logs, not by making the web app depend on Qdrant.
- Worker events: `QDRANT_COLLECTION_READY`, `QDRANT_COLLECTION_INCOMPATIBLE`, `QDRANT_UPSERT_FAILED`, `EMBEDDING_GENERATION_READY`, `EMBEDDING_GENERATION_FAILED`, `EMBEDDING_RECONCILIATION_*`.

## 3. Normal operations

- A new active `ChunkSet` creates a new `EmbeddingGeneration` and an `embedding.index` task.
- The generation becomes `READY` only when every outbox row is `UPSERTED`.
- The previous `READY` generation is retained and marked `SUPERSEDED` after the replacement is ready.
- If delivery fails, lexical retrieval remains available. Do not delete canonical rows to "fix" sync.
- Daily cron enqueues `embedding.reconcile` per active Workspace (only when `CRON_SECRET` is configured).

## 4. Failure triage

| Symptom | Check | Action |
|---|---|---|
| Generation `FAILED` | `EmbeddingGeneration.error`, worker logs | Fix provider/Qdrant; retry via `embedding.index` or reconciliation. |
| `EMBEDDING_CONFIG_CHANGED` | Active `EmbeddingConfig` fingerprint vs generation | Expected after a model change; a new generation is planned by reconciliation. Do not edit the old generation. |
| `EMBEDDING_SINK_INCOMPATIBLE` | Collection size/distance | The collection belongs to a different vector space. Do not reuse it; use the correct fingerprint/collection. |
| Qdrant unreachable | network/API key/health | Restore Qdrant; retries resume. Canonical data is intact. |
| Stuck `EMBEDDING`/`SYNCING` | Worker crash | It becomes claimable after 10 minutes, or reconciliation sets it to `SYNC_PENDING` and requeues. |
| Reconciliation reports drift | `reconcileWorkspace` dry-run report | Review missing/orphan counts; repair is idempotent. |

## 5. Rebuild from PostgreSQL

1. Ensure canonical `DocumentChunk` rows, active `ChunkSet` pointers and embedding metadata are intact.
2. Ensure the active `EmbeddingConfig` still has the same provider/model/revision/dimensions/metric/normalization as the generation.
3. Create a fresh collection for the fingerprint (delete/rename the old one only after the new one is READY).
4. Run `embedding.reconcile` (or requeue the generation) to re-embed and re-upsert every canonical chunk.
5. Verify counts (`expectedChunkCount = syncedChunkCount`) and a tenant-filtered sample query.

Rebuilding re-runs the model. If the immutable revision or provider is unavailable, vectors are **not** bit-reproducible; retrieval quality may change. This is a documented limitation, not a canonical-data loss.

## 6. Snapshots and restore

- Snapshot per collection daily; retain a bounded window (for example 7 daily + 4 weekly).
- Encrypt snapshots at rest and store them off-host.
- Restore only into a compatible Qdrant minor version.
- A snapshot restore is a convenience; the authoritative recovery path is rebuild from PostgreSQL.

## 7. Retention

- Superseded generations are retained for rollback. Reconciliation protects their points from orphan deletion.
- A destructive retention job (7-day default window) is **not** implemented in this delivery; it must be added with an explicit review before production cleanup.

## 8. Security

- Never expose Qdrant to the browser or a client.
- Never log API keys, provider keys, document text or vectors.
- Rotate the Qdrant key by updating the service and ResearchFlow together; a rolling `alt_api_key` window is available in Qdrant if zero-downtime rotation is required.
- Audit access at the network and Qdrant audit-log level.
