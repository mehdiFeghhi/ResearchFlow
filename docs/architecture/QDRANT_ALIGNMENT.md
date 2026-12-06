# Qdrant Alignment — Vector Infrastructure Direction

**Status:** `APPROVED ARCHITECTURAL DIRECTION` (D-37, 2026-11-30) with **`DECISION REQUIRED`** infrastructure details (D-38).
**Scope:** Vector-store direction and its relationship to the canonical relational model, the approved embedding/retrieval decisions, and the Phase 3 task plan.
**Decision register:** P0 §0E.2 and §2.
**Architecture records:** `ARCHITECTURAL_DECISIONS.md` ADR-010 (historical), ADR-024 (store clause superseded in direction), ADR-031 (Qdrant direction), ADR-032 (structure-aware representations/embedding compatibility), `D-27` (historical), `D-37` (approved direction), `D-38` (open infrastructure decision).
**Implementation status:** **None.** This document authorizes no runtime, schema, migration, API, UI, worker, embedding generation, Qdrant collection, Qdrant index or integration.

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
| **D-38** | `DECISION REQUIRED` (technical/infrastructure) | Deployment/collection topology, named-vector strategy, payload schema, indexing/re-indexing, backup/recovery, PostgreSQL/Qdrant synchronization, migration/ops and formal retirement of `D-27`/ADR-010. |
| **D-27** | `SUPERSEDED IN DIRECTION` by D-37 | Historical pgvector proposal; never approved, never implemented. Formal retirement is part of D-38. |
| **ADR-010** | `Accepted` historical record; store-choice clause superseded in direction | Its tenant-filter and exact-search principles remain historical input; pgvector is not the intended store. |
| **ADR-024** | Product/retrieval scope `APPROVED` (D-10b); pgvector store clause superseded in direction | Persistence, independent dense/lexical retrieval, RRF, fingerprint and fallback remain approved. |
| **ADR-031** | `APPROVED ARCHITECTURAL DIRECTION`; infrastructure `DECISION REQUIRED` | Records the Qdrant direction and the D-38 boundary. |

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

## 4. Open infrastructure decisions (D-38)

The following remain **open** and require engineering/ops assessment. No option is selected by this document:

1. Qdrant deployment topology (managed/self-hosted, single node/cluster, network and security boundary).
2. Collection topology (per Workspace, per model/fingerprint, per representation/element type, or shared collections with payload filters).
3. Named-vector versus separate-collection strategy.
4. Payload schema and mandatory filter fields (`workspaceId`, document/version IDs, chunk/element IDs, model, dimensions, `configFingerprint`).
5. Indexing and re-indexing lifecycle, including rebuild-from-PostgreSQL and model migration.
6. Backup and recovery expectations for a derived index.
7. PostgreSQL/Qdrant synchronization, failure/degradation behaviour and reconciliation.
8. Migration and operational procedures, including formal retirement of `D-27`/ADR-010's store choice.

These are **not Product Owner product-policy decisions**. They are technical/infrastructure decisions. Until D-38 is finalized, the safe default is: PostgreSQL canonical, Qdrant derived, no Qdrant implementation.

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

Depends on T3-3, T3-4a, approved `D-10b`, **finalized D-38 design** and Qdrant infrastructure readiness. It writes canonical embedding metadata to PostgreSQL and the derived vectors to Qdrant. It must apply Workspace/version/model/dimension/fingerprint filters before similarity results are exposed, and must preserve lexical fallback.

### T3-5a — Qdrant integration

Depends on T3-5 and D-38. Covers collection/index creation, synchronization, rebuild/re-index and reconciliation. No Qdrant integration is implemented by this document.

---

## 6. Explicit non-authorization

This document does **not** authorize:

- Qdrant deployment or configuration;
- collection or index creation;
- payload/schema implementation;
- synchronization jobs;
- embedding generation or persistence;
- database schema or migration changes;
- runtime, API, UI or worker changes;
- any change to the approved status of D-22, D-10b, D-23, D-25, D-26 or D-32;
- reopening T3-0.

See P0 §0E.2 for the authoritative approved direction and open decision, and `D-38` for the infrastructure decision.
