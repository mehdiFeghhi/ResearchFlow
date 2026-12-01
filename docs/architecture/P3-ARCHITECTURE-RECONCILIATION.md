# P3 — Architecture and Documentation Reconciliation

**Status:** Decision package, documentation only. Updated 2026-11-26 with the Product Owner approvals for R-01, R-05, D-15 (hybrid), D-02d (keep deferred), and the final D-11 retain-and-archive policy. No application code, schema, migration, API, test, or runtime configuration was changed. R-06, the D-11 technical/legal details, and D-15.2–D-15.6 remain unresolved.
**Date:** 2026-11-26
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Purpose:** establish which P3 definition is authoritative, record every cross-document contradiction, reconcile P3 with the *actual* P2 implementation, and select the real P2 components P3 may depend on.

**Companion documents:**

| Document | Purpose |
|---|---|
| `P3-PRODUCT-DECISIONS.md` | D-15, D-11, D-02d analysis and the Product Owner decision register |
| `P3-DOMAIN-MODEL.md` | Proposed P3 entities, ownership, lifecycle, authorization boundaries |
| `P3-ROADMAP.md` | Sequential, independently implementable P3 task breakdown |

> **Status vocabulary.** `APPROVED` = explicit Product Owner authorization already recorded. `PROPOSED` = fully specified but unapproved. `DEFERRED` = postponed with a named trigger. `NEEDS PRODUCT OWNER APPROVAL` = cannot be finalized without an explicit answer. `IMPLEMENTED` = verified in the working tree. `HISTORICAL` = preserved snapshot, not a current instruction. No decision is promoted to `APPROVED` by this package.

---

## 1. Phase 0 — Preservation baseline

Verified immediately before any write:

| Item | Verified value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 64 |
| Deleted tracked | 3 |
| Untracked entries (`git status --porcelain`) | 86 |
| Expanded untracked files | 176 |
| `git status --porcelain` total entries | 153 (64 `M`, 3 `D`, 86 `??`) |

This matches the P3 preflight report. The only writes in this package are the four new files under `docs/architecture/`. No historical decision record was edited.

---

## 2. Source documents inspected

| Document | Role in the project | Authority |
|---|---|---|
| `P0-product-decisions.md` (v4 + §0A amendment) | Decision register and implementation contract; contains the only explicit Product Owner approval record | **Highest for decision status** |
| `P1-T08-product-architecture-assessment.md` | Read-only product/architecture assessment; defines the P0→P6 execution sequence and P3 scope | Historical snapshot; subordinate to P0 |
| `P1-CLOSURE-REPORT.md` | Records what P1 actually delivered | Source of truth for P1 state |
| `P2-knowledge-hierarchy-plan.md` | P2 implementation plan; defines actual P2 slice | Source of truth for P2 intent |
| `P2-TOPIC-HIERARCHY.md`, `P2-T0*-REPORT.md` | P2 model, operations, closure evidence | Source of truth for P2 state |
| `DATA_MODEL.md` | Mixed document: historical "design only" blueprint + P1/P2 implementation amendments | Blueprint subordinate to code and amendments |
| `DEVELOPMENT_ROADMAP.md` | Independent capability-ordering plan, self-labelled "Proposed plan" | Planning input only; not phase-numbering authority |
| `ARCHITECTURE_AUDIT.md` | Historical technical audit with its own phase numbering | Historical |
| `ARCHITECTURAL_DECISIONS.md` | ADR-001…ADR-020 | ADR-016–020 are `PROPOSED`; ADR-019 restates D-15 |
| `SECURITY_DESIGN.md` | Security controls and P1 amendment | Security authority |
| `IMPLEMENTATION_PLAN.md` | P1 task plan; roadmap-axis Phase 3 task sketch | Historical plan |
| `packages/db/prisma/schema.prisma` | Actual database schema (35 migrations at P2 closure) | **Source of truth for implemented models** |

---

## 3. Reconciliation matrix

| Document | Phase definition | Features | Dependencies | Status |
|---|---|---|---|---|
| `P0-product-decisions.md` §0A / §2 | Uses phase labels only as **decision scope tags**: P1, P2/P3, P4, P5, P6. No standalone P3 feature list. | D-02a–c/e → P2/P3; D-11 → P3; D-15 → P3 semantics + P5 integration; D-02d deferred | P1 workspace; P2/P3 collaboration phase | `APPROVED` for D-02a–c/e and D-11 (final policy 2026-11-26); `PROPOSED`/`NEEDS PRODUCT OWNER APPROVAL` for D-15; `DEFERRED` for D-02d |
| `P1-T08` §11.5 | **Phase P3 — Collaborative Paper Workspace** (parallel with P4) | Personal/shared visibility, share/promote, notes/findings panels, contribution history, activity emission on every mutation, moderation narrowing | P1, P2, ADR-02, ADR-08 | `HISTORICAL` assessment; P0 governs; never approved as a phase plan |
| `P1-T08` §18.2 | P3 is a **minimum contract** for P5 | `Finding` semantics; Notes/Annotations emit Activity; Contribution attribution settled (D-15) | P1, P2 | `HISTORICAL`; `PROPOSED` as P5 dependency |
| `DEVELOPMENT_ROADMAP.md` Phase 3 | **Phase 3 — Worker and Document Intelligence** | `apps/worker`, Docling sidecar, queue, Document/Version/ExtractionJob/Chunk/Embedding, page-aware extraction | Phase 1, Phase 2 | `PROPOSED` plan; not the execution P3 |
| `DEVELOPMENT_ROADMAP.md` Phase 5 | Reading Reports, Findings, Discussions | ReadingReport, Finding, Citation, Discussion, editor, publish flow | Phase 4 RAG | `PROPOSED` plan |
| `DEVELOPMENT_ROADMAP.md` Phase 8 | **Collaboration Polish** | SSE live annotations, presence, `areaImage` → object storage, component grouping, E2E in CI | Phase 2 | `PROPOSED` plan; polish of already-shipped collaboration |
| `ARCHITECTURE_AUDIT.md` Phase 3 | **Phase 3 — RAG with verifiable citations** | pgvector, chunking, retrieval, citation chips | Phases 1–2 | `HISTORICAL` |
| `ARCHITECTURE_AUDIT.md` Phase 7 | **Phase 7 — Collaboration polish** | SSE, presence, areaImage storage, E2E | Phases 1–6 | `HISTORICAL` |
| `DATA_MODEL.md` main body | "Proposed schema extension (design only — no migrations applied)" | ReadingReport, Finding, FindingRelation, Discussion, ResearchArea, Project, Document/Chunk/Embedding, Citation, Task | Design-phase numbering | `HISTORICAL` blueprint except P1/P2 amendment sections |
| `DATA_MODEL.md` §9 migration table | Design-phase "Phase 3" | ReadingReport, Finding, FindingRelation, Citation, Discussion | — | `HISTORICAL`; conflicts with execution P3 |
| `P2-knowledge-hierarchy-plan.md` | **P2** = "first slice of the roadmap's Phase 2" | Topic hierarchy, TopicRelation, WorkspacePaperTopic, backfill, filtering, classification, UI | P1 closure | `IMPLEMENTED`; P2 complete |
| `P2-TOPIC-HIERARCHY.md` / `P2-T06-REPORT.md` | P2 complete; explicit "not the P5 knowledge graph" | Topic substrate only | P1 | `IMPLEMENTED`; closed 2026-11-26 |
| `P1-CLOSURE-REPORT.md` | P1 complete; next phase P2 | Workspace foundation, storage, audit, context | — | `IMPLEMENTED`; provider verification pending |
| `IMPLEMENTATION_PLAN.md` | P1 plan; roadmap-axis Phase 3 = worker tasks T3-1…T3-7 | Worker/docling/extraction | Roadmap Phases 1–2 | `HISTORICAL`; not execution P3 |
| `ARCHITECTURAL_DECISIONS.md` ADR-016–020 | v2 P5 vision ADRs | Typed graph, provenance, visualization, activity layer, Workspace AI | P5/P6 | `PROPOSED` |
| `SECURITY_DESIGN.md` | Security controls; "Phase 3" refers to job reliability on the roadmap axis | Audit, isolation, storage | — | `IMPLEMENTED` design; phase label ambiguous |

---

## 4. Contradiction register

Each entry records the exact conflict, its severity, and the resolution or the decision it requires. No contradiction is silently merged.

### C-01 — Two incompatible meanings of "P3" (HIGH)

- `DEVELOPMENT_ROADMAP.md:64` — "**Phase 3 — Worker and Document Intelligence**".
- `P1-T08-product-architecture-assessment.md:639` — "**Phase P3 — Collaborative Paper Workspace**".
- `P1-T08:598` — execution sequence `P0 → P1 → P2 → P3 ∥ P4 → P5 → P6`.

**Analysis.** These are two different planning axes. The roadmap orders *capabilities* and is explicitly a "Proposed plan" (line 3); it never claims to define the execution phase IDs used by P0/P1/P2 closure. The execution axis is P0 decisions → P1 workspace → P2 knowledge → P3 collaboration, and P1/P2 closure reports follow it.

**Resolution.** In the execution numbering, **P3 is the collaboration/contribution phase**, not Worker/Document Intelligence. Roadmap "Phase 3" is a capability-ordering label and does not authorize a different P3. Formal adoption of the P3 name is still required — see R-01.

### C-02 — Collaboration appears under roadmap Phase 8, not P3 (MEDIUM)

- `DEVELOPMENT_ROADMAP.md:150-161` — Phase 8 "Collaboration Polish": SSE, presence, `areaImage`, E2E.
- `P1-T08:641` — P3 objective: "real personal/shared contributions and contribution history."

**Analysis.** These are not the same capability. Roadmap Phase 8 is polish of collaboration that *already shipped* (annotations and comments exist). P3 is the missing **ownership, visibility, attribution and history foundation** that the shipped collaboration never had. The roadmap assumed collaboration was done; P1-T08 found it was only partially done.

**Resolution.** Both statements can be true: P3 delivers the foundation; roadmap Phase 8 remains future polish. P3 must not absorb SSE/presence/areaImage work.

### C-03 — "P3 Collaboration & Research Contributions" is not an official phase name (MEDIUM)

No document contains that exact phrase. The closest official texts are:

- "Phase P3 — Collaborative Paper Workspace" (`P1-T08:639`).
- "Research Activity & Contribution layer" (`P0` §0V.5; D-15; ADR-019).

**Resolution.** The label in the P3 brief is a synthesis of those two sources. **Status update (2026-11-26): R-01 ratified the official phase name "P3 — Collaboration & Research Contributions"; the capability roadmap remains a separate planning axis.**

### C-04 — D-11 status: APPROVED versus DEFERRED / NEEDS PRODUCT OWNER INPUT (HIGH)

Exact conflicting statements:

- `P0` §0A line 45: "**D-11** (attribution/content fate on member departure): retain author snapshot; do not cascade-delete contributions; reassign or archive personal content (P3 implementation)." It is listed under "Open-item recommended defaults explicitly accepted by the Product Owner."
- `P0` §2 line 288: "D-11 … `APPROVED` — recommended default accepted (2026-11-22) … P3 implementation".
- `P0` §15 line 919: "D-11 … `DEFERRED` (answer needed before P3)".
- `P0` §15 line 930: "D-11 … `NEEDS PRODUCT OWNER INPUT` … final policy needed before P3".
- `P0` §5 line 516: "Gap: orphaned PERSONAL content when an author is deleted (D-11 open). Resolve D-11 before P3."

**Resolution by the document's own precedence rule.** `P0` §0A states it is authoritative wherever §§0–19 still show `PROPOSED` / `NEEDS PRODUCT OWNER INPUT` for a decision it lists. D-11 is listed. Therefore **the D-11 principle is APPROVED**: retain author snapshot, do not cascade-delete contributions, and preserve personal content. The §15 rows are stale historical text and must not be read as current status.

**Final policy (2026-11-26).** The Product Owner resolved the reassign-vs-archive ambiguity: **retain and archive** personal content, **no transfer or reassignment**, revoke Workspace access, preserve historical attribution, and never cascade-delete contributions. The product-level contradiction is therefore resolved.

**Residual gap.** Technical/legal details remain unresolved: exact archival representation and retrieval, administrator visibility of archived personal content, legal erasure/data protection, anonymization, identity snapshot schema (R-06), and foreign-key/deletion strategy. See `P3-PRODUCT-DECISIONS.md` §3.0 and `P3-D11-FINAL-DECISION-REPORT.md`.

### C-05 — D-15 status: PROPOSED versus NEEDS PRODUCT OWNER INPUT (MEDIUM)

- `P0` §2 line 292: D-15 `PROPOSED`.
- `P0` §15.1 line 944: D-15 `NEEDS PRODUCT OWNER INPUT`.
- `ARCHITECTURAL_DECISIONS.md` ADR-019 and §"Unresolved decisions" item 9 restate it as open.

**Resolution.** Both statuses meant "not approved." The precise open question was narrower than the decision title: whether `Contribution` is a first-class entity or an attribution + Activity projection. **Status update (2026-11-26): the Product Owner approved the hybrid model and D-15.1 (no stored `Contribution` entity).** D-15.2–D-15.6 remain `NEEDS PRODUCT OWNER APPROVAL`. See `P3-PRODUCT-DECISIONS.md` §0, §2.

### C-06 — P3 "share/unshare endpoints" versus deferred unshare (HIGH)

- `P1-T08:645` lists "share/unshare endpoints" in P3 scope.
- `P0` §2 line 266 and §3.2 C-03 defer `WORKSPACE → PERSONAL` (unshare) and allow only one-way sharing.
- `P1-T08:854` already corrects itself: "unshare is `DEFERRED`."

**Resolution.** P3 may implement **one-way `PERSONAL → WORKSPACE` sharing only**. **Status update (2026-11-26): the Product Owner approved `KEEP DEFERRED` for unshare.** Unshare is out of scope; any P3 task that assumes it is prohibited.

### C-07 — Approved D-03a generic `KnowledgeNode` versus actual P2 `Topic` (HIGH)

- `P0` §0A line 37 and §2 line 279: D-03a "Generic self-referencing `KnowledgeNode`" is `APPROVED` as technical direction for P2.
- `P0` §0V.11 and `P1-T08` §18.4: "`KnowledgeNode` remains the P2 tree substrate only."
- `P2-knowledge-hierarchy-plan.md:47-53`: P2 deliberately uses "a standalone `Topic` table, not … a generic polymorphic node table"; "no universal `KnowledgeNode` store."
- `DATA_MODEL.md:24`: "`Topic` … is not a generic `KnowledgeNode`."
- `schema.prisma`: there is **no `KnowledgeNode` model**.

**Analysis.** The P2 implementation consciously deviated from the approved technical direction. P2's rationale is sound (typed canonical entity, no polymorphic `refId`, no duplicate `Paper`), and it is consistent with D-12's later rejection of a universal node store. But the deviation was never explicitly ratified against D-03a.

**Resolution.** Actual P2 is the source of truth: **no `KnowledgeNode` exists and P3 must not introduce one.** **Status update (2026-11-26): R-05 ratified** — `Topic` is authoritative, `KnowledgeNode` is not reintroduced, and no parallel hierarchy is created.

### C-08 — P1-T08 P2 scope versus actual P2 scope (HIGH)

- `P1-T08` §11.4 promised P2 = `KnowledgeNode` tree + human `Note`/`ResearchFinding` + visibility columns.
- Actual P2 = `Topic`, `TopicRelation`, `WorkspacePaperTopic`, backfill/filtering/classification/UI; **no `KnowledgeNode`, `Note`, `Finding`, or visibility columns**.

**Resolution.** P3 dependencies are computed from the actual schema, not from `P1-T08` §11.4. `Note` and `Finding` are not inherited P2 assets; they are new, approval-gated P3 proposals. Visibility columns are likewise still pending.

### C-09 — Roadmap Phase 2 (`Project`/`ResearchArea`) versus actual P2 (`Topic`) (HIGH)

- `DEVELOPMENT_ROADMAP.md:52-55` — Phase 2 adds `Project`, `ResearchArea`, `PaperResearchArea`, `WorkspacePaper.projectId`.
- `DATA_MODEL.md` §3.2/§3.5/§3.6 designs `Project`, `ResearchArea`, `PaperResearchArea`.
- Actual schema has none of them; P2 implemented `Topic`/`WorkspacePaperTopic`.

**Resolution.** P3 must not assume `Project`, `ResearchArea`, or `WorkspacePaper.projectId`. Topic is the only implemented hierarchy/classification substrate. Introducing `Project` in P3 would be unauthorized scope.

### C-10 — `DATA_MODEL.md` "no migrations applied" versus implementation amendments (LOW)

The header says "Proposed schema extension (design only — no migrations applied)", but the same file contains P1 and P2 implementation amendments and refers to 35 applied migrations.

**Resolution.** Documentation hygiene, not a product conflict. Amendments govern actual state; the main body is historical design. P3 will add a P3 amendment rather than rewrite the historical body.

### C-11 — `DATA_MODEL.md` design-phase numbering versus execution numbering (MEDIUM)

`DATA_MODEL.md:920` calls "Phase 3" the ReadingReport/Finding/FindingRelation/Citation/Discussion migration. Execution P3 is collaboration. `DATA_MODEL.md` is using its own design-slice numbering.

**Resolution.** Do not use `DATA_MODEL.md` §9 phase numbers as execution phase IDs. Treat them as design slices.

### C-12 — P1-T08 §18.2 P3 contract references non-existent `Note` (MEDIUM)

- `P1-T08:876` — P3 contract: "`Finding` semantics (author, evidence, visibility); Notes/Annotations contributions emit Activity; Contribution attribution approach settled (D-15)."
- No `Note` or `Finding` model exists.

**Resolution.** D-15 may still be settled without `Note`/`Finding` by defining contribution semantics over existing artifacts. Whether P3 *builds* `Note`/`Finding` is a separate scope decision — D-15.2 / G01 / G02 (D-15 hybrid itself is approved).

### C-13 — Visibility implementation promised in P2, delivered nowhere (MEDIUM)

`P0` §3.2 and §9 say visibility columns are "P2/P3"; `P1-T08` §11.4 put them in P2 migrations. P2 did not add them.

**Resolution.** This is a schedule slip, not a contradiction. P3 inherits the work. The approved semantics (D-02a–c/e) are unchanged.

### C-14 — Findings/Notes placement: roadmap Phase 5 versus P1-T08 P3 (MEDIUM)

Roadmap puts Reports/Findings/Discussions at Phase 5; P1-T08 puts notes/findings panels in P3.

**Resolution.** Because the roadmap is not the execution authority, P3 may include them only with explicit Product Owner scope approval. The recommended core P3 excludes them; they are gated extensions.

### C-15 — Audit Phase 3 (RAG) versus roadmap Phase 3 (Worker) (LOW)

`ARCHITECTURE_AUDIT.md:327` calls Phase 3 "RAG with verifiable citations"; the roadmap calls Phase 3 "Worker and Document Intelligence" and Phase 4 RAG. Both are historical/planning axes.

**Resolution.** No action; recorded to prevent future mis-citation.

### C-16 — Approved D-08 actor-snapshot rule versus actual `Activity` schema (HIGH)

- `P0` §3.4 line 470 (D-08, `APPROVED`): "Deleted user: Actor retained as an immutable snapshot (id + name at event time); no FK cascade that erases history."
- Actual `Activity` (`schema.prisma:758-770`): `actorId String` non-null, `actor User @relation(..., onDelete: Cascade)`, **no actor snapshot columns**.
- `AuditEvent` already has `actorId String?` and `actorName String` (compliant).

**Analysis.** `Activity` currently erases feed history when a user is deleted, contradicting approved D-08 and approved D-11 ("do not cascade-delete contributions"). This is an implementation gap that P3 attribution work must close.

**Resolution.** P3 must extend `Activity` with an immutable actor snapshot and non-cascading actor reference (or equivalent), without rewriting historical rows. See `P3-DOMAIN-MODEL.md` §4 and `P3-ROADMAP.md` P3-T08.

### C-17 — Approved D-11 versus author cascades on `Annotation`/`Comment` (HIGH)

- `P0` §0A line 45 (D-11 `APPROVED`): retain author snapshot; do not cascade-delete contributions.
- Actual `Annotation.author` and `Comment.author` are `onDelete: Cascade` (`schema.prisma:636,680`).

**Resolution.** P3 must convert authored-content deletion behavior to retention (snapshot + `SetNull` or equivalent). The **D-11 product policy is approved (retain, archive, no cascade)**, but the snapshot schema/FK mechanism remains `NEEDS PRODUCT OWNER APPROVAL` under R-06.

### C-18 — P1-T08 calls `Contribution` "attribution + Activity", while P0 lists Contribution among distinct concepts (LOW)

`P1-T08:702`, `P0` §0V.5, and ADR-019 all describe `Contribution` as attribution + Activity projection. No document actually approves a Contribution table. The only real ambiguity is whether one should exist.

**Resolution.** Treated as the D-15 entity-shape question (answered by the approved hybrid model on 2026-11-26), not as a contradiction. The remaining artifact-type question is D-15.2.

---

## 5. Phase-numbering resolution

### 5.1 Precedence order

The project's own conventions yield this order:

1. **`P0-product-decisions.md` §0A** — explicit Product Owner approval record; self-declared authoritative over §§0–19 for status.
2. **`P0-product-decisions.md` §2 decision register** — current decision status.
3. **Actual implementation + P1/P2 closure reports** — source of truth for what exists.
4. **`P1-T08` §11** — defines the execution sequence P0→P6; historical and subordinate to P0.
5. **`DEVELOPMENT_ROADMAP.md`** — "Proposed plan"; capability ordering only.
6. **`ARCHITECTURE_AUDIT.md`** — historical snapshot.
7. **`DATA_MODEL.md` main body** — design blueprint, explicitly not migrated.

### 5.2 Answer to the four phase questions

1. **Why does roadmap Phase 3 refer to Worker and Document Intelligence?** Because the roadmap is a capability-ordering document with its own numbering, not the P0→P6 execution stream. It was written before/independently of the P0 decision sequence and assumed collaboration already existed.
2. **Why does collaboration appear under roadmap Phase 8?** Because roadmap Phase 8 is *polish* of the already-shipped annotation/comment collaboration, not the missing ownership/attribution foundation. It is a different capability from execution P3.
3. **Why does P1-T08 describe P3 as Collaborative Paper Workspace?** Because P1-T08 §11 defines the execution sequence and identified the real gap: personal/shared ownership, contribution history, and attribution on top of shipped collaboration.
4. **Is "P3 Collaboration & Research Contributions" official or historical?** It is a **synthesized working name**, not a verbatim official phase name. It combines P1-T08's "Phase P3 — Collaborative Paper Workspace" with P0/D-15's "Research Activity & Contribution layer." Its *scope* is authoritative (approved decision scope tags); its *name* needs ratification (R-01).

### 5.3 Declared P3 identity for this package

> **P3 (execution phase) = Collaboration & Research Contributions**, covering the P1-T08 §11.5 scope, implemented against the actual P2 `Topic` substrate, governed by P0 §0A/§2.

This was the determination of this package. **Ratified by the Product Owner on 2026-11-26 (R-01).**

---

## 6. Historical P2 assumptions versus actual P2 implementation

| Capability | Historical assumption (P1-T08 / roadmap / DATA_MODEL) | Actual implementation (verified in `schema.prisma`) | Consequence for P3 |
|---|---|---|---|
| Tree substrate | `KnowledgeNode` with `kind`, `parentId`, `ownerId`, `visibility` (D-03a; P1-T08 §11.4) | **`Topic`** only: `workspaceId`, `parentId`, `name`, `slug`, `sortOrder`, `depth`, `archivedAt`, `archiveBatchId`, `createdById` | Use `Topic`. Do not introduce `KnowledgeNode`. |
| Hierarchy edges | `KnowledgeNode.parentId` | `Topic.parentId` composite self-FK, cycle-safe under advisory lock | Reuse for topic filtering; no second tree. |
| Semantic edges | `KnowledgeRelation` (P5) | `TopicRelation` with `RELATED_TO` / `PREREQUISITE_OF` only | P3 may read but must not overload; no `KnowledgeRelation` in P3. |
| Classification | `Project`, `ResearchArea`, `PaperResearchArea`; `WorkspacePaper.projectId` | **`WorkspacePaperTopic`** + `WorkspacePaper.tags` legacy projection | Use `WorkspacePaperTopic`; no `Project`/`ResearchArea`. |
| Topic tags | Flat strings only | Canonical `Topic` plus dual-written legacy `WorkspacePaper.tags` | Canonical topics are the source of truth; arrays are compatibility only. |
| Notes | New `Note` entity in P2 | **Absent** | New P3 entity only with approval (G01). |
| Findings | New `Finding`/`FindingRelation` in P2/P5 | **Absent** | New P3 entity only with approval (G02); relations remain P5. |
| Discussions | New `Discussion` entity | **Absent**; paper/annotation `Comment` threads exist | P3 uses comments; no `Discussion` entity. |
| Visibility | `visibility`/`ownerId`/`sharedAt` on contributions added in P2 | **Absent** on `Annotation`/`Comment` | P3 must add the physical model. |
| Contribution history | `Activity` emitted for every mutation | `Activity` exists but contributions do **not** emit; enum lacks contribution types | P3 must add types + emission. |
| Attribution retention | Snapshot author on deletion (D-08/D-11) | Annotation/Comment cascade on author delete; Activity cascades; no snapshots | P3 must add snapshots and non-cascading attribution. |
| Audit | `AuditEvent` append-only with snapshots | Implemented, `CONTENT_SHARED` enum value exists but is unused | Reuse for share events; no new audit table. |
| Projects | `Project`, `WorkspacePaper.projectId` | **Absent** | Out of P3 scope. |
| Documents / RAG | `Document`, `Chunk`, `Embedding`, citations | **Absent** | Out of P3 scope (roadmap-axis Phase 3/4). |
| Human tasks | `ResearchTask` domain | **Absent** | Out of P3 scope (P4). |

### 6.1 What this means

- P3 is not "finish P2's KnowledgeNode work"; that work does not exist and is not planned.
- P3's hierarchy/classification dependency is the **implemented Topic substrate**, nothing else.
- The absence of `Note`/`Finding` means P3 cannot assume them; they are either in scope by explicit approval or out of scope.
- The approved D-02 and D-11 contracts are **not yet implemented**; P3 is where they land.

---

## 7. P3 dependency selection

### 7.1 Adopt as P3 dependencies

| Component | Why | Constraint |
|---|---|---|
| `getWorkspaceContext()` / `resolveApiWorkspace()` | Only authorized tenancy resolver (D-09) | Never accept a client-supplied workspace id; non-members 404 |
| `WorkspacePaper` composite anchor | Proves paper/workspace membership at DB level | All contribution queries anchor here |
| `Annotation` | Core contribution artifact | Extend, do not replace |
| `Comment` | Discussion artifact; inherits thread visibility | No independent visibility column |
| `Topic` + `WorkspacePaperTopic` | Canonical classification for topic-scoped contribution rollups | Read-only integration; no direct topic-contribution table without approval |
| `TopicRelation` | Available semantic context | Do **not** overload for contribution relations; P5 owns graph relations |
| `Activity` | Contribution event projection | Must be extended with contribution types + actor snapshot |
| `AuditEvent` | Security-sensitive sharing/visibility events | Append-only; reuse `CONTENT_SHARED` |
| `WorkspaceMembership` + `permissions.ts` | Roles and membership lifecycle | Narrow moderation predicates for PERSONAL |
| `WorkspacePaper.tags` | Legacy compatibility projection | Read-only fallback; never source of truth |

### 7.2 Explicitly do **not** introduce in P3

| Component | Reason |
|---|---|
| `KnowledgeNode` | Never implemented; D-12 rejects universal node store; D-03a deviation needs ratification (R-05) |
| `Project` / `ResearchArea` / `PaperResearchArea` | Not implemented; roadmap-axis only; unauthorized P3 scope |
| `Discussion` | Not implemented; `Comment` threads cover the need |
| `FindingRelation` / `KnowledgeRelation` | P5 graph scope; D-12/D-13 `PROPOSED` |
| `Contribution` table | Recommended against by D-15 analysis; needs PO approval if pursued |
| `Citation` / `ReadingReport` / `Document` / `Embedding` | Roadmap-axis Phase 3/4/5; no P3 dependency |
| `ResearchTask` | P4 scope |
| Visibility fields on files, chat, reading state, tasks | D-02e: structural ownership, not per-item visibility |

---

## 8. Reconciliation decisions — status after 2026-11-26

| ID | Decision | Owner | Status | Blocks |
|---|---|---|---|---|
| R-01 | Ratify "P3 — Collaboration & Research Contributions" as the execution phase name and scope | Product Owner | `APPROVED` (2026-11-26) | — |
| R-02 | D-11 departed-member content lifecycle | Product Owner (+ legal review) | `PRODUCT POLICY APPROVED` (2026-11-26): retain + archive, no reassignment. Technical/legal details remain `NEEDS PRODUCT OWNER APPROVAL` / legal review | P3-T09 |
| R-03 | D-15 contribution semantics | Product Owner | `APPROVED (hybrid model, 2026-11-26)`; D-15.2–D-15.6 remain `NEEDS PRODUCT OWNER APPROVAL` | P3-T06 for the open details |
| R-04 | D-02d unshare horizon | Product Owner | `APPROVED: KEEP DEFERRED` (2026-11-26) | G04 (must not be implemented) |
| R-05 | Ratify that `Topic` supersedes D-03a's generic `KnowledgeNode`; no `KnowledgeNode` in P3 | Product Owner + architecture | `APPROVED` (2026-11-26) | — |
| R-06 | Identity snapshot implementation policy under D-08/D-11 | Product Owner + engineering | `ANALYSIS COMPLETE — NEEDS PRODUCT OWNER APPROVAL` | P3-T08 |

R-01, R-04 and R-05 are resolved. R-02 is resolved at the product-policy level but its technical/legal details, R-06, and D-15.2–D-15.6 remain open and are the reasons P3 is not fully implementation-ready. See `P3-D11-FINAL-DECISION-REPORT.md`.

---

## 9. Traceability

| Claim | Source |
|---|---|
| P3 = Collaborative Paper Workspace | `P1-T08-product-architecture-assessment.md` §11.5, lines 639–650 |
| Execution sequence P0→P6 | `P1-T08` §11.1, line 598 |
| Roadmap Phase 3 = Worker | `DEVELOPMENT_ROADMAP.md` lines 64–75 |
| Roadmap Phase 8 = Collaboration Polish | `DEVELOPMENT_ROADMAP.md` lines 150–161 |
| D-02/D-11/D-15 scope tags | `P0-product-decisions.md` §2, lines 262–296 |
| D-11 approval | `P0` §0A, line 45 |
| D-11 deferred text | `P0` §15, lines 919, 930 |
| D-15 proposed/needs input | `P0` §2 line 292; §15.1 line 944 |
| D-02d deferred | `P0` §2 line 266; §3.2 C-03; §15 line 914 |
| D-03a approved / P2 deviation | `P0` §2 line 279; `P2-knowledge-hierarchy-plan.md` lines 47–53; `DATA_MODEL.md` line 24 |
| Actual P2 models | `packages/db/prisma/schema.prisma` models `Topic`, `TopicRelation`, `WorkspacePaperTopic` |
| No KnowledgeNode/Note/Finding | `schema.prisma` model inventory (lines 119–880) |
| Activity cascade gap | `schema.prisma` lines 758–770 |
| Annotation/Comment cascade gap | `schema.prisma` lines 636, 680 |
| AuditEvent snapshots | `schema.prisma` lines 812–824 |
| P2 closure | `P2-T06-REPORT.md`; `P2-TOPIC-HIERARCHY.md` |
| D-15 ADR | `ARCHITECTURAL_DECISIONS.md` ADR-019, lines 155–158 |

---

**Verdict of this document:** the *scope* of P3 is determinable and consistent once the two planning axes are separated; the *name* and several data-model/authorization details remain unapproved. P3 is therefore ready for Product Owner review, not for implementation.
