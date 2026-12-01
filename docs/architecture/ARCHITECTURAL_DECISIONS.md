# Architectural Decisions (ADRs)

**Status:** Proposed decisions with rationale and trade-offs. Each ADR: Context → Decision → Consequences (positive / negative) → Alternatives → Status.

---

## ADR-001 — Extend the monolith; add one worker plane, no microservices

- **Context:** The new work (Docling, embeddings, graph build, report rendering) is *compute*, not service-boundary, work. The current monolith is coherent, cleanly factored, and well-tested. Self-hosting is a goal.
- **Decision:** Keep Next.js as the main app and PostgreSQL as the single source of truth. Add **one** background worker process sharing the same codebase/schema. No service decomposition.
- **Consequences:** One deployable app image + one worker + sidecar; one transactional boundary; no distributed-transaction or service-discovery burden. Long jobs leave request handlers.
- **Alternatives:** Microservices (rejected: network failure modes, schema sprawl, ops burden contradicts self-hosting); pure serverless cron (rejected: function timeouts — existing `maxDuration=300` already strained).
- **Status:** Accepted.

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
- **Status:** Accepted (deferred).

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
- **Status:** Accepted.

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
- **Status:** Accepted.

## ADR-011 — Hybrid dense + lexical with RRF; lexical-only fallback

- **Context:** Embeddings may be unavailable (endpoint lacks `/embeddings`, jobs pending); embeddings alone miss exact terms/CJK.
- **Decision:** Fuse pgvector dense results with Postgres `tsvector` lexical results via Reciprocal Rank Fusion; support a lexical-only provider when embeddings are absent.
- **Consequences:** Robust relevance and graceful degradation; one extra index (GIN) to maintain.
- **Alternatives:** Dense-only (rejected: brittle); BM25 service (rejected: new service, Postgres FTS is adequate).
- **Status:** Accepted.

## ADR-012 — Embeddings are workspace-scoped

- **Context:** Embedding model may be configured per workspace (the existing `LlmConfig` is per workspace); tenant isolation at the vector layer is desirable.
- **Decision:** `Embedding` carries `workspaceId`; unique per `(workspaceId, chunkId, model)`. Chunks remain global (extract once); only the vectors are per-tenant.
- **Consequences:** SQL tenant filter on vector search; per-workspace model switching is safe and reversible. Cost: duplicate vectors across workspaces (negligible at self-hosted scale).
- **Alternatives:** Global embeddings with deployment-wide model (rejected: less isolated, less configurable).
- **Status:** Accepted.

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
- **Status:** Accepted.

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
- **Status:** PROPOSED.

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
