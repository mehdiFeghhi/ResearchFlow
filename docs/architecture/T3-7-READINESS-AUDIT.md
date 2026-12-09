# T3-7 Retrieval Readiness and Architecture Audit

**Verdict:** `CONDITIONALLY READY`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Audited HEAD:** `04898a2f04965ec45218eb9ce0e9c2e228f0d0fb`
**Audit type:** read-only readiness and architecture audit. No runtime, schema, migration, test, package, configuration, shared-decision-register, or unrelated documentation change was made.

> **Decision-status notice.** This report proposes T3-7 decisions and records the
> evidence for them. It does **not** approve a new product decision and does not
> modify `P0-product-decisions.md`, `ARCHITECTURAL_DECISIONS.md`,
> `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`, `DATA_MODEL.md`,
> `DEVELOPMENT_ROADMAP.md`, or `IMPLEMENTATION_PLAN.md`. Every new decision below
> is `PROPOSED`, `OPEN`, or `DEFERRED` unless it explicitly restates an existing
> approved decision.

---

## 1. Executive summary

T3-7 is the Retrieval layer for ResearchFlow. It must serve the Research
Journey and knowledge-work experience, not merely a RAG pipeline. The canonical
data path is present in the published repository:

```
Paper → PaperFile → Document → DocumentVersion → ExtractionRun
→ ExtractedPage → ExtractionBlock → ChunkSet → DocumentChunk
→ EmbeddingGeneration → Embedding → Qdrant
```

PostgreSQL is canonical. Qdrant is a derived, rebuildable dense index. The
published T3-1 through T3-6 foundations are real code, not only documentation:
the tenancy schema, extraction persistence, chunk persistence with a GIN-indexed
`searchVector`, embedding metadata and outbox, Qdrant transport/collection
management, reconciliation, document lifecycle, reprocessing, and bounded
backfill all exist and are covered by tests.

T3-7 itself is **not implemented**. The only live retrieval implementation is
the earlier T4-1 recovery substrate in `apps/web/lib/retrieval.ts`. It reads the
non-canonical `PaperFileExtract` cache, builds application-side chunks, and
optionally reranks a small lexical candidate set with query-time embeddings. It
does not use `DocumentChunk`, `ChunkSet`, `EmbeddingGeneration`, or Qdrant, and
it is not independent dense retrieval. It must not be mistaken for T3-7.

The architecture is coherent enough to implement safely, but four bounded P1
conditions remain: the D-31 legacy-bridge disposition, the lexical language
support contract, the production embedding/query-input contract, and the
absence of live Qdrant/model verification. There is **no P0 finding**. Tenant
isolation is well specified by existing code and approved architecture, and the
T3-7 security boundary can be defined precisely: **authorization is PostgreSQL
+ application policy; Qdrant filters are defense in depth, never the
authorization source.**

The verdict is therefore `CONDITIONALLY READY`. Implementation can begin after
the approvals in §19 are recorded, or with those approvals explicitly scoped as
conditions of acceptance.

---

## 2. Final readiness verdict

`CONDITIONALLY READY`

Reasons:

- No unresolved P0 defect or architectural contradiction was found.
- The canonical schema, active pointers, embedding currentness rule, collection
  naming, payload contract, and tenant-isolation primitives exist.
- The retrieval contract can be stated without reopening D-10b, D-22, D-25,
  D-26, D-32, D-37, D-38, or D-47.
- No canonical lexical or dense retrieval implementation exists; this is the
  expected T3-7 work, not a defect.
- P1 items are bounded and documented in §18 and §19.
- D-31 remains `PROPOSED` and deferred. T3-7 can proceed safely on canonical data
  without silently activating it, but the product cutover/bridge choice must be
  approved.
- The lexical language contract is not yet specified: the existing
  `searchVector` uses PostgreSQL `simple` and does not segment Chinese/Japanese,
  stem, or unaccent. This is acceptable as an explicit V1 limitation only if
  approved.
- The production embedding model and query/document input semantics remain a
  user decision. Dense implementation can be parameterized, but dense quality
  acceptance cannot be claimed without a selected model and live verification.

---

## 3. Repository baseline and audited HEAD

### 3.1 Baseline verification

| Check | Result |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `04898a2f04965ec45218eb9ce0e9c2e228f0d0fb` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Remote HEAD after fetch | `04898a2f04965ec45218eb9ce0e9c2e228f0d0fb` |
| Divergence `HEAD...origin/...` | `0 0` |
| Staged files | none |
| Modified tracked files | 10 |
| Untracked entries (`-uall`) | 25 |
| Total porcelain entries | 35 |
| T3-6 runtime commit | `b8489dd4a240a080b930293a99f2757ca89f0aaf` present |
| T3-6 acceptance commit | `04898a2f04965ec45218eb9ce0e9c2e228f0d0fb` present |

The expected baseline matches exactly. No reset, clean, stash, branch switch,
rebase, or history modification was performed.

### 3.2 Concurrent work preserved

The working tree is intentionally non-clean. The following existing work was
identified and left untouched:

**Modified tracked files (10):**

- `apps/web/package.json`
- `docs/architecture/ARCHITECTURAL_DECISIONS.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/DOCUMENT_INTELLIGENCE.md`
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md`
- `docs/architecture/SYSTEM_ARCHITECTURE.md`
- `package.json`

**Untracked entries (25):**

- `apps/web/scripts/benchmark-extraction.ts`
- `docs/architecture/T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md`
- Four `docs/product/` files:
  `RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md`,
  `RESEARCHFLOW-PRODUCT-VISION.md`,
  `RESEARCHFLOW-UX-ARCHITECTURE.md`,
  `RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md`
- `services/docling/` (Dockerfile, README, Python app modules, tests, pyproject,
  and `__pycache__` artifacts)

The modified shared documents contain concurrent T3-5/T3-6 status amendments.
They are not part of the published HEAD. Their presence is preserved and is
not published by this mission.

The Docling client/runtime under `apps/web/lib/documents/docling/` is tracked
and published. The Docling sidecar service under `services/docling/` is
untracked concurrent work and is not part of the published baseline. T3-7
consumes persisted canonical `DocumentChunk` data and does not depend on the
sidecar being available at query time.

### 3.3 Published-documentation gap

The published HEAD contains a documentation inconsistency that pre-dates this
audit:

- `P0-product-decisions.md` at HEAD still describes `D-38` as
  `DECISION REQUIRED` and `D-27` as only `SUPERSEDED IN DIRECTION`.
- `DEVELOPMENT_ROADMAP.md` at HEAD still states that T3-5/T3-6 runtime has not
  started.
- The working tree contains uncommitted amendments that correct these statements
  and record T3-5/T3-6 delivery.

This audit treats HEAD as the published baseline and the working-tree
amendments as concurrent work. The discrepancy is recorded as a P2 governance
finding in §18. It does not change the T3-7 architecture, because the T3-5/T3-6
runtime is committed and was inspected directly.

---

## 4. Architecture inventory

### 4.1 Canonical domain and retrieval-adjacent models

| Model | Purpose | Relevant T3-7 evidence |
|---|---|---|
| `Paper` | Global bibliographic identity | `id`, `title`, `authors`, `abstract`; never a content-authorization grant |
| `WorkspacePaper` | Workspace ownership/filing | `state` (`visible`/`archived`), `projectId`, composite uniqueness |
| `LibraryResource` | Workspace catalog/access wrapper | `accessScope` (`WORKSPACE`/`PRIVATE`/`TASK_PARTICIPANTS`), `state` (`ACTIVE`/`ARCHIVED`), `ownerId` |
| `PaperFile` | Pinned Workspace-owned bytes | `ownerWorkspaceId`, `paperId`, `sha256` |
| `Document` | One Workspace-owned document per paper | `workspaceId`, `paperId`, `currentVersionId` |
| `DocumentVersion` | Immutable byte revision | `activeExtractionRunId`, `activeChunkSetId`, `status` |
| `ExtractionRun` | Immutable extraction attempt | `status` must be `SUCCEEDED` for activation |
| `ExtractedPage` | Immutable page snapshot | `pageNumber`, `text`, `textSha256` |
| `ExtractionBlock` | Immutable structural block | `kind`, `sectionPath`, `bbox`, offsets |
| `ChunkSet` | Immutable chunking generation | active only through `DocumentVersion.activeChunkSetId`; `status=READY` |
| `DocumentChunk` | Canonical retrieval/citation unit | `text`, `blockKind`, `pageNumber`, `endPage`, `sectionPath`, `bbox`, offsets, `ord`, `searchVector` |
| `EmbeddingConfig` | Workspace vector-space contract | provider/model/revision/dimensions/distance/normalization; encrypted key |
| `EmbeddingGeneration` | One generation per chunk set + fingerprint | `status`, `configFingerprint`, `collectionName`, counts |
| `Embedding` | Durable outbox row per chunk | `qdrantPointId`, `syncStatus`, compatibility fields |

### 4.2 Derived and operational planes

| Component | Evidence | T3-7 relevance |
|---|---|---|
| PostgreSQL FTS | `DocumentChunk.searchVector tsvector`, GIN index, trigger | Lexical candidate source |
| Qdrant transport | `apps/web/lib/qdrant/client.ts` | Dense candidate source; currently no vector search operation |
| Qdrant sink | `apps/web/lib/embedding/sink.ts` | Payload builder and tenant-filtered scroll/count |
| Embedding worker | `apps/web/lib/embedding/index-task-handler.ts` | Delivers vectors; query path will reuse provider/normalization |
| Reconciliation | `apps/web/lib/embedding/reconcile.ts` | Repairs drift; can temporarily remove dense currentness |
| Document lifecycle | `packages/db/src/document-lifecycle.ts` | Current version and activation guarantees |
| Backfill | `apps/web/lib/documents/document-backfill.ts` | Explains canonical coverage limits |
| Legacy retrieval | `apps/web/lib/retrieval.ts` | T4-1 recovery substrate only; not canonical |

### 4.3 Existing decision records that govern T3-7

| Record | Status | Effect on T3-7 |
|---|---|---|
| `D-10b` | `APPROVED` | Persisted embeddings, independent dense/lexical retrieval, RRF, compatibility filters, lexical fallback |
| `D-22` | `APPROVED` | Workspace-owned document representations, chunks, embeddings |
| `D-25` | `APPROVED` | Normal retrieval uses only the active version/chunk set; historical citations resolve directly |
| `D-26` | `APPROVED` | Dependency-based retention; no purge job authorized |
| `D-32` | `APPROVED` | Pinned citations and explicit re-anchor; retrieval does not silently follow old versions |
| `D-37` | `APPROVED` direction | Qdrant is the intended vector store |
| `D-38` | Resolved technical architecture, implemented model-independently; production model pending | Collection topology, payload, sync, currentness, reconciliation, fallback |
| `D-47` | Approved security invariants | Workspace/version filters before similarity; Qdrant never authorizes |
| `D-31` | `PROPOSED`, deferred to T3-7 | Legacy `PaperFileExtract` bridge disposition is unresolved |

---

## 5. Existing implementation evidence

### 5.1 Canonical schema and migrations

- `packages/db/prisma/schema.prisma` defines `Document`, `DocumentVersion`,
  `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `ChunkSet`,
  `DocumentChunk`, `EmbeddingGeneration`, `Embedding`, and `EmbeddingConfig`.
- `packages/db/prisma/migrations/20261206120000_t3_3_chunk_persistence/migration.sql`
  creates `DocumentChunk.searchVector tsvector` and
  `CREATE INDEX ... USING GIN ("searchVector")`.
- The same migration creates the trigger function
  `t3_3_set_chunk_search_vector()`:
  `NEW."searchVector" := to_tsvector('simple', COALESCE(NEW."text", ''));`
- `packages/db/prisma/migrations/20261208160000_t3_5_embedding_metadata/migration.sql`
  creates `EmbeddingGeneration` and `Embedding`, adds compatibility columns to
  `EmbeddingConfig`, and adds the composite unique target used by embedding
  foreign keys.

**Conclusion:** the lexical substrate and dense metadata exist. The lexical
columns are populated but not queried anywhere in the repository. The dense
metadata is populated by the worker but is not queried by any retrieval path.

### 5.2 Embedding identity and currentness

`packages/db/src/embedding-identity.ts` defines:

- `computeConfigFingerprint` over provider, model, immutable revision,
  dimensions, distance metric, normalization, representation type, and schema
  version;
- `collectionNameForFingerprint` → `rf_chunks_<16 hex>`;
- deterministic UUIDv5 point identity over
  `${workspaceId}:${embeddingGenerationId}:${documentChunkId}`;
- input fingerprint over representation + chunker version + canonical text.

`packages/db/src/embeddings.ts` defines `getCurrentEmbeddingGeneration`:

- generation `status = READY`;
- `configFingerprint` equals the active Workspace contract;
- `representationType = "chunk"`;
- the `chunkSetId` equals `DocumentVersion.activeChunkSetId`.

`finalizeEmbeddingGeneration` promotes to `READY` only when every expected row
is `UPSERTED`, then marks the previous `READY` generation for the same version
and representation type as `SUPERSEDED`.

**Conclusion:** the currentness rule is implemented and can be reused by T3-7.
Retrieval must not invent a second activation pointer.

### 5.3 Qdrant transport and payload

`apps/web/lib/qdrant/client.ts` provides collection lookup/creation, payload
index creation, upsert, delete-by-id, tenant-filtered scroll, and tenant-filtered
count. It does **not** provide a vector `search`/`query` operation. Its filter
type is:

```ts
type QdrantFilter = {
  must: Array<{ key: string; match: { value: string | number | boolean } }>;
};
```

The payload index list includes `workspaceId` as a tenant keyword index and
indexes `documentId`, `documentVersionId`, `chunkSetId`, `documentChunkId`,
`embeddingGenerationId`, `embeddingId`, `representationType`,
`configFingerprint`, `model`, and `dimensions`.

`apps/web/lib/embedding/sink.ts` builds payloads containing identifiers and
compatibility metadata only. It deliberately contains no chunk text. The builder supports
optional `chunkerVersion`, `pageNumber`, and `createdAt`; the current index
handler passes `pageNumber` and `createdAt`, but not `chunkerVersion`.

**Conclusion:** the collection/payload contract is sufficient for T3-7, but the
Qdrant client must gain a workspace-mandatory search operation and match-any
support for active generation IDs. This is implementation work, not a schema
change.

### 5.4 Legacy retrieval

`apps/web/lib/retrieval.ts` is the T4-1 recovery substrate:

- scopes: `paper`, `workspace`, `project`;
- text source: `PaperFileExtract.textContent` only;
- application-side deterministic chunks, no page/bbox/block provenance;
- lexical scoring in JavaScript;
- optional dense rerank of the lexical top-24 using a query-time provider;
- no Qdrant, no `DocumentChunk`, no `EmbeddingGeneration`;
- RRF helper exists but the dense side reranks lexical candidates rather than
  generating independent candidates.

`apps/web/app/api/w/[workspaceId]/retrieval/route.ts` exposes this substrate.
No UI production consumer was found. Two Playwright tests consume the route in
`apps/web/tests/project-filing.spec.ts`.

**Conclusion:** this is not T3-7 and must not be described as complete hybrid
retrieval. Its ACL and scope behavior is useful evidence, but its corpus and
dense semantics are not reusable as the canonical contract.

### 5.5 Authorization primitives

- `apps/web/lib/workspace-context.ts` re-reads the signed session and live
  membership on every request; archived Workspaces are readable, mutations are
  rejected.
- `apps/web/lib/library-access.ts` implements the single Library read/manage
  policy. `PRIVATE` is owner-only with no OWNER/ADMIN override;
  `TASK_PARTICIPANTS` fails closed; missing/foreign resources return uniform
  404.
- `apps/web/lib/paper-access.ts` composes the Library predicate for Paper
  surfaces and fails closed for a saved paper whose catalog row is missing.
- `apps/web/lib/projects.ts` resolves project scope with a workspace-qualified
  project lookup and visible filings only; archived projects remain readable but
  cannot gain new filings.
- `apps/web/lib/background/workspace-guard.ts` re-validates workspace, creator
  membership, and resource scope at execution time. PRIVATE document processing
  is owner-only.

### 5.6 Test evidence present in the repository

Relevant existing suites include:

- `apps/web/lib/retrieval.test.ts` (legacy pure helpers);
- `apps/web/lib/retrieval.db.test.ts` (legacy ACL/scope; skipped unless a
  disposable DB env is set);
- `apps/web/app/api/w/[workspaceId]/retrieval/route.test.ts`;
- `apps/web/lib/qdrant/client.test.ts`;
- `apps/web/lib/embedding/index-task-handler.db.test.ts`;
- `apps/web/lib/embedding/reconcile.ts` tests through the same DB suite;
- `packages/db/tests/chunk-persistence.db.test.ts` (searchVector population);
- `packages/db/tests/embedding-identity.test.ts`;
- `packages/db/tests/library-resource.db.test.ts`,
  `visibility-enforcement.db.test.ts`, `document-tenancy.db.test.ts`.

No existing suite tests canonical lexical retrieval over `DocumentChunk`, dense
retrieval through Qdrant search, hybrid RRF over independent canonical lists, or
T3-7 result materialization.

---

## 6. Dependency closure

### 6.1 Required predecessors

| Dependency | Published state | T3-7 use |
|---|---|---|
| T3-1 tenancy | Implemented | Composite Workspace ownership; `Document`/`DocumentVersion` |
| T3-2 extraction persistence | Implemented | `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, active pointers |
| T3-3 chunk persistence | Implemented | `ChunkSet`, `DocumentChunk`, `searchVector`, GIN index |
| T3-4a extraction runtime | Implemented (web/runtime); Docling sidecar untracked | Canonical page-aware text and structural blocks persisted in PostgreSQL; T3-7 queries persisted chunks, not the sidecar |
| T3-5 embedding metadata/outbox | Implemented model-independently | `EmbeddingGeneration`, `Embedding`, fingerprints, point IDs |
| T3-5a Qdrant integration | Implemented model-independently | Collection/payload/sink/reconciliation |
| T3-6 document lifecycle | Accepted | Current-version selection, reprocess, bounded backfill |

### 6.2 Closure verdict

The code dependency chain required by T3-7 is present. T3-7 does **not** need
new canonical domain models or a new queue. Core T3-7 requires no PostgreSQL
schema change: lexical retrieval uses the existing `searchVector` and GIN index;
dense retrieval uses the existing `EmbeddingGeneration`/`Embedding` metadata and
Qdrant collection/payload.

Two dependency caveats remain:

1. **Live infrastructure is unverified.** T3-5/T3-5a were accepted with explicit
   limitations: no live Qdrant, no real embedding endpoint, no snapshot/restore
   drill. T3-7 dense acceptance must carry the same limitation unless
   infrastructure is provided.
2. **Canonical coverage is incomplete by design.** Lazy backfill selects only
   `ACTIVE`, `visible`, `WORKSPACE`-scoped resources with a canonical
   `PaperFile`. It excludes `PRIVATE` and archived resources and does not create
   Documents for digest-only papers. Canonical retrieval will therefore be
   empty for some papers that the legacy route can currently answer. This is the
   D-31 decision.

### 6.3 Optional additions that would require approval

- An additive lexical normalization/`searchText` migration for CJK or
  accent-insensitive search.
- An additive Qdrant payload field for `blockKind` or a page-number index.
- Query/document input-type support in the embedding contract.

None of these is required to implement the core canonical path, but each changes
quality or filter coverage.

---

## 7. Lexical Retrieval assessment

### 7.1 What exists

- `DocumentChunk.searchVector` is a `tsvector` generated by a trigger on insert
  and on `text` update with PostgreSQL configuration `'simple'`.
- A GIN index exists on `searchVector`.
- Chunks are immutable after a `ChunkSet` is `READY`.
- `DocumentChunk.text` is the canonical text. No separate lexical document
  exists.
- No SQL FTS query exists in the repository. The only lexical scorer is the
  application-side legacy scorer in `retrieval.ts`.

### 7.2 What `simple` does and does not provide

Verified from the trigger and PostgreSQL behavior:

- lowercases tokens;
- tokenizes on the default parser's word boundaries;
- does **not** apply language-specific stemming;
- does **not** remove accents;
- does **not** segment contiguous Chinese/Japanese/Korean text into words;
- does **not** map Persian/Arabic orthographic variants;
- does **not** normalize the stored text (the trigger is
  `to_tsvector('simple', text)` only).

This means lexical retrieval is **exact-token, case-insensitive** matching. A
query for `running` will not match `run`; a query for `graphs` will not match
`graph`; an unaccented French query may not match an accented source; a Chinese
single-character query will generally not match a contiguous Chinese run.

### 7.3 Language support matrix (verified, not aspirational)

| UI language | Lexical FTS support in current schema | Notes |
|---|---|---|
| English | Partial | Exact-token only; no stemming. Dense retrieval is expected to carry semantic variants. |
| Simplified Chinese | Not viable through FTS | No CJK segmentation; contiguous runs are not searchable by character. Dense retrieval is the only viable V1 path. |
| Persian | Partial | `simple` tokenizes; no stemming, no orthographic normalization. Exact forms only. |
| Arabic | Partial | `simple` tokenizes; no stemming, no diacritic normalization. Exact forms only. |
| French | Partial | `simple` tokenizes; accents preserved; no stemming. |
| German | Partial | `simple` tokenizes; no compound splitting or stemming. |

**UI localization is not lexical retrieval support.** The six UI languages do
not imply six FTS configurations. A single `simple` vector is a deliberate
language-neutral baseline, but its limitations must be explicit.

### 7.4 Recommended lexical contract

**Query construction**

- Trim the query; reject empty or whitespace-only input with `400`.
- Bound the query to 2,000 characters (existing legacy limit).
- Use parameterized SQL, never string interpolation.
- Parse with `websearch_to_tsquery('simple', $query)`. It accepts quoted
  phrases, `OR`, and `-` without throwing on malformed user input.
- A `tsquery` that produces no lexemes yields a valid empty lexical result, not
  an error.

**Candidate query (shape, not implementation)**

1. Resolve the authorized paper set and each paper's `Document.currentVersionId`
   and `DocumentVersion.activeChunkSetId`.
2. Build a set of active `chunkSetId` values (bounded by the scope's paper cap).
3. Query `DocumentChunk` filtered by `workspaceId` and
   `chunkSetId = ANY(activeChunkSetIds)`.
4. Require `searchVector @@ websearch_to_tsquery('simple', $query)`.
5. Rank with `ts_rank_cd(searchVector, tsquery)` (optionally with normalization
   `32` for bounded diagnostics; ordering is unchanged).
6. Deterministic tie-break: rank desc, `paperId` asc, `pageNumber` asc, `ord`
   asc, `DocumentChunk.id` asc.
7. Bound the result to the lexical candidate depth (baseline 100).

**Phrase matching**

`websearch_to_tsquery` supports quoted phrases. `ts_rank_cd` already rewards
proximity. An additional application-side exact-phrase bonus is optional and
must operate only on the bounded candidate set, never on unbounded text.

**Index strategy**

The existing GIN index is sufficient. The query must filter by Workspace and
active chunk sets; those predicates are selective and are satisfied by existing
indexes on `DocumentChunk(workspaceId, documentVersionId)` and
`DocumentChunk(workspaceId, chunkSetId, pageNumber)`. No new index is required
for the baseline.

**Filtering and pagination**

- Workspace and active chunk-set filters are mandatory and server-built.
- Scope filters (`paper`, `project`, `workspace`) resolve to the active
  chunk-set set before the FTS query.
- Optional page-range and block-kind filters can be applied in SQL in V1.
- Pagination is bounded top-K only. There is no offset pagination in V1.

**Documents with no lexical representation**

- A paper with no `Document`, no `currentVersionId`, no active chunk set, or an
  empty chunk set contributes zero lexical candidates.
- An empty candidate set is a valid empty result, not an error.
- Data from `PaperFileExtract` must not be silently substituted unless D-31 is
  explicitly activated.

**Required changes**

- Implement a canonical lexical service over `DocumentChunk` (new code).
- Add tests for FTS ranking, phrase handling, Persian/Arabic token behavior,
  Chinese non-match, deterministic tie-breaks, and empty results.
- Do not change the `searchVector` trigger in this audit. If CJK or
  accent-insensitive lexical support is required, authorize a separate additive
  migration and reindex plan.

---

## 8. Dense Retrieval assessment

### 8.1 Collection resolution

- Compatibility input: provider, model, immutable `modelRevision`, dimensions,
  distance metric, normalization, representation type, schema version.
- `configFingerprint = "sha256:" + first 32 hex of canonical JSON SHA-256`.
- `collectionName = "rf_chunks_" + first 16 hex of the fingerprint`.
- One Qdrant collection per compatibility fingerprint. There is no per-Workspace
  collection in V1.

T3-7 must resolve the active `EmbeddingConfig`, compute/read the active
fingerprint, and select the matching collection. It must never mix collections
or compare vectors from different fingerprints.

### 8.2 EmbeddingConfig selection and currentness

- A Workspace has at most one `EmbeddingConfig` (`workspaceId @unique`).
- `resolveEmbeddingContract` returns the non-secret compatibility contract.
- `resolveEmbeddingConfig` decrypts the API key only at the point of use and
  revalidates the destination binding.
- A generation is current only when:
  1. `EmbeddingGeneration.status = READY`;
  2. `generation.chunkSetId = DocumentVersion.activeChunkSetId`;
  3. `generation.configFingerprint = active Workspace config fingerprint`;
  4. `generation.representationType = "chunk"`;
  5. every `Embedding` row is `UPSERTED` (enforced by `READY` finalization).
- No second activation pointer exists, and T3-7 must not add one.

### 8.3 DocumentVersion and ChunkSet eligibility

For each authorized paper:

1. Resolve `Document` by `(workspaceId, paperId)`.
2. Require `Document.currentVersionId`.
3. Resolve `DocumentVersion` by `(workspaceId, id)`.
4. Require `DocumentVersion.status = READY`.
5. Require `DocumentVersion.activeChunkSetId`.
6. Resolve `ChunkSet` by `(workspaceId, id)`.
7. Require `ChunkSet.status = READY` and `documentVersionId` match.
8. Resolve `getCurrentEmbeddingGeneration(workspaceId, documentVersionId,
   activeFingerprint)`.

Historical versions and inactive chunk sets are excluded from candidate
generation. This preserves D-25 and prevents near-identical duplicate chunks.

### 8.4 Point ID and payload contract

- Point ID: deterministic UUIDv5 over
  `${workspaceId}:${embeddingGenerationId}:${documentChunkId}`.
- Required payload: `schemaVersion`, `workspaceId`, `documentId`,
  `documentVersionId`, `chunkSetId`, `documentChunkId`,
  `embeddingGenerationId`, `embeddingId`, `representationType`, `provider`,
  `model`, `modelRevision`, `dimensions`, `distanceMetric`, `normalization`,
  `configFingerprint`.
- Optional payload: `chunkerVersion` (builder support only; not currently
  passed by the index handler), `pageNumber`, `createdAt`.
- The payload contains no chunk text, no credentials, and no storage URLs.
- `workspaceId` is indexed as a tenant keyword; the other identity and
  compatibility fields are indexed as listed in §5.3.

### 8.5 Workspace filters

Every dense operation must include a mandatory Workspace filter. For T3-7 the
search filter must include:

```text
must:
  workspaceId = <server-derived workspaceId>
  embeddingGenerationId ∈ <active generation IDs for the authorized scope>
  configFingerprint = <active fingerprint>
```

Filtering only by Workspace and then discarding stale hits after similarity is
not sufficient: it can let stale points crowd out current points and weakens the
pre-similarity version/compatibility guarantee required by D-47 and `D-38`.
The active-generation filter is bounded by the scope's paper cap (25 in the
existing contract).

### 8.6 Required payload indexes

The existing indexes cover the baseline filters. `pageNumber` is payload-only
and not indexed; page-range filtering must be a post-filter with bounded
overfetch, or an additive index/payload change must be approved. `blockKind` is
not in the payload at all.

### 8.7 Candidate limits and score interpretation

- Dense candidate depth: baseline 100, with optional 2× overfetch to compensate
  for post-validation drops (max 200). Tunable.
- The Qdrant search returns results ordered by the collection's distance metric.
  RRF consumes **rank only**.
- Dense score is **not** comparable to lexical score. T3-7 must not normalize or
  add raw scores across retrievers.
- `Cosine` and `Dot` rank higher-is-better; `Euclid` and `Manhattan` rank
  lower-is-better. Qdrant handles ordering; T3-7 should not re-rank by raw score
  without metric-specific logic.

### 8.8 Missing or stale point behavior

- Missing collection: dense unavailable; lexical-only degraded result.
- Missing point for a canonical `Embedding` row: dense candidate absent; lexical
  still works; reconciliation may later repair.
- Qdrant point with no canonical row: drop.
- Point payload mismatch: drop.
- Point generation not in the active set: drop.
- Point chunk not in the active chunk set or not current: drop.
- Point row `syncStatus != UPSERTED`: drop.
- A generation in `FAILED`, `PENDING`, `EMBEDDING`, `SYNC_PENDING`, `SYNCING`,
  or `SUPERSEDED` is not eligible.

### 8.9 Qdrant timeout and failure behavior

- Query embedding failure: dense unavailable; lexical-only degraded.
- Qdrant network/timeout/5xx after bounded retries: dense unavailable;
  lexical-only degraded.
- Qdrant 401/403 or configuration error: dense unavailable; lexical-only
  degraded with a configuration-failure reason; alert.
- Collection dimension/distance mismatch: dense unavailable; configuration
  failure; no fallback to a different collection.
- Qdrant unavailable must not widen scope or fall back to another tenant's
  collection.

### 8.10 Compatibility validation

- Validate the collection's vector size and distance before use, or on first
  error. A mismatch is a configuration failure, not a reason to query another
  collection.
- Validate payload `configFingerprint`, `dimensions`, and `modelRevision`
  against the active contract.
- Never mix incompatible embedding spaces.
- The `configHash` (endpoint/batch/timeouts) is audit metadata only and is not
  part of collection identity.

### 8.11 Superseded generations

`SUPERSEDED` generations are retained for rollback/retention, but the current
implementation has no path that reactivates a `SUPERSEDED` generation. If the
Workspace switches back to an old configuration, the old generation remains
`SUPERSEDED` and will not satisfy `getCurrentEmbeddingGeneration`. This
contradicts the rollback wording in D-38 §14. T3-7 must treat `SUPERSEDED` as
ineligible. Rollback is not a T3-7 capability; if it is required, it needs a
separate approved fix. This is a P2 finding, not a tenant-safety issue.

---

## 9. Hybrid Retrieval and RRF proposal

### 9.1 Retrieval shape

T3-7 V1 should use **independent** candidate generation:

1. Lexical: PostgreSQL FTS over `DocumentChunk.searchVector` using the authorized
   active chunk-set set.
2. Dense: Qdrant search over the authorized active generation set.
3. Union by canonical `DocumentChunk.id`.
4. Fuse with Reciprocal Rank Fusion.
5. Deduplicate by chunk identity.
6. Deterministic tie-break.
7. Bound by per-paper cap and global limit.

Dense must not rerank the lexical list. That is the T4-1 design and does not
satisfy D-10b.

### 9.2 RRF

Baseline:

```text
score(chunk) = Σ 1 / (60 + rank_i(chunk))
```

where `rank_i` is the 0-based rank in each independent list. A chunk absent from
one list contributes only the other term. The constant `k = 60` is the approved
baseline from the Phase 3 architecture. It is a tunable parameter and should be
included in the evaluation harness; it should not be changed without measured
evidence.

### 9.3 Candidate depths

Baseline recommendations (tunable, pending benchmark):

| Parameter | Baseline | Rationale |
|---|---|---|
| Lexical candidate depth | 100 | Bounded, fits existing limits |
| Dense candidate depth | 100 | Independent recall; 2× overfetch allowed for validation drops |
| Global result limit | 10 default, 50 max | Existing API convention |
| Per-paper cap | 5 | Prevents one paper monopolizing results |
| RRF constant | 60 | Approved baseline |
| Query length | 2,000 characters | Existing convention |

### 9.4 Deduplication and tie-breaking

- Deduplicate by `DocumentChunk.id`.
- A chunk returned by both retrievers is marked `both`; ranks from each list are
  preserved.
- Deterministic tie-break for equal RRF scores:
  `paperId` asc, `pageNumber` asc, `ord` asc, `chunkId` asc.
- No map-order, random, or database-return-order dependence.
- Optional near-duplicate suppression is out of V1 scope.

### 9.5 Degenerate cases

| Case | Behavior |
|---|---|
| Lexical results only | Hybrid list is lexical-ranked; mode `lexical` if dense unavailable, otherwise fused with an empty dense list |
| Dense results only | Hybrid list is dense-ranked; lexical list empty |
| Both empty | Valid empty result |
| Duplicate chunk | One result, `retrieval=both`, best ranks |
| Multiple versions | Only current active version per document |
| Multiple chunk sets | Only active chunk set |
| Stale generation | Excluded before similarity and rejected after |
| Lexical failure | If no safe lexical path, return retryable 503; dense-only is allowed only if authorization and materialization are intact |
| Dense failure | Lexical-only degraded 200 |
| Both fail | 503 retryable infrastructure failure |
| Qdrant timeout | Lexical-only degraded 200 if lexical succeeds |
| Embedding not configured | Lexical-only degraded 200 |

### 9.6 No learned reranker

V1 must not introduce a learned reranker, external ranking service, or LLM
relevance judge. RRF over independent lists is the approved strategy. A reranker
would require a new architecture decision, evaluation data, latency budget, and
security review.

---

## 10. Filtering contract

### 10.1 Mandatory security filters

These are server-enforced and cannot be removed or weakened by the caller:

1. `workspaceId` from the authorized workspace context.
2. Workspace membership (`ACTIVE`, Workspace not deleted; archived Workspace is
   readable).
3. Resource read scope:
   - `WORKSPACE`: active member may read;
   - `PRIVATE`: only the owner may read; OWNER/ADMIN has no override;
   - `TASK_PARTICIPANTS`: fails closed in L1;
   - unknown scope: fails closed.
4. `WorkspacePaper.state = visible` for workspace and project scopes.
5. Current `Document.currentVersionId`.
6. `DocumentVersion.status = READY` and `activeChunkSetId`.
7. `ChunkSet.status = READY`.
8. Current `EmbeddingGeneration` for the active fingerprint (dense only).
9. `Embedding.syncStatus = UPSERTED` (dense only).

### 10.2 Optional user-facing filters (V1 proposal)

| Filter | V1 | Notes |
|---|---|---|
| Scope (`paper`, `project`, `workspace`) | Required | Existing contract |
| `scopeId` | Required for paper/project | Workspace-qualified; 404 for foreign/missing |
| `paperIds` | Optional, bounded | Must be a subset of the authorized scope; never widens |
| `pageFrom`, `pageTo` | Optional | Inclusive, 1-based; post-filter for dense |
| `blockKinds` | Optional | SQL for lexical; post-filter for dense because payload lacks `blockKind` |
| Document | No separate filter | Paper maps to one Document per Workspace |
| DocumentVersion | Not user-selectable | Current only per D-25 |
| ChunkSet | Not user-selectable | Active only |
| ChunkSet/source resource | Scope only | No cross-resource widening |
| Project / ResearchTask context | Project scope only | ResearchTask context is out of V1 |
| Historical versions | Not supported | Citations resolve directly later (T3-8) |
| Content type beyond `blockKind` | Not supported | No additional extraction type exists |

### 10.3 Filter construction rules

- Parse the request with a strict schema; reject unknown fields.
- Never accept `workspaceId` from the body.
- Build the authorization predicate first.
- Intersect caller filters with the authorized set; never union or widen.
- Apply Workspace/version/generation filters before similarity on both paths.
- A caller-supplied `paperId` outside the scope is a 404 or an empty result, not
  an expansion.
- Empty authorized set is a valid empty result for workspace/project; a direct
  paper scope denial is 404.

### 10.4 Archived behavior

- Archived Workspace: reads are allowed; retrieval reads are allowed; no writes.
- Archived `LibraryResource`: reads are allowed under the existing resolver.
- Archived `WorkspacePaper`: excluded from workspace and project retrieval;
  direct paper scope may still read if the Library resolver allows it.
- Archived project: remains readable/retrievable per D-20; no new filings.
- This audit recommends preserving the existing read semantics rather than
  inventing new retrieval-only exceptions.

---

## 11. Security and Workspace isolation audit

### 11.1 Proposed retrieval call graph

```
POST /api/w/[workspaceId]/retrieval
  → requireWorkspaceContext(routeWorkspaceId)
      → signed session → live user → ACTIVE membership → Workspace not deleted
  → retrieval domain re-check (defense in depth)
  → resolve scope:
      paper   → canAccessPaperForUser (Library resolver)
      project → workspace-qualified project + visible filings + read scope
      workspace → visible WorkspacePapers + read scope
  → resolve current Document / DocumentVersion / ChunkSet / generation set
  → lexical SQL with workspaceId + active chunkSetId set
  → dense Qdrant search with workspaceId + active generation set + fingerprint
  → validate every dense hit against canonical PostgreSQL
  → materialize Paper/Document/Chunk/Page provenance
  → bounded, no-store JSON response
```

### 11.2 Checklist

| # | Requirement | Finding |
|---|---|---|
| 1 | Workspace authorization before retrieval | Satisfied by `workspace-context` and the proposed domain re-check |
| 2 | Every Qdrant operation includes a mandatory Workspace filter | Existing scroll/count do; **vector search does not exist yet and must be added with a mandatory Workspace filter**. `deletePoints` is ID-based, not filter-based; it is not used by reading retrieval. |
| 3 | Caller filters cannot override mandatory filters | Required by strict schema + server-built filter; not yet implemented for canonical retrieval |
| 4 | Returned Qdrant IDs checked against canonical PostgreSQL records | Not yet implemented; must be mandatory |
| 5 | Cross-Workspace point IDs cannot leak metadata | UUIDv5 namespaced by Workspace; payload has no text; validation must drop mismatches |
| 6 | PRIVATE resources are owner-only | Satisfied by `library-access.ts`; no OWNER/ADMIN override |
| 7 | Workspace ADMIN/OWNER does not automatically access PRIVATE | Satisfied by policy; `PRIVATE` read requires `ownerId === userId` |
| 8 | Archived Workspace behavior is consistent | Reads allowed, writes denied; retrieval should follow read semantics |
| 9 | Historical DocumentVersions do not bypass visibility | Current-version-only contract; no caller version selector |
| 10 | Missing/stale/deleted/superseded records fail closed | Required by materialization validation; no fallback widening |
| 11 | Errors do not expose cross-Workspace identifiers | Uniform 404 for scope resources; sanitized logs |
| 12 | Pagination cannot cross tenant boundaries | Bounded top-K; no offset pagination |
| 13 | Future cache key includes tenant/auth dimensions | No cache in V1; key requirements specified in §13.10 |

### 11.3 SQL path

- Every SQL query includes `workspaceId` server-derived from the route context.
- Paper/project/workspace scope resolves to an authorized `chunkSetId` set.
- The lexical query uses `workspaceId` and `chunkSetId = ANY(...)`.
- Joins to `Document`/`DocumentVersion`/`Paper` are Workspace-qualified.
- A missing/foreign project or paper is indistinguishable from not found.
- No cross-Workspace `IN` list can be constructed because the authorized set is
  resolved first.

### 11.4 Qdrant path

- The Qdrant endpoint and API key are server-only deployment secrets.
- Search must be implemented through a wrapper that requires `workspaceId` and
  cannot be called without a filter.
- The filter must include Workspace, active generation IDs, and fingerprint.
- The response payload is not returned to the client. Only validated canonical
  IDs and metadata are returned.
- Qdrant is never an authorization source. A point that passes the Qdrant filter
  is still untrusted until PostgreSQL confirms:
  - canonical `Embedding` row exists, belongs to the Workspace, and is
    `UPSERTED`;
  - `EmbeddingGeneration` is current;
  - `DocumentChunk` belongs to the active `ChunkSet`/`DocumentVersion`;
  - `Document.currentVersionId` still points to that version;
  - the Library resource is still readable by the viewer.
- Any failure drops the hit. There is no fallback to raw payload data.

### 11.5 Time-of-check/time-of-use

Authorization and result materialization are separated by network calls to the
embedding provider and Qdrant. T3-7 must handle this explicitly:

- Resolve the authorized scope and active pointers at request start.
- Treat that resolution as a snapshot, not a permanent grant.
- Re-validate each returned chunk against canonical pointers and current
  resource visibility before including it.
- If a version is activated, a chunk set replaced, a resource archived, or a
  membership changed during the request, drop affected hits and fail closed.
- Do not return a mixture of old and new current versions in one response.
- A response may legitimately be smaller than the pre-change candidate set; it
  must not be enlarged from stale data.

Membership revocation after the response is outside request-time semantics; a
subsequent request re-reads membership and fails closed.

### 11.6 Authoritative security boundary

**Retrieval authorization is PostgreSQL + application policy. Qdrant payload
filtering is defense in depth, not proof of authorization.**

No result may be returned solely because Qdrant matched a filter. The canonical
PostgreSQL validation in §11.4 is mandatory.

### 11.7 Security findings

- No P0 security defect was found in the existing authorization primitives.
- The legacy retrieval route is tenant-scoped, but it uses non-canonical data
  and must not be used as the T3-7 security model.
- The current Qdrant client has no search operation; the new operation must
  enforce the Workspace filter by construction. This is a P2 implementation
  gap, not an existing leak.
- `deletePoints` is ID-based and does not itself assert a Workspace filter. Its
  current callers obtain IDs from workspace-scoped rows, so no leak was found;
  T3-7 does not need it for reads. Record as a defense-in-depth note.
- The future cache is a high-risk area. V1 should not cache.

---

## 12. D-31 assessment

### 12.1 Current status

`D-31` is **`PROPOSED`**. It is a technical/migration proposal, not an approved
Product Owner decision. The T3-6 decision `D-T36-03` explicitly deferred it to
T3-7. It was not activated by T3-6.

### 12.2 What it addresses

The legacy `PaperFileExtract` cache stores flat `unpdf(mergePages: true)` text
per `(ownerWorkspaceId, paperId)`. It has no pages, blocks, bboxes, chunk sets,
or embeddings. The T4-1 recovery retrieval reads only this cache. It can serve
papers that have no canonical `Document` yet.

### 12.3 What T3-6 changed

T3-6 created the canonical lifecycle and bounded lazy backfill. It did not change
the D-31 status. The backfill:

- selects only `ACTIVE`, `visible`, `WORKSPACE`-scoped resources;
- requires a canonical S3 `PaperFile`;
- excludes `PRIVATE`, archived, and source-less resources;
- does not create Documents for digest-only papers;
- never uses `PaperFileExtract` as canonical chunk input.

Therefore canonical coverage is not complete at cutover. A canonical-only T3-7
will return empty results for:

- papers not yet backfilled;
- `PRIVATE` papers whose owner has not reprocessed them;
- digest-only papers with no `WorkspacePaper`/`Document`;
- papers without canonical bytes.

### 12.4 Does T3-7 need a compatibility bridge?

Safety: no. Canonical-only retrieval is safe, tenant-scoped, and provenance-
preserving. It may return fewer results, but it does not violate authorization
or provenance.

Product continuity: yes, if unbackfilled papers must remain searchable. The
existing `/retrieval` route already provides a de facto legacy bridge, although
D-31 remains `PROPOSED`. That is a governance inconsistency: a legacy bridge is
live in code while the decision is not approved.

### 12.5 Recommendation

1. Do **not** silently activate D-31 in T3-7.
2. Implement T3-7 canonical retrieval as the authoritative path.
3. Keep the existing legacy route frozen, clearly labeled `legacy`, and outside
   the canonical RRF result set until D-31 is explicitly decided.
4. If product requires continuity, approve a bounded D-31 bridge with:
   - explicit `source: "legacy"` labeling;
   - no page/bbox/citation claims;
   - `ownerWorkspaceId` scoping;
   - only for papers with no current canonical version;
   - a bounded per-query cap;
   - no mixing of legacy and canonical chunks in the same RRF list;
   - removal criteria tied to backfill coverage;
   - tests for cross-Workspace isolation and duplicate suppression.

### 12.6 Blocking decision

The exact blocking decision is:

> **D-T37-11 / D-31:** Does T3-7 V1 ship canonical-only retrieval (accepting
> temporary coverage gaps), or does it activate a bounded, explicitly labeled
> legacy `PaperFileExtract` bridge for papers without a current canonical
> version?

This is a product decision. It does not block safe implementation of the
canonical path, but it blocks the final API cutover and acceptance criteria.

### 12.7 Duplicate and provenance rules if a bridge is approved

- Prefer canonical results for any paper with a current canonical version.
- Use legacy only when no canonical version exists.
- Never merge legacy and canonical chunks into one undifferentiated ranked list.
- Legacy results carry `retrievalSource: "legacy"` and no citation-ready offset
  or bbox claims.
- Legacy chunk identities are synthetic and must never be treated as
  `DocumentChunk.id`.
- Legacy data remains `ownerWorkspaceId`-scoped; no global Paper text access.

---

## 13. Proposed API contract

### 13.1 Route

Recommended: evolve the existing authenticated route
`POST /api/w/[workspaceId]/retrieval` into the canonical contract, with an
explicit response `schemaVersion`. No production UI consumer was found; the only
known consumers are two Playwright tests. If backward compatibility is desired,
add a new route and keep the legacy route frozen until D-31 is decided.

The workspace id is authoritative from the route. No body `workspaceId` is
accepted.

### 13.2 Request schema (proposal)

```json
{
  "scope": "paper" | "project" | "workspace",
  "scopeId": "string (required for paper/project, max 200)",
  "query": "string (1..2000 after trim)",
  "limit": 10,
  "filters": {
    "paperIds": ["string"],
    "pageFrom": 1,
    "pageTo": 20,
    "blockKinds": ["PARAGRAPH", "TABLE"]
  }
}
```

Rules:

- Strict object; unknown keys rejected.
- `query` is trimmed; empty/whitespace-only is `400 INVALID_QUERY`.
- `limit` is an integer `1..50`; default `10`.
- `scopeId` required and bounded for `paper`/`project`.
- `paperIds` bounded (max 25) and intersected with the authorized scope.
- `pageFrom <= pageTo`; both positive.
- `blockKinds` must be a subset of the `BlockKind` enum.

### 13.3 Response envelope (proposal)

```json
{
  "schemaVersion": 1,
  "workspaceId": "ws_...",
  "scope": { "kind": "workspace", "id": null },
  "query": "graph retrieval",
  "retrieval": {
    "mode": "hybrid" | "lexical" | "dense",
    "degraded": [
      { "code": "dense-unavailable", "retriever": "dense" }
    ],
    "counts": {
      "authorizedPapers": 3,
      "eligibleDocuments": 3,
      "denseGenerations": 2,
      "lexicalCandidates": 100,
      "denseCandidates": 100
    }
  },
  "limit": 10,
  "items": [
    {
      "chunkId": "chunk_...",
      "paper": { "id": "paper_...", "title": "..." },
      "document": { "id": "doc_...", "versionId": "dv_...", "version": 2 },
      "chunkSetId": "cs_...",
      "pageNumber": 7,
      "endPage": 7,
      "sectionPath": "3 Method > 3.2 ...",
      "blockKind": "PARAGRAPH",
      "bbox": { "x": 0, "y": 0, "w": 0, "h": 0 },
      "charStart": 120,
      "charEnd": 480,
      "text": "...",
      "textTruncated": false,
      "current": true,
      "retrieval": "both",
      "ranks": { "lexical": 3, "dense": 1 },
      "rrfScore": 0.032258
    }
  ]
}
```

Notes:

- `text` is bounded (for example 8,000 characters) with `textTruncated`; the
  canonical full text remains in PostgreSQL and is addressed by `chunkId`.
- Do not return Qdrant point IDs, embedding IDs, generation IDs, storage URLs,
  or raw Qdrant scores.
- `ranks` are 1-based in the public DTO for readability; RRF is computed from
  0-based internal ranks.
- `current: true` is guaranteed by the contract; it is included for downstream
  citation clarity.
- `bbox` may be null when the chunk has no validated geometry.

### 13.4 Result provenance fields

At minimum, a result should contain:

- Paper identity (`paperId`, title; authors optional).
- Document identity (`documentId`).
- DocumentVersion identity (`documentVersionId`, version).
- ChunkSet identity (`chunkSetId`).
- DocumentChunk identity (`chunkId`).
- Page reference (`pageNumber`, `endPage`, `sectionPath`).
- Structural context (`blockKind`, `bbox`, `charStart`, `charEnd`).
- Text (bounded) and truncation flag.
- Retrieval source (`lexical`, `dense`, `both`).
- Original ranks and RRF score.
- Workspace/scope context in the envelope.
- Version-currentness information (`current: true`).

Do not expose internal storage URLs, private metadata, credentials, raw vectors,
or unnecessary internal IDs.

### 13.5 Pagination and bounded semantics

- V1 supports bounded top-K only.
- No offset or cursor pagination.
- No "page 2" semantics that could scan across tenants or unbounded result sets.
- If a later cursor is added, it must be opaque, signed/validated, and include
  the authorization snapshot; it must never be a raw offset.

### 13.6 Error codes

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `INVALID_INPUT` | Malformed body/fields |
| 400 | `INVALID_QUERY` | Empty/whitespace-only query |
| 400 | `QUERY_TOO_LONG` | Query exceeds 2,000 characters |
| 400 | `INVALID_SCOPE` | Missing/invalid scope or scopeId |
| 401 | `AUTHENTICATION_REQUIRED` | No valid session |
| 404 | `WORKSPACE_NOT_FOUND` | Missing/inaccessible Workspace |
| 404 | `PAPER_NOT_FOUND` | Missing/foreign/inaccessible paper |
| 404 | `PROJECT_NOT_FOUND` | Missing/foreign project |
| 503 | `RETRIEVAL_UNAVAILABLE` | Both retrievers or PostgreSQL unavailable |
| 504 | `RETRIEVAL_TIMEOUT` | Overall deadline exceeded without a safe partial result |

Dense-only failure is not an error; it returns `200` with `mode: "lexical"` and
a `degraded` entry.

### 13.7 Timeouts

Recommended baseline (tunable):

- Overall request deadline: 8 seconds.
- Dense search (including query embedding): 3 seconds.
- Lexical query: 3 seconds.
- Qdrant transport timeout: bounded per request, not the global 15-second
  indexing timeout.

If the deadline expires after lexical results are available, return a degraded
partial result with a deadline reason. If no safe result is available, return
504.

### 13.8 Rate limits

The repository has no general HTTP rate limiter. T3-7 must not add a new queue or
scheduler. Recommended V1 posture:

- Document the absence of a retrieval-specific rate limiter.
- Apply a per-user/per-Workspace soft limit at the existing edge or in-process
  if the deployment provides one.
- Add a follow-up rate-limit decision if abuse is observed.
- Return `429 RATE_LIMITED` only when a limiter actually exists.

This is a P2 operational gap, not a readiness blocker.

### 13.9 Observability

Emit structured events with:

- `requestId` from the existing logging context;
- `workspaceId`;
- scope kind and id presence (not the raw private id if not needed);
- `mode`, `degraded` codes;
- authorized paper count, eligible document count, dense generation count;
- lexical/dense candidate counts;
- latency for authorization, scope resolution, embedding, Qdrant, lexical, and
  materialization;
- result count;
- error code.

Never log query text, chunk text, vectors, credentials, or raw Qdrant payloads.
Use the existing logger and redaction.

### 13.10 Caching

Recommended V1: `Cache-Control: private, no-store` and no server-side cache.

If a cache is added later, the key must include at least:

- `workspaceId`;
- `userId`;
- role/membership version or a short TTL;
- access scope and resource state;
- scope kind/id;
- authorized paper/chunk-set set;
- active `DocumentVersion` and `EmbeddingGeneration` identities;
- active `configFingerprint`;
- normalized query and filters;
- result limit.

A cache that omits any authorization dimension is a tenant-leak risk and must be
rejected in review.

### 13.11 Consumer neutrality

The retrieval service should expose a general-purpose canonical search contract
that can later be consumed by:

- Research Journey;
- paper reading/exploration;
- AI agents;
- research conversations;
- citation generation.

V1 must not import or depend on `Citation`, `Conversation`, or agent runtime
models. It returns canonical chunk/page provenance that those layers can use
later.

---

## 14. Retrieval quality evaluation plan

### 14.1 Principle

A successful HTTP response is not evidence of good retrieval. T3-7 acceptance
requires a measured baseline. Do not invent target scores before measuring.

### 14.2 Benchmark dataset

Create a small curated corpus (for example 3–5 papers, 40–80 queries) with:

- one English paper with clear section structure;
- one paper with tables/figures and OCR or mixed text provenance;
- one Persian-language or Persian-heavy document;
- one Chinese-language document;
- one near-duplicate or superseded-version scenario;
- a `PRIVATE` resource;
- a second Workspace with an adversarial near-identical paper.

Each query should record:

- query text and language;
- intended scope (`paper`, `project`, `workspace`);
- expected evidence as canonical chunk IDs and page numbers;
- whether the answer is exact-match, semantic, phrase, identifier, multi-document,
  or no-answer;
- optional expected rank cutoff.

### 14.3 Query categories

1. Exact term/identifier (lexical strength).
2. Phrase match.
3. Semantic paraphrase (dense strength).
4. Cross-lingual or translated query (only where supported).
5. Persian exact and morphological variant.
6. Chinese semantic query (dense-only expectation).
7. Multi-document synthesis.
8. Page-specific evidence.
9. No relevant result.
10. Conflicting/superseded version (current must win).
11. Cross-Workspace adversarial query (must return nothing from the other
    tenant).
12. `PRIVATE` owner vs non-owner.
13. Archived resource/project behavior.
14. Stale/missing Qdrant point behavior.

### 14.4 Metrics

- Recall@K (K = 5, 10).
- Precision@K (K = 5, 10).
- MRR@10.
- nDCG@10.
- Latency p50/p95 for lexical, dense, and hybrid.
- Lexical-only vs dense-only vs hybrid contribution.
- Zero-result rate.
- Degradation rate and reason distribution.
- Cross-tenant leakage count (must be zero).
- Determinism: identical query twice yields identical ordering.

### 14.5 Baseline process

1. Build the labeled dataset.
2. Measure lexical-only on the canonical corpus.
3. Measure dense-only on the canonical corpus with a pinned model.
4. Measure hybrid RRF.
5. Record absolute numbers and confidence intervals where meaningful.
6. Agree acceptance thresholds with product **after** the baseline, not before.
7. Re-run on any chunker, model, normalization, RRF, or candidate-depth change.

The legacy route may be recorded as a product baseline, but it is not
quality-comparable because its corpus and chunking differ.

### 14.6 Security tests as mandatory correctness tests

The following are pass/fail correctness tests, not quality metrics:

- cross-Workspace paper/project scope returns 404 or empty;
- cross-Workspace Qdrant point is never returned;
- `PRIVATE` non-owner gets 404/empty; OWNER/ADMIN does not override;
- `TASK_PARTICIPANTS` fails closed;
- archived Workspace read behavior matches policy;
- historical version is not returned by normal retrieval;
- stale/superseded generation is not returned;
- forged/mismatched Qdrant payload is dropped;
- caller filters cannot remove workspace/scope predicates;
- pagination cannot cross tenants;
- cached response (if ever added) is keyed by authorization dimensions;
- errors do not leak cross-tenant identifiers.

---

## 15. Operational failure-mode analysis

| Failure | Deterministic behavior | Classification |
|---|---|---|
| Qdrant unavailable | Lexical-only `200`, `degraded: dense-unavailable` | Degraded result |
| Qdrant timeout | Lexical-only `200` if lexical completes; otherwise `504` | Degraded / retryable |
| Qdrant 401/403 | Lexical-only `200`, `degraded: dense-configuration-error`; alert | Configuration failure |
| Qdrant collection missing | Lexical-only `200`, `degraded: dense-collection-missing` | Configuration/degraded |
| Collection dimension/distance mismatch | Lexical-only `200`, `degraded: dense-incompatible`; alert | Configuration failure |
| Fingerprint mismatch | Dense generation excluded; lexical-only `200` | Degraded |
| Embedding generation incomplete | Dense skipped for affected documents; lexical-only `200`, `degraded: dense-not-ready` | Degraded |
| Embedding generation `FAILED` | Same as incomplete; alert on rate | Degraded |
| Stale/missing Qdrant point | Drop point; lexical still works; counts show the gap | Degraded |
| Embedding generation `SUPERSEDED` | Excluded | Normal |
| Query embedding failure | Lexical-only `200`, `degraded: embedding-failed` | Degraded |
| Embedding not configured | Lexical-only `200`, `degraded: embeddings-not-configured` | Valid degraded |
| Empty query | `400 INVALID_QUERY` | Client error |
| Oversized query | `400 QUERY_TOO_LONG` | Client error |
| Empty candidate set | `200` empty, `mode` reflects available retrievers | Valid empty |
| PostgreSQL unavailable | `503 RETRIEVAL_UNAVAILABLE` | Retryable infrastructure |
| Lexical query failure, dense healthy | Dense-only only if authorization and materialization are intact; otherwise `503` | Degraded/retryable |
| Both retrievers fail | `503` | Retryable infrastructure |
| Overall deadline exceeded with safe partial | `200` degraded partial | Degraded |
| Overall deadline exceeded without safe result | `504` | Retryable |
| Reconciliation lag | Dense may miss recently activated chunks; lexical covers; document eventual consistency | Normal/degraded |
| Version activation during retrieval | Snapshot at start; revalidate; drop stale hits; no mixed versions | Fail closed |
| ChunkSet replacement during retrieval | Same as version activation | Fail closed |
| Membership/resource change during retrieval | Revalidate; drop affected hits; subsequent requests deny | Fail closed |
| Workspace archived during retrieval | Read remains allowed; no write | Normal |

Distinctions:

- **Valid empty result:** no authorized/eligible candidates; `200`.
- **Degraded result:** one retriever unavailable; `200` with reasons.
- **Retryable infrastructure failure:** PostgreSQL or both retrievers failed;
  `503`/`504`.
- **Authorization failure:** uniform `404` (or `401` for no session).
- **Configuration failure:** dense disabled/degraded with a configuration
  reason; never a silent query of another collection.

No fallback may widen scope or expose data that PostgreSQL has not validated.

---

## 16. T3-7 V1 scope and non-goals

### 16.1 In scope

- Canonical lexical retrieval over `DocumentChunk.searchVector`.
- Canonical dense retrieval over the current `EmbeddingGeneration` and Qdrant.
- Independent candidate generation and RRF fusion.
- Mandatory Workspace, scope, version, chunk-set, generation, and fingerprint
  filters before similarity.
- Canonical result materialization and provenance.
- Version/generation eligibility and currentness.
- Bounded result contract and deterministic ordering.
- Security tests, including cross-tenant adversarial cases.
- Degradation and observability.
- A retrieval evaluation harness and baseline.

### 16.2 Out of scope unless separately justified and approved

- Citation schema and resolver (T3-8).
- Conversation migration (T4-4).
- Full RAG orchestration.
- Agent workflows.
- LLM answer generation.
- Learned reranking or external relevance services.
- New embedding model selection (the model remains a user decision; T3-7 consumes
  the configured contract).
- New document extraction engines.
- OCR changes.
- Knowledge Graph redesign or graph database.
- UI redesign.
- New queue or scheduler.
- Physical per-Workspace Qdrant collections.
- Cross-Workspace search.
- Historical-version search.
- Unrelated Project Manager or Journey changes.
- Backfilling `PRIVATE`/archived/digest-only papers as part of retrieval.
- Activating D-31 without a separate product approval.

### 16.3 Optional V1 quality additions (require approval)

- Additive lexical normalization for CJK or accent folding.
- Additive Qdrant `blockKind` payload field and reindex.
- Page-number payload index.
- Near-duplicate suppression.
- Snippet/highlight generation.

---

## 17. Decision register

### 17.1 Existing approved decisions preserved

| ID | Decision | Status | T3-7 effect |
|---|---|---|---|
| `D-10b` | Persisted per-Workspace embeddings; independent dense + lexical; RRF; compatibility filters; lexical fallback | `APPROVED` | T3-7 implements it |
| `D-22` | Workspace-owned document representations | `APPROVED` | All chunks/embeddings are Workspace-scoped |
| `D-25` | Current active version/chunk set only | `APPROVED` | No historical retrieval |
| `D-26` | Dependency-based retention | `APPROVED` | No purge in T3-7 |
| `D-32` | Pinned citations; explicit re-anchor | `APPROVED` | Retrieval does not auto-follow historical citations |
| `D-37` | Qdrant is the intended vector store | `APPROVED` direction | Dense uses Qdrant |
| `D-38` | Qdrant topology/payload/sync/currentness | Resolved technical architecture; production model pending | T3-7 consumes collection/payload/currentness |
| `D-47` | Workspace/version filters before similarity; Qdrant never authorizes | `APPROVED` requirement | Mandatory pre-similarity filters and PostgreSQL validation |

### 17.2 Proposed T3-7 decisions

| ID | Question | Evidence | Proposed decision | Alternatives | Security/data implications | Migration implications | Implementation consequences | Owner/approval | Status |
|---|---|---|---|---|---|---|---|---|---|
| `D-T37-01` | Which chunks are eligible? | D-25; `Document.currentVersionId`; `DocumentVersion.activeChunkSetId`; `getCurrentEmbeddingGeneration` | Current active `DocumentVersion` + active `ChunkSet` + current generation only | All versions; caller-selected version | Prevents cross-version mixing and historical bypass | None | Resolve pointers in SQL; validate after dense retrieval | Engineering (preserves D-25) | `PRESERVED` |
| `D-T37-02` | How do lexical and dense combine? | D-10b; ADR-011; Phase 3 §9.6 | Independent top-K lists; RRF `k=60`; union by `DocumentChunk.id`; deterministic tie-break | Dense rerank of lexical; learned reranker; score normalization | No score comparability; no cross-space mixing | None | Build two retrievers and a fusion layer | Engineering (preserves D-10b) | `PRESERVED` |
| `D-T37-03` | How are Qdrant version/generation filters enforced? | D-47; `D-38` §9.3; `EmbeddingGeneration` | Filter by `workspaceId` + active `embeddingGenerationId` set + `configFingerprint` before similarity | Workspace-only filter + post-filter; per-Workspace collections | Prevents stale points crowding current results; defense in depth | None; requires Qdrant client match-any support | Extend Qdrant search/filter types; resolve active generation IDs | Engineering | `PROPOSED` |
| `D-T37-04` | How are Qdrant hits validated? | Qdrant is derived; D-47 | Validate payload, `Embedding` row, `DocumentChunk`, current pointers, resource visibility; drop fail closed | Trust Qdrant payload; trust scores | Critical tenant/provenance boundary | None | Add canonical materialization and validation stage | Engineering | `PROPOSED` |
| `D-T37-05` | What is the result DTO? | Mission requirements; existing chunk provenance | Fields in §13.3–§13.4 | Minimal IDs only; include internal IDs | No storage URLs; no cross-tenant identifiers | None | Define typed DTO and tests | Engineering; product review recommended | `PROPOSED` |
| `D-T37-06` | What are the bounds? | Existing API; Phase 3 §9.6 | Limit 1–50 default 10; per-paper cap 5; lexical 100; dense 100 (2× overfetch max 200) | Deep pagination; unbounded | Prevents tenant-crossing scans | None | Constants and tests; benchmark tunables | Engineering | `PROPOSED` |
| `D-T37-07` | How are failures classified? | §15 | Distinguish valid empty, degraded, retryable, authorization, configuration | 500 on any dense failure; silent fallback | No silent widening | None | Typed error/degradation taxonomy | Engineering | `PROPOSED` |
| `D-T37-08` | What caching policy? | Tenant risk; no cache exists | `private, no-store`; no server cache in V1 | Shared cache; per-user cache now | Prevents cross-tenant cache leaks | None | Response headers; no cache layer | Engineering | `PROPOSED` |
| `D-T37-09` | What observability? | Existing logging/redaction | Structured counts/latency/degraded codes; never query/text/vector | Log query text | Privacy | None | Add events and tests | Engineering | `PROPOSED` |
| `D-T37-10` | Which lexical languages are supported? | `searchVector` uses `simple`; no CJK segmentation/stemming/unaccent | V1 `simple` exact-token baseline; English/Persian/Arabic/French/German best-effort; Chinese dense-only; no stemming claim | Add language-specific configs; add CJK expansion; add unaccent | Quality/resilience; no security impact | Optional additive migration for CJK/accent normalization | Document limitation; optional enrichment | Product + engineering | `OPEN` |
| `D-T37-11` | What is the D-31 disposition? | D-31 `PROPOSED`; D-T36-03; backfill scope; live legacy route | Canonical-only T3-7 V1; keep legacy route frozen/labeled; do not silently activate D-31 | Activate bounded bridge now; remove legacy route | A bridge must be workspace-scoped, labeled, no citations | None for canonical; bridge may need no schema | API cutover/acceptance depends on approval | Product | `OPEN` |
| `D-T37-12` | Which filters are V1? | Mission; schema; payload indexes | Mandatory scope/workspace; optional `paperIds`, page range, `blockKinds`; no historical/version filters | Full filter matrix; payload changes | Caller filters never weaken authorization | Optional payload/index migration | Define schema and post-filter behavior | Product + engineering | `PROPOSED` |
| `D-T37-13` | What is the query embedding contract? | `client.embedBatch` sends identical input; normalization applied only by worker | Use same provider/model/revision/dimensions/metric/normalization; normalize query vector; add `inputType` only if the selected model requires it and bump fingerprint | Assume symmetric; add input-type now | Wrong query embedding silently degrades recall; fingerprint mismatch risk | Additive fingerprint change if input type added | Query embedding + normalization + tests | Product (model) + engineering | `OPEN` |
| `D-T37-14` | What are the timeouts/rate limits? | No retrieval limiter; Qdrant default 15s | Overall 8s; dense/lexical 3s each; no new limiter; document gap | New limiter; longer timeouts | Availability | None | Deadline handling and tests | Engineering/ops | `PROPOSED` |
| `D-T37-15` | How is quality measured? | Mission; no canonical benchmark | Curated dataset; Recall/Precision/MRR/nDCG/latency; baseline before targets | Invent target scores | Prevents false acceptance | None | Build evaluation harness | Product + engineering | `PROPOSED` |
| `D-T37-16` | Is superseded-generation rollback in scope? | D-38 §14 says retained for rollback; code never reactivates `SUPERSEDED` | T3-7 treats `SUPERSEDED` as ineligible; rollback is not a T3-7 capability | Add reactivation now | No security impact; product expectation risk | Separate additive change if required | Document limitation; optional follow-up | Engineering + product | `DEFERRED` |

### 17.3 Deferred decisions

| ID | Decision | Reason |
|---|---|---|
| `D-T37-17` | Historical-version retrieval | D-25 excludes it; T3-8 handles direct citation resolution |
| `D-T37-18` | Near-duplicate suppression | Quality enhancement, not required for V1 |
| `D-T37-19` | Learned reranker | New architecture/service; not justified |
| `D-T37-20` | ANN/HNSW index | Exact/current scale does not justify it |
| `D-T37-21` | Physical per-Workspace Qdrant collections | D-38 defers physical isolation |
| `D-T37-22` | Cross-Workspace search | Prohibited by tenancy |

---

## 18. P0/P1/P2/P3 findings

### P0 — release/security blockers

**None found.**

No unresolved tenant-isolation defect, canonical-data contradiction, or
authorization gap was identified.

### P1 — must be resolved or explicitly bounded before/at acceptance

| ID | Finding | Evidence | Impact | Required action |
|---|---|---|---|---|
| `P1-01` | D-31 legacy-bridge disposition is unresolved | D-31 `PROPOSED`; D-T36-03 defers to T3-7; legacy route live | Canonical cutover may regress unbackfilled/private/digest papers; governance inconsistency | Approve D-T37-11 before API cutover |
| `P1-02` | Lexical language support is unspecified and Chinese FTS is not viable | `to_tsvector('simple', ...)`; no CJK segmentation/stemming/unaccent | Lexical-only fallback is poor for Chinese and exact-form-limited for others | Approve D-T37-10 or authorize additive lexical migration |
| `P1-03` | Production embedding model and query/document input contract are unresolved | `EmbeddingConfig` model pending; client sends identical input; normalization only in worker | Dense quality/compatibility cannot be accepted | Approve D-T37-13; select model before dense quality acceptance |
| `P1-04` | Live Qdrant and real embedding endpoint remain unverified | T3-5/T3-5a acceptance limitations | Dense retrieval cannot be claimed as live-verified | Provide infrastructure or explicitly accept the limitation for T3-7 |

### P2 — bounded engineering/operational findings

| ID | Finding | Evidence | Impact | Action |
|---|---|---|---|---|
| `P2-01` | Qdrant client has no vector search and no match-any filter | `apps/web/lib/qdrant/client.ts` | Dense retrieval cannot be implemented without new client code | Add `search`/filter support in T3-7 |
| `P2-02` | No canonical lexical/dense retrieval exists | No SQL FTS query; no Qdrant search | T3-7 is greenfield on top of existing schema | Implement in T3-7 |
| `P2-03` | Payload lacks `blockKind`; `pageNumber` not indexed | `buildEmbeddingPayload`; `PAYLOAD_INDEXES` | Dense block-kind/page filters require post-filter or payload change | Post-filter V1; optional additive payload change |
| `P2-04` | Superseded-generation rollback is documented but not implemented | `finalizeEmbeddingGeneration`; `getCurrentEmbeddingGeneration`; no reactivation | Config rollback expectation may fail | Treat rollback as deferred; fix separately if required |
| `P2-05` | No retrieval rate limiting | Repository search | Abuse/latency risk | Defer or use edge limiter; document |
| `P2-06` | Published shared decision registers are stale for T3-5/T3-6 | HEAD `P0`/`DEVELOPMENT_ROADMAP` vs working tree | Implementers may read stale status | Publish corrections in a separate documentation mission; T3-7 report is authoritative for T3-7 |
| `P2-07` | Legacy route response shape is consumed by two Playwright tests | `apps/web/tests/project-filing.spec.ts` | API cutover breaks tests | Update tests in T3-7 implementation |
| `P2-08` | Canonical coverage excludes PRIVATE/archived/digest-only papers | `document-backfill.ts` | Canonical retrieval may be empty where legacy worked | Covered by D-31 decision |
| `P2-09` | No retrieval observability events exist | Existing log catalog has no retrieval events | Operational blind spot | Add T3-7 events |
| `P2-10` | TOCTOU between authorization and materialization must be handled explicitly | Proposed call graph | Stale hit could be returned without revalidation | Implement revalidation/drop-fail-closed |

### P3 — improvements/known limitations

| ID | Finding | Notes |
|---|---|---|
| `P3-01` | ANN/HNSW not needed at current scale | Exact filtered search is acceptable; tune later |
| `P3-02` | Near-duplicate suppression deferred | Optional per-paper text-hash suppression |
| `P3-03` | Query highlighting/snippets deferred | UI enhancement |
| `P3-04` | Per-paper cap and RRF constant need benchmark tuning | Baseline only |
| `P3-05` | Historical-version search deferred | D-25; citations resolve directly later |
| `P3-06` | Cross-Workspace dedupe remains D-30 deferred | Do not introduce a shared content catalog |
| `P3-07` | Telemetry dashboards for retrieval quality/latency deferred | Follow-up ops work |

---

## 19. Required approvals

### 19.1 D-31 disposition (product)

**Question:** Does T3-7 V1 ship canonical-only retrieval, or activate a bounded
legacy `PaperFileExtract` bridge for papers without a current canonical version?

**Recommendation:** Canonical-only T3-7 V1. Keep the existing legacy route frozen
and clearly labeled until backfill coverage or a separate D-31 approval. Do not
mix legacy and canonical chunks.

**Consequences of alternatives:**

- Canonical-only: safest provenance; temporary search gaps for unbackfilled,
  private, and digest-only papers.
- Bounded bridge: preserves continuity; requires explicit legacy labeling, no
  citations, workspace scoping, duplicate suppression, and removal criteria.
- Remove legacy route immediately: simplest code, largest UX regression.

### 19.2 Lexical language support (product + engineering)

**Question:** Is the `simple` exact-token lexical baseline acceptable for V1,
with Chinese served by dense retrieval only, or must lexical CJK/accent
normalization be added before acceptance?

**Recommendation:** Accept the `simple` baseline as an explicit V1 limitation;
authorize a separate additive lexical-normalization migration only if Chinese
lexical fallback during Qdrant outage is a product requirement.

**Consequences:**

- Baseline: no schema change; fast delivery; documented quality limitation.
- Additive normalization: better multilingual lexical recall; requires migration,
  reindex, and acceptance tests.
- Per-language FTS configs: rejected for a six-language product; one document can
  contain multiple languages.

### 19.3 Production embedding model and query input contract (product + engineering)

**Question:** Which provider/model/revision/dimensions/metric/normalization is
the production embedding contract, and does the model require distinct query vs
document input types or prefixes?

**Recommendation:** Decide the model before dense quality acceptance. Implement
T3-7 parameterized now. If the model is asymmetric, add an explicit input-type
field to the compatibility fingerprint before any production vectors are
written.

**Consequences:**

- Symmetric model: simplest; no fingerprint change.
- Asymmetric model without input-type support: silent quality degradation.
- Adding input type after vectors exist: requires a new fingerprint/collection
  and re-embedding.

### 19.4 Live dense verification (product + ops)

**Question:** Will live Qdrant and a real embedding endpoint be provided for
T3-7 acceptance, or is the T3-5/T3-5a infrastructure limitation accepted for
T3-7?

**Recommendation:** Provide live infrastructure for final dense acceptance. If
not possible, accept T3-7 with the same explicit limitation and do not claim
live dense verification.

### 19.5 V1 filter set and result DTO (product + engineering)

**Question:** Approve the V1 filter set (scope, `paperIds`, page range,
`blockKinds`) and the result DTO in §13.

**Recommendation:** Approve as proposed. Defer historical, content-type beyond
`blockKind`, and cross-resource filters.

### 19.6 Approval recording

No approval is granted by this report. When granted, record the decisions in the
canonical decision register in a separate, controlled documentation update. Do
not treat this report as the approval record.

---

## 20. Recommended implementation milestones

### M1 — Canonical scope and lexical retrieval

- Resolve authorized scope to current `Document`/`DocumentVersion`/`ChunkSet`.
- Implement SQL FTS over `DocumentChunk.searchVector`.
- Materialize canonical results with page/offset/bbox/section provenance.
- Implement strict request validation and response envelope.
- Tests: scope ACL, current-version eligibility, FTS ranking, phrase handling,
  empty results, deterministic tie-break, Persian/Arabic token behavior, Chinese
  non-match, no cross-tenant results.

### M2 — Dense retrieval

- Add Qdrant vector search and match-any filter support.
- Add a workspace-mandatory search wrapper.
- Resolve active generations and query embedding; apply normalization.
- Pre-filter by Workspace, active generation IDs, and fingerprint.
- Validate every hit against canonical PostgreSQL.
- Tests: collection resolution, fingerprint mismatch, stale/superseded
  generation, missing point, payload mismatch, dimension mismatch, Qdrant
  failure, cross-Workspace point rejection.

### M3 — Hybrid fusion and API integration

- Implement independent lexical/dense candidate lists and RRF.
- Implement per-paper cap, global limit, deterministic ordering.
- Implement degradation taxonomy, timeouts, error mapping, `no-store`.
- Add structured observability.
- Update the route and affected tests; decide route cutover per D-31.
- Tests: RRF math, duplicate union, one-retriever fallback, both-fail behavior,
  deadline behavior, response contract.

### M4 — Evaluation and adversarial security

- Build the curated benchmark dataset and grader.
- Record lexical-only, dense-only, and hybrid baselines.
- Run mandatory cross-tenant/private/archived/historical/stale tests.
- Record latency percentiles and degradation rates.
- Agree acceptance thresholds after the baseline.

### M5 — Acceptance and documentation

- Independent acceptance with no fabricated live-infrastructure claims.
- Update the T3-7 implementation report and decision register in a separate
  controlled documentation mission.
- Record remaining D-31, model, and infrastructure conditions.

---

## 21. Exact test and audit evidence

### 21.1 Commands executed

| Command | Result |
|---|---|
| `git rev-parse --abbrev-ref HEAD` | `feat/t3-3-chunk-persistence` |
| `git rev-parse HEAD` | `04898a2f04965ec45218eb9ce0e9c2e228f0d0fb` |
| `git remote -v` | `origin` and `upstream` configured; push target `origin` |
| `git rev-parse --abbrev-ref --symbolic-full-name @{u}` | `origin/feat/t3-3-chunk-persistence` |
| `git fetch origin --prune` | completed; no local history change |
| `git rev-list --left-right --count HEAD...origin/feat/t3-3-chunk-persistence` | `0 0` |
| `git status --porcelain=v1` | 10 modified tracked files; 4 untracked top-level entries |
| `git status --porcelain=v1 -uall` | 35 total entries; 25 untracked |
| `git cat-file -t b8489dd...` | `commit` |
| `git log --oneline -1 b8489dd...` | `feat(documents): complete T3-6 document lifecycle` |
| `git log --oneline -15` | T3-6 runtime and acceptance commits present |
| `corepack pnpm --filter @paper-viewer/web exec vitest run lib/retrieval.test.ts lib/qdrant/client.test.ts "app/api/w/[workspaceId]/retrieval/route.test.ts"` | 3 files passed, 16 tests passed |

### 21.2 Files inspected (read-only)

Core schema/runtime:

- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261206120000_t3_3_chunk_persistence/migration.sql`
- `packages/db/prisma/migrations/20261208160000_t3_5_embedding_metadata/migration.sql`
- `packages/db/src/embedding-identity.ts`
- `packages/db/src/embeddings.ts`
- `packages/db/src/document-lifecycle.ts`
- `packages/db/src/chunking.ts`
- `packages/core/src/chunking.ts`
- `apps/web/lib/retrieval.ts`
- `apps/web/app/api/w/[workspaceId]/retrieval/route.ts`
- `apps/web/lib/qdrant/client.ts`
- `apps/web/lib/qdrant/config.ts`
- `apps/web/lib/embedding/sink.ts`
- `apps/web/lib/embedding/config.ts`
- `apps/web/lib/embedding/client.ts`
- `apps/web/lib/embedding/provider.ts`
- `apps/web/lib/embedding/types.ts`
- `apps/web/lib/embedding/index-task-handler.ts`
- `apps/web/lib/embedding/reconcile.ts`
- `apps/web/lib/library-access.ts`
- `apps/web/lib/paper-access.ts`
- `apps/web/lib/projects.ts`
- `apps/web/lib/api-workspace.ts`
- `apps/web/lib/workspace-context.ts`
- `apps/web/lib/background/workspace-guard.ts`
- `apps/web/lib/documents/document-backfill.ts`
- `apps/web/lib/documents/document-lifecycle.ts`
- `apps/web/lib/paper-file-replacement.ts`
- `apps/web/lib/paper-text.ts`

Tests:

- `apps/web/lib/retrieval.test.ts`
- `apps/web/lib/retrieval.db.test.ts`
- `apps/web/app/api/w/[workspaceId]/retrieval/route.test.ts`
- `apps/web/lib/qdrant/client.test.ts`
- `apps/web/lib/embedding/index-task-handler.db.test.ts`
- `packages/db/tests/chunk-persistence.db.test.ts`
- `packages/db/tests/chunk-persistence-migration.test.ts`
- `packages/db/tests/embedding-identity.test.ts`
- `packages/db/tests/library-resource.db.test.ts`
- `packages/db/tests/visibility-enforcement.db.test.ts`
- `packages/db/tests/document-tenancy.db.test.ts`
- `apps/web/tests/project-filing.spec.ts`

Architecture documents:

- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/D-38-QDRANT-EMBEDDING-ARCHITECTURE-DECISION-PROPOSAL.md`
- `docs/architecture/D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md`
- `docs/architecture/QDRANT_ALIGNMENT.md`
- `docs/architecture/SECURITY_DESIGN.md`
- `docs/architecture/T3-6-READINESS-AUDIT.md`
- `docs/architecture/T3-6-FINAL-ACCEPTANCE-REPORT.md`
- `docs/architecture/T3-6-FINAL-DECISION-AND-PUBLICATION-REPORT.md`
- `docs/architecture/T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md`
- `docs/architecture/ARCHITECTURAL_DECISIONS.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/P3-ROADMAP.md`
- `docs/architecture/EMBEDDING-QDRANT-OPERATIONS-RUNBOOK.md`

### 21.3 Evidence not available

The following were **not** verified and are not claimed:

- a live Qdrant instance;
- a real embedding provider/model endpoint;
- a real Qdrant snapshot/restore drill;
- a live Docling/OCR/VLM service;
- disposable-PostgreSQL execution of the DB-backed retrieval/embedding suites
  (they are skipped without the documented test database environment variable);
- production latency, quality, or recall numbers.

The targeted unit suites that do not require live infrastructure passed
(16/16).

---

## 22. Known limitations

1. **No canonical retrieval implementation exists.** T3-7 is greenfield on top of
   published T3-1..T3-6 foundations.
2. **Live dense infrastructure is unverified.** Qdrant and a real embedding model
   remain infrastructure-dependent.
3. **Lexical FTS is exact-token `simple`.** No stemming, accent folding, or CJK
   segmentation. Chinese lexical retrieval is not viable in V1; dense retrieval
   is the only path.
4. **D-31 is unresolved.** Canonical coverage excludes unbackfilled, private,
   archived, and digest-only papers. The legacy route is live but not approved as
   D-31.
5. **Production embedding model is pending.** Query/document input asymmetry is
   not modeled today.
6. **Superseded-generation rollback is not implemented.** D-38's rollback
   wording overstates current behavior.
7. **No retrieval rate limiter or cache exists.** V1 should be `no-store`.
8. **No canonical evaluation dataset exists.** T3-7 must build one before
   claiming quality.
9. **Published shared decision registers are stale.** The working-tree
   amendments are preserved but not published by this mission.
10. **Legacy route response shape is tested by Playwright.** An API cutover must
    update those tests.
11. **Qdrant `blockKind` filtering requires a post-filter or payload change.**
    Page-number filtering is also post-filter unless indexed.
12. **No per-request Qdrant timeout override exists today.** The client uses a
    global configured timeout; T3-7 may need a bounded search-specific timeout.

---

## 23. Next implementation mission definition

### 23.1 Mission

**T3-7 Retrieval v2 Implementation** — canonical lexical + dense + hybrid
retrieval over the published T3-1..T3-6 substrate, with mandatory tenant
isolation, canonical provenance, bounded results, and measured evaluation.

### 23.2 Preconditions

- Record approvals for `D-T37-10`, `D-T37-11`, `D-T37-13`, and the V1 filter/DTO
  contract, or explicitly scope them as acceptance conditions.
- Confirm the production embedding model and whether query/document inputs are
  symmetric.
- Confirm whether live Qdrant/model infrastructure is available for acceptance.
- Preserve the existing working tree; do not publish unrelated concurrent work.

### 23.3 Deliverables

- A canonical retrieval service (scope resolution, lexical, dense, fusion,
  materialization, degradation).
- Qdrant vector search + match-any filter support with a mandatory Workspace
  filter.
- Query embedding with configured normalization.
- API contract update or a new canonical route, with `private, no-store`.
- Structured observability events and redaction tests.
- Unit, DB, integration, adversarial security, and evaluation harness tests.
- A T3-7 implementation report with exact evidence and explicit limitations.

### 23.4 Acceptance criteria

- All security tests pass with zero cross-tenant leakage.
- Current-version/current-generation eligibility is enforced and tested.
- Dense hits are validated against canonical PostgreSQL; forged/stale hits are
  dropped.
- Lexical and dense candidate generation are independent; RRF is deterministic.
- Degraded behavior is deterministic and never widens scope.
- Bounded result semantics and `no-store` are implemented.
- Evaluation baseline is recorded; no target scores are invented.
- No live-infrastructure claim is made without verification.
- No runtime/schema change is published outside the authorized T3-7 scope.

### 23.5 Non-goals

The non-goals in §16.2 apply unchanged. In particular, do not implement Citation
(T3-8), Conversation (T4-4), RAG orchestration, agents, LLM answers, learned
reranking, new embedding models, new extraction engines, OCR changes, graph
redesign, UI redesign, a new queue, physical per-Workspace collections, or D-31
without explicit approval.

---

**End of report.**
