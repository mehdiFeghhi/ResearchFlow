# Qdrant Alignment — Vector Infrastructure Direction

**Status:** `APPROVED ARCHITECTURAL DIRECTION` (D-37, 2026-11-30). **`D-38` technical architecture is `RESOLVED` and implemented model-independently (2026-12-08); the concrete production embedding model remains `PENDING USER DECISION`.**
**Scope:** Vector-store direction and its relationship to the canonical relational model, the approved embedding/retrieval decisions, and the Phase 3 task plan.
**Decision register:** P0 §0E.2 and §2.
**Architecture records:** `ARCHITECTURAL_DECISIONS.md` ADR-010 (historical), ADR-024 (store clause superseded in direction), ADR-031 (Qdrant direction), ADR-032 (structure-aware representations/embedding compatibility), `D-27` (historical), `D-37` (approved direction), `D-38` (open infrastructure decision).
**Implementation status:** **T3-5 (canonical embedding metadata + provider + durable outbox) and T3-5a (Qdrant client/collection/delivery/reconciliation) are implemented model-independently.** Canonical models, the compatibility fingerprint, deterministic point ids, the transactional outbox, the `embedding.index`/`embedding.reconcile` handlers, the Qdrant client/sink and reconciliation exist in the repository. Real Qdrant and real-model verification remain infrastructure-dependent and are explicitly reported as unverified. See `D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md`.

> **Historical note.** Earlier Phase 3 material selected PostgreSQL/pgvector (`D-27`, ADR-010). That proposal was never approved and was never implemented. It is retained as history and is **superseded in direction** by the approved Qdrant direction. Do not implement pgvector as the target store.

---

## 1. Approved direction (D-37)

- **Qdrant is the intended vector store for ResearchFlow.**
- **PostgreSQL remains the canonical relational database and source of truth.**
- Document hierarchy, elements, relationships, provenance, versions, ownership and embedding metadata remain persisted in PostgreSQL.
- Qdrant stores **derived vector representations** for retrieval.
- Qdrant indexes must be **rebuildable from canonical persisted data**; the system must not depend on information that exists only in Qdrant.
- **Per-Workspace embedding isolation is mandatory.**
- Dense and lexical retrieval remain **independent candidate-generation paths**.
- **RRF remains the approved merge strategy.**
- Query embeddings are generated **on demand**.
- Per-Workspace document-element/chunk embeddings are persisted.
- Embedding model, dimensions and configuration fingerprints are tracked.
- **Incompatible vector spaces must never be mixed.**
- **Lexical-only fallback must remain possible.**

This direction preserves the approved meaning of `D-10b` (hybrid embedding persistence), `D-22` (Workspace-owned document representations), `D-23` (citation standard), `D-25` (active retrieval version), `D-26` (dependency-based retention) and `D-32` (user-confirmed re-anchoring). It does not reopen T3-0.

---

## 2. Decision statuses

| Record | Status | Meaning |
|---|---|---|
| **D-37** | `APPROVED ARCHITECTURAL DIRECTION` (2026-11-30) | Qdrant is the intended vector store; PostgreSQL is canonical; Qdrant is derived/rebuildable. |
| **D-38** | `RESOLVED — TECHNICAL ARCHITECTURE` (2026-12-08); implemented model-independently; production model `PENDING USER DECISION` | Decided: native single-node Qdrant, one collection per compatibility fingerprint, logical Workspace isolation, work-row outbox + BackgroundTask, derived currentness, retain-then-supersede, reconciliation, backup/rebuild. |
| **D-27** | `SUPERSEDED` by D-38 (formal, 2026-12-08); previously `SUPERSEDED IN DIRECTION` by D-37 | Historical pgvector proposal; never approved, never implemented. Formal retirement completed by D-38. |
| **ADR-010** | `Accepted` historical record; store-choice clause superseded in direction | Its tenant-filter and exact-search principles remain historical input; pgvector is not the intended store. |
| **ADR-024** | Product/retrieval scope `APPROVED` (D-10b); pgvector store clause superseded in direction | Persistence, independent dense/lexical retrieval, RRF, fingerprint and fallback remain approved. |
| **ADR-031** | `APPROVED ARCHITECTURAL DIRECTION`; infrastructure resolved/implemented model-independently (2026-12-08) | Records the Qdrant direction and the D-38 boundary. |

---

## 3. Canonical versus derived data

| Data | Canonical store | Notes |
|---|---|---|
| `Paper` bibliographic identity | PostgreSQL | Global identity; metadata only. |
| `WorkspacePaper`, `PaperFile` | PostgreSQL | Workspace-owned association and private bytes. |
| `Document`, `DocumentVersion` | PostgreSQL | Workspace-owned; active pointers. |
| Extraction runs, pages, blocks | PostgreSQL | Immutable provenance. |
| Chunk sets, chunks/document elements | PostgreSQL | Canonical text and structure. |
| `Citation` and source references | PostgreSQL | Pinned, verifiable source. |
| Embedding metadata (Workspace, element/chunk, model, dimensions, fingerprint) | PostgreSQL | Enough to establish compatibility and rebuild the index. |
| Dense vectors and vector indexes | **Qdrant** | Derived; rebuildable; never the source of truth. |

Retrieval flow: authorize and resolve scope in PostgreSQL → load canonical chunk/element metadata and version/active-set filters → query Qdrant with mandatory Workspace/version/model/fingerprint constraints **before** exposing similarity results → fuse dense and lexical lists with RRF → resolve citation-ready source metadata from PostgreSQL.

### 3.1 Synchronization and re-indexing responsibilities (PROPOSED; owner/mechanism D-38)

| Event | Canonical responsibility (PostgreSQL) | Derived responsibility (Qdrant) |
|---|---|---|
| Extraction succeeds | Persist pages/elements/chunks and active pointers transactionally | Enqueue indexing of approved representations |
| Active set flips | Flip active pointers only after success; keep history (`D-26`) | Index the new active set; do not expose stale points for normal retrieval |
| Semantic enrichment added/re-run | Persist enrichment + provenance; preserve source | Re-index only affected representations (if embedded) |
| Embedding model/config changes | Persist new metadata/fingerprint | New vectors/points in a compatible space; never mix; rebuild/re-embed path |
| Paper removed from Workspace | Workspace-owned lifecycle/authorization | Make derived points unreachable; cleanup per policy |
| Workspace archived/deleted | Canonical lifecycle/authorization | Retrieval denied; cleanup/rebuild per policy |
| Qdrant unavailable/corrupt | Canonical data intact | Lexical/hierarchy fallback; retry/rebuild; no data loss |
| Full rebuild | Provide canonical + embedding metadata | Rebuild the index from canonical data; validate counts/filters |

Rules (PROPOSED): canonical commit precedes derived indexing; indexing jobs are idempotent by canonical representation id + fingerprint; stale jobs must not overwrite newer active-version points; no Qdrant-only citation/structure; a rebuild must not require taking retrieval offline (blue/green or equivalent, D-38). Failure must degrade, not corrupt.

**Security invariants:** Qdrant credentials/endpoint are server-side; every search is Workspace-filtered and version/compatibility-filtered before exposure; Qdrant is not an authorization source; cross-Workspace or incompatible-space retrieval must be impossible by construction and covered by tests (`D-47`, `SECURITY_DESIGN.md` §11).

---

## 4. Resolved infrastructure decisions (D-38)

The following were resolved by D-38 on 2026-12-08 and implemented model-independently (see the D-38 proposal and delivery report):

1. **Deployment topology:** native single-node Qdrant v1.20.x on the same host, loopback-bound, API-key-protected; a dedicated host or cluster is the documented future scale-out path.
2. **Collection topology:** one collection per vector-space **compatibility fingerprint** (not per Workspace in V1).
3. **Vector strategy:** a single unnamed dense vector of fixed dimension/metric per collection; lexical stays in PostgreSQL `tsvector`. Named vectors are reserved for a future same-model dense+sparse hybrid.
4. **Payload schema:** identifiers plus compatibility metadata only; never chunk text. Mandatory `workspaceId` tenant filter on every operation.
5. **Indexing/re-indexing:** a new `ChunkSet` or model fingerprint creates a new `EmbeddingGeneration`; the previous READY generation is retained until the replacement is READY, then superseded. Rebuild is always possible from PostgreSQL.
6. **Backup/recovery:** PostgreSQL is authoritative; Qdrant snapshots are a convenience and a full rebuild from canonical chunks is the primary recovery path.
7. **Synchronization:** a transactional work-row outbox (`Embedding.syncStatus`) committed with an `embedding.index` BackgroundTask; at-least-once, idempotent UUIDv5 points, bounded retry, periodic reconciliation.
8. **Migration/ops:** additive migration `20261208160000_t3_5_embedding_metadata`; formal retirement of `D-27` completed.

The **concrete production embedding model contract** (provider/model/revision/dimensions/metric/normalization) remains a user decision; the architecture is parameterized so no model parameters were invented.

---

## 5. Phase 3 task boundaries

### T3-1 — Workspace-owned document tenancy schema

T3-1 is **implemented and verified** (2026-11-30) independently of Qdrant deployment. It covers the `Document`/`DocumentVersion` tenancy schema, the `DocumentVersionStatus` enum, composite tenant FKs and the `PaperFile` composite unique. It did **not**:

- assume pgvector is the selected backend;
- create a vector column, vector index, embedding table or Qdrant collection;
- require Qdrant to be deployed.

See `T3-1-IMPLEMENTATION-REPORT.md`.

### T3-2 — Extraction persistence and active pointers

T3-2 is **implemented, remediated and verified** (2026-12-05) independently of Qdrant deployment. It adds the Workspace-owned `ExtractionRun`/`ExtractedPage`/`ExtractionBlock` tables, the explicit `Document.currentVersionId` and `DocumentVersion.activeExtractionRunId` pointers, the extraction state machine, terminal snapshot/provenance immutability, new-run retry semantics, a database-enforced BackgroundTask correlation and current-version READY protection. It does **not**:

- execute extraction or add a worker, Docling sidecar or second queue;
- create `ChunkSet`/`DocumentChunk` or `activeChunkSetId`;
- create an embedding table, vector column/index or Qdrant collection;
- select an active extraction by timestamp; activation is an explicit pointer transaction.

See `T3-2-IMPLEMENTATION-REPORT.md` and `T3-2-REMEDIATION-REPORT.md`.

### T3-3 — Chunker core and chunk persistence

T3-3 is **implemented and verified** (2026-12-06) independently of Qdrant deployment. It adds the Workspace-owned `ChunkSet`/`DocumentChunk` tables, the explicit `DocumentVersion.activeChunkSetId` pointer, the chunk-set state machine, immutable chunk snapshots, a page-preserving pure chunker, an atomic rebuild service and a GIN-indexed `searchVector` derived from chunk text. It does **not**:

- execute extraction or add a worker, Docling sidecar or second queue;
- generate, persist or query embeddings;
- create a vector column, pgvector extension or Qdrant collection/index;
- implement lexical/dense retrieval, RRF, citations or RAG;
- select an active chunk set by timestamp; activation is an explicit pointer transaction.

The `searchVector` column is only the future lexical substrate; it is not queried by T3-3. See `T3-3-IMPLEMENTATION-REPORT.md`.

### T3-1a — Vector-store infrastructure pre-flight

Separate from T3-1. Assess Qdrant deployment/ops readiness and the D-38 decision inputs. No collections, indexes or integration are created. This task may run in parallel with the tenancy schema, but it does not block T3-1.

### T3-5 — Embedding persistence implementation

**Implemented model-independently (2026-12-08).** It writes canonical embedding metadata to PostgreSQL (`EmbeddingGeneration`, `Embedding`), computes compatibility and input fingerprints, materializes the durable outbox and owns the provider contract and generation lifecycle. It writes derived vectors through a sink abstraction; T3-5a supplies the Qdrant sink. It applies Workspace/version/model/dimension/fingerprint filters before similarity results are exposed and preserves lexical fallback.

### T3-5a — Qdrant integration

**Implemented model-independently (2026-12-08).** Covers the server-side Qdrant client, collection/index lifecycle, deterministic point delivery, reconciliation and the operational contracts. Real Qdrant verification remains infrastructure-dependent. No Qdrant collection is created by documentation alone.

---

## 6. Explicit non-authorization

This document does **not** authorize pgvector, a second queue, or a second generation pointer. It also does not select a concrete production embedding model; that remains a user decision, and no model parameters are invented here.

See P0 §0E.2 for the authoritative approved direction and open decision, and `D-38` for the infrastructure decision.
