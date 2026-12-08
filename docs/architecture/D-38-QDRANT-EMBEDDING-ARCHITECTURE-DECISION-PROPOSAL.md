# D-38 — Qdrant Topology, Embedding Metadata, Vector Synchronization, Generation Lifecycle, and D-27 Retirement

**Document type:** Architecture decision **record** (originally prepared as a proposal; technical architecture subsequently resolved and implemented model-independently)
**Status:** `TECHNICAL ARCHITECTURE RESOLVED (2026-12-08)` · `IMPLEMENTED MODEL-INDEPENDENTLY — T3-5/T3-5a` · `PRODUCTION EMBEDDING MODEL PENDING USER DECISION`
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Implementation evidence:** `D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md`
**Inputs:** `P0-product-decisions.md` §0E.1/§0E.2, `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`, `QDRANT_ALIGNMENT.md`, `T3-1A-QDRANT-INFRASTRUCTURE-PREFLIGHT-REPORT.md`, `T3-5-EMBEDDING-INFRASTRUCTURE-READINESS-REPORT.md`, `T3-4A-SCOPE-AND-READINESS-REPORT.md`, `EMBEDDING_ARCHITECTURE.md`, ADR-010/ADR-024/ADR-031/ADR-032, and the current schema/code.

> **Implementation note (2026-12-08).** The technical architecture below was resolved by engineering under the approved D-37 direction and implemented model-independently in T3-5/T3-5a. Where this document originally said `[PENDING USER DECISION]` for the concrete production model, that remains pending: the implementation is parameterized by a compatibility fingerprint and uses explicit configuration, a deterministic test provider and a sink abstraction. No production model/provider was invented. Real Qdrant and real-model verification remain infrastructure-dependent and are not claimed. See the delivery report for verified vs unverified infrastructure.
>
> **Status legend.** `[FACT]` = verified in the repository or official Qdrant documentation. `[PROPOSED]` = this proposal's recommendation, now the implemented architecture unless superseded by the delivery report. `[PENDING USER DECISION]` = requires explicit approval (concrete production model). `[DEFERRED]` = explicitly out of scope for V1/T3-5.

---

## 1. Executive summary

This proposal resolves the architecture questions that block T3-5 and T3-5a, **except** for the concrete V1 embedding-model selection, which is a user decision and is marked `[PENDING USER DECISION]`. The architecture itself is made model-independent by deriving collection identity and every vector-space filter from an explicit **compatibility fingerprint**.

Core recommendations:

1. **D-36 is not the model-selection decision.** D-36 governs *which document representations receive independent embeddings*; its approved direction is satisfied for V1 by embedding **only canonical `DocumentChunk` passage text**. Additional representations (summaries, tables, figures, equations) remain `[DEFERRED]` to Phase 3H-4. The concrete embedding model (provider/model/revision/dimensions/metric) is a **separate configuration decision** and is `[PENDING USER DECISION]`.
2. **Deployment (V1):** native single-node Qdrant `v1.20.x` on the same host, bound to `127.0.0.1`, API-key-protected, data on `/var/lib/qdrant` (root ext4 volume), snapshots to a separate target. Docker is absent locally and is not touched. Future scale-out: dedicated host or 3-node cluster.
3. **Collection topology (V1):** **one collection per compatibility fingerprint** (model space), with `workspaceId` in payload, a `keyword` tenant index, and mandatory Workspace filters. Not one collection per Workspace in V1.
4. **Workspace isolation (V1):** **logical** (payload + tenant index + application authorization + fail-closed query builder). Physical per-Workspace isolation is `[DEFERRED]` and remains available if a contractual requirement appears.
5. **Canonical metadata:** PostgreSQL owns embedding identity, compatibility, generation state, sync state, and outbox/work state; **no vectors are stored in PostgreSQL**. Qdrant stores only derived vectors, indexes, and minimal payload.
6. **Uniqueness:** one logical embedding per `(workspaceId, embeddingGenerationId, documentChunkId)`; one generation per `(workspaceId, chunkSetId, configFingerprint)`. `inputFingerprint` is verification metadata, **not** a uniqueness key (identical chunk text is legitimate).
7. **Point identity:** deterministic `UUIDv5(namespace, workspaceId + ":" + embeddingGenerationId + ":" + documentChunkId)`, independent of database row ids, supporting idempotent upsert, safe deletion, reconciliation, and multiple generations.
8. **Generation/currentness:** an embedding is **current** only when its generation is `READY`, its `chunkSetId` equals `DocumentVersion.activeChunkSetId`, its `configFingerprint` matches the Workspace's active embedding config, and its Qdrant point is `UPSERTED`. These five states are kept distinct.
9. **Supersession:** retain old generations until the replacement is fully synchronized, then mark superseded; keep a retention/rollback window; never destructively delete first. A failed replacement leaves the previous generation current.
10. **Synchronization:** **transactional work-row outbox + existing `BackgroundTask`** (one `embedding.sync` task per generation). At-least-once delivery, idempotent upserts, bounded retry, dead-letter, reconciliation. No cross-store atomicity is claimed; consistency is eventual and explicitly versioned.
11. **D-27:** formally **superseded by D-38** (store choice and exact-scan-first clause retired); retain its Workspace-scoped persistence, filter-before-similarity, compatibility, independent lexical, RRF, and lexical-fallback principles as historical/approved retrieval scope.
12. **Phase boundary:** T3-5 owns canonical metadata, model contract, generation lifecycle, work rows, provider invocation, and a no-op/mock sink; T3-5a owns Qdrant client, collections/indexes, delivery, reconciliation, cutover, snapshots. Shared contracts in this document must be frozen before T3-5 starts.

**Verdict:** `CONDITIONALLY READY FOR USER APPROVAL`. The proposal is internally consistent and complete at the architecture level. Two conditions remain user decisions: (a) the concrete V1 model contract, and (b) the isolation/deployment ratification. Neither is missing evidence; both are explicit approvals.

---

## 2. Repository baseline

| Item | Observed |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Divergence | `0 0` |
| Staged | none |
| Tracked modifications | 24 (pre-existing T3-4a work) |
| Working-tree entries | 57 (56 baseline + this proposal) |
| `docs/product/` | 4 files, untouched |
| Migrations | 64; latest `20261208150000_t3_4a_run_engine_discovery` |

T3-4a implementation/audit artifacts, the T3-5 readiness report, and the T3-1a pre-flight report are present and preserved. No reset/clean/stash/branch switch was performed.

---

## 3. Authoritative inputs

| Input | Role | Key fact |
|---|---|---|
| `P0-product-decisions.md` §0E.2:236 | Decision register | **D-38 `DECISION REQUIRED`**; D-37 approved direction; D-27 superseded in direction |
| `P0-product-decisions.md` §0D.3 | D-10b | **APPROVED**: persisted per-Workspace embeddings, independent dense+lexical, RRF, compatibility filters, lexical fallback |
| `P0-product-decisions.md` §0E.1:222 | D-36 | **APPROVED direction; representation selection PROPOSED** |
| `PHASE-3-ARCHITECTURE-DECISION-REPORT.md:778` | T3-5 definition | Metadata + Qdrant write path; **D-38 finalized + readiness** |
| `QDRANT_ALIGNMENT.md:136–138` | T3-5/T3-5a boundary | T3-5 writes metadata + derived vectors; T3-5a collections/sync/rebuild |
| `T3-1A-...-PREFLIGHT-REPORT.md` | Infrastructure evidence | Stable v1.20.3; environment; disk constraint; no Qdrant/Docker |
| `EMBEDDING_ARCHITECTURE.md` | Existing adapter | OpenAI-compatible, per-Workspace `EmbeddingConfig`, vectors discarded today |
| ADR-032 | Representation/embedding spaces | Incompatible spaces must never mix; record model/dimensions/fingerprint |
| ADR-010 / ADR-024 | Historical store choice | pgvector store clause superseded in direction; principles retained |

**Verified in code:** `EmbeddingConfig` (`schema.prisma:2072`, unique per Workspace, provider/baseUrl/model/dimensions/key/batch/timeout); adapter bounds (`MAX_INPUT_CHARS=32000`, `MAX_EMBEDDING_DIMENSIONS=8192`, `MAX_EMBEDDING_BATCH_SIZE=256`, retriable 429/500/502/503); **no `Embedding` metadata model**; **no outbox table**; `BackgroundTask` unique `(workspaceId, idempotencyKey)` with optimistic claim and execution-time Workspace revalidation; `activateGeneration` atomically flips `activeExtractionRunId` + `activeChunkSetId`.

---

## 4. D-36 dependency analysis

### 4.1 What D-36 actually decides

`[FACT]` D-36 is **representation selection**, not model selection: "Embedding generation is not restricted to arbitrary character chunks … **Not every representation must receive an independent embedding**; which representations deserve vectors versus hierarchy/relationship traversal is a technical assessment (PROPOSED, not approved)" (`P0-product-decisions.md:222`). ADR-032 confirms the same and states "No embedding generation is authorized."

`[FACT]` No document anywhere approves a concrete embedding provider/model/revision/dimensions. The existing product model is **Workspace-configured** via `EmbeddingConfig`, not a system-wide constant.

### 4.2 Resolution for V1

`[PROPOSED]` V1 embeds **only the canonical `DocumentChunk`** (`representationType = "chunk"`), i.e., passage-level evidence. This:

- is squarely inside D-36's approved direction (paragraphs/passages are an approved representation);
- does **not** require resolving the still-proposed question "which additional representations get vectors";
- keeps T3-5 scoped to the canonical chunk pipeline and avoids Phase 3H-4 scope.

`[DEFERRED]` Paper/section summaries, tables, figures, equations, concepts, claims, and typed relationships are **not embedded in V1**. They are Phase 3H-4 work and must not leak into T3-5.

### 4.3 Required model contract (values pending)

The architecture is parameterized by the following contract. Values are `[PENDING USER DECISION]`.

| Attribute | Required decision | V1 status |
|---|---|---|
| Provider | Wire format / serving stack | **PENDING** (current adapter supports only `openai-compatible`) |
| Model identifier | Exact model name | **PENDING** |
| Immutable revision | Commit/tag/digest or provider-reported immutable version | **PENDING** (must be recorded; never a mutable `latest`) |
| Output dimensions | Integer | **PENDING** (capacity/collection config depend on it) |
| Distance metric | Cosine (recommended) / Dot / Euclid | **PENDING** (Cosine recommended for normalized text embeddings) |
| Input limit | Max chars/tokens per input | Partially known: adapter caps 32,000 chars |
| Max batch size | Provider batch bound | Partially known: adapter caps 256 |
| Vector normalization | Provider-normalized / L2 / none | **PENDING** (must be explicit; Cosine expects normalized vectors) |
| Model artifact availability | Local weights / served endpoint | Local `bge-m3` weights exist; **no serving endpoint** |
| Runtime requirements | CPU/GPU/RAM, server | `[FACT]` RTX 4050 6 GiB; no embedding server running |
| Deployment location | Same host / separate host / public HTTPS | **PENDING** |
| License/usage constraints | Redistribution/use terms | **PENDING** (must be recorded for self-hosted weights) |

**Candidate (not approved):** local `BAAI/bge-m3` (1024-d, Cosine, multilingual) served behind an OpenAI-compatible endpoint. It is attractive for a self-hosted multilingual research workspace and the weights already exist locally, but it is **not** selected by this proposal.

### 4.4 D-36 gate conclusion

`[PROPOSED]` D-36 does **not** block a defensible collection/vector contract, because the contract is expressed over a compatibility fingerprint rather than a hard-coded model. The **concrete V1 model values** are blocked pending user approval and are marked as such throughout. If the user requires a frozen concrete model before any approval, treat §4.3 as the blocking item and the rest of this document as the ready architecture.

### 4.5 Model inference is not vector storage

`[FACT]` Qdrant is CPU-based vector storage/search and does not run the embedding model. Embedding inference is a **separate** service. It may be:

- a self-hosted OpenAI-compatible server (e.g., TEI/Infinity/vLLM) on the same or another host; or
- a public HTTPS provider.

`[FACT]` The existing adapter intentionally blocks localhost/private endpoints. Using a local embedding server therefore requires an explicit, audited trusted-host allowlist or a public HTTPS gateway — analogous to the T3-4a Docling/OCR policy. This is **not** to be done by weakening the global SSRF rule; it is a separate embedding-hop policy decision `[PENDING USER DECISION]`.

---

## 5. T3-1a evidence summary

`[FACT]` Verified from the pre-flight and re-checked against the repository:

- No Qdrant binary/service/process; nothing on 6333/6334/6335. Docker not installed; Podman absent.
- Host: Pop!_OS 22.04, x86_64, 12 threads, 30 GiB RAM (20 available), ext4 NVMe.
- Disk: `/` 28 GB free; `/home` **6.1 GB free (95% used)**. 1M × 1024-d needs ≈6.3 GB → must not live on `/home`.
- PostgreSQL 16.14 running on loopback; Node 24 / pnpm 12.
- Qdrant current stable **v1.20.3** (2026-12-01): collections, named vectors, per-vector datatype/metric, payload/tenant indexes, UUID/int point ids, idempotent upsert, aliases, snapshots (S3/GCS/Azure), API keys, TLS, audit log, replication/sharding.
- Self-hosted OSS Qdrant is **insecure by default**; API key + bind + TLS are mandatory hardening.

`[FACT]` No outbox table exists; no `Embedding` metadata model exists.

`[NOT VERIFIED]` Live Qdrant startup, ingest/search latency, snapshot/restore, MinIO interaction (by mission instruction; deferred to a pilot).

---

## 6. D-38 decision domains

| Domain | Question | Recommendation | Depends on model? |
|---|---|---|---|
| A Deployment | Where/how Qdrant runs | Native single-node V1 | No |
| B Collection | How vector spaces are partitioned | One collection per compatibility fingerprint | Shape no; values yes |
| C Isolation | Logical vs physical tenant separation | Logical V1 | No |
| D Metadata | What PostgreSQL owns | Canonical identity/compat/generation/sync | Shape no; fields yes |
| E Point/payload | ID and payload contract | Deterministic UUIDv5 + ID/compat payload | No |
| F Generation | Currentness/supersession/failure | Derived currentness; retain-then-supersede | No |
| G Sync | PG↔Qdrant delivery | Work-row outbox + BackgroundTask | No |
| H D-27 | Retirement | Supersede store clause; retain principles | No |

The concrete vector values (dims/metric/normalization) are the only model-dependent inputs; the contracts are otherwise conditional only on user approval.

---

## 7. Deployment topology recommendation

### 7.1 Comparison (from T3-1a)

| Criterion | A Native single-node | B Separate host | C Container | D Qdrant Cloud |
|---|---|---|---|---|
| Ops | Low | Medium | Medium | Low (external) |
| Isolation | Host-local | Strong | Container | Provider |
| Persistence | ext4 volume | Dedicated SSD | Named volume | Provider |
| Backup | snapshots + copy | snapshots + off-host | snapshots | provider |
| Upgrade | binary swap | rolling | image tag | managed |
| Exposure | loopback | private + TLS | internal | public |
| Fit self-hosted V1 | **Best** | Future | Prod packaging | Poor |
| Data residency | On-prem | On-prem | On-prem | Provider region |

### 7.2 Recommendation

`[PROPOSED]` **V1: Option A — native single-node.**

- Qdrant `v1.20.x` (pin `1.20.3`), Rust binary under a dedicated unprivileged service account, systemd unit.
- Bind `service.host: 127.0.0.1`; REST/gRPC on 6333/6334 only; no 6335 (single node).
- Storage: `/var/lib/qdrant` on the **root ext4 volume** (28 GB free), not `/home`.
- Snapshots: `/var/backups/qdrant` and/or an S3-compatible target; daily schedule.
- API key enabled; TLS not required for loopback, required if ever bound beyond loopback.
- Resource limits: modest (≤1–2 GiB RSS at ≤100k chunks; see §13 of the pre-flight).

`[PROPOSED]` **Future scale-out:** separate host (Option B) or a 3-node self-hosted cluster with `replication_factor ≥ 2`, 12 shards, load balancer, quantization. **Container (Option C)** is the right *packaging* if production already uses `docker-compose.prod.yml`; it is not available on this dev host and is not part of this mission. **Qdrant Cloud (Option D)** is **not recommended** for V1 (self-hosted/data-residency); reconsider only with explicit approval.

### 7.3 Security contract

| Requirement | V1 |
|---|---|
| Network boundary | Loopback (`127.0.0.1`) or private interface; never public |
| API key | Required for every request; admin key for worker, read-only key for any query-only consumer |
| TLS | Required if bound beyond loopback; optional on loopback |
| Browser access | **Prohibited**; only server/worker may reach Qdrant |
| Credential storage | Server-side env/secret store; never client, never logs |
| Rotation | Support `alt_api_key` rolling rotation; rotate without downtime |
| Health checks | `/healthz`, `/readyz`; app-level readiness includes Qdrant reachability |
| Operational access | Private admin channel only; audit log enabled |
| Minimum hardening | API key + loopback/private bind + TLS (if remote) + non-root + snapshot encryption + no outbound network except peers |

`[FACT]` Qdrant is **not** secure by default; the above is mandatory, not optional.

---

## 8. Collection topology recommendation

### 8.1 Options

| Criterion | A Per model/config | B Per Workspace | C Per Workspace+generation | D Shared named vectors |
|---|---|---|---|---|
| Isolation | Logical | Physical | Strongest | Logical |
| Proliferation | Low | W | W×G | Very low |
| Model migration | New collection + cutover | W collections | Natural | Add named vector |
| Re-index | Simple | Many | Many | Vector-scoped |
| Backup | Simple | Many | Many | Simple |
| Ops | Low | High | High | Medium |
| Query complexity | Filter | Filter | Scoped | Vector-name selection |
| V1 fit | **Best** | Deferred | Deferred | Not for incompatible models |

### 8.2 Recommendation

`[PROPOSED]` **Option A — one collection per compatibility fingerprint.**

- V1 workspaces are few and small; a single collection per model space avoids per-collection overhead and keeps backup/migration simple.
- Workspace isolation is logical (payload + tenant index), not physical.
- Option B/C are `[DEFERRED]` and can be adopted for a specific regulated/large Workspace later without changing the global contract.
- Option D is **not** used to co-locate incompatible model generations. It remains available for a future dense+sparse hybrid within one model space; V1 lexical stays in PostgreSQL `tsvector`.

### 8.3 Collection identity

`[PROPOSED]` Collection identity is derived **only from vector-space compatibility**, never from a mutable label:

```
compatibility = {
  schemaVersion: 1,
  provider: <string>,
  model: <string>,
  modelRevision: <immutable string>,
  dimensions: <int>,
  distanceMetric: "Cosine" | "Dot" | "Euclid" | "Manhattan",
  normalization: "provider" | "l2" | "none"
}
configFingerprint = "sha256:" + hex(sha256(canonicalJson(compatibility)))[0:32]
collectionName   = "rf_chunks_" + configFingerprint[7:23]   // 16 hex chars
```

`[PROPOSED]` A full runtime `configHash` (including `baseUrlDestination`, `batchSize`, `inputLimit`) is stored for audit but is **not** part of collection identity; changing an endpoint for the same model space must not create a new collection.

`[PROPOSED]` Incompatibility is prevented by construction: every retrieval and upsert carries `configFingerprint`; a collection's vector size/metric are fixed at creation; vectors from different fingerprints are never queried together.

---

## 9. Workspace isolation contract

### 9.1 Policy

`[PROPOSED]` **V1: logical isolation.**

- Shared collection per compatibility fingerprint.
- `workspaceId` in every point payload, indexed as `keyword` with `is_tenant: true`.
- Application authorization in the ResearchFlow backend **before** any Qdrant call.
- Mandatory `workspaceId` filter (plus active-set/compat filters) on every query.
- A server-side Qdrant wrapper **fails closed** if `workspaceId` is absent.

`[DEFERRED]` Physical per-Workspace collection isolation, unless a contract/regulatory requirement is approved.

### 9.2 Payload field requirements

| Field | Required | Type | Indexed | Immutable | Purpose |
|---|---|---|---|---|---|
| `workspaceId` | yes | keyword (tenant) | yes | yes | Tenant partition/filter |
| `documentId` | yes | keyword | yes | yes | Document scope |
| `documentVersionId` | yes | keyword | yes | yes | Version scope |
| `chunkSetId` | yes | keyword | yes | yes | Generation scope |
| `documentChunkId` | yes | keyword/uuid | yes | yes | Canonical chunk identity |
| `embeddingGenerationId` | yes | keyword | yes | yes | Sync/supersession |
| `embeddingId` | yes | keyword | yes | yes | Provenance |
| `representationType` | yes | keyword | yes | yes | V1 = `chunk` |
| `provider` | yes | keyword | no | yes | Audit |
| `model` | yes | keyword | yes | yes | Compatibility |
| `modelRevision` | yes | keyword | no | yes | Reproducibility |
| `dimensions` | yes | integer | yes | yes | Compatibility |
| `distanceMetric` | yes | keyword | no | yes | Compatibility |
| `normalization` | yes | keyword | no | yes | Compatibility |
| `configFingerprint` | yes | keyword | yes | yes | Compatibility filter |
| `schemaVersion` | yes | integer | no | yes | Payload evolution |
| `chunkerVersion` | optional | keyword | no | yes | Provenance |
| `pageNumber` | optional | integer | no | yes | Debug/provenance |
| `createdAt` | optional | datetime | no | yes | Audit |

`[PROPOSED]` **No document text** in payload. Canonical chunk text remains in `DocumentChunk.text`; Qdrant is a derived index.

### 9.3 Authorization boundary

1. Authorize in the backend (Workspace membership + active `DocumentVersion`).
2. Derive `workspaceId` from the authorized request context, never from client input.
3. Reject cross-Workspace identifiers before building a Qdrant request.
4. Users never call Qdrant directly; no browser route, no public endpoint.
5. Missing Workspace/compat filters → **fail closed**, not "search all".
6. Deletion/restoration respects Workspace ownership; cleanup is scoped by `workspaceId`.
7. Defense in depth: network isolation + API key + app authorization + mandatory filters + strict mode (reject unindexed-field filters) + audit + tests.

`[FACT]` Payload filters alone are **not** tenant security; they are one layer.

---

## 10. PostgreSQL metadata contract

`[PROPOSED]` PostgreSQL remains canonical. No vector values in PostgreSQL. Two additive concepts are proposed: an **embedding generation** and per-chunk **embedding records**, plus a durable work/sync state on the records.

### 10.1 Proposed `EmbeddingGeneration`

| Field | Classification | Notes |
|---|---|---|
| `id` | Canonical required | cuid |
| `workspaceId` | Canonical required | composite tenant FK |
| `documentVersionId` | Canonical required | from ChunkSet |
| `extractionRunId` | Canonical required | from ChunkSet |
| `chunkSetId` | Canonical required | source generation |
| `provider` | Canonical required | model contract |
| `model` | Canonical required | model contract |
| `modelRevision` | Canonical required | immutable |
| `dimensions` | Canonical required | compatibility |
| `distanceMetric` | Canonical required | compatibility |
| `normalization` | Canonical required | compatibility |
| `configFingerprint` | Canonical required | compatibility key |
| `configHash` | Canonical optional | full runtime config audit |
| `collectionName` | Canonical required | derived from fingerprint |
| `status` | Canonical required | `PENDING|INDEXING|READY|FAILED|SUPERSEDED` |
| `qdrantSyncedAt` | Operational optional | last confirmed sync |
| `supersededAt` | Canonical optional | retention |
| `createdAt`/`updatedAt` | Canonical required | audit |

Uniqueness: `@@unique([workspaceId, chunkSetId, configFingerprint])`.

### 10.2 Proposed `Embedding`

| Field | Classification | Notes |
|---|---|---|
| `id` | Canonical required | embedding identity |
| `workspaceId` | Canonical required | tenant FK |
| `embeddingGenerationId` | Canonical required | FK |
| `documentVersionId` | Canonical required | FK |
| `extractionRunId` | Canonical required | FK |
| `chunkSetId` | Canonical required | FK |
| `documentChunkId` | Canonical required | FK |
| `representationType` | Canonical required | V1 `chunk` |
| `inputFingerprint` | Canonical required | hash of chunk text+chunker+representation |
| `provider`/`model`/`modelRevision`/`dimensions`/`distanceMetric`/`normalization`/`configFingerprint` | Canonical required (denormalized) | compatibility filtering |
| `qdrantPointId` | Canonical required | deterministic UUID |
| `qdrantCollection` | Canonical required | derived |
| `syncStatus` | Canonical required | `PENDING|UPSERTED|FAILED|DELETED` |
| `syncedAt` | Operational optional | confirmation |
| `supersededAt` | Canonical optional | retention |
| `createdAt`/`updatedAt` | Canonical required | audit |

Uniqueness: `@@unique([workspaceId, embeddingGenerationId, documentChunkId])` and `@@unique([workspaceId, qdrantPointId])`. `inputFingerprint` is **not** unique (identical text can legitimately appear in multiple chunks).

`[FACT]` This model does not exist today; it is proposed for T3-5 and would be additive.

---

## 11. Embedding identity and uniqueness

### 11.1 Contract

`[PROPOSED]`

- **Generation identity:** `(workspaceId, chunkSetId, configFingerprint)`.
- **Embedding identity:** `(workspaceId, embeddingGenerationId, documentChunkId)`.
- **Compatibility identity:** `configFingerprint` over vector-space parameters.
- **Content verification:** `inputFingerprint` over `representationType + chunkerVersion + chunk.text`.

### 11.2 Consequences of alternatives

| Identity choice | Consequence |
|---|---|
| `(workspaceId, chunkId, model)` only | Cannot represent multiple generations/rollback; model revision change collides |
| Include `dimensions`/`metric` but not revision | A silent model revision change could reuse an incompatible space |
| Include `inputFingerprint` in uniqueness | Identical text in different chunks would wrongly collapse |
| Include `configHash` (endpoint/batch) in compatibility | Endpoint/batch changes would needlessly hide compatible vectors |
| Generation + chunk + fingerprint (recommended) | Stable, idempotent, revision-safe, supports rollback and multiple generations |

`[PROPOSED]` Repeated execution upserts the same generation/embedding rows; it never creates duplicates. A model change yields a new `configFingerprint` → new generation/rows. A changed chunk yields a new `DocumentChunk` id → new embedding row.

---

## 12. Qdrant point and payload contract

### 12.1 Point ID

`[PROPOSED]`

```
pointId = UUIDv5(
  namespace = RF_QDRANT_NS,                       // fixed application namespace
  name      = `${workspaceId}:${embeddingGenerationId}:${documentChunkId}`
)
```

Why not alternatives:

- **PostgreSQL `Embedding.id` directly:** cuids are not UUIDs; retries that recreate the row change the point id.
- **Deterministic tuple (recommended):** stable across retries, independent of row ids, one point per chunk per generation, supports multiple generations, reconciliation, and safe deletion.
- **Random UUID:** not idempotent at the point level.

### 12.2 Vector field / config

`[PROPOSED]` A single dense named vector `text` per collection; `dimensions`, `distance`, `datatype` fixed at collection creation; `configFingerprint` in payload. (A future dense+sparse hybrid may add named vectors within the same model space; not V1.)

### 12.3 Payload example (architecture contract, not code)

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
  "model": "<pending>",
  "modelRevision": "<pending>",
  "dimensions": 1024,
  "distanceMetric": "Cosine",
  "normalization": "provider",
  "configFingerprint": "sha256:...",
  "chunkerVersion": "t3-3-v1",
  "pageNumber": 7
}
```

No text. All identity/compat fields immutable for a point.

---

## 13. Generation and currentness

### 13.1 State model (do not collapse)

| State | Meaning | Where |
|---|---|---|
| **Canonically generated** | Embedding metadata row exists (vector computed/ready) | PostgreSQL |
| **Successfully synchronized** | Qdrant upsert confirmed | PostgreSQL `syncStatus=UPSERTED` |
| **Searchable** | Point is in an indexed collection and eligible for query | Qdrant + filters |
| **Current** | Generation `READY` + `chunkSetId == DocumentVersion.activeChunkSetId` + `configFingerprint == active Workspace config` + point `UPSERTED` | Derived |
| **Superseded** | Was current, now replaced; retained for rollback | PostgreSQL/Qdrant |

### 13.2 Currentness rule

`[PROPOSED]` An embedding is **current** iff **all** hold:

1. `EmbeddingGeneration.status = READY`;
2. `generation.chunkSetId = DocumentVersion.activeChunkSetId`;
3. `generation.configFingerprint = Workspace's active embedding configFingerprint`;
4. `Embedding.syncStatus = UPSERTED`;
5. the Qdrant collection matches `generation.collectionName`.

`[PROPOSED]` No new activation pointer is introduced in V1. Currentness is **derived** from the existing `activateGeneration` pointer plus the active config. This avoids conflicting with T3-4a's atomic activation. An explicit `activeEmbeddingGenerationId` is `[DEFERRED]` and would be additive if ever needed.

### 13.3 Generation state machine

```
PENDING ──► INDEXING ──► READY ──► SUPERSEDED
   │            │
   └────────────┴──► FAILED ──(retry/new attempt)──► PENDING
```

`[PROPOSED]` `READY` requires every embedding row `UPSERTED` (or explicitly `DELETED` if the chunk was removed within the same generation, which should not happen for immutable chunk sets).

---

## 14. Supersession and re-indexing

### 14.1 Rules

| Event | Behavior |
|---|---|
| New ChunkSet becomes active | New generation built; old generation remains current until new `READY`, then marked `SUPERSEDED` |
| DocumentVersion changes | Same as above via its active chunk set |
| Model revision/config changes | New `configFingerprint`/collection/generation; old retained until new `READY` |
| Dimensions/metric change | New collection; old retained |
| Workspace model config changes | New generation for the new fingerprint; old retained for rollback |
| New generation fails | Old `READY` generation remains current; new stays `FAILED`; no pointer move |
| Rollback | Switch active config back (or re-activate old chunk set); old generation is current again |

### 14.2 Retention

`[PROPOSED]` **Safe supersession:** retain superseded rows/points for a configurable rollback window (default 7 days, `[PENDING USER DECISION]`), then delete Qdrant points by filter and mark rows `DELETED`. Align with D-26 retention; never destructive-first.

### 14.3 No mixing

`[PROPOSED]` Retrieval filters on `workspaceId` + `configFingerprint` + the active `chunkSetId`/generation **before** similarity. Old and new incompatible generations can coexist physically (different collections or points) but are never queried together. A failed replacement therefore never degrades the current searchable set.

---

## 15. Synchronization architecture

### 15.1 Evaluation

| Option | Atomicity | Delivery | Retry | Idempotency | Ordering | Complexity |
|---|---|---|---|---|---|---|
| A Synchronous dual write | None | Best-effort | Hard | Hard | Hard | Low but unsafe |
| B Transactional outbox | PG-atomic | At-least-once | Yes | Yes | Per aggregate | Medium |
| C BackgroundTask only | Depends on enqueue tx | At-least-once | Yes | Task-level | Weak | Low |
| D Outbox + BackgroundTask | PG-atomic | At-least-once | Yes | Per work row | Per aggregate | Medium |

### 15.2 Recommendation

`[PROPOSED]` **Option D, realized as canonical work rows + per-generation `BackgroundTask`.** To avoid a second source of pending-work truth, the `Embedding` rows' `syncStatus` act as the durable outbox:

1. In one PostgreSQL transaction: create `EmbeddingGeneration` (`PENDING`), create `Embedding` rows (`PENDING`), insert one `embedding.sync` `BackgroundTask` with idempotency key `t3-5:sync:<generationId>`.
2. The worker claims the task, sets the generation `INDEXING`, and batches `PENDING` rows.
3. It upserts the batch to Qdrant (T3-5a), then marks rows `UPSERTED` with `syncedAt`.
4. When no `PENDING`/`FAILED` rows remain, it sets the generation `READY` and emits an event.
5. On crash, the task retry resumes from `PENDING` rows (idempotent). On exhaustion, the generation is `FAILED`, rows may be `FAILED`, dead-letter/alert; the previous generation remains current.

`[PROPOSED]` If audit-grade event history is later required, add an additive `EmbeddingSyncEvent` table; it is not required for V1 because rows + generation state suffice.

`[FACT]` `BackgroundTask` already provides Workspace-scoped idempotency, optimistic claim, bounded retries, and execution-time Workspace/membership revalidation. It does **not** provide a cross-store transaction.

### 15.3 Eventual consistency contract

```
1. PG tx commits generation(PENDING) + embeddings(PENDING) + sync task
2. Durable work exists (task + rows)
3. Worker upserts Qdrant (at-least-once, idempotent by point id)
4. Row syncStatus=UPSERTED; generation READY when all rows done
5. Currentness rules make it searchable (active set + config)
```

While step 4–5 are incomplete: the dense path MUST treat the generation as unavailable and **fall back to lexical** (`searchVector`). The UI may report "indexing in progress". No claim of PG/Qdrant atomicity.

### 15.4 Failure and retry

- Transient provider/Qdrant errors: bounded exponential backoff (reuse existing patterns).
- Permanent validation errors: `FAILED`, no infinite retry; surface a safe diagnostic.
- Qdrant outage: task retries; outbox/work rows persist; lexical fallback.
- Duplicate delivery: idempotent point id → safe.
- Partial batch: per-row status; only successful rows marked `UPSERTED`.
- Process interruption: lease/claim recovery; resume `PENDING`.

---

## 16. Reconciliation

`[PROPOSED]` A periodic, idempotent reconciliation job (registered as a `BackgroundTask`, e.g. `embedding.reconcile`):

1. For each Workspace and active generation: count `Embedding` rows vs Qdrant points filtered by `workspaceId + embeddingGenerationId + configFingerprint`.
2. **Missing points:** re-upsert from canonical rows.
3. **Orphan points:** points with no canonical row and outside retention → delete (bounded, logged).
4. **Payload mismatch:** compare identity/compat fields; re-upsert or quarantine.
5. **Incomplete generation:** rows `PENDING`/`FAILED` older than threshold → re-enqueue; alert.
6. **Duplicate points:** detected via scroll/reconciliation; delete extras deterministically.
7. **Wrong collection:** verify `collectionName`; move/re-upsert into the correct collection.
8. Emit safe metrics/events; never log text or vectors.

Reconciliation never deletes current-generation data and never crosses Workspace boundaries.

---

## 17. Backup and disaster recovery

`[PROPOSED]`

- **PostgreSQL:** authoritative; logical `pg_dump -Fc` and/or physical backup; encrypted; off-host.
- **Qdrant:** per-collection snapshots (tar) daily; retain 7 daily + 4 weekly (configurable); encrypt at rest; store on a target separate from the data volume. Full-storage snapshots only for single-node convenience.
- **Restore order:** PostgreSQL first; then either restore a version-compatible snapshot or **rebuild Qdrant from PostgreSQL**.
- **Full Qdrant loss:** reconstructable from `DocumentChunk.text` + stored model/revision/dimensions/metric/normalization/`configFingerprint` + provider access, by re-embedding and re-indexing the active generation. If the model revision is unavailable or the provider changed, vectors are **not bit-reproducible** — this is a documented limitation, not a correctness failure (retrieval quality may change).
- **Snapshot compatibility:** restore same or next minor version (e.g., 1.20.x → 1.20.x/1.21.x); plan upgrades accordingly.
- **Drill:** a restore/rebuild drill must be executed before production acceptance.

---

## 18. Security and operations

`[PROPOSED]` Minimum production hardening:

1. Qdrant bound to loopback/private; no public port.
2. API key required; admin for worker, read-only/collection-scoped for query consumers; `alt_api_key` for rotation.
3. TLS if not loopback.
4. No browser/direct client access; server-side only.
5. Non-root service account; read-only root filesystem where containerized.
6. No outbound network from a single-node Qdrant except backups.
7. Audit logging enabled; `/metrics` + `/healthz` monitored.
8. Strict mode (reject unindexed-field filters) where practical.
9. Snapshot encryption and off-host storage.
10. Secrets never in logs, payloads, task results, or audit metadata.
11. Payload indexes created **before** ingest; tenant index on `workspaceId`.
12. Capacity headroom (≥20%); local SSD; never NFS/object storage for live data.

Observability events (safe identifiers only): generation started/completed/failed/superseded, batch started/completed, sync retry, reconciliation summary. No text, vectors, or credentials.

---

## 19. D-27 retirement proposal

`[FACT]` D-27 proposed "Vector store = PostgreSQL/pgvector, exact filtered scan first." It was **never approved and never implemented**, and is already **`SUPERSEDED IN DIRECTION`** by D-37. ADR-010's pgvector store clause is historical.

`[PROPOSED]` Formal status transition in D-38:

- **D-27 → `SUPERSEDED` by D-38** (replaced by D-37 direction + this document).
- **Superseded clauses:** (a) vector store = PostgreSQL/pgvector; (b) exact filtered scan as the primary dense strategy; (c) any implication that Qdrant is optional.
- **Retained principles (still approved under D-10b/ADR-024):** per-Workspace embedding persistence; filter-before-similarity; model/dimension/configuration compatibility; independent dense and lexical candidate generation; RRF fusion; lexical fallback.
- **ADR-010/ADR-024:** mark only the pgvector **store-choice clause** superseded; retain tenant-scoping/persistence/RRF/fallback principles as historical input.
- **No deletion/rewrite of history:** add an explicit status note and a "Superseded by" link; preserve the original text.

---

## 20. T3-5 / T3-5a phase boundary

### 20.1 Responsibilities

| Phase | Owns | Does not own |
|---|---|---|
| **T3-5** Embedding Infrastructure | Additive `EmbeddingGeneration`/`Embedding` metadata; model contract fields; `configFingerprint`/`inputFingerprint`; deterministic point id; generation lifecycle/state; work rows + `embedding.sync` task; provider invocation/validation; mock/no-op sink; observability; tests | Qdrant client, collections, indexes, delivery, reconciliation, snapshots |
| **T3-5a** Qdrant Integration | Qdrant client; collection/index/tenant-index creation; dispatcher/consumer; upsert/delete; alias/cutover; reconciliation; snapshot/restore ops; live verification | Canonical metadata ownership, generation semantics, model selection |

### 20.2 Sequencing and dependency graph

```
D-38 approval ──┬──► T3-5 (metadata + work rows + provider, mock sink)
                │        │
                │        ▼
                │   T3-5a (Qdrant delivery + reconciliation)
                │        │
                │        ▼
                │   T3-7 (hybrid retrieval)
                │
Model contract ─┘ (needed for collection/vector instantiation)
Isolation decision ┘ (needed for collection topology)
```

`[PROPOSED]` T3-5 may start after D-38 approval and the model/isolation decisions, because its Qdrant surface is a mock sink. T3-5a follows T3-5 (or runs in parallel once the identity/payload contracts are frozen). **Shared contracts in this document must be frozen before T3-5 begins.**

---

## 21. Decision approval matrix

| ID | Decision | Recommended | Alternatives | Consequences | Approval |
|---|---|---|---|---|---|
| D38-01 | Concrete V1 model contract (provider/model/revision/dims/metric/normalization) | **PENDING** (candidate bge-m3 1024-d Cosine) | any OpenAI-compatible model | Collection/vector values; capacity | **USER — BLOCKING** |
| D38-02 | Model inference location | Separate service; public HTTPS or allowlisted self-hosted | same host; public API | SSRF policy; ops | **USER** |
| D38-03 | Deployment topology | Native single-node V1 | separate host; container; cloud | Ops/security | **USER** |
| D38-04 | Collection topology | Per compatibility fingerprint | per Workspace; per WS+generation; named vectors | Isolation/ops | **USER** |
| D38-05 | Workspace isolation | Logical (payload + tenant index) | physical per-Workspace | Contractual isolation | **USER** |
| D38-06 | PostgreSQL metadata | Generation + embedding records; no vectors | minimal single table | Rebuild/audit | **USER** |
| D38-07 | Embedding uniqueness | `(workspace, generation, chunk)` + generation `(workspace, chunkSet, fingerprint)` | chunk+model only; include input fingerprint | Correctness | **USER** |
| D38-08 | Point ID | Deterministic UUIDv5 tuple | PG id; random UUID | Idempotency/retries | **USER** |
| D38-09 | Payload schema | IDs + compat only; no text | include text | Dual-source risk | **USER** |
| D38-10 | Current-generation semantics | Derived from `activeChunkSetId` + active config + `UPSERTED` | new activation pointer; latest-created | Correctness/scope | **USER** |
| D38-11 | Supersession/retention | Retain until replacement READY; 7-day window | delete immediately; retain forever | Storage/rollback | **USER** |
| D38-12 | Synchronization | Work-row outbox + BackgroundTask | dual write; outbox table; task-only | Consistency | **USER** |
| D38-13 | Reconciliation | Periodic idempotent job | manual only | Drift detection | **USER** |
| D38-14 | Backup/recovery | PG authoritative; snapshots + rebuild | snapshots only | DR | **USER** |
| D38-15 | D-27 retirement | `SUPERSEDED` by D-38; retain principles | retain as-is | Register clarity | **USER** |
| D38-16 | T3-5/T3-5a boundary | T3-5 metadata/work rows; T3-5a Qdrant | merge phases | Sequencing | **USER** |
| D38-17 | Security hardening | Loopback + API key + TLS if remote + no browser | public with key | Security | **USER** |
| D38-18 | Payload/config versioning | `schemaVersion` + `configFingerprint` | none | Evolution | **USER** |

**Independently finalizable (not model-dependent):** D38-03/05/07/08/09/10/11/12/13/14/15/16/17/18.
**Blocked on the model decision:** D38-01/02, and the concrete values inside D38-04/06.

---

## 22. Unresolved questions

1. **V1 embedding model contract** (provider/model/revision/dimensions/metric/normalization) and its license.
2. **Model serving location** and the embedding-hop SSRF/allowlist policy for self-hosted inference.
3. **Isolation requirement:** is logical isolation acceptable, or is physical per-Workspace isolation mandated?
4. **Deployment target:** native systemd or the production Compose stack.
5. **Superseded-embedding retention window** and D-26 alignment.
6. **Point-ID namespace** constant and UUIDv5 policy ownership.
7. **Snapshot target/encryption** and retention.
8. **Scale target:** expected workspaces/documents/chunks/concurrency.
9. **Operational ownership** (engineering vs ops) and on-call.
10. **Lexical location:** keep PostgreSQL `tsvector` (recommended) vs Qdrant sparse vectors.
11. **Whether to add `activeEmbeddingGenerationId`** later (currently deferred in favor of derived currentness).

---

## 23. Recommended next steps

1. **User approves D38-01/02** (model contract + inference location) and **D38-03/05** (deployment + isolation).
2. **Finalize D-38** by recording approvals in `P0-product-decisions.md`, `QDRANT_ALIGNMENT.md`, and `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` (status change, not silent edit); update D-27 to `SUPERSEDED`.
3. **Freeze the contracts** in §10–§16 as the T3-5/T3-5a interface.
4. **Authorize T3-5** (additive metadata + work rows + provider + mock sink), then **T3-5a** (Qdrant delivery/reconciliation).
5. **Pilot Qdrant v1.20.3** in a non-production environment: native install, loopback, API key, tenant index, 100k/1M ingest/search/snapshot/restore benchmarks.
6. **Run a restore/rebuild drill** proving reconstruction from PostgreSQL.
7. Do not begin implementation under this mission.

---

## 24. Readiness verdict

**`CONDITIONALLY READY FOR USER APPROVAL`.**

- The architecture proposal is complete, internally consistent, and covers every D-38 domain with concrete contracts and alternatives.
- It is **not** blocked by missing evidence; T3-1a supplied the infrastructure facts and Qdrant capabilities are verified against official v1.20.3 documentation.
- It **is** conditional on two user decisions: the concrete V1 model contract (D38-01/02) and the isolation/deployment ratification (D38-03/05). The model-dependent **values** are explicitly marked `PENDING`/`BLOCKED`, while the model-independent contracts are ready.
- D-38 remains **`DECISION REQUIRED`**; this document does not approve it, does not modify D-27, and does not authorize T3-5/T3-5a.

If the user requires a frozen model before any approval, treat the model-dependent values as `BLOCKED — D-36 MODEL DECISION REQUIRED`; the remainder of the proposal is unaffected.

---

## 25. Final Git status

- Branch `feat/t3-3-chunk-persistence`; HEAD `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`; upstream `origin/feat/t3-3-chunk-persistence`; divergence `0 0`.
- Staged: none. No commit, push, merge, reset, clean, stash, or branch switch.
- This mission created exactly one file: `docs/architecture/D-38-QDRANT-EMBEDDING-ARCHITECTURE-DECISION-PROPOSAL.md`.
- No source, test, schema, migration, or existing documentation was modified; D-38 status and D-27 are unchanged.
- `docs/product/` remains untouched (4 files).
- Pre-existing T3-4a, T3-5 readiness, and T3-1a pre-flight artifacts are preserved.
- No Persian text was introduced.

**Stop.** D-38 is not approved; T3-5 and T3-5a are not started. Await explicit user review and approval.
