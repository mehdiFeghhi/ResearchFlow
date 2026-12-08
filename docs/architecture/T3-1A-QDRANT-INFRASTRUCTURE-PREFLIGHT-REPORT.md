# T3-1a — Qdrant Infrastructure Pre-flight Report

**Status:** `PRE-FLIGHT COMPLETE — CONDITIONALLY READY FOR D-38 FINALIZATION`
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Mission type:** Audit and research only. No Qdrant installation, no schema/code/worker/deployment change, no D-38 finalization.
**Related decisions:** D-10b (approved), D-37 (approved direction), **D-38 (`DECISION REQUIRED`)**, D-27 (superseded in direction), D-22, D-25, D-26, D-32, D-36 (representation selection proposed).

> This report is the only artifact created. It does not modify any source, test, schema, migration, or existing documentation, and it does not approve D-38. External capability claims cite official Qdrant documentation and the current release notes (listed in §7.6). Environment facts were observed read-only on the host.

---

## 1. Executive summary

T3-1a was executed as a read-only infrastructure and architecture pre-flight. The repository architecture is internally consistent: **PostgreSQL is canonical, Qdrant is a derived/rebuildable dense index, embeddings are Workspace-scoped, and lexical retrieval remains in PostgreSQL** (`searchVector`). The gate blocking T3-5 is not missing knowledge about Qdrant; it is the **unratified D-38 decision** plus the absence of a definitive V1 embedding model/dimension choice.

Key findings:

1. **Environment is capable of a native single-node Qdrant** for the expected 1–5-member, self-hosted deployment: x86_64, 12 threads, 30 GiB RAM (20 GiB available), ext4 on NVMe. Qdrant requires a POSIX block-level filesystem (ext4 is acceptable; NFS/S3 is not).
2. **Disk placement is the main local constraint.** `/home` has only **6.1 GB free (95% used)**; `/` has **28 GB free**. At 1,000,000 chunks × 1024-d float32 the theoretical disk need is ≈6.3 GB, which would nearly exhaust `/home`. Qdrant storage must therefore live on `/` (e.g. `/var/lib/qdrant`) or a dedicated volume, not `/home`.
3. **Qdrant is not installed and not running** (no binary, no service, no process, nothing on 6333/6334/6335). Docker is **not installed** on this host (`docker` absent, service inactive); Podman absent. The production `docker-compose.prod.yml` exists but was not touched.
4. **Current stable Qdrant is v1.20.3** (released 2026-12-01). The capabilities D-38 needs are all present: collections, named vectors, per-vector size/metric/datatype, payload indexes, tenant indexes (`is_tenant`), payload filtering, 64-bit/UUID point IDs, idempotent upsert (`insert_only`/`update_only`), collection aliases, per-collection and full-storage snapshots (S3/GCS/Azure targets), API-key auth (admin/read-only/granular JWT), TLS, network bind, audit logging, replication and sharding.
5. **Recommended topology:** native single-node, loopback-bound, API-key-protected, with **one collection per embedding model/vector configuration** and **Workspace payload partitioning with a tenant index**; Workspace identity also enforced by application authorization before any Qdrant call.
6. **Recommended synchronization:** canonical PostgreSQL commit + **transactional outbox**, delivered asynchronously by the existing `BackgroundTask` worker (hybrid Outbox + BackgroundTask), with idempotent upserts keyed by a deterministic point ID and an explicit reconciliation/rebuild path. Consistency is **eventual, explicitly versioned**; retrieval must degrade to lexical while indexing is incomplete.
7. **Recommended generation semantics:** currentness follows `DocumentVersion.activeChunkSetId` (the mission's `Document.activeChunkSetId` is imprecise — the field is on `DocumentVersion`). New ChunkSet → new embedding generation; old vectors are retained for retention history but excluded from retrieval by the active-set filter and removed later by policy.

The **verdict is CONDITIONALLY READY**, not READY, because two inputs are decisions rather than evidence: (a) the V1 embedding model identity/dimension/metric and model-revision availability, and (b) whether payload-filtered logical isolation is acceptable or per-Workspace physical collection isolation is required. Neither is missing infrastructure evidence; both must be ratified as part of D-38.

---

## 2. Repository baseline

| Item | Observed |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Divergence (`left/right`) | `0 0` |
| Staged files | none |
| Tracked modifications | 24 (pre-existing T3-4a work) |
| Working-tree entries | 56 (55 baseline + T3-5 readiness report) |
| `docs/product/` | 4 files, untouched |
| Untracked `__pycache__` | 8 `.pyc` (pre-existing T3-4a P3) |
| Migrations | 64 applied files; latest `20261208150000_t3_4a_run_engine_discovery` |

Preserved work includes the T3-4a implementation and audit artifacts and the `T3-5-EMBEDDING-INFRASTRUCTURE-READINESS-REPORT.md`. No reset/clean/stash/branch switch was performed.

---

## 3. Existing architecture and decisions

### 3.1 Canonical pipeline (implemented)

`ExtractionRun → ExtractedPage → ExtractionBlock → ChunkSet → DocumentChunk → activateGeneration`

- `DocumentVersion.activeChunkSetId` and `DocumentVersion.activeExtractionRunId` are explicit pointers (`packages/db/prisma/schema.prisma:1032`, `:1045`).
- `activateGeneration` flips both pointers in one transaction (`packages/db/src/generation.ts:119`).
- `ChunkSet` status is `BUILDING | READY | FAILED`; `DocumentChunk` text/offsets are immutable; `searchVector` is a GIN-indexed `tsvector` reserved for T3-7 (`schema.prisma:1228`, `:1268`).
- No empty chunks are produced (`packages/core/src/chunking.ts` guards empty token windows).

### 3.2 Existing embedding layer (P1-T06, implemented)

- `EmbeddingConfig` is **one row per Workspace** (`schema.prisma:2072`): provider (`openai-compatible`), baseUrl, model, dimensions, encrypted key envelope + destination binding, batchSize, timeout.
- The adapter (`apps/web/lib/embedding/*`) validates external vectors (exact count, unique/in-range indices, finite values, exact configured dimensions) and **discards** them; the task handler is paper-scoped and returns metadata only.
- No `Embedding` metadata model exists yet (strict search for `^model Embedding {` returns nothing; only `EmbeddingConfig`).
- No outbox table exists.
- `BackgroundTask` has `@@unique([workspaceId, idempotencyKey])`, optimistic claim via `claimTask` (`apps/web/lib/background/store.ts:118`) and execution-time Workspace/membership revalidation (`apps/web/lib/background/workspace-guard.ts`).

### 3.3 Decision status (verbatim, verified)

| Record | Status | Source |
|---|---|---|
| D-10b (embedding persistence, Option C) | **APPROVED** (2026-11-30) | `P0-product-decisions.md` §0D.3 |
| D-37 (Qdrant direction) | **APPROVED ARCHITECTURAL DIRECTION** | `QDRANT_ALIGNMENT.md:5` |
| D-27 (pgvector) | **SUPERSEDED IN DIRECTION**; retirement part of D-38 | `QDRANT_ALIGNMENT.md` §2 |
| **D-38** (Qdrant infra) | **`DECISION REQUIRED`** | `P0-product-decisions.md:236` |
| T3-5 | Depends on **finalized D-38 + Qdrant readiness** | `PHASE-3-ARCHITECTURE-DECISION-REPORT.md:778` |
| T3-1a (this task) | Pre-flight; no collections/indexes created | roadmap §T3-1a |

---

## 4. D-38 dependency analysis

D-38 is an **engineering + ops** decision, not a Product Owner policy decision, and it explicitly covers exactly the fields T3-5 needs:

1. Deployment topology.
2. Collection topology.
3. Named-vector vs separate-collection strategy.
4. **Payload schema and mandatory filter fields** (`workspaceId`, document/version IDs, chunk IDs, model, dimensions, `configFingerprint`).
5. **Indexing/re-indexing lifecycle, rebuild-from-PostgreSQL, model migration.**
6. Backup/recovery.
7. **PostgreSQL/Qdrant synchronization, failure/degradation, reconciliation.**
8. Migration/ops and formal retirement of D-27/ADR-010 store clause.

T3-5 cannot define its `Embedding` metadata, uniqueness key, supersession semantics, or write path without items 4, 5 and 7. This pre-flight supplies the evidence and recommendations for those items (§7–§16) but does not decide them.

---

## 5. Environment inventory (read-only)

| Resource | Observed | Implication |
|---|---|---|
| OS | Pop!_OS 22.04 LTS; kernel 6.17.9; x86_64 | Supported (64-bit) |
| CPU | Intel Core 5 210H; 8 cores / 12 threads | Adequate for 1–5 member scale; below large-cluster indexing needs |
| RAM | 30 GiB total, 20 GiB available, 23 GiB swap (8 GiB disk + 16 GiB zram) | Comfortable for ≤1M × 1024-d points |
| Root FS | `/` 79 GB, 28 GB free, ext4 on NVMe | Preferred Qdrant data location |
| Home FS | `/home` 114 GB, **6.1 GB free (95%)**, ext4 | **Not** suitable for growth beyond ~100k chunks |
| Network | `wlp56s0` 192.168.0.188/24; `wg0` 10.0.0.5; `enp55s0` down | Loopback-only or private bind recommended |
| Listening ports | 5432 (Postgres), 6379 (Redis), 27017 (Mongo), 11434 (Ollama), 80, 1716, 631; **no 6333/6334/6335** | Qdrant absent |
| PostgreSQL | 16.14 (Homebrew), accepting on 127.0.0.1:5432 | Canonical DB present |
| Node / pnpm / npm | v24.13.0 / 12.21.0 / 11.6.2 | Worker runtime present |
| Docker / Podman | **docker not installed** (service inactive); podman absent | Native binary is the practical local option |
| MinIO | no `minio`/`mc` binary, no 9000/9001 listener | S3 backend not running locally |
| GPU | NVIDIA RTX 4050 Laptop 6 GiB + Intel iGPU | Irrelevant to Qdrant (CPU vector search); useful only for embedding/OCR models elsewhere |

**Verified:** no Qdrant binary (`command -v qdrant` empty), no process (`pgrep` empty), no `qdrant.service`, no `/opt/qdrant`, `/var/lib/qdrant`, `/etc/qdrant`. Filesystems are POSIX ext4 (acceptable); network filesystems (NFS) would be rejected by Qdrant.

**Not verified (by instruction):** live Qdrant startup, live indexing/search latency, container deployment, MinIO interaction. These are deferred, not defects.

---

## 6. Qdrant deployment topology comparison

| Criterion | A — Native single-node (same host) | B — Separate host/VM | C — Containerized | D — Qdrant Cloud |
|---|---|---|---|---|
| Install/ops | Download Rust binary, systemd unit; simple | OS + Qdrant + network + TLS; more ops | Image + volume + limits; reproducible | Managed; least ops |
| Resource overhead | Lowest (no container layer) | Separate capacity; isolation | Container + orchestrator overhead | External |
| Persistence | Local ext4 volume | Local/attached SSD | Named volume | Provider-managed |
| Backup/restore | snapshots + file copy | snapshots + off-host copy | snapshots in volume/S3 | provider backups |
| Upgrade | stop, replace binary, restart | rolling/cordon | image tag + recreate | provider-managed |
| Network exposure | bind 127.0.0.1 | private LAN + TLS | internal network + published loopback | public endpoint + TLS |
| Auth/TLS | API key; TLS optional on loopback | API key + TLS required | API key + TLS | built-in |
| Complexity | Low | Medium | Medium | Low (but external) |
| Fit: 1–5 member self-hosted | **Best** | Good | Good for prod packaging | Poor (self-hosting goal) |
| Data residency | On-prem | On-prem | On-prem | Provider region — risk |
| Vendor dependency | None | None | None | High |

**Recommendation:**

- **Initial self-hosted deployment:** **Option A (native single-node)**, bound to `127.0.0.1`, API key enabled, data on `/var/lib/qdrant` (root FS), snapshots on `/` or an external backup target. This matches the current host (no Docker) and the 1–5-member scope. If the production target is the existing Compose stack, the equivalent is **Option C** with Qdrant added to `docker-compose.prod.yml` — but that is a deployment change for a later task, not this pre-flight.
- **Future multi-Workspace:** keep a single logical collection with payload partitioning; when Workspace count/size grows, move to **Option B** (separate host) or 3-node self-hosted cluster with replication factor ≥ 2.
- **Larger scale:** 3+ node cluster, 12 shards, RF ≥ 2, load balancer, quantization; or Qdrant Private Cloud (Kubernetes operator) if managed operations are acceptable.
- **Qdrant Cloud:** **not recommended** for the initial deployment because it conflicts with the self-hosted/on-prem product direction and raises data-residency questions for private document vectors. It may be reconsidered only with explicit approval.

---

## 7. Qdrant version and capability assessment

### 7.1 Version

**Current stable: v1.20.3**, released 2026-12-01 (`github.com/qdrant/qdrant/releases`). The v1.20 line added BM25 scoring on full-text indexes, TurboQuant datatypes, per-element payload indexes, audit-log output control, collection `created_at`, internal-auth enforcement by default (v1.20.0), and GCS/Azure snapshot storage.

### 7.2 Capability matrix (verified against official docs)

| Capability | Supported | Notes / source |
|---|---|---|
| Collection model | Yes | Named set of points; same dimensionality + metric per vector; named vectors allow multiple spaces (`/documentation/manage-data/collections/`) |
| Named vectors | Yes (v0.10.0+) | Add/remove named vectors on existing collections (v1.18.0+) for model migration |
| Vector size/distance | Yes | Dot, Cosine, Euclid, Manhattan; Cosine normalized on upload |
| Vector datatypes | Yes | float32, float16, uint8, turbo4/8/16 |
| Payload indexes | Yes | keyword, integer, float, bool, geo, datetime, text, uuid; tenant/principal/per-element options |
| Filtering | Yes | `must`/`should`/`must_not`, match/range/geo/full-text; strict mode can reject unindexed filters |
| Tenant index | Yes (v1.11.0+) | `keyword`/`uuid` with `is_tenant: true` co-locates tenant data |
| Point IDs | Yes | 64-bit unsigned integer or UUID |
| Upsert semantics | Yes | Idempotent by ID; `update_mode` `upsert`/`insert_only`/`update_only` (v1.17.0+) |
| Delete semantics | Yes | Delete points/vectors; asynchronous (WAL first) |
| Collection aliases | Yes | Alias swap enables blue-green collection migration |
| Snapshots | Yes | Per-collection tar; full-storage single-node; restore same/next minor version; S3/GCS/Azure targets (v1.10/1.20) |
| API authentication | Yes | Admin key, read-only key, granular JWT RBAC (`jwt_rbac`) |
| TLS | Yes | REST + gRPC; cert refresh |
| Replication/sharding | Yes | Distributed mode, RAFT, shard_number, replication_factor, custom sharding, tiered multitenancy |
| Audit logging | Yes (v1.17.0+) | JSON audit log; queryable `/audit/logs` |
| Monitoring | Yes | `/metrics`, `/healthz`, telemetry |

### 7.3 Important operational facts

- **Self-hosted OSS Qdrant is insecure by default**: all interfaces, no auth. API key + network bind + TLS are mandatory hardening steps.
- **Qdrant always stores vectors on disk**; memory tiers (`pinned`/`cached`/`cold`) control RAM residency.
- **Payload indexes must be created before ingest** to get filter-aware HNSW links; creating later requires rebuilding HNSW.
- **Snapshot restore compatibility** is same minor or next minor version (e.g. 1.18.x → 1.18.x/1.19.x); plan upgrades accordingly.
- **Full-storage snapshots are single-node only**; collection-level snapshots are the portable unit.
- **No NFS/object-storage-backed live storage**; local block-level SSD/NVMe required.

### 7.4 Current official sources

- Release notes: `https://github.com/qdrant/qdrant/releases` (v1.20.3, 2026-12-01)
- Collections / named vectors / distance: `https://qdrant.tech/documentation/manage-data/collections/`
- Points / IDs / idempotent upsert: `https://qdrant.tech/documentation/manage-data/points/`
- Indexing / payload / tenant index: `https://qdrant.tech/documentation/manage-data/indexing/`
- Multitenancy: `https://qdrant.tech/documentation/manage-data/multitenancy/`
- Capacity planning: `https://qdrant.tech/documentation/capacity-planning/`
- Snapshots: `https://qdrant.tech/documentation/snapshots/`
- Security: `https://qdrant.tech/documentation/security/`
- Installation: `https://qdrant.tech/documentation/installation/`
- Distributed deployment: `https://qdrant.tech/documentation/scaling/distributed_deployment/`
- Production checklist: `https://qdrant.tech/documentation/production-checklist/`

---

## 8. Collection topology comparison

| Criterion | A — Per model/vector config | B — Per Workspace | C — Per Workspace + model generation | D — Shared + named vectors |
|---|---|---|---|---|
| Tenant isolation | Logical (payload + tenant index) | Physical per Workspace | Strongest physical | Logical |
| Collection proliferation | Low (one per model space) | W | W × G | Very low |
| Payload filtering | Mandatory `workspaceId` filter | Not needed for tenant, needed for version | Shard/collection scoping | Mandatory |
| Model migration | New collection + alias swap | W new collections | Natural (new generation) | Add named vector (v1.18+) then re-embed |
| Re-embedding | Per model space | Per Workspace × model | Per generation | Per vector name |
| Re-index/rebuild | Simple (one collection) | Many collections | Many collections | One collection, vector-scoped |
| Backup/restore | Simple | Many snapshots | Many snapshots | Simple |
| Ops complexity | Low | High | High | Medium |
| Search behavior | Payload-filtered | Isolated | Isolated | Must select vector name |
| Memory/disk overhead | Lowest | Per-collection overhead | Highest | Low |
| Multi-Workspace scale | Good with tenant index | Poor (collection overhead) | Poor | Good |
| Failure recovery | One unit | Per Workspace | Per Workspace | One unit |
| PG canonical fit | Strong | Strong | Strong | Strong |

**Recommendation: Topology A** — one collection per **embedding model / compatible vector configuration** (provider + model + modelRevision + dimensions + distance + configFingerprint), with:

- mandatory `workspaceId` keyword payload field and `is_tenant: true` tenant index;
- mandatory filters on `workspaceId`, `documentVersionId`/active chunk set, `model`, `dimensions`, `configFingerprint`;
- collection aliases for blue-green model migration (`researchflow_chunks_current` → versioned collection).

Rationale: official guidance recommends a single collection with payload partitioning for many small tenants and separate collections only for a limited number of tenants needing strict isolation. ResearchFlow's expected workspaces are few and small, so Topology A minimizes overhead and operational burden while preserving logical isolation. If a specific Workspace later requires physical isolation (contract/regulatory), promote it to a dedicated collection or shard (tiered model) without changing the global design.

**Topology B** is defensible only if strict per-Workspace physical isolation is a hard requirement; it multiplies collections by Workspace and by model, increasing backup/ops cost. **Topology C** is the strongest isolation but the highest overhead. **Topology D** (named vectors) is useful for hybrid dense+sparse within one model space, not for keeping incompatible model generations merged; it also complicates queries (vector-name selection) and does not remove the need for compatibility filters.

---

## 9. Workspace isolation and security

**Principle:** Qdrant must never become an authorization source. Application authorization happens in PostgreSQL/Node **before** any Qdrant call; Qdrant filters are defense-in-depth, not the security boundary.

Required point payload (minimum):

| Field | Type | Purpose |
|---|---|---|
| `workspaceId` | keyword (`is_tenant: true`) | Tenant partition/filter |
| `documentId` | keyword | Document scope |
| `documentVersionId` | keyword | Version scope |
| `chunkSetId` | keyword | Generation scope |
| `documentChunkId` | keyword/uuid | Canonical chunk identity |
| `embeddingGenerationId` | keyword | Sync/supersession |
| `model` | keyword | Compatibility filter |
| `modelRevision` | keyword | Reproducibility |
| `dimensions` | integer | Compatibility filter |
| `configFingerprint` | keyword | Compatibility filter |
| `representationType` | keyword | D-36 representation selection |
| `indexedAt` / `status` | datetime/keyword | Sync observability |

Security requirements:

1. **Workspace identity in every point** and a tenant index; every query must include a `workspaceId` condition.
2. **Collection separation is not required** for isolation if payload filtering + tenant index + app authorization are enforced; use dedicated collections only for explicit strict-isolation tenants.
3. **Fail closed**: the server-side Qdrant client wrapper must refuse to build a query without `workspaceId` (and without the active generation/model filters). Tests must assert this.
4. **Authorize first**: resolve Workspace membership and active `DocumentVersion` in PostgreSQL, then pass only authorized IDs to Qdrant.
5. **No direct browser access**: Qdrant binds to loopback/private interface; only the Node server/worker may reach it. Credentials remain server-side.
6. **Credentials**: admin key for the indexing worker; a read-only key (or collection-scoped JWT) for any query-only process. TLS when not loopback.
7. **Defense in depth**: network isolation + API key + app authorization + mandatory filters + strict mode (reject unindexed-field filters) + audit logs.
8. **Consequences of defects**: missing payload field → point invisible or mis-scoped; malformed/stale IDs → orphaned vectors excluded by active filters; missing filter → cross-Workspace leakage, which is why the wrapper must fail closed and tests must cover it. **Payload filters alone are not tenant security.**

Note: the mission mentions `Document.activeChunkSetId`; the canonical field is **`DocumentVersion.activeChunkSetId`** (`schema.prisma:1045`). `Document.currentVersionId` selects the version. The recommendation uses the actual schema.

---

## 10. PostgreSQL/Qdrant responsibility boundary

| Data | Canonical store | Derived (Qdrant) |
|---|---|---|
| Workspace ownership, membership | PostgreSQL | — |
| `Document`, `DocumentVersion`, pointers | PostgreSQL | — |
| `ExtractionRun`/`ExtractedPage`/`ExtractionBlock` | PostgreSQL | — |
| `ChunkSet`, `DocumentChunk`, `searchVector` | PostgreSQL | — |
| `Embedding` metadata (workspace, chunk, model, revision, dimensions, fingerprint, generation, sync state) | **PostgreSQL** | — |
| Sync/outbox state, re-index state | **PostgreSQL** | — |
| Point ID, vector values, searchable payload | — | **Qdrant** |
| Vector/HNSW index, collection config | — | **Qdrant** |

**Overlap risk:** if chunk text is copied into Qdrant payload and also kept in PostgreSQL, the text can diverge. Recommendation: Qdrant payload stores **IDs + filter/compatibility metadata only** (optionally a short display title, never authoritative text). Canonical text stays in `DocumentChunk.text`. Point ID is derived deterministically from the canonical embedding identity (e.g. UUIDv5/hash of `workspaceId + embeddingId + fingerprint`) so retries upsert the same point.

No Qdrant-only information may be required to serve a citation; citations resolve from PostgreSQL.

---

## 11. Synchronization strategy

PostgreSQL and Qdrant cannot share a transaction. Evaluating the four strategies:

| Strategy | Crash between PG commit and Qdrant write | Qdrant outage | Worker crash | Duplicate/out-of-order | Assessment |
|---|---|---|---|---|---|
| A — Synchronous dual write | Orphaned/missing vector; request fails mid-way | Request fails | Client retries | Hard to make idempotent | **Reject** |
| B — Transactional outbox | Outbox row persists; retried | Retried later | Resumed | At-least-once; idempotent upsert | Good |
| C — BackgroundTask only | Task may be enqueued before/after commit; no per-change event | Task retries | Retried | Task-level dedupe only | Weak ordering |
| D — Outbox + BackgroundTask | Canonical + outbox atomic; delivery retried | Task retries | Retried | Per-event idempotent + task dedupe | **Recommended** |

**Recommendation: Strategy D.** In the same PostgreSQL transaction that commits the canonical change (new `ChunkSet`, new embedding metadata, supersession), write an outbox event. The existing `BackgroundTask` worker (or a dedicated dispatcher) delivers events to Qdrant with idempotent upserts (`update_mode: insert_only` where appropriate) and per-event retry. A reconciliation job compares canonical counts/IDs with Qdrant `count`/scroll and repairs gaps.

**Consistency model:** **eventual, explicitly versioned.** A vector is "current" only if it belongs to the active `DocumentVersion.activeChunkSetId` and its `embeddingGenerationId` matches the current generation. While indexing is incomplete:

- retrieval must treat missing/stale vectors as absent and **fall back to lexical** (`searchVector`, T3-7);
- the API may report "indexing in progress" for a document;
- no user-visible result may cite a non-current generation.

Canonical commit always precedes derived indexing. A full rebuild must always be possible from PostgreSQL + stored embedding metadata + re-embedding from `DocumentChunk.text`.

---

## 12. Generation and re-indexing semantics

| Event | Canonical action | Derived action | Retrieval behavior |
|---|---|---|---|
| Extraction/chunk success | New `ChunkSet` `READY`; `activateGeneration` flips `activeChunkSetId` | Enqueue embedding/index events for the new set | New set becomes current only after activation |
| New ChunkSet replaces old | Old set retained (D-26 history); pointer moves | Index new set; old points remain but are filtered out | Active-set filter excludes old |
| Model/config change | Persist new `Embedding` metadata + fingerprint; new generation | New collection/named vector + alias cutover; re-embed | Only current fingerprint/model queried; never mixed |
| Re-index failure | New generation stays non-current; old remains current | No promotion; retry | Old vectors remain usable; lexical fallback |
| Rollback | Flip pointer back; or alias swap | Restore old collection/alias | Old generation current again |
| Deletion | Canonical delete + outbox tombstone | Delete points/shard | No results |

Proposed explicitness:

- **Uniqueness:** one logical embedding per `(workspaceId, documentChunkId, provider, model, modelRevision, dimensions, configFingerprint, embeddingGenerationId)`.
- **Currentness:** `embeddingGenerationId` is current iff it is the generation associated with `DocumentVersion.activeChunkSetId` and the current embedding model config.
- **Supersession:** old generations are marked superseded, retained for a retained window, then deleted by policy. Never update a current row in place to a different model space.
- **No mixing:** retrieval filters on model/dimensions/fingerprint **before** similarity.

This must be ratified in D-38 with T3-5; it does not change T3-4a's atomic activation.

---

## 13. Capacity estimates (theoretical)

Formulas (Qdrant capacity-planning docs), where `base = points × replication_factor`:

```
dense_size   = base × dimensions × bytes_per_dim      (float32 = 4)
hnsw_size    = base × m × 2 × 4 × 1.2                  (m = 16 default)
id_tracker   = base × 52 bytes
payload_disk = base × avg_payload_bytes × 1.5          (cold default)
payload_idx  ≈ indexed_payload_bytes × 2               (pinned by default)
RAM  ≈ dense(cached) + hnsw(cached) + id_tracker + payload indexes
Disk = dense + hnsw + id_tracker + payload + payload indexes
Add ~20% headroom for WAL/snapshots/optimizer.
```

Assumptions: float32, 1024 dimensions (representative of `bge-m3`), `m=16`, RF=1, average payload 500 B, payload indexes ≈200 B/point, payload cold, vectors/HNSW cached.

| Points | Dense | HNSW | ID tracker | Payload disk | Payload idx | RAM (×1.2) | Disk (×1.2) |
|---|---|---|---|---|---|---|---|
| 10,000 | 40.96 MB | 1.54 MB | 0.52 MB | 7.5 MB | 2.0 MB | ≈54 MB | ≈63 MB |
| 100,000 | 409.6 MB | 15.4 MB | 5.2 MB | 75 MB | 20 MB | ≈540 MB | ≈630 MB |
| 1,000,000 | 4.10 GB | 0.15 GB | 0.05 GB | 0.75 GB | 0.20 GB | ≈5.4 GB | ≈6.3 GB |

Dimension sensitivity at 1,000,000 points (dense only, float32):

| Dimensions | Dense size |
|---|---|
| 384 | 1.54 GB |
| 768 | 3.07 GB |
| 1024 | 4.10 GB |
| 1536 | 6.14 GB |
| 3072 | 12.29 GB |

Observations:

- At the expected 1–5-member scale (≤100k chunks), Qdrant needs **<1 GB** and fits comfortably in 20 GiB available RAM.
- At 1,000,000 chunks × 1024-d, disk ≈6.3 GB — this **exceeds `/home` free space (6.1 GB)** and must go on `/` (28 GB free) or a dedicated volume.
- A single node is far below Qdrant's ~100M-vector ceiling; replication factor 2 doubles base size.
- These are theoretical. **Benchmarks required before production:** ingest throughput, filtered-search p95 at 100k/1M, recall vs exact, snapshot/restore time, quantization recall impact.

---

## 14. Backup and disaster recovery

- **Qdrant:** per-collection snapshots (tar) are the portable unit; restore supports the same or next minor version. Full-storage snapshots are single-node only. Snapshots can target local disk or S3/GCS/Azure (v1.20.0). Schedule daily snapshots; retain e.g. 7 daily + 4 weekly; encrypt at rest.
- **PostgreSQL:** logical dump (`pg_dump -Fc`) or physical backup; this is the authoritative backup.
- **Consistency:** back up PostgreSQL and Qdrant independently; canonical DB is the source of truth. If they disagree, rebuild Qdrant.
- **Restore order:** restore PostgreSQL first, then either restore a matching Qdrant snapshot or (preferred) **rebuild Qdrant from PostgreSQL**.
- **Full loss of Qdrant:** **Yes, reconstructable in principle** — provided PostgreSQL retains `DocumentChunk.text`, the embedding model identity/revision/dimensions/fingerprint, and provider access. Re-embed all active chunks for the current generation and re-index. If the model revision is unavailable or the provider changed, vectors are **not bit-reproducible**; store `model`/`modelRevision`/`dimensions`/`fingerprint` and document this limitation.
- **Encryption:** TLS in transit; disk/S3 encryption at rest; secrets via environment/secret store, never in logs.
- **Verified:** Qdrant snapshot semantics and S3/GCS/Azure targets (official docs). **Not verified:** actual restore on this host (no Qdrant installed).

---

## 15. Operational readiness

Before Qdrant is used in any environment:

1. Pin the version (`1.20.x`, currently `1.20.3`); plan snapshot-compatible upgrades.
2. Bind to `127.0.0.1` (or private IP); never expose 6333/6334/6335 publicly.
3. Set an admin API key; use a read-only/collection-scoped key for query consumers; enable TLS if not loopback.
4. Place storage on a local SSD ext4 volume with capacity headroom (not `/home`); snapshots on a separate target.
5. Create payload indexes **before** ingest; add the `is_tenant` index on `workspaceId`.
6. Enable audit logging and `/metrics` scraping; add app structured events for embed/index/sync/supersede/failure.
7. Implement the outbox dispatcher, idempotent upsert, dead-letter, and reconciliation job.
8. Restore drill and rebuild drill from PostgreSQL.
9. Enforce query-wrapper filters (fail closed) and add isolation tests.
10. Benchmark ingest/search/snapshot at target scale before production.

---

## 16. D-38 decision recommendation matrix

| # | Decision | Status | Alternatives | Recommendation | Consequences | Open question |
|---|---|---|---|---|---|---|
| 1 | Deployment topology | Open | Native / separate host / container / cloud | **Native single-node initially**; container when prod Compose is used; separate host for scale | Low ops now; migration path later | Is prod target Compose or bare-metal? |
| 2 | Collection topology | Open | A/B/C/D | **A: one collection per model/config + payload tenant index** | Lowest overhead; alias migration | Is physical per-Workspace isolation required? |
| 3 | Workspace isolation | Partly approved (D-22) | Filter-only / collection-per-WS / shard-per-WS | **Filter + tenant index + app authorization + fail-closed wrapper** | Logical isolation; needs strict tests | Contractual isolation requirement? |
| 4 | PostgreSQL metadata | Approved (D-10b) | Minimal / extended | **Embedding metadata incl. model/revision/dims/fingerprint/generation/sync state** | Rebuildable, auditable | — |
| 5 | Qdrant payload | Open | IDs only / + text | **IDs + mandatory filter fields only** | Avoids dual text source | Need display title from Qdrant? (prefer PG) |
| 6 | Point ID | Open | int / UUID / hash | **Deterministic UUID/hash of canonical embedding identity** | Idempotent retries | — |
| 7 | Model identity | Partly (D-36 proposed) | Single / multiple | **Record provider+model+revision+dimensions+fingerprint** | Reproducibility | Which V1 model? |
| 8 | Dimension/metric | Open | 384/768/1024/1536; Cosine/Dot | **Follow chosen model; Cosine + normalize** | Compatibility filters | V1 model/dimension |
| 9 | Generation uniqueness | Open | chunk-only / +generation | **Include embeddingGenerationId + fingerprint** | Prevents mixing | — |
| 10 | Current generation | Proposed | latest / pointer | **`DocumentVersion.activeChunkSetId` + current embedding config** | Matches canonical activation | — |
| 11 | Supersession | Open | delete / retain | **Retain, mark superseded, filter out, delete by policy** | History/rollback | Retention window |
| 12 | Model change | Open | in-place / new space | **New collection/named vector + alias cutover; never mix** | Safe migration | Blue-green tooling owner |
| 13 | Sync | Open | A/B/C/D | **D: transactional outbox + BackgroundTask** | Eventual, idempotent | Outbox table vs reuse task? |
| 14 | Failure recovery | Open | fail / degrade | **Degrade to lexical; retry; reconcile** | Availability | SLA target |
| 15 | Deletion | Open | immediate / tombstone | **Canonical delete + outbox tombstone + derived delete/expiry** | Consistency | Retention policy |
| 16 | Backup/restore | Open | snapshots / rebuild | **PG authoritative; Qdrant snapshots + rebuild** | Recoverable | Snapshot target/encryption |
| 17 | Observability | Partly (logging exists) | logs/metrics | **Add index/sync/supersede metrics + correlation IDs; no content/vectors** | Operability | Dashboard scope (future) |
| 18 | Network security | Open | loopback/private | **Loopback/private + API key + TLS if remote + no browser access** | Isolation | Reverse-proxy ownership |
| 19 | Operational readiness | Open | — | **Checklist §15 + benchmarks + restore drill** | Go-live gate | Owner (eng vs ops) |
| 20 | D-27 retirement | Pending | ratify | **Formally mark D-27/ADR-010 store clause superseded in D-38** | Removes ambiguity | — |

**Status discipline:** none of the above is approved by this report. Only the user can finalize D-38. Items 2/3 (isolation) and 7/8 (model identity/dimension) are the two conditions that make the verdict "conditional".

---

## 17. Unresolved questions

1. **V1 embedding model, dimension, metric, and revision availability** (D-36 / model selection). Capacity and collection config depend on it.
2. **Isolation requirement:** is payload-filter logical isolation acceptable, or is per-Workspace physical collection/shard isolation mandated?
3. **Deployment mechanism:** native systemd vs adding Qdrant to `docker-compose.prod.yml`.
4. **Vector storage:** confirm no vector values in PostgreSQL (recommended) and Qdrant-only derived storage.
5. **Superseded-embedding retention window** (align with D-26).
6. **Point ID scheme** (UUID vs deterministic hash) and whether embedding IDs are generated in PG or app.
7. **Snapshot target/encryption** and backup retention.
8. **Scale target:** expected Workspaces, documents, chunks, and concurrent queries.
9. **Who owns Qdrant operations** (engineering vs ops) and on-call.
10. **Whether lexical stays in PostgreSQL `tsvector`** (current design) rather than moving to Qdrant sparse vectors.

---

## 18. Recommended next steps

1. **Ratify the two conditional inputs:** V1 embedding model/dimension/metric, and the isolation model (filter vs physical).
2. **Finalize D-38** using §16, recording the decision in `P0-product-decisions.md`, `QDRANT_ALIGNMENT.md`, and `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` (status change, not silent edit).
3. **Authorize T3-5** after D-38: canonical `Embedding` metadata + outbox + generation semantics; no Qdrant code until T3-5a.
4. **Authorize T3-5a** for collections, indexes, alias cutover, dispatcher, reconciliation, and rebuild.
5. **Pilot Qdrant v1.20.3 in a non-production environment** (separate task): install native, bind loopback, API key, create a test collection with tenant index, run ingest/search/snapshot/restore benchmarks at 100k and 1M points.
6. **Produce a restore/rebuild drill report** proving reconstruction from PostgreSQL + re-embedding.
7. **Keep Docker untouched** on this host unless a separate deployment task authorizes it.

---

## 19. Final readiness verdict

**CONDITIONALLY READY FOR D-38 FINALIZATION.**

- The infrastructure and capability evidence needed to finalize D-38 is collected and internally consistent.
- No additional infrastructure evidence is required to *decide* D-38's topology, sync model, payload schema, generation semantics, backup, and security posture.
- Two inputs remain **decisions**, not missing evidence: the V1 embedding model/dimension and the isolation model (payload-filter vs physical). Until they are ratified, D-38 cannot be finalized and T3-5 remains blocked.
- Live Qdrant performance/restore was not measured because this mission forbids installing/starting Qdrant and Docker is absent; those are deferred to a pilot, not defects.

This verdict concerns readiness to finalize D-38 only. It is **not** approval of D-38 and **not** authorization to implement T3-5 or T3-5a.

---

## 20. Final Git status

- Branch `feat/t3-3-chunk-persistence`; HEAD `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`; upstream `origin/feat/t3-3-chunk-persistence`; divergence `0 0`.
- Staged: none. No commit, push, merge, reset, clean, stash, or branch switch.
- This pre-flight created exactly one file: `docs/architecture/T3-1A-QDRANT-INFRASTRUCTURE-PREFLIGHT-REPORT.md`.
- No source, test, schema, migration, or existing documentation was modified; no Qdrant installed or started; Docker untouched.
- `docs/product/` remains untouched (4 files).
- Pre-existing T3-4a and T3-5 readiness artifacts are preserved unchanged.
- No Persian text was introduced.

**Stop.** D-38 is not finalized; T3-5 is not implemented. Await explicit review and approval.
