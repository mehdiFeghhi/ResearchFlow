# Development Roadmap — Independently Deliverable Phases

**Status:** Proposed plan (no implementation)
**Ordering principle:** foundational work first — security and tenancy (everything touches those routes), then the data foundation (extraction) that RAG and reports consume, then features.
**Team assumption:** small team (2–4 engineers). Phase durations are indicative; they overlap where noted.
**Cross-cutting gates (every phase):** additive migrations only · keep `packages/core` Prisma-free + unit-tested · server-side authorization on every route · `safeParse` on every new body · features land in code + tests before docs · E2E added where a UI flow changes.

> **P1 Workspace Foundation — implementation status (2026-11-22):** the approved P1 scope (D-01/D-02/D-06/D-08/D-09 + D-07, §0A of `P0-product-decisions.md`) is now implemented: central workspace context, self-serve creation/onboarding, membership & invitations, tenant-scoped data ownership, private file storage with a legacy migration script, execution-time worker authorization, and audit foundations. Deferred/ PROPOSED later phases below are unchanged and remain unapproved.
>
> **v2 product-vision update (PROPOSED, not APPROVED):** the Knowledge Graph capability is expanded into an interactive, four-subsystem product capability plus Workspace AI and task integration. The authoritative contract is `P0-product-decisions.md` v4 §0V / D-12–D-19 and the assessment addendum `P1-T08-product-architecture-assessment.md` §18. Phase numbering is historically inconsistent across documents: **P5 = Knowledge Graph** in the P0/P1 documents; this roadmap calls the same capability **Phase 7**; `../ARCHITECTURE_AUDIT.md` calls it **Phase 5**. All three labels refer to one capability — no capability was added, removed or renamed. No decision was promoted to `APPROVED`.

---

## Dependency graph

```
Phase 1 (Foundations: Security + Session + Container)  [minimum contracts: workspace isolation, Paper/WorkspacePaper ownership, visibility semantics recorded]
        ├── Phase 2 (Multi-workspace + Project + Research Tree)  [minimum contracts: canonical Topic, Note ownership/visibility]
        │         ├── Phase 6 (Tasks — needs project/tree/membership; must reference research entities)
        │         └── Phase 8 (Collaboration polish) — parallelizable, after Phase 2
        └── Phase 3 (Worker + Docling extraction)
                  └── Phase 4 (RAG + Citations — needs chunks + tenancy)
                            └── Phase 5 (Reports + Findings + Discussion — needs citations; Finding semantics + contribution Activity)
                                      └── Phase 7 / P5 (Interactive Knowledge Graph & Research Intelligence — needs findings, topics, tasks)
                                                └── Phase 9 (Workspace AI — needs graph relations + provenance)
```

Phases 1→2→3 are the critical path. Phase 6 can start after Phase 2; Phase 8 after Phase 2. Phase 7 (P5) is **not** a single table or view: it is the integrated capability defined below and depends on minimum contracts from Phases 1–6, not on their full implementation being moved forward.

---

## Phase 1 — Foundations: Security, Session, Self-Host Container

**1. Objective.** Close the audit's high-severity holes and make the app genuinely self-hostable before adding surface area.
**2. Scope.** Rate limiting; session expiry/revocation; LLM key encryption; SSRF guard; `safeParse` sweep; upload magic bytes; membership admin; Dockerfile + prod Compose + cron scheduler; `/api/health`.
**3. Dependencies.** None (start here).
**4. Files/packages likely to change.** `apps/web/lib/{session,auth,llm-config,env}.ts`; new `lib/{rate-limit,encryption,safe-fetch}.ts`; `packages/core/{permissions,upload-validation}.ts`; `packages/db/prisma/schema.prisma` (`Session`, `AuditLog`); new `api/members/[userId]`, `api/session/workspace`, `api/health`; `Dockerfile`, `docker-compose*.yml`.
**5. Migrations.** `Session`, `AuditLog`; `LlmConfig` key columns (ciphertext/iv/tag/keyVersion).
**6. API changes.** 401 for expired/revoked sessions; 429 on limited routes; 400 on malformed bodies; membership role/remove routes; session workspace switch; health.
**7. Frontend changes.** Workspace switcher in `AppShell`; members admin UI; "signed out" handling; LLM-key re-entry prompt after rotation.
**8. Tests.** Security unit suite (encryption round-trip, SSRF ranges, rate-limit boundaries, expiry/revocation); `safeParse` route tests; image build in CI.
**9. Acceptance criteria.** `docker compose up` runs app end-to-end; login rate-limited; stolen/expired cookie rejected; DB leak doesn't reveal LLM keys; `169.254.169.254` unreachable via upload URL; `pnpm test` + new tests green.
**10. Risks.** Key-rotation runbook; KEK secret management; AGPL licensing decision must be settled before derivation; GET-based member routes need role-change safety (last-owner protection).

*Detailed task breakdown: `IMPLEMENTATION_PLAN.md`.*

---

## Phase 2 — Multi-Workspace, Projects, and the Research Tree

**1. Objective.** Remove the single-workspace assumption and add hierarchical organization.
**2. Scope.** Session-carried `workspaceId`; workspace switcher; `Project`; `ResearchArea` tree; `PaperResearchArea`; `WorkspacePaper.projectId`; membership admin completion.
**3. Dependencies.** Phase 1 (`Session.currentWorkspaceId`, RBAC, audit).
**4. Files.** `auth.ts` signature change (**44 routes** — mechanical PR with typecheck as net); new `api/workspaces`, `api/projects`, `api/research-areas`; tree UI components; `AppShell`, `library/page.tsx`, `paper-workspace.tsx`.
**5. Migrations.** `Project`, `ResearchArea`, `PaperResearchArea`, `WorkspacePaper.projectId` (nullable — no backfill).
**6. API.** CRUD for projects/areas; switch workspace; attach paper to project/areas; reparent area (cycle/depth validated in `core`); member role/remove.
**7. Frontend.** Workspace switcher; project picker; Research Tree sidebar (expand/collapse, drag optional); move-to dialog; area filter in library.
**8. Tests.** `core` tree tests (cycle detection, depth cap, sibling uniqueness); multi-workspace integration (switch + isolation); E2E: switch workspace, nest area, file a paper.
**9. Acceptance criteria.** A user in two workspaces can switch; a paper lives in a nested area/project; existing libraries unaffected (nullable column, zero backfill); cross-workspace access → 404.
**10. Risks.** Wide `getCurrentUser` signature change — do as one mechanical PR; two trees confusion mitigated by making Project flat; root-level name uniqueness via partial index.

---

## Phase 3 — Worker and Document Intelligence

**1. Objective.** Asynchronous, page-aware extraction with version management.
**2. Scope.** `apps/worker`; Docling sidecar; queue; `Document`/`Version`/`ExtractionJob`/`DocumentChunk`/`Embedding` (schema + jobs); chunking; lazy backfill; storage adapter.
**3. Dependencies.** Phase 1 (container, encryption for LLM keys, SSRF for URLs); Phase 2 (project/workspace context for enqueue).
**4. Files.** new `apps/worker/**`, `services/docling/**`; `lib/paper-text.ts` adapter; `packages/core/chunking.ts`; storage helpers; `Dockerfile` additions.
**5. Migrations.** New document tables; `CREATE EXTENSION vector`; `LlmConfig.embeddingModel`.
**6. API.** Extraction status on paper endpoints; `POST /api/papers/:id/reprocess`; health includes queue/sidecar.
**7. Frontend.** "Processing/ready" badges; reprocess button; graceful unpdf fallback display.
**8. Tests.** Chunking unit; job claim/retry/idempotency integration; sidecar contract; lazy-backfill E2E (open an old paper → blocks appear).
**9. Acceptance criteria.** A new paper yields page-aware blocks; chat falls back while pending; reprocess creates a new version without downtime; sidecar is internal-only.
**10. Risks.** pgvector extension rights (pre-flight); sidecar cold start/CPU (batch + sha256 cache); Docling RC/library friction; no native Node binding for Docling (sidecar is the supported path).

---

## Phase 4 — RAG with Verifiable Citations

**1. Objective.** Scope-aware hybrid retrieval and clickable, verified citations.
**2. Scope.** Embeddings (per workspace); hybrid retrieval; three scopes; citation validation/navigation; SSE citations; `Conversation`/`ConversationMessage` migration; lexical fallback.
**3. Dependencies.** Phase 2 (scopes/tenancy), Phase 3 (chunks/embeddings).
**4. Files.** `lib/{retrieval,citations,conversation}.ts`; `api/papers/:id/chat` rewrite + project/workspace chat routes; `paper-chat.tsx`, `analysis-panel.tsx`, `pdf-annotator.tsx` (citation chips + jump registration).
**5. Migrations.** `Citation`, `Conversation`, `ConversationMessage`; drop `PaperChatMessage` after migration; HNSW + GIN indexes.
**6. API.** Retrieval endpoints; citations in SSE stream; publish-as-finding/discussion hooks.
**7. Frontend.** Citation chips → jump-to-page/region; scope selector (paper/project/workspace); clear "no citation" states.
**8. Tests.** Retrieval relevance (labeled fixtures); citation correctness E2E; access-control tests; privacy tests.
**9. Acceptance criteria.** Every answer has ≥1 verified, clickable citation landing on the exact quoted page region; three scopes work and are isolated; conversations private by default.
**10. Risks.** Documenting that Docling bbox is approximate (text-layer derivation required); embedding endpoint capability detection; chat-history migration for multi-membership users (approval needed).

---

## Phase 5 — Reading Reports, Findings, and Discussions

**1. Objective.** Structured research outputs and explicit sharing.
**2. Scope.** `ReadingReport`, `Finding`, `Citation` (owner), `Discussion`; Markdown editor; publish flow; permissions.
**3. Dependencies.** Phase 4 (citations).
**4. Files.** new models + `api/reports`, `api/findings`, `api/discussions`; editor components (reuse `markdown-renderer.tsx`); publish action in `paper-chat.tsx`.
**5. Migrations.** ReadingReport / Finding / FindingRelation / Citation / Discussion tables.
**6. API.** CRUD + publish (AI answer → finding/discussion) + citation attach.
**7. Frontend.** Report editor; finding cards with citations; discussion threads; publish button.
**8. Tests.** CRUD + RBAC + citation-resolution tests; E2E: publish an answer, see it as a shared finding with a working citation.
**9. Acceptance criteria.** A finding can cite an annotation, chunk, or paper and the citation resolves; only explicit publish makes AI output shared; `provenance=ai_assisted` shown.
**10. Risks.** Keeping `Comment` vs `Discussion` semantics clear; Markdown XSS (sanitize on render).

---

## Phase 6 — Tasks and Progress Tracking

**1. Objective.** Assignable research tasks with deadlines and progress.
**2. Scope.** `Task`, `TaskAssignment`; member picker; board per project; progress rollups on Today page; notifications.
**3. Dependencies.** Phase 2 (projects/tree/membership admin). Independent of Phases 3–5.
**4. Files.** models + `api/tasks`, `api/tasks/[id]/assignments`; board components; `notify.ts` reuse.
**5. Migrations.** Task/Assignment tables.
**6. API.** CRUD, assign/unassign, status transitions (validated in `core`), source links (paper/finding/report).
**7. Frontend.** Task board (todo/in_progress/blocked/done); due-date indicators; "assign from paper/finding"; progress rollups.
**8. Tests.** Status-transition unit; RBAC (assign = owner/admin); E2E: create, assign, complete, see rollup.
**9. Acceptance criteria.** Assign a task to a member from a paper/finding; board reflects status; weekly progress visible.
**10. Risks.** Minimal; no new infrastructure.

---

## Phase 7 / P5 — Interactive Knowledge Graph & Research Intelligence (expanded in v2)

> **Historical baseline (as originally planned):** typed, first-class relationships between findings — `FindingRelation`, LLM relation extraction in the worker, a read-only graph view with provenance/confidence filters and deep links; dependencies: Phase 5 (findings); migrations: `FindingRelation` with unique/provenance/self-loop check; tests: idempotent rebuild, self-loop rejection, provenance separation, E2E render. This baseline is preserved; the v2 scope below supersedes it. All items are `PROPOSED`, not `APPROVED` (P0 v4 §0V, D-12–D-19).

**1. Objective.** Deliver an integrated product capability — not a graph table or a visualization component — through which members explore and interact with their Workspace's accumulated research knowledge. Graph, Paper Workspace, Paper AI, Workspace AI, research activity and tasks are one product.

**2. Scope (eight deliverables).** (1) Knowledge Graph data model and relationship engine; (2) graph query and traversal APIs; (3) interactive Workspace graph visualization; (4) research activity and contribution integration; (5) navigation into the existing Paper Workspace; (6) Workspace AI integration (assistant surfaces in Phase 9, contracted here); (7) Research Task integration; (8) authorization, provenance and evidence traceability.

**3. Dependencies.** Minimum contracts from Phase 1 (Workspace isolation, canonical `Paper`/`WorkspacePaper` ownership, context resolver, visibility semantics), Phase 2 (tree substrate, canonical `Topic`, `Note` ownership/visibility), Phase 3–4 (extracted content/citations where useful), Phase 5 (`Finding` semantics + activity emission), Phase 6 (`ResearchTask` can reference research entities). Solution ADRs: ADR-001/007/010/011, ADR-04 (P1 assessment), D-12/D-13/D-19 (P0 v4). **P5 implementation is not moved into P1** — earlier phases provide contracts only.

**4. Files.** `lib/graph/*` (engine, graph projection, bounded traversal), `app/api/graph/**` (relations, traverse, neighborhood, search, filters), graph view components, Paper Workspace context-link component, activity/contribution query endpoints, Workspace AI query endpoint (Phase 9), `core` relation-kind + provenance validation.

**5. Migrations.** Typed, Workspace-scoped `KnowledgeRelation` with `workspaceId`, `kind`, `subjectType/subjectId`, `objectType/objectId`, `createdById`, `createdAt`, `origin` (`HUMAN`|`AI_SUGGESTED`), `evidence`/`explanation`, `status` (`proposed`|`verified`); unique key on `(workspaceId, kind, subjectType, subjectId, objectType, objectId)`; indexes `(workspaceId,kind,subjectId)`, `(workspaceId,objectType,objectId)`, `(workspaceId,createdAt)`. **No second `Paper` entity; no universal generic `KnowledgeNode` store** — canonical typed entities are projected to graph nodes at read time (P0 v4 §0V.12).

**6. API.** Relation CRUD + review (AI-suggested → verified, human only); bounded traversal with depth cap; paginated neighborhoods; node/type/relation/member/project/time filters; search; contribution queries; graph→paper contextual deep links; Workspace AI query with source references (Phase 9). Both relation endpoints validated in the caller's Workspace; 404 for non-members; `limit` caps (§11.3 of P0).

**7. Frontend.** Dedicated per-Workspace research knowledge map: zoom/pan; search; node inspector; highlight connected entities; filters by node type, relationship type, member, project/topic and time range; expand/collapse neighborhoods; navigate to related entities. Progressive disclosure: papers and topics first; other layers via filters. Clicking a Paper node opens the **existing** Paper Workspace with originating context (`fromEntityType`, `fromEntityId`, optional `relationshipId`) — no second reader. Contextual task navigation; the dedicated task UI remains canonical.

**8. Tests.** Relation integrity/self-loop rejection; idempotent rebuild (twice → no duplicates, human edges survive); provenance separation (AI suggestions never auto-verify); permission- and visibility-filtered traversal; depth caps; neighborhood pagination; graph→paper context deep link; Workspace AI evidence-tier tests; performance benchmark at target scale; E2E graph render + click-through.

**9. Acceptance criteria.** Per-Workspace graph renders from canonical entities; every edge shows provenance and human/AI origin; initial view prioritizes papers/topics; filters and bounded, paginated neighborhoods work; AI-suggested edges require human acceptance to become verified; clicking a Paper opens the existing workspace with originating context; activity/contribution visibility respects D-02; tasks are navigable but not replaced; Workspace AI separates recorded findings, synthesized conclusions and AI hypotheses with traceable references; no new database system introduced.

**10. Risks.** Unbounded traversals; unapproved predicate proliferation (candidate lists are illustrative); graph visualization library choice (select in P5 with a prototype); canonical `Topic` must land in P2 before typed Topic edges; AI edge quality (confidence thresholds + human review); large-Workspace rendering performance.

---

## Phase 8 — Collaboration Polish (parallelizable, ongoing)

**1. Objective.** Improve the already-shipped collaboration experience; blocks no other phase.
**2. Scope.** SSE live annotation updates (replace 30 s polling — chat already proves SSE); presence; `areaImage` → object storage; component folder grouping; E2E suite into CI (compose services).
**3. Dependencies.** Phase 2 (tenancy); benefits from Phase 1 (container).
**4. Files.** `paper-workspace.tsx` (SSE), annotation routes, storage helpers, `components/` reorg, CI workflow.
**5. Migrations.** None structural (data move for `areaImage`).
**6. API.** SSE annotation stream; area-image storage route.
**7. Frontend.** Live annotations; presence indicators; grouped components.
**8. Tests.** E2E in CI with compose-based Postgres/MinIO; SSE integration test.
**9. Acceptance criteria.** Annotations update without 30 s polling; E2E runs in CI; no base64 PNGs in Postgres.
**10. Risks.** SSE connection lifecycle at scale; large existing `pdf-annotator.tsx` — touch minimally.

---

## Phase 9 — Workspace AI (Research Intelligence Assistant)

> Added by the v2 vision update; `PROPOSED`, not `APPROVED`. This is the assistant surface contracted by Phase 7 / P5 items 6 and 8 (P0 v4 §0V.7–0V.8, D-17/D-18).

**1. Objective.** A Workspace-level assistant that understands and reasons over the collective research knowledge of the current Workspace, complementary to the Paper-level assistant.
**2. Scope.** Authorized questions over papers/extracted content, topics, notes, annotations, findings, explicit relations, contributions and task metadata/progress; answer examples in P0 §0V.7; distinct answer tiers with traceable references.
**3. Dependencies.** Phase 7 / P5 (relations + provenance + traversal + visibility-filtered read model); Phases 1–5 foundations; existing LLM/embedding/worker primitives; D-10 vector persistence only if explicitly approved and a concrete retrieval need is shown.
**4. Files.** `lib/ai/workspace/*`, `app/api/ai/workspace/query`, answer/evidence renderer; reuse `llm.ts`, `llm-config.ts`, `safeFetchUrl`, sanitizers.
**5. Migrations.** None required by the assistant itself; any retrieval persistence is a separately approved, additive change keyed by `(paperId,model,dimensions,chunkIndex)`.
**6. API.** Query endpoint returning an answer plus typed evidence references and an explicit answer tier; no write path to verified knowledge; 404 for non-members; D-02 visibility enforced in SQL before prompt assembly.
**7. Frontend.** Workspace AI panel with source/evidence chips; hypothesis labels visually distinct from recorded findings.
**8. Tests.** Evidence-tier classification; source-reference correctness; cross-Workspace isolation and visibility tests; "AI hypothesis never presented as team finding" assertion; credential/SSRF regression tests.
**9. Acceptance criteria.** Answers separate member-recorded findings, synthesized conclusions and AI hypotheses; every answer carries traceable references where possible; no unverified knowledge is written; Paper AI and Workspace AI remain distinct scopes; isolation and visibility hold.
**10. Risks.** RAG-first reframing; unvalidated model output polluting the graph; prompt leakage of PERSONAL content; provider capability detection for retrieval.

---

## Cross-phase gates

1. Never edit an applied migration — additive only.
2. `packages/core` stays Prisma-free; new domain rules get unit tests there.
3. Every new route: membership check + `safeParse` + audit where relevant.
4. README claims only after code + tests land (audit's discipline).
5. AGPL obligation resolved before Phase 1 if the product will be proprietary.
6. Each phase ends with updated E2E coverage for changed UI flows.
7. **Minimum contracts only:** Phases 1–6 provide the data/authorization contracts P5 needs; they do not absorb P5 implementation. If a contract slips, P5 degrades gracefully (e.g. omit Topic edges until `Topic` is canonical) rather than duplicating an earlier phase's entity.
8. **Graph/AI guardrails (Phase 7/9):** no graph database without a documented Postgres limitation; no second Paper entity; no universal generic node store; AI-suggested relations and AI hypotheses are never presented as verified team knowledge; Paper AI and Workspace AI remain distinct scopes.
9. **Status discipline:** all v2 additions are `PROPOSED` and require Product Owner approval before implementation (P0 v4 §15.1); the node/relationship candidate lists are illustrative.

**Realism check:** Phases 1–3 (~8–12 weeks) are the hard dependency chain; Phase 4 (~3–4 weeks) is the riskiest. Phases 5–8 are smaller and partly parallelizable. A 2–4 engineer team can deliver the foundational intelligence workspace in roughly 5–7 months with Phase 6/8 overlap. Phase 7 / P5 is now a multi-subsystem capability (engine, APIs, visualization, activity integration, paper navigation, task integration, provenance) and Phase 9 is the Workspace AI surface — size both after the P5 data model and visualization library are chosen; do not treat either as a single-sprint task. If schedule slips, cut scope in Phase 8 first, then graph *polish* — never cut Phase 1 hardening, provenance, or evidence traceability.
