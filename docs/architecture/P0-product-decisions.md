# P0 — ResearchFlow Product Decisions & Architecture Contract (v3, P0-T03 finalization)

> **Phase type:** Decision finalization and documentation only. No source, schema, migration, API, frontend, configuration, dependency or test file was modified.
>
> **Sources:** `P1-T08-product-architecture-assessment.md`; v1 of this document (decision briefs, matrices, contracts — preserved and updated below); targeted read-only inspection of implementation files cited in §17.
>
> **Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
> **Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
> **Date:** 2026-11-22
> **Version:** v10 — v9 (2026-11-30 Phase 3 vector-infrastructure reconciliation) plus the **2026-12-03 C3b delivery-status reconciliation** in §0F. No decision status is created, promoted or reopened by that §0F amendment. `D-22`, `D-10b`, `D-25`, `D-26` and `D-32` remain `APPROVED`; `D-23` remains a **technical** standard; `D-21` and `D-30` remain `DEFERRED`; `D-24`, `D-28`, `D-29` and `D-31` remain technical proposals. **`D-27` is now `SUPERSEDED IN DIRECTION` by approved `D-37` (Qdrant); its formal retirement and all Qdrant infrastructure details remain `DECISION REQUIRED` (`D-38`).** Qdrant is the intended vector store; PostgreSQL remains the canonical relational source of truth; Qdrant is a derived, rebuildable retrieval index. The reconciliation is propagated to ADR-010/ADR-011/ADR-024/ADR-031, the Phase 3 report, `DATA_MODEL.md`, the T3 plan and the retrieval/embedding architecture documents. See §0C (preserved pre-approval record), §0D, §0E, §0F and §2.
> **P1-T10-F amendment (history-preserving):** the sentence above is the original v4 header and is preserved as history. The subsequent **§0A Product Owner approval record (2026-11-22)** is authoritative: the P1 decision set and the listed technical directions are `APPROVED` as recorded in §0A and §2. D-12–D-19 and all `DEFERRED` decisions were **not** promoted. No new approval is granted by this amendment.
> **Supersedes:** the PROPOSED defaults in v1 of this document wherever this version differs (notably D-01: v1 recommended invitation-only creation; the product-owner direction in this phase is self-serve creation by any registered user).

---

## 0A — Product Owner approval record (2026-11-22)

> **Status: APPROVED — explicit Product Owner sign-off.** On 2026-11-22 the Product Owner explicitly approved the P1 decision set listed below and explicitly accepted the recommended defaults for the open items. **This amendment is authoritative:** wherever §§0–19 still show `PROPOSED` / `NEEDS PRODUCT OWNER INPUT` for a decision listed here, that decision is `APPROVED` as of 2026-11-22. Historical text is preserved as history; it is not silently rewritten.

| Decision | Approved status | Scope / notes |
|---|---|---|
| D-01 Workspace creation and ownership | `APPROVED` | P1. Self-serve creation by any registered user; creator is initial OWNER; ≥1 active OWNER invariant. |
| D-01a Last OWNER may not leave / downgrade / be removed | `APPROVED` | P1 invariant. |
| D-01b OWNER may transfer to an eligible member | `APPROVED` | P1. Atomic swap. |
| D-01d Archive / reactivation rights (OWNER only) | `APPROVED` | P1. |
| D-02 Personal vs Workspace visibility (product semantics) | `APPROVED` | Semantics only. Physical `visibility`/`ownerId` columns and share endpoints remain P2/P3 (§3.2); P1 keeps all-shared behavior. |
| D-02a Author-only reads; no automatic OWNER/ADMIN access | `APPROVED` | P2/P3 implementation. |
| D-02b New content defaults to `WORKSPACE` | `APPROVED` | P2/P3 implementation. |
| D-02c Sharing is explicit and auditable | `APPROVED` | P2/P3 implementation. |
| D-06 / D-06a / D-06b / D-06c Workspace-owned bytes, private storage, legacy public-URL migration | `APPROVED` | **P1 implementation required.** Option A (private storage + authenticated application routes) is the default; signed URLs (Option B) permitted only within §3.3.1 TTL bounds. |
| D-07 Workspace-scoped records + composite tenant FKs | `APPROVED` | **Governs P1 migration.** |
| D-08 Two-log model (Activity Feed + Audit Log) | `APPROVED` | P1 schema + emission. |
| D-08a Audit events append-only, OWNER-readable | `APPROVED` | P1. |
| D-09 Route-authoritative Workspace context + session default | `APPROVED` | P1. |
| D-09a `getWorkspaceContext()` contract | `APPROVED` | P1. |
| D-09b Worker context propagation and execution-time re-verification | `APPROVED` | P1. |
| D-03a / D-04a / D-05a / D-10a Technical recommendations | `APPROVED` as technical direction | Scope remains their named future phases (P2/P5/P4/P6+); no extra P1 implementation beyond §§6–14. **Later R-05 (2026-11-26) ratified a deviation for D-03a: `Topic` is authoritative and no generic `KnowledgeNode` was implemented.** |

**Open-item recommended defaults explicitly accepted by the Product Owner:**

- **D-01c** (owner deleted/disabled): block account deletion while sole active OWNER; a disabled owner does not count as active; auto-archive a Workspace with zero active owners.
- **D-08b** (retention): 12 months Activity, 24 months Audit, 30-day Workspace recovery window. Cleanup is operational; no automatic purge in P1.
- **D-08c** (audit after purge): retain redacted audit beyond purge with a `workspaceName` snapshot and nullable `workspaceId`. Schema is in P1; the purge job is not enabled in P1.
- **D-08** (audit read role): OWNER-only.
- **D-11** (attribution/content fate on member departure): retain author snapshot; do not cascade-delete contributions; reassign or archive personal content (P3 implementation).

**Not covered by this approval:** D-01e, D-01f, D-02d, D-03b, D-04b, D-05b, D-10b and the P5/P6 vision decisions D-12–D-19 remain `DEFERRED` / `PROPOSED` / `NEEDS PRODUCT OWNER INPUT` exactly as previously recorded. No P5/P6 decision is promoted by this amendment. **Later amendment (2026-11-30):** `D-10b` was approved by the Product Owner after this 2026-11-22 record; see §0D. This paragraph is preserved as history.

---

## 0B — Product Owner approval record — OPEN-6 (2026-11-30)

> **Status: APPROVED — explicit Product Owner sign-off.** On 2026-11-30 the Product Owner explicitly approved **Option A** for OPEN-6, the archived-Project retrieval policy recorded in `PHASE-2-CLOSURE-AUDIT.md` §5. This subsection is authoritative for `D-20`; it does not promote any other decision, including `D-21`.

| Decision | Approved status | Scope / notes |
|---|---|---|
| **D-20 — Archived Project lifecycle and retrieval semantics** | `APPROVED` (2026-11-30) | Archived Projects remain readable; remain eligible for authorized retrieval; are hidden from active Project pickers; reject new `WorkspacePaper` filings; preserve existing records and historical links; and remain subject to normal Workspace membership and Paper visibility authorization. Archive means completion of active project work, not removal from the Workspace's searchable research knowledge. Current implementation matches; no runtime change required. See `PHASE-2-CLOSURE-AUDIT.md` §5.5. |
| **D-21 — Derived Research Projects / Research Lineage** | `DEFERRED` — registered for future design, **not approved for implementation** | Future capability: derive a new Project from a completed/archived Project with explicit provenance (`DerivedProject --DERIVED_FROM--> SourceProject`). No cloning, schema, relation, versioning, UI, cross-Workspace reference or Knowledge Graph change is authorized. Requires a separate design and approval phase. See `FUTURE-RESEARCH-LINEAGE.md` and ADR-021. |

**Not covered by this approval:** D-21 is registered only and remains `DEFERRED`; D-12–D-19 remain `PROPOSED`; all earlier `DEFERRED` decisions remain deferred.

---

## 0C — Phase 3 architecture decision gate (2026-11-30) — preserved pre-approval record

> **Historical status: DECISION GATE RECORDED — no Product Owner approval was granted by this subsection.** The Phase 3 investigation (`PHASE-3-ARCHITECTURE-DECISION-REPORT.md`) found that the authoritative blueprint classified `Document`/`DocumentVersion`/`DocumentChunk` as global, contradicting approved **D-06c**. It recommended Workspace-owned document representations and persisted per-Workspace embeddings. The statuses in the table below are the **pre-approval** record. They were superseded by the explicit Product Owner record in **§0D (2026-11-30)**; the table is preserved as history and now carries a `Final status` column so no older status is mistaken for the current decision.

| Decision | Pre-approval status | Final status (2026-11-30) | Why it matters | Owner |
|---|---|---|---|---|
| **D-22 — Document representations are Workspace-owned** | **DECISION_REQUIRED** (confirmation) | **APPROVED** — Product Owner (§0D) | D-06c already requires it; ADR-012/DATA_MODEL still say chunks are global. Confirmation retires the global-chunk blueprint and unblocks schema. | Product + architecture |
| **D-10b — Activate persisted embedding retrieval** | **DEFERRED** — activation requested; **DECISION_REQUIRED** | **APPROVED** — Product Owner, Option C (§0D) | Persisted per-Workspace vectors + independent dense retrieval + RRF require approval. The store direction is Qdrant (`D-37`); infrastructure remains `D-38`. | Product Owner |
| **D-23 — Citation coordinate/resolution standard** | **PROPOSED** (technical) | **APPROVED** — technical standard, engineering architecture (§0D, ADR-023) | 1-based physical page; Unicode code-point offsets; PDF-point bboxes with rotation; pinned snapshot; no silent re-resolution. Follows ADR-015; product UX is D-32. | Architecture |
| **D-24 — Document versioning/extraction generations** | **PROPOSED** (technical; roadmap-authorized) | **PROPOSED** (technical; not a T3-0 gate) | Immutable versions/runs/pages/chunks; active pointers; reprocess without downtime. | Engineering |
| **D-25 — Retrieval uses current active versions only** | **DECISION_REQUIRED** | **APPROVED** — Product Owner (§0D) | Historical citations must still resolve, but retrieval defaults to current versions. Needs product confirmation. | Product |
| **D-26 — Chunk/citation retention and deletion** | **DECISION_REQUIRED** | **APPROVED** — Product Owner, dependency-based retention (§0D) | Immutability without retention leaks storage; deletion without policy destroys provenance. Permanent deletion/legal erasure/Workspace deletion remain future lifecycle decisions. | Product + legal/ops |
| **D-27 — Vector store = PostgreSQL/pgvector** | **PROPOSED** (technical) | **SUPERSEDED IN DIRECTION** by approved `D-37` (Qdrant); never approved or implemented. Formal retirement remains `D-38` (`DECISION REQUIRED`). | Historical pgvector proposal. Qdrant is the intended vector store; PostgreSQL remains canonical; Qdrant is derived/rebuildable. Do not implement pgvector. | Engineering + ops |
| **D-28 — Reuse `BackgroundTask`; no second queue** | **PROPOSED** (technical) | **PROPOSED** (technical) | `ExtractionRun` is domain provenance; `BackgroundTask` remains the queue. Avoids duplicate job state. | Engineering |
| **D-29 — Docling sidecar + unpdf fallback** | **PROPOSED** (technical) | **PROPOSED** (technical) | Both write the same page/block contract; text-layer bboxes preferred per ADR-015. | Engineering |
| **D-30 — Cross-Workspace binary dedupe** | **DEFERRED** | **DEFERRED** — unchanged | Never implies global content authorization; not required for Phase 3. | Future decision |
| **D-31 — Legacy `PaperFileExtract` retrieval bridge** | **PROPOSED** (migration) | **PROPOSED** (technical/migration) | Time-boxed, workspace-scoped fallback while documents are backfilled; no citations. | Engineering + product |
| **D-32 — Superseded-citation UX/re-anchor** | **DECISION_REQUIRED** | **APPROVED** — Product Owner (§0D) | Citations stay pinned; re-anchoring must be explicit and user-confirmed, never automatic. | Product |

**Original gate rule (historical):** Phase 3 implementation may not begin until **D-22** and **D-10b** are resolved and **D-25/D-26/D-32** policy is recorded. **Resolved by §0D:** every mandatory gate dependency is now resolved; **T3-0 is PASS** and **T3-1 is authorized**. The technical proposals `D-24`, `D-28`, `D-29` and `D-31` did not gate T3-0. **The vector-store direction is Qdrant (`D-37`); the historical pgvector proposal `D-27` is superseded in direction and must not be implemented. Qdrant infrastructure (`D-38`) must be finalized before T3-5/T3-5a.**

**Not covered by this historical record:** no decision was promoted at that time; `D-21` remains `DEFERRED`; `D-12`–`D-19` remain `PROPOSED`; all earlier deferred decisions remain deferred. `D-21` and `D-30` remain deferred after §0D.

---

## 0D — Phase 3 Product Owner approval record (2026-11-30)

> **Status: APPROVED — explicit Product Owner sign-off.** On 2026-11-30 the Product Owner approved `D-22`, `D-10b`, `D-25`, `D-26` and `D-32`, and the engineering architecture process finalized `D-23` as a technical standard. This subsection is authoritative for the decisions it lists. It does not approve `D-21`, `D-24`, `D-27`, `D-28`, `D-29`, `D-30` or `D-31`, and it does not implement any runtime, schema, migration, API, UI, worker or test change. Historical records in §0C and the Phase 3 report are preserved as the pre-approval state.

**Decision date:** 2026-11-30

**Decision authority:** Product Owner (PO) for `D-22`, `D-10b`, `D-25`, `D-26`, `D-32`; engineering architecture for the technical standard `D-23`

**Status:** `APPROVED`

### 0D.1 Final status table

| ID | Decision | Final status | Authority | Scope / notes |
|---|---|---|---|---|
| **D-22** | Workspace-owned document representations; `Paper` remains global bibliographic identity | **APPROVED** | Product Owner | Confirms D-06c governs `Document`, `DocumentVersion`, extraction runs/pages/blocks, `ChunkSet`, `DocumentChunk`, `Embedding` and `Citation`; supersedes ADR-012's chunk-global clause and `DATA_MODEL.md` §1/§4 historical classification. Not permission for global document sharing. |
| **D-10b** | Embedding persistence — **Option C: Hybrid Persistence** | **APPROVED** | Product Owner | Persist per-Workspace chunk/document-element embeddings; query embeddings on demand; independent lexical and dense retrieval; RRF fusion; model/dimension/configuration-fingerprint compatibility filters; lexical-only fallback. Vector storage is Qdrant per approved direction **D-37**; infrastructure details remain **D-38**. |
| **D-23** | Citation coordinate and resolution standard | **APPROVED (technical)** | Engineering architecture | 1-based physical page; Unicode code-point offsets over the pinned page snapshot; PDF-point bboxes (top-left origin, unrotated page, stored rotation); pinned extraction snapshot; no silent re-resolution. Product UX is D-32; it is not a Product Owner decision. |
| **D-25** | Active retrieval version | **APPROVED** | Product Owner | Normal retrieval uses only the active `DocumentVersion`, and within it the active `ExtractionRun` and active `ChunkSet`. Historical citations remain pinned to their original immutable source and resolve separately. |
| **D-26** | Historical version retention | **APPROVED** | Product Owner | Dependency-based retention. A historical version is not eligible for cleanup while any recorded dependency exists. No retention duration is invented. Permanent deletion, legal erasure, Workspace deletion and dependency-removal semantics remain future lifecycle decisions. |
| **D-32** | Stale citation and re-anchoring | **APPROVED** | Product Owner | Assisted re-anchoring with **mandatory user confirmation**. The system may propose a new anchor and retain confidence/evidence, but must never automatically update a citation. Original citation and historical source remain preserved; re-anchoring history is retained. |

**Boundary of this record:**

- **Product Owner decisions:** `D-22`, `D-10b`, `D-25`, `D-26`, `D-32` — `APPROVED`.
- **Technical architecture standard:** `D-23` — `APPROVED` by engineering architecture, not by the Product Owner.
- **Technical architecture proposals:** `D-24`, `D-28`, `D-29`, `D-31` — remain `PROPOSED`; they are not Product Owner decisions and are not promoted by this record. `D-27` is `SUPERSEDED IN DIRECTION` by approved `D-37` (Qdrant) and must not be implemented; Qdrant infrastructure is `D-38` (`DECISION REQUIRED`).
- **Deferred decisions:** `D-21` (Research Lineage) and `D-30` (cross-Workspace content deduplication) remain `DEFERRED` and unapproved.

### 0D.2 D-22 — Workspace-owned document representations (APPROVED)

- **Decision:** `Paper` remains a global bibliographic identity. The `Document` representation, private document bytes, document versions, extraction runs/pages/blocks, chunk sets/chunks, embeddings, and citations with their source references are **Workspace-owned**. A shared global `Paper` identity does not imply shared private files, extracted text, chunks, embeddings or citations. No cross-Workspace access or reuse of private document representations is permitted.
- **Rationale:** This confirms the existing tenancy principle in approved `D-06c` and `D-07`; implementing the historical global-document blueprint would let one Workspace retrieve derived content from another Workspace's private upload of the same `Paper`.
- **Consequences:** Every document-derived table carries `workspaceId` and uses composite tenant FKs; a `Document` is the Workspace's representation of a `Paper`; duplicate extraction/vectors per Workspace are accepted as the isolation cost. This is a confirmation of existing tenancy, **not** permission to introduce global document sharing.
- **Preserved history:** ADR-012's vector-scoping principle is retained; only its "chunks remain global" clause is superseded in scope by ADR-022. The historical blueprint text remains marked in `DATA_MODEL.md`.

### 0D.3 D-10b — Embedding persistence, Option C (APPROVED)

- **Decision:** Approve **Option C — Hybrid Persistence**: persist chunk embeddings per Workspace; generate query embeddings on demand; perform independent lexical and dense candidate retrieval; combine candidates with Reciprocal Rank Fusion (RRF); store model identity, dimensions and a configuration fingerprint; enforce Workspace and embedding-compatibility filters **before** similarity comparison; never compare or mix incompatible embedding spaces; support lexical-only fallback when embeddings are unavailable.
- **Rationale:** Persisted vectors provide reusable, reproducible dense candidates and make independent hybrid recall possible; lexical retrieval guarantees degradation when embeddings are missing, stale or failing.
- **Consequences:** T3-5 (embedding persistence) is no longer blocked by product approval. It remains subject to the separate Qdrant infrastructure decision `D-38` (collection/payload/sync/rebuild/backup/ops) and infrastructure readiness. T4-1's current lexical-first reranking is not retroactively described as complete hybrid dense retrieval.
- **Explicit non-decision:** This does **not** approve every infrastructure detail. Qdrant is the intended store by approved direction `D-37`, but collection topology, payload schema, deployment topology, synchronization, re-indexing, backup/recovery and migration procedures remain `D-38` (`DECISION REQUIRED`). The earlier pgvector proposal `D-27` is **superseded in direction**, not approved. No schema, Qdrant collection/index, or runtime code is authorized by this record alone.

### 0D.4 D-25 — Active retrieval version (APPROVED)

- **Decision:** Normal retrieval uses only the active `DocumentVersion`; within that version it uses only the active `ExtractionRun` and active `ChunkSet`. Historical citations remain pinned to their original immutable source. Historical citation resolution must not silently switch to a newer version or extraction. Historical source resolution and normal retrieval are separate behaviors.
- **Rationale:** Current-version-only retrieval is predictable, bounded, avoids duplicate near-identical chunks from multiple OCR generations, and does not mix extraction outputs.
- **Consequences:** Retrieval never infers "latest by createdAt"; it follows explicit active pointers. A historical citation resolves directly by pinned IDs and remains visibly tied to its original source; re-anchoring is a separate, user-confirmed action under D-32.

### 0D.5 D-26 — Historical version retention (APPROVED)

- **Decision:** Approve **dependency-based retention**. A historical version must not become eligible for cleanup while any recorded dependency exists. Dependencies include, but are not limited to, citations, research reports, findings, tasks, notes and other persisted research artifacts that reference the version or its extracted content.
- **Rules:**
  1. Every recorded dependency must be explicitly removed before the corresponding historical data can become eligible for retention-policy cleanup.
  2. Archiving an artifact must not automatically be interpreted as removing its dependency.
  3. Replacing the active version must not delete historical versions.
  4. Re-extraction must not destroy previous extraction runs, chunks or citation targets.
  5. No retention duration is invented.
  6. This is not unconditional permanent retention.
  7. Permanent deletion, legal erasure, Workspace deletion and dependency-removal semantics require an explicit lifecycle policy.
- **Rationale:** Immutability without retention leaks storage; deletion without a policy destroys provenance. Dependency-based eligibility protects live citations and research artifacts without pretending a purge policy exists.
- **Future decisions (not approved here):** the lifecycle policy for permanent deletion, legal erasure, Workspace deletion, and the exact semantics of dependency removal. These are recorded as future lifecycle-policy decisions; no purge job or destructive behavior is authorized. The schema may support retention, but no automatic destructive prune may be enabled.

### 0D.6 D-32 — Stale citation and re-anchoring (APPROVED)

- **Decision:** Approve **assisted re-anchoring with mandatory user confirmation**.
  1. When a new extraction is available, the system may attempt to locate the corresponding passage in the new extraction.
  2. It may calculate and retain a confidence score and matching evidence.
  3. It must not automatically update the citation, even when confidence is high.
  4. The user must explicitly confirm the proposed new anchor.
  5. If confidence is insufficient or the match is ambiguous, the system must request user intervention.
  6. The original citation and its historical source must remain preserved.
  7. The system must retain the re-anchoring history.
- **Rationale:** Automatic re-resolution can silently point at different text and misquote the source; hiding old citations loses provenance. Assisted proposals preserve both integrity and usability.
- **Consequences:** Citations stay pinned by default; the UI may show a stale/superseded badge and a proposed re-anchor. The decision approves user-visible behavior only; it does not require inventing a complete matching algorithm or confidence threshold at this stage. No silent redirection to newer extraction results is permitted.

### 0D.7 D-23 — Citation coordinate/resolution standard (technical approval)

- **Decision:** Finalize the technical standard in ADR-023: a citation is pinned to `workspaceId + documentVersionId + extractionRunId + chunkId` (or the applicable source tuple) and stores `quotedText`, 1-based physical `pageNumber`, Unicode code-point offsets over the pinned page snapshot, PDF-point bboxes (top-left origin, unrotated page, stored rotation, multi-region array) and `sourceTextSha256`. Resolution order is pinned chunk/quote → pinned page search → stored bbox → page-only; it never silently searches another extraction or version.
- **Authority:** Engineering architecture. This is an implementation standard, not a Product Owner policy decision. The product-facing stale-citation/re-anchor behavior is `D-32`, which the Product Owner approved.
- **Evidence:** ADR-015 (Accepted) already establishes text-layer-derived rects with Docling bbox as fallback; the Phase 3 report §8 specifies page numbering, offsets, bbox and resolution order; `D-32` resolves the remaining product UX question.
- **Consequences:** Historical citations remain resolvable after re-extraction; stale sources are visible rather than silently moved; offsets require code-point (not UTF-16) handling. This approval does not authorize citation generation, AI publishing or UI implementation.

### 0D.8 T3-0 gate assessment

**Verdict: PASS.** Every mandatory gate dependency is resolved:

| Gate dependency | Final status | Type | Scope sufficient for next tasks? | Blocks T3-0? | Remaining effect |
|---|---|---|---|---|---|
| D-22 | APPROVED (2026-11-30) | Product Owner | Yes — tenancy, ownership and composite-FK rules are defined | No | Unblocks T3-1 schema; no global document sharing |
| D-10b | APPROVED (2026-11-30, Option C) | Product Owner | Yes for product/retrieval architecture — persistence, independent dense + lexical, RRF, compatibility filters, lexical fallback | No | T3-5/T3-5a still need finalized Qdrant infrastructure D-38 and readiness; T4-1 remains incomplete until T3-7 |
| D-23 | APPROVED (technical standard) | Engineering architecture | Yes — page numbering, code-point offsets, bbox/rotation, pinned snapshot, resolution order | No | Used by T3-3/T3-8; citation generation/UI not implemented |
| D-25 | APPROVED (2026-11-30) | Product Owner | Yes — active version/run/chunk set; separate historical resolution | No | T3-7 implements it; no historical retrieval by default |
| D-26 | APPROVED (2026-11-30, dependency-based) | Product Owner | Yes for retention eligibility; lifecycle/erasure policy intentionally not invented | No | No purge job authorized; permanent deletion/erasure/Workspace deletion remain future decisions |
| D-32 | APPROVED (2026-11-30) | Product Owner | Yes for user-visible behavior; matching algorithm/threshold deliberately not specified | No | UI/API follows T3-8/T4-2/T4-5; never automatic |

`D-24`, `D-28`, `D-29` and `D-31` remain technical proposals; they were not mandatory T3-0 gate dependencies. They do not block T3-0 but must be finalized by engineering before the tasks that rely on them: D-24 before the version/extraction design is frozen in T3-2, D-28 before T3-2 depends on `BackgroundTask`/`ExtractionRun`, D-29 before T3-4b, and D-31 before T3-6/T3-7 bridge behavior.

**Vector-infrastructure reconciliation (2026-11-30):** `D-27` (pgvector) is **superseded in direction** by approved `D-37` (Qdrant). `D-27` is not approved and must not be implemented; formal retirement is part of `D-38`. `D-38` (Qdrant deployment/collection/payload/sync/re-index/backup/ops) remains **DECISION REQUIRED** and is not a T3-0 gate. **T3-1 is authorized to begin independently of Qdrant deployment** because it covers only the Workspace-owned document tenancy schema. Vector-store pre-flight is separated from T3-1; embedding persistence and Qdrant integration (T3-5/T3-5a) depend on the finalized `D-38` design and infrastructure readiness. No implementation task is marked complete merely because its architecture decision is approved.

**Not covered by this record:** `D-21` and `D-30` remain `DEFERRED`; `D-12`–`D-19` remain `PROPOSED`; all earlier deferred decisions remain deferred; no runtime, schema, migration, API, UI, worker or test change is made.

---

## 0E — Document Intelligence, Agent Runtime and User Memory requirement update (2026-11-30)

> **Status: APPROVED PRODUCT REQUIREMENTS and APPROVED ARCHITECTURAL DIRECTIONS, with explicit technical decisions still open.** On 2026-11-30 the Product Owner approved a second requirement update covering (1) hierarchical paper intelligence, (2) Qdrant as the intended vector store, (3) a Hermes-based Agent Runtime, (4) independent per-user Agent identity, (5) private Skills and (6) hybrid personal/Workspace memory. This record is authoritative for the requirements it lists. It **authorizes documentation and architecture alignment only**. It does not authorize runtime code, schema, migrations, APIs, UI, workers, Qdrant collections/indexes, embedding generation, Hermes code extraction/vendoring, agent execution, memory persistence or Skill execution.

**Labels used for this update** (in addition to the §0 status vocabulary):

| Label | Meaning |
|---|---|
| **APPROVED PRODUCT REQUIREMENT** | The product behaviour is approved. Implementation is a separate, unauthorized task. |
| **APPROVED ARCHITECTURAL DIRECTION** | The architectural boundary/direction is approved. Concrete design, schema and implementation remain separate. |
| **PROPOSED TECHNICAL DESIGN** | A technical proposal requiring engineering review; **not** an approved decision and **not** an implementation authorization. |
| **DECISION REQUIRED** | Cannot be finalized without an explicit Product Owner and/or engineering/ops decision. |
| **DEFERRED** | Deliberately postponed; no implementation trigger yet. |

### 0E.1 D-33/D-34/D-35/D-36 — Hierarchical Paper Intelligence

**APPROVED PRODUCT REQUIREMENT (D-33).** For every paper available in a Workspace, ResearchFlow must be able to construct a structured, hierarchical, semantically enriched representation that lets an Agent understand both the paper's overall structure and the detailed evidence relevant to a question, without loading the whole paper into context by default. This goes beyond conventional OCR, flat text extraction and arbitrary character-based RAG chunking.

**APPROVED ARCHITECTURAL DIRECTION (D-34).** The representation is **not** a fixed-depth tree and **not** a fixed ontology. It must support arbitrary nesting where appropriate: sections/subsections; paragraphs and semantic passages; concepts and definitions; claims and arguments; methods and algorithms; experiments and datasets; results and findings; tables and table regions; figures/charts/diagrams; equations; captions and references; limitations and future-work directions. The illustrative tree in the approved requirement is **illustrative only**.

**APPROVED ARCHITECTURAL DIRECTION (D-34).** A tree alone is insufficient. Typed relationships may connect elements in different branches (a paragraph discusses a figure; a figure visualizes an experiment; a table supports a claim; an equation defines a method; a result supports/contradicts a hypothesis; a section refers to another section). The model must distinguish three origins/epistemic states:

1. **Directly extracted structural relationships.**
2. **LLM-inferred semantic relationships** (provenance and, where appropriate, confidence retained).
3. **Relationships explicitly confirmed or corrected by users.**

An LLM inference must never be presented as established fact without its epistemic status.

**APPROVED ARCHITECTURAL DIRECTION (D-35).** Extraction and semantic enrichment are distinct stages. The system must still produce a structural representation when no LLM is available, using extraction/layout information. Later semantic enrichment must be possible without destroying the original structural extraction. LLM-generated summaries or interpretations must **never replace** original extracted text. Every generated semantic representation must retain provenance linking it to its source evidence. The following layers remain distinguishable: original PDF bytes; extracted page text; layout/structure; tables, figures, equations, captions and other visual elements; LLM semantic interpretations; hierarchy; inferred relationships; embeddings/retrieval representations.

**APPROVED ARCHITECTURAL DIRECTION (D-36); PROPOSED TECHNICAL DESIGN (representation selection).** Embedding generation is not restricted to arbitrary character chunks. The architecture must support representations such as paper-level summaries, section/subsection summaries, paragraphs/passages, tables and textual table representations, figure descriptions/captions, equations/explanations, concepts and claims. **Not every representation must receive an independent embedding**; which representations deserve vectors versus hierarchy/relationship traversal is a technical assessment (PROPOSED, not approved). Every representation must carry structural context, section path, document and extraction version, element type, source provenance, embedding model/configuration and vector compatibility. Incompatible embedding spaces must never be mixed.

**APPROVED ARCHITECTURAL DIRECTION (D-34).** The relational database remains the **canonical source of truth** for document hierarchy, elements, element relationships, structural/semantic-enrichment metadata, provenance, version information and user-confirmed corrections. Qdrant is a **derived, rebuildable retrieval index**, not the canonical store of the hierarchy. Vector indexes must be rebuildable from canonical persisted data; the system must not depend on information that exists only in Qdrant.

**Mandatory boundary — document intelligence is not the cross-paper Knowledge Graph.** Per-paper hierarchical intelligence is a **document-level** capability (document intelligence/processing). The cross-paper Knowledge Graph represents relationships between different papers, topics, claims and research findings and remains governed by the existing Knowledge Graph roadmap and decisions (`D-12`–`D-19`, ADR-016–ADR-020). The two capabilities must not be merged into one undifferentiated graph model. Intra-document element relationships are not cross-paper `KnowledgeRelation` edges.

**Preserved ownership rule.** `Paper` remains the global bibliographic identity. Private files, document versions, extraction outputs, document elements, hierarchy, chunks, embeddings and citations are Workspace-owned (`D-06c`, `D-22`). No cross-Workspace access or reuse of private document representations is permitted.

### 0E.2 D-37/D-38 — Qdrant and hybrid retrieval alignment

**APPROVED ARCHITECTURAL DIRECTION (D-37).** **Qdrant is the intended vector store for ResearchFlow.** The earlier PostgreSQL/pgvector proposal is **not** an approved implementation decision and must no longer be presented as the intended store.

**Preserved approved retrieval decision (`D-10b`, unchanged):** persist per-Workspace chunk/document-element embeddings; generate query embeddings on demand; retrieve dense and lexical candidates independently; merge candidates with Reciprocal Rank Fusion (RRF); persist embedding model, dimensions and configuration fingerprint; enforce Workspace and embedding-compatibility filters **before** similarity search; never mix incompatible vector spaces; provide lexical fallback when dense retrieval is unavailable.

**DECISION REQUIRED (D-38):** Qdrant collection topology (one/multiple named collections or representations per element type), synchronization responsibilities, re-indexing/rebuild workflow, failure/degradation behaviour, infrastructure/signing-off and the formal retirement of `D-27` and ADR-010's pgvector store choice. This is a **technical/infrastructure decision**, not a Product Owner product-policy decision; it requires engineering + ops assessment. No collection, index or integration is created by this record.

**Conflict recorded (not silently rewritten).** ADR-010 (`pgvector`, `Accepted`) and `D-27` (`Vector store = PostgreSQL/pgvector`, `PROPOSED` at the time; now **`SUPERSEDED IN DIRECTION`**) conflict with the approved Qdrant direction. Resolution: retain ADR-010/D-27 as historical records; mark their **store-choice clause** superseded in direction by D-37; do **not** mark `D-27` implemented or approved; finalize `D-38` to ratify the replacement. The Qdrant direction does not by itself authorize infrastructure changes.

**D-27 register status after reconciliation:** `SUPERSEDED IN DIRECTION` by `D-37`; never approved and never implemented. Its formal retirement is part of `D-38`. ADR-010 and ADR-024 remain historical records; only their pgvector **store-choice clause** is superseded in direction. Their tenant-scoping, persistence, independent dense/lexical, RRF, fingerprint and fallback principles are retained. ADR-031 records the Qdrant direction.

**Open items under D-38 (not decided here; no evidence yet):**

- Qdrant deployment topology (managed/self-hosted, single node/cluster, network/security boundary).
- Collection topology (per Workspace, per model/fingerprint, per representation/element type, or shared collections with payload filters).
- Named-vector versus separate-collection strategy.
- Payload schema and mandatory filter fields (`workspaceId`, document/version IDs, chunk/element IDs, model, dimensions, `configFingerprint`).
- Indexing and re-indexing lifecycle, including rebuild-from-PostgreSQL and model migration.
- Backup and recovery, and disaster-recovery expectations for a derived index.
- PostgreSQL/Qdrant synchronization, failure/degradation behaviour and reconciliation.
- Migration and operational procedures, including the formal retirement of the pgvector proposal and ADR-010's store choice.

These are engineering/ops decisions, not Product Owner policy decisions. No Qdrant collection, index, deployment or integration is authorized by this record.

### 0E.3 D-39/D-40 — Hermes-based Agent Runtime

**APPROVED ARCHITECTURAL DIRECTION (D-39).** ResearchFlow should use the agentic capabilities of the open-source **Hermes Agent** project as the basis for its Agent Runtime. The approved direction is to **extract and adapt the required Agent Core components into a dedicated ResearchFlow Agent Runtime** — not to integrate the entire Hermes product. ResearchFlow's product architecture, domain model, security boundaries and user experience remain independent of Hermes.

> **M0-R1 amendment (2026-12-11):** The implementation method is to **adopt the Hermes runtime as a separately deployed, per-user isolated service**, not to extract or vendor Agent Core components. ResearchFlow owns identity, Workspace authorization, domain tools, canonical persistence, approvals, audit and UI. The D-39 product-surface exclusions below remain in force. See §0E.11 and `HERMES-INTEGRATION-ARCHITECTURE.md`.

**Explicitly excluded from the current integration scope:** Hermes CLI as the ResearchFlow UI; Telegram integration; Discord integration; the Hermes gateway; the Hermes desktop experience; the Hermes scheduler; other Hermes product-specific integrations unnecessary for ResearchFlow. These may be reconsidered independently in future, but are **not current requirements**.

**DECISION REQUIRED (D-40) — RESOLVED FOR v1 by M0-R1 (§0E.11).** A source-level feasibility assessment of the Hermes repository must precede final implementation boundaries. Components to evaluate: agent execution loop; tool registry/invocation; model/provider abstraction; context management; Skill loading/execution; memory mechanisms; session management; subagents; extensibility/plugin interfaces. For each component, document: (1) reusable, (2) adapt, (3) ResearchFlow-owned independent equivalent, (4) dependencies/coupling, (5) security/multi-tenant implications, (6) upstream licensing/attribution, (7) maintenance/upgrade strategy. **Do not assume all components should be copied or adopted.**

> **M0-R1 resolution (2026-12-11):** D-40 is **resolved for v1**. Hermes Agent v1.0.0 is adopted as the runtime; the source assessment, component decisions, licensing (MIT), security boundary (per-user sandbox), and upgrade strategy are in `audits/M0-R1-HERMES-ASSESSMENT.md`. See §0E.11.

**APPROVED ARCHITECTURAL DIRECTION (D-39).** Introduce a **ResearchFlow-owned adapter/boundary** so the upstream implementation can be replaced or upgraded without redesigning the product domain. Avoid direct coupling of ResearchFlow domain logic to unstable Hermes internals. Preserve applicable upstream license notices and attribution.

### 0E.4 D-41/D-42/D-43/D-44 — Agent identity, private Skills and hybrid memory

**APPROVED PRODUCT REQUIREMENT (D-41).** Each ResearchFlow user has an **independent Agent identity owned by the User, not by a Workspace**. Each user Agent has its own personality/behavioural configuration, personal preferences, memory, private Skills, sessions/conversation history and Agent-specific configuration. Users must not share Agent identities merely because they belong to the same Workspace; a shared Workspace does not imply a shared personal Agent.

The Agent may access Workspace resources only through **authorized ResearchFlow tools** (papers and document intelligence, hierarchical structures, tables/figures/equations/evidence, Workspace topics/knowledge, research tasks/deliverables, reports/findings, other authorized resources). Every tool invocation must enforce ResearchFlow's **server-side** authorization and tenant-isolation rules. Prompts, profile names or directory separation are not security boundaries. The Agent must never access a Workspace in which the user lacks the required active membership and permissions.

**APPROVED PRODUCT REQUIREMENT (D-42).** Skills created or customized by a user are **private to that user**. They are not automatically shared with other users, Workspace members or other Agents. The data model and authorization design must make Skill ownership explicit; at minimum, evaluate a user-owned Skill model with server-side ownership enforcement. A Skill must not become Workspace-shared merely because it was created while the user was working inside a Workspace. Skill sharing, publishing and collaborative Skill management are **outside the currently approved scope**. No automatic publishing/sharing behaviour may be invented. Data-model shape remains **PROPOSED** (`DATA_MODEL.md` §12).

**APPROVED PRODUCT REQUIREMENT (D-43) — Option C, Hybrid Memory (mandatory).** Each user Agent has two distinct memory scopes:

| Memory type | Owner | Scope |
|---|---|---|
| General personal memory | User | Shared across that user's Workspaces |
| Research memory | User + Workspace | **Isolated per Workspace** |
| Workspace knowledge | Workspace | Shared according to Workspace authorization |
| Private Skills | User | Private to that user |
| Agent sessions | User Agent | Must follow the applicable session and Workspace access boundaries |

**Global personal memory** may contain general response preferences, preferred language/explanation style, general academic/technical interests, general working preferences and user-level interaction preferences. It belongs to the User and may be used in any Workspace.

**Workspace-scoped research memory** may contain research hypotheses, project-specific decisions, findings, Workspace-specific experiences, project context/unresolved questions, Workspace-specific interpretations and research history. A user working in Workspace A must not automatically expose Workspace A research memory to the Agent operating in Workspace B, even when both Workspaces belong to the same user.

**Strict boundary.** Workspace-derived information must **not** silently become global personal memory. Promotion of Workspace-derived information into general personal memory requires an explicit, controlled operation. Automatic promotion and cross-Workspace synchronization are prohibited. The boundaries must be enforced at the **data-access and service layers**, not only through prompt instructions.

**DECISION REQUIRED (D-44).** The exact promotion/consent UX, retention periods, deletion semantics, audit events, memory-review controls, encryption/at-rest requirements and session-vs-memory boundary details. No automatic promotion or cross-Workspace synchronization is authorized; until `D-44` is decided, the safe default is **no promotion and no synchronization**.

### 0E.5 D-45/D-46 — Runtime deployment and model execution

**APPROVED ARCHITECTURAL DIRECTION (D-45).** The Agent runs on the ResearchFlow **server**, not on the end user's device. The architecture may use a **shared runtime service hosting multiple isolated user Agent instances/contexts**. It must **not** be assumed that every user needs a dedicated operating-system process or container. However, **logical and data isolation between users is mandatory**. The concrete isolation mechanism (process/worker pool, per-user context, queue partitioning, resource quotas, secrets isolation) is **DECISION REQUIRED**.

**APPROVED ARCHITECTURAL DIRECTION (D-46).** Support local/self-hosted model execution through an appropriate provider abstraction. Do not hard-code the Agent Runtime to a single model provider. Preserve the ability to evaluate/support additional providers without coupling the ResearchFlow domain layer to provider-specific APIs. **Model-selection policy is not approved** — do not invent a final per-user or per-Workspace model-selection policy; record it as **DECISION REQUIRED**.

### 0E.6 D-47 — Mandatory Agent security and data-isolation invariants

The following are **APPROVED ARCHITECTURAL REQUIREMENTS**. They are mandatory invariants, not implementation suggestions:

1. A User Agent cannot access another user's personal memory.
2. A User Agent cannot access another user's private Skills.
3. Global personal memory is shared only across Workspaces of the same User.
4. Workspace research memory is isolated by Workspace.
5. Workspace document representations cannot leak across Workspaces.
6. Qdrant retrieval must apply Workspace and document-version filters **before** similarity results are exposed.
7. Tool calls must enforce active membership and authorization **server-side**.
8. Agent prompts are **not** security boundaries.
9. Hermes profile isolation alone is **not** sufficient proof of multi-tenant security.
10. Workspace context must not be persisted into global personal memory without explicit user authorization.
11. Session retrieval must respect the same ownership and Workspace boundaries as the data used in that session.
12. Agent-generated changes to persistent research data must follow ResearchFlow's domain authorization and audit policies.

Where a required security policy is not yet defined, it is recorded as **DECISION REQUIRED** rather than invented. Detailed enforcement points are in `SECURITY_DESIGN.md` §11; the Agent architecture is in `AGENT_RUNTIME_ARCHITECTURE.md`; the proposed data model is `DATA_MODEL.md` §12.

### 0E.7 Relationship between Agent, memory, Skills and Workspace knowledge

The approved conceptual architecture is:

```text
ResearchFlow UI
      |
      v
ResearchFlow Backend / Agent API
      |
      v
ResearchFlow Agent Runtime
      |
      +---- User Agent Identity
      |       +---- Personality
      |       +---- Global Personal Memory
      |       +---- Private Skills
      |       +---- User Sessions
      |       +---- Workspace-Scoped Research Memory
      |                 +---- Workspace A Memory
      |                 +---- Workspace B Memory
      |                 +---- Workspace C Memory
      |
      +---- Hermes Core Adapter
      |       +---- Agent Loop
      |       +---- Tool Registry
      |       +---- Context Management
      |       +---- Provider Abstraction
      |       +---- Skill Integration
      |       +---- Memory Integration
      |
      +---- Authorized ResearchFlow Tools
              +---- Paper Intelligence
              +---- Hierarchical Document Retrieval
              +---- Tables / Figures / Equations
              +---- Evidence and Citations
              +---- Qdrant Retrieval
              +---- Workspace Knowledge
              +---- Research Tasks
              +---- Reports and Findings
```

This is a **conceptual model**, not an instruction to create every component immediately. Ownership and security boundaries are normative; component decomposition and implementation order are `PROPOSED`.

### 0E.8 Conflicts discovered and proposed resolution

| # | Conflict | Consequence | Proposed resolution | Status |
|---|---|---|---|---|
| 1 | ADR-010 / `D-27` choose PostgreSQL/pgvector; approved direction chooses Qdrant | Two incompatible "intended store" statements; infrastructure work could target the wrong system | Keep ADR-010/`D-27` as historical; `D-27` is **`SUPERSEDED IN DIRECTION`**; Qdrant is intended; formal ratification/retirement and topology in `D-38` | **D-27 superseded in direction; `D-38` DECISION REQUIRED**; no silent rewrite |
| 2 | ADR-001/ADR-007 favour a single database and no separate services; Qdrant is a separate service | Self-hosting/ops model and "one source of truth" wording conflict | Qdrant is a **derived, rebuildable index**, not a source of truth; PostgreSQL remains canonical; Qdrant is infrastructure like the Docling sidecar. The no-microservices principle concerns domain services. Infrastructure/ops sign-off remains `D-38` | **APPROVED DIRECTION + DECISION REQUIRED** (ops) |
| 3 | ADR-024 says "Persist ... in PostgreSQL/pgvector"; D-10b approved persistence/RRF | Store clause contradicts Qdrant direction | Retain ADR-024's persistence, independent dense/lexical, RRF, fingerprint and fallback decisions; mark only its pgvector store clause superseded in direction by D-37 | **RECONCILED, formal in `D-38`** |
| 4 | ADR-020 says "no new vector infrastructure unless a concrete retrieval need is approved" | Could be read as blocking persisted vectors/Qdrant | `D-10b` approved persisted retrieval and `D-37` approves the intended store; ADR-020's condition is satisfied in direction. No contradiction remains | **RESOLVED IN DIRECTION** |
| 5 | Phase 9 Workspace AI vs the new Agent Runtime | Duplicate assistant/agent implementations | Phase 9 remains the **Workspace AI product surface**; Agent Runtime is the **platform** that may serve it. No phase renumbering; integration is a roadmap dependency, not a merger of scopes | **RECONCILED**; sequencing in roadmap |
| 6 | `D-02` personal visibility is Workspace-scoped; global personal memory is User-scoped | "Personal" could be conflated across two different boundaries | `D-02` continues to govern Workspace content visibility. Global personal memory is User-owned and outside any Workspace; Workspace research memory is User+Workspace. No Workspace row becomes global memory | **RESOLVED — boundaries explicit** |
| 7 | ADR-014 conversations are private and Workspace-scoped; Agent sessions may span Workspaces | Cross-Workspace leakage through session history | Sessions are User-owned; any Workspace-derived turn/context is Workspace-tagged and may only be retrieved under current membership. Session retrieval must respect D-47. Exact session schema/policy | **RECONCILED; details `D-44`/`D-47` DECISION REQUIRED** |
| 8 | Document hierarchy vs `KnowledgeNode`/Topic tree and cross-paper `KnowledgeRelation` | Reusing one graph model for three different structures | Three separate structures: document-element hierarchy/relationships; research Topic tree; cross-paper Knowledge Graph. No shared node table is authorized | **RESOLVED — boundary explicit** |
| 9 | Private Skills have no existing model; Workspace sharing could be inferred | Accidental Workspace-shared Skills | User-owned Skill model with server-side ownership enforcement; sharing/publishing out of scope; schema PROPOSED | **APPROVED REQUIREMENT; schema PROPOSED** |
| 10 | Local/self-hosted Agent models vs the embedding adapter's public-HTTPS SSRF rule | Agent local model execution could be blocked or could weaken SSRF controls | Agent model transport is a separate provider path with its own explicit policy; do not weaken the embedding adapter. Local endpoint allow-listing/security | **DECISION REQUIRED** |

### 0E.9 Explicitly not authorized by §0E

No database migration; no Prisma model; no API endpoint; no UI change; no worker implementation; no Docling integration; no LLM semantic extraction; no Qdrant collection/index; no embedding generation; no Hermes code extraction/vendoring; no Agent execution loop; no memory persistence; no Skill execution; no automatic memory promotion; no automatic Skill sharing; no cross-Workspace research-memory synchronization; no cross-paper Knowledge Graph expansion; no Research Lineage implementation. These remain future implementation tasks.

**Preserved decisions:** global `Paper` identity; Workspace-owned private document representations (`D-06c`/`D-22`); Workspace isolation and composite tenant FKs (`D-07`); hybrid embedding persistence (`D-10b`); active-version retrieval (`D-25`); dependency-based retention (`D-26`); user-confirmed citation re-anchoring (`D-32`); `BackgroundTask` as the machine-executable work mechanism; `ResearchTask` as the human research-task domain; existing Knowledge Graph decisions/roadmap; Workspace authorization/membership; separation of personal and Workspace-owned data.

---

### 0E.10 M0 Agent Decision Freeze (2026-12-11)

> **Status:** decision-record amendment for the Agent implementation baseline. It does not implement or authorize runtime code, schema, migration, API, UI, worker, Hermes extraction or memory/skill execution. Canonical documents: `AGENT-ARCHITECTURE-DECISIONS.md`, `AGENT-IMPLEMENTATION-ROADMAP.md`, `AGENT-SECURITY-CONTRACT.md`.

The M0 phase resolved the remaining Agent product/architecture ambiguities and reconciled them with §0E:

| Topic | M0 resolution | Relationship to §0E |
|---|---|---|
| Agent ownership (D-41) | First release: user-owned **Personal Agents only**. A Personal Agent has no Workspace ownership column; each run is bound to one Workspace and revalidates the owner's active membership. Workspace-shared Agents are a later distinct owner type. | D-41 preserved; Workspace Agents deferred. |
| Memory (D-43) | Three scopes: **`USER`** (personal, cross-Workspace), **`USER_WORKSPACE`** (user-private, workspace-contextual), **`WORKSPACE`** (shared, deferred). D-43's “Workspace research memory” is clarified as `USER_WORKSPACE`, **not** shared Workspace memory. No automatic promotion; no cross-Workspace union. | D-43 substance preserved; naming clarified; shared `WORKSPACE` memory deferred. |
| Agent execution vs human time | `AgentRun`/`AgentStep`/`AgentToolCall`/`AgentApproval` are canonical. Agent execution is never a human `ActivitySession` and never inflates human tracked/confirmed time. Linked `Activity`/`AuditEvent` are labeled. | Consistent with M8 and D-47. |
| Task relationship | No Agent in `TaskAssignment`. `AgentRun` references `workspaceId`/`projectId`/`taskId`; the run acts under the human `runAsUserId`. Contributions become canonical through approved domain writes. | No new task model. |
| Release boundary | M9-A (core) + M9-B (read-only cited copilot) is the first usable release. Writes are M9-D and approval-gated. Autonomy is deferred. | Implements D-47 safely. |
| Hermes (D-39/D-40) | Implementation baseline is a ResearchFlow-owned bounded runtime. The Hermes adapter boundary is retained; Hermes adoption is deferred until D-40 and a security/licensing/capability/ops assessment. | **Superseded by §0E.11 (M0-R1):** Hermes Agent v1.0.0 is the runtime; D-40 resolved for v1. |
| D-44/D-45/D-46/D-47 | V1 policies are defined in `AGENT-SECURITY-CONTRACT.md`: memory retention/promotion defaults, shared-runtime isolation/quotas, provider limits, tool authorization, approval binding and audit. Cost/local-model details remain non-blocking. | Details resolved for v1; some remain deferred. |

**No schema, migration, API, UI, worker handler, dependency or environment change is authorized by §0E.10.** The implementation baseline is frozen; a change to a frozen decision requires a new decision record with conflict, rationale, affected milestones and migration impact.

---

### 0E.11 M0-R1 Hermes Adoption Correction (2026-12-11)

> **Status:** decision-record amendment. It supersedes the M0 D10 deferral and adopts Hermes as the Agent runtime. It does not implement or authorize runtime code, schema, migration, API, UI, worker, dependency, environment or Hermes integration. Canonical documents: `AGENT-ARCHITECTURE-DECISIONS.md` (M0-R1), `HERMES-INTEGRATION-ARCHITECTURE.md`, `HERMES-CUSTOMIZATION-STRATEGY.md`, `AGENT-SECURITY-CONTRACT.md`, `audits/M0-R1-HERMES-ASSESSMENT.md`.

The M0-R1 phase corrects D10 and reconciles the Hermes direction with the M0 decisions:

| Topic | M0-R1 resolution | Relationship to §0E / M0 |
|---|---|---|
| Hermes (D-39/D-40) | **Adopt Hermes Agent v1.0.0** (Nous Research, MIT, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`) as the runtime. Hermes runs as a separately deployed, per-user isolated service; ResearchFlow owns identity, Workspace authorization, domain tools, canonical persistence, approvals, audit and UI. D-40 is resolved for v1. | D-39 direction adopted; M0 D10 superseded; ADR-047 superseded by ADR-052. |
| Runtime ownership | Hermes owns the loop, provider transport, tool orchestration, session runtime, streaming, cancellation, retries and recovery. ResearchFlow does not build a parallel runtime. | Corrects M0 D10. |
| Identity/authorization | Hermes never receives DB credentials, workspace provider keys or user tokens. The ResearchFlow Tool Gateway resolves `session_id` → run → user/Workspace and authorizes every call. | Preserves D-41/D-47. |
| Isolation | One Hermes sandbox per user; profiles are not tenants; non-root/read-only root/egress allowlist/no dangerous tools. D-45's shared-runtime isolation mechanism is not used for v1; per-user isolation satisfies the requirement. | Implements D-45/D-47 for v1. |
| Persistence | PostgreSQL remains canonical; Hermes SQLite is runtime-local; events/messages are mirrored. | Preserves M0 D3/D9. |
| Skills | Curated, prompt-only ResearchFlow skills only. User-authored Hermes skills are deferred because Hermes skills can execute Python at import time. | Amends D-42/D7. |
| Memory | Built-in Hermes memory disabled; ResearchFlow `MemoryProvider` implements `USER`/`USER_WORKSPACE`; shared `WORKSPACE` deferred. | Preserves D-43/M0 D2. |
| Approvals | ResearchFlow two-phase approvals for domain writes; Hermes’ shell approval is not used for writes. | Preserves D-47/M0 D6. |
| Customization | Configuration + standalone `researchflow_hermes` plugin package on a pinned image; no fork; contract-tested upgrades. | Resolves D-40 maintenance/licensing. |

**No schema, migration, API, UI, worker handler, dependency or environment change is authorized by §0E.11.** A change to a frozen decision requires a new decision record with conflict, rationale, affected milestones and migration impact.

---

## 0F — Delivery-status reconciliation (2026-12-03)

> **Status: implementation/delivery status only — no decision is created, promoted or reopened by this section.** It aligns the decision register with the verified delivery evidence in `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md`, `P4-CLOSURE-REPORT.md`, `P5-CLOSURE-REPORT.md` and `SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md`.

### 0F.1 Research Library L1a (2026-12-02)

`LibraryResource` is the Workspace-owned catalog/access wrapper over one `WorkspacePaper`; `Paper` remains the global bibliographic identity. L1a is **`PASS` for the WORKSPACE-only release** (L1a-01–L1a-11 complete). See `SECURITY_DESIGN.md` §12, `DATA_MODEL.md` §13 and ADR-039–ADR-041.

| Scope | Decision status | Implementation status |
|---|---|---|
| `WORKSPACE` | `APPROVED` | **Implemented and verified in L1a.** All authorized ACTIVE members of the owning Workspace can access its resources; no public or cross-Workspace access; management permissions remain distinct from read and curation permissions. |
| `PRIVATE` | **Approved semantics** | **Activation blocked; not activated.** Owner-only access; no `OWNER`/`ADMIN` override; no new shared Task/Project references. Its activation requires a separate decision and security run; it is **not** the same gate as L1b. |
| `TASK_PARTICIPANTS` | **Approved with modification** | **Not implemented in L1a; reserved for L1b.** Eligible users are the union of Task Creator, Current Active Assignees and Task Manager across qualifying active Task references, evaluated at request time; access is revoked when qualifying membership, assignment, manager, reference or Task lifecycle conditions cease. Reviewers, approvers, approval electorates, Project members, task viewers, commenters and role-only `OWNER`/`ADMIN` do not independently grant access. This access policy is not task deliverable approval or voting semantics. |

- `TASK_PARTICIPANTS` semantics are settled; they are **not unresolved**. The remaining blockers are the finalized `TaskManager` representation and L1b readiness.
- A `TaskManager` representation is a hard prerequisite for L1b. The representation itself is unresolved: do not assume one manager versus multiple managers, assignment semantics or a final implementation. The approved requirement for TaskManager is distinct from its unresolved engineering representation.
- L1b is approved in principle but **`NOT READY` and `NOT AUTHORIZED TO START`**.
- References remain append-only non-granting history; `WorkspacePaper.projectId` remains a separate home filing. Archive is the only retirement. No hard delete, cross-Workspace sharing or `PRIVATE`/`TASK_PARTICIPANTS` activation exists in L1a.

### 0F.2 P4 and roadmap Phase 5 delivery status

| Workstream | Status | Detail |
|---|---|---|
| P4 | **`CLOSED WITH DOCUMENTED GATE`** | T01–T05 and T07–T08 `DONE`; T09 closure complete; **T06 `DECISION-GATED / NOT STARTED`**. No reviewer workflow, approval/electorate behaviour or multi-assignee implementation exists; `D-05b` remains deferred. |
| Roadmap Phase 5 (Reading Reports, Findings, Discussions) | **`PARTIAL`** | T5-1–T5-4 task evidence is verified, but the **Citation/Conversation substrate is absent**; citation attachment/resolution and AI-answer publishing remain **blocked**; T5-5 is gated/partial. This is not the `P5` Knowledge Graph label used in §0V; `D-12`–`D-19` remain `PROPOSED` and unimplemented. |

### 0F.3 Time Tracking (assessment only)

`SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md` is an assessment, not an adopted dependency or implementation. Solidtime is a **candidate/reference implementation** only; ResearchFlow has not integrated Solidtime or Kimai. No time-tracking schema, API, UI or deployment is approved. `UD1`–`UD13` remain unresolved.

### 0F.4 Knowledge Graph and research lineage

- `D-12`–`D-19` remain **`PROPOSED`** and unimplemented. No graph database has been adopted and **no generic `KnowledgeNode` model has been approved or implemented**; R-05 makes `Topic` the authoritative hierarchy substrate. Document-element hierarchy/relationships are a separate document-level structure, not the cross-paper graph.
- `D-21`/ADR-021 remain **`REGISTERED — NOT APPROVED`** and **`DEFERRED`**. No `DERIVED_FROM` schema, lineage UI, Project cloning or cross-Workspace lineage reference exists.

---

## 0G — T3-6 product/architecture decision approval record (2026-12-09)

> **Status: APPROVED/ACCEPTED — decision record only.** No runtime, schema,
> migration, API, UI, worker or test change is authorized or performed by this
> section. The canonical record is
> `T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md` (approved); publication
> evidence is `T3-6-FINAL-DECISION-AND-PUBLICATION-REPORT.md`.

| ID | Decision | Status | Authority |
|---|---|---|---|
| `D-T36-01` | T3-6 owns the canonical `Document`/`DocumentVersion` lifecycle; current-version selection is monotonic, success-only, and independent of embedding readiness | `APPROVED` | Product + architecture |
| `D-T36-02` | Same bytes reprocess on the same version (new `ExtractionRun`/`ChunkSet`); new bytes create a new version; idempotent unless explicitly forced; failed attempts preserve the active generation | `APPROVED` | Product + architecture |
| `D-T36-03` | Bounded scheduled (+ optional on-demand) backfill of visible WORKSPACE resources only; exclude PRIVATE/ARCHIVED; `PaperFileExtract` is not canonical; **D-31 deferred to T3-7** | `APPROVED` | Product + ops |
| `D-T36-04` | S3/MinIO required for T3-6; Vercel Blob document processing deferred to a separate storage mission (Option A); no schema change | `APPROVED` | Architecture + ops |
| `D-T36-05` | Read-only paper-scoped status contract; extraction and embedding readiness remain separate; status reads never enqueue | `ENGINEERING DESIGN — ACCEPTED` | Engineering |
| `D-T36-06` | WORKSPACE: member read, OWNER/ADMIN reprocess; PRIVATE: owner-only read/reprocess; no admin override | `APPROVED` | Product + security |
| `D-T36-07` | Minimal badge, current-version indicator, authorized reprocess action, error/retry feedback; no general redesign | `APPROVED` | Product |
| `D-T36-08` | Acceptance reworded to historical retention/addressability; Citation resolution remains T3-8 | `APPROVED` | Architecture |
| `D-T36-09` | Reuse `BackgroundTask`/idempotency/lease; advisory lock for version allocation/activation; bounded backfill; duplicate reprocess returns existing/conflict; no new queue | `ENGINEERING DESIGN — ACCEPTED` | Engineering |
| `D-T36-10` | `NO_EXTRACTABLE_TEXT` retained but never current; previous usable version stays; reprocess allowed; no new enums, no fabricated chunks | `ENGINEERING DESIGN — ACCEPTED` | Engineering |

**Scope boundaries.** T3-7 is retrieval v2; T3-8 is Citation schema/resolver; T4-4 is Conversation migration. None is implemented by T3-6. The approved T3-6 acceptance statement is: *"Historical document versions, extraction runs, chunk sets, and chunk identities remain retained and addressable after replacement or reprocessing, preserving the canonical substrate required by future citation resolution."*

---

## 0. Status semantics and how to read this document

Every decision below carries **exactly one** of these statuses:

| Status | Meaning |
|---|---|
| `APPROVED` | Explicit product-owner authorization has been granted. |
| `PROPOSED` | Fully specified and implementation-ready, but awaiting explicit confirmation. **Amendment (2026-11-22):** several decisions are now `APPROVED` — see the authoritative approval record in §0A; the original text below is preserved as history. |
| `DEFERRED` | Deliberately postponed to a named phase with a named trigger. |
| `NEEDS PRODUCT OWNER INPUT` | Cannot be finalized without an answer; a recommended default is supplied where possible. |

**Approval gate:** this document produces an internally consistent architecture contract that is *ready* for approval. It does not grant approval. Implementation of P1 must not begin until the product owner records explicit approval of the decisions in §2 and answers the open items in §15. *(P1-T10-F amendment: this is the original gate text, preserved as history. The explicit Product Owner approval and open-item answers were recorded in §0A on 2026-11-22, satisfying this gate for the P1 decisions only. No new approval is granted here.)*

**Terminology:** "PROPOSED direction" means the product direction supplied in this phase; "recommended default" means the architecture team's proposed resolution of an unspecified edge case.

**P0-T03 correction scope:** C-01 (workspace-creation principals), C-02 (private PDF and derived-artifact storage), C-03 (unshare decision horizon) and C-04 (preservation of product-owner decisions) are integrated below. §19 records the change history. **No decision was promoted to `APPROVED` in P0-T03.** *(P1-T10-F amendment: true for P0-T03 specifically. The later §0A amendment is the approval record for P1; the two statements are not contradictory once the phase is distinguished.)*

---

## 0V — Product Vision: Research Collaboration & Knowledge Management (PROPOSED v2 update)

> **Status:** `PROPOSED` product direction. This section records the product-vision update supplied for the Knowledge Graph / Workspace Intelligence workstream. It does **not** grant `APPROVED` status to any decision. Where it refines an existing decision, the decision register (§2) and change history (§19) record the relationship. All historical decisions, identifiers and statuses are preserved.

### 0V.1 What ResearchFlow is

ResearchFlow is a **Research Collaboration & Knowledge Management Platform**. It is not merely a PDF reader, a task manager, a RAG application, or a collection of research documents. The platform helps research teams to:

- Organize research knowledge.
- Collaborate on scientific papers.
- Track individual and collective research contributions.
- Discover relationships between papers, topics, findings and projects.
- Manage research activities and tasks.
- Understand what the team has learned.
- Use AI to explore and reason about the collective knowledge of a Workspace.

The **Knowledge Graph** is one of the central interfaces through which members explore and interact with their Workspace's accumulated research knowledge. It is a **functional product capability, not a decorative visualization**. The Graph, Paper Workspace, Paper AI, Workspace AI, Research Activity and Research Tasks are parts of one integrated product — not disconnected modules.

### 0V.2 P5 — Interactive Knowledge Graph & Research Intelligence (expanded scope)

P5 is **not** "add a graph table" and **not** "add a graph visualization component". It comprises four integrated subsystems plus two cross-cutting integrations (decisions D-12–D-19, §2):

1. **Knowledge Graph Engine** (§0V.3) — Workspace-scoped research entities and explicit, provenance-bearing typed relationships.
2. **Interactive Graph Visualization** (§0V.4) — a dedicated, dynamic research knowledge map for each Workspace.
3. **Research Activity & Contribution Layer** (§0V.5) — makes collective research activity visible while preserving distinct concepts and privacy.
4. **Navigation to the existing Paper Workspace** (§0V.6) — graph-to-reader navigation with preserved context; no second reading experience.
5. **Workspace AI integration** (§0V.7) — a Workspace-scoped research intelligence assistant.
6. **Research Task integration** (§0V.8) — contextual navigation to tasks, with knowledge / activity / tasks kept architecturally separate.

P5 deliverables (all `PROPOSED`):

1. Knowledge Graph data model and relationship engine.
2. Graph query and traversal APIs.
3. Interactive Workspace graph visualization.
4. Research activity and contribution integration.
5. Navigation into the existing Paper Workspace.
6. Workspace AI integration.
7. Research Task integration.
8. Authorization, provenance and evidence traceability.

### 0V.3 Knowledge Graph Engine

**Storage choice.** Implement the graph with the existing relational database (PostgreSQL + Prisma). Do **not** introduce Neo4j or another graph database unless a concrete technical limitation (traversal depth, write volume or latency that Postgres cannot meet) is documented and justifies reconsidering. This is consistent with ADR-001/ADR-007 in `ARCHITECTURAL_DECISIONS.md` and ADR-04 in `P1-T08-product-architecture-assessment.md`.

**What the graph represents.** Workspace-scoped research entities and their relationships. Illustrative node candidates: `Paper`, `Topic`, `Researcher`, `Note`, `Finding`, `Project`, `Research Task`. Illustrative relationship candidates: `RELATED_TO`, `ABOUT`, `EXTENDS`, `CONTRADICTS`, `CITES`, `STUDIED_BY`, `CONTRIBUTED_TO`, `DERIVED_FROM`, `BELONGS_TO`, `ASSOCIATED_WITH`. These are **illustrative candidates, not an approved exhaustive taxonomy** (see D-04b, deferred to P5).

**Five distinct things must not be conflated.** The architecture must distinguish: (1) research knowledge entities; (2) explicit relationships between entities; (3) user activities and events; (4) personal reading state; (5) research task execution and progress. **Do not force every activity or event into a graph node** — opening a paper or viewing a page is an activity, not necessarily a `KnowledgeNode`.

**Relationship provenance.** Every relationship carries, where applicable: `workspaceId`, relationship type, source entity, target entity, `createdById`, creation timestamp, relationship origin, and supporting evidence / explanation. The model must distinguish **human-created** relationships from **AI-suggested** relationships. AI-generated relationships must **not** silently become verified research knowledge; they remain proposals pending human review and are labelled as such.

### 0V.4 Interactive Graph Visualization

Each Workspace has a dedicated, dynamic **research knowledge map**. Expected interactions: zoom and pan; search for papers, topics, findings and members; click nodes to inspect details; highlight directly connected entities; filter by node type, relationship type, member, project/topic and time range; expand and collapse neighborhoods; navigate from one entity to related entities.

**Progressive disclosure is mandatory.** Do not display every entity and relationship simultaneously. The initial view prioritizes **papers and topics**; other entity types and activity layers become discoverable through filters and interactions. The interface must stay readable and performant as a Workspace grows (bounded depth and node counts, paginated neighborhoods, no unbounded traversal).

### 0V.5 Research Activity & Contribution Layer

A critical part of the product vision is making **collective research activity visible**: who studied a paper; who contributed annotations; who wrote notes; which findings were produced from a paper; which members contributed to a topic; which research questions were investigated; which tasks and deliverables are associated with a paper or topic.

These concepts are **distinct and must not be conflated**:

| Concept | Meaning |
|---|---|
| **ReadingProgress** | A member-specific reading state: `UNREAD`, `IN_PROGRESS`, `COMPLETED`. Maps to the existing `ReadingStateRecord` (`schema.prisma`); do not create a duplicate personal-state table. |
| **ReadingActivity** | Timestamped events describing reading interactions (opening a paper, viewing a page, selecting a passage, completing a session). An activity, not a knowledge node. |
| **Annotation** | A member's annotation at a particular paper location / passage (existing `Annotation`). |
| **Note** | A research note associated with a member and relevant research entities (new human-authored contribution; D-02 visibility applies). |
| **Finding** | A research result or observation recorded by a member or team. |
| **Contribution** | A way to represent a member's contribution to shared research knowledge — an attribution concept expressed through existing `authorId`/`ownerId` plus the Activity Feed, not a parallel copy of the contributed artifact. |

**Opening a paper must not automatically mean the member has read or completed it.** Reading/activity visibility must respect Workspace privacy policies and member permissions (D-02); do not assume every personal interaction is visible to every member. Personal reading interactions are not emitted to the shared Activity Feed; only explicitly shared contributions are (§3.4, D-08).

### 0V.6 Navigation to the Existing Paper Workspace

Clicking a **Paper** node navigates the user to the **existing paper-reading environment**. Do **not** build a separate paper-reading experience for the Graph. The existing Paper Workspace is canonical for: PDF reading; AI chat about the current paper; selecting passages/regions; drawing or marking document regions; asking AI to explain a selection; annotations; notes; shared contributions; and relevant findings from other members.

Navigation must **preserve the context from which the paper was opened**. If Paper A is entered from a Graph relationship, the Paper Workspace should be able to show why it was selected and which related entity or relationship led to it (e.g. a deep link carrying `fromEntityType`, `fromEntityId` and optional `relationshipId`). This contextual trace is authorization-checked like any other read.

### 0V.7 Workspace AI — Research Intelligence Assistant

In addition to the Paper-level assistant, ResearchFlow provides a **Workspace-level AI assistant** that understands the collective research knowledge of the current Workspace. Example questions it must be able to answer:

- What papers are available in the Mechanistic Interpretability topic?
- What have Workspace members concluded about this topic?
- Which papers have not yet been reviewed?
- Which members have worked on Sparse Autoencoders?
- What findings exist across these papers?
- Which papers support or contradict a particular finding?
- What research questions remain unresolved?
- Which topics have received little attention?
- What research tasks are currently associated with this topic?
- What has the team learned so far?

Authorized Workspace information it may use: papers and extracted content; topics and hierarchy; notes; annotations; findings; explicit knowledge relationships; member contributions; research task metadata and progress.

**Mandatory — evidence vs. AI inference.** The Workspace AI must distinguish: (1) a finding explicitly recorded by a member; (2) a conclusion synthesized from multiple research sources; (3) an AI-generated hypothesis or recommendation. It must **never** present an AI hypothesis as an established team finding. Answers provide traceable references to underlying sources whenever possible, and respect Workspace isolation, authorization and per-resource visibility (D-02, D-07, D-09).

### 0V.8 Two assistant scopes (complementary, not competing)

| Capability | Paper AI | Workspace AI |
|---|---|---|
| Knowledge scope | Current paper | Entire authorized Workspace |
| PDF content | Current paper | Relevant papers |
| Annotations | Current paper | Authorized Workspace annotations |
| Notes and findings | Current paper | Authorized collective knowledge |
| Cross-paper relationships | Limited | Full Workspace graph |
| Research tasks | Paper-related | Workspace-wide |
| Research synthesis | Paper-level | Team-level |

### 0V.9 Research Task integration — three separate layers

The Graph integrates with Research Task Management, but knowledge, activity and tasks remain separate architectural concepts:

| Layer | Answers | Examples |
|---|---|---|
| **Knowledge** | What does the Workspace know? | Papers, topics, findings, relationships |
| **Activity** | What have members done? | Who studied, annotated, contributed, reviewed |
| **Tasks** | What are members expected to do? | Assignment, priority, deadline, dependencies, deliverables, review, progress |

The Graph may visualize `Topic → Paper → Finding → Research Task → Assigned Member` and provide contextual navigation to tasks, but it **does not replace** the dedicated task management interface (D-05a). Workspace AI reasons over all three layers while preserving their semantic distinctions.

### 0V.10 Product experience and navigation

1. A member enters a Workspace.
2. The member sees the Workspace research environment.
3. The member can explore the Knowledge Graph.
4. The member discovers papers, topics, researchers, findings and tasks.
5. Clicking a paper opens the existing Paper Workspace (§0V.6).
6. Members read, annotate, discuss and use Paper AI.
7. Their authorized contributions become part of the Workspace's accumulated knowledge.
8. Workspace AI helps members understand and explore that knowledge.
9. Research Tasks organize the next actions.

### 0V.11 Relationship to earlier decisions (historical preservation)

- **ADR-006** in `ARCHITECTURAL_DECISIONS.md` (`Finding` nodes + `FindingRelation` edges, no generic node table) and **D-04a** in this document remain recorded as originally proposed. D-12 below **refines** their scope for P5: canonical typed entities remain the source of truth; the graph is a typed relational edge model plus a read-time graph projection. A generic `KnowledgeNode` is **not** adopted as the universal store for every entity type. See the trade-off analysis in §0V.12.
- **D-03a**'s generic `KnowledgeNode` direction was **not implemented**. R-05 (2026-11-26) makes `Topic` the authoritative hierarchy substrate; no generic `KnowledgeNode` model/table exists or is approved as a universal graph-node store.
- The phase numbering is historically inconsistent across documents: this document and `P1-T08-product-architecture-assessment.md` use **P5 = Knowledge Graph**; `DEVELOPMENT_ROADMAP.md` (Phase 7) and `../ARCHITECTURE_AUDIT.md` (Phase 5) use different numbers for the same capability. Phase/label mapping is recorded in §7 roadmap integration notes; no capability is removed or renamed.

### 0V.12 Relational data architecture — trade-offs and recommendation

**Evaluate.** Two candidate shapes were considered:

| Option | Description | Verdict |
|---|---|---|
| **A — Generic `KnowledgeNode` table for all entity types** | One table with `kind`, `refId`/polymorphic payload, self-`parentId`; every Paper/Topic/Finding/etc. becomes a node row. | **Not recommended as the system of truth.** Polymorphic `refId` cannot be enforced by foreign keys, duplicates canonical rows (Paper already exists), weakens referential integrity, and forces activity events into nodes. May be used only as a thin, derived **projection/index** where no canonical table exists. |
| **B — Typed relational models + a graph projection (recommended)** | Canonical entities stay in their own tables (`Paper`, `WorkspacePaper`, `Topic`, `Note`, `Finding`, `Project`, `Researcher`, `ResearchTask`, `Annotation`). A typed `KnowledgeRelation` edge table holds explicit relationships with provenance. A read-time **graph projection** maps `(entityType, entityId)` pairs to graph nodes for traversal and visualization. | **Recommended.** Consistent with the existing Prisma architecture, preserves composite-FK tenancy and idempotency patterns, avoids duplicating canonical entities, and keeps activity/reading state/tasks out of the graph node store. |

**Recommendation details (subject to D-12/D-13 approval):**

- `KnowledgeRelation` (Workspace-scoped) fields: `workspaceId`, `kind` (typed enum), `subjectType`, `subjectId`, `objectType`, `objectId`, `createdById`, `createdAt`, `origin` (`HUMAN` | `AI_SUGGESTED`), `evidence`/`explanation` (nullable), `status` (proposed/verified), plus visibility where required. Unique key on `(workspaceId, kind, subjectType, subjectId, objectType, objectId)` for idempotent rebuilds; both endpoints validated in the caller's Workspace at the API layer (the `comments/route.ts:64-72` pattern).
- Indexes/query patterns: `(workspaceId, kind, subjectId)`, `(workspaceId, objectType, objectId)`, `(workspaceId, createdAt)`. Traversal via bounded recursive CTEs with an explicit depth cap and `visited` set; 1–2 hop neighborhood queries with cursor pagination; never load the whole graph in one query.
- Canonical participation: `Paper` participates via the existing `Paper`/`WorkspacePaper` pair — **no second Paper entity**. `Finding` is canonical (P3/P5); `Topic` needs a canonical home (D-03b flat-tag migration trigger) before it can be a first-class edge endpoint. `ResearchTask` participates via D-05a entities; `Researcher` via the existing global `Researcher`/`ResearcherPaper` (workspace relevance must be explicit).
- Human vs AI: AI-suggested edges are stored with `origin=AI_SUGGESTED` and `status=proposed`, are never counted as verified knowledge, and require explicit human acceptance to become `verified`. Rebuilds must never overwrite human edges (idempotency + append-only human assertions).
- Authorization/privacy: every traversal filters by `workspaceId` and per-resource visibility (D-02); unauthorized entities are omitted (`404` semantics for direct access). Provenance and evidence are never exposed across Workspaces.

---

## 1. Executive decision summary

P1-T08 established that the dominant blocker is single-workspace application logic: authentication uses `workspaceMembership.findFirst({ where: { userId } })` (`apps/web/lib/auth.ts:19-22`) and the signed session carries only `{ userId }` (`apps/web/lib/session.ts:7-9`). This phase finalizes the product direction for five blocking decisions and retains five technical recommendations, producing a complete P1 contract.

The five product directions now frozen as **PROPOSED (awaiting confirmation)** are:

- **D-01:** any registered user may create a Workspace; creator is initial OWNER; ≥1 active OWNER always; ownership transferable; users may belong to many or zero Workspaces; no access without membership; no quotas in this phase.
- **D-02:** two visibility levels `PERSONAL` and `WORKSPACE`; personal content readable only by its author (OWNER/ADMIN get no automatic access); new content defaults to `WORKSPACE`; sharing is explicit and auditable; reversing `WORKSPACE → PERSONAL` is treated as a high-risk operation.
- **D-06:** `Paper` stays canonical; `WorkspacePaper` is the workspace association; **uploaded PDF bytes are Workspace-owned**; two Workspaces may reference one canonical Paper without sharing file objects; all file operations enforce Workspace authorization.
- **D-08:** two distinct concepts — a user-facing Activity Feed and an append-only Audit Log for security/administrative events.
- **D-09:** route-authoritative Workspace context with a session default; server-side resolution and membership re-check on every request; `404` for inaccessible Workspaces.

The five technical recommendations (D-03a, D-04a, D-05a, D-07, D-10a) are retained **PROPOSED**; no repository evidence contradicts them.

**P5 product-vision update (v2, §0V).** The Knowledge Graph phase is expanded from "typed relations between findings" into a four-subsystem product capability: a relational Knowledge Graph Engine, an Interactive Workspace Graph Visualization, a Research Activity & Contribution Layer, and navigation into the existing Paper Workspace — with Workspace AI and Research Task integration. Eight new `PROPOSED` decisions (D-12–D-19) record this direction. The recommended data model keeps canonical typed entities (including the existing `Paper`) as the source of truth and adds a provenance-bearing typed `KnowledgeRelation` table plus a read-time graph projection (§0V.12); a universal generic `KnowledgeNode` store is **not** adopted. No new decision is `APPROVED`, and no earlier decision was silently changed.

**Highest-priority security finding (D-06, corrected in P0-T03):** S3 object keys already contain `workspaceId` (`packages/storage/src/pdf-storage.ts:10-12`), but the `PaperFile` database row does not and read paths select `paper.files[0]` without workspace filtering (`app/api/papers/[paperId]/file/route.ts:23-37`). **More seriously, Blob uploads and snapshots are written with `access: "public"` and `allowOverwrite: true`** (`app/api/papers/route.ts:185-195`; `lib/pdf-snapshot.ts:113-120`), and the URL is stored on the **global** `Paper.blobUrl`. A public object is readable by anyone holding the URL regardless of application authorization; a workspace-prefixed key or a new `workspaceId` column does **not** make it confidential. As soon as P1 permits a second Workspace to save the same canonical paper, that Workspace can read the first Workspace's uploaded or pinned bytes, and a leaked URL can bypass the app entirely. **The P0-T03 contract therefore prohibits public object access outright** (private authenticated routes or tightly scoped short-lived signed URLs — §3.3, §11.4), requires migration of existing public objects and revocation of legacy public URLs (§12), and extends the rule to extracted text, parsed representations, snapshots, thumbnails and every cached or duplicated representation. **D-06 must ship in P1, not P2/P3.**

**P1 readiness:** **NOT READY** — the only blocker is approval. The contract itself is complete and implementation-oriented. *(Amendment 2026-11-22: approval granted — see §0A; readiness is now READY.)*

---

## 2. Final decision register

| ID | Decision | Status | Scope / trigger |
|---|---|---|---|
| D-01 | Workspace creation and ownership model | `APPROVED` (2026-11-22) | P1; §0A |
| D-01a | Last OWNER may not leave / downgrade / be removed | `APPROVED` (2026-11-22) | Derived from "≥1 active OWNER" invariant; §0A |
| D-01b | OWNER may transfer to an eligible member (incl. ADMIN) | `APPROVED` (2026-11-22) | Target becomes OWNER; transferor becomes ADMIN |
| D-01c | OWNER account deleted or disabled | `APPROVED` — recommended default accepted (2026-11-22) | Block deletion/demotion while last active OWNER; archive Workspace on disable; §0A |
| D-01d | Archiving and reactivation rights | `APPROVED` (2026-11-22) | Owner-only; reactivation allowed |
| D-01e | Creation quotas | `DEFERRED` | Explicitly out of this phase; trigger: abuse/cost signal |
| D-01f | Organization → Workspace layer | `DEFERRED` | Trigger: real multi-tenant customer |
| D-02 | Two-level visibility model (product semantics) | `APPROVED` (2026-11-22) | Semantics only; columns/share endpoints P2/P3; §0A |
| D-02a | Author-only reads; OWNER/ADMIN no automatic access | `APPROVED` (2026-11-22) | P2/P3 implementation |
| D-02b | New content defaults to `WORKSPACE`; backfill existing as `WORKSPACE` | `APPROVED` (2026-11-22) | Preserves current behavior; P2/P3 implementation |
| D-02c | Sharing is explicit and auditable | `APPROVED` (2026-11-22) | Emits Activity + AuditEvent; P2/P3 implementation |
| D-02d | Reversing `WORKSPACE → PERSONAL` (unshare) | `DEFERRED` | P1: no implementation. P2/P3: initial sharing may be one-way. Reverse transition deferred until ownership, references, dependent artifacts, comments and audit implications are analyzed (§3.2, §15) |
| D-02e | Per-resource visibility application | `APPROVED` (2026-11-22) | See §9; not applied indiscriminately; P2/P3 implementation |
| D-06 | Workspace-owned uploaded bytes and derived data | `APPROVED` (2026-11-22) | **P1 implementation required** |
| D-06a | Global metadata dedupe may remain | `APPROVED` (2026-11-22) | Metadata only; never byte access |
| D-06b | Private object access — public storage objects prohibited | `APPROVED` (2026-11-22) | **P1 mandatory**; Option A (authenticated route) default, §3.3/§11.4 |
| D-06c | Legacy public object/URL migration and derived-artifact isolation | `APPROVED` (2026-11-22) | **P1 migration gate**, §12 |
| D-08 | Two-log model (Activity Feed + Audit Log) | `APPROVED` (2026-11-22) | P1 schema + emission |
| D-08a | Audit events append-only, owner-readable | `APPROVED` (2026-11-22) | No update/delete API; OWNER-only (§0A) |
| D-08b | Exact retention periods | `APPROVED` — recommended default accepted (2026-11-22) | 12 months Activity / 24 months Audit / 30-day recovery; §0A |
| D-08c | Audit fate after Workspace purge | `APPROVED` — recommended default accepted (2026-11-22) | Retain redacted audit beyond purge; §0A |
| D-09 | Route-authoritative context + session default | `APPROVED` (2026-11-22) | P1; §0A |
| D-09a | `getWorkspaceContext()` contract | `APPROVED` (2026-11-22) | See §10 |
| D-09b | Worker context propagation | `APPROVED` (2026-11-22) | See §10.6; re-verify at execution |
| D-03a | Generic self-referencing `KnowledgeNode` | `APPROVED` as technical direction (2026-11-22); **RATIFIED DEVIATION (R-05, 2026-11-26): not implemented; `Topic` is authoritative** | P2; §0A. No generic `KnowledgeNode` model/table exists or is implemented. |
| D-03b | Project/collection/topic/folder taxonomy | `DEFERRED` | Trigger: P2 |
| D-04a | Typed relational `KnowledgeRelation` in PostgreSQL | `APPROVED` as technical direction (2026-11-22) | P5; §0A |
| D-04b | Predicate vocabulary / user-defined predicates | `DEFERRED` | Trigger: P5 |
| D-05a | Separate human `ResearchTask` domain | `APPROVED` as technical direction (2026-11-22) | P4; §0A |
| D-05b | Reviewers, multi-assignee, cross-workspace tasks | `DEFERRED` | Trigger: P4 |
| D-07 | Workspace-scoped records + composite tenant FKs | `APPROVED` (2026-11-22) | Technical; governs P1 migration |
| D-10a | Defer vector persistence | `APPROVED` as technical direction (2026-11-22) | P6+; §0A |
| D-10b | Embedding persistence — Option C hybrid persistence (per-Workspace chunk/document-element embeddings, independent lexical + dense retrieval, RRF, compatibility filters, lexical fallback) | `APPROVED` (2026-11-30) | Phase 3; §0D.3; ADR-024. Vector store is Qdrant per approved `D-37`; infrastructure remains `D-38` |
| D-11 | Attribution / content fate on member departure | `APPROVED` — recommended default accepted (2026-11-22) | Retain author snapshot; no cascade-delete of contributions; P3 implementation; §0A |
| D-12 | Knowledge Graph data model: typed canonical entities + `KnowledgeRelation` edges + read-time graph projection (no universal generic node store) | `PROPOSED` | Technical, P5; refines D-03a (tree-only) and D-04a; §0V.12 |
| D-13 | Relationship provenance, human vs AI-suggested separation, no silent verification | `PROPOSED` | P5; §0V.3/§0V.12 |
| D-14 | Interactive Workspace graph visualization with progressive disclosure and bounded neighborhoods | `PROPOSED` | P5; §0V.4 |
| D-15 | Research Activity & Contribution layer with distinct ReadingProgress / ReadingActivity / Annotation / Note / Finding / Contribution concepts | `PROPOSED` | P3 (semantics) + P5 (integration); §0V.5 |
| D-16 | Graph → existing Paper Workspace navigation with preserved context; no second reader | `PROPOSED` | P5; §0V.6 |
| D-17 | Workspace AI assistant with evidence/inference separation and traceable sources | `PROPOSED` | P6 (depends on P5); §0V.7 |
| D-18 | Two complementary assistant scopes: Paper AI vs Workspace AI | `PROPOSED` | P5/P6; §0V.8 |
| D-19 | Knowledge / Activity / Task layer separation with Graph-to-task contextual navigation | `PROPOSED` | P4 + P5; §0V.9 |
| D-20 | Archived Project lifecycle and retrieval semantics (Option A: readable, authorized-retrievable, hidden from active pickers, no new filings, records/links preserved, membership/visibility-authorized) | `APPROVED` (2026-11-30) | P2; §0B; `PHASE-2-CLOSURE-AUDIT.md` §5.5 |
| D-21 | Derived Research Projects / Research Lineage (`DerivedProject --DERIVED_FROM--> SourceProject`) | `DEFERRED` — registered for future design, not approved for implementation | Future capability; design/approval phase required; `FUTURE-RESEARCH-LINEAGE.md`, ADR-021 |
| D-22 | Document representations are Workspace-owned; `Paper` remains global bibliographic identity | `APPROVED` (2026-11-30) | Phase 3; §0D.2; ADR-022; `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §4 |
| D-23 | Citation coordinate and resolution standard (1-based page, code-point offsets, PDF-point bbox + rotation, pinned snapshot) | `APPROVED` (technical — engineering architecture, 2026-11-30) | Phase 3; §0D.7; ADR-023; report §8. Not a Product Owner decision |
| D-24 | Document versioning and extraction generations (immutable versions/runs/pages/chunks, active pointers) | `PROPOSED` (technical; roadmap-authorized) | Phase 3; report §5–§6. Not a T3-0 gate dependency |
| D-25 | Retrieval defaults to current active document versions; historical citations resolve separately | `APPROVED` (2026-11-30) | Phase 3; §0D.4; ADR-026; report §9 |
| D-26 | Historical version retention — dependency-based retention | `APPROVED` (2026-11-30) | Phase 3; §0D.5; ADR-027; report §6.3. Permanent deletion/erasure/Workspace deletion remain future lifecycle decisions |
| D-27 | Vector store = PostgreSQL/pgvector, exact filtered scan first | `SUPERSEDED IN DIRECTION` by `D-37` (Qdrant, approved 2026-11-30); never approved/implemented; formal retirement in `D-38` | Historical Phase 3 proposal; ADR-010/ADR-024 store clause; report §7.5 is historical |
| D-28 | Reuse `BackgroundTask`; no second `ExtractionJob` queue | `PROPOSED` (technical) | Phase 3; ADR-025; report §5.1 |
| D-29 | Docling sidecar with unpdf page-aware fallback | `PROPOSED` (technical) | Phase 3; report §5.5 |
| D-30 | Cross-Workspace binary dedupe | `DEFERRED` | Future; never implies global content authorization |
| D-31 | Legacy `PaperFileExtract` retrieval bridge | `PROPOSED` (migration) | Phase 3; report §9.3 |
| D-32 | Superseded-citation UX and explicit, user-confirmed re-anchor | `APPROVED` (2026-11-30) | Phase 4/5; §0D.6; ADR-028; report §8.5 |
| D-33 | Hierarchical Paper Intelligence: arbitrary-depth structured representation, typed relationships, preserved evidence, LLM-optional enrichment, progressive Agent retrieval | `APPROVED PRODUCT REQUIREMENT` (2026-11-30) | Document Intelligence; §0E.1; ADR-029/030/037; schema is `PROPOSED` |
| D-34 | Document hierarchy and element relationships are canonical relational data; Qdrant is a derived index | `APPROVED ARCHITECTURAL DIRECTION` (2026-11-30) | §0E.1; `DATA_MODEL.md` §12 is `PROPOSED`; no migration authorized |
| D-35 | Extraction is separate from LLM semantic enrichment; provenance and epistemic status retained; LLM never replaces original text | `APPROVED ARCHITECTURAL DIRECTION` (2026-11-30) | §0E.1; ADR-030 |
| D-36 | Structure-aware representations/embeddings; per-element representation selection; compatibility and provenance | `APPROVED ARCHITECTURAL DIRECTION` (policy); `PROPOSED TECHNICAL DESIGN` (which representations get embeddings) | §0E.1/§0E.2; ADR-032 |
| D-37 | Qdrant is the intended vector store; pgvector is not the approved vector store; PostgreSQL remains canonical | `APPROVED ARCHITECTURAL DIRECTION` (2026-11-30) | §0E.2; ADR-031; conflict with ADR-010/`D-27` recorded; `D-38` required |
| D-38 | Qdrant collection topology, sync/re-index responsibilities, failure behaviour, infra sign-off and formal retirement of ADR-010/`D-27` | `DECISION REQUIRED` (technical/infrastructure) | §0E.2; no Qdrant implementation authorized |
| D-39 | Hermes-based Agent Runtime: adopt Hermes v1.0.0 as the runtime foundation, deployed as a per-user isolated service behind the ResearchFlow Tool Gateway; exclude Hermes product surfaces | `APPROVED ARCHITECTURAL DIRECTION` (2026-11-30); **adopted by M0-R1 (2026-12-11)** | §0E.3, §0E.11; ADR-033/ADR-052; excluded Hermes product features recorded |
| D-40 | Source-level Hermes component reuse/adaptation/licensing/maintenance assessment and final component boundaries | `RESOLVED FOR v1` (M0-R1; see `audits/M0-R1-HERMES-ASSESSMENT.md`; ongoing upgrade strategy) | §0E.3, §0E.11; must precede implementation |
| D-41 | Independent per-user Agent identity, owned by the User rather than a Workspace | `APPROVED PRODUCT REQUIREMENT` (2026-11-30) | §0E.4; ADR-034 |
| D-42 | Private user-owned Skills with server-side ownership enforcement; no automatic Workspace sharing | `APPROVED PRODUCT REQUIREMENT` (2026-11-30) | §0E.4; schema `PROPOSED` in `DATA_MODEL.md` §12 |
| D-43 | Hybrid memory — Option C: User-scoped global personal memory + Workspace-scoped research memory | `APPROVED PRODUCT REQUIREMENT` (2026-11-30) | §0E.4; ADR-034; enforcement is mandatory |
| D-44 | Memory promotion/consent UX, retention, deletion, audit, encryption and session/memory boundary details | `DECISION REQUIRED` | §0E.4; safe default is no promotion and no cross-Workspace sync |
| D-45 | Agent Runtime runs server-side; shared service with isolated user contexts; not per-user OS process by assumption | `APPROVED ARCHITECTURAL DIRECTION` (2026-11-30); isolation mechanism `DECISION REQUIRED` | §0E.5; ADR-035 |
| D-46 | Provider abstraction and local/self-hosted model execution; no hard-coded provider | `APPROVED ARCHITECTURAL DIRECTION` (2026-11-30); model-selection policy `DECISION REQUIRED` | §0E.5; ADR-036 |
| D-47 | Agent security/tool-authorization invariants; prompts are not security boundaries; server-side tenant enforcement | `APPROVED ARCHITECTURAL REQUIREMENT` (2026-11-30); detailed policies `DECISION REQUIRED` | §0E.6; `SECURITY_DESIGN.md` §11; ADR-038 |

**T3-6 decision set (`D-T36-01`–`D-T36-10`) — APPROVED/ACCEPTED 2026-12-09; see §0G and `T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md`.**

**APPROVED decisions:** D-01, D-01a–d, D-02, D-02a–c/e, D-06, D-06a–c, D-07, D-08, D-08a–c, D-09, D-09a–b and technical D-03a/D-04a/D-05a/D-10a — approved 2026-11-22, see §0A. D-11's recommended default was accepted. **D-20 approved 2026-11-30, see §0B.** **D-22, D-10b, D-25, D-26 and D-32 approved 2026-11-30, see §0D.** **D-23 approved as a technical standard (engineering architecture, 2026-11-30), see §0D.7.** **D-37 approved as an architectural direction (Qdrant is the intended vector store, 2026-11-30), see §0E.2.** **Still not approved:** D-12–D-19 (P5/P6 vision additions), D-21 (registered future capability, `DEFERRED`), D-24/D-28/D-29/D-31 (technical proposals), D-30 (`DEFERRED`), D-38 (`DECISION REQUIRED`, Qdrant infrastructure) and all other `DEFERRED` decisions. **D-27 is `SUPERSEDED IN DIRECTION` by D-37, not approved.** The Phase 3 decision gate is **PASS** for T3-0 and T3-1 is authorized; the technical/Qdrant proposals do not become Product Owner decisions. **D-03a's generic `KnowledgeNode` direction was not implemented; R-05 makes `Topic` authoritative and no generic `KnowledgeNode` exists.** See §0D, §0E, §0F and `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`.

**2026-11-30 Document Intelligence / Agent Runtime update:** `D-33` and `D-41`–`D-43` are **APPROVED PRODUCT REQUIREMENTS**; `D-34`–`D-37`, `D-39`, `D-45` and `D-46` are **APPROVED ARCHITECTURAL DIRECTIONS**; `D-47` is an **APPROVED ARCHITECTURAL REQUIREMENT**. `D-38`, `D-40`, `D-44` and the unresolved mechanism/policy portions of `D-45`–`D-47` are **DECISION REQUIRED**. The schema in `DATA_MODEL.md` §12 and the representation-selection choices under `D-36` are **PROPOSED TECHNICAL DESIGNS**, not approved. **Qdrant is the intended vector store (`D-37`); `D-27`/ADR-010's pgvector store choice is not approved and awaits formal retirement in `D-38`.** See §0E, `AGENT_RUNTIME_ARCHITECTURE.md`, `QDRANT_ALIGNMENT.md`, `DOCUMENT_INTELLIGENCE.md` and `AI_RAG_ARCHITECTURE.md`. **M0-R1 (2026-12-11): D-40 is resolved for v1; see §0E.11.**

---

## 3. Product-owner decisions and rationale

### 3.1 D-01 — Workspace creation and ownership (`PROPOSED`)

**Frozen direction.** Any registered user may create a Workspace. The creator becomes its initial OWNER. A Workspace must always have at least one *active* OWNER. Ownership may be transferred explicitly to another eligible member. A user may belong to multiple Workspaces and may exist without belonging to any. Users without membership cannot access Workspace resources. No Workspace quotas in this phase.

**Why it matters.** This reverses v1's invitation-only recommendation. It means `/bootstrap` can no longer be the only creation path: it remains the first-install path for self-hosted deployments, but `POST /api/workspaces` must be available to every authenticated user. It also makes the zero-workspace state a normal state, so the dashboard layout's current unconditional redirect to `/login` when `getCurrentUser()` returns null (`app/(dashboard)/layout.tsx:7-12`) must become a redirect to an onboarding page that offers "create a workspace" / "join with an invitation".

**Principal taxonomy for creation authorization (C-01).** The authorization matrix in §8 distinguishes three principals that were previously conflated:

| Principal | Definition | May create a Workspace? | May access an *existing* Workspace's resources? |
|---|---|---|---|
| `U` — unauthenticated | no valid signed session | **No** — `401` | No — `401` |
| `V` — authenticated visitor | valid session, **zero** Workspace memberships (first user, or user who left all Workspaces) | **Yes**, per D-01; creation requires no pre-existing membership and no resolved Workspace context | No membership exists, so no resource is accessible; onboarding must render without calling `getWorkspaceContext()` successfully |
| `N` — authenticated non-member of a *particular* Workspace | valid session, member of one or more other Workspaces | **Yes** — non-membership of workspace X does not forbid creating workspace Y | **No** for that particular Workspace — `404` on read and write |

Creating a Workspace therefore never requires membership in an existing Workspace; it requires only a valid session. Conversely, non-membership in workspace X remains a hard barrier to X's resources. The onboarding/bootstrap flow (`/onboarding`, `/bootstrap`, `POST /api/workspaces`, `GET /api/workspaces`) must be explicitly exempt from Workspace-context resolution (§10.2, §11.3).

**Alternatives considered.** (A) self-serve [chosen direction]; (B) invitation-only (v1 proposal); (C) organization hierarchy. Self-serve maximizes solo-researcher onboarding; its cost is tenant sprawl, accepted for this phase because quotas are explicitly deferred (D-01e). Organization hierarchy is deferred (D-01f).

**Security / multi-tenancy.** Creating a workspace grants privileges **only inside that workspace**; the creator must not gain any cross-workspace capability. The ≥1-active-OWNER invariant must be enforced transactionally on every role change, removal, transfer, deletion and account disable. A user with no membership resolves to no context; every API must return `401`/`404` rather than falling back to another workspace.

**DB / API.** Add `Workspace.status` (`ACTIVE|ARCHIVED`), `Workspace.deletedAt`, `Workspace.createdById`, optional `Workspace.slug`; add `WorkspaceMembership.status` (`ACTIVE|DISABLED`) to represent "active OWNER"; add ownership-transfer operation. Existing `@@unique([workspaceId,userId])` (`schema.prisma:130`) is retained. APIs listed in §11.

**UX.** Onboarding empty state with "Create workspace" and "Join with invitation"; workspace switcher in `AppShell` (currently five flat tabs, `components/app-shell.tsx:9-18`); workspace settings with archive/delete/transfer; "no access" page for deep links.

**Edge cases (as required by this phase):**

| Edge case | Proposed behavior | Status |
|---|---|---|
| Last OWNER attempts to leave | Rejected. "≥1 active OWNER" invariant. | `PROPOSED` |
| Last OWNER downgrades own role | Rejected. Must transfer OWNER first. | `PROPOSED` |
| OWNER transfers to another member | Allowed if target is an active member. Target becomes OWNER; transferor becomes ADMIN (or retains OWNER if a co-owner exists and they choose to). Atomic swap. | `PROPOSED` |
| OWNER transfers to an ADMIN | Allowed — ADMIN is an eligible member. Emit `OWNERSHIP_TRANSFERRED`. | `PROPOSED` |
| OWNER account deleted | Block deletion while it is the sole active OWNER of any Workspace. If co-owners exist, delete membership and emit audit. | `NEEDS PRODUCT OWNER INPUT` |
| OWNER account disabled | Disabled owner does not count as active. Workspace with zero active owners becomes **read-only** and enters an administrative recovery state; propose auto-archive. | `NEEDS PRODUCT OWNER INPUT` |
| Archived Workspace reactivated | Yes — OWNER only; `status` returns to `ACTIVE`; no data loss during archival. | `PROPOSED` |
| Who can archive / soft-delete | OWNER only. Requires typed confirmation for soft delete. | `PROPOSED` |

**Consequences of postponing approval:** every P1 endpoint's creation/authorization rule and the onboarding redirect are ambiguous; implementing before approval encodes assumptions in the most security-sensitive layer.

---

### 3.2 D-02 — Personal versus Workspace visibility (`PROPOSED`)

**Frozen direction.** Two visibility levels: `PERSONAL` and `WORKSPACE`. Personal content is readable only by its author; Workspace OWNER and ADMIN must not automatically gain access. New content defaults to `WORKSPACE`, preserving current collaborative behavior. Sharing Personal content requires an explicit user action and is auditable. Reversing `WORKSPACE → PERSONAL` must be treated carefully because other members may have consumed or referenced the content.

**Why it matters.** Today "personal" is a cookie lens: "a lens, not a permission: nothing is hidden from the team" (`apps/web/lib/view-mode.ts:4-8`); the API returns all annotations and filters in JS (`annotations/route.ts:82-99`). The product direction reverses this. The decision fixes the *semantics*; its physical implementation is phased (see below).

**Alternatives considered.** (A) keep all shared — rejected; (B) visibility field with author-only reads [chosen]; (C) admin override — explicitly rejected by the direction; (D) separate tables — rejected as duplicative.

**Security / multi-tenancy.** `PERSONAL` means *personal within a Workspace*: the row still carries `workspaceId`. Visibility must be enforced in the Prisma `where` clause on every read, never as a post-fetch or cookie filter. Unauthorized reads return `404`. Background jobs (digest, notifications, graph traversal) must honor visibility. The existing moderation helpers `canDeleteAnnotation`/`canModifyComment` grant OWNER/ADMIN rights over **any** annotation/comment (`packages/core/src/permissions.ts:28-44`) — this **contradicts** author-only personal reads and must be narrowed (see §5.2).

**DB / API.** Add `visibility`, `ownerId`, `sharedAt` only to resources in §9 that need them. Index `(workspaceId, visibility, ownerId)`. Share operation emits Activity (`CONTENT_SHARED`) and AuditEvent. Unshare is not implemented in P1 (D-02d).

**Phasing (explicit):** product semantics are frozen now; the visibility columns and share endpoints are implemented in **P2/P3**, triggered by the collaborative-workspace phase. P1 must keep current all-shared behavior, add no new post-fetch "mine" logic, and keep the `paper_viewer_view` cookie as a UI-only filter until P3. P1 migrations must remain additive so the later columns need no backfill surprise.

**Unshare scope clarification (C-03).** The deferred reverse transition must not be read as a permanent product decision:

1. **P1:** no implementation of `PERSONAL` visibility and no sharing transitions of any kind, unless separately and explicitly approved. The product direction is recorded, not built.
2. **P2/P3:** `PERSONAL` visibility and the explicit `PERSONAL → WORKSPACE` share action may be introduced per the roadmap. The initial sharing implementation **may be one-way**; that is a permitted scope for the first release, not a permanent rule.
3. **Reverse transition `WORKSPACE → PERSONAL`:** `DEFERRED`, with trigger "product owner requests unshare". Before implementation, the team must analyze ownership semantics, existing references from other members, dependent artifacts (comments, replies, links, knowledge relations, task deliverables), audit-event implications, and a reference-invalidation policy.
4. If a product owner later confirms that one-way sharing is the permanent product rule, D-02d may be closed as a product decision; until then it remains `DEFERRED`. The absence of an unshare button in P2/P3 is an interim scope limitation, not approval of a permanent policy.

**Per-resource behavior:**

| Resource | Behavior under D-02 | Why |
|---|---|---|
| Annotations | `visibility` PERSONAL/WORKSPACE; default WORKSPACE; author-only personal reads | Core personal contribution |
| Notes | Same as annotations | New human-authored contribution (P2) |
| Research findings | Same as annotations | New human-authored contribution (P2) |
| Comments | No independent visibility field: inherits the root thread/annotation visibility; replies to a PERSONAL annotation are restricted to its author | Avoids contradictory thread states; prevents reply-based disclosure |
| Reading progress | Intrinsically personal: `ReadingStateRecord` already has `(workspaceId,paperId,userId)` unique key (`schema.prisma:462-475`); **no visibility field needed** | Ownership is structural |
| Chat conversations | Intrinsically personal but currently **missing `workspaceId`** (`schema.prisma:289-298`); must gain workspace scoping in P1; no visibility field needed | Structural ownership, but tenancy gap must be fixed |
| Uploaded files | **No per-item visibility** — Workspace-owned by D-06, not author-private | D-06 explicitly makes bytes Workspace-owned; a "private to author" upload is out of scope |
| Future hierarchy nodes | Use the R-05 `Topic` substrate; no generic `KnowledgeNode` | Topic is the authoritative tree; any personal/shared classification follows its approved model |

**Consequences of postponing approval:** P2/P3 cannot design the share flow or the visibility-filtered queries; moderation rules cannot be reconciled.

---

### 3.3 D-06 — Uploaded PDF ownership (`PROPOSED`, P1 implementation required)

**Frozen direction.** `Paper` remains the canonical bibliographic entity. `WorkspacePaper` represents the Paper↔Workspace relationship. Actual uploaded PDF bytes are Workspace-owned. Two Workspaces may reference the same canonical Paper without sharing access to their uploaded file objects. File retrieval, download, preview, deletion and replacement enforce Workspace authorization.

**Investigation of current storage semantics (read-only):**

| Surface | Current behavior | Evidence |
|---|---|---|
| S3 object key | Already workspace-prefixed: `workspaces/${workspaceId}/papers/${paperId}/files/${sha256}.pdf` | `packages/storage/src/pdf-storage.ts:10-12`; `app/api/papers/route.ts:168`; `download/route.ts:56-60` |
| S3 metadata row | `PaperFile(paperId, objectKey, …)` has **no `workspaceId`** | `packages/db/prisma/schema.prisma:364-377` |
| S3 read path | `prisma.paper.findUnique({include:{files:{take:1,orderBy:createdAt desc}}})` then streams `files[0].objectKey` after `canAccessPaper` | `app/api/papers/[paperId]/file/route.ts:19-37,74-80` |
| Blob (production default) | Key `papers/${paperId}/${sha256}.pdf`, `access: "public"`, `allowOverwrite: true`; URL stored on **global** `Paper.blobUrl` | `app/api/papers/route.ts:185-195`; `lib/pdf-snapshot.ts:114-120` |
| Blob read path | Global `paper.blobUrl` proxied after `canAccessPaper` | `file/route.ts:39-67` |
| Derived text | `PaperFileExtract(paperId @unique, textContent)` global | `schema.prisma:300-308` |
| Cleanup | Blob cleanup enumerates snapshots by `paperId` globally | `lib/pdf-snapshot.ts:164-223` |

**Conclusion (C-02):** physical S3 separation exists, but the metadata and read paths do not enforce it; Blob storage is **fully global and publicly readable**. Two Workspaces saving the same DOI currently **do** share bytes, and a public Blob URL can be fetched by anyone who obtains it, with or without application authorization. This is a critical cross-tenant disclosure risk the moment P1 enables multiple Workspaces. **Changing the storage key or adding a `workspaceId` column alone does not solve it** — confidentiality comes from the storage access model plus server-side authorization, not from key naming.

#### 3.3.1 Mandatory storage access model — public object access is prohibited

**Absolute rule:** no Workspace-owned PDF byte, derived artifact or cached representation may ever be stored with public/unauthenticated object access. Existing `access: "public"` calls in `app/api/papers/route.ts:190` and `lib/pdf-snapshot.ts:115` are **non-conforming** and must be removed in P1. A deployment that cannot satisfy this requirement must not enable multi-Workspace operation.

Either of the following models is acceptable (both may coexist for different backends):

| Model | Requirements |
|---|---|
| **Option A — private storage + authenticated application routes** | Objects are created with private/default-deny access (S3 bucket policy denies anonymous `GetObject`; Blob store has no public read). Every read goes through an application route that authenticates the session, resolves `getWorkspaceContext()`, verifies the object's `ownerWorkspaceId` equals the context Workspace, and only then streams bytes from private storage. No storage URL is ever returned to the client. This is the **preferred default** for self-hosted S3/MinIO. |
| **Option B — private storage + short-lived signed URLs** | Objects remain private. A signed URL is generated only **after** server-side authentication, Workspace-context resolution, membership/role check and object-ownership check. Expiration must be short and explicitly documented — **recommended 5 minutes, maximum 15 minutes**. The URL must be single-purpose (one object, read-only), must not be persisted as a permanent resource identifier in any database column, must not be logged, and must not be embedded in long-lived pages. Any leak of a signed URL expires quickly; a revoked member cannot mint a new one. |

Signing keys and storage credentials remain server-only. Signed URLs are never stored in `Paper.blobUrl`, `WorkspacePaper.blobUrl`, task payloads, activity/audit metadata or caches. `safeFetchUrl` (`lib/safe-fetch-url.ts:1-19`) must still validate any server-side outbound fetch of such URLs.

#### 3.3.2 Covered operations and artifacts

Every item below must be private and Workspace-authorized — not just the original upload:

| Operation / artifact | Required protection |
|---|---|
| Original PDF upload | Private write; `ownerWorkspaceId` set from server context; no public URL produced |
| PDF preview (`file` route) | Authenticated route (A) or short-lived signed URL (B); object ownership checked |
| PDF download / first-download-from-arXiv (`download` route) | Same; the downloaded object is private to the requesting Workspace |
| PDF replacement | Only the owning Workspace's OWNER/ADMIN may replace; old private object version invalidated/deleted |
| PDF deletion | Only the owning Workspace's OWNER/ADMIN may delete; note **no file-deletion route exists today** (`remove/route.ts:10-35` only archives `WorkspacePaper`) — P1 must add one |
| Extracted text (`PaperFileExtract`, `paper-text.ts:105-119`) | Cache keyed by `(ownerWorkspaceId, paperId, sha256)`; no lookup by bare `paperId`; private access |
| Parsed document representations / chunk lists | Same ownership key; no cross-Workspace cache hits |
| Pinned snapshots (`pdf-snapshot.ts:83-145`) | Private objects, workspace-scoped keys and metadata; `ensurePdfSnapshot` must receive and verify the context Workspace |
| Thumbnails, area images and any rendered page images | Private objects with the same ownership rule; no public data URLs served from shared rows |
| Any cached or duplicated representation (CDN, Blob, S3, in-memory) | Cache key includes `ownerWorkspaceId`; response `Cache-Control: private, no-store`; no shared cache entry can serve two Workspaces |

Derived artifacts must be invalidated when the owning Workspace's source PDF is replaced or deleted, so a stale private copy cannot outlive its authorization.

#### 3.3.3 Data-model and read-path implications (P1)

1. Add `PaperFile.ownerWorkspaceId` (nullable first) or introduce `WorkspacePaperFile`; index `(ownerWorkspaceId, paperId)` and `sha256`.
2. Change all file reads to select `files` filtered by `ownerWorkspaceId = context.workspaceId`; never `files[0]` globally. Apply to `file`, `download`, `proxy-pdf`, `arxiv-pdf`, preview and chat/text paths (`lib/paper-text.ts:70-119`, whose own comment states the caller must verify Workspace membership because it looks up by `paperId` only).
3. Change Blob keys to `workspaces/${workspaceId}/papers/${paperId}/${sha256}.pdf`, create objects with **private** access, and store only an opaque per-workspace reference on `WorkspacePaper.blobUrl` (new additive column) — never a permanent public URL. Keep global `Paper.blobUrl` only as a deprecated read path during migration; stop writing to it.
4. Scope derived data (`PaperFileExtract`, parsed text, snapshots, thumbnails) by `ownerWorkspaceId` and include it in the ownership check; a cached extraction of a private upload must never be readable from another Workspace.
5. Enforce ownership on replace/delete/revoke: only the owning Workspace's OWNER/ADMIN may replace or delete its object; canonical `Paper` rows are never deleted by a Workspace's file deletion.
6. `findLibraryDuplicate` may continue to dedupe canonical **metadata** across Workspaces — metadata dedupe is acceptable, byte sharing and shared cache entries are not (D-06a).

#### 3.3.4 Migration of existing public objects (mandatory, P1)

1. **Identify:** enumerate every publicly accessible object and every persisted public URL — Blob objects written with `access: "public"` from uploads (`app/api/papers/route.ts:185-195`) and snapshots (`lib/pdf-snapshot.ts:113-120`), S3 objects with bucket-level public read, all `Paper.blobUrl` values, and every derived/cache reference.
2. **Migrate:** copy each public object to a private, workspace-owned key under the new model; derive `ownerWorkspaceId` from the S3 key prefix, the uploader's deterministic default Workspace, or operator assignment. Re-point metadata to the private object. Cross-Workspace duplicates are copied per Workspace — never reused.
3. **Revoke/invalidate:** delete or make private the old public objects where the storage API allows (`del()` at `lib/pdf-snapshot.ts:224` must be extended to all legacy URLs); clear legacy public URLs from `Paper.blobUrl` and all caches; rotate signing/access credentials if a public URL may have leaked.
4. **Old URLs cannot bypass the new model:** any request arriving with a legacy public URL must be rejected — the application resolves objects by `(ownerWorkspaceId, objectKey/reference)`, never by a raw stored URL. Direct storage access to legacy objects must be denied at the bucket/store policy layer. CDN and browser caches must be invalidated or keyed so a cached public response cannot be served after migration.
5. **Validate isolation across two Workspaces:** with two Workspaces saving the same canonical Paper, assert that each can read only its own object, that neither can read the other's by paperId, by legacy URL, or through extracted text/snapshots, and that public anonymous access to every migrated object fails.

**Rollback limitation:** public URLs already issued cannot be un-exposed retroactively; treat every pre-migration public URL as compromised and revoke it. Restoring a pre-migration snapshot would restore public access and is therefore prohibited after cutover.

---

### 3.4 D-08 — Activity Feed and Audit Log (`PROPOSED`)

**Frozen direction.** Keep two distinct concepts: an **Activity Feed** for research/collaboration events (user-facing: paper added, annotation created, note shared, task completed) and an **Audit Log** for security-sensitive/administrative events (membership, role, ownership, Workspace deletion, invitation lifecycle, sensitive visibility changes).

**Specification:**

| Aspect | Activity Feed | Audit Log |
|---|---|---|
| Storage | Existing `Activity` table (`schema.prisma:530-545`) | New `AuditEvent` table (additive in P1) |
| Ownership / scope | `workspaceId` + `actorId`; workspace-scoped | `workspaceId` + `actorId`; workspace-scoped |
| Target reference | `resourceType`, `resourceId` only — never content | `targetType`, `targetId` only — never content |
| Metadata | `sanitizeMetadata()` — flat scalars, ≤20 keys, ≤200 chars/value, ≤4096 bytes, sensitive key names dropped (`lib/background/sanitize.ts:6-35`) | Same sanitizer; additionally forbid body/content/quote/path fields |
| Emitted by | Mutations in collaboration/task flows (P2/P3/P4); membership changes from P1 | Membership/role/ownership/invitation/Workspace lifecycle/credential changes/visibility sharing from P1 onward |
| Immutability | Not immutable; may be pruned | **Append-only** — no update/delete API; DB role should deny UPDATE/DELETE where supported |
| Access | All Workspace members (`app/api/activities/route.ts:21-43`) | OWNER (and ADMIN only if product owner approves — recommended: OWNER only) |
| Retention | Recommended default: 12 months, operational cleanup | Recommended default: 24 months; exact period **NEEDS PRODUCT OWNER INPUT** |
| Deleted user | Actor retained as an immutable snapshot (id + name at event time); no FK cascade that erases history | Same snapshot rule |
| Deleted Workspace | Feed rows soft-deleted with Workspace, purged with it | **NEEDS PRODUCT OWNER INPUT**: recommended to retain redacted audit beyond Workspace purge (denormalized `workspaceName` snapshot, `workspaceId` nullable) |
| Personal content | Do **not** emit Activity for PERSONAL content; emit the share event when it becomes WORKSPACE | Sharing itself is the auditable event |

**Do not implement event infrastructure in this phase** — this section is the contract for P1/P3 implementation.

---

### 3.5 D-09 — Workspace context (`PROPOSED`)

**Frozen direction.** Hybrid: route-authoritative Workspace context + session default Workspace. Workspace URLs identify the Workspace; the route value is authoritative. The session stores the last-selected Workspace only as a default navigation context and never overrides an explicit route. Every request resolves context server-side and re-checks membership and role. Client-supplied Workspace identifiers are never trusted without server-side authorization. Inaccessible Workspaces return `404`. Endpoints without an explicit Workspace route may use the session default only where their contract permits it.

**Rationale.** Today tenancy comes from an unordered `findFirst` (`auth.ts:19-22`) and a `{userId}`-only signed cookie (`session.ts:7-9`). The hybrid keeps deep-link correctness while preserving a low-friction default for `/` and legacy form-post routes.

**Alternatives.** Session-only (ambiguous links, stale context), route-only (broad refactor, no default), explicit API parameter (IDOR risk), hybrid [chosen].

**Security.** Route value wins always; membership re-checked every request; `404` for non-members; switching re-validates and clears per-workspace UI state (`paper_viewer_view`, `lib/view-mode.ts:16`). Session payload gains only `defaultWorkspaceId` — it is a hint, never an authorization source.

**DB / API.** No new tenancy table. Optional `Workspace.slug` for friendly URLs. Central `getWorkspaceContext()` (§10). `getCurrentUser()` delegates to it; direct `findFirst` by `userId` is forbidden and enforced by a repository-wide test.

**UX.** Switcher in shell; deep-linkable `/w/[workspaceId]/…`; `/onboarding` for zero-workspace users; "no access" page for unauthorized deep links.

---

## 4. Technical architecture decisions

The following are retained **PROPOSED** technical recommendations. No repository evidence contradicts them. They are *not* `APPROVED` — this phase is not explicitly authorized to approve technical recommendations. They remain distinct from the product decisions in §3. *(P1-T10-F amendment: this paragraph describes the original P0-T03 phase and is preserved as history. §0A subsequently approved D-03a/D-04a/D-05a/D-10a "as technical direction" with scope confined to their named future phases; the §4 table below retains its historical `PROPOSED` labels. **R-05 (2026-11-26) later ratified a deviation: D-03a's generic `KnowledgeNode` was not implemented and `Topic` is authoritative.** No P5/P6 decision was promoted.)*

| ID | Status | Problem solved | Why appropriate | Alternatives considered | Trade-offs | Boundaries / dependencies / migration |
|---|---|---|---|---|---|---|
| **D-03a** Generic self-referencing `KnowledgeNode` | `PROPOSED` (historical; R-05 deviation — not implemented) | No hierarchy exists; topics are flat tags (`lib/topics.ts:5-21`) | One substrate lets Tree and Graph project the same entities without duplication | `parentId` per concrete type; materialized path; closure table | Polymorphic payload validation; recursive-query cost | P2 only. New table with `workspaceId`, `parentId` self-FK, `kind`, `ownerId`, `visibility`, `position`; index `(workspaceId,parentId)`; cycle prevention. Depends on D-07, D-02. |
| **D-04a** Typed relational `KnowledgeRelation` in PostgreSQL | `PROPOSED` | No typed edges for supports/contradicts/contains | Postgres has composite FKs and recursive CTEs; no measured need for a graph DB | JSON adjacency; Neo4j; FK-only derivation | Manual traversal bounds; predicate governance | P5 only. New table with indexes `(workspaceId,predicate,subjectId)`, `(workspaceId,objectType,objectId)`, unique `(workspaceId,predicate,subjectId,objectId)`. Depends on D-03a, D-07, D-02. |
| **D-05a** Separate human `ResearchTask` domain | `PROPOSED` | `BackgroundTask` is a machine queue with handlers/claims (`task-state.ts:8-19`, `worker.ts:56-115`) | Human workflow needs assignees/deadlines/reviews; mixing would corrupt claim query and state semantics | Extend `BackgroundTask`; external issue tracker | Two domains to maintain | P4 only. New `ResearchTask`, `TaskAssignment`, `TaskDependency`, `TaskDeliverable`, `TaskReview`; leave `lib/background/*` untouched. Depends on D-01, D-07. |
| **D-07** Workspace-scoped records + composite tenant FKs | `PROPOSED` | Scoping conventions are inconsistent (`PaperAnalysis.workspaceId` has no relation; `Annotation` uses composite FK at `schema.prisma:407`) | Composite keys make cross-tenant joins structurally hard | Case-by-case scoping | Extra columns/indexes | **Governs P1 migration.** Every tenant row gets `workspaceId`; references to tenant rows use composite `(workspaceId,…)` FKs; API checks equality where Prisma cannot (pattern at `comments/route.ts:64-72`). Known gaps to fix in P1: `PaperChatMessage` has no `workspaceId` (`schema.prisma:289-298`); `PaperAnalysis.workspaceId` has no relation (`177-193`). |
| **D-10a** Defer vector persistence | `PROPOSED` | Embeddings are validated then discarded (`../EMBEDDING_ARCHITECTURE.md:97-107`) | No demonstrated retrieval query; self-hosting goal argues against new infra | pgvector now; external vector DB | Retrieval deferred | P6+; trigger D-10b. Keep embedding handler idempotent and deterministic so vectors can be persisted later keyed by `(paperId,model,dimensions,chunkIndex)`. |

**P5 refinement (D-12–D-19, §0V).** D-03a's generic `KnowledgeNode` direction was **not implemented**; R-05 makes `Topic` the authoritative tree/hierarchy substrate. D-04a is refined by D-12: the typed relational `KnowledgeRelation` edge table is retained, but graph *nodes* are the canonical typed entities projected at read time rather than copies in a generic `KnowledgeNode` table. D-05a (`ResearchTask`) is the canonical task domain; the Graph only visualizes/navigates it (D-19). The full trade-off analysis and index/traversal contract are in §0V.12.

---

## 5. Cross-decision consistency review

Each of the ten required checks was evaluated against repository evidence; rows 11–12 record the P0-T03 corrections (C-01, C-02), followed by a re-verification of the seven previously identified concerns.

| # | Check | Finding | Required action |
|---|---|---|---|
| 1 | Workspace ownership vs Personal privacy | **Consistent with one gap.** D-01 makes OWNER a workspace role; D-02 says OWNER gets no automatic access to another's PERSONAL content. Role and visibility are orthogonal, so no contradiction. Gap: orphaned PERSONAL content when an author is deleted (D-11 open). | Resolve D-11 before P3; P1 must not cascade-delete contribution history on membership removal. |
| 2 | ADMIN/OWNER cannot bypass PERSONAL | **CONTRADICTION in current code.** `canDeleteAnnotation` and `canModifyComment` allow admin/owner moderation of anyone's content (`packages/core/src/permissions.ts:28-44`). With author-only PERSONAL reads, an admin could moderate content they cannot see. | P3 must narrow these predicates: PERSONAL items are author-only for read *and* write; admin/owner moderation applies only to WORKSPACE items (or requires an explicitly approved override that emits audit). Record as a P3 acceptance criterion. |
| 3 | Workspace-owned bytes inaccessible via another Workspace's Paper association | **CONTRADICTION in current code; resolved by D-06 direction.** S3 keys are workspace-prefixed but `PaperFile` has no workspace and reads use `files[0]`; Blob is global/public with `Paper.blobUrl`. | D-06 implementation is **P1-required** (§3.3). No Workspace may read another's `PaperFile`, `blobUrl`, `PaperFileExtract` or snapshot. |
| 4 | Composite FKs prevent cross-Workspace references | **Mostly consistent; two gaps.** `Annotation`, `Comment`, `ReadingStateRecord` use composite FKs to `WorkspacePaper` (`schema.prisma:407,451,470`). But `PaperChatMessage` has no `workspaceId` at all (`289-298`) and `PaperAnalysis.workspaceId` has no relation (`177-193`). | P1 additive migration: add `workspaceId` to `PaperChatMessage` with composite FK to `WorkspacePaper`; add relation for `PaperAnalysis`. Backfill deterministically. |
| 5 | Activity Feed does not expose Personal content | **Consistent if rule adopted.** An Activity row with `resourceId` of a PERSONAL item would disclose its existence even without content. | Do not emit Activity for PERSONAL contributions; emit only the share event after transition to WORKSPACE (§3.4). |
| 6 | Audit Log not an unintended content-access mechanism | **Consistent if rules adopted.** Sanitized scalar metadata only, no bodies/quotes/paths, no content endpoints. | Enforce `sanitizeMetadata` plus a content-field denylist on `AuditEvent`; OWNER-only reads; no update/delete API. |
| 7 | Session default cannot override route | **Consistent with explicit precedence.** D-09 states route is authoritative. Need one clarification: existing API routes have no workspace route segment. | Contract §10.2: for legacy routes without a workspace segment, session default is permitted; a client-supplied `workspaceId` in body/query is **ignored** for context. New routes use `/api/w/[workspaceId]/…`. |
| 8 | Workers cannot execute with stale/missing Workspace authorization | **Gap in current code.** The worker re-reads task status but does not verify the Workspace (`worker.ts:56-62`); it would still run after a Workspace is archived/deleted or a creator is removed. | §10.6: worker uses server-assigned `task.workspaceId` (never client input), re-verifies Workspace exists and is `ACTIVE` at execution, re-checks handler-specific requirements (e.g. embedding config + `WorkspacePaper`), and fails/parks otherwise. |
| 9 | Workspace deletion vs ownership/retention | **Mostly consistent; one gap.** Soft delete + ≥1 OWNER invariant are compatible (deleting a Workspace removes all its memberships; no owner invariant applies to a deleted Workspace). Gap: current `Activity` FKs cascade on Workspace deletion (`schema.prisma:539`), so audit history would vanish on purge, conflicting with an append-only audit log. | Decide D-08c (§15). Recommended: retain redacted audit beyond purge with a `workspaceName` snapshot and nullable `workspaceId`. |
| 10 | P1-T03–P1-T07 guarantees intact | **Consistent; must be tested.** D-06 changes file routes that use `safeFetchUrl`; D-09 changes auth/session used by credential routes; D-07 changes Prisma queries. | §13 regression suite; §14 acceptance criterion 12. No changes to envelope format, destination binding, KEK rotation, worker state machine, or SSRF layer. |
| 11 | Workspace creation vs non-member denial (C-01) | **Contradiction in the v2 authorization matrix.** The row "Create Workspace" marked non-members denied, while D-01 permits any registered user to create. | §8 now distinguishes unauthenticated `U`, authenticated visitor `V` (zero memberships) and non-member-of-a-specific-workspace `N`. Creation requires only a valid session; onboarding is exempt from context resolution (§8.1, §10.2, §11.3). |
| 12 | Public object access vs Workspace ownership (C-02) | **Critical contradiction.** `access: "public"` Blob objects plus global `Paper.blobUrl` contradict D-06's "Workspace-owned bytes". A storage key containing `workspaceId` is not access control. | §3.3/§3.3.1–3.3.4 prohibit public object access, define Options A/B, cover all derived artifacts, and require legacy public URL migration. §11.4, §12 and §13 updated. |

**P0-T03 re-verification of the seven previously identified concerns:**

1. **OWNER/ADMIN moderation vs PERSONAL author-only:** still deferred to P3 (row 2); P1 must not add code assuming all content is readable. No contradiction in P1 scope.
2. **`PaperChatMessage` isolation:** addressed by the P1 additive `workspaceId` + composite FK in §4/D-07, §9, §12 and acceptance criterion 8.
3. **`PaperAnalysis` relation integrity:** addressed by the same P1 additive relation; no contradiction.
4. **Worker-time Workspace state/membership validation:** addressed in §10.6; the current worker only re-reads task status (`worker.ts:56-62`) and is non-conforming until P1 implements the check.
5. **Audit retention and Workspace deletion:** still `NEEDS PRODUCT OWNER INPUT` (D-08b/c); the P1 schema remains append-only with retention to be confirmed; not a technical contradiction, but an approval input.
6. **Existing API routes without a Workspace path segment:** addressed by §10.2/§5 row 7 — legacy routes use the session default only where permitted and ignore client-supplied ids; new routes use `/api/w/[workspaceId]/…`.
7. **Derived artifacts after the original becomes private:** now explicitly covered by §3.3.2 — extracted text, parsed representations, snapshots, thumbnails and all caches are private, ownership-scoped and invalidated on replace/delete.

**Additional cross-decision findings:**
- **D-02 × D-06:** uploaded bytes are Workspace-owned, so "personal uploaded file" is out of scope; annotations on an uploaded paper may still be PERSONAL. Confirmed consistent, documented in §3.2 and §9.
- **D-01 × D-09:** a zero-workspace user has no route and no session default; `getWorkspaceContext()` must return a distinct `NO_WORKSPACE` reason rather than a `404` that looks like an inaccessible workspace.
- **D-08 × D-02:** sharing is the auditable event; unshare (D-02d) must also be audited if ever implemented.

---

## 6. Workspace lifecycle contract

**States:** `ACTIVE`, `ARCHIVED`, `DELETED` (soft), then operational purge.

| Transition | Actor | Preconditions | Effects | Audit event |
|---|---|---|---|---|
| `CREATE` | Any authenticated registered user (D-01), including an authenticated visitor `V` with zero memberships (C-01) | valid signed session; **no existing Workspace membership or resolved Workspace context required**; no quota in this phase | new `Workspace(status=ACTIVE, createdById=actor)`; creator gets `owner` membership | `WORKSPACE_CREATED` |
| `RENAME` | OWNER | ACTIVE | update `Workspace.name` | `WORKSPACE_UPDATED` |
| `ARCHIVE` | OWNER | ACTIVE; ≥1 active OWNER remains | `status=ARCHIVED`; read-only for all members; no new writes; no data deleted | `WORKSPACE_ARCHIVED` |
| `UNARCHIVE` | OWNER | ARCHIVED | `status=ACTIVE`; full write access restored | `WORKSPACE_UNARCHIVED` |
| `SOFT_DELETE` | OWNER | typed confirmation of Workspace name | `deletedAt=now()`; hidden from lists; recoverable for retention window | `WORKSPACE_DELETED` |
| `RESTORE` | OWNER | within retention window; Workspace not purged | clear `deletedAt`; status restores to previous state | `WORKSPACE_RESTORED` |
| `PURGE` | Operational job only | retention window elapsed | delete owned rows; **never** delete global `Paper`/`Researcher`/`ConferenceEntry`; handle audit per D-08c | `WORKSPACE_PURGED` |
| `TRANSFER_OWNERSHIP` | OWNER | target is active member; ≥1 active OWNER after | atomic role swap (target OWNER, transferor ADMIN unless co-owner case) | `OWNERSHIP_TRANSFERRED` |

**Invariants (enforced transactionally):**
1. Every non-deleted Workspace has ≥1 active OWNER.
2. No membership references a nonexistent Workspace or User.
3. A session default Workspace must be one the user currently belongs to and that is ACTIVE.
4. Archival never deletes annotations, comments, files or activity.
5. Workspace deletion never deletes global canonical bibliographic data.
6. Ownership transfer is atomic; there is never a zero-owner or double-owner gap visible to a transaction.

**Archived behavior:** reads allowed for members; all writes rejected with `403 WORKSPACE_ARCHIVED`; background workers must fail/park tasks targeting archived Workspaces (§10.6).

---

## 7. Membership and invitation contract

**Membership states:** `ACTIVE`, `DISABLED` (via `WorkspaceMembership.status`, additive). Only ACTIVE memberships grant context. A disabled owner does not count toward the ≥1-active-OWNER invariant.

**Roles:** `owner | admin | member`, per Workspace (`schema.prisma:11-15`, `packages/core/src/permissions.ts:1`). Same user may hold different roles in different Workspaces.

**Role transitions:**

| From → To | Actor | Constraint |
|---|---|---|
| member → admin | OWNER | target ACTIVE |
| admin → member | OWNER | target ACTIVE |
| admin/member → owner | OWNER (transfer) | atomic swap; ≥1 active OWNER after |
| owner → admin/member | OWNER (self-downgrade) | only if another active OWNER exists |
| any → removed | OWNER | last active OWNER cannot be removed |

**Invitation lifecycle:**
1. **Create:** OWNER/ADMIN; email + role (`admin` or `member`); token = 32 random bytes base64url; store only `sha256(token)` (`members/invitations/route.ts:33-42`); 7-day expiry; single use via `acceptedAt`; store `invitedById` and optional `revokedAt` (additive).
2. **Accept — new user:** create account + membership (current behavior at `invitations/[token]/accept/route.ts:60-85` retained).
3. **Accept — existing user (new requirement):** create membership only; never a second account; duplicate membership rejected with a clear message; used/expired/revoked token rejected with the same generic redirect to avoid enumeration.
4. **Replay:** a used token cannot create a second membership. A revoked token is rejected. Re-inviting the same email issues a new token and invalidates the old one.
5. **Revoke:** OWNER/ADMIN; only pending invitations; accepted invitations are handled via member removal.
6. **Remove member:** OWNER only; last active OWNER cannot be removed; authored content retained with attribution; personal-content fate per D-11.
7. **Leave:** members/admins may leave; the last active OWNER may not.

**Audit:** every invite, accept, revoke, role change, removal, transfer and leave event emits `AuditEvent` (§3.4).

---

## 8. Authorization matrix

Legend: **O** OWNER · **A** ADMIN · **M** MEMBER · **N** authenticated non-member **of the particular target Workspace** (always `404` for that Workspace's resources) · **V** authenticated visitor with zero Workspace memberships · **U** unauthenticated (always `401`). `✓` allowed · `–` denied · "own" = author/creator only. All O/A/M/N/V columns assume a valid signed session; `U` never has one. The principal taxonomy is defined in §3.1 and the creation-specific rules in §8.1.

| Action | O | A | M | N | U | Basis / status |
|---|---|---|---|---|---|---|
| Create Workspace | ✓ | ✓ | ✓ | ✓ (non-membership of another Workspace is **not** a barrier) | – for `U` | C-01; D-01 direction (`PROPOSED`); see §8.1 |
| List my Workspaces | ✓ | ✓ | ✓ | – | – | membership-based |
| Read Workspace content | ✓ | ✓ | ✓ | – | – | membership required |
| Rename Workspace | ✓ | – | – | – | – | §6 (`PROPOSED`) |
| Archive / unarchive | ✓ | – | – | – | – | §6 (`PROPOSED`) |
| Soft-delete / restore | ✓ | – | – | – | – | §6 (`PROPOSED`) |
| Transfer ownership | ✓ | – | – | – | – | §6 |
| Invite member | ✓ | ✓ | – | – | – | existing `members/invitations/route.ts:23-25` |
| Revoke invitation | ✓ | ✓ | – | – | – | existing behavior retained |
| List members / invitations | ✓ | ✓ | – | – | – | existing members page |
| Change member role | ✓ | – | – | – | – | §7 |
| Remove member | ✓ | – | – | – | – | §7 |
| Leave Workspace | ✓ (not last owner) | ✓ | ✓ | – | – | §7 |
| Save / archive paper in library | ✓ | ✓ | ✓ | – | – | `canRemovePaper`, `permissions.ts:15-17` |
| Create / edit own annotation or comment | ✓ | ✓ | ✓ | – | – | existing routes |
| Moderate others' WORKSPACE annotation/comment | ✓ | ✓ | – | – | – | `permissions.ts:28-44`, narrowed by D-02 |
| Read / moderate another's PERSONAL content | – | – | – | – | – | D-02 direction; **P3 code change required** |
| Share own PERSONAL content | own | own | own | – | – | D-02; P3 |
| Change LLM/embedding credentials | ✓ | ✓ | – | – | – | `canManageWorkspaceSettings` usages |
| Change preferences / notifications | ✓ | ✓ | – | – | – | existing settings routes |
| Trigger catalog/researcher sync | ✓ | ✓ | – | – | – | existing sync routes |
| Create embedding machine task | ✓ | ✓ | – | – | – | `tasks/route.ts:44-48` |
| List machine tasks | ✓ | ✓ | own only | – | – | `tasks/route.ts:103-110` |
| Read Activity Feed | ✓ | ✓ | ✓ | – | – | `app/api/activities/route.ts:21-43` |
| Read Audit Log | ✓ | – (pending confirmation) | – | – | – | D-08 |
| Read/write uploaded file bytes | ✓ | ✓ | ✓ | – | – | D-06; owner-Workspace only |
| Replace / delete Workspace file | ✓ | ✓ | – | – | – | §3.3 (PROPOSED) |
| Create Topic / relation (P2/P5) | ✓ | ✓ | ✓ | – | – | R-05 / D-12 |
| Create/review human task (P4) | ✓ | ✓ | ✓ (review rules D-05b) | – | – | D-05a |
| Switch default Workspace | ✓ | ✓ | ✓ | – | – | D-09; membership re-checked |

### 8.1 Workspace-creation authorization (C-01)

The generic O/A/M columns describe rights **inside an existing Workspace**. Workspace creation is different: it creates a *new* Workspace and therefore requires no membership anywhere.

| Actor | Create Workspace (`POST /api/workspaces`) | List own Workspaces (`GET /api/workspaces`) | Access/mutate an existing Workspace |
|---|---|---|---|
| `U` unauthenticated | **Denied — `401`** | `401` | `401` |
| `V` authenticated visitor, zero memberships | **Allowed** — this is the primary onboarding path | Allowed (empty list) | No resources exist for them; onboarding must render without a resolved context |
| `N` authenticated non-member of workspace X | **Allowed** — may create workspace Y | Allowed (lists X only if a membership exists) | **Denied for X — `404` on every read and write** |
| `O`/`A`/`M` member of X | Allowed | Allowed | Per §8 matrix |

`POST /api/workspaces` and `GET /api/workspaces` are the only P1 endpoints that must **not** require a resolved Workspace context (§10.2). All other endpoints resolve context and re-check membership. Non-membership in X must never be implemented as a global "cannot create" rule, and membership in X must never grant rights in Y.

---

## 9. Resource ownership and visibility matrix

| Resource | Tenant scope | Owner / actor field | Visibility model | Key / FK discipline | Delete policy |
|---|---|---|---|---|---|
| `User` | Global | self | n/a | `email @unique` | Deletion blocked while sole active OWNER (D-01c) |
| `Workspace` | Tenant root | `createdById`, OWNER membership | members only | `id` | Soft delete → purge; global papers survive |
| `WorkspaceMembership` | Workspace | `userId` | members | `@@unique([workspaceId,userId])`; add `status` | Cascade on Workspace/user deletion (user deletion gated) |
| `Invitation` | Workspace | `invitedById`, `workspaceId` | invitee + managers | hashed token `@unique`; add `revokedAt` | Revoke / expire / accept |
| `Paper` | **Global** | — | public preview | `@@unique(source,sourceId)`, `doi`, `arxivId` | Never deleted by Workspace deletion |
| `PaperFile` (external snapshot) | Global canonical or per-Workspace (D-06) | `ownerWorkspaceId` (new) | Workspace only | composite `(ownerWorkspaceId,paperId)` | Workspace-scoped purge |
| Uploaded file bytes / Blob objects | **Workspace-owned** | `ownerWorkspaceId` | Workspace only | key includes workspaceId | Only owning Workspace may replace/delete |
| `WorkspacePaper.blobUrl` (new) | Workspace | `importedById` | members | composite `(workspaceId,paperId)` | Archive, not hard delete |
| `PaperFileExtract` / cached text | Workspace-owned for uploads | `ownerWorkspaceId` (new) | Workspace only | composite key | Purge with owning Workspace |
| `WorkspacePaper` | Workspace | `importedById` | members | `@@unique([workspaceId,paperId])` | `state=archived`, not hard delete |
| `PaperAnalysis` | Workspace | — | members | add relation to Workspace (D-07 gap) | Cascade with Workspace |
| `Annotation` | Workspace + author | `authorId` | `PERSONAL`/`WORKSPACE` (P2/P3) | FK `(workspaceId,paperId)` | Soft delete preferred |
| `Comment` | Workspace + author | `authorId` | inherits root thread/annotation | FK `(workspaceId,paperId)` + API parent check | Cascade thread |
| `ReadingStateRecord` | Workspace + user | `userId` | intrinsically personal | `@@unique([workspaceId,paperId,userId])` | Cascade |
| `PaperChatMessage` | Workspace + user (**add `workspaceId` in P1**) | `userId` | intrinsically personal | composite FK to `WorkspacePaper` | Cascade |
| `Note`, `ResearchFinding` (new) | Workspace + author | `ownerId` | `PERSONAL`/`WORKSPACE` | composite workspace key | Soft delete |
| `Topic` (new, R-05) | Workspace | `ownerId` where applicable | approved Topic model | `parentId` self-FK + `(workspaceId,parentId)` | Soft delete; cycles rejected; no generic `KnowledgeNode` |
| `KnowledgeRelation` (new) | Workspace | `createdById` | members | both endpoints validated in Workspace | Cascade with Workspace |
| `ResearchTask` + children (new) | Workspace | `createdById`, assignees | members | all FK to same Workspace | Soft delete / archive |
| `Activity` | Workspace | `actorId` (snapshot on deletion) | members | `(workspaceId,createdAt)` | Operational retention |
| `AuditEvent` (new) | Workspace | `actorId` (snapshot) | OWNER | `(workspaceId,createdAt)`, append-only | Redacted retention per D-08c |
| `BackgroundTask` | Workspace + creator | `createdById` | members/admin | existing indexes | Unchanged |
| `LlmConfig`, `EmbeddingConfig`, `ResearchPreferences` | Workspace | — | OWNER/ADMIN | `workspaceId @unique`, envelope + destination binding | Cascade; secrets never exposed |

Visibility fields are applied **only** to Annotations, Notes, Findings (and future `Topic`-anchored content where its approved model requires it) and (by inheritance) Comments. Reading progress, chat history, settings, tasks, library rows and files use structural ownership instead. This satisfies "do not apply visibility fields indiscriminately". No generic `KnowledgeNode` visibility model exists.

**Storage access rule (C-02, mandatory):** every row in the file/artifact part of this table (`PaperFile`, uploaded bytes/Blob objects, `WorkspacePaper.blobUrl`, `PaperFileExtract`/cached text, and all snapshots/thumbnails/derived representations) has storage access mode **PRIVATE**. Public/unauthenticated object access is prohibited regardless of key prefix or `workspaceId` column. Access is granted only through §11.4 (Option A authenticated route, or Option B short-lived signed URL), after Workspace membership and object-ownership checks. Metadata dedupe across Workspaces remains allowed (D-06a); byte or cache sharing does not.

---

## 10. Workspace context contract

### 10.1 Types (normative shape, not implementation)

```ts
type SessionPayload = {
  userId: string;
  defaultWorkspaceId?: string;   // hint only, never authorization
};

type WorkspaceContextInput = {
  routeWorkspaceId?: string;     // from /w/[workspaceId]/... or /api/w/[workspaceId]/...
  session: SessionPayload | null;
  allowSessionDefault: boolean;  // endpoint contract flag
};

type WorkspaceContext =
  | { ok: true; user: { id: string; email: string; name: string | null };
      workspaceId: string; role: "owner" | "admin" | "member";
      membership: { id: string; workspaceId: string; userId: string; role: string; status: string };
      source: "route" | "session" | "deterministic-default" }
  | { ok: false; reason: ContextFailure };
```

### 10.2 Resolution algorithm

1. Verify the signed session (`session.ts:20-39`); invalid → `UNAUTHENTICATED`.
2. Choose candidate Workspace id in this strict order:
   - `routeWorkspaceId` when present — **authoritative**;
   - `session.defaultWorkspaceId` when present **and** `allowSessionDefault` is true;
   - otherwise the user's earliest ACTIVE membership ordered by `createdAt asc` (deterministic replacement for today's unordered `findFirst`), used only where `allowSessionDefault` is true.
   - A `workspaceId` appearing only in a request body or query string is **never** used as context.
3. Query `WorkspaceMembership` by `(workspaceId, userId)`; require `status=ACTIVE` and `Workspace.status=ACTIVE` for write operations.
4. Return context with role from the verified membership row.

**Creation/onboarding exemption (C-01):** `POST /api/workspaces`, `GET /api/workspaces`, `/onboarding`, `/bootstrap` and `POST /api/invitations/[token]/accept` run **before** any Workspace exists for the actor. They must authenticate the session but must **not** call `getWorkspaceContext()` or treat `NO_WORKSPACE` as an error. Requiring a pre-resolved context on these endpoints would make D-01 self-serve creation impossible for an authenticated visitor with zero memberships. All other endpoints follow the algorithm above.

### 10.3 Failure semantics

| Reason | HTTP (API) | Page behavior |
|---|---|---|
| `UNAUTHENTICATED` | `401` | redirect `/login` |
| `NO_WORKSPACE` | `404` with `error: "No workspace context"` | redirect `/onboarding` |
| `WORKSPACE_NOT_FOUND` / `WORKSPACE_INACCESSIBLE` | `404` | "no access" page |
| `WORKSPACE_ARCHIVED` | reads allowed; writes `403 WORKSPACE_ARCHIVED` | read-only banner |
| `CONTEXT_NOT_PERMITTED` (session default disallowed) | `400` | n/a |
| `WORKSPACE_DELETED` | `404` | "no access" page |

Non-member Workspaces always return `404`, never `403`, to reduce enumeration.

### 10.4 Cache restrictions

- No cross-request caching of `WorkspaceContext`, `role` or `membership`; no `unstable_cache`/React `cache` keyed only on `userId`.
- Any HTTP cache/CDN key must include `workspaceId`; workspace-scoped responses use `Cache-Control: private, no-store`.
- Do not store role or Workspace id in mutable client state as an authorization source; the server re-resolves on every request.
- The switch action updates the signed session default and clears per-workspace UI cookies (`paper_viewer_view`, `lib/view-mode.ts:16`).

### 10.5 Session default lifecycle

- Set on successful switch after membership re-validation.
- If the default Workspace is deleted, archived, or the membership is revoked, the resolver falls through to the next ACTIVE membership (`createdAt asc`) and the switch endpoint updates the cookie. If none remain → `NO_WORKSPACE` → `/onboarding`.
- A stale signed default can never grant access; it is always re-checked.

### 10.6 Background worker context propagation

- Workers receive `workspaceId` **from the persisted `BackgroundTask` row**, which was assigned server-side at creation (`tasks/route.ts:68-76`); they never accept a client-supplied Workspace id.
- Before executing, the worker re-verifies: Workspace exists, `status=ACTIVE`, `deletedAt=null`, and handler-specific prerequisites still hold (e.g. `EmbeddingConfig` exists in that Workspace and the `WorkspacePaper` row still exists).
- If verification fails, the task fails with a sanitized error (or parks for operator action) — it must not execute against a stale or unauthorized Workspace.
- A removed creator must not by itself prevent a machine task from completing, but the Workspace authorization check is mandatory.
- No session is involved in worker execution; no session default context is propagated.

---

## 11. API contract

### 11.1 Required P1 APIs

| Operation | Method / path | Authorization | Notes |
|---|---|---|---|
| Create Workspace | `POST /api/workspaces` | any authenticated user (`U` denied `401`); `V` and `N` allowed (C-01) | creator becomes OWNER; **no existing Workspace context or membership required**; no quotas |
| List my Workspaces | `GET /api/workspaces` | authenticated | returns memberships + role only; **no Workspace context required** |
| Read Workspace | `GET /api/w/[workspaceId]` | member | |
| Rename Workspace | `PATCH /api/w/[workspaceId]` | OWNER | |
| Archive / unarchive | `PATCH /api/w/[workspaceId]` with `status` | OWNER | |
| Soft-delete / restore | `DELETE /api/w/[workspaceId]` / `POST /api/w/[workspaceId]/restore` | OWNER | typed confirmation |
| List members | `GET /api/w/[workspaceId]/members` | OWNER/ADMIN | replaces read of members page |
| Invite | `POST /api/w/[workspaceId]/members` | OWNER/ADMIN | or extend existing `/api/members/invitations`; do not create both |
| List invitations | `GET /api/w/[workspaceId]/invitations` | OWNER/ADMIN | |
| Revoke invitation | `DELETE /api/w/[workspaceId]/invitations/[id]` | OWNER/ADMIN | |
| Change role | `PATCH /api/w/[workspaceId]/members/[userId]` | OWNER | ≥1 active OWNER invariant |
| Remove member | `DELETE /api/w/[workspaceId]/members/[userId]` | OWNER | ≥1 active OWNER invariant |
| Transfer ownership | `POST /api/w/[workspaceId]/ownership-transfer` | OWNER | atomic swap |
| Accept invitation | `POST /api/invitations/[token]/accept` | token holder | extend existing route for existing users |
| Switch default Workspace | `POST /api/workspaces/switch` | member of target | updates signed session default |
| Read audit log | `GET /api/w/[workspaceId]/audit` | OWNER | append-only read |

Existing routes (`/api/papers/*`, `/api/tasks/*`, `/api/activities`, `/api/settings/*`, `/api/members/invitations`) are **extended to resolve context through `getWorkspaceContext()`**, not duplicated under new prefixes. New workspace-scoped APIs use `/api/w/[workspaceId]/…`.

### 11.2 Future-phase APIs (explicitly NOT P1)

`/api/knowledge/nodes*`, `/api/graph/relations`, `/api/graph/traverse`, `/api/notes`, `/api/findings`, `/api/annotations/[id]/share`, `/api/research-tasks*`, retrieval/AI suggestion endpoints.

**P5 additions (§0V, PROPOSED):** graph neighborhood and paginated query endpoints (`/api/graph/neighborhood`, `/api/graph/search`, `/api/graph/filters`), relationship review endpoints (`/api/graph/relations/[id]/accept` for AI-suggested → verified), graph→paper context deep links, activity/contribution query endpoints (`/api/contributions`, `/api/activities` extensions per D-15), and the Workspace AI query endpoint (`/api/ai/workspace/query`) with source/evidence references. All follow §11.3 (auth → context → role → `safeParse` → workspace-scoped load → emit Activity/Audit → respond), return `404` for non-members, cap `limit`, and apply D-02 visibility in SQL. Workspace AI and Paper AI remain distinct scopes (D-18); neither may write verified knowledge without human acceptance (D-13/D-17).

### 11.3 Uniform handler contract

1. Authenticate → resolve context → check role → validate with Zod `safeParse` → load resources scoped by `context.workspaceId` → mutate in `$transaction` when multiple rows change → emit Activity/AuditEvent → respond.
2. Errors: JSON `{ error }` with `401` unauthenticated, `404` non-member/private resource, `403` insufficient role, `400` invalid input. Never expose existence of another Workspace's resources.
3. No plaintext credentials, webhook URLs, document text or API keys in logs, task payloads, activity or audit metadata (`schema.prisma:490-492`; `lib/background/sanitize.ts`).
4. All outbound requests continue through `safeFetchUrl` (`lib/safe-fetch-url.ts:1-19`).
5. Cursor pagination and explicit `limit` caps on all new list endpoints.
6. **Exception to step 1:** `POST /api/workspaces` and `GET /api/workspaces` authenticate the session but skip Workspace-context resolution, because the actor may have zero memberships (§8.1, §10.2).

### 11.4 PDF file access contract (C-02, P1)

All file operations below require an authenticated session, `getWorkspaceContext()`, and an object-ownership check (`object.ownerWorkspaceId === context.workspaceId`). Public object access is prohibited.

| Operation | Authorization | Storage rule |
|---|---|---|
| Upload / attach PDF | any Workspace member | private write, owner = context workspace, no public URL |
| Preview (`file` route) | member of the owning Workspace | Option A private stream, or Option B signed URL (≤15 min, recommended 5 min) |
| Download | member of the owning Workspace | same as preview; `Content-Disposition` only after authorization |
| First-download from arXiv (`download` route) | member of the owning Workspace | resulting object is private and workspace-owned |
| Replace PDF | OWNER/ADMIN of the owning Workspace | new private object; previous object and derived artifacts invalidated |
| Delete PDF | OWNER/ADMIN of the owning Workspace | private object deleted; derived artifacts invalidated; canonical `Paper` retained |
| Read extracted text / parsed representation | member of the owning Workspace | cache key includes `ownerWorkspaceId`; no bare-`paperId` lookup |
| Read snapshot / thumbnail / rendered page | member of the owning Workspace | private object, workspace-scoped key, cache key includes `ownerWorkspaceId` |

`POST /api/w/[workspaceId]/files` (replace) and `DELETE /api/w/[workspaceId]/files/[fileId]` are **new P1 operations**: no replacement or deletion route exists today (`papers/[paperId]/remove/route.ts:10-35` only archives `WorkspacePaper`). Signed URLs, if used, are generated on demand after authorization, never persisted as permanent identifiers, never logged, and expire within the documented bound. Every response carrying file content uses `Cache-Control: private, no-store`.

---

## 12. Migration strategy

### `Expand → Migrate → Validate → Contract`

**1. Expand (additive only):**
- `Workspace.status` (default `ACTIVE`), `Workspace.deletedAt`, `Workspace.createdById`, optional `Workspace.slug`.
- `WorkspaceMembership.status` (default `ACTIVE`).
- `Invitation.invitedById`, `Invitation.revokedAt`.
- `PaperFile.ownerWorkspaceId` (nullable initially), index `(ownerWorkspaceId, paperId)`.
- `WorkspacePaper.blobUrl` (nullable).
- `PaperChatMessage.workspaceId` (nullable initially).
- `PaperAnalysis.workspaceId` relation (constraint added in Contract).
- `AuditEvent` table with `(workspaceId,createdAt)` and `(workspaceId,action)` indexes.
- No changes to `Paper`, `BackgroundTask`, `LlmConfig`, `EmbeddingConfig`, credential envelopes, or SSRF code.

**2. Migrate (deterministic backfill):**
- Default Workspace for a user = their membership ordered by `createdAt asc` (preserves today's effective `findFirst` behavior).
- `PaperFile.ownerWorkspaceId`: parse the S3 key prefix `workspaces/<id>/…` where possible; otherwise assign the sole existing Workspace for single-workspace installs; otherwise the importer's deterministic default Workspace. Rows that cannot be assigned are flagged for operator review, never silently shared.
- `PaperFileExtract`, snapshot metadata: assign the same owner Workspace as the corresponding file.
- `WorkspacePaper.blobUrl`: copy from global `Paper.blobUrl` into an **opaque per-workspace reference** (not a permanent public URL) for the default Workspace's association; generate workspace-scoped, **private** Blob keys for new uploads/snapshots; mark legacy global URLs for revocation/deletion.
- `PaperChatMessage.workspaceId`: derive from the user's membership + existing `WorkspacePaper` association; rows that cannot be resolved are flagged.
- Existing annotations/comments/reading states already carry `workspaceId` — no visibility backfill in P1 (D-02 implementation deferred to P2/P3).
- **Public-object migration (mandatory, C-02; see §3.3.4):** enumerate every `access: "public"` Blob object (uploads at `app/api/papers/route.ts:185-195`, snapshots at `lib/pdf-snapshot.ts:113-120`) and every S3 object with public bucket access; copy each to a private workspace-owned key; delete or make private the old objects; clear legacy public URLs from `Paper.blobUrl` and all caches; rotate storage credentials if a public URL may have leaked. Cross-Workspace duplicates are copied per Workspace, never reused.
- **Derived artifacts** (`PaperFileExtract`, parsed text/chunk caches, snapshots, thumbnails, area images): re-key by `(ownerWorkspaceId, paperId, sha256)`, re-point references to private objects, and invalidate any cache entry that was populated through the old global `paperId` lookup (`lib/paper-text.ts:105-119`).
- **Legacy URL rejection:** the application must resolve objects only by `(ownerWorkspaceId, reference)`, never by a stored raw URL. Storage/bucket policies must deny anonymous access to legacy objects; CDN/browser caches must be invalidated or re-keyed so a cached public response cannot survive cutover.

**3. Validate (gates the Contract step):**
- No nulls remain in columns destined for `NOT NULL`; every `PaperFile.ownerWorkspaceId` maps to an existing Workspace; every `PaperChatMessage.workspaceId` maps to a valid `(workspaceId,paperId)` association; every Workspace has ≥1 ACTIVE OWNER; no duplicate OWNER memberships; no `PaperFile` without an owning Workspace; no legacy global Blob URL still referenced by a scoped row.
- **Storage validation:** assert no migrated object is anonymously readable (S3 `GetObject` without credentials fails for every private object; Blob objects have no public access); assert no persisted public URL remains in `Paper.blobUrl`, `WorkspacePaper.blobUrl`, task payloads, activity/audit metadata or caches; assert legacy URLs are rejected by the application and denied at the storage layer.
- **Two-Workspace isolation validation:** with two Workspaces saving the same canonical Paper, verify each reads only its own bytes and derived artifacts, and that neither can read the other's by `paperId`, by legacy URL, or through extracted text/snapshots (§3.3.4 step 5).
- Run tenancy regression tests against the migrated shape (§13).

**4. Contract (only after validation passes):**
- Add `NOT NULL` constraints and composite FKs; add unique constraints for ownership-transfer idempotency; do **not** drop legacy columns in P1 (e.g. `Paper.blobUrl`) — dropping is a later phase.

**Rollback limitations:** once Contract adds `NOT NULL`/FKs, rolling back requires a forward-fix migration; legacy public Blob URLs cannot be un-exposed after the fact and must be rotated during Migrate; restoring a pre-migration object would restore public access and is prohibited after cutover; soft-deleted Workspaces must remain restorable for the retention window; audit rows retained beyond purge (D-08c) cannot be re-associated automatically.

**Data-safety rules:** no destructive backfill; no data-destroying conversion; no new infrastructure or environment variables; self-hosting with Postgres + S3/MinIO remains intact (`../DEPLOYMENT.md`).

---

## 13. Security regression requirements

P1 must add or retain executed tests for each item:

| # | Regression | Test intent |
|---|---|---|
| 1 | Cross-Workspace reads | User from Workspace A gets `404` for every Workspace-B-scoped page and API resource (papers, annotations, comments, tasks, activities, settings, audit). |
| 2 | Cross-Workspace writes | All mutation attempts against another Workspace's resources return `404`/`403` and leave no row written. |
| 3 | Cross-Workspace file downloads and artifact access | Workspace B saving the same canonical Paper cannot read A's `PaperFile`, S3 object, Blob object/URL, `PaperFileExtract`, parsed text, snapshot, thumbnail or any cached representation — by `paperId`, by legacy public URL, or through chat/text paths. Covers S3 and Blob. |
| 4 | Unauthorized Workspace context | Route id for a non-member returns `404`; session default for a revoked membership falls through; no direct `findFirst` by `userId` remains (repository-wide grep test). |
| 5 | Personal content access by ADMIN/OWNER | Once D-02 columns exist (P3), PERSONAL rows are invisible to admin/owner and moderation predicates exclude them. P1 ensures no code path assumes all content is readable. |
| 6 | Session/route mismatch | A malicious session `defaultWorkspaceId` never overrides a route Workspace; a body/query `workspaceId` is ignored. |
| 7 | Membership revocation | Revoked member immediately loses context; in-flight requests re-check; worker task verification sees revoked membership where relevant. |
| 8 | Ownership transfer | Atomic swap; ≥1 active OWNER before/after; last-owner downgrade/leave/removal rejected; audit event emitted. |
| 9 | Invitation replay | Used, expired and revoked tokens rejected; existing-user acceptance creates no second account; duplicate membership rejected. |
| 10 | Worker tenant isolation | Worker using `task.workspaceId` executes only when Workspace is ACTIVE; archived/deleted Workspace fails/parks task; no handler uses a client-supplied Workspace id. |
| 11 | LLM/Embedding credential security | Envelope encryption, destination binding, fail-closed decryption, masked-key round-trip cases A–E, `keyChanged` only on PUT (`settings/llm/route.test.ts`, `llm-key-store.test.ts`, `encryption.test.ts`, `settings/embedding/route.test.ts`). |
| 12 | SSRF | Blocked IP ranges, redirect re-validation, size caps (`papers/ssrf.test.ts`, `safe-fetch-url.test.ts`). |
| 13 | KEK rotation | Rotation and KEK-loss recovery paths unchanged (`llm-key-store.test.ts`, rotation docs). |
| 14 | Machine task invariants | Allowed transitions, idempotency, stale recovery, sanitized metadata (`lib/background/*.test.ts`) — `BackgroundTask` untouched by P1. |
| 15 | No public object access (C-02) | Static/test assertion that no write path uses `access: "public"`; anonymous requests to every S3/Blob object fail; no public URL is persisted in any DB column, task payload, activity/audit metadata or cache. |
| 16 | Signed URL discipline (Option B) | Signed URLs are emitted only after auth + context + ownership checks; TTL ≤15 min (recommended 5 min), single object, read-only; expired URLs are rejected; URLs are never logged or persisted; revoked members cannot mint new URLs. |
| 17 | Legacy public URL revocation | Every pre-migration public URL is rejected by the app, denied at the storage layer and absent from caches; two-Workspace isolation validated after migration (§3.3.4 step 5). |
| 18 | File replace/delete authorization | Only OWNER/ADMIN of the owning Workspace can replace or delete a private file; old object versions and derived artifacts are invalidated; canonical `Paper` rows survive. |
| 19 | Workspace creation authorization (C-01) | `U` gets `401`; `V` (zero memberships) can create; `N` can create a different Workspace but gets `404` on the target Workspace's reads/writes; onboarding renders with no resolved context. |

Baseline: 525 web tests passed at P1-T07; P1 must keep the full suite, lint and `git diff --check` clean.

---

## 14. P1 acceptance criteria

1. Any authenticated registered user — including an authenticated visitor `V` with zero memberships and a non-member `N` of an existing Workspace — can create a Workspace and becomes its OWNER; unauthenticated users get `401`; onboarding renders without a resolved Workspace context; a non-member still gets `404` for the existing Workspace's resources (C-01, §8.1).
2. Two Workspaces are fully isolated across pages, APIs, activities, tasks, settings, chat history and files.
3. Route context is authoritative; session default is a fallback only where permitted; a body/query Workspace id is ignored; non-members get `404`.
4. An existing user can accept an invitation to a second Workspace without creating a second account; replay, expiry and revocation are rejected.
5. The ≥1 active OWNER invariant holds after every role change, removal, transfer, account disable and Workspace deletion.
6. OWNER-only archive, soft delete, restore, rename and ownership transfer work as specified; archived Workspaces are read-only.
7. All Workspace-owned PDF bytes and derived artifacts are stored with **private** access; no public object exists and no permanent public URL is persisted (§3.3.1); file preview/download/replace/delete and all extracted-text/snapshot/thumbnail paths enforce Workspace context and object ownership (§11.4); legacy public objects and URLs are migrated and revoked, and two-Workspace isolation is validated (§3.3.4, §12).
8. `PaperChatMessage` and `PaperAnalysis` are workspace-scoped; composite FK discipline is applied to all new tenant references.
9. Activity Feed and append-only Audit Log are present; membership, role, ownership, invitation and Workspace-lifecycle events are emitted with sanitized, content-free metadata; audit is OWNER-only with no update/delete API.
10. `getWorkspaceContext()` is the only tenancy resolver; no direct `workspaceMembership.findFirst({ where: { userId } })` remains; workers re-verify Workspace authorization before execution.
11. Migration follows Expand → Migrate → Validate → Contract with deterministic default-Workspace backfill and documented rollback limits; no destructive change and no change to P1-T03–P1-T07 security surface.
12. All §13 regression tests pass; full web suite, lint and `git diff --check` are clean.

---

## 15. Deferred decisions and triggers

| ID | Decision | Status | Trigger | Recommended interim default |
|---|---|---|---|---|
| D-01e | Workspace quotas | `DEFERRED` | Abuse/cost signal | No limits in P1 (explicit direction) |
| D-01f | Organization hierarchy | `DEFERRED` | Real multi-tenant customer | Single tenancy level |
| D-02d | `WORKSPACE → PERSONAL` reversal (unshare) | `DEFERRED` | Product-owner request to unshare; analysis of references/dependent artifacts/comments/audit required first (§3.2 C-03) | P1: no implementation. P2/P3: one-way `PERSONAL → WORKSPACE` sharing may ship. No unshare until trigger fires; absence of unshare is interim scope, not a permanent policy |
| D-03b | Project/collection/topic/folder taxonomy; flat-tag migration | `DEFERRED` | P2 | Flat `tags`/`topics` unchanged |
| D-04b | Predicate vocabulary; user-defined relations; weights | `DEFERRED` | P5 | No relation table in P1 |
| D-05b | Task approvers, multi-assignee, cross-workspace tasks | `DEFERRED` | P4 | No human task model in P1 |
| D-10a/b | Vector persistence / RAG | `APPROVED` as technical direction (D-10a, 2026-11-22) / `APPROVED` — Option C (D-10b, 2026-11-30) | Concrete retrieval query (demonstrated by T4-1) | Persisted per-Workspace embeddings with independent dense + lexical RRF; lexical fallback. **2026-11-30:** the intended store is **Qdrant** (`D-37`); the historical pgvector store detail (`D-27`) is superseded **in direction** and must be formally retired/ratified in `D-38` before infrastructure work |
| D-11 | Attribution/content fate on member departure | `DEFERRED` (answer needed before P3) | P3 | Retain author snapshot; do not cascade-delete contributions; reassign personal content to Workspace or archive it |
| D-21 | Derived Research Projects / Research Lineage | `DEFERRED` — registered, not approved | Dedicated design and approval phase after Phase 2; no implementation trigger yet | Explicit `DERIVED_FROM` lineage, no silent record copying, no generic graph/Knowledge Graph dependency; see `FUTURE-RESEARCH-LINEAGE.md` |
| D-22–D-32 | Phase 3 architecture decision gate (document tenancy, citation standard, versioning, retention, vector store, queue reuse, extraction fallback) | **Resolved for T3-0:** D-22/D-10b/D-25/D-26/D-32 `APPROVED` (PO, 2026-11-30); D-23 `APPROVED` (technical); D-24/D-28/D-29/D-31 `PROPOSED`; D-27 `SUPERSEDED IN DIRECTION` by D-37; D-30 `DEFERRED`; D-37 `APPROVED` direction; D-38 `DECISION REQUIRED` (Qdrant infrastructure). See §0D, §0E and §2 | T3-0 gate closed 2026-11-30; T3-1 authorized | Workspace-owned document representations; pinned citations; independent hybrid retrieval (D-10b); no global chunks; Qdrant intended (D-37), infrastructure D-38; see `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` |

**Open items requiring product-owner input (C-04 — recommendations preserved, none promoted):**

| ID | Question | Status | Recommendation (unchanged) | Consequence of the recommendation / of deferring | Blocks P1? | Implementation impact |
|---|---|---|---|---|---|---|
| D-01c | Last active OWNER account deleted or disabled; Workspace with zero active owners | `NEEDS PRODUCT OWNER INPUT` | Block deletion while sole active OWNER; disable does not count as active; auto-archive the Workspace; alternatively auto-transfer with audit | Prevents orphan Workspaces but may strand an owner's account deletion request; auto-transfer needs a deterministic successor and audit trail | **No** — P1 can implement the invariant and the recommended block; successor policy can be added additively | Membership lifecycle, account deletion, admin recovery flow |
| D-08b | Exact retention periods for Activity and Audit; soft-deleted Workspace window | `NEEDS PRODUCT OWNER INPUT` | 12 months Activity, 24 months Audit, 30-day Workspace recovery | Shorter retention risks losing contribution history; longer increases storage/retention obligations; cleanup is operational, not automatic | **No** — schema supports any period; cleanup policy is operational | Retention job, operational runbook |
| D-08c | Audit records after Workspace deletion/purge | `NEEDS PRODUCT OWNER INPUT` | Retain redacted audit beyond purge with a `workspaceName` snapshot and nullable `workspaceId` | Preserves security history but retains tenant identifiers; purging everything loses the audit trail; current FKs cascade and would erase it | **No for schema** (append-only table is in P1); **must be answered before purge is enabled**, which is operational | Audit FK design, purge job, privacy review |
| D-08 | Who may read Audit records | `NEEDS PRODUCT OWNER INPUT` | OWNER only | OWNER+ADMIN aids administration but widens sensitive-event visibility; §8 provisionally shows ADMIN as denied pending confirmation | **No** — implement OWNER-only first; broadening is additive | `GET /api/w/[workspaceId]/audit` authorization |
| D-02d | Is one-way sharing accepted, and for which horizon? | `DEFERRED` | P1: none. P2/P3: one-way `PERSONAL → WORKSPACE` may ship; reverse deferred until references/artifacts/comments/audit are analyzed | Treating one-way as permanent would foreclose a later product need; leaving it open requires a reference-invalidation design before unshare | **No** — no share endpoints in P1 (§11.2) | P2/P3 share UI, `sharedAt`, audit events, future reference invalidation |
| D-11 | Attribution/content fate on member departure | `NEEDS PRODUCT OWNER INPUT` | Retain author snapshot; do not cascade-delete contributions; reassign or archive personal content | Current cascades erase authored annotations/comments (`schema.prisma:408,452`), conflicting with contribution history; leaving unresolved risks data loss in P3 | **No** — P1 must avoid cascade-deleting contributions; final policy needed before P3 | Membership removal, author snapshots, P3 visibility |

Each item retains its recommendation; none is `APPROVED`. P1 can proceed **only if** the product owner explicitly accepts the recommended defaults. Deferring an item does not convert its recommendation into an approved decision.

### 15.1 Open items from the P5 product-vision update (v2 — §0V)

These are **P5/P6 decisions, not P1 blockers**. All remain `PROPOSED` / `NEEDS PRODUCT OWNER INPUT`; none is `APPROVED`. The illustrative node and relationship candidate lists in §0V.3 are **not** an approved taxonomy.

| ID | Question | Status | Recommendation | Blocks P1? |
|---|---|---|---|---|
| D-12 | Universal generic `KnowledgeNode` store vs typed entities + `KnowledgeRelation` edges + graph projection | `PROPOSED` | Typed canonical entities + `KnowledgeRelation` + read-time projection (§0V.12); no universal node store | No — P5 |
| D-13 | Relationship origins, human/AI separation and verification workflow; evidence fields | `PROPOSED` | `origin=HUMAN|AI_SUGGESTED`, `status=proposed|verified`, evidence/explanation; AI edges never auto-verify | No — P5 |
| D-04b / D-13 | Approved relationship predicate vocabulary (the §0V.3 list is illustrative) | `NEEDS PRODUCT OWNER INPUT` | Small versioned vocabulary; user-defined predicates only after a concrete need | No — P5 |
| D-14 | Initial graph view defaults, filter set and performance/depth caps | `PROPOSED` | Papers + topics first; progressive disclosure; bounded, paginated neighborhoods | No — P5 |
| D-15 | Which interactions are personal vs visible; whether `Contribution` is an entity or an attribution/Activity projection | `NEEDS PRODUCT OWNER INPUT` | Contribution as attribution + Activity (no parallel artifact copy); reading activity personal by default | No — P3 semantics / P5 integration |
| D-16 | Paper Workspace deep-link payload and context display | `PROPOSED` | Carry `fromEntityType`, `fromEntityId`, optional `relationshipId`; authorization-checked | No — P5 |
| D-17 | Workspace AI evidence/inference labelling and citation requirements | `PROPOSED` | Three explicit tiers; never present AI hypothesis as a team finding; traceable references | No — P6 |
| D-18 | Paper AI vs Workspace AI scope boundary | `PROPOSED` | Two complementary scopes per §0V.8; no competing implementations | No — P5/P6 |
| D-19 | Task layer separation and Graph→task navigation | `PROPOSED` | Keep `ResearchTask` canonical; Graph navigates, does not replace, task UI | No — P4/P5 |
| D-03b | Canonical `Topic` entity required for Topic to be a first-class graph endpoint | `DEFERRED` (P2 trigger) | Migrate flat tags/topics into `Topic` before P5 needs typed Topic edges; no generic `KnowledgeNode` | No — P2 dependency for P5 |
| — | Graph visualization library choice (lightweight; select when P5 starts) | `NEEDS PRODUCT OWNER INPUT` | Decide in P5 with a prototype; no dependency added in earlier phases | No — P5 |

### 15.2 Open items from the 2026-11-30 Document Intelligence & Agent Runtime update (§0E)

These items do **not** block the existing Phase 3 decision gate or the P1–P2 work. They gate their own future implementation tasks. None is silently promoted.

| ID | Question | Status | Recommendation | Blocks what? |
|---|---|---|---|---|
| D-38 | Qdrant collection topology (one/multiple collections; representation-per-type), sync/re-index ownership, rebuild/failure behaviour, infrastructure/ops sign-off, and formal retirement of ADR-010/`D-27` | `DECISION REQUIRED` | Relational DB canonical; Qdrant fully rebuildable; filters before similarity; start with a minimal representation set and measure. Do not finalize topology or models without technical assessment | Any Qdrant collection/index/integration; Phase 3H-5 |
| D-36 | Which document representations receive independent embeddings vs hierarchy/relationship retrieval | `PROPOSED TECHNICAL DESIGN` | Start with hierarchy summaries + paragraphs/evidence + tables/figures/equation descriptions; evaluate vectors per type; avoid embedding every node | Phase 3H-4 |
| D-40 | Hermes component-by-component reuse/adapt/independent decision, dependencies, security, licensing/attribution and upgrade strategy | `RESOLVED FOR v1` (M0-R1) | Source-level assessment complete: MIT, pinned v1.0.0, per-user sandbox, Tool Gateway, no dangerous tools, no fork; preserve notices | Agent Runtime implementation (M9-A) |
| D-44 | Memory promotion/consent UX, retention, deletion, audit, encryption, session-vs-memory boundary | `DECISION REQUIRED` | No automatic promotion; no cross-Workspace sync; explicit user action; auditable; deletion/retention policy required before persistence ships | Memory persistence (Phase 10F) |
| D-45 | Concrete isolation mechanism for a shared server-side runtime (process pool/context isolation/quotas/secrets) | `DECISION REQUIRED` | Logical + data isolation mandatory; per-user OS process not required; prove isolation with tests | Agent Runtime deployment (Phase 10B/10C) |
| D-46 | Model-selection policy (per user, per Workspace, deployment default), local/self-hosted transport and SSRF/allow-list policy | `DECISION REQUIRED` | Provider abstraction now; no final selection policy invented; local endpoints need an explicit secure transport policy | Agent model execution (Phase 10B/10G) |
| D-47 | Detailed tool-authorization matrix, agent-generated write policy, audit events, rate/cost limits, secret handling | `DECISION REQUIRED` (invariants already approved) | Server-side authorization on every tool; prompts are not a boundary; no agent write without domain authorization/audit | Workspace tool integration (Phase 10D) |
| D-42 | Skill data model, versioning, portability and deletion semantics | `APPROVED REQUIREMENT`; schema `PROPOSED` | User-owned Skill rows with server-side ownership checks; no sharing/publishing | Skill persistence (Phase 10E) |
| — | Skill sharing/publishing/collaborative Skill management | **OUT OF SCOPE / DEFERRED** | Do not implement; revisit only with a new approval | — |
| — | Automatic memory promotion or cross-Workspace memory synchronization | **PROHIBITED** | Never automatic; only an explicit, controlled, consented operation after `D-44` | — |
| — | Dedicated per-user OS process/container for every Agent | **NOT REQUIRED** | Shared runtime with enforced logical/data isolation; revisit only if isolation testing proves it necessary | — |
| — | Hermes CLI/Telegram/Discord/gateway/desktop/scheduler as ResearchFlow surfaces | **EXCLUDED** (may be reconsidered independently) | Not current requirements; do not integrate | — |
| — | Cross-paper Knowledge Graph expansion / Research Lineage | **OUT OF SCOPE** for this update | Preserve existing `D-12`–`D-19`/`D-21` status; document-level intelligence is separate | — |

---

## 16. Explicit P1 readiness assessment

**Verdict: NOT READY for implementation.** *(Historical verdict, preserved.)*

> **Amendment (2026-11-22):** the Product Owner has explicitly approved all P1 decisions, technical recommendations and open-item defaults recorded in §0A. The approval gate is **satisfied**; P1 implementation is authorized. The table below is retained as the historical record of the pre-approval state.

The contract in §§6–14 is complete, internally consistent and precise enough for a separate coding agent. The **only** blocker is the approval gate:

| Blocker | Type | Resolution required |
|---|---|---|
| No decision carries `APPROVED` status | Approval | Explicit product-owner sign-off on D-01, D-02, D-06 (incl. D-06b private storage and D-06c legacy URL migration), D-08, D-09 and technical D-03a/04a/05a/07/10a |
| v2 P5 direction is unapproved (D-12–D-19, §0V) | Approval (P5, not P1) | Explicit product-owner sign-off on the Knowledge Graph, visualization, activity/contribution, navigation, Workspace AI and task-integration decisions; the proposed node/relationship candidate lists are illustrative, not an approved taxonomy |
| Owner deleted/disabled (D-01c) | Product input | Answer or accept recommended default |
| Retention periods and audit-after-purge (D-08b/c) | Product input | Answer or accept recommended defaults |
| Audit read role (D-08) | Product input | Confirm OWNER-only |
| Unshare horizon (D-02d) | Deferred product input | Not needed for P1; for P2/P3 confirm whether one-way sharing is acceptable and the trigger for unshare analysis (§3.2 C-03) |

**Technically ready:** once the above are confirmed, P1 can start without further product-level assumptions. No implementation was started in this phase.

### P1-T10 implementation & validation status (2026-11-23)

> This subsection records actual T09/T10 results; it does not change any decision status above.

- **Implemented and validated:** route-authoritative workspace context; composite tenant FKs and deterministic backfill; private workspace-owned storage with reference checks; worker execution-time workspace/resource/membership validation (T10-A/B); mandatory workspace validator in the worker type contract; DB-enforced append-only `AuditEvent` (T10-E); OWNER-only audit access tests; focused Playwright workspace-isolation suite (T09, 11 scenarios passing on staging).
- **Hardening added in T10:** verified private destination objects before legacy revocation; cutover flag that disables legacy snapshot pruning; opt-in, verification-gated S3 legacy invalidation; per-paper failure isolation; cron and deferred-callback workspace state re-checks.
- **Still blocked / not validated:** **legacy storage migration is NOT COMPLETE** — no production object-level verification has been performed; S3 bucket-policy/Blob store anonymous denial remains an operator action; the `NOT NULL` Contract step remains blocked by unresolved `MigrationIssue` records (see `docs/P1-DATABASE-CONSTRAINT-STATUS.md`).
- **P1 overall status:** **PARTIALLY COMPLETE**. Do not declare P1 complete while storage confidentiality verification and the constraint Contract step remain open. See `docs/P1-LEGACY-MIGRATION-RUNBOOK.md`.

### P1-T12 implementation & validation status (2026-11-24)

> This subsection records actual T11/T12 results; it does not change any decision status above.

- **Fixed:** legacy S3 `papers/` objects are now migrated byte-for-byte into workspace-scoped private destinations (one per active owning workspace), with byte-count + SHA-256 + privacy verification before any reference is written. Previously they were only flagged.
- **Fixed:** `MigrationIssue` no longer overwrites a specific diagnosis with a later, less specific one. `firstReason`/`firstDetail` are immutable and `MigrationIssueEvent` is an append-only history (`OBSERVED`/`REOPENED`/`RESOLVED`). Resolution requires an explicit reason.
- **Fixed:** the cutover marker has coherent lifecycle semantics; a resolved marker is `MIGRATION_COMPLETE`, never `MIGRATION_IN_PROGRESS`, and it is not resolved while ownership/byte/verification work remains.
- **Validated:** 22 mock-provider migration tests + 19 issue/cutover tests + 7 destination-integrity tests; 641 web tests total across 62 files; 30 migrations on a fresh disposable PostgreSQL database; zero drift; pre-existing issue backfill verified on a separate disposable database; 11/11 Playwright workspace-isolation tests pass.
- **Still blocked / not validated:** **legacy storage migration is NOT COMPLETE**. No real S3/MinIO or Blob provider was available, so provider ACLs, bucket-policy anonymous denial and credential-free GET were not verified. `P1_S3_INVALIDATE_LEGACY` was never enabled. The `NOT NULL` Contract step remains blocked by unresolved `MigrationIssue` records.
- **P1 overall status:** **PARTIALLY COMPLETE**. This task does not authorize production migration.

### P1-T13 final closure (2026-11-24)

> This subsection supersedes the status lines above. It does not change any decision status; historical T10/T12 status text is preserved.

- **Engineering scope closed.** The final audit found and fixed: non-migration uploads persisting references after an indeterminate privacy check (`storePrivatePdf` now verifies integrity + privacy and fails closed); a preserved S3 source being misreported as an anonymous private leak; evidence-based auto-resolution ignoring a historical ownership ambiguity; the pre-T12 cutover marker repair; bootstrap workspaces missing `createdById`; invitation acceptance into archived/deleted workspaces; and `MigrationIssueEvent` being append-only only in application code.
- **Provider verification:** a disposable S3-compatible server was started and its binary integrity verified, but it refused all S3 operations without a non-production license; AWS S3 and Vercel Blob credentials/stores were unavailable. All three providers are `BLOCKED_OPERATOR_ACTION` and **no live-provider evidence is claimed**. See `P1-CLOSURE-REPORT.md` §9.
- **Database constraints:** `PaperFile.ownerWorkspaceId`, `PaperFileExtract.ownerWorkspaceId`, `PaperChatMessage.workspaceId` and `PaperAnalysis.workspaceId` remain **BLOCKED_BY_UNRESOLVED_DATA**; `Workspace.createdById` remains **INTENTIONALLY_NULLABLE**. This is documented data cleanup, not a P2 prerequisite.
- **P1 engineering status:** **ENGINEERING COMPLETE — PROVIDER VERIFICATION PENDING**. This is not a production-readiness claim. Production migration and release remain blocked on the operator actions in `P1-CLOSURE-REPORT.md` §10–§11.
- **Next phase:** P2 Knowledge Hierarchy; see `P2-knowledge-hierarchy-plan.md`.

---

## 17. Evidence index

| Claim | Evidence |
|---|---|
| Single-workspace auth via `findFirst`; `CurrentUser.workspaceId` | `apps/web/lib/auth.ts:5-35` |
| Session payload is `{userId}` only; HMAC signing, httpOnly/sameSite=lax | `apps/web/lib/session.ts:7-9,11-49` |
| One-shot bootstrap creates one hard-coded Workspace | `apps/web/app/api/bootstrap/route.ts:16-22,40-56` |
| Multi-workspace data model (Workspace/membership/invitation) exists | `packages/db/prisma/schema.prisma:105-146` |
| Roles and permission helpers; admin moderation of any annotation/comment | `packages/core/src/permissions.ts:1-44` |
| Existing-user invitation acceptance creates a new account | `apps/web/app/api/invitations/[token]/accept/route.ts:60-85` |
| "Personal" is a cookie lens, not a permission | `apps/web/lib/view-mode.ts:4-8,16-22`; `annotations/route.ts:82-99` |
| Composite FK discipline for tenant rows | `packages/db/prisma/schema.prisma:407,451,470`; `comments/route.ts:64-72` |
| S3 key already workspace-prefixed | `packages/storage/src/pdf-storage.ts:10-12`; `papers/route.ts:168`; `download/route.ts:56-60` |
| `PaperFile` has no workspace; reads use `files[0]` | `packages/db/prisma/schema.prisma:364-377`; `file/route.ts:19-37,74-80` |
| Blob objects created with `access: "public"` and `allowOverwrite: true`; URL on global `Paper` | `papers/route.ts:185-195`; `lib/pdf-snapshot.ts:113-120`; `paper-pdf.ts:11-13` |
| Blob cleanup by global `paperId`; legacy `del()` path | `lib/pdf-snapshot.ts:159-224` |
| Global extracted text and bare-`paperId` lookup; caller must verify tenancy itself | `packages/db/prisma/schema.prisma:300-308`; `lib/paper-text.ts:70-119` |
| No file replacement/deletion route (only `WorkspacePaper` archive) | `app/api/papers/[paperId]/remove/route.ts:10-35` |
| S3 config has no public/private flag — bucket policy governs | `packages/storage/src/object-storage.ts:1-14` |
| `PaperChatMessage` lacks `workspaceId`; `PaperAnalysis.workspaceId` has no relation | `schema.prisma:289-298,177-193` |
| Activity declared but contribution events not emitted; not an audit log | `lib/background/activities.ts:16-20`; `app/api/activities/route.ts:7-12`; `schema.prisma:524-545` |
| Metadata sanitizer | `apps/web/lib/background/sanitize.ts:1-46` |
| Worker re-reads status but not Workspace | `apps/web/lib/background/worker.ts:56-62,122-140` |
| SSRF and credential guarantees | `lib/safe-fetch-url.ts:1-19`; `../EMBEDDING_ARCHITECTURE.md:88-107`; `settings/llm/route.ts` |
| Source ADRs and prior decisions | `docs/architecture/P1-T08-product-architecture-assessment.md:513-585,714-728`; v1 of this document |

---

## 18. Git state and safety verification

**Initial state (recorded before any inspection):** branch `feat/llm-api-key-encryption`; HEAD `81edda5c4f48be3d5400c121b81567d7051b6093`; 48 status entries (29 modified tracked + 19 untracked path groups); `git diff --stat` = `29 files changed, 1036 insertions(+), 140 deletions(-)`; `git diff --check` clean. **No difference from the expected baseline was observed.**

**Safety record (original phase):** no source, schema, migration, API, frontend, config, dependency or test file was modified. No `git add`, commit, push, reset, clean, checkout, stash or restore was executed. All pre-existing uncommitted P1-T03–P1-T07 work remains intact. The only writes were the in-place update of this document (v3) and a minimal §17 consistency addendum to `P1-T08-product-architecture-assessment.md`; no diagram or unrelated documentation was changed.

**Documentation consolidation (later explicit instruction):** all Markdown documentation has since been consolidated under `paper-viewer/docs/` (architecture/product docs in `docs/architecture/`, the audit and repo-level docs at the `docs/` root); `README.md` remains at the repository root. The `docs/` entry was removed from `.gitignore`, so these documents are no longer ignored and will appear as untracked files ready to be added by the repository owner. **No commit, push or staging was performed.** Cross-document links were updated for the new paths. No application source, schema, migration, API, frontend, test, dependency or runtime configuration was changed.

**Final verification:** recorded in the final response accompanying this document.

---

## 19. Change history

| Version | Phase | Changes |
|---|---|---|
| v1 | P0 | Decision briefs, proposed workspace product model, ownership model, matrices, migration constraints and P1 acceptance criteria. No decisions approved. |
| v2 | P0-T02 | Finalized product directions as `PROPOSED` (D-01, D-02, D-06, D-08, D-09), retained technical recommendations, added cross-decision review, lifecycle/membership/authorization/ownership/context/API/migration/regression contracts, deferred decisions and readiness assessment. No decisions approved. |
| **v3** | **P0-T03** | **C-01:** added principal taxonomy (`U`/`V`/`N`) and creation-authorization exemption across §3.1, §5, §6, §8/§8.1, §10.2, §11, §13, §14. **C-02:** prohibited public object access; defined Option A (private authenticated routes) and Option B (short-lived signed URLs), covered all file operations and derived artifacts, added mandatory legacy public-object/URL migration and two-Workspace validation across §1, §2 (D-06b/c), §3.3/§3.3.1–3.3.4, §5, §9, §11.4, §12, §13, §14, §17. **C-03:** clarified P1/P2/P3 unshare horizons and one-way sharing scope in §2, §3.2, §15. **C-04:** preserved all product-owner decision statuses and added consequences/blocks-P1/implementation-impact columns in §15; no decision promoted to `APPROVED`. Added this change history. |
| **v4** | **P5 vision update** | Added §0V (PROPOSED v2 product vision: platform definition, four-subsystem P5 scope, graph engine, visualization, activity/contribution layer, Paper Workspace navigation, Workspace AI, two assistant scopes, task layering, product experience, historical reconciliation, and SQL trade-off analysis). Added D-12–D-19 to §2 (`PROPOSED`), P5 refinement notes to §4 and §11.2, an unapproved-vision blocker row to §16, and this row. **No existing decision, status or identifier was changed; no decision promoted to `APPROVED`.** |
| **v5** | **OPEN-6 closure + future lineage registration** | Added §0B Product Owner approval record (2026-11-30). Added `D-20` (archived Project lifecycle/retrieval, `APPROVED`) and `D-21` (Derived Research Projects / Research Lineage, `DEFERRED` — registered only) to §2 and §15. Updated the approved/not-approved summary. Added ADR-021 (registered direction, not approved) and `FUTURE-RESEARCH-LINEAGE.md`. **No runtime behavior changed; no P5/P6 decision promoted.** |
| **v6** | **Phase 3 architecture decision gate** | Added §0C (decision-gate record; **no approval granted**). Added `D-22`–`D-32` to §2 and §15: document tenancy (`D-22`, `DECISION_REQUIRED`), citation standard (`D-23`, `PROPOSED`), versioning (`D-24`, `PROPOSED`), retrieval version scope (`D-25`, `DECISION_REQUIRED`), retention (`D-26`, `DECISION_REQUIRED`), pgvector (`D-27`, `PROPOSED`), queue reuse (`D-28`, `PROPOSED`), Docling/fallback (`D-29`, `PROPOSED`), cross-Workspace dedupe (`D-30`, `DEFERRED`), legacy bridge (`D-31`, `PROPOSED`), superseded-citation UX (`D-32`, `DECISION_REQUIRED`). Added `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` and ADR-022–ADR-025. **`D-10b` remains `DEFERRED`; no decision promoted; no runtime behavior changed.** |
| **v7** | **Phase 3 Product Owner approval record** | Added §0D (2026-11-30): `D-22`, `D-10b` (Option C), `D-25`, `D-26` (dependency-based) and `D-32` (user-confirmed re-anchoring) `APPROVED`; `D-23` finalized as a technical standard by engineering architecture. Updated §0C with a final-status column while preserving the pre-approval record; updated §2, §15 and the change history. Added ADR-026 (D-25), ADR-027 (D-26) and ADR-028 (D-32); updated ADR-012/022/023/024 statuses. **T3-0 PASS; T3-1 authorized.** `D-21`/`D-30` remain `DEFERRED`; `D-24`/`D-27`/`D-28`/`D-29`/`D-31` remain technical proposals. **No runtime, schema, migration, API, UI, worker or test change.** |
| **v8** | **Document Intelligence, Agent Runtime & User Memory requirement update** | Added §0E (2026-11-30): hierarchical paper intelligence (`D-33`–`D-36`), Qdrant as intended vector store and `D-27` reassessment (`D-37`/`D-38`), Hermes-based Agent Runtime (`D-39`/`D-40`), per-user Agent identity (`D-41`), private Skills (`D-42`), hybrid memory Option C (`D-43`/`D-44`), server-side runtime/provider abstraction (`D-45`/`D-46`) and Agent security invariants (`D-47`). Added conflict register, conceptual architecture and explicit non-authorization scope. Updated §2 register, §15.2 open items and this history. Added/updated `ARCHITECTURAL_DECISIONS.md` ADR-029–ADR-038, `AGENT_RUNTIME_ARCHITECTURE.md`, `QDRANT_ALIGNMENT.md`, `DOCUMENT_INTELLIGENCE.md`, `AI_RAG_ARCHITECTURE.md`, `DATA_MODEL.md`, `SYSTEM_ARCHITECTURE.md`, `SECURITY_DESIGN.md`, `EMBEDDING_ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md` and `IMPLEMENTATION_PLAN.md`. **Qdrant is the intended store; pgvector is not approved; `D-38`/`D-40`/`D-44`/`D-45`–`D-47` details remain open. No runtime, schema, migration, API, UI, worker, Qdrant, Hermes or memory implementation.** |
| **v9** | **Phase 3 vector-infrastructure reconciliation** | Propagated the approved Qdrant direction (`D-37`) through the Phase 3 decision surfaces. **`D-27` is now `SUPERSEDED IN DIRECTION`** and must not be implemented; its formal retirement remains `D-38` (`DECISION REQUIRED`). Updated §0C, §0D.1/§0D.3/§0D.8, §0E.2 open items, §2, §15 and this history. Updated ADR-010/ADR-011/ADR-024/ADR-031, the Phase 3 report (§0.2, D-27, T3-1/T3-1a/T3-5/T3-5a), `DATA_MODEL.md` §4.5, `IMPLEMENTATION_PLAN.md`, `DEVELOPMENT_ROADMAP.md`, `AI_RAG_ARCHITECTURE.md`, `DOCUMENT_INTELLIGENCE.md`, `EMBEDDING_ARCHITECTURE.md` and `QDRANT_ALIGNMENT.md`. **T3-0 remains PASS; T3-1 remains authorized independently of Qdrant deployment; T3-5/T3-5a depend on finalized D-38.** No runtime, schema, migration, API, UI, worker, Qdrant collection/index or pgvector change. |
| **v10** | **C3b delivery-status reconciliation** | Added §0F (delivery status only): Research Library L1a `PASS` for WORKSPACE-only, `PRIVATE` not activated, `TASK_PARTICIPANTS` approved-with-modification but not implemented, L1b not ready/not authorized pending a finalized `TaskManager` representation; P4 `CLOSED WITH DOCUMENTED GATE` with T06 decision-gated/not started; roadmap Phase 5 `PARTIAL` with citation/AI-answer publishing blocked; Solidtime assessment only with `UD1`–`UD13` unresolved. Corrected the approved-decisions summary to state that T3-0 is PASS and T3-1 is authorized. **No decision changed; no runtime, schema, migration, API, UI, worker, Qdrant, Hermes or memory implementation.** |
| **v11** | **M0-R1 Hermes adoption correction** | Added §0E.11: adopts Hermes Agent v1.0.0 as the runtime (MIT, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`), supersedes the M0 D10 deferral, resolves D-40 for v1, amends D7/D8/D9, and records the per-user sandbox + Tool Gateway + LLM Proxy + event mirror architecture. Added `HERMES-INTEGRATION-ARCHITECTURE.md`, `HERMES-CUSTOMIZATION-STRATEGY.md`, `audits/M0-R1-HERMES-ASSESSMENT.md`, `audits/M0-R1-EXECUTION-LOG.md`, `audits/M0-R1-FINAL-REPORT.md`; updated the Agent decisions/roadmap/security contract, ADR-047/ADR-052–056 and cross-references. **No runtime, schema, migration, API, UI, worker, dependency, environment or Hermes implementation.** |

**No product direction was changed by P0-T03.** The corrections resolve internal inconsistencies and close a critical security gap in the storage contract; they do not alter the D-01/D-02/D-06/D-08/D-09 directions supplied in P0-T02.
