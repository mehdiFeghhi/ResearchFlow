# Architectural Decisions (ADRs)

**Status:** Accepted and proposed decisions with rationale and trade-offs. Each ADR: Context → Decision → Consequences (positive / negative) → Alternatives → Status. Status labels distinguish `Accepted`/`APPROVED` technical standards from `PROPOSED` technical proposals and from Product Owner decisions.

---

## ADR-001 — Extend the monolith; add one worker plane, no microservices

- **Context:** The new work (Docling, embeddings, graph build, report rendering) is *compute*, not service-boundary, work. The current monolith is coherent, cleanly factored, and well-tested. Self-hosting is a goal.
- **Decision:** Keep Next.js as the main app and PostgreSQL as the single source of truth. Add **one** background worker process sharing the same codebase/schema. No service decomposition.
- **Consequences:** One deployable app image + one worker + sidecar; one transactional boundary; no distributed-transaction or service-discovery burden. Long jobs leave request handlers.
- **Alternatives:** Microservices (rejected: network failure modes, schema sprawl, ops burden contradicts self-hosting); pure serverless cron (rejected: function timeouts — existing `maxDuration=300` already strained).
- **Status:** Accepted. **2026-11-30 clarification (history preserved):** PostgreSQL remains the single source of truth for domain data. A **derived, rebuildable Qdrant vector index** and a server-side Agent Runtime are infrastructure planes, not domain services; they do not transfer domain truth out of PostgreSQL. The Qdrant infrastructure decision remains `D-38` (engineering + ops). See ADR-031 and P0 §0E.2.

## ADR-002 — Docling as an internal HTTP sidecar (no DB)

- **Context:** Docling is Python; the app is Node. No production Node binding exists; `docling-serve`/FastAPI is the supported path.
- **Decision:** Run a **stateless** Python sidecar exposing `POST /convert`, called only by the worker over a private network. It holds no product state and no business rules.
- **Consequences:** Two images (app + Python); all orchestration/persistence/permissions stay in TypeScript (tests apply); internal-only exposure.
- **Alternatives:** In-process Node bindings (not production-ready); full Docling microservice with its own DB (splits the transactional story, contradicts ADR-001).
- **Status:** Accepted.

## ADR-003 — Postgres `SKIP LOCKED` job queue (not Redis/BullMQ)

- **Context:** Need retries, backoff, idempotency, and scheduling. The codebase already proves a claim/lock pattern (`DailyDigest.lockedAt`, conditional `updateMany`) and idempotency-by-unique-constraint. Redis is declared but unused.
- **Decision:** Store jobs in Postgres (`ExtractionJob` + a generic queue when a second async domain appears). Claim with `SELECT … FOR UPDATE SKIP LOCKED` / conditional `update` with a stale-lock TTL. Retries/backoff/dead-letter implemented in the worker. Enqueue in the same transaction as the domain write.
- **Consequences:** Zero new infrastructure; one DB to back up; enqueue cannot be lost; idempotency by unique key. We own the retry mechanics (more code to test).
- **Alternatives:** BullMQ/Redis (mature but adds a hard runtime dependency and a second source of truth for job state; Redis retained here only for rate limiting); Vercel `after()`/cron (cannot host long Docling jobs).
- **Status:** Accepted.

## ADR-004 — Project is flat; ResearchArea is the single hierarchy

- **Context:** The brief lists both `Project` and `ResearchArea`, and requires a hierarchical Research Tree via `parentId`. Two competing trees would confuse users and complicate queries.
- **Decision:** `ResearchArea` is **the** tree (`parentId`, adjacency list + recursive CTE; papers↔areas M2M, tasks→area single). `Project` is a flat collaboration container (nullable `projectId` on `WorkspacePaper`).
- **Consequences:** One clear hierarchy; papers can span multiple areas (taxonomy) but live in one project (folder). Project nesting can be added later without touching the tree.
- **Alternatives:** Both hierarchical (rejected: ambiguity, duplicate tree UIs); merge them (rejected: brief requires both; different semantics).
- **Status:** Accepted.

## ADR-005 — Defer `ProjectMember`

- **Context:** Workspace membership already grants project access in v1; per-project roles have no consumer yet.
- **Decision:** Do **not** create `ProjectMember` in Phase 1. Specify its shape; add it when the first restricted-project feature appears.
- **Consequences:** Simpler model and RBAC now; purely additive later. Reduces premature abstraction.
- **Alternatives:** Build now (rejected: no current requirement).
- **Status:** Accepted (deferred). **Implemented as decided in P2/T2-2 (2026-11-30):** `Project` + `WorkspacePaper.projectId` exist; no `ProjectMember` was created and project access remains workspace membership.

## ADR-006 — Knowledge graph = `Finding` nodes + `FindingRelation` edges (no GraphNode/GraphEdge)

- **Context:** The brief requires first-class typed relationships; the audit suggested generic `GraphNode`/`GraphEdge` with `refId`.
- **Decision:** `Finding` is the node; `FindingRelation` is a first-class edge with a typed `kind` enum and provenance. No generic node/edge tables.
- **Consequences:** Explicit FKs (no polymorphic `refId` that can't be constrained), simpler, matches the brief exactly; tree/graph stay separate projections. Cost: only findings are graph nodes (sufficient — findings are the "claims" that relate).
- **Alternatives:** Generic GraphNode/Edge (rejected: weaker integrity, more tables, not required).
- **Status:** Accepted — **superseded in scope by ADR-016 for the v2 P5 product vision** (recorded here, not rewritten: the v2 vision requires multiple node types, not findings alone). ADR-016 retains this ADR's core principle — no polymorphic generic node store, explicit FKs, typed edges with provenance — while replacing "findings are the only nodes" with a typed-entity graph projection.

## ADR-007 — Self-hosted + worker is primary; Vercel is a degraded reader path

- **Context:** The worker cannot run as a long-lived process on Vercel; new intelligence features need it.
- **Decision:** Support complete self-hosted Compose (app + worker + docling + pgvector Postgres + MinIO + optional Redis + cron) as the primary target. Keep Vercel working for existing reader/collaboration features; worker-only features show "processing" there.
- **Consequences:** Clear support matrix; existing Vercel users not broken; heavy features require self-host.
- **Alternatives:** Refactor to Vercel-only with external job service (rejected: more services, cost, contradicts simplicity).
- **Status:** Accepted. **2026-11-30 amendment (history preserved):** the Compose vector component is now directionally **Qdrant** rather than pgvector (`D-37`, ADR-031); the self-hosted-primary principle is unchanged. The original "pgvector Postgres" wording is historical. Qdrant deployment/topology/ops requires `D-38`.

## ADR-008 — Keep `PaperFile`; wrap it with `DocumentVersion`

- **Context:** `PaperFile` is wired into upload/storage/snapshot code (all tested). The brief needs `Document`/`DocumentVersion` for reprocessing/versioning.
- **Decision:** Add `Document` + `DocumentVersion`; link `DocumentVersion.paperFileId → PaperFile` rather than renaming/replacing it. `PaperFile.status` is deprecated in favor of `DocumentVersion.status`.
- **Consequences:** Zero-risk additive change to the strongest feature; explicit version history; slight duplication (`PaperFile` physical record + version layer), documented.
- **Alternatives:** Rename `PaperFile`→`DocumentVersion` (rejected: high-touch migration of working code, violates "extend, don't rewrite").
- **Status:** Accepted.

## ADR-009 — Keep `Comment`; add `Discussion` for non-paper anchors

- **Context:** `Comment` (threaded, composite FK to `WorkspacePaper`) owns paper/annotation discussions and has E2E coverage. New findings/reports/tasks need discussion + a target for published AI answers.
- **Decision:** Leave `Comment` untouched; add `Discussion` anchored to finding/report/task with the same threading + permission semantics. Future consolidation optional.
- **Consequences:** No risk to the best-tested feature; two thread tables with distinct anchors (documented in UI). Cost: mild conceptual duplication.
- **Alternatives:** Generalize `Comment` to polymorphic anchors (rejected: touches many working call sites/E2E; higher regression risk).
- **Status:** Accepted.

## ADR-010 — pgvector, exact filtered search first, HNSW for scale

- **Context:** Need vector search without a new service; self-hosted backups should be one database. Managed Postgres (Neon) supports pgvector but may need the extension pre-enabled.
- **Decision:** Use pgvector (`CREATE EXTENSION vector`) on the existing Postgres. Start with exact cosine with SQL `workspaceId`/paper filters; add HNSW index, revisit filtered-ANN quality at scale.
- **Consequences:** One DB, one backup, transactional with citations; lexical fallback coexists. Pre-flight extension check required.
- **Alternatives:** External vector DB (rejected: new service, no transactional link to citations, contradicts ADR-001).
- **Status:** Accepted. **2026-11-30 amendment (conflict recorded, not rewritten):** the approved product/architecture direction now selects **Qdrant** as the intended vector store (`D-37`, ADR-031). ADR-010's **pgvector store-choice clause is superseded in direction** but remains `Accepted` history until the formal retirement/ratification decision `D-38` (engineering + ops). `D-10b`'s persistence/RRF/compatibility/fallback decisions are unchanged. `pgvector` must not be described as the intended store. See P0 §0E.2.

## ADR-011 — Hybrid dense + lexical with RRF; lexical-only fallback

- **Context:** Embeddings may be unavailable (endpoint lacks `/embeddings`, jobs pending); embeddings alone miss exact terms/CJK.
- **Decision:** Fuse dense results with Postgres `tsvector` lexical results via Reciprocal Rank Fusion; support a lexical-only provider when embeddings are absent. The original wording named pgvector as the dense source; the **store-choice clause is superseded in direction by ADR-031/D-37 (Qdrant)**. Independent dense + lexical candidate generation and RRF remain approved.
- **Consequences:** Robust relevance and graceful degradation; one extra index (GIN) to maintain; Qdrant becomes a derived dense-index dependency under `D-38`.
- **Alternatives:** Dense-only (rejected: brittle); BM25 service (rejected: new service, Postgres FTS is adequate).
- **Status:** Accepted. **2026-11-30 amendment:** dense store is directionally Qdrant (`D-37`, ADR-031); lexical side remains PostgreSQL; infrastructure/topology `D-38`.

## ADR-012 — Embeddings are workspace-scoped

- **Context:** Embedding model may be configured per workspace (the existing `LlmConfig` is per workspace); tenant isolation at the vector layer is desirable.
- **Decision:** `Embedding` carries `workspaceId`; unique per `(workspaceId, chunkId, model)`. Chunks remain global (extract once); only the vectors are per-tenant.
- **Consequences:** SQL tenant filter on vector search; per-workspace model switching is safe and reversible. Cost: duplicate vectors across workspaces (negligible at self-hosted scale).
- **Alternatives:** Global embeddings with deployment-wide model (rejected: less isolated, less configurable).
- **Status:** Accepted. **Phase 3 amendment (2026-11-30, history preserved):** the vector-scoping principle is retained. The sentence "Chunks remain global (extract once)" is **superseded in scope by ADR-022 (APPROVED, D-22)** because approved D-06c requires private extracted text and every derived representation to be Workspace-owned. `Embedding` remains Workspace-scoped. See `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §4/§7 and P0 §0D.2.

## ADR-013 — Envelope encryption for LLM keys, separate KEK

- **Context:** `LlmConfig.apiKey` is plaintext; masking only helps API output.
- **Decision:** AES-256-GCM with a KEK derived from a dedicated `LLM_KEY_ENCRYPTION_SECRET` (HKDF), versioned for rotation; decrypt in `resolveLlmConfig` only.
- **Consequences:** DB/backup leak no longer exposes keys; rotating auth secret doesn't strand keys; losing the KEK requires re-entry (runbook).
- **Alternatives:** Derive KEK from `AUTH_SECRET` (rejected: couples key validity to auth rotation); plaintext (rejected: current risk).
- **Status:** Accepted.

## ADR-014 — Private AI conversations; explicit publish to shared artifacts

- **Context:** The brief requires private-by-default conversations and explicit publishing to shared research discussions.
- **Decision:** `Conversation` keyed to one user + scope; no shared conversation row. Publishing creates a `Finding`/`Discussion` row (with copied citations, `provenance=ai_assisted`, audit entry).
- **Consequences:** Strong privacy; sharing is deliberate and attributed; closes the `PaperChatMessage` missing-workspaceId leak via migration.
- **Alternatives:** Shared conversations with participants (rejected: complexity, not required).
- **Status:** Accepted (design standard). **Implementation status (2026-12-02):** no `Conversation`/`ConversationMessage` or `Citation` model exists, so private AI conversations with copied citations and AI-answer publishing are **not implemented**. P5 is `PARTIAL`; citation attachment/resolution and AI-answer publishing remain `BLOCKED` on the missing Phase 4 citation/conversation substrate. See `P5-CLOSURE-REPORT.md` and `PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md`. This note does not change the accepted decision.

## ADR-015 — Cite with text-layer-derived rects; Docling bbox is a fallback

- **Context:** Docling bboxes are layout-model estimates, not exact highlight coordinates. The existing highlighter already scrolls/highlights via `ScaledPosition` (proven by `annotation-jump.spec.ts`).
- **Decision:** Page accuracy is guaranteed from provenance; exact region rects are derived from the PDF text layer (pdfjs) using `quotedText` at render time; Docling `bbox` is the fallback; scanned pages navigate to the page only. Cite `quotedText`/`bbox`/`pageNumber` for verification.
- **Consequences:** Citations land correctly and are auditable; no false precision claims. Costs a client-side text-search step per citation click.
- **Alternatives:** Trust Docling bbox (rejected: visibly wrong highlights — explicit brief warning).
- **Status:** Accepted.

---

## v2 P5 product-vision ADRs (PROPOSED — not APPROVED)

> These ADRs record the v2 product-vision update (`P0-product-decisions.md` v4 §0V, D-12–D-19). They are `PROPOSED`, require explicit Product Owner approval, and do not silently change any earlier ADR. Phase labels differ across documents: P5 (P0/assessment) = Phase 7 (roadmap) = Phase 5 (audit).

### ADR-016 — Knowledge graph data model: typed entities + `KnowledgeRelation` edges + read-time projection

- **Context:** The v2 vision requires nodes of several types (`Paper`, `Topic`, `Researcher`, `Note`, `Finding`, `Project`, `Research Task`), not findings alone. `Paper` already exists as a canonical global entity; a universal generic node table would duplicate it and use unenforceable polymorphic `refId`. Trade-off analysis: P0 v4 §0V.12. Supersedes ADR-006's "findings-only" scope; retains its no-generic-store principle.
- **Decision:** Keep canonical typed entities as the source of truth. Add a Workspace-scoped, typed `KnowledgeRelation` edge table (`workspaceId`, `kind`, `subjectType/subjectId`, `objectType/objectId`, `createdById`, `createdAt`, `origin`, `evidence`, `status`) with a unique idempotency key and composite-FK endpoint validation in the API. Map `(entityType, entityId)` to graph nodes at read time (graph projection). No second `Paper` entity; no universal generic `KnowledgeNode` store. `KnowledgeNode` remains the P2 tree substrate only.
- **Consequences:** Strong referential integrity, consistent with existing Prisma/composite-FK patterns, no entity duplication; activities/reading state/tasks stay out of the node store. Cost: projections must be maintained per entity type; Topic needs a canonical home (P2/D-03b) before typed Topic edges.
- **Alternatives:** Universal generic node table (rejected: weak integrity, duplication); Neo4j (rejected: no measured limitation, contradicts self-hosting/single-DB principle ADR-001/007); FK-only derivation (rejected: cannot express supports/contradicts).
- **Status:** PROPOSED.

### ADR-017 — Relationship provenance and human/AI separation

- **Context:** Relationships may be asserted by people or suggested by AI. In a research tool an AI suggestion must not silently become verified knowledge.
- **Decision:** Every relation records `origin` (`HUMAN`|`AI_SUGGESTED`), `createdById`, `createdAt`, `status` (`proposed`|`verified`) and optional `evidence`/`explanation`. AI-suggested edges are proposals requiring explicit human acceptance; automated rebuilds are idempotent (unique key) and never overwrite or delete human edges. All reads are Workspace-scoped and visibility-filtered; provenance is shown in the UI.
- **Consequences:** Evidence traceability and credibility preserved; extra review workflow and fields. Alternatives: single undifferentiated edge table (rejected: loses provenance); auto-verify AI output (rejected: violates product rule).
- **Status:** PROPOSED.

### ADR-018 — Interactive Workspace graph visualization with progressive disclosure

- **Context:** The map must stay readable and performant as a Workspace grows; showing every entity and edge is not acceptable.
- **Decision:** Dedicated per-Workspace graph view with zoom/pan, search, node inspection, connected-entity highlighting, filters (node type, relation type, member, project/topic, time range), neighborhood expand/collapse and cross-entity navigation. Initial view prioritizes papers and topics; other types/activity layers are progressively discoverable. Bounded depth/node counts and paginated neighborhoods; no unbounded traversal. Visualization library chosen in P5 after a lightweight prototype.
- **Consequences:** Good default readability and scale behaviour; requires explicit query contracts and a library decision. Alternatives: full-graph render (rejected: unreadable/slow); decorative static image (rejected: not a functional capability).
- **Status:** PROPOSED.

### ADR-019 — Research Activity & Contribution layer: distinct concepts, privacy-aware

- **Context:** "Making collective activity visible" can easily conflate reading state, events and contributions, and can leak personal interactions.
- **Decision:** Model separate concepts: `ReadingProgress` (existing `ReadingStateRecord`; `UNREAD|IN_PROGRESS|COMPLETED`), `ReadingActivity` (timestamped events — not graph nodes), `Annotation`, `Note`, `Finding`, and `Contribution` as attribution (`authorId`/`ownerId`) plus Activity Feed entries — not a parallel copy of the artifact. Opening a paper does not imply read/completed. Personal interactions are not emitted to the shared feed; D-02 visibility is enforced in SQL.
- **Consequences:** Clear semantics and privacy compliance; requires activity emission across mutation routes and a settled attribution policy (D-11, D-15). Alternatives: one activity node type (rejected: conflation); forcing every event into the graph (rejected: pollutes knowledge with activity).
- **Status:** PROPOSED.

### ADR-020 — Workspace AI: evidence/inference separation; two complementary assistant scopes

- **Context:** A Workspace-level assistant must reason over collective knowledge without presenting AI output as established team knowledge. A Paper-level assistant already exists.
- **Decision:** Workspace AI answers in three explicit tiers — (1) member-recorded finding, (2) synthesized conclusion from multiple sources, (3) AI hypothesis/recommendation — with traceable source references and D-02/D-07/D-09 isolation/visibility. Tier (3) is never presented as (1) and never writes verified knowledge. Paper AI and Workspace AI remain distinct scopes (P0 §0V.8), not competing implementations. No new vector infrastructure unless a concrete retrieval need is approved (D-10a/b).
- **Consequences:** Trustworthy, auditable answers; extra answer-shaping and reference-rendering work. Alternatives: single assistant with a scope switch (rejected: conflates semantics and authorization); vector-first RAG (rejected: premature, separate decision).
- **Status:** PROPOSED. **2026-11-30 note:** the "no new vector infrastructure unless a concrete retrieval need is approved" condition is satisfied **in direction** by approved `D-10b` (persisted hybrid retrieval) and `D-37` (Qdrant intended store); Qdrant infrastructure remains `D-38`. This note does not approve ADR-020 or change its assistant-tier decision.

---

## Future capability ADR (REGISTERED — not approved)

> This ADR records a future design direction only (P0 `D-21`). It is **not** an implementation mandate, does not authorize any schema/API/UI change, and does not approve a generic graph model. A separate design and approval phase is required.

### ADR-021 — Research lineage uses explicit `DERIVED_FROM` relationships; no silent record copying

- **Context:** A user should be able to start a new research Project from a completed or archived Project (e.g. `Mechanistic Interpretability in Transformers — 2026` → `Mechanistic Interpretability — New Developments 2027`) while preserving explicit provenance to the research origin. The new Project is independently managed. Project archival is now approved (D-20) as completion of active work, not removal from searchable knowledge, which makes archived Projects a natural lineage source. No lineage capability exists today.
- **Decision (direction only, not approved for implementation):** Prefer an explicit lineage relationship such as `DerivedProject --DERIVED_FROM--> SourceProject`. Do **not** silently copy all source-project records into the new Project. Preserve the original Project and its historical research outputs. A derived Project may reference prior ReadingReports, ResearchFindings, Discussions and Papers, add new Papers/findings, and record confirmation, refinement, contradiction or supersession of earlier findings without destroying historical provenance.
- **Consequences:** Provenance is explicit and auditable; the source Project remains intact; the new Project is independently managed. Cost: the design must settle reference semantics (snapshot vs live), authorization of source artifacts, lifecycle effects, and revision/provenance rules before any schema exists.
- **Required design investigation:** Whether lineage is between Projects, research outputs, or both; snapshot vs live references; how source artifacts remain accessible under Workspace authorization; whether derived Projects can reference artifacts from another Workspace; how deleted, archived or modified source artifacts affect derived Projects; how findings can be revised without destroying historical provenance; whether lineage supports multiple ancestors or only one source Project. **Cross-Workspace lineage must not bypass tenant isolation.**
- **Explicitly out of scope:** Project cloning; lineage database schema; `DERIVED_FROM` relations; finding versioning or supersession; research lineage UI; cross-Workspace references; Knowledge Graph changes.
- **Alternatives:** Silent deep-copy/clone of the source Project (rejected as direction: duplicates records, loses provenance, and creates divergent copies); a generic graph/Knowledge Graph dependency (rejected: unnecessary and would force a model change merely to express one relation); no lineage (rejected: loses the approved product intent).
- **Status:** **REGISTERED — NOT APPROVED.** Decision register: P0 `D-21` (`DEFERRED`, future design). Scope: `FUTURE-RESEARCH-LINEAGE.md`.

---

## Phase 3 architecture ADRs (status recorded 2026-11-30)

> These ADRs record the 2026-11-30 Phase 3 architecture decision gate and its Product Owner resolution. **Current statuses:** ADR-022 `APPROVED` (Product Owner, D-22); ADR-023 `ACCEPTED` (technical standard, D-23, engineering architecture); ADR-024 product/retrieval scope `APPROVED` (Product Owner, D-10b) while its **pgvector store clause is superseded in direction by ADR-031/D-37 (Qdrant)**; ADR-025 `PROPOSED` (technical, D-28); ADR-026 `APPROVED` (Product Owner, D-25); ADR-027 `APPROVED` (Product Owner, D-26); ADR-028 `APPROVED` (Product Owner, D-32). **ADR-010/D-27 pgvector store choice is historical and superseded in direction; formal retirement is D-38.** None silently changes an earlier ADR. Full evidence and trade-offs: `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`; register: P0 §0D/§0E and `D-22`–`D-38`.

### ADR-022 — Document representations are Workspace-owned; `Paper` remains global identity

- **Context:** The historical blueprint (`DATA_MODEL.md` §1/§4, ADR-012) classifies `Document`, `DocumentVersion`, `DocumentChunk` and extract jobs as global. Approved D-06c requires private PDFs, extracted text and every derived representation to remain Workspace-owned; the Phase 2/3 dependency audit (F3) flags that implementing the blueprint literally would let Workspace B retrieve chunks derived from Workspace A's private upload of the same global `Paper`.
- **Decision (APPROVED 2026-11-30):** `Paper` remains the global bibliographic identity (D-06a metadata dedupe only). `Document` is the Workspace's representation of a Paper (1:1 with `WorkspacePaper` in Phase 3). `DocumentVersion`, extraction runs/pages/blocks, `ChunkSet`, `DocumentChunk`, `Embedding` and `Citation` all carry `workspaceId` and use composite tenant FKs. Cross-Workspace sharing means shared identity only — never shared private bytes, extracted text, chunks, vectors or citations. Content-addressed object keys remain per-Workspace implementation detail; cross-Workspace dedupe is deferred (D-30).
- **Consequences:** Database-enforceable isolation; duplicate extraction/vectors per Workspace; no global chunk cache. Older ADR-012 "chunks global" clause is superseded in scope; its vector-scoping principle is retained.
- **Alternatives:** Global documents + application ACL (rejected: contradicts D-06c; one missed predicate leaks); global content-addressed blobs with global derived data (rejected); Option C byte-only dedupe (deferred, not required).
- **Approval record:** Product Owner, 2026-11-30, decision `D-22` (confirmation of D-06c). See P0 §0D.2. This confirms the existing tenancy principle; it is **not** permission to introduce global document sharing.
- **Status:** **APPROVED (D-22, 2026-11-30).** Implementation remains governed by the Phase 3 plan; approval of the decision does not implement it.

### ADR-023 — Citations are pinned to an immutable extraction snapshot with explicit coordinates

- **Context:** P5 citation acceptance is blocked; no `Citation`/`DocumentChunk` exists. ADR-015 already decides text-layer-derived rects with Docling bbox as fallback, but not page/offset/version semantics.
- **Decision (ACCEPTED 2026-11-30):** A citation is pinned to `workspaceId + documentVersionId + extractionRunId + chunkId` and stores `quotedText`, 1-based physical `pageNumber`, Unicode code-point offsets over the pinned page snapshot, PDF-point bboxes (top-left origin, unrotated page, stored rotation, multi-region array) and `sourceTextSha256`. Resolution order: pinned chunk+quote → pinned page search → stored bbox → page-only. Never silently re-resolve to a newer extraction. Re-anchoring is explicit, user-confirmed and audited (D-32).
- **Consequences:** Historical citations remain resolvable after re-extraction; stale sources are visible rather than silently moved; offsets require code-point (not UTF-16) handling.
- **Alternatives:** Latest-version auto-resolution (rejected: silently points at different text); chunk-only references (rejected: no page/region); byte offsets (rejected: ambiguous for UTF-8/UTF-16/CJK).
- **Approval record:** Engineering architecture, 2026-11-30, technical standard `D-23`. This is **not** a Product Owner decision. Evidence: ADR-015 (Accepted) and the Phase 3 report §8; the product-facing UX is `D-32` (Product Owner, approved 2026-11-30).
- **Status:** **ACCEPTED (technical standard, D-23, 2026-11-30).** Citation generation, AI publishing and UI remain unimplemented.

### ADR-024 — Persist Workspace-scoped chunk embeddings in PostgreSQL/pgvector; fuse with lexical RRF

- **Context:** D-10a deferred vector persistence; D-10b is the activation trigger. T4-1 demonstrates a concrete retrieval need but only reranks the lexical top-24 at query time. D-10b was approved on 2026-11-30 (Option C). The store direction is now Qdrant (`D-37`); the historical pgvector choice (`D-27`) is superseded in direction, and Qdrant infrastructure remains `D-38`.
- **Decision (APPROVED 2026-11-30 for product/retrieval scope):** Persist one embedding per `(workspaceId, chunkId, model, dimensions, configFingerprint)`; generate independent dense candidates; fuse lexical and dense lists with RRF (k≈60); degrade to lexical on missing/stale/failing embeddings. **Historical store clause:** "Store in PostgreSQL/pgvector..." is superseded in direction by ADR-031/D-37 (Qdrant); PostgreSQL remains canonical for embedding metadata. Never compare vectors from different models/dimensions/fingerprints.
- **Consequences:** True hybrid recall; batch write cost/storage duplication per Workspace; requires a derived Qdrant index (`D-38`) and a re-embedding/rebuild path; model changes are additive, not destructive.
- **Alternatives:** Query-time embeddings only (rejected as target: no independent dense recall); external vector DB (rejected: second source of truth/ops burden); app-side cosine over arrays (rejected: unbounded memory/latency).
- **Approval record:** Product Owner, 2026-11-30, decision `D-10b` (Option C). The store direction is **Qdrant** (`D-37`); the historical pgvector implementation (`D-27`) is **superseded in direction** and must not be built. Qdrant infrastructure/topology/sync/re-index/backup/ops remains `D-38` (`DECISION REQUIRED`) and must be finalized before T3-5/T3-5a. See P0 §0D.3/§0E.2.
- **Status:** **APPROVED in product/retrieval scope (D-10b, 2026-11-30); store direction is Qdrant (D-37), infrastructure D-38.** No persistence code exists yet. The title's "PostgreSQL/pgvector" and the `D-27` pgvector detail are **historical and superseded in direction by ADR-031/D-37**. Persistence, independent dense/lexical retrieval, RRF, compatibility fingerprinting and lexical fallback remain approved. Qdrant topology/retirement is `D-38`; no implementation is authorized.

### ADR-025 — Reuse `BackgroundTask`; `ExtractionRun` is domain provenance, not a second queue

- **Context:** The blueprint's `ExtractionJob` duplicates the existing `BackgroundTask` claim/lease/retry/idempotency machinery (ADR-003). Two job states would diverge.
- **Decision (recommended):** Keep `BackgroundTask` as the only queue/execution record. Add a Workspace-owned `ExtractionRun` for engine/version/config provenance and result identity (a successful run is the extraction result). `DocumentVersion` points to the active run and active chunk set; pointers flip transactionally after success.
- **Consequences:** One retry/claim implementation; domain history separated from operational state; no duplicate job table.
- **Alternatives:** Second `ExtractionJob` queue (rejected: duplicate state, divergent retries); put all provenance on `BackgroundTask` (rejected: mixes operational and domain concerns, payload must not carry document content).
- **Status:** **PROPOSED (technical, D-28).** Not a T3-0 gate dependency; must be finalized by engineering before T3-2 relies on it.

### ADR-026 — Normal retrieval uses the active document version; historical citations resolve separately

- **Context:** Multiple `DocumentVersion` rows, `ExtractionRun` attempts and `ChunkSet` generations may coexist. Retrieving all of them would duplicate near-identical chunks and mix OCR outputs.
- **Decision:** Normal retrieval uses only the active `DocumentVersion`, and within that version only the active `ExtractionRun` and active `ChunkSet`, selected by explicit pointers — never by "latest `createdAt`". Historical citations remain pinned to their original immutable source and are resolved directly by their pinned IDs. Historical source resolution must not silently switch to a newer version or extraction. The two behaviors are separate.
- **Consequences:** Predictable, bounded retrieval; no duplicate historical generations; historical citations stay resolvable but are visibly tied to their original source. Re-anchoring is a separate, user-confirmed action (ADR-028). No scope widening on empty results.
- **Alternatives:** Retrieve all versions (rejected: duplicate chunks, OCR mixing, cost); latest-version auto-resolution for citations (rejected: silent source drift); delete historical versions (rejected: destroys provenance and is governed by ADR-027).
- **Approval record:** Product Owner, 2026-11-30, decision `D-25`. See P0 §0D.4.
- **Status:** **APPROVED (D-25, 2026-11-30).** Policy/architecture only; T3-7 implements it.

### ADR-027 — Historical version retention is dependency-based

- **Context:** Chunks, pages, runs and versions are immutable and may be referenced by citations and research artifacts. No retention duration or purge policy exists.
- **Decision:** A historical version must not become eligible for cleanup while any recorded dependency exists. Dependencies include citations, research reports, findings, tasks, notes and other persisted research artifacts that reference the version or its extracted content. Every recorded dependency must be explicitly removed before the corresponding data becomes eligible. Archiving an artifact does not automatically remove its dependency. Replacing the active version or re-extracting must not delete historical versions, runs, chunks or citation targets. No retention duration is invented; this is not unconditional permanent retention.
- **Consequences:** Provenance and live citations are protected; storage growth is possible until a lifecycle policy exists. The schema may support retention, but no automatic destructive prune may be enabled. Permanent deletion, legal erasure, Workspace deletion and dependency-removal semantics remain future lifecycle-policy decisions.
- **Alternatives:** Keep everything forever unconditionally (rejected: not a policy and storage-unbounded); time-based purge (rejected: can destroy live citations); citation-only retention (insufficient: other artifacts also depend); implicit removal on archive (rejected: archive is not dependency removal).
- **Approval record:** Product Owner, 2026-11-30, decision `D-26`. See P0 §0D.5. Future lifecycle details are explicitly **not** approved.
- **Status:** **APPROVED (D-26, 2026-11-30), dependency-based retention only.** Purge/erasure/Workspace-deletion mechanics remain future decisions; no purge job is authorized.

### ADR-028 — Stale citations use assisted re-anchoring with mandatory user confirmation

- **Context:** Re-extraction creates new chunks; old citations remain pinned. Automatic re-resolution can silently point at different text, while hiding old citations loses provenance.
- **Decision:** When a new extraction is available, the system may attempt to locate the corresponding passage, calculate and retain a confidence score and matching evidence, and propose a new anchor. It must not automatically update the citation, even at high confidence. The user must explicitly confirm the proposed anchor; insufficient or ambiguous matches require user intervention. The original citation and historical source remain preserved, and the re-anchoring history is retained. No silent redirection to newer extraction results is permitted.
- **Consequences:** Citation integrity is preserved and stale sources remain visible; the UI gains a confirmation flow and history. The decision approves user-visible behavior only; it does not require inventing a complete matching algorithm or confidence threshold now.
- **Alternatives:** Automatic re-anchor (rejected: silent misquoting); hide stale citations (rejected: loses provenance); pin without any re-anchor assistance (rejected: unnecessary user burden).
- **Approval record:** Product Owner, 2026-11-30, decision `D-32`. See P0 §0D.6.
- **Status:** **APPROVED (D-32, 2026-11-30).** UI/API implementation follows T3-8/T4-2/T4-5.

---

## 2026-11-30 Document Intelligence & Agent Runtime ADRs

> These ADRs record the 2026-11-30 requirement update (P0 §0E, `D-33`–`D-47`). They use both the existing ADR status vocabulary and the update-specific labels **APPROVED PRODUCT REQUIREMENT**, **APPROVED ARCHITECTURAL DIRECTION**, **PROPOSED TECHNICAL DESIGN** and **DECISION REQUIRED**. **No earlier ADR is silently rewritten.** Where an earlier ADR conflicts, the conflict is recorded and the earlier text is preserved. No schema, runtime, Qdrant or Hermes implementation is authorized.

### ADR-029 — Hierarchical document intelligence uses a canonical relational element tree plus typed element relationships

- **Context:** Flat OCR/text extraction and arbitrary character chunking cannot represent a paper's internal structure, evidence, or cross-branch relationships. The approved requirement (`D-33`) calls for a hierarchical, semantically enriched paper representation with preserved source evidence and progressive Agent retrieval. A tree alone is insufficient because a paragraph may discuss a figure, a table may support a claim, etc.
- **Decision (APPROVED PRODUCT REQUIREMENT + APPROVED ARCHITECTURAL DIRECTION):** Construct, per Workspace-owned document, an arbitrary-depth element hierarchy (sections, passages, concepts, claims, methods, experiments, results, tables, figures, equations, captions, limitations, future work, and other element types) plus **typed relationships** between elements. The hierarchy and relationships are **canonical relational data**, not a fixed ontology and not a Qdrant-only structure. The illustrative tree in the requirement is not a mandatory schema. Element relationships record origin (`EXTRACTED` / `LLM_INFERRED` / `USER_CONFIRMED`), provenance and optional confidence; user confirmation/correction is retained.
- **Consequences:** Enables structure-aware retrieval, evidence traversal and citation anchoring; requires new persistence and processing work (not authorized here); relationships across branches are first-class but remain **inside one document**, not cross-paper knowledge.
- **Alternatives:** Fixed-depth tree (rejected: cannot represent arbitrary nesting); flat chunks only (rejected: loses structure/evidence); store hierarchy only in Qdrant (rejected: Qdrant is derived and not canonical).
- **Boundary:** This is **document-level intelligence**. It is not the cross-paper Knowledge Graph (`D-12`–`D-19`, ADR-016) and must not be merged with it. See ADR-037.
- **Status:** **APPROVED ARCHITECTURAL DIRECTION.** Schema in `DATA_MODEL.md` §12 is **PROPOSED TECHNICAL DESIGN**; no migration is authorized. See P0 §0E.1, `DOCUMENT_INTELLIGENCE.md` §3A–3D.

### ADR-030 — Extraction and LLM semantic enrichment are separate, provenance-bearing stages

- **Context:** LLM availability is not guaranteed, and LLM output must not be confused with source evidence. The requirement explicitly separates original bytes, page text, layout, visual elements, semantic interpretations and relationships.
- **Decision (APPROVED ARCHITECTURAL DIRECTION):** Extraction (layout, text, tables, figures, equations, captions, page coordinates) must work without an LLM. Semantic enrichment (section roles, concepts, claims, findings, figure/table connections, summaries, conceptual dependencies) is an **additive, re-runnable stage** that never destroys structural extraction and never replaces original extracted text. Every generated representation stores provenance to its source element(s), model/configuration identity and epistemic status; inferred relationships carry provenance and, where appropriate, confidence. Later enrichment must be possible without re-extraction or loss of prior structure.
- **Consequences:** Graceful degradation and re-enrichment; extra storage/versioning; UI/agent must distinguish extracted vs inferred vs user-confirmed content. LLM enrichment cannot be treated as verified fact.
- **Alternatives:** LLM-first extraction (rejected: unavailable/fragile, loses provenance); overwrite source text with summaries (rejected: destroys evidence); no semantic enrichment (rejected: misses approved capability).
- **Status:** **APPROVED ARCHITECTURAL DIRECTION.** Enrichment schema/prompts are **PROPOSED**; no LLM extraction is implemented. See P0 §0E.1, `DOCUMENT_INTELLIGENCE.md` §3B.

### ADR-031 — Qdrant is the intended vector store; it is a derived, rebuildable index

- **Context:** `D-10b` approved persisted per-Workspace embeddings and hybrid RRF retrieval. ADR-010/`D-27` proposed PostgreSQL/pgvector. The 2026-11-30 requirement update selects Qdrant as the intended vector store, while the relational database remains canonical.
- **Decision (APPROVED ARCHITECTURAL DIRECTION):** Use **Qdrant** for dense vector indexing/retrieval. Persist canonical document hierarchy, elements, relationships, extraction/semantic metadata, provenance, versions, user corrections and embedding metadata in PostgreSQL. Qdrant contains only derived representations and must be fully rebuildable from canonical persisted data. Do not make the system depend on information that exists only in Qdrant. **All Workspace, document-version, representation and embedding-compatibility filters must be applied before similarity results are exposed.** Use the approved `D-10b` hybrid design (independent dense + lexical candidates, RRF, model/dimension/configuration fingerprint, lexical fallback).
- **Consequences:** Better vector-store capability and separation of derived indexes; adds a service/ops dependency; requires sync/re-index/rebuild design; pgvector is no longer the intended store. ADR-010/`D-27` store choice is superseded **in direction** but preserved as history.
- **Alternatives:** PostgreSQL/pgvector (no longer intended; retained only as historical proposal); Qdrant as source of truth (rejected: derived index, not canonical); no persisted vectors (rejected by `D-10b`).
- **Decision required:** `D-38` — collection topology, named representations, sync/re-index ownership, failure/degradation, infrastructure/ops sign-off, and formal retirement of ADR-010/`D-27`.
- **Status:** **APPROVED ARCHITECTURAL DIRECTION; infrastructure/topology `DECISION REQUIRED` (`D-38`).** No Qdrant collection/index/integration is implemented or authorized. See P0 §0E.2 and `QDRANT_ALIGNMENT.md`.

### ADR-032 — Structure-aware representations and embedding spaces are explicit and compatible

- **Context:** Embedding arbitrary character chunks loses structure; different element types have different retrieval value; mixing incompatible vectors corrupts retrieval.
- **Decision (APPROVED ARCHITECTURAL DIRECTION; representation selection PROPOSED):** Support explicit representation types (paper summary, section/subsection summary, paragraph/passage, table/table representation, figure description/caption, equation/explanation, concept, claim, and others as assessed). Every embedded representation records: element/representation id, representation type, document + extraction version, section path/hierarchy context, Workspace, source provenance, embedding model, dimensions and configuration fingerprint. Retrieval filters on Workspace, active document version/run/chunk-set, representation type and embedding compatibility **before** similarity. Do not mix incompatible embedding spaces. **Not every representation must receive an independent embedding**; the decision of which types are embedded versus retrieved via hierarchy/relationships is a technical assessment (`D-36`).
- **Consequences:** Structure-aware recall and provenance; additional storage/embedding cost; needs a representation registry and compatibility tests.
- **Alternatives:** Embed only character chunks (rejected: loses structure); embed every element independently (rejected: cost/noise, not assumed); mix models/dimensions (rejected: invalid similarity).
- **Status:** **APPROVED ARCHITECTURAL DIRECTION; per-type embedding selection `PROPOSED TECHNICAL DESIGN` (`D-36`).** No embedding generation is authorized. See P0 §0E.1/§0E.2, `AI_RAG_ARCHITECTURE.md` §4–§5.

### ADR-033 — Hermes Agent Core is adapted behind a ResearchFlow-owned boundary; the whole Hermes product is not integrated

- **Context:** ResearchFlow needs agentic capabilities (loop, tools, context, providers, Skills, memory, sessions) but must keep its own domain, security and UX. Hermes is an upstream open-source agent project with product surfaces ResearchFlow does not need.
- **Decision (APPROVED ARCHITECTURAL DIRECTION):** Extract/adapt required **Agent Core** components into a dedicated ResearchFlow Agent Runtime. Do **not** integrate the entire Hermes product. Exclude Hermes CLI-as-UI, Telegram, Discord, gateway, desktop and scheduler from current scope. Put a ResearchFlow-owned adapter/boundary around adopted upstream code so it can be upgraded/replaced without changing the product domain. Preserve upstream license notices/attribution and avoid coupling domain logic to unstable internals.
- **Consequences:** Reuses proven agent mechanics while retaining control; creates an upstream-maintenance and licensing obligation; requires a component-by-component assessment before final boundaries.
- **Alternatives:** Integrate all of Hermes (rejected: product/security/UX mismatch); build everything independently (rejected: unnecessary duplication, subject to assessment); no agent runtime (rejected by approved direction).
- **Decision required:** `D-40` — source-level reuse/adapt/independent decision per component, dependencies/coupling, security/multi-tenancy, licensing/attribution and upgrade strategy.
- **Status:** **APPROVED ARCHITECTURAL DIRECTION; component boundaries/licensing `DECISION REQUIRED` (`D-40`).** No Hermes code is extracted or vendored. **M0-R1 (2026-12-11):** D-40 is resolved for v1 and the implementation adopts Hermes v1.0.0 as a separately deployed runtime; see ADR-052. This ADR remains historical context.

### ADR-034 — Agent identity is per User; Skills are private; memory is hybrid (User + Workspace)

- **Context:** A Workspace is a collaboration boundary, but a personal Agent's personality, preferences, private Skills and memory are personal. Research-specific memory must not leak across Workspaces even for the same user.
- **Decision (APPROVED PRODUCT REQUIREMENTS `D-41`–`D-43`):**
  1. Each user has one independent Agent identity owned by the **User**, with personality, preferences, memory, private Skills, sessions/history and configuration. Shared Workspace membership does not share Agents.
  2. Skills created/customized by a user are **private to that user**; no automatic Workspace sharing/publishing. Ownership must be explicit and server-enforced.
  3. Memory is **Option C — Hybrid**: **global personal memory** is User-scoped and shared across that user's Workspaces; **Workspace research memory** is User+Workspace and strictly isolated per Workspace. Workspace knowledge is Workspace-owned/shared per authorization. Sessions must respect the same boundaries.
  4. Workspace-derived information must not silently become global personal memory. Promotion requires an explicit, controlled operation; automatic promotion and cross-Workspace synchronization are prohibited.
- **Consequences:** Correct personalization and research isolation; more complex authorization/ownership and UI; requires memory/skill data models and enforcement at data/service layers. Skill sharing and collaborative management are out of scope.
- **Alternatives:** One Agent per Workspace (rejected: loses personal continuity); one global memory (rejected: cross-Workspace leakage); Workspace-shared Skills by default (rejected: privacy violation); automatic promotion (prohibited).
- **Decision required:** `D-44` — promotion/consent UX, retention/deletion, audit, encryption, session/memory boundary; `D-42` schema remains PROPOSED.
- **Status:** **APPROVED PRODUCT REQUIREMENTS; schema and detailed policies are `PROPOSED`/`DECISION REQUIRED`.** No memory or Skill persistence/execution is authorized. See `AGENT_RUNTIME_ARCHITECTURE.md` §3–§5, `DATA_MODEL.md` §12.

### ADR-035 — The Agent Runtime is server-side with logical and data isolation; per-user OS processes are not assumed

- **Context:** Agents must run on ResearchFlow servers, not user devices. A dedicated process/container per user may be operationally expensive and is not required by the product.
- **Decision (APPROVED ARCHITECTURAL DIRECTION):** Run the Agent Runtime server-side and allow a shared runtime service to host multiple isolated user Agent instances/contexts. **Do not assume or require a dedicated OS process/container per user.** Logical and data isolation between users is mandatory and must be proven at the service/data-access layer, not by prompt/profile naming.
- **Consequences:** Efficient multi-tenant hosting; isolation/quotas/resource-fairness must be designed and tested; a noisy-neighbor risk exists.
- **Alternatives:** Per-user container (not required; may be revisited); client-side agent (rejected: data/security); shared context without isolation (prohibited).
- **Decision required:** `D-45` — concrete isolation mechanism, quotas, secret separation, execution sandboxing.
- **Status:** **APPROVED ARCHITECTURAL DIRECTION; isolation mechanism `DECISION REQUIRED` (`D-45`).** No runtime is implemented.

### ADR-036 — Provider abstraction supports local/self-hosted models without domain coupling

- **Context:** ResearchFlow must not hard-code a single model provider and should support local/self-hosted execution, while the domain layer must stay provider-independent.
- **Decision (APPROVED ARCHITECTURAL DIRECTION):** Define a provider abstraction for Agent model execution. Support local/self-hosted models through an appropriate provider adapter; keep provider-specific APIs behind the adapter. Preserve the ability to evaluate/add providers. **Do not invent a final per-user or per-Workspace model-selection policy.**
- **Consequences:** Provider flexibility and local-model option; configuration/credential/transport complexity; model selection and local-endpoint security remain open.
- **Alternatives:** Single hard-coded provider (rejected); direct provider calls from domain code (rejected: coupling); finalize per-user selection now (rejected: not approved).
- **Decision required:** `D-46` — model-selection policy, local/self-hosted transport, SSRF/allow-list, credentials and cost controls.
- **Status:** **APPROVED ARCHITECTURAL DIRECTION; policy `DECISION REQUIRED` (`D-46`).** No provider integration is implemented.

### ADR-037 — Document-level intelligence and the cross-paper Knowledge Graph are separate capabilities

- **Context:** Both involve "relationships" and "graphs", which invites an undifferentiated model. The approved requirement explicitly forbids merging them.
- **Decision (APPROVED ARCHITECTURAL DIRECTION):** Model and govern **document-level** hierarchy/element relationships inside the document-intelligence architecture, scoped to one Workspace-owned document. Keep the **cross-paper Knowledge Graph** (papers, topics, claims, findings and their relations) under the existing `D-12`–`D-19`/ADR-016–ADR-020 roadmap and relation model. Do not use intra-document element relationships as cross-paper `KnowledgeRelation` edges, and do not promote document elements into global graph nodes by default.
- **Consequences:** Clear ownership, security and lifecycle; some intentional duplication of "relationship" concepts; future integration (if any) requires an explicit decision.
- **Alternatives:** One unified graph (rejected: conflates scope, tenancy, provenance and lifecycle); reuse `KnowledgeRelation` for intra-document edges (rejected: different ownership/visibility/version semantics).
- **Status:** **APPROVED ARCHITECTURAL DIRECTION.** See `SYSTEM_ARCHITECTURE.md` §6.3 and P0 §0E.1.

### ADR-038 — Agent security invariants are enforced server-side; prompts and Hermes profiles are not security boundaries

- **Context:** Agent prompts, profile names, directory separation and upstream runtime isolation can be mistaken for tenant security. ResearchFlow already requires server-side authorization and composite tenant FKs.
- **Decision (APPROVED ARCHITECTURAL REQUIREMENT `D-47`):** Enforce the twelve mandatory invariants in P0 §0E.6: no cross-user personal memory or private Skills; personal memory only across the same User's Workspaces; Workspace research memory isolated by Workspace; no Workspace document-representation leakage; Qdrant Workspace/document-version filters before results; server-side membership/authorization on every tool call; prompts are not boundaries; Hermes profile isolation alone is insufficient; no Workspace context in global memory without explicit authorization; session retrieval respects ownership/Workspace boundaries; agent-generated persistent changes follow domain authorization and audit. Where a policy is undefined, record **DECISION REQUIRED**.
- **Consequences:** Security is testable at the data/service layer; requires tool-level authorization, audit and isolation tests; may constrain runtime/tool design.
- **Alternatives:** Prompt-only isolation (rejected); profile/process isolation as sole control (rejected); implicit memory promotion (prohibited).
- **Status:** **APPROVED ARCHITECTURAL REQUIREMENT; detailed policies `DECISION REQUIRED` (`D-44`–`D-47`).** See `SECURITY_DESIGN.md` §11.

---

## Research Library ADRs (recorded 2026-12-02 from the approved L0 gate)

> **Authority:** `RESEARCH_LIBRARY_L0_DECISION_GATE.md` (`LIB-L0-01`–`LIB-L0-08`, approved 2026-11-30) and the final closure `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md` (L1a-11R.1, 2026-12-02). These ADRs record decisions that already exist in the L0 gate; they do not create new product policy and do not authorize L1b. **L1a is `PASS` for the WORKSPACE-only release.** `PRIVATE` is not activated, `TASK_PARTICIPANTS` is not implemented, and **L1b has not started.**

### ADR-039 — Research Library is a Workspace-scoped catalog over `WorkspacePaper`; `Paper` remains global identity

- **Context:** Research Library L1a introduces a catalog/access layer over saved papers. The repository already separates global bibliographic identity (`Paper`) from Workspace ownership (`WorkspacePaper`), and approved D-06a/D-22 prohibit treating global identity as content authorization.
- **Decision (`LIB-L0-01`, `02A`, `06`, `07`, `08`):** `LibraryResource` is the Workspace-owned catalog/access wrapper for one `WorkspacePaper`, unique per `(workspaceId, paperId)`, with a composite tenant FK `(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)`. `Paper` remains the global bibliographic identity and is not made private by a resource. L1 is **paper-backed only** (`category = PAPER`, `paperId` required); non-paper resources, a second document pipeline, `LibraryResourceTopic`, and a `WorkspacePaper.projectId` migration are out of scope. Topic classification is reused through `WorkspacePaperTopic`.
- **Consequences:** The database proves that a resource wraps a Paper the Workspace actually owns; foreign Workspaces cannot create or see a resource. Duplicate catalog metadata is avoided (one resource per Workspace/Paper), while the same global Paper may have independent resources in different Workspaces. L1 has no custom category table and no non-paper resource model.
- **Alternatives:** A global resource catalog (rejected: cross-tenant metadata/access); a second Paper/WorkspacePaper model (rejected: duplicates canonical identity); `LibraryResourceTopic` or project unification in L1 (deferred).
- **Approval record:** Product Owner, 2026-11-30 (`LIB-L0-01`, `02A`, `06`, `07`, `08`).
- **Status:** **APPROVED; implemented as L1a-01/L1a-02 and verified by L1a-11R.1.** L1a is `PASS` for the WORKSPACE-only release.

### ADR-040 — Library access scopes are explicit; `WORKSPACE` is the only activated scope

- **Context:** A saved paper needs an explicit access scope. Workspace membership alone must not silently create a private or task-participant grant, and a future task-scoped model must not be inferred from the current task tables.
- **Decision (`LIB-L0-03A`–`03D`):** Model three scopes:
  1. **`WORKSPACE` (APPROVED and implemented):** any ACTIVE member of the owning Workspace may list, read metadata/bytes and search; owner or `OWNER`/`ADMIN` may edit core metadata, archive/restore and transfer ownership; any ACTIVE member may curate Topic links; archived resources remain readable per scope but read-only. No access exists outside that Workspace.
  2. **`PRIVATE` (APPROVED design, NOT ACTIVATED):** if activated by a separate decision, only the owner (an ACTIVE member) may read; `OWNER`/`ADMIN` get no override; new shared Task/Project references are prohibited. L1a has no creation or transition path, and the catalog is WORKSPACE-only.
  3. **`TASK_PARTICIPANTS` (APPROVED design, NOT IMPLEMENTED):** eligible access is exactly `Task Creator ∪ Current Active Assignees ∪ Task Manager`, unioned across qualifying active Task references. `OWNER`/`ADMIN`, reviewers, approvers and Project members do not gain access by role. It requires a new `TaskManager` representation and the L1b request-time revocation suite; L1a always fails closed.
  A single server-side resolver is the policy source; unauthorized direct access is `404`/empty, not an existence oracle. No client-supplied workspace, role, owner or scope is trusted.
- **Consequences:** `WORKSPACE` is safely usable now. `PRIVATE` and `TASK_PARTICIPANTS` cannot leak by accident because no path activates them. Enabling either is a separate, tested release decision; `TASK_PARTICIPANTS` also requires the L1b Task Manager and composition work.
- **Alternatives:** Role-only access (rejected: collapses scope distinctions); admin override for `PRIVATE` (rejected: violates D-02a); treating reviewers/approvers as participants (explicitly rejected); enabling scopes behind UI-only checks (rejected).
- **Approval record:** Product Owner, 2026-11-30 (`LIB-L0-03A`/`03B`/`03C` with the Task Manager modification/`03D`).
- **Status:** **APPROVED policy. `WORKSPACE` implemented and verified (L1a PASS); `PRIVATE` not activated; `TASK_PARTICIPANTS` not implemented (L1b, not started).**

### ADR-041 — Library lifecycle is archive-only; Task/Project references are append-only, non-granting history

- **Context:** Library resources may be retired or referenced by Tasks/Projects. Hard deletion or reference-driven scope rewrites would destroy attribution and could widen access implicitly.
- **Decision (`LIB-L0-02D`, `04A`–`04D`, `05A`–`05C`):** Archive is the only user-facing retirement in L1; `LibraryResource.state` and `WorkspacePaper.state` are synchronized in one transaction, archive is reversible, and no hard delete/purge is exposed. Task/Project references use typed, Workspace-composite, append-only soft-removal history; they never copy content and never grant access. `WorkspacePaper.projectId` remains a distinct filing and is not unified with Library references. Removing the last Task reference from a `TASK_PARTICIPANTS` resource preserves the stored scope and falls back to owner-only; it never auto-transitions to `PRIVATE`. Owner departure follows the approved per-scope policy (retain `WORKSPACE`, archive `PRIVATE`, retain task scope for qualifying participants), with immutable D-11 name snapshots. D-26 dependency-based retention remains in force; no purge is authorized.
- **Consequences:** History and attribution survive; references are auditable; archive never becomes an implicit privacy change. Storage grows and stale references require user action, which is accepted.
- **Alternatives:** Hard delete or purge (rejected: violates D-26/attribution); references that grant access (rejected: implicit widening); auto-PRIVATE on last reference removal (explicitly rejected); automatic ownership transfer (rejected: privacy/tenancy risk).
- **Approval record:** Product Owner, 2026-11-30 (`LIB-L0-02D`, `04A`/`04B`, `05A`/`05B`); engineering sign-off for `04C`/`04D`/`05C` attribution and retention details.
- **Status:** **APPROVED; implemented for the WORKSPACE-only L1a scope.** L1b task-participant reference semantics remain unimplemented.

---

## Delivery status register (non-ADR; committed evidence)

> This table records delivery status for cross-document consistency. It is **not** an architectural decision and does not promote any proposal.

| Workstream | Current status | Authoritative evidence |
|---|---|---|
| Phase 2 | **PASS** | `PHASE-2-CLOSURE-AUDIT.md` |
| Phase 3 / T3-1 | T3-0 **PASS**; T3-1 schema **IMPLEMENTED**; extraction/chunking/embeddings/Qdrant **not implemented** | `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`, `T3-1-IMPLEMENTATION-REPORT.md` |
| P4 | **`CLOSED WITH DOCUMENTED GATE`**; T01–T05/T07/T08 **DONE**; T09 closure complete; **P4-T06 `DECISION-GATED / NOT STARTED`** | `P4-CLOSURE-REPORT.md` (committed C6) |
| P5 | **`PARTIAL`**; T5-1–T5-4 task evidence valid; **Citation/Conversation substrate absent**; citation attachment/resolution and AI-answer publishing **BLOCKED**; T5-5 gated/partial | `P5-CLOSURE-REPORT.md` (committed C6) |
| Research Library L1a | **`PASS` for WORKSPACE-only**; L1a-01–L1a-11 complete; `PRIVATE` **not activated**; `TASK_PARTICIPANTS` **not implemented**; L1b **NOT STARTED** | `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md` |
| Qdrant | `D-37` **APPROVED architectural direction**; `D-38` **`DECISION REQUIRED`**; **not implemented** | `QDRANT_ALIGNMENT.md`, P0 §0E.2 |
| Agent Runtime / Hermes | `D-39`/`D-41`–`D-43` approved direction/requirements; `D-40` **resolved for v1 by M0-R1**; `D-44`–`D-47` details **`DECISION REQUIRED`**; **no runtime implemented** | `AGENT_RUNTIME_ARCHITECTURE.md`, `HERMES-INTEGRATION-ARCHITECTURE.md`, P0 §0E |
| Knowledge Graph | `D-12`–`D-19`/ADR-016–ADR-020 **`PROPOSED`**; no graph database or generic `KnowledgeNode` | P0 §0V, ADR-016–ADR-020 |
| Research lineage | `D-21`/ADR-021 **`REGISTERED — NOT APPROVED`** | `FUTURE-RESEARCH-LINEAGE.md` |
| Time Tracking | Assessment only; `UD1`–`UD13` **unresolved**; **no implementation** | `SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md` |

---

## Unresolved decisions requiring human approval

1. **Licensing (AGPL-3.0).** Any modified self-hosted fork served over a network must publish its source (audit A7). If the product is to be proprietary, resolve before derivation. **Owner: legal/founder.**
2. **Chat-history migration edge cases.** `PaperChatMessage` lacks workspaceId; for multi-membership users the workspace backfill is ambiguous (prefer workspace with `WorkspacePaper`, else oldest membership). **Owner: product/data.**
3. **Deleting non-empty ResearchArea nodes.** Chosen `Restrict` (force explicit move). Confirm vs. reparent-on-delete. **Owner: product.**
4. **Graph visualization library.** Keep lightweight; select when Phase 7 starts. **Owner: engineering.**
5. **Redis in Compose.** Retained for rate limiting only; remove if deployments are strictly single-instance. **Owner: ops.**

**v2 P5 product-vision decisions requiring Product Owner approval (all currently `PROPOSED`; see P0 v4 §15.1):**

6. **ADR-016 / D-12 graph data model.** Approve typed entities + `KnowledgeRelation` + read-time projection, and confirm no universal generic `KnowledgeNode` store. **Owner: product + engineering.**
7. **ADR-017 / D-13, D-04b provenance and vocabulary.** Approve the initial typed relationship vocabulary (the candidate lists in P0 §0V.3 are illustrative), evidence fields and the human-review workflow for AI-suggested relations. **Owner: product.**
8. **ADR-018 / D-14 visualization.** Approve initial view defaults, filter set and depth/node caps; select the visualization library in P5. **Owner: product + engineering.**
9. **ADR-019 / D-15 activity & contribution.** Confirm which interactions are personal vs visible, and whether `Contribution` is attribution+Activity or a first-class entity. **Owner: product.**
10. **ADR-020 / D-17, D-18 Workspace AI.** Approve the three answer tiers, citation standard and the Paper AI / Workspace AI scope boundary. **Owner: product.**
11. **D-16 navigation context.** Approve the Paper Workspace deep-link payload (`fromEntityType`, `fromEntityId`, optional `relationshipId`) and how originating context is displayed. **Owner: product + engineering.**
12. **D-19 task integration.** Confirm Graph→task contextual navigation without replacing the dedicated task interface, and that knowledge/activity/tasks remain separate. **Owner: product.**
13. **D-03b / D-11 dependencies.** Confirm canonical `Topic` before typed Topic edges, and the attribution/content fate policy on member departure. **Owner: product/data.**

**Future capability requiring a separate design and approval (registered, not approved):**

14. **ADR-021 / D-21 research lineage.** Approve the design investigation in `FUTURE-RESEARCH-LINEAGE.md` §4 (granularity, snapshot vs live, authorization, cross-Workspace references, source lifecycle, finding revision, ancestry) before any `DERIVED_FROM` relation, lineage schema, UI, versioning or Knowledge Graph change. **Owner: product + engineering.**

**Phase 3 decision-gate items (2026-11-30; resolution recorded 2026-11-30):**

15. **D-22 document tenancy — RESOLVED.** The Product Owner approved Workspace-owned document representations; D-06c governs `Document`, `DocumentVersion`, extraction entities, `DocumentChunk`, `Embedding` and `Citation`, superseding ADR-012's chunk-global clause and `DATA_MODEL.md` §1/§4. See P0 §0D.2 and ADR-022. *(Historical question preserved: without confirmation, Phase 3 schema must not be written.)*
16. **D-10b embedding persistence — RESOLVED.** The Product Owner approved Option C: persisted, Workspace-scoped chunk/document-element embeddings with independent dense retrieval and RRF (ADR-024). The store is directionally Qdrant (`D-37`, ADR-031); infrastructure remains `D-38`. The historical pgvector store clause is superseded in direction. See P0 §0D.3/§0E.2. *(Historical status: previously deferred/blocked.)*
17. **D-25 retrieval version scope — RESOLVED.** The Product Owner approved current active document versions for normal retrieval while historical citations remain directly resolvable (ADR-026). See P0 §0D.4.
18. **D-26 retention/deletion — RESOLVED for dependency-based retention.** The Product Owner approved dependency-based retention (ADR-027). Permanent deletion, legal erasure, Workspace deletion and dependency-removal mechanics remain future lifecycle-policy decisions; no purge job is authorized. See P0 §0D.5.
19. **D-32 superseded-citation UX — RESOLVED.** The Product Owner approved assisted re-anchoring with mandatory user confirmation, preserved original citations and retained re-anchoring history (ADR-028). See P0 §0D.6.
20. **D-24/D-28/D-29/D-31 technical proposals — OPEN (technical, not Product Owner); D-27 — SUPERSEDED IN DIRECTION.** Engineering must finalize `Document` versioning/extraction generations (D-24), `BackgroundTask` reuse (D-28), Docling+unpdf fallback (D-29) and the time-boxed legacy bridge (D-31) as their tasks approach. They are **not** Product Owner decisions and did **not** gate T3-0. **D-27's pgvector store choice is superseded in direction by approved `D-37` (Qdrant) and must not be implemented; formal retirement is part of `D-38`.** Qdrant infrastructure/collection/sync/re-index/backup/ops is `D-38` (`DECISION REQUIRED`, engineering + ops). T3-5/T3-5a depend on the finalized `D-38` design and infrastructure readiness; **no `Embedding` vector column or Qdrant collection/index is authorized by this record.**

**2026-11-30 Document Intelligence & Agent Runtime update — open items:**

21. **D-38 — Qdrant infrastructure and D-27/ADR-010 retirement.** Decide collection topology/named representations, sync and re-index responsibilities, rebuild/failure behaviour, ops sign-off, and formally retire the pgvector store choice. **Owner: engineering + ops.** Until decided: relational DB canonical, Qdrant derived, no Qdrant implementation.
22. **D-40 — Hermes component boundaries and licensing.** Complete the source-level reuse/adapt/independent assessment, dependency/security evaluation and upstream license/attribution/maintenance plan. **Owner: engineering + legal.** No Hermes code extraction before this. **RESOLVED FOR v1 by M0-R1 (2026-12-11):** MIT, pinned v1.0.0, per-user sandbox, Tool Gateway, no dangerous tools, no fork; see ADR-052 and `audits/M0-R1-HERMES-ASSESSMENT.md`.
23. **D-44 — Memory policy.** Approve promotion/consent UX, retention/deletion, audit, encryption and session-vs-memory boundary details. Until decided: no promotion, no cross-Workspace synchronization, no memory persistence. **Owner: product + engineering + security.**
24. **D-45 — Runtime isolation mechanism.** Approve the concrete shared-runtime isolation, quota, secret-separation and execution model. **Owner: engineering + security.**
25. **D-46 — Model-selection and local-model transport policy.** Approve provider/model selection policy and the secure local/self-hosted endpoint policy. **Owner: product + engineering + security.**
26. **D-47 — Agent authorization/audit policy details.** Approve the tool-authorization matrix, agent-generated write policy, audit events, rate/cost limits and secret handling. Invariants are already approved. **Owner: product + engineering + security.**
27. **D-36 — Representation/embedding selection.** Technical assessment of which document representations receive independent embeddings. **Owner: engineering.** Not approved; schema remains proposed.
28. **D-42 — Skill data model and lifecycle.** Proposed user-owned Skill schema/versioning/portability/deletion. **Owner: engineering.** Sharing/publishing remains out of scope.
29. **P4-T06 / D-05b — reviewer, approval and multi-assignee gate.** P4-T06 remains **`DECISION-GATED / NOT STARTED`**. The product must define who may review a task/deliverable, whether self-review is allowed, whether approval is per-deliverable or per-task, and whether multi-assignee is approved. No `TaskReview` table, `IN_REVIEW` status, reviewer/approver participant grant or multi-assignee behaviour exists. **Owner: product.**
30. **Research Library L1b — `TASK_PARTICIPANTS` activation.** `TASK_PARTICIPANTS` remains **NOT IMPLEMENTED**. L1b requires an explicit `TaskManager` representation, participant resolution (`Creator ∪ Active Assignees ∪ Task Manager`), request-time revocation, composition across all library/count/facet/reference/retrieval/activity/file surfaces, and the RT-01–RT-16 security suite. **Owner: product + engineering + security.** `PRIVATE` remains blocked pending a separate activation decision and security run.

**Time Tracking / Solidtime assessment (research only — not adopted; 2026-12-02):** `SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md` is an assessment, not an approved module. Nothing is implemented or authorized. The following decisions remain **UNRESOLVED** and must be closed before any schema work:

| ID | Unresolved question | Current recommendation (not approved) |
|---|---|---|
| UD1 | Timer scope: one per user globally or one per Workspace? | One active timer per user; workspace-scoped API |
| UD2 | Overlap policy for completed entries | Reject overlap; allow adjacent entries |
| UD3 | Timezone source | User default plus per-entry snapshot; reports accept explicit timezone |
| UD4 | Deletion policy | Soft delete plus restore; retention undefined |
| UD5 | Activity/tags model | Activity enum for MVP; tags later |
| UD6 | Admin visibility of member time | Owner/admin full; members own-only (privacy review) |
| UD7 | Saved/public reports | Stateless MVP only |
| UD8 | Rounding | Report-only if needed; never mutate stored timestamps |
| UD9 | Export formats | CSV only in MVP |
| UD10 | Breaks | Off in MVP |
| UD11 | User deletion with an active timer | Close active timer in the deletion transaction; retain history |
| UD12 | Project hard delete with time entries | Block/archive; do not orphan history |
| UD13 | Privacy/employee monitoring | Legal review; default user-owned data with approved admin visibility |

No `TimeEntry`/time-tracking schema, API, UI, Solidtime deployment or code extraction is approved. The assessment's effort estimate is planning input only.

---

## M0 Agent Decision Freeze ADRs (2026-12-11)

> **Status:** `FROZEN FOR IMPLEMENTATION`; no implementation is authorized. Canonical documents: `AGENT-ARCHITECTURE-DECISIONS.md`, `AGENT-IMPLEMENTATION-ROADMAP.md`, `AGENT-SECURITY-CONTRACT.md`. These ADRs clarify/interpret ADR-033–ADR-038 and D-39–D-47 for the implementation baseline.

### ADR-047 — The Agent implementation baseline is a ResearchFlow-owned bounded runtime; Hermes adoption is deferred

- **Context:** D-39/ADR-033 approved adapting Hermes Agent Core behind a ResearchFlow-owned boundary, but D-40 (source-level reuse/adapt/licensing/security/maintenance) is unresolved. The discovery audit found no Hermes dependency, no runtime, and strong existing primitives (LLM client, retrieval/citations, durable worker, domain services, audit).
- **Decision:** Build the first implementation as a ResearchFlow-owned bounded runtime: PostgreSQL-canonical run state, `BackgroundTask` leases, typed server-authorized tools, provider port, memory/skill ports and an event log. Keep the Hermes adapter boundary; do **not** extract/vendor Hermes or adopt a large framework until D-40 and a documented security/licensing/capability/ops assessment pass.
- **Consequences:** Lower coupling and faster first release; the team owns the loop, tool protocol and recovery; Hermes can be adopted later behind the same ports.
- **Alternatives:** Hermes now (rejected: D-40 unresolved, coupling/security risk); general framework (rejected: duplicates existing stack, framework-owned state); pure workflow (rejected: too rigid).
- **Status:** `SUPERSEDED BY ADR-052` (M0-R1, 2026-12-11). Retained as historical context. See `AGENT-ARCHITECTURE-DECISIONS.md` D10 and `HERMES-INTEGRATION-ARCHITECTURE.md`.

### ADR-048 — First release uses user-owned Personal Agents; Workspace Agents are a later distinct owner type; conversations are Workspace-bound

- **Context:** D-41 requires a User-owned Agent identity, not a Workspace-owned one. The product may later need shared Workspace Agents. The audit/roadmap must not conflate ownership with Workspace authorization or let a conversation cross Workspaces silently.
- **Decision:** First release: `Agent.ownerType=USER`, `ownerUserId` required, no Workspace ownership column; only the owner configures/invokes; every run is bound to one Workspace and revalidates active membership. Workspace Agents are a later `ownerType=WORKSPACE` with OWNER/ADMIN management and a human `runAsUserId`. Every conversation belongs to one Agent and one Workspace in v1; no silent movement; a new Workspace creates a new conversation.
- **Consequences:** Personal continuity without cross-Workspace leakage; Workspace sharing is deferred; the discriminated owner type avoids a later migration.
- **Alternatives:** Workspace-only (rejected: loses personal continuity); personal Agent with a `workspaceId` owner (rejected: conflates ownership/authorization); cross-Workspace conversations (rejected: D-47 risk).
- **Status:** `FROZEN`; D-41 preserved; Workspace Agents/cross-Workspace conversations deferred. See `AGENT-ARCHITECTURE-DECISIONS.md` D1/D9.

### ADR-049 — Agent memory has three scopes: `USER`, `USER_WORKSPACE`, `WORKSPACE`

- **Context:** D-43 describes “general personal memory” and “Workspace research memory (User + Workspace)”. The latter is ambiguous: a `(userId, workspaceId)` row is user-private within a Workspace, not shared Workspace memory. Conflating them risks cross-user leakage.
- **Decision:** Three scopes: `USER` (user-owned, cross-Workspace), `USER_WORKSPACE` (user-private, workspace-contextual), `WORKSPACE` (shared, Workspace-owned, deferred). D-43's “Workspace research memory” is implemented as `USER_WORKSPACE`. No automatic promotion; no cross-Workspace union; `WORKSPACE → USER` promotion prohibited in v1; explicit `AgentMemoryPromotion` for `USER_WORKSPACE → USER`.
- **Consequences:** Clear isolation and naming; shared memory needs a later permission/approval model; existing D-43 substance is preserved.
- **Alternatives:** Two scopes literal (rejected: ambiguous/leak-prone); treat `(userId, workspaceId)` as shared (rejected: cross-user leak); Qdrant-first memory (rejected: derived store cannot be canonical).
- **Status:** `FROZEN`; D-43 clarified; shared `WORKSPACE` memory deferred. See `AGENT-ARCHITECTURE-DECISIONS.md` D2.

### ADR-050 — Agent execution is separate from human ActivitySession and human time

- **Context:** M8 `ActivitySession` tracks human work time with tracked/confirmed semantics. `ActivityActorType.AGENT` exists but the service writes `HUMAN` only. Reusing it for Agent execution would inflate human reports and confuse review.
- **Decision:** Agent execution is canonical in `AgentRun`/`AgentStep`/`AgentToolCall`/`AgentApproval`. Agent runs are never written to `ActivitySession` and never counted in human tracked/confirmed/reported time. Workspace-visible Agent milestones may emit labeled `Activity` events; security-relevant actions and writes emit `AuditEvent`. Agent duration/usage is operational telemetry, not human time.
- **Consequences:** Clean human-time semantics; Agent activity has its own timeline; a future Agent-time report can be added separately.
- **Alternatives:** Reuse `ActivitySession` with `actorType=AGENT` (rejected: pollutes human time); logs only (rejected: no recovery/audit); full chain-of-thought (rejected: privacy/noise).
- **Status:** `FROZEN`. See `AGENT-ARCHITECTURE-DECISIONS.md` D3.

### ADR-051 — Agent-generated outputs require human approval and canonical domain writes; the Agent never impersonates a human

- **Context:** ResearchFlow has canonical `ReadingReport`, `ResearchFinding`, `TaskDeliverable`, `Discussion`, `Activity` and `AuditEvent`. Agent output must integrate without parallel models, impersonation or unreviewed writes.
- **Decision:** Agent output is an `AgentArtifact` draft (`PROPOSED`). A human approves (`AgentApproval`, bound to run/tool call/payload hash/expiry). The existing domain service writes the canonical row and records Agent origin + human approval (`createdByAgentRunId`/`authorType`/`AI_ASSISTED` as applicable). Rejection/expiry creates no canonical row. The Agent cannot publish/share/archive/delete/assign beyond the human's authority and never sets `authorId` to an Agent.
- **Consequences:** Human review and provenance; no parallel Agent research models; additional approval UI and attribution columns; write tools are M9-D, not M9-B.
- **Alternatives:** Direct Agent writes with a flag (rejected: no review, D-47 risk); parallel Agent tables (rejected: duplicates canonical models); impersonation (rejected: untraceable).
- **Status:** `FROZEN`; M9-D implements it. See `AGENT-ARCHITECTURE-DECISIONS.md` D6 and `AGENT-SECURITY-CONTRACT.md` §12/§20.

---

## M0-R1 Hermes Adoption ADRs (2026-12-11)

> **Status:** `FROZEN FOR IMPLEMENTATION`; no implementation is authorized. Canonical documents: `AGENT-ARCHITECTURE-DECISIONS.md` (as amended by M0-R1), `HERMES-INTEGRATION-ARCHITECTURE.md`, `HERMES-CUSTOMIZATION-STRATEGY.md`, `AGENT-SECURITY-CONTRACT.md`, `audits/M0-R1-HERMES-ASSESSMENT.md`.

### ADR-052 — Hermes Agent v1.0.0 is the Agent runtime; ResearchFlow does not build a parallel runtime

- **Context:** M0 D10 deferred Hermes and proposed a ResearchFlow-owned runtime. M0-R1 reverses that decision: the product direction is to adopt Hermes as the existing Agent foundation, customize it, and integrate it with ResearchFlow. Hermes v1.0.0 is MIT-licensed and provides a mature loop, provider abstraction, tool registry, skills, memory, sessions, streaming, cancellation, recovery and an OpenAI-compatible API server.
- **Decision:** Adopt Hermes Agent v1.0.0 (commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`) as the runtime. Hermes owns the loop, provider transport, tool orchestration, session runtime, streaming, cancellation, retries and recovery. ResearchFlow does not build a parallel loop, tool dispatcher or provider transport. ResearchFlow owns identity, Workspace authorization, domain tools, canonical persistence, approvals, audit and UI.
- **Consequences:** Reuses a mature runtime; reduces duplicate engineering; introduces an upstream dependency, per-user sandbox operations and a pinned upgrade process. The original D10 is superseded.
- **Alternatives:** ResearchFlow-owned runtime (rejected: duplicates Hermes; M0-R1 correction); shared Hermes service (rejected: single-tenant); fork (rejected: maintenance/security); another framework (rejected: no advantage).
- **Status:** `FROZEN`. Supersedes ADR-047. See `AGENT-ARCHITECTURE-DECISIONS.md` D10 and `HERMES-INTEGRATION-ARCHITECTURE.md`.

### ADR-053 — Hermes runs as a per-user isolated service behind a ResearchFlow Tool Gateway

- **Context:** Hermes is explicitly single-tenant; its security policy says the only boundary is OS-level isolation and that profiles are not tenants. ResearchFlow is multi-tenant. A shared Hermes process would place all users in one trust envelope.
- **Decision:** Deploy one Hermes sandbox per user (container/OS isolation), with no public ingress, egress allowlist to the ResearchFlow LLM Proxy and Tool Gateway only, non-root/read-only root, no host mounts, and only the ResearchFlow toolset enabled. Every tool call goes through the ResearchFlow Tool Gateway, which resolves `session_id` → `AgentRun` → user/Workspace, revalidates membership/role, validates context ids, executes the domain tool and bounds the result. Hermes never receives DB credentials, workspace provider keys or user tokens.
- **Consequences:** Strong multi-tenant isolation; higher operational cost; requires a sandbox orchestrator and supervisor. A single-tenant self-hosted deployment may use one sandbox for the trusted operator.
- **Alternatives:** Shared Hermes service (rejected: cross-user risk); profiles as tenants (rejected: explicitly not a boundary); embedding in Next.js (rejected: process/language coupling).
- **Status:** `FROZEN`. See `HERMES-INTEGRATION-ARCHITECTURE.md` §3–§5 and `AGENT-SECURITY-CONTRACT.md` §25.

### ADR-054 — Hermes SQLite is runtime-local; PostgreSQL remains canonical; events are mirrored

- **Context:** Hermes persists sessions/messages/tool calls in SQLite with FTS5, leases and compression lineage. ResearchFlow requires canonical product state, audit and display even when Hermes is unavailable.
- **Decision:** PostgreSQL remains canonical for `Agent`, `AgentConversation`, `AgentMessage`, `AgentRun`, `AgentStep`, `AgentToolCall`, `AgentRunEvent`, `AgentApproval`, `AgentArtifact`, memory and curated skills. Hermes SQLite is a per-user runtime store. An event bridge consumes `/v1/runs/{id}/events` and writes append-only, idempotent `AgentRunEvent`/`AgentStep`/`AgentToolCall` mirrors. Conversation/run ids map explicitly (`hermesSessionId`, `hermesRunId`). ResearchFlow never reads Hermes SQLite directly.
- **Consequences:** Durable product history independent of Hermes; mirror complexity; recovery/reconciliation rules. Hermes can be restarted or replaced without losing canonical history.
- **Alternatives:** Hermes SQLite as canonical (rejected: not multi-tenant/product-grade); no mirror (rejected: no audit/display when Hermes is down); dual-write from Hermes (rejected: couples Hermes to ResearchFlow DB).
- **Status:** `FROZEN`. See `HERMES-INTEGRATION-ARCHITECTURE.md` §7–§8.

### ADR-055 — Domain writes use ResearchFlow two-phase approvals, not Hermes’ shell approval

- **Context:** Hermes’ approval gate detects dangerous shell commands. ResearchFlow disables shell/terminal, and domain writes need payload-bound, expiring, revalidated human approval.
- **Decision:** M9-D implements two-phase write tools: `research.propose_<write>` creates an `AgentArtifact`/`AgentApproval` (`PENDING`) with a payload hash; a human approves; `research.execute_approved_write` validates the approval, reauthorizes, calls the existing domain service transactionally, records the canonical row and audits. Hermes’ `/v1/runs/{id}/approval` is not used for domain writes.
- **Consequences:** Human review and provenance; no write without approval; more UI/state. Hermes cannot self-approve or bypass approval via prompt injection.
- **Alternatives:** Hermes approval for writes (rejected: shell heuristic, no payload binding); direct writes with a flag (rejected: no review); no writes (rejected: product need).
- **Status:** `FROZEN`; M9-D implements it. See `AGENT-SECURITY-CONTRACT.md` §12 and `AGENT-ARCHITECTURE-DECISIONS.md` D6.

### ADR-056 — Memory and skills are ResearchFlow-owned adapters; user-authored Hermes skills are deferred

- **Context:** Hermes built-in memory is per-profile file memory (`MEMORY.md`/`USER.md`) and cannot enforce `USER_WORKSPACE` isolation. Hermes skills are filesystem playbooks that may execute arbitrary Python at import time. ResearchFlow’s approved memory scopes are `USER`, `USER_WORKSPACE` and (deferred) `WORKSPACE`.
- **Decision:** Disable Hermes built-in memory. Implement a ResearchFlow `MemoryProvider` backed by PostgreSQL, exposing `USER` and `USER_WORKSPACE` scopes with provenance, approval and no automatic promotion. Ship only curated, reviewed, prompt-only ResearchFlow skills in the Hermes image; no user-authored Hermes skills, scripts, hub/optional skills or third-party plugins. If user-authored skills are later required, implement them as ResearchFlow prompt templates injected into the run, not Hermes skill directories, after a security review.
- **Consequences:** Correct memory isolation and no user code execution; less skill flexibility in v1; shared `WORKSPACE` memory and Workspace skills remain deferred.
- **Alternatives:** Hermes built-in memory (rejected: unscoped/per-profile); user-authored Hermes skills (rejected: arbitrary Python); Qdrant-first memory (rejected: not canonical).
- **Status:** `FROZEN`. See `AGENT-ARCHITECTURE-DECISIONS.md` D2/D7 and `HERMES-INTEGRATION-ARCHITECTURE.md` §9–§10.
