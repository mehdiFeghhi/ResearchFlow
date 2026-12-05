# Research Library — Product and Architecture Assessment

**Status:** Architecture and product-design assessment only. No runtime, schema, migration, API, UI, worker, Qdrant, or Agent implementation is authorized by this document.
**Date:** 2026-11-30
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Scope:** Introduce and assess the Research Library as an independent, Workspace-scoped product capability; audit the current implementation; propose a target model and phased plan. T3-2 and later extraction/chunk/embedding tasks are not implemented here.

> **L0 decision gate (approved 2026-11-30):** The product decisions required before L1 are recorded in `RESEARCH_LIBRARY_L0_DECISION_GATE.md` §12. The gate approved: L1 is paper-backed only; `LibraryResourceTopic` is deferred to L2 and L1 reuses `WorkspacePaperTopic`; `TASK_PARTICIPANTS` moves to L1b with Creator ∪ Active Assignees ∪ Task Manager; saved-paper access composition is a hard L1a prerequisite. The open decisions in §12 are updated to reflect those approvals; no approval extends beyond the gate record.

> **L1a-04 implementation note (2026-12-01):** The authoritative resolver is now composed into the inventoried user-facing Paper/Annotation/Topic/Project/Retrieval/Activity/Task/File surfaces. See `RESEARCH_LIBRARY_L1A_04_IMPLEMENTATION_REPORT.md`. WORKSPACE-only release is recommended; at that time PRIVATE remained gated because queued embedding work and deferred/cron PDF snapshot work did not yet re-authorize after a later scope change (both were subsequently remediated in L1a-09). TASK_PARTICIPANTS remains unavailable.

> **L1a-05 implementation note (2026-12-01):** The first Workspace Library UI is implemented. `/library` lists `LibraryResource` rows through an authorized, paginated catalog service (title/author search; category, Library-state, source, topic, project, label, saver, time and reading-state filters), and `/library/[resourceId]` authorizes the resource and redirects to the existing `/papers/[paperId]` workspace. The surface composes the L1a-03 predicate plus an L1a-05 WORKSPACE-only release gate; PRIVATE and TASK_PARTICIPANTS remain unavailable. No schema, migration, second reader/document pipeline, ownership/scope mutation or Task Manager work was added. See `RESEARCH_LIBRARY_L1A_05_IMPLEMENTATION_REPORT.md`.
>
> **L1a-05 browser verification (2026-12-01):** Browser-level acceptance was actually executed in Chromium 155 (Playwright 1.61.0) at 390/640/768/1024/1280px against a disposable PostgreSQL database: **21/21 tests passed**. Navigation, refresh, back-navigation, listing/search/category/state/pagination/empty/loading/error states, detail hand-off, PRIVATE/TASK/cross-Workspace denial, no metadata leakage, single reader and no Task/Project association all passed. **L1a-05 is VERIFIED for WORKSPACE-only release.** Recorded non-blocking follow-ups: a pre-existing global header overflow at 640/768, soft-404 status on streamed denial pages, and an unnormalized NUL search input. The two L1a-04 background authorization gaps were subsequently remediated in L1a-09; PRIVATE remains gated pending a separate activation decision, and TASK_PARTICIPANTS remains unavailable.

> **L1a-06 implementation note (2026-12-01):** Workspace ownership, catalog-description editing, ownership transfer, and access-scope transition validation are implemented for `WORKSPACE` resources. Mutations re-run the L1a-03 resolver, validate the target owner as an ACTIVE same-Workspace member, use a version-guarded transaction, and write an append-only `AuditEvent` in the same transaction. The Library UI exposes a management page only where the resolver permits management; plain members see a read-only view. `PRIVATE` target activation and all `PRIVATE`/`TASK_PARTICIPANTS` management remain explicitly rejected; at that time the two L1a-04 background re-authorization gaps were unresolved (they were subsequently remediated in L1a-09). No admin override of `PRIVATE` ownership exists, and no automatic scope transition was added. See `RESEARCH_LIBRARY_L1A_06_IMPLEMENTATION_REPORT.md`.

> **L1a-07 implementation note (2026-12-01):** Reversible archive/restore is implemented for `WORKSPACE` resources. Archive sets `LibraryResource.state = ARCHIVED` plus `archivedAt` and synchronizes `WorkspacePaper.state = archived` in one transaction; restore reverses both. Archive/restore are owner or `OWNER`/`ADMIN` actions per L1a-03/L0-02B, are idempotent, use a version guard, and emit `LIBRARY_RESOURCE_ARCHIVED`/`LIBRARY_RESOURCE_RESTORED` audit rows. Archived resources stay readable through the existing read-only paper preview, remain on the archived shelf, and the generic save path now refuses to revive them. No hard delete, reference change, annotation/file/document deletion or scope change was added. The L1a-06 L0-02C deviation was reviewed and does not affect archive/restore. See `RESEARCH_LIBRARY_L1A_07_IMPLEMENTATION_REPORT.md`.

> **L1a-08 implementation note (2026-12-01):** Typed many-to-many Task and Project references are implemented on the existing `LibraryResourceTask`/`LibraryResourceProject` tables. The service re-resolves the resource, independently authorizes the Task (creator, active assignee, or `OWNER`/`ADMIN`) or Project (any active member), rejects archived resources/Tasks/Projects and archived Workspaces, and writes the reference mutation and its audit event in one transaction. References are append-only with soft removal; duplicate active pairs are idempotent; re-adding creates a new interval. Resource management shows authorized references and add/remove controls, while the Task and Projects pages show access-filtered referenced Library resources. References never grant access and do not change scope, ownership or content. PRIVATE/TASK_PARTICIPANTS remain unavailable. See `RESEARCH_LIBRARY_L1A_08_IMPLEMENTATION_REPORT.md`.

> **L1a-09 security acceptance (2026-12-01):** Independent adversarial testing found and remediated two background-authorization defects: the deferred snapshot/analysis guard did not re-check the requesting member or current Library scope (and the visible-paper snapshot callback had no execution-time guard), and the worker validator did not re-check the catalog scope/state after a narrowing. Both now fail closed for membership revocation, scope narrowing, archived resources and archived Workspaces; enqueueing an embedding task for an archived resource is also rejected. L1a-05–L1a-08 regressions and the L1a-09 security suites pass. **WORKSPACE-only release is PASS; PRIVATE and TASK_PARTICIPANTS remain BLOCKED.** See `RESEARCH_LIBRARY_L1A_09_SECURITY_ACCEPTANCE.md`.

> **L1a-10 / L1a-11 closure audit (2026-12-02):** No standalone L1a-10 report existed in the working tree. The L1a-11 audit independently executed the required production-like migration/backfill/rollback validation on a disposable synthetic 5,000-WorkspacePaper snapshot and recorded it in `RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md`. The full closure audit, test results, debt register and L1b readiness assessment are in `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md`. **L1a is PASS for the WORKSPACE-only release.** L1a-11R confirmed the exact L0-02C conflict; L1a-11R.1 corrected the resolver to match the approved rule (owner-only for owned resources; `OWNER`/`ADMIN` for unowned `WORKSPACE`) and reran the authorization/security suites. The L1a-10 validation was accepted as POST-HOC VALIDATION with its actual execution dates and synthetic limitation preserved. No Critical/High finding remains. PRIVATE and TASK_PARTICIPANTS remain unavailable; L1b has not started.

> **Pre-approval design text:** Sections 3–11 preserve the assessment’s pre-approval analysis. Where they say **DECISION REQUIRED** or **UNDECIDED**, the L0 gate approval record (2026-11-30) is authoritative for the decisions it lists. This note does not approve deferred items (cover assets, Qdrant, Agent tools, memory promotion, hard delete/purge).

> **Status discipline.** This document distinguishes:
>
> - **APPROVED** — explicit product/architecture decision already recorded elsewhere.
> - **IMPLEMENTED** — verified current behavior in the repository.
> - **PROPOSED** — a technical/product design recommendation that is not approved and not implemented.
> - **DECISION REQUIRED** — cannot be finalized without a Product Owner or engineering/ops decision.
> - **DEFERRED** — deliberately postponed.
>
> No proposal below silently becomes an approved decision.

---

## 1. Executive summary

The current “Library” is a **paper-centric reading library**, not yet a general Research Library. It is built around the global `Paper` identity, the Workspace-scoped `WorkspacePaper` join row, private `PaperFile` bytes, a flat `PaperFileExtract` text cache, annotations/comments, topics, labels, projects, and a partial retrieval substrate. It does not have a `LibraryResource` entity, a resource category, resource-level access scopes, non-paper resources, task/project references to library resources, first-page cover generation, or Agent integration.

The approved direction can be satisfied **without a second document-storage or extraction architecture**, but not by using the existing document layer unchanged:

- **Paper-backed resources** can reuse `Paper` + `WorkspacePaper` + `Document` + `DocumentVersion` + `PaperFile` immediately.
- **Non-paper resources** (books, reports, datasets, documentation) need the existing document anchor generalized from “a Paper’s document” to “a LibraryResource’s document.” That is an additive evolution of `Document`, `DocumentVersion`, `PaperFile`, and `PaperFileExtract`, not a parallel pipeline.

The recommended sequence is:

1. The remaining product decisions were approved on 2026-11-30 (see `RESEARCH_LIBRARY_L0_DECISION_GATE.md` §12), including `TASK_PARTICIPANTS`, category taxonomy, lifecycle, reference cardinality, and non-PDF support.
2. Implement the **Library catalog/access/reference layer** first, with paper-backed resources reusing the existing document infrastructure.
3. Generalize the document anchor only after the Phase 3 extraction/version substrate is stable, so the Library does not fork it.
4. Add Agent search/retrieval after the Phase 3 hierarchy and Phase 4 citation/retrieval work exists.

**Recommendation relative to Phase 3:** Library product decisions and the paper-backed catalog layer can begin **now, in parallel with T3-2**, because they do not require extraction. Non-paper document support must **not** start before T3-2/T3-3 freeze the canonical extraction/version model. Agent Library tools should follow T3-7/T3-8 and Phase 3H, not precede them.

---

## 2. Approved constraints carried into this assessment

These are not reopened here:

| Constraint | Status | Consequence |
|---|---|---|
| `WORKSPACE`, `PRIVATE`, `TASK_PARTICIPANTS` access scopes | **APPROVED** | Library resources must carry a resource-level access scope. |
| No system-wide or globally public Library visibility | **APPROVED** | Every read path is Workspace-membership-bound; no public Library route or public object URL. |
| `TASK_PARTICIPANTS` exact semantics | **APPROVED (`LIB-L0-03C`, modified 2026-11-30)** | Creator ∪ Current Active Assignees ∪ Task Manager; union across active referenced Tasks; request-time revocation; L1b only. |
| Every resource has a category | **APPROVED** | Category is required and is not the same as Topic. |
| Category classifies resource type; Topic classifies research subject | **APPROVED** | Do not overload `Topic`, `Label`, `Paper.source`, or `ResearchPreferences.arxivCategories` as the category. |
| `Paper` remains the global bibliographic identity | **APPROVED (`D-06a`, `D-22`)** | Do not create a second global paper identity or share private representations through `Paper`. |
| Document representations and private content are Workspace-owned | **APPROVED (`D-06c`, `D-22`)** | `Document`, `DocumentVersion`, extraction output, chunks, embeddings, and citations stay Workspace-scoped. |
| No cross-Workspace access/reuse of private document representations | **APPROVED (`D-22`)** | No shared extraction, chunk, vector, or citation rows across Workspaces. |
| PostgreSQL is canonical; Qdrant is derived/rebuildable | **APPROVED (`D-10b`, `D-37`, `D-38` open)** | Library metadata, hierarchy, and provenance live in PostgreSQL. Qdrant cannot be the only copy. |
| No second document-storage/extraction architecture | **REQUIREMENT** | Reuse/evolve the existing document pipeline; do not add a parallel `LibraryDocument` pipeline. |
| Resource independent of Task/Project | **REQUIREMENT** | Task/Project links are optional associations, never ownership or duplication. |
| Research memory is Workspace-scoped | **APPROVED (`D-43`)** | Library content must not silently become global personal memory. |
| Agent authorization is server-side | **APPROVED direction (`D-47` open)** | Library tools enforce access before metadata or content leaves the data layer. |

---

## 3. Current-state implementation audit

### 3.1 Product surfaces and navigation

- `/library` is a single Server Component page: `apps/web/app/(dashboard)/library/page.tsx`.
- The top navigation already exposes Library as a first-class destination (`apps/web/components/app-shell.tsx`), alongside Today, Conferences, Researchers, Projects, Topics, Contributions, Reports, Tasks, Settings.
- The Library page is paper-only. It queries `WorkspacePaper` rows and renders title, authors, date, source, PDF badge, labels, topics, project, reading state, and who saved it.
- There is no resource-detail route distinct from `/papers/[paperId]`; there is no `/library/[resourceId]`.
- There is no first-page cover image. Rows are text-first.
- There is no resource-category filter, access-scope filter, owner filter, or resource-type view.
- There is no pagination or cursor; the page fetches all matching rows and filters several dimensions in JavaScript. The page itself documents this scale limitation.
- Search is title/author substring matching in JavaScript (`LibrarySearch` writes `?q=`); it does not search extracted content.

### 3.2 Existing data model

Current relevant models in `packages/db/prisma/schema.prisma`:

| Model | Current meaning | Library relevance |
|---|---|---|
| `Paper` | Global bibliographic identity: title, authors, abstract, DOI, arXiv id, source, URLs, timestamps. | Reusable for paper-backed resources only. It has no category, access scope, owner, or resource lifecycle. |
| `WorkspacePaper` | Workspace membership of a `Paper`; `state` (`visible`/`archived`), `projectId`, `tags`, `importedById`, `blobUrl`. | Current library anchor. It has no access scope, category, resource type, or task references. |
| `PaperFile` | Workspace-owned private bytes; `ownerWorkspaceId`, `paperId`, object key, hash, status. | Reusable byte record for paper-backed resources; paper-specific and currently requires `paperId`. |
| `PaperFileExtract` | Flat extracted text cache keyed by `(ownerWorkspaceId, paperId)`, capped at 100k chars. | Current retrieval substrate; not page-aware and not resource-generic. |
| `PaperAnalysis` | Workspace-scoped AI summary fields. | Paper-specific summary, not a general resource description. |
| `Document` | T3-1 Workspace-owned document representation, 1:1 with `WorkspacePaper`; composite FK to `(workspaceId, paperId)`. | Correct tenancy, but paper-bound. Cannot represent a non-paper resource today. |
| `DocumentVersion` | Immutable byte revision, T3-1 plus follow-up Paper identity enforcement; references `PaperFile`. | Correct for paper documents; paper-bound. |
| `Topic` / `WorkspacePaperTopic` | Workspace-scoped canonical research subject hierarchy and paper links. | Reusable for research subject; not a resource-type category. |
| `Label` / `WorkspacePaperLabel` | Workspace-scoped optional labels for papers/annotations. | Optional freeform vocabulary; not a required category. |
| `Project` / `WorkspacePaper.projectId` | Flat Workspace project; a paper is filed in at most one project. | Existing paper filing, not a general resource reference. |
| `ResearchTask` | Workspace-scoped human task; no general resource reference. | A Task can reference resources only through new association rows. |
| `TaskDeliverable` | Typed output anchor: `PAPER`, `ANNOTATION`, `TOPIC`, `TEXT`. | A deliverable is an output, not a task working-context reference. |
| `ReadingReport`, `ResearchFinding`, `Discussion` | Workspace research outputs and discussions. | May reference a paper today; generalizing them to resources is future work. |
| `Annotation`, `Comment`, `ReadingStateRecord` | Paper-anchored collaboration records with composite Workspace FKs. | Existing paper reading collaboration; no resource-generic equivalent yet. |

Important current-state facts:

- **No `LibraryResource` model exists.**
- **No `LibraryCategory` model or category enum exists.**
- **No resource access-scope field exists.** `Visibility` is `PERSONAL`/`WORKSPACE` for annotations/reports/findings; it is not a Library access model and has no `TASK_PARTICIPANTS`.
- **No `LibraryResourceTask` or `LibraryResourceProject` reference exists.**
- **No `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `DocumentElement`, `DocumentElementRelation`, `ChunkSet`, `DocumentChunk`, or persisted `Embedding` exists.** T3-1 created only `Document`, `DocumentVersion`, and the version status enum.
- **No Qdrant integration exists.**
- **No Agent Runtime exists.** `AGENT_RUNTIME_ARCHITECTURE.md` is architecture direction only.

### 3.3 Upload, storage, and document path

Current upload path:

- `apps/web/app/api/papers/route.ts` accepts multipart PDF or JSON `{ url }`.
- It validates the upload, optionally extracts metadata with the Workspace LLM, deduplicates by DOI/arXiv/normalized title via `apps/web/lib/library-dedup.ts`, creates a global `Paper` plus a `WorkspacePaper`, and stores private bytes.
- `apps/web/lib/private-storage.ts` stores bytes under Workspace-scoped private paths (`workspaces/{workspaceId}/papers/{paperId}/...` for S3; workspace-prefixed private Blob pathname otherwise). It verifies privacy/integrity before accepting the write.
- `PaperFile` is the S3 record; the Blob backend stores the opaque reference on `WorkspacePaper.blobUrl`.
- `apps/web/lib/paper-text.ts` reads the Workspace-scoped `PaperFileExtract` cache, then Workspace-owned bytes, then arXiv as a public fallback, and caches flat text.
- `apps/web/lib/pdf-snapshot.ts` pins a private PDF snapshot on save/open.
- The upload path **does not create `Document` or `DocumentVersion` rows today.** T3-1 is schema-only. There is no extraction worker.
- Only PDF is accepted. There is no generic file-type import for books, datasets, or documentation.

This path is reusable for paper-backed resources and is the only private byte path. A Library implementation must extend it, not duplicate it.

### 3.4 Access-control implementation

- Workspace context is resolved server-side by `apps/web/lib/workspace-context.ts` and `apps/web/lib/api-workspace.ts`; route Workspace id is authoritative, session default is only a hint, membership is re-read, archived Workspaces are read-only.
- `apps/web/lib/paper-access.ts` centralizes paper access: saved `WorkspacePaper`, daily-digest paper, or shared conference/researcher catalog paper. Unsaved catalog/digest papers are previewable but not editable.
- Private bytes are read only after access checks and an owner-Workspace filter (`readWorkspacePdf`).
- Annotations/comments/reports/findings use `PERSONAL`/`WORKSPACE` visibility with author-only personal access; OWNER/ADMIN do not automatically see personal content.
- Library rows themselves are structural Workspace data: all active members can list visible `WorkspacePaper` rows; the personal “Only mine” view is a lens, not a permission.
- **There is no Library resource access resolver.** `canAccessPaper` is not sufficient for Library access because it accepts digest/shared catalog papers and has no `PRIVATE` or `TASK_PARTICIPANTS` notion.

### 3.5 PDF preview and reader

- Saved papers use `PdfAnnotator` (a fork/patch of `react-pdf-highlighter`) inside `PaperWorkspace`; it renders the full PDF, supports annotations, comments, outline, page navigation, and deep links.
- Unsaved preview uses `PdfReader` (pdf.js `PDFViewer`) and `PaperPreview`; it is read-only and offers “Save to library.”
- The PDF file route is `apps/web/app/api/papers/[paperId]/file/route.ts`; it checks `canAccessPaper`, then reads Workspace-private bytes, with a live arXiv/publisher proxy fallback.
- There is **no cover/thumbnail generation** for library cards. `PdfReader`/`PdfAnnotator` render pages in the client; no server-side first-page asset exists.
- There is no in-document text search UI. Search inside extracted content exists only through the retrieval API (and paper chat sends a large text slice to the LLM).

### 3.6 Search, retrieval, and AI

- Library search is metadata-only and in-memory.
- `apps/web/lib/retrieval.ts` is a bounded recovery substrate: scopes `paper`, `workspace`, `project`; reads `PaperFileExtract`; deterministic chunks; lexical ranking; optional query-time external embedding rerank; RRF-style fusion; lexical fallback. It is not page-aware, not persisted chunks, and not Qdrant.
- `apps/web/app/api/w/[workspaceId]/retrieval/route.ts` exposes the retrieval contract.
- `apps/web/app/api/papers/[paperId]/chat/route.ts` checks `WorkspacePaper`, loads full text or abstract, stores personal Workspace-scoped `PaperChatMessage`, and prompts the LLM with up to 60k characters. It is a full-text chat, not source-grounded hierarchical retrieval and has no citation contract.
- `apps/web/components/paper-chat.tsx` is the current chat UI; it explicitly says “Only visible to you.”
- There is no Agent runtime, no tool registry, no per-user Agent identity, no Library search tool, and no Qdrant.

### 3.7 Category, tag, and Topic systems

- `Paper.source` is provenance/import source (`arxiv`, `manual`, `conference`, etc.), not a resource category.
- `WorkspacePaper.tags` is a legacy keyword array; canonical topics are `WorkspacePaperTopic` and `Topic`.
- `Label` is an optional shared vocabulary with scopes `annotation` and `paper`; labels are not required and are not a type taxonomy.
- `ResearchPreferences.arxivCategories` is a discovery preference (e.g. `cs.AI`), not a Library resource category.
- **There is no category concept for a library resource.**
- There is a known dual-taxonomy UI state: canonical Topics plus legacy tags; a Library category must not become a third subject taxonomy.

### 3.8 Current gap summary

| Requirement | Current state |
|---|---|
| Independent resource object | **Missing** — library entry is a `WorkspacePaper`/`Paper` pair. |
| Non-paper resource types | **Missing** — upload accepts PDF and creates `Paper` only. |
| Required category | **Missing** — no category model/enum. |
| Resource access scopes | **Missing** — only Workspace-wide library visibility plus annotation/report visibility. |
| `TASK_PARTICIPANTS` | **Missing — semantics approved for L1b (2026-11-30); not implemented.** |
| Task reference without duplication | **Missing** — `TaskDeliverable` is output-only; no working-context reference. |
| Project reference without duplication | **Partial** — only `WorkspacePaper.projectId` single-project filing. |
| First-page cover | **Missing** — no thumbnail/cover generation or cache. |
| Read full document | **Implemented for PDF papers** — `PdfAnnotator`/`PdfReader`. |
| Search within extracted content | **Partial** — retrieval API only; no Library search-in-document UI. |
| Ask Agent about resource | **Partial** — paper full-text chat only; no Agent/citations. |
| Reuse document infrastructure | **Partial** — T3-1 schema exists but upload does not create documents; non-paper anchor absent. |
| Library metadata search | **Implemented** — title/author only, in-memory. |
| Cross-Workspace isolation | **Implemented for current paper library** — Workspace context + private bytes; must be extended to resource access. |

---

## 4. Target Library architecture

### 4.1 Core principle

A **LibraryResource** is the Workspace-scoped product object users browse, search, read, ask about, and optionally reference from a Task or Project. It is independent of Task/Project. It is not a second copy of `Paper`, `Document`, or `PaperFile`; it is the catalog/access/lifecycle layer above the existing content layer.

```text
LibraryResource (Workspace-owned catalog + access + category)
        |
        +-- Paper-backed? --> Paper (global bibliographic identity)
        |                     WorkspacePaper (Workspace library entry)
        |
        +-- Content anchor --> Document (Workspace-owned representation)
        |                     DocumentVersion (immutable bytes revision)
        |                     PaperFile (private bytes; generalized)
        |                     PaperFileExtract / future extraction/hierarchy/chunks
        |
        +-- Subject links --> LibraryResourceTopic --> Topic (existing canonical tree)
        |
        +-- References ----> LibraryResourceTask --> ResearchTask
        |                    LibraryResourceProject --> Project
        |
        +-- Derived index --> Qdrant (after D-38; never canonical)
```

### 4.2 Layers

| Layer | Responsibility | Must not |
|---|---|---|
| Catalog | `LibraryResource`, category, title/description, owner, lifecycle, access scope | Duplicate paper bibliographic identity |
| Access | Resource access resolver, Workspace membership, owner, task participation (undecided) | Rely on client-supplied workspace/access values |
| Content | `Document`, `DocumentVersion`, `PaperFile`, extraction/hierarchy/chunks | Create a second storage or extraction pipeline |
| Subject organization | `LibraryResourceTopic` → existing `Topic` | Turn Topic into resource type/category |
| References | Task/Project association rows | Copy files, versions, or make Task/Project the owner |
| Retrieval | PostgreSQL canonical + lexical; Qdrant derived; citation handles | Expose Qdrant-only data or bypass access filters |
| Presentation | Library list/detail, cover, reader, search, Agent | Create a second PDF reader or public file URL |

### 4.3 Relationship to Document Intelligence

The Library must **not** be a second document system. The target is one content pipeline:

- `Paper` remains the global bibliographic identity for paper-backed resources.
- `WorkspacePaper` remains the Workspace library entry for paper-backed resources (and continues to serve existing annotations, comments, reading state, projects, and topic links).
- `Document` / `DocumentVersion` remain the Workspace-owned representation/version layer.
- `PaperFile` remains the private byte record. In the target, it is generalized to carry a `libraryResourceId` anchor and an optional `paperId` for paper-backed resources.
- Future `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `DocumentElement`, `DocumentElementRelation`, `ChunkSet`, `DocumentChunk`, and embedding metadata attach to `DocumentVersion`/`libraryResourceId`, never to a new Library-specific extraction pipeline.
- Qdrant indexes derived representations only. PostgreSQL remains canonical; Qdrant can be rebuilt.

**Can the Library reuse the existing infrastructure as-is?** For paper-backed resources, yes. For non-paper resources, not without generalizing the document/file anchor, because `Document` is currently 1:1 with `WorkspacePaper` and `PaperFile` requires `paperId`. The recommended answer is to evolve the existing anchor, not to add `LibraryDocument`/`LibraryFile` siblings.

### 4.4 Relationship to ResearchTask and Project

- A Task may **reference** a LibraryResource as working context. The reference does not transfer ownership and does not duplicate the document/file.
- A Project may **reference** a LibraryResource. This is distinct from the existing paper filing (`WorkspacePaper.projectId`), unless the product decides to unify them.
- `TaskDeliverable` remains an output record. It must not be overloaded as the general task-resource reference. A future deliverable kind may be added only by explicit decision.
- A LibraryResource can exist with zero Task/Project references. Task/Project deletion, archival, or reference removal must not delete the resource or its document by implication.

### 4.5 Conceptual relationship table

| Concept | Ownership / scope | Role | Relationship |
|---|---|---|---|
| `Paper` | Global | Bibliographic identity for paper-backed resources | Optional identity behind a paper-backed `LibraryResource`; never owns private bytes. |
| `WorkspacePaper` | Workspace | Existing paper library entry and collaboration anchor | Paper-backed `LibraryResource` links to it; annotations/comments/reading state stay here. |
| `LibraryResource` | Workspace | Independent catalog/access/category/lifecycle object | May be paper-backed or non-paper; exists without Task/Project. |
| `Document` | Workspace | Content representation | Target anchor is `LibraryResource`; paper-backed rows also retain paper identity. |
| `DocumentVersion` | Workspace | Immutable byte revision | Belongs to one `Document`/`LibraryResource`; future extraction/chunks/citations attach here. |
| `PaperFile` | Workspace (private) | Private bytes | Reused for paper and (after L2) non-paper resources; never a second storage pipeline. |
| `ResearchTask` | Workspace | Human work item | May reference resources; never owns or copies them. |
| `Project` | Workspace | Collaboration container | May reference resources; existing paper filing is separate unless unified by decision. |
| `TaskDeliverable` | Workspace | Output submitted for a Task | Not the general task-resource reference; it may later gain a resource deliverable kind by decision. |

---

## 5. Proposed relational data model

> **Status: PROPOSED technical design. Not a migration, not approved, and not migration-ready without resolving the open decisions in §12.** Field names are illustrative.

### 5.1 L1 — Catalog/access/reference foundation (recommended first)

> **L0 refinement (approved 2026-11-30):** L1 is paper-backed only. Make `paperId` required and restrict creation to `PAPER` in L1a; defer `LibraryResourceTopic` to L2 and reuse `WorkspacePaperTopic`; add the Task Manager representation only in L1b. See `RESEARCH_LIBRARY_L0_DECISION_GATE.md` for the approved boundary and task breakdown.

This slice adds the independent resource object without changing `Document`, `DocumentVersion`, or `PaperFile`. Paper-backed resources reuse the existing content layer.

```prisma
enum LibraryResourceCategory {
  PAPER
  BOOK
  TECHNICAL_REPORT
  DATASET
  DOCUMENTATION
  OTHER
}

enum LibraryAccessScope {
  WORKSPACE
  PRIVATE
  TASK_PARTICIPANTS
}

enum LibraryResourceState {
  ACTIVE
  ARCHIVED
}

model LibraryResource {
  id                String                  @id @default(cuid())
  workspaceId       String
  category          LibraryResourceCategory
  title             String
  description       String?
  ownerId           String?
  ownerNameSnapshot String
  accessScope       LibraryAccessScope      @default(WORKSPACE)
  state             LibraryResourceState    @default(ACTIVE)
  archivedAt        DateTime?

  // Paper-backed resources only. Null for books/reports/datasets/docs.
  // Composite FK to WorkspacePaper preserves Workspace tenancy.
  paperId           String?

  createdAt         DateTime                @default(now())
  updatedAt         DateTime                @updatedAt

  workspace         Workspace               @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  owner             User?                   @relation(fields: [ownerId], references: [id], onDelete: SetNull)
  paper             Paper?                  @relation(fields: [paperId], references: [id], onDelete: Restrict)
  workspacePaper    WorkspacePaper?         @relation(fields: [workspaceId, paperId], references: [workspaceId, paperId], onDelete: Restrict)

  topics            LibraryResourceTopic[]
  taskRefs          LibraryResourceTask[]
  projectRefs       LibraryResourceProject[]

  @@unique([workspaceId, id])
  @@unique([workspaceId, paperId]) // one resource per paper per workspace; NULLs allowed
  @@index([workspaceId, category, state])
  @@index([workspaceId, accessScope, state])
  @@index([workspaceId, ownerId])
}

model LibraryResourceTopic {
  workspaceId  String
  resourceId   String
  topicId      String
  createdById  String?
  createdAt    DateTime @default(now())

  resource     LibraryResource @relation(fields: [workspaceId, resourceId], references: [workspaceId, id], onDelete: Cascade)
  topic        Topic           @relation(fields: [workspaceId, topicId], references: [workspaceId, id], onDelete: Restrict)
  createdBy    User?           @relation(fields: [createdById], references: [id], onDelete: SetNull)

  @@id([workspaceId, resourceId, topicId])
  @@index([workspaceId, topicId])
}

model LibraryResourceTask {
  workspaceId  String
  resourceId   String
  taskId       String
  createdById  String?
  createdAt    DateTime  @default(now())
  removedAt    DateTime?
  removedById  String?

  resource     LibraryResource @relation(fields: [workspaceId, resourceId], references: [workspaceId, id], onDelete: Cascade)
  task         ResearchTask    @relation(fields: [workspaceId, taskId], references: [workspaceId, id], onDelete: Cascade)
  createdBy    User?           @relation(fields: [createdById], references: [id], onDelete: SetNull)
  removedBy    User?           @relation(fields: [removedById], references: [id], onDelete: SetNull)

  @@unique([workspaceId, resourceId, taskId])
  @@index([workspaceId, taskId, removedAt])
}

model LibraryResourceProject {
  workspaceId  String
  resourceId   String
  projectId    String
  createdById  String?
  createdAt    DateTime  @default(now())
  removedAt    DateTime?
  removedById  String?

  resource     LibraryResource @relation(fields: [workspaceId, resourceId], references: [workspaceId, id], onDelete: Cascade)
  project      Project        @relation(fields: [workspaceId, projectId], references: [workspaceId, id], onDelete: Cascade)
  createdBy    User?          @relation(fields: [createdById], references: [id], onDelete: SetNull)
  removedBy    User?          @relation(fields: [removedById], references: [id], onDelete: SetNull)

  @@unique([workspaceId, resourceId, projectId])
  @@index([workspaceId, projectId, removedAt])
}
```

L1 constraints and notes:

- `category` is **required** and is not nullable.
- `paperId` is nullable: only paper-backed resources use it. The composite `(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)` FK proves the Workspace owns that paper association.
- `category = PAPER` requires `paperId`; non-paper categories must not carry `paperId`. PostgreSQL cannot express that cross-column rule with a simple FK, so it needs a CHECK plus service validation, or a category-specific child row. This is a schema detail to finalize before migration.
- Existing `WorkspacePaper` rows are backfilled into `LibraryResource` with `category = PAPER`, `accessScope = WORKSPACE`, `ownerId = importedById` when present (or null), and `state` derived from `WorkspacePaper.state`.
- Existing annotations/comments/labels/topics/reading state remain attached to `WorkspacePaper`; no data is moved in L1.
- `LibraryResourceTopic` is the target subject link. During the L1 transition, paper-backed resources may continue to read `WorkspacePaperTopic`; the target must not maintain two permanent topic systems. A migration/dual-read plan is required before general use.
- `LibraryResourceTask` and `LibraryResourceProject` are reference tables only. They do not copy content, create a `DocumentVersion`, or transfer ownership.
- `removedAt`/`removedById` preserve reference history; soft removal is approved (`LIB-L0-05C`). Hard deletion of reference history is not part of L1.

### 5.2 L2 — Resource-aware document anchor (after Phase 3 substrate)

This is the change that lets books, reports, datasets, and documentation use the same `Document`/`DocumentVersion`/`PaperFile`/extraction pipeline without a second architecture. It is **not** part of L1.

Target direction (illustrative):

```prisma
model Document {
  id                String @id @default(cuid())
  workspaceId       String
  libraryResourceId String
  paperId           String? // set only for paper-backed resources

  // existing Paper-specific fields/FKs remain where applicable
  // new resource anchor:
  libraryResource   LibraryResource @relation(fields: [workspaceId, libraryResourceId], references: [workspaceId, id], onDelete: Cascade)
  // paper identity remains an optional, constrained attribute for paper resources

  @@unique([workspaceId, libraryResourceId])
  @@unique([workspaceId, id])
  @@unique([workspaceId, id, libraryResourceId])
}

model DocumentVersion {
  id                String @id @default(cuid())
  workspaceId       String
  documentId        String
  libraryResourceId String
  paperId           String? // paper-backed only
  paperFileId       String
  // existing version fields/status/timestamps

  document          Document     @relation(fields: [workspaceId, documentId, libraryResourceId], references: [workspaceId, id, libraryResourceId], onDelete: Cascade)
  paperFile         PaperFile    @relation(fields: [workspaceId, libraryResourceId, paperFileId], references: [ownerWorkspaceId, libraryResourceId, id], onDelete: Restrict)

  @@unique([documentId, version])
  @@unique([workspaceId, id])
}

model PaperFile {
  id                String  @id @default(cuid())
  ownerWorkspaceId  String?
  libraryResourceId String?
  paperId           String? // paper-backed only
  // existing storage fields

  @@unique([ownerWorkspaceId, libraryResourceId, id])
  // existing paper-specific unique/indexes retained for compatibility
}
```

Migration shape (proposed, not authorized):

1. Add nullable `libraryResourceId` to `Document`, `DocumentVersion`, `PaperFile`, and `PaperFileExtract`.
2. Backfill from the existing `WorkspacePaper`/`Paper` relationship and the `LibraryResource` rows created in L1.
3. Verify every existing document/file has exactly one resource anchor and that paper-backed resources still satisfy the T3-1 Paper identity invariant.
4. Add composite resource FKs and unique targets.
5. Tighten to `NOT NULL` only after the backfill and verification pass.
6. Keep `paperId` optional for non-paper resources, but preserve the existing paper identity FKs/checks for paper-backed rows.
7. Adjust private object paths/caches so new non-paper resources use resource-scoped paths, while existing paper paths remain readable through a compatibility mapping. Do not duplicate bytes.

Important invariants for L2:

```text
Document.libraryResourceId = DocumentVersion.libraryResourceId = PaperFile.libraryResourceId
Document.workspaceId       = DocumentVersion.workspaceId       = PaperFile.ownerWorkspaceId

For paper-backed resources:
Document.paperId = DocumentVersion.paperId = PaperFile.paperId = LibraryResource.paperId
```

`PaperFile.ownerWorkspaceId` remains nullable only for legacy rows; a `NULL` owner is not eligible for new Library content. Do not assign ownership to legacy files by inference.

### 5.3 Why not a separate `LibraryDocument`/`LibraryFile`?

Rejected for the target:

- It would duplicate storage, extraction, versioning, chunking, embedding, and citation semantics.
- It would create two answers to “what is the canonical document for this resource?”
- It would make Qdrant indexing, retention, and citation resolution harder.
- It would violate the explicit requirement not to create a second document-storage/extraction architecture.

The correct approach is to generalize the existing anchor, with an additive migration and compatibility period. If that generalization cannot be safely scheduled, the Library should launch with **paper-backed resources only** and defer non-paper content rather than fork the pipeline.

### 5.4 Category model options

| Option | Description | Assessment |
|---|---|---|
| A. Fixed enum on `LibraryResource` | `PAPER`, `BOOK`, `TECHNICAL_REPORT`, `DATASET`, `DOCUMENTATION`, `OTHER` | **APPROVED for L1 (`LIB-L0-01`)**: simple, required, product-controlled, no cross-Workspace taxonomy leak. Only `PAPER` creatable in L1. |
| B. Global `LibraryCategory` table | System-defined category rows, optional workspace custom rows | More flexible; adds CRUD, authorization, uniqueness, and migration decisions. **DECISION REQUIRED** if custom categories are needed. |
| C. Reuse `Label` | Freeform labels as categories | Rejected: labels are optional, multi-valued, and not a required type taxonomy. |
| D. Reuse `Topic` | Topic as category | Rejected: Topic is research subject, not resource type. |
| E. Reuse `Paper.source` | Source as category | Rejected: source is provenance, not type. |

### 5.5 Access model

Use a **new `LibraryAccessScope` enum**, not the existing `Visibility` enum. `Visibility` is `PERSONAL`/`WORKSPACE` and is used by annotations/reports/findings; adding `TASK_PARTICIPANTS` there would change unrelated domains.

Approved resolver shape:

```text
canReadLibraryResource(viewer, resource):
  if viewer has no ACTIVE membership in resource.workspaceId: deny (404)
  if viewer.id == resource.ownerId: allow
  if resource.state == ARCHIVED: evaluate same scope (read-only)
  switch resource.accessScope:
    WORKSPACE: allow any ACTIVE member of the Workspace
    PRIVATE: deny (owner already allowed)
    TASK_PARTICIPANTS:
      allow if viewer is Creator, Current Active Assignee, or Task Manager
      of at least one active referenced, non-archived Task in this Workspace
  deny
```

The `TASK_PARTICIPANTS` questions are resolved by approved `LIB-L0-03C` (2026-11-30), with the Task Manager modification:

- Multiple task references **union** access.
- Task creation/assignee/manager/membership/reference changes are evaluated at request time; assignment, manager, membership, reference removal, and task archive revoke immediately.
- Creator, current active assignees, and Task Manager are eligible; reviewers, approvers, project members, task viewers, commenters, deliverable submitters, and role-only `OWNER`/`ADMIN` are not.
- An archived task does not grant access; `DONE`/`CANCELLED` status alone does not revoke.
- The resource owner always retains access (subject to active membership).
- Removing the last active reference preserves stored scope and falls back to owner-only; no `PRIVATE` transition.

`TASK_PARTICIPANTS` is **not activated in L1a**. Until L1b is implemented and verified, it remains fail-closed: no general listing/search exposure and no creation/scope-change to it.

---

## 6. Access-control matrix

### 6.1 Current behavior (IMPLEMENTED)

| Capability | Workspace member | Resource owner | Non-member | Notes |
|---|---|---|---|---|
| List library papers | Yes, visible `WorkspacePaper` | Same | No | Current library is Workspace-wide; personal view is a lens. |
| Read paper metadata | Yes for saved/digest/shared catalog | Same | No | `canAccessPaper` includes digest/shared catalog. |
| Read private PDF bytes | Yes after access + owner filter | Same | No | `readWorkspacePdf`; no public URL. |
| Annotate/comment | Yes, subject to `PERSONAL`/`WORKSPACE` visibility | Yes | No | Visibility is not Library access. |
| Search metadata | Yes, in-memory title/author | Same | No | No full-text search UI. |
| Full-text retrieval | Yes via scoped retrieval API | Same | No | `PaperFileExtract`; not page-aware. |
| Paper chat | Yes for saved `WorkspacePaper` | Same | No | Full-text prompt; no citations. |
| Task/Project reference | No general resource reference | — | No | Only paper filing/deliverables today. |

### 6.2 Target Library matrix (APPROVED 2026-11-30)

| Capability | `WORKSPACE` | `PRIVATE` | `TASK_PARTICIPANTS` | Non-member |
|---|---|---|---|---|
| List/search metadata | Any ACTIVE member | Owner only | Owner + qualifying participants (Creator/Active Assignee/Task Manager), access-filtered | Deny / no existence leak |
| Read full document/bytes | Any ACTIVE member | Owner only | Owner + qualifying participants | Deny |
| Search within content | Any ACTIVE member | Owner only | Owner + qualifying participants | Deny |
| Ask Agent about resource (future) | Any ACTIVE member | Owner only | Owner + qualifying participants | Deny |
| Edit description | Owner or `OWNER`/`ADMIN` | Owner only | Owner only | Deny |
| Edit title | Paper-derived in L1; no divergent override | N/A in L1 | N/A in L1 | Deny |
| Change category | Not offered in L1 | Not offered | Not offered | Deny |
| Edit Topics | Any ACTIVE member (existing convention) | Owner only | Owner only | Deny |
| Change access scope | Owner; unowned `WORKSPACE` by `OWNER`/`ADMIN` | Owner only | Owner only | Deny |
| Attach reference to Task | Task editor who can read | New refs prohibited; historical non-granting | Owner/authorized editor + task editor; access-granting | Deny |
| Attach reference to Project | Any member who can read; project curation | New refs prohibited; historical non-granting | Owner/qualifying participant; no access grant; access-filtered | Deny |
| Archive resource | Owner or `OWNER`/`ADMIN` | Owner only | Owner only | Deny |
| Hard delete resource | Not in L1 | Not in L1 | Not in L1 | Deny |

Approved baseline:

- `WORKSPACE` resources are readable by all active members; ownership controls metadata/access changes, not read access.
- `PRIVATE` resources are owner-only; no automatic `OWNER`/`ADMIN` override, consistent with D-02a; no new shared references.
- `TASK_PARTICIPANTS` eligible set is Creator ∪ Current Active Assignees ∪ Task Manager; reviewers/approvers/project members are excluded; L1b only, fail-closed until implemented and verified.
- Removing the last valid reference preserves stored scope/metadata; a `TASK_PARTICIPANTS` resource falls back to owner-only without transitioning to `PRIVATE`.
- All denial paths return `404`/empty results, not existence oracles.
- Access checks happen server-side before metadata, content, counts, and search snippets leave the data layer.

---

## 7. Resource lifecycle and reference semantics

### 7.1 Creation

Approved behavior:

- Any active Workspace member may create a `WORKSPACE` or `PRIVATE` resource, subject to upload/import permissions.
- `TASK_PARTICIPANTS` creation requires at least one active Task reference and is available only in L1b. Eligible set: Creator ∪ Current Active Assignees ∪ Task Manager.
- Category is required at creation.
- Paper-backed creation links to an existing `WorkspacePaper`; it must not create a second `Paper`/`WorkspacePaper` for the same article.
- Non-paper creation is deferred to L2. L1 supports paper-backed PDF only.

### 7.2 Reference, not duplication

- Attaching a resource to a Task/Project inserts a reference row only.
- It must not create a new `Paper`, `WorkspacePaper`, `Document`, `DocumentVersion`, `PaperFile`, extraction run, or chunk set.
- Removing a reference deletes/soft-removes only the association row; the resource and its content remain.
- A Task/Project is never the owner of a LibraryResource.

### 7.3 Archival

Approved behavior:

- Archive is the default and only soft-retirement action in L1.
- Archiving a resource hides it from default Library lists but keeps:
  - the underlying `Paper`/`WorkspacePaper` (for paper-backed resources),
  - `Document`/`DocumentVersion`/`PaperFile`,
  - extraction/hierarchy/chunks/citations,
  - annotations/comments/reading state,
  - Task/Project reference history.
- Archived resources remain readable according to their access scope, unless a future decision says otherwise (compare approved D-20 for Projects).
- Archiving a Task/Project must not archive or delete the referenced LibraryResource.

### 7.4 Access-scope changes

Approved behavior:

- `WORKSPACE → PRIVATE`: explicit owner action; hides metadata/content from other members; audited. Existing annotations/citations/reports are retained; already-copied content cannot be retracted. Active references remain non-granting and are access-filtered; no automatic `PRIVATE` transition occurs merely because a reference is removed.
- `PRIVATE → WORKSPACE`: explicit sharing; audited; does not silently expose personal annotations whose visibility is `PERSONAL`.
- `TASK_PARTICIPANTS` transitions: available only in L1b; require at least one active Task reference when entering the scope. Owner-only changes, audited.
- Tightening access must not silently delete references or historical citations.
- No automatic widening when a Task is created or a member joins.
- Removing the last valid reference preserves stored scope/metadata; `TASK_PARTICIPANTS` falls back to owner-only authorization without transitioning to `PRIVATE`.

### 7.5 Deletion

- Hard deletion is not approved for resources with dependencies.
- Dependency categories include Task/Project references, annotations/comments, reports/findings, citations, and any future extraction/citation dependency.
- Archive is the safe default. Permanent deletion, legal erasure, Workspace deletion, and dependency-removal semantics remain future lifecycle decisions (consistent with D-26’s dependency-based retention direction).
- Deleting a paper-backed resource must not delete the global `Paper` identity; it should archive/remove the Workspace association according to the existing paper-removal semantics.
- Deleting a non-paper resource must not leave orphaned private bytes or extraction data; the exact cascade/retention policy is **DECISION REQUIRED**.

### 7.6 Owner departure / membership changes

- `PRIVATE` resources: archive on owner departure; no automatic transfer; no admin read.
- `WORKSPACE` resources remain Workspace-owned; owner attribution survives via a snapshot (D-11); admins may assign a steward.
- `TASK_PARTICIPANTS` access is evaluated at request time; membership removal/disablement revokes immediately. An orphaned task resource may be assigned only to an existing qualifying participant, or archived.

### 7.7 Task/Project state changes

- Task archive: revokes `TASK_PARTICIPANTS` access through that task; reference history remains. `DONE`/`CANCELLED` alone does not revoke.
- Task deletion: not supported in L1; use archive. Reference history is not silently cascaded.
- Project archive: does not archive/delete the resource; project references never grant access. D-20 applies to the Project record, not to Library access.
- Project deletion: only empty projects are hard-deletable today; a referenced resource must not be silently unfiled or deleted.

---

## 8. Integration plan with Document Intelligence and Hierarchical Paper Intelligence

### 8.1 Paper-backed resources

- Reuse `Paper`, `WorkspacePaper`, `Document`, `DocumentVersion`, `PaperFile` unchanged in L1.
- Existing annotations/comments/labels/topics/reading state/project filing continue to work.
- LibraryResource is a catalog/access wrapper; it does not replace `WorkspacePaper` as the paper collaboration anchor.
- When T3-2 creates extraction runs/versions, they attach to `DocumentVersion` as designed. LibraryResource points to the same `Document`.

### 8.2 Non-paper resources

- Must use the same `Document`/`DocumentVersion`/`PaperFile`/extraction pipeline after L2 generalization.
- Do not create `LibraryDocument`, `LibraryFile`, or a Library-specific extraction worker.
- Books/reports/datasets/documentation may have different extraction/reader support; that is a format-support decision, not a second pipeline.
- A dataset may be a non-PDF asset. The target content anchor can hold multiple `DocumentVersion`/`PaperFile` records; format-specific extraction is a future capability. Do not assume PDF-only forever, and do not implement a separate dataset store now.

### 8.3 Hierarchical Paper Intelligence (3H)

- `DocumentElement`, `DocumentElementRelation`, `ChunkSet`, and `DocumentChunk` should key to `DocumentVersion` and `libraryResourceId`, not to `Paper` alone.
- A resource’s hierarchy is Workspace-owned and versioned; it is never reused across Workspaces.
- Library search/Agent must retrieve hierarchy elements only from the active `DocumentVersion`/`ExtractionRun`/`ChunkSet` (D-25), with historical citations resolving by pinned IDs.
- Qdrant payload should include `workspaceId`, `resourceId`, `documentId`, `documentVersionId`, `extractionRunId`, `chunkSetId`, and element/representation identifiers. Access filters are applied before or alongside Qdrant filtering; Qdrant is not the authorization source.

### 8.4 Retrieval and citations

- Reuse the Phase 4 retrieval/citation substrate. Do not create a Library-specific citation table.
- Library retrieval should support:
  - metadata search (title, description, authors/creators, category, topics, owner, source);
  - full-text/hierarchy search within authorized resources;
  - evidence-level results (section/table/figure/equation/passage) with citation handles.
- Until T3-3/T3-4 exist, Library full-text search is limited to `PaperFileExtract` and cannot promise page/region citations.
- Until T3-7/T3-8 exist, do not present the current lexical-first retrieval or paper chat as source-grounded Agent retrieval.

---

## 9. Agent search and retrieval integration plan

### 9.1 Required Agent capabilities

- Search the authorized Library before requesting a new upload.
- Discover by metadata, category, Topic, and document content.
- Inspect a resource’s hierarchy.
- Retrieve sections, tables, figures, equations, and evidence.
- Answer with source-grounded citations.
- Use Library resources as optional Task context.

### 9.2 Proposed tool contracts

| Tool | Read/write | Authorization |
|---|---|---|
| `library.search` | Read | Active Workspace membership + resource access resolver before query/response |
| `library.get` | Read | Same; returns metadata and document status only if authorized |
| `library.outline` | Read | Same; active `DocumentVersion`; hierarchy from 3H |
| `library.retrieve` | Read | Same; active version/run/chunk set; returns evidence + citation handles |
| `library.ask` | Read | Same; no persistent write; answer + citations |
| `task.getContext` | Read | Task authorization + resource access for each referenced resource |
| `library.attachToTask` | Write | Task authorization + resource access + explicit user action; audit |
| `library.attachToProject` | Write | Project authorization + resource access + explicit user action; audit |

### 9.3 Authorization and non-leakage

1. Resolve the acting user and active Workspace server-side.
2. Apply the Library access predicate **before** metadata, counts, snippets, or content are returned.
3. For `TASK_PARTICIPANTS`, remain fail-closed in L1a. In L1b, allow only Creator ∪ Current Active Assignees ∪ Task Manager; reviewers, approvers, and project members are not eligible. Do not expose task-scoped resources in general search before L1b is verified.
4. Do not let Qdrant similarity results bypass PostgreSQL authorization.
5. Use `404`/empty results for unauthorized resources; do not reveal existence through counts, suggestions, or error differences.
6. Do not use prompts, Agent memory, or user-supplied workspace ids as authorization.

### 9.4 Search-before-upload

The Agent should:

1. Search the authorized Library by title/DOI/arXiv/URL/metadata and content.
2. If an authorized matching resource exists, open/reference it instead of requesting upload.
3. If no authorized match exists, request a new upload only after the user chooses to add one.
4. If a matching resource exists but is unauthorized, behave as no match for that user; do not disclose its existence.

### 9.5 Memory

- Library content may be used as Workspace-scoped research context.
- Library content must not silently enter global personal memory.
- Global personal memory may store general preferences, not Workspace document text, findings, or hypotheses.
- Promotion to global memory requires the explicit D-43/D-44 policy; none is invented here.
- Agent sessions and citations must respect the same Workspace/resource access boundaries.

### 9.6 Dependencies

- Agent runtime: `D-39`/`D-40`, `D-45`/`D-46`.
- Tool authorization: `D-47`.
- Memory: `D-43`/`D-44`.
- Qdrant: `D-37`/`D-38`.
- Hierarchy/retrieval/citations: Phase 3H, T3-7, T3-8, Phase 4.
- No Agent Library tool should be implemented before the corresponding resource authorization and citation substrate exists.

---

## 10. UI/UX structure and major workflows

### 10.1 Information architecture

- Library remains a top-level Workspace capability.
- Proposed routes:
  - `/library` — all authorized resources, grid/list, cover, category, topics, access badge, owner, source.
  - `/library/[resourceId]` — resource detail/reader.
  - `/library/new` — upload/import resource (format support phased).
  - `/library/categories/[category]` or a category filter on `/library`.
  - Task detail — “Resources” section with references.
  - Project detail — “Library” section with references.
- Keep `/papers/[paperId]` working for paper-backed resources; LibraryResource deep links should resolve to the same paper workspace/reader rather than a second reader.

### 10.2 Library list

- Resource cards/rows show:
  - first-page cover or category fallback icon;
  - title, creators/authors;
  - required category badge;
  - Topic chips;
  - access badge (`Workspace`, `Private`, `Task participants`);
  - owner/creator and source;
  - document status/PDF badge;
  - optional Project/Task reference counts.
- Filters: category, Topic, access scope (only scopes visible to the viewer), owner, source, date, reading state (for paper-backed), and text query.
- Search: metadata + full-text within authorized resources; no unauthorized counts.
- Pagination/cursor is required before scale; do not extend the current all-in-memory filtering indefinitely.
- Empty states distinguish “no resources,” “no matches,” “category empty,” and “not authorized” without leaking existence.

### 10.3 Resource detail

- Header: title, creators, category, Topics, access, owner, source link, actions.
- Cover/first-page preview with a clear “Open document” action.
- Document reader:
  - PDF: reuse `PdfAnnotator` for editable paper-backed resources; `PdfReader` for read-only preview/non-paper PDFs.
  - Non-PDF: format-specific viewer or safe external fallback; **DECISION REQUIRED** on supported formats.
- Outline/hierarchy panel (when 3H exists).
- Search within resource with result list and page/region navigation.
- Agent panel: resource-scoped ask with citation chips; no whole-paper default context.
- References: Tasks/Projects currently referencing the resource; add/remove actions subject to authorization.
- Metadata: category, Topics, description, access, provenance.
- Actions: share/change scope, archive, remove reference, manage owner (if approved).

### 10.4 First-page cover

- Generate a cover from the first page of the resource’s active PDF `DocumentVersion`/`PaperFile`.
- Store it as a **derived, rebuildable** private asset; never a public URL.
- Invalidate/regenerate when the active version changes.
- If generation fails or the format is unsupported, show a category icon, not a broken image.
- Do not add a second document store: the cover is a derived thumbnail, not a canonical document.
- Exact generation/storage schema is **PROPOSED / DECISION REQUIRED**; it may be a derived asset table or a document-version field, but it must not become an alternate document source.

### 10.5 Major workflows

1. **Browse without a Task:** member opens `/library`, filters by category/Topic, previews covers, opens a resource, reads and searches, asks the Agent.
2. **Add a paper:** upload/URL import; dedupe against existing paper resources; create/link `Paper` + `WorkspacePaper` + `LibraryResource`; existing document pipeline handles bytes.
3. **Add a non-paper resource (after L2):** upload/import; category required; resource-aware Document/Version/File created; extraction optional/queued.
4. **Reference from a Task:** open a task, add resource reference; no copy; authorization checked; task detail shows the resource and access scope.
5. **Reference from a Project:** open a project, add resource reference; no copy; distinct from paper filing unless product unifies them.
6. **Share/change scope:** explicit action; audit; affected references/citations handled according to approved lifecycle policy.
7. **Ask the Agent:** authorized search first; open resource; hierarchy/evidence retrieval; cited answer; optional save to report/finding through existing output flows.

---

## 11. Migration and compatibility risks

| Risk | Impact | Mitigation / status |
|---|---|---|
| Backfilling `LibraryResource` for every `WorkspacePaper` | Large table; must preserve IDs/relationships | Additive backfill; category `PAPER`; access `WORKSPACE`; owner from `importedById`; no change to existing paper rows. |
| Paper-backed resource has no `LibraryResource` yet | UI/API split between old and new | Backfill first; make new code read `LibraryResource`; keep `/papers` compatibility. |
| Two topic link systems (`WorkspacePaperTopic` vs `LibraryResourceTopic`) | Duplicate taxonomy / drift | **Resolved for L1:** reuse `WorkspacePaperTopic`; defer `LibraryResourceTopic` to L2 and replace rather than dual-write (`LIB-L0-07`). |
| Category default for existing papers | Required category cannot be null | Backfill `PAPER`; new imports require explicit category. |
| Access-scope semantics for existing papers | Existing library is Workspace-wide | Default `WORKSPACE`; no behavior change; new scopes opt-in. |
| `TASK_PARTICIPANTS` unavailable in L1a | Cannot expose task-scoped resources safely before L1b | L1a: fail closed; no creation/listing. L1b: Creator ∪ Active Assignees ∪ Task Manager, verified before activation. |
| Generalizing `Document`/`PaperFile` | T3-1 paper identity and existing storage/caches | Additive nullable anchor, backfill, verify, then tighten; keep paper identity FKs for paper-backed rows; no second pipeline. |
| Storage path is paper-based (`workspaces/.../papers/...`) | Non-paper resources need resource-scoped paths | Add resource-scoped path convention in L2; keep old paths readable; do not duplicate bytes. |
| `PaperFileExtract` is keyed by paper | Non-paper extraction cache cannot exist | Generalize key to `(ownerWorkspaceId, libraryResourceId)` in L2; keep paper compatibility. |
| Existing `canAccessPaper` accepts digest/shared catalog | Could expose a private resource | New `canAccessLibraryResource` must compose resource access with paper access; never rely on `canAccessPaper` alone. |
| Current library filtering is in-memory | Scale and authorization leaks if new filters are client-side | Add server-side pagination/filters; apply access in SQL before counts. |
| Cover generation cost/storage | CPU/storage growth; stale covers | Derived, cached, version-invalidated, private; category fallback. |
| Non-PDF formats | Extraction/reader support unknown | Decide supported formats; do not pretend datasets are PDFs; no separate storage pipeline. |
| Task/Project reference cardinality | Duplicate references or wrong access | Unique association rows; soft-remove history; decide single vs multiple. |
| Qdrant payload/filters | Cross-resource/tenant leakage | Include workspace/resource/document/version/run/chunk identifiers; PG remains authorization source; D-38. |
| Agent memory promotion | Workspace content leaks into personal memory | D-43/D-44; no automatic promotion; explicit consent/audit. |

---

## 12. Open decisions register

> **L0 approval record (2026-11-30):** `RESEARCH_LIBRARY_L0_DECISION_GATE.md` §12 records the Product Owner approval and engineering sign-off. `LIB-01`–`LIB-08`, `LIB-11` and `LIB-12` are resolved as shown; `LIB-01` is approved with the Task Manager modification and `LIB-05` with the last-reference clarification. `LIB-09` remains deferred, and `LIB-13`–`LIB-15` remain dependent on later decisions. No approval extends beyond the gate record.

| ID | Decision | Status | Why it matters |
|---|---|---|---|
| LIB-01 | Exact `TASK_PARTICIPANTS` electorate and multiple-task semantics | **APPROVED (`LIB-L0-03C`, modified: add Task Manager; L1b only)** | Creator ∪ Active Assignees ∪ Task Manager; union; immediate revocation; reviewers/approvers/project members excluded. |
| LIB-02 | Category taxonomy: fixed enum vs workspace-custom categories | **APPROVED (`LIB-L0-01`)** | Fixed system enum; `PAPER` only in L1. |
| LIB-03 | Resource ownership: creator vs Workspace; transfer on departure | **APPROVED (`LIB-L0-02A`/`02D`)** | Creator/importer owner; attribution survives; per-scope departure policy. |
| LIB-04 | Who may edit metadata, Topics, category, and access scope | **APPROVED (`LIB-L0-02B`/`02C`)** | Owner + admin for `WORKSPACE`; owner-only scope changes; no admin override on private. |
| LIB-05 | Archive vs hard delete; dependency/retention policy | **APPROVED (`LIB-L0-04A`/`04B`; 04B clarified)** | Archive only; D-26 preserved; last-reference fallback preserves stored scope, no auto `PRIVATE`. |
| LIB-06 | Task/Project reference cardinality and removal history | **APPROVED (`LIB-L0-05A`/`05C`)** | Many-to-many; append-only soft history. |
| LIB-07 | Whether Project reference unifies with `WorkspacePaper.projectId` | **APPROVED (`LIB-L0-05B`)** | Retain as distinct in L1. |
| LIB-08 | Non-PDF formats and extraction/reader support | **APPROVED (`LIB-L0-06`)** | PDF paper-backed only in L1; non-paper deferred to L2. |
| LIB-09 | Cover asset storage/derivation | **DEFERRED (L1.5)** | Must remain derived and private. |
| LIB-10 | Whether all existing papers become LibraryResources | **APPROVED as L1 technical (`LIB-L0-08`)** | One `PAPER` resource per `WorkspacePaper`; `WORKSPACE` access. |
| LIB-11 | Topic-link migration path | **ENGINEERING SIGNED OFF (`LIB-L0-07`)** | Reuse `WorkspacePaperTopic` in L1; defer `LibraryResourceTopic` to L2. |
| LIB-12 | Resource access on archived Workspace / archived resource | **APPROVED (`LIB-L0-03D`/`04A`)** | Archived Workspace read-only; archived resource read-only and readable per scope. |
| LIB-13 | Agent tool authorization and search-before-upload messaging | **DEPENDS ON D-47** | Must not leak unauthorized existence. |
| LIB-14 | Qdrant payload/collection strategy for resources | **DEPENDS ON D-38** | Derived index, not canonical. |
| LIB-15 | Memory promotion from Library context | **DEPENDS ON D-43/D-44** | No automatic global memory. |

---

## 13. Phased implementation roadmap

> **L0 approved 2026-11-30.** The Product Owner approved the L0 decisions (with the Task Manager modification and last-reference clarification) and engineering signed off the technical decisions; see `RESEARCH_LIBRARY_L0_DECISION_GATE.md` §12. **Status update 2026-12-02: L1a-01–L1a-09 are implemented and verified for the WORKSPACE-only release; L1a-10 validation and the L1a-11 closure audit are complete.** L1a-11R.1 corrected the resolver to exact L0-02C and the Product Owner accepted the L1a-10 POST-HOC VALIDATION. **L1a is PASS for the WORKSPACE-only release.** PRIVATE remains blocked; TASK_PARTICIPANTS remains unavailable; L1b has not started. No phase below is authorized by this assessment alone. See `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md` §13.

### L0 — Product decisions and architecture freeze (APPROVED 2026-11-30)

- Resolved LIB-01, LIB-02, LIB-03, LIB-04, LIB-05, LIB-06, LIB-07, LIB-08, LIB-11, LIB-12.
- L1 launches paper-backed only.
- Target access resolver and denial behavior approved; access composition is a hard L1a prerequisite.
- No schema/runtime changes.

### L1 — Catalog, access, and reference foundation (L1a implemented and conditionally closed for WORKSPACE-only; L1b approved in principle, not started; can run parallel with T3-2)

- Add `LibraryResource`, category, access scope, owner/lifecycle, and Task/Project references. **Do not add `LibraryResourceTopic` in L1**; reuse `WorkspacePaperTopic` and defer the resource-generic link to L2.
- Backfill one `LibraryResource` per existing `WorkspacePaper` (`PAPER`, `WORKSPACE`, owner from active `importedById` or null).
- Reuse existing `Paper`/`WorkspacePaper`/`Document`/`DocumentVersion`/`PaperFile` for paper-backed resources.
- Add Library list/detail/read surfaces for paper-backed resources; cover generation remains L1.5.
- Add access resolver and tests for `WORKSPACE`/`PRIVATE`; apply it across every saved-paper surface (Papers, Annotations, Topics, Projects, Retrieval, Activity, Files). If that composition is incomplete, ship `WORKSPACE` only.
- Add Task/Project reference APIs/UI without copying content.
- **L1b:** activate `TASK_PARTICIPANTS` only after L1a is verified; eligible set is Creator ∪ Active Assignees ∪ Task Manager; reviewers/approvers/project members excluded; request-time revocation. `TASK_PARTICIPANTS` remains unavailable until L1b is complete.
- Do not enable non-paper document extraction yet.

**L1a closure status (2026-12-02):** L1a-01–L1a-09 are implemented; L1a-10 was validated by the L1a-11 audit and accepted as POST-HOC VALIDATION; L1a-11R.1 corrected the L0-02C resolver rule and reran the authorization/security suites. The L1a-11 report records **PASS** for the WORKSPACE-only release. WORKSPACE is the only release scope. PRIVATE is blocked and TASK_PARTICIPANTS is not implemented. L1b has not started and requires the prerequisites in `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md` §9.

### L1.5 — First-page covers and metadata search (after L1)

- Derived cover generation/cache from the active PDF.
- Server-side category/Topic/access filters, cursor pagination.
- Full-text search only over existing `PaperFileExtract`; clearly label it as not page-aware.

### L2 — Resource-aware document anchor (after T3-2/T3-3; before non-paper extraction)

- Generalize `Document`, `DocumentVersion`, `PaperFile`, `PaperFileExtract` with `libraryResourceId`.
- Backfill and verify existing paper-backed rows; preserve T3-1 Paper identity for paper resources.
- Enable non-paper resources through the same document/version/file/extraction pipeline.
- Add format support and reader/search behavior for books/reports/datasets/documentation.
- This is the high-risk migration; do not combine it with L1.

### L3 — Hierarchy-aware Library retrieval and Agent tools (after T3-7/T3-8 and 3H)

- Library search/outline/retrieve/ask tools over authorized resources.
- Hierarchical evidence retrieval, citations, and source-grounded answers.
- Qdrant indexing after D-38; PostgreSQL remains canonical.
- Agent memory boundaries per D-43/D-44; tool authorization per D-47.

### L4 — Task/Project participant semantics (superseded by L1b for `TASK_PARTICIPANTS`)

- `TASK_PARTICIPANTS` semantics are approved and move to L1b; L4 retains only future participant-model extensions if separately approved.
- Do not re-open the approved L1b eligible set without a new Product Owner decision.

---

## 14. Recommendation: when should Library implementation begin relative to Phase 3?

**Recommended answer:**

1. **L0 is approved (2026-11-30).** The product decisions and access/category/lifecycle model are independent of extraction and did not wait for T3-2.
2. **Begin L1a (paper-backed catalog/access/references) in parallel with T3-2, after final review of the updated gate.** It uses the existing paper library and T3-1 tenancy, does not require extraction, and delivers an independent Library users can browse/read/reference. Access composition is a hard gate for `PRIVATE`.
3. **Do not begin L2 (non-paper content) before T3-2/T3-3.** Generalizing `Document`/`PaperFile` before the extraction/version contract is frozen risks a second pipeline or a premature schema that T3-2/T3-3 must undo.
4. **Do not begin Agent Library integration before T3-7/T3-8 and Phase 3H.** The Agent needs authorized, page-aware evidence and citations; the current paper chat is not a substitute.
5. **`TASK_PARTICIPANTS` is approved for L1b but remains unavailable until implemented and verified.** Do not expose it as a functional scope before then.

This gives the Library an independent product start without competing with the Phase 3 critical path, while keeping one canonical document architecture.

---

## 15. Files inspected

Representative implementation files:

- `apps/web/app/(dashboard)/library/page.tsx`
- `apps/web/components/library-search.tsx`
- `apps/web/components/paper-upload-form.tsx`
- `apps/web/app/api/papers/route.ts`
- `apps/web/app/api/papers/[paperId]/save/route.ts`
- `apps/web/app/api/papers/[paperId]/file/route.ts`
- `apps/web/app/api/papers/[paperId]/proxy-pdf/route.ts`
- `apps/web/app/api/papers/[paperId]/download/route.ts`
- `apps/web/app/api/papers/[paperId]/chat/route.ts`
- `apps/web/app/api/papers/[paperId]/analyze/route.ts`
- `apps/web/app/api/w/[workspaceId]/files/route.ts`
- `apps/web/app/api/w/[workspaceId]/files/[fileId]/route.ts`
- `apps/web/app/api/w/[workspaceId]/retrieval/route.ts`
- `apps/web/lib/paper-access.ts`
- `apps/web/lib/private-storage.ts`
- `apps/web/lib/paper-text.ts`
- `apps/web/lib/pdf-snapshot.ts`
- `apps/web/lib/pdf-extract.ts`
- `apps/web/lib/library-dedup.ts`
- `apps/web/lib/retrieval.ts`
- `apps/web/lib/workspace-context.ts`
- `apps/web/lib/api-workspace.ts`
- `apps/web/components/paper-workspace.tsx`
- `apps/web/components/pdf-annotator.tsx`
- `apps/web/components/pdf-reader.tsx`
- `apps/web/components/paper-preview.tsx`
- `apps/web/components/paper-chat.tsx`
- `packages/db/prisma/schema.prisma`
- `packages/core/src/permissions.ts`
- `docs/architecture/T3-1-IMPLEMENTATION-REPORT.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/DOCUMENT_INTELLIGENCE.md`
- `docs/architecture/AGENT_RUNTIME_ARCHITECTURE.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`

---

## 16. Final assessment report

### Findings

- The current Library is **paper-only**, not a general resource repository.
- It has **no `LibraryResource`, category, resource access scope, task/project resource reference, cover, or Agent integration**.
- It does have reusable foundations: `Paper` global identity, `WorkspacePaper` Workspace entry, private `PaperFile` bytes, `Document`/`DocumentVersion` tenancy, canonical Topics, labels, projects, PDF reader/annotator, and a partial retrieval substrate.
- The approved access scopes and category requirement are **not implemented**.
- The existing document layer is **paper-bound**; it can be reused for paper-backed resources immediately but must be generalized for non-paper resources.
- A second document-storage/extraction architecture is **not recommended and should be rejected**.

### Open decisions

**Resolved 2026-11-30** in `RESEARCH_LIBRARY_L0_DECISION_GATE.md` §12: category taxonomy, ownership/access administration, lifecycle/deletion, Task/Project reference cardinality, Project-filing unification, non-PDF format scope, and `TASK_PARTICIPANTS` semantics (with the Task Manager modification). `LIB-09` cover assets and `LIB-13`–`LIB-15` remain deferred/dependent. The L1a access-composition checklist is a release gate; the L1b Task Manager representation is an engineering design still to be finalized. See §12.

### Dependencies

- L1a depends on the L0 approvals (recorded 2026-11-30), the existing T3-1 tenancy, and complete access composition across saved-paper surfaces.
- L1b depends on L1a plus the approved Task Manager representation; `TASK_PARTICIPANTS` remains unavailable until implemented and verified.
- L2 depends on T3-2/T3-3 (extraction/version/chunk contract).
- L3 depends on T3-7/T3-8, Phase 3H, Phase 4 citations, D-38, D-43/D-44, D-47, and the Agent Runtime.
- `TASK_PARTICIPANTS` no longer depends on a new product decision; it depends on L1a/L1b implementation and verification.

### Recommendation

Start L1a as an independent capability in parallel with T3-2, after final review of the updated gate. Defer non-paper document support until the Phase 3 extraction substrate is stable, and defer Agent Library tools until hierarchy-aware retrieval and citations exist. Do not fork the document pipeline. Do not expose `PRIVATE`/`TASK_PARTICIPANTS` until their access composition and revocation behavior are verified.

### No implementation changes

This update and the assessment are documentation only. No Prisma schema, migration, API, UI, worker, Qdrant, Agent, or existing Library data was modified. No Git staging, commit, push, reset, clean, stash, rebase, or destructive checkout was performed. Implementation has not started.
