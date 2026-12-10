# M6 — Retrieval User Workflow

**Status:** Implemented
**Date:** 2026-12-11
**Integration branch:** `main`
**Baseline:** `7836a3f` (M5 delivered)

This document describes the end-to-end research workflow M6 connects: adding
material, making it searchable, retrieving evidence, inspecting its canonical
source, and using that evidence in an existing research activity.

It is a product/integration document. The retrieval ranking, dense payload,
pagination and embedding-service contracts remain the M1–M5 contracts and are
not restated in full here.

---

## 1. Intended user journey

```text
Workspace
  → Library (upload PDF / import URL or arXiv)
  → Processing status (extraction, then search indexing)
  → Search (workspace / project / paper scope)
  → Result (excerpt + canonical citation)
  → Open source at the cited page
  → Save an evidence note into the paper's discussion
```

Each stage uses an existing product concept. M6 adds no new entity, no second
retrieval pipeline and no new authorization model.

---

## 2. Ingestion to retrieval flow

| Step | Canonical record | Where it surfaces |
|---|---|---|
| Upload / URL import | `Paper`, `WorkspacePaper`, `LibraryResource` | Library + paper page |
| Document registration | `Document`, `DocumentVersion` | Processing badge |
| Extraction | `ExtractionRun`, `ExtractedPage`, `ExtractionBlock` | Processing badge |
| Chunking | `ChunkSet`, `DocumentChunk` | Processing badge |
| Embedding planning | `EmbeddingGeneration`, outbox task | Processing badge |
| Embedding delivery | `Embedding` rows, Qdrant points | Processing badge |
| Retrieval | revalidated `DocumentChunk` + citation | Search page |

PostgreSQL remains canonical. Qdrant remains derived and is never trusted for
authorization or citation metadata.

---

## 3. Processing states

The product shows two independent facts:

1. **Extraction state** — `NONE`, `QUEUED`, `PROCESSING`, `READY`,
   `NO_EXTRACTABLE_TEXT`, `FAILED`, `REPROCESSING`.
2. **Search-readiness** — derived from the existing `EmbeddingGeneration`
   summary:
   - `Searchable` — generation `READY` and current for the active chunk set;
   - `Indexing for search…` — `PENDING` / `EMBEDDING` / `SYNC_PENDING` /
     `SYNCING`, with chunk progress;
   - `Search indexing failed` — generation `FAILED`;
   - `Not indexed for search` — no generation (or `SUPERSEDED`);
   - `Search index is for an older version` — `READY` but not current.

A document is **not** labelled searchable merely because upload succeeded, and
a usable extracted version stays readable even while a newer attempt fails. No
new status column was introduced.

Unsupported or text-less documents terminate as `NO_EXTRACTABLE_TEXT`; they do
not remain indefinitely `PROCESSING`.

---

## 4. Retrieval interface

### 4.1 API

`POST /api/w/{workspaceId}/retrieval/v2`

```json
{
  "scope": "workspace | project | paper",
  "scopeId": "required for project/paper",
  "query": "text",
  "limit": 10,
  "cursor": "opaque signed cursor",
  "filters": {
    "paperIds": ["..."],
    "pageRange": { "from": 1, "to": 5 },
    "blockKinds": ["PARAGRAPH"]
  }
}
```

The response is schema version 2 (M4). Each item contains the excerpt, paper,
document, document version, page/end page, section path, block kind, retrieval
channel, RRF score and a typed `citation`.

### 4.2 UI scopes

| Scope | Source of options | Authorization |
|---|---|---|
| Workspace | none (all authorized papers) | server-resolved |
| Project | active projects from `listProjects` | server re-check |
| Paper | bounded visible library papers | server re-check |

The UI never sends an unauthorized paper/project id and never treats a
client-side option as authorization. The route resolves the Workspace and the
service re-resolves the authorized paper set on every request.

### 4.3 States

- **Loading** — skeleton, `aria-busy`.
- **Results** — ordered list, stable M4 ordering.
- **Empty** — explicit “No matching passages” with guidance.
- **Pagination** — “Load more” appends using `pagination.nextCursor`; an
  invalid/tampered cursor is rejected by the API and shown as a safe message.
- **Coverage** — partial dense coverage and scope truncation are surfaced.
- **Degradation** — dense unavailability is stated; lexical results remain.
- **Errors** — mapped from the M1–M4 error codes; raw server text, SQL, hosts
  and secrets are never rendered.

---

## 5. Citation to source navigation

Every result carries the canonical M4 citation. M6 adds only a bounded URL:

```text
/papers/{paperId}?from=search&page={citation.locator.pageNumber}
```

The paper page parses `page` with `parsePositivePage` (positive integer only)
and passes it to the existing reader. After the PDF document loads (signalled
by outline extraction, which always resolves), the reader scrolls to that page
once. An invalid or absent page is ignored.

No highlight, section or geometry is fabricated. When `citation.geometry.status`
is `missing` or `invalid`, the UI still offers page-level navigation and never
draws a mark. The unpdf fallback emits page-wide blocks, so a chunk bbox is not
a precise text selection; M6 deliberately does not auto-create annotations from
it.

---

## 6. Research activity integration

From a result the researcher can:

1. **Open source** — the canonical paper at the cited page.
2. **Copy reference** — paper title + page.
3. **Save evidence** — create an evidence note in the paper's existing
   Discussion activity.

The evidence note uses the existing endpoint:

```text
POST /api/papers/{paperId}/comments
{ "body": "...", "pageNumber": 3, "quotedText": "<canonical excerpt, ≤4000 chars>" }
```

- It is a paper-level comment (`annotationId = null`), workspace-visible under
  the existing visibility rules.
- It is authorized by `canMutatePaperForUser`; a foreign/private/inaccessible
  paper is a uniform 404.
- The page badge and quoted text are rendered by the existing comment panel.
- No new task manager, paper entity or annotation type is introduced.

Annotations remain the right primitive for precise text selection made in the
reader. M6 does not synthesize a selection from retrieval geometry.

---

## 7. API and data relationships

```text
Workspace
  ├─ LibraryResource ── WorkspacePaper ── Paper
  │        └─ Document ── DocumentVersion ── ExtractionRun
  │                              └─ ChunkSet ── DocumentChunk
  │                                              └─ Embedding (canonical)
  │                                              └─ Qdrant point (derived)
  ├─ Project ── WorkspacePaper
  ├─ Topic ── WorkspacePaper
  ├─ ResearchTask ── TaskDeliverable ── Paper/Topic/Annotation
  ├─ JourneyPath ── JourneyPathNode ── Paper/Task/Topic/Report/Finding
  └─ Comment (paper-level evidence note: pageNumber + quotedText)
```

Retrieval reads `DocumentChunk` through the canonical revalidation path and
never reads Qdrant for citation fields.

---

## 8. Authorization

- Workspace isolation is enforced by `getWorkspaceContext` /
  `resolveApiWorkspace` and by the retrieval service.
- Paper visibility (`WORKSPACE` vs `PRIVATE`, archived state) is resolved by
  the existing library-access predicates.
- Retrieval scope is authorized server-side; a client cannot widen it.
- A result never grants access to a paper. Opening the source re-checks access
  in the paper page.
- A citation never reveals inaccessible content; it is built only from a
  canonically revalidated chunk.
- The evidence note mutation re-checks `canMutatePaperForUser`.

---

## 9. Known limitations

1. Page navigation requires a readable PDF; a paper without stored bytes still
   opens, but there is no page to scroll to.
2. M6 does not auto-create precise annotations from chunk geometry (see §5).
3. The search page uses the session Workspace, consistent with Library, Topics
   and Reports. It is not a cross-workspace global search.
4. Dense coverage depends on the M5 embedding service and Qdrant being
   configured; without them the page still works lexically and says so.
5. No semantic-quality benchmark is part of M6.
