# Document Intelligence — PDF Processing Pipeline

**Status:** Proposed design (hierarchy/enrichment/indexing not implemented), extended by the approved 2026-11-30 hierarchical paper-intelligence requirement. The only Phase 3 implementation is the T3-1 Workspace-owned document tenancy schema; extraction, chunking, embeddings and Qdrant are not implemented.
**T3-4a status addendum (2026-12-10):** T3-1/T3-2/T3-3 and the T3-4a page-aware `unpdf` worker + Docling `STRUCTURED` parser are implemented. **Document Intelligence V1 is direct-text only.** OCR, VLM OCR and scanned/image-only PDFs are out of scope: there is no OCR strategy, OCR fallback or OCR retry path. A document with no usable direct text terminates as `NO_EXTRACTABLE_TEXT`. Embeddings, Qdrant, hybrid retrieval and citations remain unimplemented; see `T3-4A-OCR-INTEGRATION-IMPLEMENTATION-REPORT.md` for historical context.
**Scope:** How a PDF becomes page- and region-aware, structurally represented, hierarchically enriched, chunked/represented, embedded, indexed and verifiable.
**Companion docs:** `DATA_MODEL.md` (entities and §12 proposed hierarchy/agent models), `AI_RAG_ARCHITECTURE.md` (retrieval), `QDRANT_ALIGNMENT.md` (vector store and derived-index responsibilities), `AGENT_RUNTIME_ARCHITECTURE.md` (agent tools), `ARCHITECTURAL_DECISIONS.md` (ADR-002 Docling sidecar, ADR-003 queue, ADR-008 PaperFile compatibility, ADR-029–ADR-032).

> **Phase 3 decision status (2026-11-30):** this is design input. **T3-1 added the Workspace-owned document tenancy schema only**; extraction, page-aware persistence, chunking, embeddings and Qdrant remain unimplemented. Two corrections are authoritative for Phase 3:
> 1. **Document representations are Workspace-owned** (**D-22 APPROVED**, Product Owner, 2026-11-30; confirms D-06c). The Stage 4 `sha256` cross-Workspace extraction reuse is **prohibited**; extraction reuse is workspace-local only. See `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §4 and P0 §0D.2.
> 2. `ExtractionJob` is not a second queue; reuse `BackgroundTask` plus a domain `ExtractionRun` (**D-28 remains a technical proposal**, not a Product Owner decision). Embedding persistence is **APPROVED** at the product/retrieval level (**D-10b**, Option C); the intended vector store is **Qdrant** (`D-37`), with collection/topology/sync and the formal retirement of pgvector `D-27` still **DECISION REQUIRED** (`D-38`). The unpdf page-aware fallback can unblock page-level citations before Docling. See the report's §5–§7, P0 §0D.3, P0 §0E.2 and `QDRANT_ALIGNMENT.md`.

> **2026-11-30 Hierarchical Paper Intelligence amendment (APPROVED PRODUCT REQUIREMENT `D-33`; APPROVED ARCHITECTURAL DIRECTIONS `D-34`–`D-36`).** ResearchFlow must be able to construct an arbitrary-depth structural/semantic representation of each paper in a Workspace, with preserved source evidence, typed relationships between elements, LLM-optional enrichment, structure-aware representations and progressive Agent retrieval. This document's original page/chunk pipeline remains valid but is **necessary, not sufficient**. The new direction adds:
>
> - **Preserve layers:** original bytes; extracted page text; layout/structure; tables/figures/equations/captions/visual elements; LLM interpretations; hierarchy; inferred relationships; embeddings. LLM summaries/interpretations **never replace** original extracted text, and every generated representation keeps provenance to source evidence.
> - **Arbitrary-depth element hierarchy:** sections/subsections; paragraphs/passages; concepts/definitions; claims/arguments; methods/algorithms; experiments/datasets; results/findings; tables/table regions; figures/charts/diagrams; equations; captions/references; limitations/future work. The illustrative tree in the requirement is **not** a fixed ontology.
> - **Typed relationships across branches:** loosely a paragraph discusses a figure; a figure visualizes an experiment; a table supports a claim; an equation defines a method; a result supports/contradicts a hypothesis. Origins: **extracted**, **LLM-inferred** (provenance/confidence), **user-confirmed/corrected**. An inference is not a fact.
> - **Extraction vs enrichment:** structural extraction must work without an LLM; semantic enrichment is additive/re-runnable and must not destroy prior structure.
> - **Canonical storage:** PostgreSQL is the source of truth for hierarchy, elements, relationships, provenance, versions, corrections and embedding metadata. **Qdrant is a derived, rebuildable retrieval index.** Vector indexes can be rebuilt; nothing may depend on Qdrant-only information.
> - **Boundary:** this is **document-level intelligence**, not the cross-paper Knowledge Graph (`D-12`–`D-19`, ADR-016–ADR-020). Intra-document element relationships must not be merged into the cross-paper graph.
> - **Workspace ownership:** `Paper` is global identity; all private document representations remain Workspace-owned (`D-06c`/`D-22`). No cross-Workspace extraction reuse or index reuse.
>
> Schema is **PROPOSED** (`DATA_MODEL.md` §12); no migration, Docling integration, LLM extraction, embedding generation or Qdrant indexing is authorized. See P0 §0E.1, ADR-029–ADR-032.

---

## 1. Goals and non-goals

**Goals**
1. Extract structured, layout-aware content (text blocks, headings, tables, figures, equations, captions) with **page provenance** and **page-relative coordinates**.
2. Construct an arbitrary-depth **element hierarchy** with typed relationships across branches, preserving provenance and epistemic status.
3. Keep every extracted span connected to its original PDF bytes (pinned snapshot), so citations are verifiable.
4. Separate structural extraction from **LLM-optional semantic enrichment**; enrichment must never replace source text.
5. Produce **structure-aware representations** (summaries, passages, tables, figures, equations, concepts, claims) with section path and version context.
6. Chunk/represent page-preservingly for retrieval, with each representation carrying provenance.
7. Persist embeddings tenant-scoped for hybrid search; use **Qdrant as a derived, rebuildable index** (direction `D-37`).
8. Support reprocessing, enrichment and versioning without destroying prior results or dependencies (`D-26`).
9. Replace the flat `unpdf(mergePages:true)` cache **gracefully**, keeping it as a fallback.

**Non-goals**
- **Do not trust Docling's bboxes as exact highlight coordinates.** They are layout-model estimates. See §4.
- **No OCR in V1.** Scanned/image-only PDFs are unsupported; they terminate as `NO_EXTRACTABLE_TEXT` rather than remaining in `PROCESSING` or entering an OCR retry loop.
- No document-format expansion beyond PDF in v1.
- No cross-paper Knowledge Graph extraction here; document-level relationships are separate (see §3B.4).
- No fixed ontology or fixed-depth tree; the element taxonomy is illustrative and extensible.
- No assumption that every element receives an embedding; representation selection is a technical decision (`D-36`).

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
Upload → Validate → Store (Workspace-private) → Enqueue extract → [worker]
  → Download bytes → Docling /convert (or unpdf page-aware fallback)
  → Normalize to pages/blocks/elements (page + bbox + section path + tables/figures/equations)
  → Persist structural hierarchy + typed extracted relationships (PostgreSQL, canonical)
  → [optional/re-runnable] LLM semantic enrichment (elements, claims, concepts, relationships)
  → Persist enrichment with provenance/epistemic status (never overwrite source text)
  → Build structure-aware representations (summary/section/passage/table/figure/equation/...)
  → Persist representations + lexical index; enqueue embedding/index → [worker]
  → Embed approved representation types (per Workspace) → index in Qdrant (derived)
  → Mark DocumentVersion ready; retrieval uses active version + hierarchy/relationships
```

Execution uses the existing `BackgroundTask` queue plus a domain `ExtractionRun` (`D-28` proposal); do **not** create a second job queue. The app never blocks on extraction/enrichment/indexing. Each stage is idempotent and independently retryable. Qdrant indexing is a **derived** step: failure degrades retrieval but never loses canonical data (`D-37`, `QDRANT_ALIGNMENT.md`).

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
- Create in **one transaction**: `Paper` (dedup via existing `@@unique`), `WorkspacePaper`, `PaperFile`, `Document`, `DocumentVersion(v1, status=pending)`, a domain `ExtractionRun`, and its `BackgroundTask` queue row (D-28).
- Respond `201 { paperId, extractionStatus: "pending" }` immediately.

> **L1a implementation note (2026-12-02):** the delivered upload/save path also creates a Workspace-owned `LibraryResource` (`WORKSPACE` scope only) as catalog/access metadata over `WorkspacePaper`. It is not a `Document`/`DocumentVersion` and does not change document tenancy. `PRIVATE` is not activated and `TASK_PARTICIPANTS` is not implemented.

Why content-addressed **within a Workspace**: the key is Workspace-scoped, so identical bytes are deduplicated only inside the owning Workspace. Extraction reuse is also **Workspace-local only**: an `ExtractionRun` from Workspace A must never be read, copied or cached into Workspace B, even for the same global `Paper` or identical `sha256` (`D-06c`/`D-22`). Cross-Workspace byte or derived-data dedupe remains deferred (`D-30`) and is not implied by content addressing.

### Stage 2A — Extraction strategies and Docling (T3-4a extension; V1 scope 2026-12-10)

Document Intelligence V1 has two non-overlapping components (ADR-043):

1. **unpdf — FAST_TEXT.** The local page-aware direct-text extractor. It remains the default, requires no external service, and is regression-tested unchanged.
2. **Docling — STRUCTURED.** A bounded Python sidecar (`services/docling`) parses the pinned PDF into reading order, headings, paragraphs, lists, tables, figures, page associations and validated geometry. It runs with OCR disabled. It has no ResearchFlow domain state, queue, database, tenant, chunking or activation logic.

Extraction strategy is deployment-scoped and explicit: `FAST_TEXT` (default) or `STRUCTURED` (Docling, OCR disabled). **`STRUCTURED_WITH_OCR` is not a V1 strategy.** The Node application never sends an OCR backend, never invokes OCR, and never retries an OCR failure. A deployment that still supplies the retired value fails explicitly rather than silently switching parsers.

Both strategies converge on the same canonical contract:

- `ExtractionRun.engine`/`engineVersion` record `unpdf` or `docling@<version>`.
- `ExtractedPage.textSource` records `DIRECT_TEXT` or `NO_TEXT`. The schema retains historical OCR labels for compatibility, but V1 treats any OCR/OCR_FAILED page as unavailable evidence and does not chunk its text.
- `ExtractionBlock` records reading order (`ord`), `kind`, `sectionPath`, heading depth, validated-or-NULL bbox, exact page offsets and bounded table grid metadata.
- Empty and whitespace-only pages follow one usable-text policy. No usable direct text anywhere → terminal `NO_EXTRACTABLE_TEXT`, no chunk set, no lingering `PROCESSING`, and no retry loop. Mixed documents with usable direct text continue through normal chunking/activation.

Security and limits:

- Docling is server-side and operator-controlled. There is no Workspace/member endpoint configuration.
- Public endpoints require HTTPS. Private/loopback endpoints require both an explicit private-network switch and an exact trusted-host allowlist; link-local/cloud-metadata destinations remain blocked.
- Requests are redirect-refusing, timeout-bounded, response-size capped, and retried only on transient failures. Credentials, PDF bytes and extracted text are never logged.
- No OCR-specific queue, worker, persistence, chunking, activation or tenant model exists in V1.

The historical direct-page OCR adapter (ADR-042) and the T3-4a VLM/OCR extension are not part of the V1 product execution path. Scanned/image-only PDFs are a documented unsupported case, not a degraded OCR mode.

### Stage 3 — Background job creation (`web`)

- The domain `ExtractionRun` insert is idempotent via its domain unique key; the executable queue row is the existing `BackgroundTask` (D-28 proposal), **not** a second `ExtractionJob` queue.
- Enqueue the `BackgroundTask` into the Postgres queue (ADR-003) in the same transaction as the domain rows — enqueue cannot be lost by a crash after commit.
- Job payload: `{ backgroundTaskId, extractionRunId }`. The worker loads the full run from the DB; the queue carries no business data.

### Stage 4 — Docling extraction (`worker` → sidecar)

- Worker claims the job (`lockedAt`/`status` conditional update, 10-min stale lock), sets `status=running`, `startedAt`.
- Downloads bytes from object storage via `getPdfObject`.
- **Cache check (Workspace-local only):** if another `DocumentVersion` **in the same Workspace** with the same `sha256` already has a `ready` extraction, its structured output may be reused (copy blocks/element metadata) instead of calling Docling. Never reuse another Workspace's extraction, even for the same global `Paper`/`sha256` (`D-22`). The reuse must preserve provenance to the current document/version/run and must not share mutable rows.
- `POST /convert` to the sidecar (private network, `AbortSignal.timeout`, bounded body size):
  - Request: PDF bytes + options (`to_formats: ["json"]`, `image_export_mode` for figure thumbnails, page-accurate segmentation).
  - Response: Docling JSON containing a document tree with, per item: `kind` (text/table/picture/section header/list/code), `text`, `page` (`page_no`), `bbox` (`{l,t,r,b}` in **top-left-origin PDF points**), `level` (heading depth), `rows/cols` (tables), `caption`.
- **Sidecar contract:** stateless; no DB, no auth of users, no persistence. It is reachable only from the worker network. (ADR-002.)

### Stage 5 — Structured representation and persistence (`worker`)

> **Hierarchical amendment (2026-11-30):** the table below describes the historical chunk-only normalization. The approved target persists a **`DocumentElement` hierarchy first** (parent/child/order, element type, page(s), bbox(es), section path, provenance), then derives retrieval representations (`DocumentChunk`/representations) from it. `DocumentChunk` remains a retrieval/citation unit but is **not the canonical structure**. Element and relationship schema is **PROPOSED** (`DATA_MODEL.md` §12); no implementation is authorized.

Historical chunk-only mapping (still useful as extraction detail):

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

Output: a new `ChunkSet`/representation generation for the `DocumentVersion`. On re-chunking, a new immutable generation is created and the "active" pointer flips atomically after success. **Old chunks/sets are not automatically pruned.** Historical versions, runs, chunks and citation targets must remain while dependencies exist (`D-26`); replacing the active set or re-extracting does not delete history. There is no automatic destructive retention job. The historical "then pruned" wording is superseded by dependency-based retention.

**Structure-aware amendment:** chunking is not the only representation. Approved target representations include paper/section summaries, passages, tables, figure descriptions/captions, equations/explanations, concepts and claims (`D-36`). Which types receive independent embeddings is a technical assessment; all representations carry element/version/section-path provenance.

### Stage 9 — Embedding generation and Qdrant indexing (per workspace)

- Triggered when (a) an active representation/chunk set becomes `ready` and the paper is in one or more Workspaces, or (b) a paper is saved into a new Workspace.
- One embedding/index job per `(documentVersion/run, workspace, representation type, embedding configuration)` (idempotent unique key).
- Worker batches approved representation types and calls the Workspace's configured OpenAI-compatible `/embeddings` endpoint via the existing encrypted `EmbeddingConfig`/provider adapter. Where no embedding endpoint is available, the **lexical-only fallback** applies (no dense vectors; PostgreSQL FTS/tsvector retrieval still works — see `AI_RAG_ARCHITECTURE.md` §4).
- Persist canonical embedding metadata in PostgreSQL: `model`, `dimensions`, `configFingerprint`, representation/element/chunk id, Workspace, active version/run/set. Store the vector in **Qdrant** as a derived index (`D-37`); Qdrant is not the source of truth and must be rebuildable (`QDRANT_ALIGNMENT.md`).
- Maintain a `tsvector` (`searchVector`) for the lexical half — generated/maintained with the canonical row and GIN-indexed.
- **Never mix** vectors from different models/dimensions/fingerprints. Every Qdrant query applies Workspace + active document-version + representation + compatibility filters **before** similarity (`D-10b`/`D-47`).
- Qdrant failure degrades to lexical retrieval; it does not lose canonical data or citations.

### Stage 10 — Persistence cutover

- Once `extract → chunk → embed` all succeed, `DocumentVersion.status = ready` and `Document.currentVersionId` flips to it atomically.
- Retrieval always reads the *current* version, so a rebuild is invisible to users until complete.
- `PaperFileExtract` (legacy flat cache) is retained as the chat fallback; `getPaperText` stays working unchanged for callers, now preferring structured text where available.

### Stage 11 — Reprocessing and version management

| Trigger | Action |
|---|---|
| Re-upload of a PDF with a new `sha256` | New `PaperFile` + new `DocumentVersion(vN)`; full extraction/enrichment/index pipeline; old version/run/chunks **retained** while dependencies exist (`D-26`) |
| Improved Docling version, hierarchy strategy or chunking strategy | New immutable `ExtractionRun`/representation generation; re-enrich/re-embed; atomic active-pointer cutover; history retained |
| LLM enrichment added later | Add/replace semantic enrichment records with provenance; structural extraction and source text preserved |
| Embedding model/config changed | New embedding metadata/fingerprint and derived Qdrant points; do not mix spaces; old vectors retained/rebuilt per `D-26`/`D-38` |
| Embedding endpoint or Qdrant unavailable | Retrieval degrades to lexical; retry with backoff; canonical data unaffected |

Every reprocess is idempotent and produces a new immutable generation rather than mutating live data. Historical citations remain pinned; re-anchoring is explicit and user-confirmed (`D-32`). No automatic destructive prune is authorized.

### 3A — Hierarchical representation model

**APPROVED PRODUCT REQUIREMENT (`D-33`) / APPROVED ARCHITECTURAL DIRECTION (`D-34`).** Each Workspace-owned document may have an arbitrary-depth element hierarchy. The following element types are illustrative, not a closed ontology:

| Group | Illustrative elements |
|---|---|
| Structure | paper, part, section, subsection, paragraph, passage, appendix, references |
| Semantics | concept, definition, claim, argument, hypothesis, finding, limitation, future work |
| Method | method, algorithm, model, experiment, dataset, protocol |
| Evidence | table, table region, figure, chart, diagram, equation, caption, footnote |
| Navigation | reference, cross-reference, section link |

Model requirements (schema `PROPOSED`):

- Every element belongs to exactly one Workspace-owned document version/run.
- Parent/child via an explicit hierarchy; no fixed maximum depth.
- Deterministic sibling order; stable element identity within a generation.
- Element type is extensible; unknown types must degrade safely, not crash processing.
- Page number(s), bbox(es), character offsets, section path and extraction provenance are retained where available.
- Source text is immutable within an extraction generation. User edits/corrections are separate records with attribution.
- LLM-generated labels/summaries are **annotations on** elements, not replacements for element source text.
- Elements and hierarchy are canonical relational data; Qdrant stores only derived representations.
- The hierarchy is Workspace-scoped: no cross-Workspace element reuse.

### 3B — Typed relationships and semantic enrichment

**Relationship model.** A tree alone is insufficient. Typed relationships connect elements, including across branches:

- Paragraph → discusses → Figure
- Figure → visualizes → Experiment
- Table → provides evidence for / supports → Claim
- Equation → defines → Method/Model
- Result → supports / contradicts → Hypothesis/Claim
- Section → refers to → Section
- Caption → describes → Figure/Table
- Concept → defined_in → Section/Passage

**Epistemic status is mandatory.** Every relationship records:

| Field | Meaning |
|---|---|
| `origin` | `EXTRACTED` (direct structural/layout evidence), `LLM_INFERRED`, `USER_CONFIRMED` / `USER_CORRECTED` |
| provenance | source element(s), extraction run, page/bbox/quote or model input reference |
| confidence | optional, only meaningful for inferred relationships |
| model/configuration | for LLM-inferred relationships |
| status | proposed / confirmed / rejected/corrected, as applicable |
| attribution | user id for confirmation/correction; system/model version otherwise |

LLM-inferred relationships are **not established facts**. They may be displayed, retrieved and reasoned over with their status, but must not be counted as verified research knowledge or silently promoted.

**LLM semantic enrichment (APPROVED ARCHITECTURAL DIRECTION `D-35`).**

- Enrichment is a separate, additive, re-runnable stage after structural extraction.
- It may identify semantic sections, paragraph roles, concepts/claims/methods/findings, figure/table connections, summaries and conceptual dependencies.
- It must work incrementally: missing LLM availability leaves a usable structural representation.
- It must never overwrite/delete extracted text, layout, tables/figures/equations or page provenance.
- Re-running with a new model/version creates new enrichment records; previous records are retained with provenance unless an explicit user-confirmed replacement policy says otherwise.
- Prompts/model inputs must not leak other Workspaces or private user data.

**Boundary.** These are **intra-document** relationships. They are not cross-paper `KnowledgeRelation` edges and must not be merged into the Workspace Knowledge Graph (`D-12`–`D-19`, ADR-037).

### 3C — Structure-aware representations and Qdrant indexing

**APPROVED ARCHITECTURAL DIRECTION (`D-36`); representation selection PROPOSED.** A retrieval representation may be derived from:

| Representation | Typical source | Notes |
|---|---|---|
| Paper summary | document root / whole paper | high-level orientation; not a substitute for evidence |
| Section/subsection summary | section element | hierarchy-aware navigation |
| Paragraph / semantic passage | paragraph/passage | primary evidence unit |
| Table representation | table/table region | include headers/structure; preserve source |
| Figure description / caption | figure + caption | vision/LLM description must be labelled generated |
| Equation / explanation | equation element | include LaTeX/text + explanation provenance |
| Concept / claim | semantic element | often better traversed than embedded independently |

Every representation records:

- `workspaceId`, `documentId`, `documentVersionId`, `extractionRunId`, `chunkSetId`/generation.
- `elementId` and `representationType`.
- section path/hierarchy context and element order.
- source provenance (page/bbox/quote/offsets).
- embedding model, dimensions, configuration fingerprint, if embedded.
- whether the representation is extracted, generated or user-confirmed.

**Do not assume every representation receives an independent embedding.** Retrieval may use hierarchy traversal and relationship expansion instead. The selection is `D-36` (PROPOSED).

**Vector/index rules:**

- Qdrant is the intended dense store (`D-37`), derived and rebuildable.
- PostgreSQL stores canonical representation/embedding metadata.
- Apply Workspace, active version/run/set, representation type and embedding-compatibility filters **before** similarity.
- Never mix incompatible embedding spaces.
- Qdrant failure → lexical/hierarchy fallback; no canonical data loss.
- Collection topology and sync/re-index responsibilities remain `D-38` (`QDRANT_ALIGNMENT.md`).

### 3D — Agent retrieval experience

An Agent answering a question about a paper should be able to:

1. Retrieve the paper's high-level structure/summary.
2. Identify relevant sections and semantic elements (hierarchy + lexical/dense candidates).
3. Expand selected hierarchy branches (bounded).
4. Retrieve relevant paragraphs/evidence.
5. Follow typed relationships to associated tables, figures, equations or claims.
6. Return source-grounded answers with resolvable citations.

The Agent must **not** load the whole paper into context by default. Retrieval combines:

- Hierarchical navigation.
- Semantic retrieval.
- Lexical retrieval.
- Vector retrieval (Qdrant dense).
- Typed relationship traversal.
- Citation/provenance resolution.

**Degradation:** without LLM enrichment, structural hierarchy + lexical retrieval still work; without Qdrant/embeddings, lexical + hierarchy still work; without hierarchy, the phase-3 page/chunk pipeline remains a fallback. Every returned evidence item carries provenance and epistemic status. See `AI_RAG_ARCHITECTURE.md` §2A and `AGENT_RUNTIME_ARCHITECTURE.md` §9.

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
| Empty extraction (scanned/image-only PDF) | Terminal `NO_EXTRACTABLE_TEXT`; no chunk set, no OCR fallback, no retry loop. Chat may fall back to abstract/title. |
| Embedding endpoint 429/5xx | `adaptive-pool.ts` handles 429; then retry; lexical retrieval still active |
| Object storage miss | 4-channel `loadPdfBytes` fallback (existing) tries `blobUrl`/arXiv |
| Byte drift vs. pinned snapshot | Citations/annotations may misalign; snapshot pinning prevents this by design |
| Queue backlog | `runAt` scheduling + concurrency limits per job type; UI shows `processing` |

---

## 6. Performance and cost controls

- **Cache by `sha256` within a Workspace** — identical PDFs in the same Workspace may extract once; cross-Workspace reuse is prohibited (`D-22`).
- **Bound concurrency** per job type in the worker (e.g. `extract: 2`, `chunk: 4`, `embed: 4`) to cap CPU/API cost.
- **Batch embeddings** (e.g. 64 chunks/request) to reduce calls.
- **Lazy backfill** — existing papers are not reprocessed in one migration; extraction happens on first open (or on first save), so cost spreads over time.
- **Cap PDF size and page count** at upload (Stage 1).

---

## 7. Testing strategy

- **Unit (`packages/core`, Vitest):** chunking boundaries, section-path propagation, table splitting, bbox normalization, citation-locator conversion, job idempotency keys; hierarchy parent/child/order invariants; arbitrary-depth handling; relationship origin/status validation; representation provenance/compatibility; no cross-Workspace hierarchy reuse.
- **Integration (`apps/worker`, Vitest + local Postgres):** claim/lock, retry/backoff, state transitions, cutover atomicity, dedup by `sha256`.
- **Contract:** sidecar `/convert` response schema validation (zod) against a fixed fixture; a test asserts every returned block has page + bbox.
- **E2E (Playwright, extends `annotation-jump.spec.ts`):** upload a multi-page fixture → wait for `ready` → ask a question → click a citation → verify the viewer lands on the correct page and highlights the quoted span.
- **Acceptance criterion:** "every answer carries ≥1 clickable citation that lands on the exact quoted page region in the pinned PDF" (`DEVELOPMENT_ROADMAP.md`, Phase 4).
