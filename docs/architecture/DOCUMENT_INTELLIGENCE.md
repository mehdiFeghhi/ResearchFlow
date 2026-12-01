# Document Intelligence — PDF Processing Pipeline

**Status:** Proposed design (no implementation)
**Scope:** How a PDF becomes page- and region-aware, chunked, embedded, and verifiable.
**Companion docs:** `DATA_MODEL.md` (entities), `AI_RAG_ARCHITECTURE.md` (retrieval), `ARCHITECTURAL_DECISIONS.md` (ADR-002 Docling sidecar, ADR-003 queue, ADR-008 PaperFile compatibility).

---

## 1. Goals and non-goals

**Goals**
1. Extract structured, layout-aware content (text blocks, headings, tables, figures) with **page provenance** and **page-relative coordinates**.
2. Keep every extracted span connected to its original PDF bytes (pinned snapshot), so citations are verifiable.
3. Chunk page-preservingly into retrieval units that carry their own provenance.
4. Generate embeddings and persist them tenant-scoped for hybrid search.
5. Support reprocessing and versioning without destroying prior results.
6. Replace the flat `unpdf(mergePages:true)` cache **gracefully**, keeping it as a fallback.

**Non-goals**
- **Do not trust Docling's bboxes as exact highlight coordinates.** They are layout-model estimates. See §4.
- No OCR quality guarantees for scanned papers in v1 (Docling handles them best-effort).
- No document-format expansion beyond PDF in v1.

---

## 2. Why change the current extractor

Verified current state:
- `pdf-extract.ts` → `unpdf.extractText(pdf, { mergePages: true })` — a single flat string.
- `paper-text.ts` caches it in `PaperFileExtract.textContent` (100k-char cap) with a 4-channel fetch chain: cache → object storage → `blobUrl` → arXiv.
- Page boundaries, bboxes, tables, and headings are **destroyed** — a citation that names a page/region is impossible.

Keeping `unpdf` as a fallback is essential (chat must work while extraction is pending/failed), but it cannot be the source for verifiable citations.

---

## 3. Pipeline stages

```
Upload → Validate → Store (content-addressed) → Enqueue extract → [worker]
  → Download bytes → Docling /convert → Normalize to DocumentBlocks
  → Persist (page + bbox + sectionPath + tables) → Enqueue chunk → [worker]
  → Chunk (page-preserving) → Persist DocumentChunks + tsvector → Enqueue embed → [worker]
  → Embed (per workspace) → Persist Embeddings (pgvector) → mark DocumentVersion ready
```

Each stage is a separate `ExtractionJob` row (`extract` | `chunk` | `embed`) with its own claim/lock, retry, and idempotency key. The app never blocks on any of them.

### Stage 1 — Upload and validation (`web`)

**Routes:** `POST /api/papers` (multipart `pdf` **or** JSON `{ url }`).

Validation (extend the existing `validatePdfUpload` in `packages/core`):
- Extension `.pdf` **and** `contentType === "application/pdf"` (existing).
- Byte length ≤ `MAX_PDF_UPLOAD_MB` (existing, default 50 MB).
- **NEW:** promote the `%PDF` magic-byte check from `pdf-snapshot.ts` (`looksLikePdf`) into `core` and apply it to *both* direct uploads and URL downloads (currently the direct-upload path checks only extension/contentType — a real gap).
- **NEW:** page-count cap (e.g. ≤ 200) after a lightweight parse, to bound Docling cost.
- **NEW:** SSRF guard on the `{ url }` path — resolve DNS, reject loopback/RFC1918/link-local/metadata/CGNAT/IPv6-ULA, re-check on every redirect hop, require `https://` (generalize the existing LLM-test guard). See `SECURITY_DESIGN.md` §3.
- `zod.safeParse` on all bodies → 400 on malformed input (replaces raw `.parse`).

### Stage 2 — Secure file storage (`web`)

- Compute `sha256` of the validated bytes.
- Build a **content-addressed** key via the existing `createPdfObjectKey({ workspaceId, paperId, sha256 })`: `workspaces/{ws}/papers/{paper}/files/{sha256}.pdf`.
- `putPdfObject` (S3/MinIO). Private bucket; served only through `file` / `proxy-pdf` / `download` routes.
- Create in **one transaction**: `Paper` (dedup via existing `@@unique`), `WorkspacePaper`, `PaperFile`, `Document`, `DocumentVersion(v1, status=pending)`, and the first `ExtractionJob(type=extract)`.
- Respond `201 { paperId, extractionStatus: "pending" }` immediately.

Why content-addressed: identical PDFs from different workspaces resolve to the same bytes; Docling extraction is cached by `sha256` (Stage 4), so we never pay twice for the same content.

### Stage 3 — Background job creation (`web`)

- `ExtractionJob` insert is idempotent via `@@unique([documentVersionId, type, workspaceId])`.
- Enqueue into the Postgres queue (ADR-003) in the same transaction as the domain rows — enqueue cannot be lost by a crash after commit.
- Job payload: `{ extractionJobId }`. The worker loads the full job from the DB; the queue carries no business data.

### Stage 4 — Docling extraction (`worker` → sidecar)

- Worker claims the job (`lockedAt`/`status` conditional update, 10-min stale lock), sets `status=running`, `startedAt`.
- Downloads bytes from object storage via `getPdfObject`.
- **Cache check:** if another `DocumentVersion` with the same `sha256` already has a `ready` extraction, reuse its structured output (copy blocks/chunk metadata) instead of calling Docling — content-addressed dedup.
- `POST /convert` to the sidecar (private network, `AbortSignal.timeout`, bounded body size):
  - Request: PDF bytes + options (`to_formats: ["json"]`, `image_export_mode` for figure thumbnails, page-accurate segmentation).
  - Response: Docling JSON containing a document tree with, per item: `kind` (text/table/picture/section header/list/code), `text`, `page` (`page_no`), `bbox` (`{l,t,r,b}` in **top-left-origin PDF points**), `level` (heading depth), `rows/cols` (tables), `caption`.
- **Sidecar contract:** stateless; no DB, no auth of users, no persistence. It is reachable only from the worker network. (ADR-002.)

### Stage 5 — Structured representation and persistence (`worker`)

Normalize Docling output into `DocumentChunk` rows (the `DocumentBlock` concept is represented by `DocumentChunk.blockKind` + `bbox`, so we keep one table — see DATA_MODEL §4.4):

| Docling item | Stored as | Notes |
|---|---|---|
| section header | `blockKind=heading`, `sectionPath` updated | builds the breadcrumb for descendants |
| paragraph / list item / code | `blockKind=paragraph/list/code` | `text`, `pageNumber`, `bbox`, `sectionPath` |
| table | `blockKind=table` | `text` = serialized rows; `bbox` from the table region; kept atomic in chunking |
| picture | `blockKind=figure` | `text` = caption only; figure image stored as a derived blob, referenced separately |

Persist `pageNumber`, `endPage`, `bbox`, `sectionPath`, `charStart/charEnd` on every row. Set `DocumentVersion.status=processing → ready`, `extractionJob.status=succeeded`, `finishedAt`, and record `extractor` (e.g. `docling@2.x`).
On failure: `status=failed`, `lastError` (truncated, no secrets), retry with backoff until `dead` (max 5 attempts). The UI keeps showing the `unpdf` text meanwhile.

### Stage 6 — Page-level provenance

Every extracted span carries:
- `pageNumber` (1-based) — **always present**;
- `bbox` — page-relative rect `{x,y,w,h}` in PDF points (top-left origin, normalized from Docling's `{l,t,r,b}`);
- `sectionPath` — heading breadcrumb for display and metadata filtering;
- `charStart/charEnd` — offsets within the source block, for precise text-span highlighting.

Snapshot pinning is the foundation of verifiability: `lib/pdf-snapshot.ts` already pins PDF bytes when a paper is saved. `Annotation.position` (a `ScaledPosition`) is only valid against *those* bytes — the same is now true of `DocumentChunk.bbox`. If bytes drift, both annotations and citations break; the existing pinning/pruning rule protects both.

### Stage 7 — Table and section extraction

- **Tables:** Docling's table structure (rows/cols) is serialized into `DocumentChunk.text` (Markdown table) with `blockKind=table`. Chunking keeps the whole table atomic when it fits the token budget; oversized tables are split by row with the header repeated on each piece, and each piece inherits the table `bbox`. This preserves tabular meaning for retrieval.
- **Sections:** heading items maintain a running `sectionPath` stack. Descendant chunks inherit it, enabling metadata filters like `sectionPath startsWith "4.2"` and citation labels like "p.12 · §4.2 Methodology".

### Stage 8 — Chunking (page-preserving)

Rules (implemented as a pure function in `packages/core`, unit-tested — Prisma-free):
1. Iterate `DocumentChunk` source blocks in document order.
2. **Never split a block across a page boundary** unless the source block itself spans pages (record `pageNumber` and `endPage` when it does).
3. Target ~512 tokens, ~64-token overlap; split long paragraphs at sentence boundaries.
4. Tables: atomic if ≤ budget; else split by row with repeated header.
5. Headings: attach to the following chunk as a prefix (so answers can cite "§4.2") rather than standing alone.
6. Carry `pageNumber`, `bbox`, `sectionPath`, `charStart/charEnd` onto each produced chunk.
7. Maintain `ord` for deterministic rebuilds.

Output: a new set of `DocumentChunk` rows for the `DocumentVersion`. On re-chunking, a new `DocumentVersion` (or a new `extractionJobId` generation) is created and the "active" set flips atomically — old chunks are kept until the new set is `ready`, then pruned.

### Stage 9 — Embedding generation (per workspace)

- Triggered when (a) a chunk set becomes `ready` and the paper is in one or more workspaces, or (b) a paper is saved into a new workspace.
- One `Embedding` job per `(documentVersion, workspace)` (idempotency unique key).
- Worker batches chunks and calls the workspace's OpenAI-compatible `/embeddings` endpoint via `llm.ts`/`resolveLlmConfig` (with `embeddingModel` override). Most configured providers support `/embeddings`; where they do not, the **lexical-only fallback** applies (no dense vectors, BM25/tsvector retrieval still works — see `AI_RAG_ARCHITECTURE.md` §4).
- Store `vector`, `model`, `dimensions` on `Embedding` (`@@unique([workspaceId, chunkId, model])`).
- Add a `tsvector` (`searchVector`) to `DocumentChunk` for the lexical half — generated/maintained in the same transaction, GIN-indexed.

### Stage 10 — Persistence cutover

- Once `extract → chunk → embed` all succeed, `DocumentVersion.status = ready` and `Document.currentVersionId` flips to it atomically.
- Retrieval always reads the *current* version, so a rebuild is invisible to users until complete.
- `PaperFileExtract` (legacy flat cache) is retained as the chat fallback; `getPaperText` stays working unchanged for callers, now preferring structured text where available.

### Stage 11 — Reprocessing and version management

| Trigger | Action |
|---|---|
| Re-upload of a PDF with a new `sha256` | New `PaperFile` + new `DocumentVersion(vN)`; full pipeline; old version retained then pruned |
| Improved Docling version or chunking strategy | New `ExtractionJob` generation on the same version; new chunks; re-embed; atomic cutover |
| Embedding model changed for a workspace | New `Embedding` rows keyed by new `model`; old rows pruned after cutover |
| Embedding endpoint unavailable | `Embedding` job fails → lexical-only retrieval still serves chat; retry with backoff |

Every reprocess is idempotent and produces a new "generation" rather than mutating live data — a direct application of the codebase's first-writer-wins/seal discipline.

---

## 4. Coordinate fidelity — why Docling alone is not enough

**The core caveat:** Docling's `bbox` values come from a layout model. They are approximate — off by a few points on clean text, worse on multi-column layouts, rotated pages, scanned documents, or figures. Treating them as exact highlight rectangles will produce visibly wrong highlights.

**The proven primitive:** `pdf-annotator.tsx` renders highlights from a `ScaledPosition` (`{ boundingRect, rects, pageNumber, usePdfCoordinates }`), and `annotation-jump.spec.ts` proves scrolling to a far page and landing on the right region. Citations must reuse this path.

**Layered mitigation strategy:**

1. **Page accuracy is guaranteed; region accuracy is best-effort.** Every citation always carries `pageNumber`. Navigating to the correct page is reliable even when the rectangle is imperfect.
2. **Re-derive exact rects from the PDF text layer at render time.** pdfjs (`pdfjs-dist`, already a dependency) can locate the `quotedText` on `pageNumber` via `getTextContent()` and return precise glyph rects. The client builds a `ScaledPosition` from those rects — exact, independent of Docling's estimate. This is the same technique the highlighter uses for text selection.
3. **Fallback when the text layer can't locate the quote:** use the stored Docling `bbox` converted to a `ScaledPosition` (`usePdfCoordinates: true` with page dimensions), clearly a rectangular approximation.
4. **Fallback for scanned/no-text pages:** navigate to the page only and show a page-level highlight; do not claim an exact region.
5. **Verification store:** `quotedText` + `charStart/charEnd` + `bbox` + `pageNumber` are persisted on `Citation`, so any answer can be checked against the pinned PDF independently of the model's claim.
6. **E2E assertion:** a fixture test (extend `annotation-jump.spec.ts` patterns) asserts that a citation's `pageNumber` lands on the page containing its `quotedText`, and that the derived rect covers the quote. Tests use the existing multi-page fixture in `tests/fixtures/`.

**Rule:** never present a Docling bbox as an exact highlight. Always prefer text-layer-derived rects; degrade explicitly to page-level when text matching fails.

---

## 5. Failure handling and fallback matrix

| Failure | Behavior |
|---|---|
| Sidecar cold start / timeout | Retry with backoff; chat continues on `unpdf` text |
| Malformed Docling output | Job fails, `lastError` recorded; no partial cutover |
| Empty extraction (scanned PDF) | Mark `ready` with figure/caption blocks only; chat falls back to abstract/title |
| Embedding endpoint 429/5xx | `adaptive-pool.ts` handles 429; then retry; lexical retrieval still active |
| Object storage miss | 4-channel `loadPdfBytes` fallback (existing) tries `blobUrl`/arXiv |
| Byte drift vs. pinned snapshot | Citations/annotations may misalign; snapshot pinning prevents this by design |
| Queue backlog | `runAt` scheduling + concurrency limits per job type; UI shows `processing` |

---

## 6. Performance and cost controls

- **Cache by `sha256`** — identical PDFs extract once (content-addressed).
- **Bound concurrency** per job type in the worker (e.g. `extract: 2`, `chunk: 4`, `embed: 4`) to cap CPU/API cost.
- **Batch embeddings** (e.g. 64 chunks/request) to reduce calls.
- **Lazy backfill** — existing papers are not reprocessed in one migration; extraction happens on first open (or on first save), so cost spreads over time.
- **Cap PDF size and page count** at upload (Stage 1).

---

## 7. Testing strategy

- **Unit (`packages/core`, Vitest):** chunking boundaries, section-path propagation, table splitting, bbox normalization, citation-locator conversion, job idempotency keys.
- **Integration (`apps/worker`, Vitest + local Postgres):** claim/lock, retry/backoff, state transitions, cutover atomicity, dedup by `sha256`.
- **Contract:** sidecar `/convert` response schema validation (zod) against a fixed fixture; a test asserts every returned block has page + bbox.
- **E2E (Playwright, extends `annotation-jump.spec.ts`):** upload a multi-page fixture → wait for `ready` → ask a question → click a citation → verify the viewer lands on the correct page and highlights the quoted span.
- **Acceptance criterion:** "every answer carries ≥1 clickable citation that lands on the exact quoted page region in the pinned PDF" (`DEVELOPMENT_ROADMAP.md`, Phase 4).
