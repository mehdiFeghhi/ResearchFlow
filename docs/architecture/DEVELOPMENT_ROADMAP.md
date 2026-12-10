# Development Roadmap — Independently Deliverable Phases

**Status:** Proposed plan (no implementation)
**Ordering principle:** foundational work first — security and tenancy (everything touches those routes), then the data foundation (extraction) that RAG and reports consume, then features.
**Team assumption:** small team (2–4 engineers). Phase durations are indicative; they overlap where noted.
**Cross-cutting gates (every phase):** additive migrations only · keep `packages/core` Prisma-free + unit-tested · server-side authorization on every route · `safeParse` on every new body · features land in code + tests before docs · E2E added where a UI flow changes.

> **P1 Workspace Foundation — implementation status (2026-11-22):** the approved P1 scope (D-01/D-02/D-06/D-08/D-09 + D-07, §0A of `P0-product-decisions.md`) is now implemented: central workspace context, self-serve creation/onboarding, membership & invitations, tenant-scoped data ownership, private file storage with a legacy migration script, execution-time worker authorization, and audit foundations. Deferred/ PROPOSED later phases below are unchanged and remain unapproved.
>
> **v2 product-vision update (PROPOSED, not APPROVED):** the Knowledge Graph capability is expanded into an interactive, four-subsystem product capability plus Workspace AI and task integration. The authoritative contract is `P0-product-decisions.md` v4 §0V / D-12–D-19 and the assessment addendum `P1-T08-product-architecture-assessment.md` §18. Phase numbering is historically inconsistent across documents: **P5 = Knowledge Graph** in the P0/P1 documents; this roadmap calls the same capability **Phase 7**; `../ARCHITECTURE_AUDIT.md` calls it **Phase 5**. All three labels refer to one capability — no capability was added, removed or renamed. No decision was promoted to `APPROVED`.
>
> **2026-11-30 Document Intelligence / Agent Runtime update (APPROVED DIRECTIONS; implementation not authorized):** this roadmap adds a **Phase 3H extension** inside the existing Phase 3 gate (hierarchical paper intelligence + structure-aware representations + Qdrant indexing) and a **new Phase 10** (Agent Runtime, per-user identity, private Skills, hybrid memory). **No existing phase is renumbered or removed.** Qdrant replaces pgvector **in direction** (`D-37`); topology/sync/retirement is `D-38`. Phase 9 remains the Workspace AI product surface; Phase 10 is the Agent platform and does not replace it. The authoritative decisions are `P0-product-decisions.md` §0E (`D-33`–`D-47`); architecture: `DOCUMENT_INTELLIGENCE.md` §3A–3D, `QDRANT_ALIGNMENT.md`, `AGENT_RUNTIME_ARCHITECTURE.md`.
>
> **2026-12-02 Research Library L1a + delivery status (verified implementation):** Research Library L1a is **`PASS` for the WORKSPACE-only release** (`RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md`). `WORKSPACE` is implemented and verified; `PRIVATE` is approved design but **not activated** (separate activation decision and security run); `TASK_PARTICIPANTS` is approved with modification but **not implemented**, reserved for L1b, which is **`NOT READY` / `NOT AUTHORIZED TO START`** pending a finalized `TaskManager` representation. P4 is **`CLOSED WITH DOCUMENTED GATE`** (T06 `DECISION-GATED / NOT STARTED`); roadmap Phase 5 (Reading Reports/Findings/Discussions) is **`PARTIAL`** (Citation/Conversation substrate absent; citation attachment and AI-answer publishing blocked). The Phase 7 / P5 Knowledge Graph remains `PROPOSED`. Time Tracking remains an assessment only (`UD1`–`UD13` unresolved).

---

## Dependency graph

```
Phase 1 (Foundations: Security + Session + Container)
        ├── Phase 2 (Multi-workspace + Project + Research Tree)
        │         ├── Phase 6 (Tasks)
        │         └── Phase 8 (Collaboration polish)
        ├── Phase 3 (Worker + page-aware extraction)
        │         ├── Phase 3H (Hierarchical paper intelligence — extension, same Phase 3 gate)
        │         │        ├── 3H-A element hierarchy + typed intra-document relationships
        │         │        ├── 3H-B LLM-optional semantic enrichment
        │         │        ├── 3H-C structure-aware representations
        │         │        └── 3H-D Qdrant indexing/rebuild (after D-38)
        │         └── Phase 4 (RAG + citations + hierarchy-aware retrieval)
        │                   └── Phase 5 (Reports + Findings + Discussion)
        │                             └── Phase 7 / P5 (cross-paper Knowledge Graph)
        │                                       └── Phase 9 (Workspace AI surface)
        └── Phase 10 (Agent Runtime + per-user identity + private Skills + hybrid memory)
                  ├── 10A Hermes feasibility/boundary (can start after Phase 1 security baseline)
                  ├── 10B runtime core (after D-40/D-45/D-46)
                  ├── 10C identity/sessions (after D-41/D-44/D-47)
                  ├── 10D authorized ResearchFlow tools (needs Phase 2 + 3H + 4)
                  ├── 10E private Skills (after D-42/tool auth)
                  ├── 10F hybrid memory (after D-43/D-44)
                  └── 10G end-to-end paper-aware Agent (needs 3H + 4 + 10D/10F)
```

Phases 1→2→3 are the critical path for paper intelligence. **Phase 3H is an extension inside Phase 3**, not a renumber; it can be sequenced after the page-aware extraction substrate and before/alongside Phase 4 retrieval. Phase 4 depends on Phase 3H for hierarchy-aware evidence and citations. Phase 10 is a platform track: 10A feasibility can start after the Phase 1 security/tenancy baseline, but a **meaningful end-to-end paper-aware Agent** requires Phase 3H + Phase 4 + 10B–10F. Phase 10 does not replace Phase 9. Phase 7 (P5) remains the cross-paper Knowledge Graph and is **not** the document hierarchy.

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
**2. Scope.** Session-carried `workspaceId`; workspace switcher; `Project`; `Topic` tree (the R-05-approved implementation of `ResearchArea`); `WorkspacePaperTopic` (the R-05-approved implementation of `PaperResearchArea`); `WorkspacePaper.projectId`; membership admin completion.
**3. Dependencies.** Phase 1 (`Session.currentWorkspaceId`, RBAC, audit).
**4. Files.** `auth.ts` signature change (**44 routes** — mechanical PR with typecheck as net); new `api/workspaces`, `api/projects`, `api/w/[workspaceId]/topics`; tree UI components; `AppShell`, `library/page.tsx`, `paper-workspace.tsx`.
**5. Migrations.** `Project`, `Topic`, `WorkspacePaperTopic`, `WorkspacePaper.projectId` (nullable — no backfill). The historical `ResearchArea`/`PaperResearchArea` names were not created; R-05 makes `Topic`/`WorkspacePaperTopic` authoritative.
**6. API.** CRUD for projects/topics; switch workspace; attach paper to project/topics; reparent topic (cycle/depth validated in `core`); member role/remove.
**7. Frontend.** Workspace switcher; project picker; Topic hierarchy sidebar (expand/collapse, drag optional); move-to dialog; topic filter in library.
**8. Tests.** `core` tree tests (cycle detection, depth validation, sibling uniqueness); multi-workspace integration (switch + isolation); E2E: switch workspace, nest topic, file a paper in a project.
**9. Acceptance criteria.** A user in two workspaces can switch; a paper lives in a nested topic/project; existing libraries unaffected (nullable column, zero backfill); cross-workspace access → 404.
**10. Risks.** Wide `getCurrentUser` signature change — do as one mechanical PR; two trees confusion mitigated by making Project flat; root-level name uniqueness via partial index.

**Status (2026-11-30, closure audit + OPEN-6 approval):** **Phase 2 verdict PASS.** Session-carried workspace context, the switcher, membership administration and library filtering landed in P1/P2. The hierarchy/paper-classification criteria are implemented under the R-05-approved names `Topic` and `WorkspacePaperTopic`; the historical `ResearchArea`/`PaperResearchArea` wording was reconciled by the closure audit (OPEN-7 RESOLVED). T2-2 adds the flat workspace-scoped `Project`, nullable `WorkspacePaper.projectId`, project CRUD, filing/unfiling, management UI, library filter, authorization and project-scoped retrieval. Existing libraries remain valid at `projectId = NULL`; cross-workspace project/paper access returns 404. Phase 2-relevant Playwright flows pass (workspace isolation, Topic hierarchy/security/filtering, project filing). **OPEN-6 is RESOLVED:** on 2026-11-30 the Product Owner approved Option A — archived Projects remain readable and eligible for authorized retrieval, are hidden from active pickers, reject new filings, preserve records and historical links, and remain subject to normal Workspace membership and Paper visibility authorization. Archive means completion of active project work, not removal from searchable research knowledge. The implementation already matched; no runtime change was required. Acceptance criteria above are unchanged. See `PHASE-2-CLOSURE-AUDIT.md` §5.5, `T2-2-IMPLEMENTATION-REPORT.md` and `PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md` §3–§5.

### Research Library L1a — delivered implementation amendment (2026-12-02)

> **Status: `PASS` for the WORKSPACE-only release** (`RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md`). This is delivered implementation, not a planned phase; no existing phase is renumbered. `LibraryResource` is a Workspace-owned catalog/access wrapper over one `WorkspacePaper`; `Paper` remains global identity.

- **`WORKSPACE`:** approved, implemented and verified in L1a. All ACTIVE members of the owning Workspace can access its resources; no public or cross-Workspace access. Management permissions remain distinct from read and curation permissions.
- **`PRIVATE`:** approved semantics, **not activated** (`BLOCKED`). Owner-only with no `OWNER`/`ADMIN` override and no new shared Task/Project references. Activation needs a separate decision and security run; it is not inherently the same gate as L1b.
- **`TASK_PARTICIPANTS`:** approved with modification, **not implemented** and reserved for L1b. Eligible users are exactly `Task Creator ∪ Current Active Assignees ∪ Task Manager` across qualifying active Task references, evaluated at request time with revocation when the qualifying conditions cease. Reviewers, approvers, approval electorates, Project members, task viewers, commenters and role-only `OWNER`/`ADMIN` do not gain access. This is not deliverable approval/voting semantics.
- **L1b gate:** L1b is approved in principle but **`NOT READY` / `NOT AUTHORIZED TO START`**. A finalized `TaskManager` representation is a hard prerequisite; one-versus-multiple managers, assignment semantics and the engineering representation remain unresolved. The requirement for TaskManager is approved; its representation is not.
- References are append-only non-granting history; `WorkspacePaper.projectId` remains a separate home filing. Archive is the only retirement. See `SECURITY_DESIGN.md` §12, `DATA_MODEL.md` §13 and ADR-039–ADR-041.

---

## Phase 3 — Worker and Document Intelligence

**1. Objective.** Asynchronous, page-aware extraction with version management.
**2. Scope.** `apps/worker`; Docling sidecar; queue; `Document`/`DocumentVersion`/`ExtractionRun`/`DocumentChunk`/`Embedding` metadata (schema + jobs); chunking; lazy backfill; storage adapter; **Qdrant as a derived, rebuildable dense index** (direction D-37; infrastructure D-38).
**3. Dependencies.** Phase 1 (container, encryption for LLM keys, SSRF for URLs); Phase 2 (project/workspace context for enqueue); **Qdrant technical/infrastructure decision D-38 and readiness for T3-5/T3-5a**. T3-1 tenancy schema does not depend on Qdrant.
**4. Files.** new `apps/worker/**`, `services/docling/**`; `lib/paper-text.ts` adapter; `packages/core/chunking.ts`; storage helpers; `Dockerfile` additions.
**5. Migrations.** New document tables and embedding **metadata**; no pgvector extension. Qdrant collections/indexes are created only after D-38 and are derived/rebuildable, not relational migrations.
**6. API.** Extraction status on paper endpoints; `POST /api/papers/:id/reprocess`; health includes queue/sidecar.
**7. Frontend.** "Processing/ready" badges; reprocess button; graceful unpdf fallback display.
**8. Tests.** Chunking unit; job claim/retry/idempotency integration; sidecar contract; lazy-backfill E2E (open an old paper → blocks appear).
**9. Acceptance criteria.** A new paper yields page-aware blocks; chat falls back while pending; reprocess creates a new version without downtime; sidecar is internal-only.
**10. Risks.** Qdrant deployment/topology/ops and derived-index synchronization (D-38); sidecar cold start/CPU (batch + sha256 cache); Docling RC/library friction; no native Node binding for Docling (sidecar is the supported path). Historical pgvector extension-rights risk is no longer applicable to the selected direction.

**Status (2026-12-06):** **T3-1 workspace-owned document tenancy schema, T3-2 extraction persistence/active pointers and T3-3 chunker core/chunk persistence are IMPLEMENTED and verified; the rest of Phase 3 is not implemented.** The T3-0 architecture decision gate is PASS. `Document`, `DocumentVersion`, the `DocumentVersionStatus` enum, the `PaperFile(ownerWorkspaceId, id)` composite unique and composite tenant FKs now exist, with additive migration and cross-tenant database tests (`T3-1-IMPLEMENTATION-REPORT.md`). T3-2 adds `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `Document.currentVersionId`, `DocumentVersion.activeExtractionRunId`, `DocumentVersion.extractor`, a database-enforced extraction state machine, terminal snapshot/provenance immutability, new-run retry semantics, a database-enforced BackgroundTask correlation, a READY current-version guard, success completeness and explicit transactional activation (`T3-2-IMPLEMENTATION-REPORT.md`, `T3-2-REMEDIATION-REPORT.md`). T3-3 adds `ChunkSet`, `DocumentChunk`, `DocumentVersion.activeChunkSetId`, a database-enforced chunk-set state machine, immutable chunk snapshots, a page-preserving pure chunker, a GIN-indexed `searchVector` and explicit chunk-set activation (`T3-3-IMPLEMENTATION-REPORT.md`). The repository still has no `apps/worker`, Docling sidecar, `ExtractionJob`, persisted `Embedding`, pgvector extension, Qdrant collection or vector index. `PaperFileExtract` remains a flat `unpdf(mergePages: true)` cache, and the P1 embedding adapter validates vectors but deliberately discards them (D-10a). The Product Owner approved **Workspace-owned document representations (D-22)**, **embedding persistence Option C (D-10b)**, **active-version retrieval (D-25)**, **dependency-based retention (D-26)** and **user-confirmed re-anchoring (D-32)**; engineering finalized the **citation coordinate standard (D-23)**. **The approved vector-store direction is Qdrant (`D-37`); PostgreSQL remains canonical and Qdrant is a derived, rebuildable index. The historical pgvector proposal `D-27` is superseded in direction and must not be implemented.** Qdrant deployment/collection/payload/sync/re-index/backup/ops remains **`D-38` (`DECISION REQUIRED`)**. `D-21`/`D-30` remain deferred; `D-24`, `D-28`, `D-29` and `D-31` remain technical proposals. **T3-1 (tenancy schema), T3-2 (extraction persistence/active pointers) and T3-3 (chunker core + chunk persistence) are implemented. `PD-PM-06` (2026-12-07) resequenced the approved Project Manager V1 workstream ahead of T3-4a; T3-4a (page-aware extraction worker) remains the next document-intelligence task after Project Manager V1, with its scope unchanged. T3-1a (Qdrant pre-flight) is separate; T3-5/T3-5a depend on finalized D-38 and infrastructure readiness.** No later implementation task is complete. The acceptance criteria above are unchanged. See `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §0.1/§10, P0 §0D/§0E and `QDRANT_ALIGNMENT.md`.

**Status (2026-12-09, T3-6 decision finalization):** **T3-6 product and architecture decisions are APPROVED (`D-T36-01`–`D-T36-10`); runtime implementation has NOT started.** Scope is upload/reprocess/status integration + lazy backfill: canonical `Document`/`DocumentVersion` lifecycle, monotonic success-only current-version selection, reprocessing, and bounded lazy backfill. S3/MinIO is required for document processing (Vercel Blob deferred to a separate storage mission); same-bytes reprocess creates a new `ExtractionRun`/`ChunkSet` on the same version while new bytes create a new `DocumentVersion`; embedding synchronization never gates current-version selection; backfill excludes PRIVATE/ARCHIVED resources; PRIVATE reprocessing is owner-only with no admin override; `NO_EXTRACTABLE_TEXT` is retained but never current. **No schema change** is required under the S3-only scope. **D-31 is deferred to T3-7.** T3-8 (Citation) and T4-4 (Conversation) remain downstream. Canonical record: `T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md`; evidence: `T3-6-FINAL-DECISION-AND-PUBLICATION-REPORT.md`.

### Phase 3H — Hierarchical Paper Intelligence (extension inside Phase 3; APPROVED DIRECTION, implementation not authorized)

> **Status:** `APPROVED PRODUCT REQUIREMENT` (`D-33`) + `APPROVED ARCHITECTURAL DIRECTIONS` (`D-34`–`D-36`, `D-37`). **Not scheduled or implemented.** Schema is `PROPOSED` (`DATA_MODEL.md` §12). This extension does **not** renumber Phase 3 or move existing Phase 3 tasks; it adds dependent tasks after the page-aware extraction substrate exists.

**Objective.** For each Workspace-owned paper, construct an arbitrary-depth structural/semantic representation with preserved evidence, typed element relationships, optional LLM enrichment and structure-aware retrieval representations. This is **document-level intelligence**, not the cross-paper Knowledge Graph.

**Dependency order:**

| Task | Capability | Depends on | Gate |
|---|---|---|---|
| **3H-1** | Canonical element hierarchy (`DocumentElement`) + typed `DocumentElementRelation`; arbitrary depth, provenance, epistemic origin/status, user confirmation | Phase 3 page-aware extraction/persistence; `D-34`; `DATA_MODEL.md` §12 design | Schema design/approval; no migration yet |
| **3H-2** | Structural normalization (sections/passages/concepts/claims/methods/experiments/tables/figures/equations/captions/limitations) from extraction/layout; no LLM required | 3H-1 | Extraction contracts; Docling/unpdf capability |
| **3H-3** | **LLM-optional semantic enrichment** (section roles, concepts/claims/findings, figure/table links, summaries, conceptual dependencies) with provenance/epistemic status; re-runnable, never overwrites source | 3H-2; `D-35` | LLM/provider config; prompt/schema design |
| **3H-4** | **Structure-aware representations** (paper/section summaries, passages, tables, figures, equations, concepts, claims) with element/version/section-path provenance | 3H-2/3H-3; `D-36` | Representation selection assessment (`D-36`) |
| **3H-5** | Embedding metadata + **Qdrant indexing/rebuild/sync** for approved representations | 3H-4; `D-10b`; `D-37` | **`D-38` DECISION REQUIRED** before any Qdrant work |
| **3H-6** | Hierarchy-aware retrieval primitives (orient → select → bounded expand → evidence → relationship traversal) + citation/provenance resolution | 3H-1/3H-4; Phase 4 retrieval | Phase 4 integration |
| **3H-7** | Evaluation/acceptance: hierarchy completeness, provenance, LLM/offline degradation, cross-Workspace isolation, incompatible-vector rejection, no full-paper default | 3H-1–3H-6 | Tests/benchmarks |

**Minimum before a meaningful paper-aware Agent:** 3H-1 → 3H-2 → 3H-4 → Phase 4 hierarchy-aware retrieval + citations → Phase 10 tools/memory. 3H-3 (LLM enrichment) and 3H-5 (Qdrant dense) improve quality but **must degrade gracefully**; they are not prerequisites for a structural + lexical paper-aware Agent. Do not move all 3H tasks into the next implementation phase by default — sequence them against the existing Phase 3/4 gates.

**Acceptance criteria (target).** A paper has an arbitrary-depth element tree with source provenance; typed relationships retain extracted/inferred/user-confirmed status; structural representation works without an LLM; enrichment is additive/re-runnable; selected representations carry version/section provenance; Qdrant is rebuildable and never canonical; retrieval can navigate structure without loading the whole paper; no cross-Workspace leakage; document hierarchy is not presented as the cross-paper graph.

**Risks.** Extraction quality/table/figure fidelity; LLM cost/nondeterminism; relationship over-inference; hierarchy explosion; Qdrant sync/rebuild complexity; storage growth; embedding compatibility; conflating document hierarchy with the Knowledge Graph.

---

## Phase 4 — RAG with Verifiable Citations

**1. Objective.** Scope-aware hybrid retrieval and clickable, verified citations.
**2. Scope.** Embeddings (per workspace); hybrid retrieval; three scopes; citation validation/navigation; SSE citations; `Conversation`/`ConversationMessage` migration; lexical fallback.
**3. Dependencies.** Phase 2 (scopes/tenancy), Phase 3 (chunks/embeddings).
**4. Files.** `lib/{retrieval,citations,conversation}.ts`; `api/papers/:id/chat` rewrite + project/workspace chat routes; `paper-chat.tsx`, `analysis-panel.tsx`, `pdf-annotator.tsx` (citation chips + jump registration).
**5. Migrations.** `Citation`, `Conversation`, `ConversationMessage`; drop `PaperChatMessage` after migration; PostgreSQL GIN for lexical search. The dense index is a derived Qdrant index (`D-37`/`D-38`), not a relational migration and not pgvector.
**6. API.** Retrieval endpoints; citations in SSE stream; publish-as-finding/discussion hooks.
**7. Frontend.** Citation chips → jump-to-page/region; scope selector (paper/project/workspace); clear "no citation" states.
**8. Tests.** Retrieval relevance (labeled fixtures); citation correctness E2E; access-control tests; privacy tests.
**9. Acceptance criteria.** Every answer has ≥1 verified, clickable citation landing on the exact quoted page region; three scopes work and are isolated; conversations private by default.
**10. Risks.** Documenting that Docling bbox is approximate (text-layer derivation required); embedding endpoint capability detection; chat-history migration for multi-membership users (approval needed).

**Status (2026-11-30):** `T4-1` recovery substrate implemented as **P4-T4-1** (`P4-T4-1-IMPLEMENTATION-REPORT.md`): workspace-authorized paper/workspace retrieval over existing `PaperFileExtract`, deterministic bounded chunks, lexical ranking, optional external-embedding dense rerank with lexical fallback, source identifiers and a bounded API. P2/T2-2 now adds real project scope (`scope=project` resolves workspace-owned filings, 404 for foreign/missing ids, deterministic empty projects, no workspace fallback) — see `T2-2-IMPLEMENTATION-REPORT.md`. **T4-1 remains PARTIAL** because the authoritative page-aware `DocumentChunk`/`Embedding` persistence and independent dense + lexical + RRF design are still Phase 3 work (the recovery uses existing cached text and query-time external embeddings; it is lexical-first reranking, not independent hybrid retrieval). **D-10b approval (2026-11-30) does not complete T4-1**; T3-7 is still required. `T4-2` citation validation, `T4-3` SSE citations and `T4-4` Conversation migration remain unimplemented and blocked/dependent: T4-1 completion needs T3-7; T4-2 needs T3-8 + T3-7; T4-3 needs T4-2; T4-4 needs T3-8; T4-5 needs T4-2/T4-3. See `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10.

**2026-11-30 extension:** Phase 4 must also deliver **hierarchy-aware paper retrieval** and structure-aware candidate generation (`D-33`–`D-36`): orient on paper/section summaries, select sections, expand bounded hierarchy branches, retrieve evidence, traverse typed intra-document relationships, and return element-level citations. Dense candidates use **Qdrant** (`D-37`; topology/sync `D-38`), not pgvector. Lexical + hierarchy fallback is mandatory if Qdrant/embeddings/enrichment are unavailable. Do not treat the historical lexical-first T4-1 as complete hierarchy-aware retrieval.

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

**Status (2026-11-29):** **Phase 5 overall is `PARTIAL`.** `T5-1` first slice implemented as **P5-T01** — `ReadingReport`, `ResearchFinding` and `FindingRelation` schema, report/finding CRUD, publication, archive, D-02 sharing, D-11 attribution and UI/tests. `T5-2` implemented as **P5-T02** — reusable Markdown editor with Write/Preview, safe rendering, character bounds, report/finding create/edit integration, localization and tests. `T5-3` implemented as **P5-T03** — additive `Discussion` threads anchored to reports, findings and human tasks with composite tenant FKs, D-02-inherited visibility, tombstone deletion, D-11 attribution, bounded cursor pagination, localized UI, and idempotent publication audit/activity events. `T5-4` implemented as **P5-T04** — permission hardening for hidden PERSONAL rows and finding report anchors, D-02-safe finding/count projections, transactional WORKSPACE contribution Activity for report/finding CRUD, archived-share rejection, and the permission/audit matrix. `T5-5` closure audit is **PARTIAL** (`P5-CLOSURE-REPORT.md`): the implemented T5-1–T5-4 slice is verified, but the roadmap’s Citation attachment/resolution and AI-answer publishing acceptance criteria remain blocked on the absent Phase 4 citation/conversation substrate. No Citation table was invented. `FindingRelation` remains schema-only; graph APIs belong to the later graph phase. The next prerequisite is roadmap Phase 4 (`T4-1` retrieval through `T4-4` Conversation/citation), then the Phase 5 citation/publish slice and E2E.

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

**Status (2026-11-29):** P4 (human research task management) is **`CLOSED WITH DOCUMENTED GATE`** (`P4-CLOSURE-REPORT.md`). P4-T01–T05 and T07–T08 are `DONE`; T09 closure is complete. **P4-T06 reviewer workflow is `DECISION-GATED / NOT STARTED`** on `D-05b`: no reviewer/approver table, `IN_REVIEW` status, electorate or multi-assignee behaviour exists. Do not describe review, approval or voting as implemented.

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
**3. Dependencies.** Phase 7 / P5 (relations + provenance + traversal + visibility-filtered read model); Phases 1–5 foundations; existing LLM/embedding/worker primitives; **`D-10b` hybrid persistence is approved and `D-37` selects Qdrant as the intended store, but Phase 9 does not require completed dense retrieval**: lexical + hierarchy fallback remains valid, and Qdrant infrastructure is `D-38` (`DECISION REQUIRED`).
**4. Files.** `lib/ai/workspace/*`, `app/api/ai/workspace/query`, answer/evidence renderer; reuse `llm.ts`, `llm-config.ts`, `safeFetchUrl`, sanitizers.
**5. Migrations.** None required by the assistant itself. Retrieval persistence belongs to the Phase 3/4 workstream: Workspace-owned embedding metadata in PostgreSQL plus a derived Qdrant index (`D-10b`/`D-22`/`D-37`); do not add a global `(paperId, model, dimensions, chunkIndex)` vector key or a pgvector column.
**6. API.** Query endpoint returning an answer plus typed evidence references and an explicit answer tier; no write path to verified knowledge; 404 for non-members; D-02 visibility enforced in SQL before prompt assembly.
**7. Frontend.** Workspace AI panel with source/evidence chips; hypothesis labels visually distinct from recorded findings.
**8. Tests.** Evidence-tier classification; source-reference correctness; cross-Workspace isolation and visibility tests; "AI hypothesis never presented as team finding" assertion; credential/SSRF regression tests.
**9. Acceptance criteria.** Answers separate member-recorded findings, synthesized conclusions and AI hypotheses; every answer carries traceable references where possible; no unverified knowledge is written; Paper AI and Workspace AI remain distinct scopes; isolation and visibility hold.
**10. Risks.** RAG-first reframing; unvalidated model output polluting the graph; prompt leakage of PERSONAL content; provider capability detection for retrieval.

---

## Phase 10 — Agent Runtime, Personal Agent Identity, Memory and Private Skills (APPROVED DIRECTION; implementation not authorized)

> **Status:** `APPROVED PRODUCT REQUIREMENTS` (`D-41`–`D-43`, `D-47`) and `APPROVED ARCHITECTURAL DIRECTIONS` (`D-39`, `D-45`, `D-46`). **Not scheduled or implemented.** `D-38`, `D-44`, `D-45`/`D-46` details and `D-47` policies remain **DECISION REQUIRED**. `D-40` is **`RESOLVED FOR v1`** by M0-R1. Architecture: `AGENT_RUNTIME_ARCHITECTURE.md`; integration: `HERMES-INTEGRATION-ARCHITECTURE.md`; data model: `DATA_MODEL.md` §12. **This phase does not replace Phase 9.**

> **M0 decision freeze (2026-12-11).** The planning labels below are superseded for Agent delivery by `AGENT-IMPLEMENTATION-ROADMAP.md`: **M9-A** Hermes Adoption & Integration Foundation, **M9-B** read-only Research Copilot, **M9-C** personal memory + curated skills, **M9-C2** shared Workspace memory/Workspace skills (deferred), **M9-D** approval-gated writes, **M10** Research Journey integration. First usable release: M9-A + M9-B. This note does not implement or authorize code.
>
> **M0-R1 correction (2026-12-11).** The runtime is **Hermes Agent v1.0.0**, not a ResearchFlow-owned bounded runtime. Hermes runs as a separately deployed, per-user isolated service; ResearchFlow owns identity, Workspace authorization, domain tools, canonical persistence, approvals, audit and UI. D-40 is resolved for v1 by `audits/M0-R1-HERMES-ASSESSMENT.md`; the architecture is `HERMES-INTEGRATION-ARCHITECTURE.md`. The Phase 10A–10D labels below are historical; use the M9-A/M9-B/M9-C/M9-D sequence. No code is authorized.

**Objective.** Deliver a server-side Agent Runtime adapted from Hermes Agent Core, with independent per-user Agent identities, authorized ResearchFlow tools, private Skills and hybrid (personal + Workspace-scoped) memory, enabling a personal research Agent over hierarchical paper intelligence.

**Sequence and dependencies:**

| Task | Capability | Depends on | Gate |
|---|---|---|---|
| **10A** | Hermes source-level feasibility: agent loop, tool registry, provider abstraction, context, Skill loading, memory, sessions, subagents, plugins; reuse/adapt/independent, dependencies, security, licensing, maintenance | Phase 1 security/tenancy baseline; Hermes source access | **`D-40` RESOLVED FOR v1 (M0-R1)**; see `audits/M0-R1-HERMES-ASSESSMENT.md` |
| **10B** | Agent Runtime core + ResearchFlow-owned adapter boundary; provider abstraction; server-side execution/context isolation; quotas | 10A; `D-39`; `D-45`/`D-46` assessments | `D-45`/`D-46` DECISION REQUIRED |
| **10C** | Per-user Agent identity, personality/preferences, sessions/conversation history | 10B; `D-41`; `D-44`/`D-47` session policy | `D-44`/`D-47` DECISION REQUIRED |
| **10D** | Authorized ResearchFlow tools: paper intelligence, hierarchy retrieval, tables/figures/equations, evidence/citations, Qdrant retrieval, Workspace knowledge, tasks, reports/findings | 10B/10C; Phase 2 auth; Phase 3H; Phase 4 retrieval/citations | Tool-authorization matrix `D-47` |
| **10E** | Private Skills: user-owned store, ownership enforcement, execution constraints, no sharing/publishing | 10B/10D; `D-42` schema | `D-42` schema PROPOSED; no execution without tool auth |
| **10F** | Hybrid memory: global personal + Workspace research memory; scoped read/write, promotion controls, deletion/retention/audit | 10C; `D-43`; `D-44` policy | `D-44` DECISION REQUIRED; no automatic promotion/sync |
| **10G** | End-to-end paper-aware Agent: question → structure → evidence → relationships → cited answer, with personal/Workspace context | 10D + 10F + Phase 3H + Phase 4 | Isolation/evidence/security acceptance tests |

**Minimum before a meaningful end-to-end paper-aware Agent:** Phase 3H-1/3H-2/3H-4 (structure + representations) + Phase 4 hierarchy-aware retrieval/citations + 10B (runtime) + 10D (authorized paper tools) + 10F (memory boundaries). LLM enrichment (3H-3), Qdrant dense (3H-5) and private Skills (10E) improve capability but are not prerequisites for a structural/lexical paper-aware Agent. Do not move all Phase 10 tasks into the next implementation phase by default.

**Acceptance criteria (target).** Each user has an independent Agent identity not shared by Workspace membership; the Agent accesses Workspace resources only through server-authorized tools; private Skills are invisible to other users/Agents; global personal memory is User-scoped, Workspace research memory is isolated per Workspace, and no automatic promotion/cross-Workspace sync exists; prompts/profile names are not security controls; Qdrant filters are applied before exposure; sessions respect ownership/Workspace boundaries; agent-generated writes follow domain authorization/audit; the Agent answers with resolvable citations and does not load the whole paper by default; no whole-Hermes product surfaces are required.

**Risks.** Hermes upstream instability/licensing; multi-tenant isolation in a shared runtime; memory leakage/prompt injection; Skill execution as a privilege-escalation path; local-model transport/SSRF; cost/noisy-neighbor; retrieval quality; scope confusion with Phase 9 Workspace AI and Phase 7 Knowledge Graph.

---

## Future capability — Derived Research Projects / Research Lineage (REGISTERED — not approved, not scheduled)

> **Status: `DEFERRED` / registered for future design.** This is not a numbered delivery phase, has no implementation authorization, and must not be added to the dependency graph or scheduled by implication. It is recorded so the capability is not lost and so later design work starts from the approved Project/archival semantics. Authoritative scope: `FUTURE-RESEARCH-LINEAGE.md`; decision register: P0 `D-21`; architecture direction: ADR-021.

**Product intent.** A user should be able to start a new research project based on a previously completed or archived project (for example, `Mechanistic Interpretability in Transformers — 2026` → `Mechanistic Interpretability — New Developments 2027`). The new Project is independently managed while retaining explicit provenance to its research origin.

**Registered capabilities (future, not implemented).** Create a derived Project from an archived Project; preserve the original Project and its historical research outputs; reference prior ReadingReports, ResearchFindings, Discussions and Papers; introduce new Papers and findings; revisit and reassess earlier findings with newer evidence; record confirmation, refinement, contradiction or supersession; maintain traceable research lineage across successive projects.

**Architecture direction (not approved for implementation).** Prefer explicit lineage such as `DerivedProject --DERIVED_FROM--> SourceProject`. Do **not** silently copy all source-project records into the new Project. Lineage design must investigate Project-vs-output granularity, snapshot-vs-live references, source-artifact accessibility under Workspace authorization, cross-Workspace references (without bypassing tenant isolation), deleted/archived/modified sources, finding revision without destroying provenance, and single-vs-multiple ancestors. Do not add a generic graph model or Knowledge Graph dependency merely to support this capability.

**Explicitly out of scope now.** Project cloning; lineage schema; `DERIVED_FROM` relations; finding versioning/supersession; lineage UI; cross-Workspace references; Knowledge Graph changes. A separate design and approval phase is required.

---

## Future capability — Time Tracking (ASSESSMENT ONLY — not adopted, not scheduled)

> **Status: assessment only; no implementation decision.** `SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md` evaluates Solidtime as a **reference/candidate implementation**; it is not an adopted dependency. ResearchFlow has not integrated Solidtime or Kimai and has no time-tracking schema, API, UI, deployment or code extraction. `UD1`–`UD13` remain unresolved. Do not add a `TimeEntry` model or timer surface without a separate approval.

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
10. **Document/Qdrant/Agent gates (2026-11-30):** PostgreSQL is canonical; Qdrant is derived/rebuildable and requires `D-38` before implementation; document hierarchy is not the cross-paper graph; LLM enrichment is optional/additive; Agent memory/Skill boundaries are enforced server-side; no whole-Hermes integration; no automatic memory promotion/Skill sharing.
11. **Phase 3H/Phase 10 discipline:** these are approved directions, not implementation authorization. Schema remains `PROPOSED`; `D-38`/`D-40`/`D-44`/`D-45`–`D-47` must be resolved before the tasks that depend on them.
12. **Research Library scope discipline (L1a):** only `WORKSPACE` is activated. `PRIVATE` remains blocked pending a separate decision/security run; `TASK_PARTICIPANTS` remains fail-closed and unimplemented until L1b with a finalized `TaskManager` representation. No role-only `OWNER`/`ADMIN` access to `PRIVATE`/`TASK_PARTICIPANTS`, and no Task/Project reference may grant access outside its approved semantics.

**Realism check:** Phases 1–3 (~8–12 weeks) are the hard dependency chain; Phase 4 (~3–4 weeks) is the riskiest. Phases 5–8 are smaller and partly parallelizable. A 2–4 engineer team can deliver the foundational intelligence workspace in roughly 5–7 months with Phase 6/8 overlap. Phase 7 / P5 is now a multi-subsystem capability (engine, APIs, visualization, activity integration, paper navigation, task integration, provenance) and Phase 9 is the Workspace AI surface — size both after the P5 data model and visualization library are chosen; do not treat either as a single-sprint task. **Phase 3H adds hierarchy/enrichment/representation/index work; Phase 10 adds a platform track (Hermes assessment, runtime, tools, identity, Skills, memory).** Size Phase 3H after extraction fidelity is measured and `D-38`/`D-36` are assessed; size Phase 10 after the Hermes feasibility assessment (`D-40`). Do not compress memory-isolation or tool-authorization work to hit a date. If schedule slips, cut scope in Phase 8 first, then graph/agent *polish* — never cut Phase 1 hardening, provenance, tenant isolation or evidence traceability.
