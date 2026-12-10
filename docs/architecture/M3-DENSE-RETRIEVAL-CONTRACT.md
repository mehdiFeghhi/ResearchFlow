# M3 — Dense Payload v2 and Filter-Aware Retrieval Contract

**Status:** Implemented; embedding model selection remains `BLOCKED`
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Implementation branch:** `feat/m3-dense-payload-v2`
**Integration branch:** `main`
**Baseline:** `0ee4f9b` (M1 + M2 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

This document is the M3 implementation contract. It describes only what the code
actually enforces. It does not approve a production embedding model.

---

## 1. Payload v2 schema

`apps/web/lib/qdrant/payload.ts` defines
`DENSE_PAYLOAD_SCHEMA_VERSION = 2`. Every point written after M3 uses:

| Field | Type | Null | Required | Source | Why |
|---|---|---|---|---|---|
| `schemaVersion` | integer (`2`) | no | yes | constant | Reject legacy payloads and future incompatible shapes. |
| `workspaceId` | string | no | yes | generation / chunk | Tenant isolation; Qdrant tenant index. |
| `paperId` | string | no | yes | `DocumentVersion.paperId` | Paper/project/workspace filtering before similarity. |
| `documentId` | string | no | yes | generation | Canonical document identity. |
| `documentVersionId` | string | no | yes | generation | Current-version validation. |
| `extractionRunId` | string | no | yes | generation / chunk set | Provenance/currentness validation. |
| `chunkSetId` | string | no | yes | generation | Active chunk-set validation. |
| `documentChunkId` | string | no | yes | embedding row | Canonical citation identity. |
| `embeddingGenerationId` | string | no | yes | generation | Active generation membership. |
| `embeddingId` | string | no | yes | embedding row | Outbox-row validation. |
| `representationType` | string | no | yes | generation | Vector-space compatibility (`chunk` today). |
| `provider` | string | no | yes | generation | Compatibility audit. |
| `model` | string | no | yes | generation | Compatibility audit. |
| `modelRevision` | string | no | yes | generation | Immutable model identity. |
| `dimensions` | integer > 0 | no | yes | generation | Collection/vector agreement. |
| `distanceMetric` | string enum | no | yes | generation | Metric agreement. |
| `normalization` | string enum | no | yes | generation | Vector-space compatibility. |
| `configFingerprint` | string | no | yes | generation | Active compatibility fingerprint. |
| `chunkerVersion` | string | no | yes | `ChunkSet.chunkerVersion` | Detect stale chunker output. |
| `blockKind` | string enum | no | yes | `DocumentChunk.blockKind` | Block-kind filtering. |
| `pageNumber` | integer >= 1 | no | yes | `DocumentChunk.pageNumber` | Page-range filtering. |
| `endPage` | integer >= pageNumber | no | yes | `DocumentChunk.endPage` | Inclusive page overlap. |
| `indexedAt` | ISO-8601 string | no | yes | delivery time | Operational observability. |

Deliberately **not** in the payload:

- canonical chunk `text`, `sectionPath`, `bbox`, `charStart`, `charEnd`,
  `tokenCount` or `ord` — they are retrieved from PostgreSQL and would duplicate
  canonical state in a derived index;
- owner, access scope, project id or membership — they are authorization and
  mutable filing state, not immutable point metadata. Qdrant must never become
  an authorization authority;
- vectors, credentials, storage paths or extracted content.

All fields are required in v2. `parseDensePayloadV2` returns `null` for any
missing, mistyped, unknown-version or out-of-range field. There is no partial
payload fallback.

### 1.1 Payload indexes

The Qdrant client creates these indexes idempotently on collection
ensure/repair:

- tenant: `workspaceId` (`keyword`, `is_tenant: true`);
- identity/compatibility: `paperId`, `documentId`, `documentVersionId`,
  `extractionRunId`, `chunkSetId`, `documentChunkId`,
  `embeddingGenerationId`, `embeddingId`, `representationType`,
  `configFingerprint`, `model`, `chunkerVersion`, `blockKind`;
- numeric: `pageNumber`, `endPage`, `schemaVersion`, `dimensions`.

An existing collection that predates an index is repaired the next time
`ensureCollection` runs for that collection.

---

## 2. Canonical identity and lifecycle

- Point id is `UUIDv5(namespace, "${workspaceId}:${embeddingGenerationId}:${documentChunkId}")`
  (`computeEmbeddingPointId`). It is deterministic and independent of database
  row ids.
- A retry or reprocessing of the same chunk in the same generation re-upserts
  the same point; it cannot create a duplicate.
- A new chunk (including any re-chunked output) has a new
  `DocumentChunk.id`, so it gets a new point id.
- Deleting/replacing the canonical chunk cascades the `Embedding` outbox row.
  The point then becomes an orphan and is removed by reconciliation.
- A superseded generation retains its points for rollback/retention but is not
  eligible for retrieval. Reconciliation never deletes a retained superseded
  point merely because it is superseded.
- Reconciliation compares payload v2 fields with canonical rows. A legacy v1
  point, or a v2 point with wrong ownership/metadata, is reset to `PENDING` and
  re-delivered; unknown points are deleted in bounded batches.

PostgreSQL is authoritative. Qdrant data can be rebuilt by re-delivering the
`Embedding` outbox rows; no Qdrant-only state is required.

---

## 3. Filter-aware retrieval

`buildDenseFilter` always emits:

- `workspaceId = <server-derived>`;
- `paperId ∈ <authorized paper set>` (never empty);
- `embeddingGenerationId ∈ <active compatible generation ids>`;
- `configFingerprint = <active fingerprint>`;
- `schemaVersion = 2`.

It adds, when requested:

- `blockKind ∈ <requested block kinds>`;
- `pageNumber <= pageRange.to`;
- `endPage >= pageRange.from` (inclusive overlap).

Scope mapping:

| Scope | Authorized paper set used by the dense filter |
|---|---|
| `paper` | the single authorized paper |
| `project` | authorized papers currently filed in the project |
| `workspace` | all authorized papers in the request scope after caller filters |

`TASK_PARTICIPANTS` remains fail-closed and is excluded from the authorized set.
`PRIVATE` remains owner-only through the canonical library policy. Archived
resources keep the existing direct-paper-read policy and are excluded from list
scopes.

If the workspace, paper set or generation set is missing/empty, the code throws
or skips the dense channel. It never sends an unfiltered or global search.

---

## 4. Mandatory security model

Qdrant filtering is an optimization. Authorization is always re-derived from
PostgreSQL/application rules. The pipeline:

1. resolves the authenticated scope, papers, eligible documents and active
   generations in PostgreSQL;
2. builds the Qdrant filter from that resolved set;
3. searches Qdrant;
4. rejects malformed payloads, cross-Workspace payloads and payloads claiming a
   paper outside the authorized set before any further work;
5. loads the canonical `Embedding` row by point id and checks identity,
   generation, chunk, chunk set, version, extraction run, fingerprint,
   dimensions, metric, normalization and `UPSERTED` state;
6. loads the canonical `DocumentChunk` and checks current version, active chunk
   set/run pointers, READY state, successful extraction, and exact agreement
   with payload paper/page/block/chunker/extraction metadata;
7. revalidates readable papers and scope membership immediately before
   materialization;
8. returns only surviving canonical chunks.

A forged payload cannot grant access. Even an authorized paper id or chunk id in
a payload is rejected when the point id's canonical outbox row or chunk does not
match exactly.

---

## 5. Failure and lifecycle semantics

| Event | Behaviour |
|---|---|
| PostgreSQL commits, Qdrant upsert fails | Embedding rows are marked `FAILED`, generation `FAILED`; canonical data is intact; the worker retry re-embeds/re-upserts the same deterministic ids. |
| Qdrant upsert succeeds, worker fails afterward | The generation stays non-READY; retry is idempotent and re-upserts the same point ids. |
| Chunk replaced | New chunk id/new point; the old point becomes an orphan and is removed by reconciliation. |
| Chunk deleted | Outbox row cascades; reconciliation removes the point. |
| Point references a nonexistent chunk | Dropped by canonical validation; reconciliation classifies it as an orphan. |
| Outdated chunker/extraction/generation | Dropped by canonical payload/generation/currentness checks. |
| Qdrant unavailable | Dense channel degrades; lexical remains available. It is not reported as a successful empty dense result. |
| No matching documents | Qdrant returns no hits; dense channel succeeds with zero candidates. |

There is no distributed transaction across PostgreSQL and Qdrant. The
implementation claims only the transactional outbox + idempotent retry model,
not atomic cross-store commit.

Legacy payload v1 points are ignored by retrieval (`schemaVersion` filter) and
repaired by reconciliation. No historical backfill is required by M3; new and
deliberately reprocessed chunks write v2.

---

## 6. Embedding model contract

**Verdict: `BLOCKED`.**

The repository already supports a parameterized `EmbeddingConfig`:
provider, base URL, model, immutable `modelRevision`, dimensions, distance
metric, normalization, batch size and timeout. M3 does not select a model, does
not change dimensions/metrics, and does not recreate collections.

| Contract field | M3 status |
|---|---|
| Provider | Not selected; `openai-compatible` is the only implemented wire format. |
| Exact model identifier | Not selected. |
| Immutable model revision | Required by schema; no production value approved. |
| Embedding dimensions | Not selected; must agree with the collection. |
| Similarity metric | Not selected; `Cosine` is the schema default, not an approval. |
| Vector normalization | Not selected; existing enum is `provider`/`l2`/`none`. |
| Maximum input tokens | Not specified. |
| Truncation strategy | Not specified. |
| Query/document encoding semantics | Symmetric adapter today; model-specific prefixes/asymmetry not approved. |
| Multilingual support | Not evidenced for a specific model. |
| Persian/Arabic performance evidence | Not measured. |
| CJK performance evidence | Not measured. |
| Runtime requirements / latency / memory | Not measured. |
| Deployment constraints | Provider-neutral code; no model deployment approved. |
| Licensing / operational cost | Not approved. |

A production model packet must fill every row with explicit evidence and
approval before production vectors or quality claims exist.

Until that packet is approved, dense architecture is implemented and tested
model-independently. Fixture-level synthetic vectors validate plumbing only and
are not relevance evidence for a production model. The Qdrant collection
dimension and metric must match the configured model contract; a mismatch is a
configuration degradation, never an invitation to query another collection.

---

## 7. Qdrant operational contract

- Tested Qdrant version: **1.20.3** (x86_64 Linux, local disposable instance).
- Supported API surface: collection create/inspect/delete, payload-index
  create, point upsert (`wait=true`), point delete (`wait=true`), scroll,
  count, and `/points/search` with a mandatory filter.
- Vector contract is one unnamed dense vector; size and distance are checked
  before search.
- Transport is HTTPS/SSRF-policied, API-key authenticated, redirect-refusing,
  response-size-capped and timeout-bounded.
- Transient HTTP 429/500/502/503 and transport errors use bounded retries;
  permanent errors surface immediately.
- Typed failures: `network-error`, `timeout`, `http-error`, `invalid-response`,
  `invalid-request`, `collection-incompatible`, `collection-missing`.
- Retrieval distinguishes: no matches (successful empty channel), Qdrant
  unavailable, invalid collection config, embedding failure, canonical
  validation failure, timeout and partial indexing state. Error messages do not
  expose internal hosts, credentials, payloads or vectors.
