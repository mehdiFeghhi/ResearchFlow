# M4 — Scale-Safe Retrieval, Cursor Pagination and Typed Citation Contract

**Status:** Implemented
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Implementation branch:** `feat/m4-scale-safe-retrieval`
**Integration branch:** `main`
**Baseline:** `770f66c` (M1 + M2 + M3 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

This document is the M4 implementation contract. It describes only what the code
enforces. It does not approve a production embedding model.

---

## 1. Scope-safe retrieval

### 1.1 Authorization is unchanged

- Workspace is always server-derived from the authenticated route.
- Paper visibility still comes from the authoritative Library read resolver
  (`libraryResourceReadScopeWhere`, `canAccessPaperForUser`,
  `evaluateLibraryResourcePolicy`).
- `PRIVATE` remains owner-only; `TASK_PARTICIPANTS` remains fail-closed;
  archived resources keep the existing direct-paper-read policy.
- Qdrant filters remain optimizations. Every returned chunk is revalidated
  against canonical PostgreSQL on every page.

### 1.2 Bounded predicates

| Predicate | Bound |
|---|---|
| Authorized Workspace/Project papers | keyset pages of 100, operational ceiling 1,000 |
| Lexical SQL paper predicate | same 1,000-paper ceiling (not a `chunkSetId` list) |
| Dense Qdrant `paperId` / `embeddingGenerationId` | same 1,000-value ceiling |
| Eligibility `IN` queries | batched at 250 ids per statement |
| Lexical candidate depth | 100 |
| Dense search limit / validated depth | 200 / 100 |
| Fused page size | 1–50, default 10 |

The lexical SQL now filters on the server-resolved `DocumentVersion.paperId`
set. It still re-asserts:

- `Document.currentVersionId = DocumentChunk.documentVersionId`;
- `DocumentVersion.status = READY`;
- active chunk-set and active extraction-run pointers;
- `ChunkSet.status = READY` and matching run;
- `ExtractionRun.status = SUCCEEDED` and matching version.

Removing the `chunkSetId` list does not widen access: the SQL only returns
chunks whose current version, active chunk set, active run and successful run
all agree, and only for papers the scope resolver already authorized.

### 1.3 Ceiling behavior

Reaching the 1,000-paper ceiling is observable through
`retrieval.coverage.scope.complete = false` and the `scope-truncated`
degradation. It is never silent. An over-limit dense filter is rejected with
`invalid-request` rather than sent to Qdrant.

---

## 2. Cursor pagination

### 2.1 Position

Pagination operates on the **final fused ordering**, not independently on the
lexical and dense lists. A cursor is a keyset position in that ordering:

```text
RRF score desc, paperId asc, pageNumber asc, ord asc, chunkId asc
```

String comparisons are code-point comparisons, not locale-dependent
`localeCompare`, so the key is reproducible across processes.

The per-paper cap (5 for workspace/project scopes) is applied to the full fused
list **before** the cursor. Page 2 therefore sees the same cap decisions as page
1 and cannot reopen a capped item.

### 2.2 Cursor envelope

Opaque value:

```text
base64url(JSON({ v, b, k })) + "." + HMAC-SHA256(body, secret)
```

- `v` — cursor version (`1`);
- `b` — SHA-256 fingerprint of the request binding;
- `k` — `{ s: score, p: paperId, pg: pageNumber, o: ord, c: chunkId }`.

The binding covers:

- Workspace id;
- viewer id;
- scope kind and scope id;
- trimmed query;
- canonicalized filters (sorted/deduplicated `paperIds`, `pageRange`,
  sorted `blockKinds`).

The signing secret is `AUTH_SECRET` in production. If it is absent (unit tests,
local tools), a process-local ephemeral secret is used; it is never a
production fallback.

### 2.3 Validation and safety

| Condition | Behavior |
|---|---|
| Malformed / missing signature / tampered body | `400 INVALID_CURSOR` |
| Unknown cursor version | `400 INVALID_CURSOR` |
| Different Workspace, viewer, scope, query or filters | `400 INVALID_CURSOR` |
| Cursor length > 2,048 | `400 INVALID_CURSOR` at route and service |
| Cursor at end of fused list | `200` with `items: []`, `hasMore: false`, `nextCursor: null` |
| Repeated request with the same cursor | Returns the same page under stable data |
| Underlying data changed | Keyset may skip or repeat; see §2.5 |

A cursor never grants authorization. Even a valid cursor is revalidated through
the full eligibility, canonical and final-authorization pipeline on every page.

### 2.4 Response pagination

```json
{
  "pagination": {
    "limit": 10,
    "hasMore": true,
    "nextCursor": "opaque...",
    "window": {
      "lexicalDepth": 100,
      "denseDepth": 100,
      "truncated": false
    }
  }
}
```

`window.truncated = true` means a retrieval channel returned exactly its
configured depth and the fused list was exhausted. More canonical matches may
exist beyond the candidate window; the response does not claim completeness.
The `pagination-window-truncated` degradation is emitted in that case.

### 2.5 Consistency and invalidation

The cursor is stateless. It does **not** provide snapshot consistency.

- It is invalidated by a changed binding, `AUTH_SECRET` rotation, or a cursor
  version change.
- It has no time-based expiry; replaying it is safe because authorization is
  revalidated, but it may return a different page after data changes.
- If documents, chunks or embeddings change between pages, the keyset position
  may skip or repeat items. Clients must tolerate this and can restart from page
  1 for a consistent view.
- A cursor is never reusable across users or scopes.

### 2.6 Limits

- Page size 1–50, default 10.
- Candidate window: lexical 100, dense validated 100. A saturated window is
  reported, not hidden.
- Cursor length ≤ 2,048 characters.

---

## 3. Typed citation DTO

Each result item now carries `citation`, built only from the canonically
revalidated `CanonicalChunk`. No citation field comes from Qdrant payload.

```ts
type RetrievalV2Citation = {
  chunkId: string;
  paper: { id: string; title: string };
  document: { id: string };
  documentVersion: {
    id: string;
    version: number;
    current: true;
    sha256: string | null;
    pageCount: number | null;
  };
  extraction: {
    runId: string;
    chunkSetId: string;
    chunkerVersion: string;
    engine: string | null;
    engineVersion: string | null;
  };
  locator: {
    pageNumber: number;
    endPage: number;
    pageRange: { from: number; to: number };
    pages: Array<{
      pageNumber: number;
      widthPt: number | null;
      heightPt: number | null;
      rotation: 0 | 90 | 180 | 270 | null;
      textSource: PageTextSource | null;
    }>;
    pagesComplete: boolean;
  };
  geometry: {
    bbox: { x: number; y: number; w: number; h: number } | null;
    status: "available" | "missing" | "invalid";
    coordinateSystem: "pdf-points-top-left-unrotated";
  };
  section: {
    path: string | null;
    headingLevel: number | null;
  };
};
```

### 3.1 Canonical sources

| Field | Source |
|---|---|
| `chunkId`, page, block, offsets, section path | `DocumentChunk` |
| `paper.id`, `paper.title` | `Document` / `Paper` through the canonical chunk row |
| `documentVersion` | `DocumentVersion` (current, READY) |
| `documentVersion.sha256`, `pageCount` | `DocumentVersion` / pinned `PaperFile` |
| `extraction.runId` | `DocumentChunk.extractionRunId` / `ChunkSet` |
| `extraction.chunkerVersion` | `ChunkSet.chunkerVersion` |
| `extraction.engine`, `engineVersion` | active `ExtractionRun` |
| page dimensions, rotation, text source | `ExtractedPage` for the chunk's run |
| geometry | canonical `DocumentChunk.bbox` |

### 3.2 Geometry rules

- Coordinates are PDF points.
- Origin is the top-left corner of the **unrotated** page.
- The canonical bbox shape is `{ x, y, w, h }`, matching
  `ExtractionBlock.bbox` / `DocumentChunk.bbox`.
- `w <= 0` or `h <= 0`, non-finite numbers, arrays and malformed objects are
  `status = "invalid"` and `bbox = null`.
- A missing bbox is `status = "missing"` and `bbox = null`.
- Missing geometry never invalidates an otherwise valid textual citation.
- Only rotations `0`, `90`, `180`, `270` are represented. Any other value is
  `null`, not coerced.
- Non-positive page dimensions are `null`, not fabricated.
- Current T3-3 chunking writes single-page chunks. `pagesComplete` is true only
  when the whole page range is known. A future multi-page chunk reports
  `pagesComplete = false` rather than pretending the missing pages exist.

### 3.3 Section identity

`DocumentChunk` persists a display `sectionPath` but no structured heading id or
depth. The DTO exposes `section.path` and `section.headingLevel = null` so
callers do not infer a structure that PostgreSQL does not store.

### 3.4 Version and currentness

- A citation always identifies the current `DocumentVersion` and its immutable
  `sha256`.
- A stale chunk, superseded version, inactive chunk set, failed extraction run,
  non-`UPSERTED` embedding, or unauthorized paper is dropped before citation
  construction. It can never appear in `items`.
- Document-version and extraction-run mismatches are rejected by canonical
  validation; they are not repaired or guessed.

---

## 4. Response schema

`RETRIEVAL_V2_SCHEMA_VERSION` is now `2`. The change is additive:

- `pagination` is new;
- `items[].citation` is new;
- existing flat item fields remain;
- `items[].bbox` is now the validated `{ x, y, w, h }` shape or `null`.

Clients must tolerate unknown fields. A `1` client that ignores `pagination` and
`citation` still receives the previous flat fields.

---

## 5. Failure and degradation semantics

| Event | Behavior |
|---|---|
| Invalid cursor | `400 INVALID_CURSOR`, no database or Qdrant work |
| Empty page past the fused list | `200`, empty `items`, `hasMore=false` |
| Lexical channel unavailable | Dense-only result, `lexical-unavailable` |
| Dense channel unavailable | Lexical-only result, dense degradation code |
| Both channels unavailable before deadline | `503 RETRIEVAL_UNAVAILABLE` |
| Overall deadline exceeded | `504 RETRIEVAL_TIMEOUT` |
| Candidate window saturated at end | `pagination-window-truncated` |
| Scope ceiling reached | `scope-truncated`, `coverage.scope.complete=false` |
| Qdrant filter over ceiling | Dense channel fails closed (`invalid-request`) |

Retrieval failures never become a successful empty result. An empty page is
distinguishable from a degraded channel by `retrieval.degraded` and
`retrieval.mode`.

---

## 6. Local environment inventory (summary)

Full evidence is in `docs/architecture/audits/M4-EXECUTION-LOG.md`.

- Embedding model available locally: `BAAI/bge-m3` at
  `/home/mehd/models/bge-m3`, revision
  `5617a9f61b028005a4858fdac845db406aefb181`, 1,024 dimensions, CLS pooling,
  L2 normalization, max sequence length 8,192, XLM-RoBERTa multilingual.
- Runtime available without download: `sentence-transformers` + `torch` in an
  existing local virtual environment.
- Qdrant: no persistent local installation was found. M4 uses a disposable
  Qdrant `1.16.3` binary for integration testing; the `1.20.3` binary requires a
  newer GLIBC than this host. It does not modify any user collection.
- The production embedding model remains **BLOCKED**; this local model is
  evaluation evidence, not a production approval.

---

## 7. Non-goals

- No frontend redesign.
- No OCR change.
- No historical backfill.
- No new authorization subsystem.
- No rate limiter.
- No snapshot-consistent pagination claim.
- No production embedding-model approval.
