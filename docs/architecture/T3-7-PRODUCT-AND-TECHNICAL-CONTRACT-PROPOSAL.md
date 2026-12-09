# T3-7 Product and Technical Contract Proposal

**Status:** `PROPOSAL — PENDING USER APPROVAL FOR PRODUCT DECISIONS`
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Baseline HEAD:** `044fc4a166a789ccefb1f16bbbb378bec49a486a`
**Predecessor:** `docs/architecture/T3-7-READINESS-AUDIT.md` (`CONDITIONALLY READY`)
**Document type:** architecture and product-contract proposal. No Retrieval runtime, tests, schema, migrations, package manifests, configuration, shared decision registers, or roadmap files were modified.

> **Approval notice.** This document resolves engineering questions and
> recommends product choices. It does **not** approve a new product decision.
> Decisions marked `RECOMMENDED_PENDING_USER_APPROVAL` require explicit user
> authorization. Decisions marked `BLOCKED` cannot be completed without the
> named external input. Decisions marked `ENGINEERING_DECISION_FINALIZED` are
> technical choices that do not require product approval and are consistent with
> the existing approved architecture.

---

## 1. Executive summary

T3-7 is the canonical Retrieval layer for ResearchFlow. It must serve the
Research Journey and knowledge-work experience, not merely a RAG pipeline. The
published T3-1 through T3-6 foundation already provides the canonical data path:

```
Paper → PaperFile → Document → DocumentVersion → ExtractionRun
→ ExtractedPage → ExtractionBlock → ChunkSet → DocumentChunk
→ EmbeddingGeneration → Embedding → Qdrant
```

The readiness audit found no P0 blocker and returned `CONDITIONALLY READY` with
four P1 conditions:

1. D-31 legacy `PaperFileExtract` disposition.
2. Lexical language support contract.
3. Production embedding model and query/document input contract.
4. Live Qdrant and real embedding endpoint verification.

This proposal resolves the questions that can be resolved from repository
evidence and leaves only genuine product/external decisions open.

**Recommendations in one page:**

- **D-31:** Ship canonical-only T3-7 V1 (Option A). Preserve the existing legacy
  route as a separate, frozen compatibility path. Never mix legacy results into
  canonical RRF. Do not activate D-31 without explicit approval.
- **Lexical:** Adopt the minimal V1 contract (Option A): PostgreSQL `simple`
  FTS, exact-token/case-folded matching, `ts_rank_cd`, Chinese served by dense
  retrieval. Document the language limitations. Defer CJK segmentation, accent
  folding, and Persian/Arabic normalization to a separately approved additive
  migration and reindex.
- **Embedding:** Finalize the engineering rule that query and document inputs
  must use the same provider/model/revision/dimensions/metric/normalization and
  the query vector must be normalized exactly like document vectors. The
  production model selection remains `BLOCKED` pending explicit user choice and
  model evaluation. Do not invent a model.
- **Infrastructure:** Use three acceptance levels. Level 1 is sufficient to
  begin implementation. Level 1 + Level 2 is required for independent dense-path
  acceptance. Level 3 is required before claiming operational readiness.
- **API:** Add a new canonical route
  `POST /api/w/[workspaceId]/retrieval/v2`, keep the legacy route frozen, and
  use strict request validation, bounded top-K results, `private, no-store`, and
  a provenance-preserving DTO. Do not expose Qdrant point IDs, embedding IDs,
  collection names, storage URLs, or raw vectors.
- **Hybrid:** Keep independent lexical and dense retrieval, RRF `k = 60`,
  deduplication by `DocumentChunk.id`, deterministic tie-breaking, current
  version/generation only, canonical PostgreSQL validation of dense hits, and
  lexical fallback. The values are initial defaults, not proven optimums.
- **Security:** Authorization is PostgreSQL + application policy. Qdrant filters
  are defense in depth, never the authorization source. PRIVATE is owner-only
  with no OWNER/ADMIN override. All failures fail closed.

**Final readiness assessment:** `CONDITIONALLY READY TO IMPLEMENT`. Level 1
lexical/canonical/API work can begin now. Dense implementation can begin in a
parameterized form, but dense quality acceptance is blocked on the production
model and Level 2 infrastructure. API filters/DTO and D-31 require product
approval before final cutover.

---

## 2. Readiness audit reference and baseline

### 2.1 Baseline verification

| Check | Result |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `044fc4a166a789ccefb1f16bbbb378bec49a486a` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Remote HEAD after fetch | `044fc4a166a789ccefb1f16bbbb378bec49a486a` |
| Divergence | `0 0` |
| Staged files before work | none |
| Modified tracked files | 10 |
| Untracked entries (`-uall`) | 25 |
| Total porcelain entries | 35 |
| Published readiness report | `docs/architecture/T3-7-READINESS-AUDIT.md` present |

The baseline matches the expected publication. The readiness report was read in
full. No reset, clean, stash, branch switch, rebase, or history rewrite was
performed.

### 2.2 Concurrent work preserved

The following existing work is intentionally preserved and is not part of this
proposal:

- 10 modified tracked files: `apps/web/package.json`, `package.json`, and eight
  shared architecture documents.
- 25 untracked entries: the extraction benchmark script and document, four
  `docs/product/` files, and the `services/docling/` sidecar/tests/cache.
- `docs/product/` remains untouched.

The Docling client/runtime under `apps/web/lib/documents/docling/` is tracked and
published. The `services/docling/` sidecar is untracked concurrent work. T3-7
query-time retrieval consumes persisted canonical chunks and does not require
the sidecar to be running.

### 2.3 What the audit established

The audit verified from actual code and schema:

- `DocumentChunk.searchVector` exists with a GIN index and a `simple` FTS
  trigger.
- No canonical FTS query implementation exists.
- `EmbeddingGeneration`/`Embedding` metadata and currentness exist.
- Qdrant collection/payload/sink/reconciliation exist.
- The Qdrant client has no vector search and no match-any filter.
- The legacy retrieval route uses `PaperFileExtract`, not canonical chunks.
- Authorization primitives enforce Workspace scope and PRIVATE owner-only.
- Live Qdrant and a real embedding endpoint remain unverified.

This proposal does not re-litigate those findings. It converts them into
implementation-ready contracts and approval requests.

---

## 3. D-31 evaluation: legacy retrieval disposition

### 3.1 Current state

`D-31` is `PROPOSED` in the canonical register and was deferred to T3-7 by
`D-T36-03`. It was not approved by T3-6.

The repository already contains a live legacy retrieval path:

- Route: `POST /api/w/[workspaceId]/retrieval`.
- Implementation: `apps/web/lib/retrieval.ts`.
- Corpus: `PaperFileExtract.textContent` only.
- Chunking: application-side deterministic character chunks.
- Dense: optional query-time embedding rerank of the lexical top-24.
- Provenance: synthetic chunk IDs; no page, block, bbox, offsets, `ChunkSet`, or
  `DocumentChunk` identity.
- Consumers: no production UI consumer found; two Playwright tests use the route.

T3-6 does not treat `PaperFileExtract` as canonical. Lazy backfill selects only
`ACTIVE`, `visible`, `WORKSPACE`-scoped resources with a canonical `PaperFile`.
It excludes `PRIVATE` and archived resources and does not create Documents for
digest-only papers. Canonical T3-7 therefore has incomplete coverage at cutover.

### 3.2 Option comparison

| Criterion | Option A — canonical-only V1 | Option B — explicit bounded legacy bridge |
|---|---|---|
| Product continuity | Temporary gaps for unbackfilled, private, archived, and digest-only papers | Preserves search continuity during backfill |
| Canonical data integrity | Canonical results only; no legacy contamination | Requires strict separation and duplicate suppression |
| Security | Simplest: one canonical authorization/materialization path | Must independently prove `ownerWorkspaceId` scoping, Library visibility, and no cross-tenant text |
| Provenance | Full `DocumentChunk`/page/bbox/offset provenance | Legacy results have no page/bbox/citation provenance; must be labeled |
| Migration cost | Low: new canonical route; legacy route frozen | Medium: routing, labeling, duplicate logic, bounded caps, removal criteria |
| Retrieval quality | Page-aware chunks and dense/hybrid recall | Flat text; lower quality; not comparable |
| Long-term maintenance | One retrieval model to maintain | A temporary second path that can become permanent debt |

### 3.3 Recommendation: Option A

**Recommendation:** `RECOMMENDED_PENDING_USER_APPROVAL` — canonical-only T3-7 V1.

Rules for Option A:

1. The canonical `/retrieval/v2` route operates exclusively on `DocumentChunk`.
2. The existing `/retrieval` route remains a separately labeled compatibility
   path and is not part of the canonical Hybrid Retrieval pipeline.
3. Legacy results never appear in canonical RRF results.
4. No citation, page, bbox, or provenance equivalence is implied for legacy
   results.
5. The legacy route may be frozen and deprecated with an explicit removal
   criterion tied to backfill coverage.
6. D-31 remains `PROPOSED`; this recommendation is not an approval.

### 3.4 If Option B is approved

Option B is implementable, but only with all of the following:

- A separate response section (for example `legacyItems`) or a separate
  `retrievalSource: "legacy"` result list; never silently merged into the
  canonical RRF `items`.
- Legacy results only for papers with **no current canonical `DocumentVersion`**.
- Canonical results always win for a paper with a current version; legacy is
  suppressed for that paper.
- `ownerWorkspaceId` scoping and the same Library read resolver are enforced.
- No cross-Workspace text and no global `Paper` text access.
- No page/bbox/offset/citation claims.
- Legacy chunk identities are synthetic and must never be presented as
  `DocumentChunk.id`.
- A bounded per-query legacy cap (for example 5 results) and a total response
  bound.
- A removal criterion tied to backfill coverage.
- Cross-tenant, private-resource, duplicate-suppression, and no-mixing tests.

### 3.5 D-31 conclusion

T3-7 can proceed safely with Option A. The canonical path, canonical security
model, and canonical result DTO do not depend on D-31. D-31 only determines
whether a separate legacy compatibility surface remains part of the product
experience and whether the final API cutover can remove the old route.

This is a product decision. It does not block Level 1 implementation.

---

## 4. Lexical language contract

### 4.1 Verified current baseline

Evidence:

- `DocumentChunk.searchVector` is `tsvector`.
- The trigger is:
  `to_tsvector('simple', COALESCE(NEW."text", ''))`.
- A GIN index exists on `searchVector`.
- No `CREATE EXTENSION` for `unaccent`, `pg_trgm`, `zhparser`, or `pg_bigm`
  exists in the repository.
- No canonical FTS query exists in application code.
- Chunks are immutable once `ChunkSet` is `READY`.
- `DocumentChunk.text` is the canonical text.

What `simple` provides and does not provide:

| Property | `simple` baseline |
|---|---|
| Case folding | Yes, lowercases tokens |
| Tokenization | Default PostgreSQL parser; whitespace/punctuation boundaries |
| Language-specific stemming | No |
| Accent folding | No |
| CJK word segmentation | No; contiguous CJK runs are not segmented into words |
| Persian/Arabic orthographic normalization | No |
| Stop-word removal | No |
| Query parsing | Application chooses; `websearch_to_tsquery` is safe |
| Ranking | `ts_rank_cd` or `ts_rank`; no cross-retriever score comparability |

### 4.2 Language behavior matrix

This matrix is about **lexical retrieval**, not UI localization.

| Language | Current lexical behavior | V1 consequence |
|---|---|---|
| English | Exact-token, case-folded; no stemming | Good for identifiers/terms; dense carries morphological/semantic variants |
| Persian | Whitespace tokenization; no stemming or variant mapping | Exact forms only; dense carries variants |
| Arabic | Whitespace tokenization; no stemming or diacritic normalization | Exact forms only; dense carries variants |
| French | Whitespace tokenization; accents preserved; no stemming | Accented forms must match; dense carries variants |
| German | Whitespace tokenization; no compound splitting or stemming | Exact compounds only; dense carries variants |
| Simplified Chinese | No word segmentation; contiguous runs are not searchable by character/word | Lexical FTS is **not viable**; dense is the V1 path |

UI localization in six languages does not imply six lexical configurations. One
document can also contain multiple languages, so a single per-request language
configuration is not a safe product assumption.

### 4.3 Option A — minimal V1 lexical contract (recommended)

**Recommendation:** `RECOMMENDED_PENDING_USER_APPROVAL`.

Contract:

1. Use the existing `simple` `searchVector` and GIN index.
2. Normalize and trim the query; reject empty/whitespace-only at the API.
3. Bound the query to 2,000 characters.
4. Use `websearch_to_tsquery('simple', $query)` with parameterized SQL.
5. Rank with `ts_rank_cd(searchVector, tsquery)`; optional normalization `32`
   for bounded diagnostics, with unchanged ordering.
6. Deterministic tie-break: rank desc, `paperId` asc, `pageNumber` asc, `ord`
   asc, `chunkId` asc.
7. Apply Workspace and active chunk-set predicates before the FTS match.
8. Return a valid empty result when the `tsquery` has no lexemes or the
   authorized chunk set is empty.
9. Do not claim universal multilingual lexical support.
10. Use dense retrieval for Chinese and for semantic/morphological variants in
    other languages.
11. Do not add schema, extension, or index dependencies in V1.

Known limitations to publish in the API documentation and product notes:

- No stemming (`running` does not match `run`).
- No accent folding (accented and unaccented forms differ).
- No CJK segmentation (Chinese lexical search is not viable).
- No Persian/Arabic orthographic normalization.
- No phrase-level cross-language guarantees.

### 4.4 Option B — enhanced multilingual lexical contract (deferred)

Option B is technically possible but is not the smallest safe V1. Each
enhancement must be evaluated separately.

#### B1. CJK segmentation

| Item | Implication |
|---|---|
| Dependencies | `zhparser` (SCWS) or `pg_bigm` are external extensions, not currently declared; application-side CJK bigram expansion is an alternative with no extension |
| Migration | Add a normalized search-text column or change the trigger; reindex existing chunks |
| Index | New GIN/GiST/bigram index; possibly a second index |
| Query | Query must use the same segmentation/bigram expansion |
| Operations | Extension installation/upgrade/backup availability on the deployment PostgreSQL |
| Tests | Chinese word/character queries, mixed Chinese/English, ranking, false positives |
| Risk | Quality is unbenchmarked; changes stored search representation and may require a chunker/search-text version bump |

#### B2. Accent-insensitive matching

| Item | Implication |
|---|---|
| Dependencies | PostgreSQL `unaccent` extension (contrib) |
| Migration | `CREATE EXTENSION unaccent`; an immutable wrapper for index use; new expression index or generated column; reindex |
| Index | Expression/computed-column index |
| Query | Apply the same normalization to the query text |
| Operations | Extension must be available on managed PostgreSQL and included in restore/upgrade procedures |
| Tests | Accented/unaccented pairs across French/German/English; mixed-language documents |
| Risk | Does not solve CJK or stemming; adds a deployment dependency |

#### B3. Persian and Arabic normalization

| Item | Implication |
|---|---|
| Dependencies | Application-side mapping (for example Arabic/Persian yeh and kaf variants, tatweel, diacritics) or a custom immutable SQL function |
| Migration | Normalize at write time or add a generated search column; reindex |
| Index | Existing GIN may be reused only if the indexed text is normalized |
| Query | Apply the identical mapping to the query |
| Operations | Mapping tables must be versioned and tested |
| Tests | Variant pairs, diacritics, tatweel, mixed Arabic/Persian |
| Risk | Query-only normalization does not match raw stored text; write-time normalization changes the lexical representation |

#### B4. Language-specific configurations

| Item | Implication |
|---|---|
| Dependencies | PostgreSQL language configurations/stemmers where available; language detection |
| Migration | Multiple search vectors or a language column; reindex |
| Index | Multiple indexes or a composite strategy |
| Query | Require reliable language detection |
| Operations | Detection errors and mixed-language documents produce inconsistent results |
| Tests | Mixed-language documents, false detection, fallback |
| Risk | High complexity for a six-language product; not recommended for V1 |

### 4.5 Lexical conclusion

Adopt Option A. Do not add extensions or migrations now. If Chinese lexical
fallback during Qdrant outage is a product requirement, approve a separate,
targeted additive migration (B1/B2/B3 as applicable) with a reindex plan and a
benchmark. Option B remains `DEFERRED` until that product need is explicit.

---

## 5. Embedding and query-input contract

### 5.1 Verified current implementation

| Property | Current state |
|---|---|
| Providers | `openai-compatible` only |
| `EmbeddingConfig` fields | provider, baseUrl, model, modelRevision, dimensions, distanceMetric, normalization, batchSize, timeoutMs, encrypted API key + destination binding |
| Model revision | `modelRevision` is stored; default `unpinned` is an explicit placeholder |
| Dimensions | Validated positive integer; API max 8,192 |
| Distance metrics | `Cosine`, `Dot`, `Euclid`, `Manhattan` |
| Normalization | `provider`, `l2`, `none`; applied by `validateAndNormalizeVectors` in the index worker |
| Wire body | `{ "model": config.model, "input": inputs }`; no `input_type`, no query/document prefix |
| Max input | 32,000 characters per input in the client; no token-level cap |
| Batch | Config batch size, capped at 256; the proposed T3-7 query path uses a one-item query batch |
| Retries | 429/500/502/503 with 1s/2s delays; other errors surface immediately |
| Timeout | Config timeout, 1s–120s, default 30s |
| Fingerprint | provider, model, modelRevision, dimensions, distanceMetric, normalization, representationType, schemaVersion |
| Collection | One per fingerprint; `rf_chunks_<16 hex>` |
| Point ID | UUIDv5 over Workspace + generation + chunk |
| Re-embedding | New fingerprint → new generation/collection; old retained, then `SUPERSEDED` |

### 5.2 Three distinct embedding operations

1. **Document passage embedding:** `DocumentChunk.text` from the active
   `ChunkSet`, with the configured model, normalization, and representation
   policy. This is the existing `embedding.index` path.
2. **Query embedding:** the trimmed user query, using the **same** vector-space
   contract as document passages. It must be normalized identically.
3. **Re-embedding after configuration change:** a new `EmbeddingGeneration` for
   the new compatibility fingerprint, a new collection, and a rebuild from
   canonical chunks. It must never mix old and new vectors.

### 5.3 Required production model contract

The production model selection is `BLOCKED`. The approval packet must record all
of the following before production vectors are written:

| Required property | Requirement |
|---|---|
| Provider | Must be a supported wire format; today only `openai-compatible` |
| Model identifier | Exact model name or deployment identifier |
| Immutable revision | Immutable model revision; `unpinned` is not acceptable for production |
| Output dimensions | Integer; must match the provider's actual vector length and the collection |
| Similarity metric | One of the supported metrics; must match the collection |
| Normalization | `provider`, `l2`, or `none`; must be applied identically to document and query vectors |
| Maximum input tokens | Documented model limit; must cover the measured maximum canonical chunk length and the maximum query length |
| Truncation policy | Prefer reject/limit over silent truncation; if truncation is required, it must be explicit and included in the input/representation contract |
| Query input type | Whether the model expects a query-specific input type/task/prefix |
| Document input type | Whether the model expects a passage/document-specific input type/task/prefix |
| Prefix/instruction behavior | Exact query/document prefixes or instructions, if any |
| Batch constraints | Provider batch limit; must be ≤ the existing 256 cap and compatible with `batchSize` |
| Error behavior | Rate limits, timeouts, malformed responses, dimension mismatches, and redaction requirements |
| Retry behavior | Query retries must fit inside the retrieval deadline; indexing retries remain worker-bounded |
| Compatibility fingerprint consequences | Every property that changes the vector space must be part of the fingerprint or model identity |

### 5.4 Query/document asymmetry

The current client sends the same `input` array for both document and query
embedding. There is no `input_type`, task instruction, or prefix.

This is safe only if the selected model is symmetric. If the model requires
distinct query/passage inputs:

- The provider adapter must gain an explicit input-type/prefix parameter.
- The query path and the document index path must both use it consistently.
- The property must be represented in the compatibility fingerprint or model
  identity before production vectors are written.
- Existing vectors from a differently constructed space must not be reused.

If asymmetry is discovered after vectors exist, the only safe path is a new
fingerprint, new collection, and full re-embedding. That is a migration, not a
query-time toggle.

### 5.5 Normalization and dimensions

- Query vectors must be passed through the same validation and normalization as
  document vectors. The existing `validateAndNormalizeVectors` is the correct
  rule: exact count, dimensions, finite numbers, then `l2` if configured.
- The client itself returns raw provider vectors; it does not normalize. T3-7
  must not call the client and compare raw query vectors to normalized document
  vectors.
- The collection's vector size and distance metric must be validated against
  the active config/fingerprint before search, or on the first error.
- A dimension or metric mismatch is a configuration failure, not a reason to
  query another collection.

### 5.6 Maximum input and truncation

- The existing client enforces a 32,000-character cap per input. It does not
  enforce a model token limit.
- The chunker targets approximately 512 tokens and hard-splits oversized
  content, but the exact maximum depends on the extraction content and chunker
  configuration.
- The API query is bounded to 2,000 characters.
- The production model must be able to accept the measured maximum canonical
  chunk and the maximum query. If it cannot, the implementation must reject or
  apply an explicit representation policy; it must not silently truncate while
  hashing the full text as the input fingerprint.
- If truncation becomes part of the representation, `computeInputFingerprint`
  and the compatibility/representation contract must reflect the actual input.

### 5.7 Errors, retries, and deadlines

- Use the existing typed `EmbeddingError` taxonomy.
- Do not leak provider response bodies, API keys, or stack traces.
- Query embedding must use a retrieval-scoped deadline and bounded retries. The
  existing 1s/2s retry schedule must not exceed the dense-search budget.
- Rate-limit/timeout failures degrade to lexical retrieval; configuration and
  destination-binding failures also degrade dense but are logged as
  configuration errors.
- Indexing retries remain the existing worker behavior and are independent of
  the query path.

### 5.8 Re-embedding and configuration changes

- Changing provider, model, revision, dimensions, distance metric,
  normalization, representation type, or vector-space input policy creates a
  new compatibility fingerprint and a new collection.
- Changing only endpoint, batch size, or timeout changes `configHash`, not the
  fingerprint; it must not create a new collection.
- A new generation becomes current only when it is `READY` and its chunk set is
  the active chunk set.
- The previous `READY` generation is retained, then marked `SUPERSEDED`.
- T3-7 treats `SUPERSEDED` as ineligible. Rollback by switching back to an old
  config is not implemented today; this is deferred and must not be promised as
  a T3-7 capability.

### 5.9 Embedding contract status

- Engineering rule: `ENGINEERING_DECISION_FINALIZED` (same contract, normalize
  query, validate, fingerprint any vector-space change).
- Production model selection: `BLOCKED` pending user choice, model evaluation,
  and Level 2/3 verification.
- Do not alter `EmbeddingConfig` in this mission and do not create a production
  model configuration.

---

## 6. Infrastructure verification levels

### 6.1 Level 1 — code and contract readiness

Required evidence:

- Unit tests for scope resolution, eligibility, lexical SQL construction,
  normalization, RRF math, DTO validation, and error mapping.
- Mocked adapter tests for embedding success/failure/timeout.
- Deterministic Qdrant client contract tests (request shape, filter construction,
  collection compatibility, retries, redaction).
- Query embedding contract tests (same model/config, normalization, dimension
  validation, deadline).
- Security tests for cross-Workspace, PRIVATE, `TASK_PARTICIPANTS`, archived
  resources, historical versions, stale/superseded generations, and caller
  filter weakening.
- Failure/degradation tests for Qdrant unavailable, collection missing,
  fingerprint mismatch, embedding failure, empty results, timeouts, and both
  retrievers failing.
- No live infrastructure required.

### 6.2 Level 2 — controlled integration readiness

Required evidence:

- A disposable Qdrant instance (not installed or launched by this mission).
- A test embedding endpoint or an explicitly approved deterministic test
  provider.
- Collection creation and compatibility verification.
- Real vector search with Workspace and active-generation filters.
- Missing/stale point behavior.
- Superseded/inactive generation exclusion.
- Failure recovery and reconciliation interaction.
- Cross-Workspace adversarial point tests.
- No production credentials or production data.

### 6.3 Level 3 — production operational readiness

Required evidence:

- Actual production embedding model and provider.
- Actual deployment Qdrant configuration, network, authentication, and secrets.
- Performance and latency checks at realistic corpus size and concurrency.
- Monitoring, alerting, reconciliation cadence, and recovery drills.
- Production backup/restore or rebuild evidence.
- No claim of production readiness without this evidence.

### 6.4 Acceptance-level mapping

| Stage | Required level |
|---|---|
| Beginning implementation | Level 1 is sufficient; do not block local development on unavailable infrastructure |
| Independent code acceptance (lexical/canonical/API) | Level 1 |
| Independent code acceptance (dense path) | Level 1 + Level 2; if Level 2 is unavailable, accept explicitly as conditional and do not claim live dense verification |
| Declaring T3-7 operationally ready | Level 3 |

---

## 7. Hybrid Retrieval contract

### 7.1 Retrieval shape

T3-7 V1 uses independent candidate generation:

1. **Lexical:** PostgreSQL FTS over `DocumentChunk.searchVector`, filtered by
   Workspace and the authorized active `chunkSetId` set.
2. **Dense:** Qdrant search over the authorized active
   `embeddingGenerationId` set and the active `configFingerprint`.
3. **Union:** by canonical `DocumentChunk.id`.
4. **Fusion:** Reciprocal Rank Fusion.
5. **Deduplication:** by canonical chunk identity.
6. **Ordering:** deterministic score and tie-break.
7. **Bounds:** per-paper cap and global limit.
8. **Validation:** every dense hit is revalidated against PostgreSQL before
   materialization.

Dense must not rerank the lexical list. That is the T4-1 recovery design and does
not satisfy D-10b.

### 7.2 Initial defaults (not proven optimal)

| Parameter | Initial default | Notes |
|---|---|---|
| RRF constant `k` | 60 | Preserve approved baseline; tune only with benchmark evidence |
| Lexical candidate depth | 100 | Bounded |
| Dense search request limit | 200 | Overfetch for validation drops |
| Dense validated rank depth | 100 | RRF uses the first 100 valid hits |
| Global result limit | 10 default, 50 max | Existing convention |
| Per-paper cap | 5 | Prevents one paper monopolizing results |
| Query max length | 2,000 characters | Existing convention |
| Result text cap | 8,000 characters | With `textTruncated` |
| Overall deadline | 8 seconds | Tunable |
| Dense budget | 3 seconds | Including query embedding |
| Lexical budget | 3 seconds | Tunable |

These are initial defaults. They must be benchmarked and may change without
reopening the architecture.

### 7.3 RRF formula

Using 0-based ranks in each independent list:

```text
rrf(chunk) = Σ_i 1 / (k + rank_i(chunk)),  k = 60
```

If a chunk appears in only one list, only that term is present. A chunk returned
by both lists receives both terms. Raw lexical and dense scores are not added,
normalized, or compared.

### 7.4 Duplicate handling

- Deduplicate by `DocumentChunk.id`.
- If the same chunk appears in both lists, retain one item with
  `retrieval = "both"` and both ranks.
- If a dense result maps to a chunk already present from lexical, merge; do not
  create a second item.
- A chunk returned twice by a malformed dense response is collapsed to its best
  dense rank.
- Do not deduplicate across different papers or different chunks.

### 7.5 Deterministic ordering

Final ordering:

1. RRF score descending.
2. `paperId` ascending.
3. `pageNumber` ascending.
4. `ord` ascending.
5. `chunkId` ascending.

No map iteration order, database return order, random tie-break, or wall-clock
value may affect ordering. The same query against the same canonical state must
produce the same order.

The per-paper cap is applied after deterministic ordering: retain at most 5
items per paper, then apply the global limit. This prevents one paper from
monopolizing the response without changing the relative order of retained items.

### 7.6 Missing retriever behavior

| Available retriever | Behavior |
|---|---|
| Both | Hybrid RRF |
| Lexical only | Lexical-only result; `mode = "lexical"`; degraded reason for dense |
| Dense only | Dense-only result only if canonical validation and authorization remain intact; `mode = "dense"`; degraded reason for lexical |
| Neither | `503` if the failure is infrastructure; valid empty `200` only when both retrievers completed and produced no candidates |

A dense-only fallback is not allowed to skip canonical PostgreSQL validation.
If PostgreSQL is unavailable, dense-only cannot be safely materialized and the
request fails with `503`.

### 7.7 Partial failure behavior

- Qdrant timeout/unavailable: lexical-only `200`, `degraded` reason.
- Embedding provider failure: lexical-only `200`, `degraded` reason.
- Collection missing/incompatible: lexical-only `200`, configuration reason.
- Some documents lack a current generation: dense covers eligible documents;
  lexical covers all eligible documents; response reports dense coverage counts
  and a `dense-not-ready` degradation if partial.
- Some dense hits are stale/invalid: drop them; lexical results remain; report
  `dense-stale-hits-dropped` in counts/reasons.
- Lexical SQL failure with healthy dense: dense-only only if PostgreSQL
  canonical validation and authorization are intact; otherwise `503`.
- Both retrievers fail: `503`.

### 7.8 Superseded and stale data

- `SUPERSEDED`, `FAILED`, `PENDING`, `EMBEDDING`, `SYNC_PENDING`, and `SYNCING`
  generations are excluded before search.
- A point whose payload generation is not in the active set is dropped.
- A point whose `Embedding.syncStatus` is not `UPSERTED` is dropped.
- A point whose canonical chunk/version/chunk-set/current pointer disagrees with
  PostgreSQL is dropped.
- A point from another Workspace is dropped and logged as an isolation anomaly.
- Dropping a stale/dense hit never widens the search or falls back to another
  collection.

### 7.9 Version activation and chunk-set replacement races

- Resolve the authorized scope and current pointers at request start; treat that
  as a snapshot.
- Revalidate each candidate before materialization.
- If a version is activated or a chunk set is replaced during the request, drop
  hits that are no longer current.
- Do not return a mixture of old and new current versions in one response.
- A newly activated version may be absent until the next request. This is
  deterministic and safe; it is not a reason to query historical versions.
- A response may be smaller than the pre-change candidate set; it must never be
  enlarged from stale data.

### 7.10 No learned reranker

V1 does not introduce a learned reranker, external ranking service, LLM
relevance judge, or cross-encoder. RRF over independent lists is the approved
strategy. A reranker requires a new architecture decision, evaluation data,
latency budget, and security review.

---

## 8. API request contract

### 8.1 Route and authentication

Recommended canonical route:

```text
POST /api/w/[workspaceId]/retrieval/v2
```

The existing `POST /api/w/[workspaceId]/retrieval` remains the legacy
compatibility path under D-31 Option A. It is frozen and is not part of the
canonical contract.

Authentication and authorization:

- Signed session via the existing workspace context.
- `workspaceId` is authoritative from the route; no body `workspaceId`.
- Active membership required; deleted Workspace is 404; archived Workspace is
  readable.
- The retrieval service re-checks the domain authorization before candidate
  generation (defense in depth).
- The response is `private, no-store`.

### 8.2 Request schema

```json
{
  "scope": "workspace",
  "scopeId": null,
  "query": "graph retrieval",
  "limit": 10,
  "filters": {
    "paperIds": ["paper_..."],
    "pageRange": { "from": 3, "to": 12 },
    "blockKinds": ["PARAGRAPH", "TABLE"]
  }
}
```

Rules:

- Strict object; unknown keys are rejected.
- `scope` is `paper`, `project`, or `workspace`.
- `scopeId` is required for `paper` and `project`, max 200 characters, and must
  be omitted/null for `workspace`.
- `query` is trimmed; 1–2,000 characters; empty/whitespace-only is
  `400 INVALID_QUERY`.
- `limit` is an integer 1–50; default 10.
- `filters` is optional; unknown filter keys are rejected.
- `paperIds` is optional, max 25 unique IDs; duplicates are removed
  deterministically; it can only narrow the authorized scope.
- `pageRange` is optional; `from` and `to` are positive integers, inclusive,
  `from <= to`.
- `blockKinds` is optional; values must be members of `BlockKind`; duplicates are
  removed.
- No caller-supplied role, owner, access scope, workspace, version, or
  generation selector is accepted.

### 8.3 Filter evaluation

| Filter | V1 | Optional | Canonical validation | Can affect mandatory security? | Schema/payload change |
|---|---|---|---|---|---|
| `paperIds` | Yes | Yes | Intersect with authorized paper set; each must belong to the scope | No; only narrows | None |
| `documentIds` | No | — | Would be 1:1 with paper in a Workspace | No; redundant with `paperIds` | None |
| `documentVersionIds` | No | — | Would conflict with D-25 current-only policy | Could reopen historical retrieval; not allowed | None |
| `pageRange` | Yes | Yes | Validate positive/in-order; apply to `DocumentChunk.pageNumber`/`endPage` | No | None; dense post-filter (payload has `pageNumber`) |
| `blockKinds` | Yes | Yes | Validate enum; apply to `DocumentChunk.blockKind` | No | Lexical SQL; dense post-filter because payload lacks `blockKind` |
| `projectId` | No | — | Use `scope = "project"` + `scopeId` instead | Two scope forms create ambiguity | None |
| `researchTaskId` | No | — | Task references never grant access; would need active `LibraryResourceTask` resolution and read-scope intersection | Could create an apparent authorization path; must remain organizational only | None for deferral |

### 8.4 Filter semantics

- `paperIds` is the only paper/document narrowing filter in V1. It must be a
  subset of the authorized scope; it never widens.
- For `scope = "paper"`, `paperIds` must be omitted or exactly the single
  `scopeId`.
- For `scope = "project"`, `paperIds` must be a subset of the visible project
  filings.
- For `scope = "workspace"`, `paperIds` must be a subset of the visible
  Workspace papers readable by the viewer.
- `pageRange` and `blockKinds` are refinements, not authorization. They may
  reduce recall; they cannot add records.
- Dense page/block-kind filters are post-filters over the validated dense
  candidate set. The implementation must overfetch enough candidates to avoid
  pathological underfill; the initial overfetch is part of the dense limit.
- If a filter would require a schema/payload change, it is out of V1.

### 8.5 Limits and validation summary

| Parameter | Value |
|---|---|
| Max query length | 2,000 characters after trim |
| Min/max result limit | 1 / 50; default 10 |
| Max `paperIds` | 25 |
| Max `pageRange.to` | No invented domain cap; positive integer and `from <= to` |
| Max `blockKinds` | 6 enum values (deduplicated) |
| Scope ID max | 200 characters |
| Response text cap | 8,000 characters per item with `textTruncated` |
| Request body size | Existing route body limits apply; no unbounded body |

### 8.6 Timeouts

Recommended deadline budget (tunable):

| Stage | Budget |
|---|---|
| Authentication + scope resolution + current pointer resolution | 2 seconds |
| Lexical query | 3 seconds |
| Query embedding + Qdrant search + dense validation | 3 seconds |
| Materialization + serialization | 1 second |
| Overall hard deadline | 8 seconds |

- The dense path must use a retrieval-scoped timeout, not the global 15-second
  indexing timeout.
- If the deadline expires with safe lexical results available, return a
  degraded partial result.
- If no safe result is available, return `504 RETRIEVAL_TIMEOUT`.
- Cancellation must not leave a query embedding or Qdrant request running beyond
  the request deadline.

### 8.7 No-store and caching

- Response: `Cache-Control: private, no-store, max-age=0`.
- No server-side cache in V1.
- If a cache is added later, the key must include Workspace, user, role/access
  scope, scope kind/id, authorized paper/chunk-set set, active version and
  generation, fingerprint, normalized query, filters, and limit.
- A cache key missing any authorization dimension is a tenant-leak risk and must
  be rejected.

### 8.8 Observability

Emit structured events for:

- request accepted/completed/failed;
- authorization/scope outcome;
- retriever mode and degraded codes;
- authorized paper count, eligible document count, dense generation count;
- lexical/dense candidate counts, validated counts, result count;
- latency by stage;
- error code;
- request correlation/`requestId`.

Never log query text, chunk text, vectors, credentials, raw Qdrant payloads, or
storage URLs. Use the existing logger and redaction.

---

## 9. API response DTO

### 9.1 Response envelope

```json
{
  "schemaVersion": 1,
  "workspaceId": "ws_...",
  "scope": { "kind": "workspace", "id": null },
  "query": "graph retrieval",
  "retrieval": {
    "mode": "hybrid",
    "degraded": [],
    "counts": {
      "authorizedPapers": 3,
      "eligibleDocuments": 3,
      "denseGenerations": 3,
      "lexicalCandidates": 100,
      "denseCandidates": 100,
      "denseValidated": 97
    }
  },
  "limit": 10,
  "items": []
}
```

### 9.2 Result item

```json
{
  "chunkId": "chunk_...",
  "paper": { "id": "paper_...", "title": "..." },
  "document": { "id": "doc_..." },
  "documentVersion": { "id": "dv_...", "version": 2, "current": true },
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
  "retrieval": "both",
  "lexicalRank": 3,
  "denseRank": 1,
  "rrfScore": 0.032258
}
```

### 9.3 Field rationale

| Field | Purpose |
|---|---|
| `chunkId` | Canonical `DocumentChunk.id`; citation-ready identity |
| `paper.id`, `paper.title` | Paper identity without global content claims |
| `document.id` | Canonical Document identity |
| `documentVersion.id`, `version`, `current` | Pinned/current version context; `current` is guaranteed true by the contract |
| `chunkSetId` | Chunking generation identity |
| `pageNumber`, `endPage` | Page evidence |
| `sectionPath` | Structural context |
| `blockKind` | Structural type |
| `bbox`, `charStart`, `charEnd` | Citation-ready geometry/offsets when present |
| `text` | Bounded canonical chunk text |
| `textTruncated` | Whether the returned text was shortened; full text remains in PostgreSQL |
| `retrieval` | `lexical`, `dense`, or `both` |
| `lexicalRank`, `denseRank` | 1-based public ranks; null when absent |
| `rrfScore` | RRF score computed from 0-based internal ranks |

### 9.4 Prohibited fields

Do not return:

- Qdrant point IDs.
- Embedding row IDs.
- Embedding generation IDs.
- Collection names.
- Provider/model/API endpoint details.
- API keys, storage URLs, or signed URLs.
- Raw vectors or Qdrant payloads.
- Cross-Workspace identifiers.
- Internal task/queue identifiers.
- Citation verification claims (that is T3-8).

### 9.5 Bounded text

- Return at most 8,000 characters of chunk text per item.
- If truncated, set `textTruncated: true`.
- The canonical full text remains in `DocumentChunk.text` and is addressable by
  `chunkId`; truncation is a response-size control, not a data change.
- Do not return unbounded table or figure text.

### 9.6 Consumer neutrality

The DTO is a general-purpose canonical search result. It must not import or
depend on T3-8 `Citation`, T4-4 `Conversation`, or agent runtime models. Those
layers can consume the canonical chunk/page/offsets later.

---

## 10. Security contract

### 10.1 Mandatory controls

1. **Workspace authorization before retrieval.** The route resolves the signed
   session, live user, active membership, and non-deleted Workspace. Archived
   Workspaces are readable; writes are rejected. The retrieval service performs
   a second domain check.
2. **Mandatory Workspace SQL predicate.** Every canonical query includes
   `workspaceId` from the route context. Body/query workspace values are ignored.
3. **Mandatory Qdrant Workspace filter.** Every vector search includes the
   Workspace filter by construction. A search without a Workspace filter is a
   programming error and must fail closed.
4. **Active embedding generation eligibility.** Search is restricted to the
   current `EmbeddingGeneration` set for the authorized documents and the active
   compatibility fingerprint.
5. **Compatibility fingerprint validation.** Payload and collection
   fingerprint/dimensions/metric must match the active contract. Mismatch is a
   configuration failure, not a reason to query another collection.
6. **Canonical PostgreSQL validation of every dense hit.** Validate
   `workspaceId`, generation, `Embedding.syncStatus = UPSERTED`, chunk/chunk set/
   version/current pointer, and resource visibility. Drop on any mismatch.
7. **PRIVATE resource owner-only.** `accessScope = PRIVATE` is readable only by
   `ownerId === viewerId`.
8. **No OWNER/ADMIN override for PRIVATE.** Workspace role does not grant private
   read access.
9. **Fail closed for unsupported scopes.** `TASK_PARTICIPANTS` and unknown scopes
   are not readable in V1.
10. **Archived behavior.** Archived Workspace is readable; archived
    `WorkspacePaper` is excluded from workspace/project retrieval; direct paper
    scope follows the existing Library read resolver; archived project remains
    readable per D-20.
11. **Revalidation before materialization.** Re-check current pointers and
    resource visibility after candidate retrieval and before response creation.
12. **No cross-Workspace metadata leakage.** Return uniform 404 for direct
    foreign/missing paper/project, exclude foreign resources from workspace
    scope, and never return Qdrant payloads or cross-tenant identifiers.
13. **No caller-controlled weakening.** Strict schema; whitelist filters;
    intersect caller filters with the authorized set; mandatory predicates are
    server-built and non-removable.
14. **Private/no-store response policy.** `private, no-store`; no shared cache;
    no query/chunk text in logs.

### 10.2 Deterministic handling of unsafe results

| Condition | Behavior |
|---|---|
| Qdrant hit from another Workspace | Drop; log isolation anomaly; never return |
| Qdrant hit with mismatched generation | Drop |
| Qdrant hit with mismatched fingerprint/dimensions/metric | Drop; configuration degradation |
| Qdrant hit with no canonical `Embedding` row | Drop |
| `Embedding.syncStatus != UPSERTED` | Drop |
| Chunk/chunk set/version/current pointer mismatch | Drop |
| Resource no longer readable | Drop |
| PRIVATE non-owner | 404 for direct paper; excluded from list scopes |
| `TASK_PARTICIPANTS` | Fail closed: 404/excluded |
| Historical version requested by a caller | No such filter; not accepted |
| Superseded generation | Excluded |
| Membership revoked during request | Revalidate; drop affected hits; subsequent requests deny |
| Workspace archived during request | Reads remain allowed; no writes |

### 10.3 Time-of-check/time-of-use

- Authorization and result materialization are separated by embedding and
  Qdrant calls.
- Treat the initial scope/current-pointer resolution as a snapshot, not a
  permanent grant.
- Revalidate every dense candidate and every materialized chunk against current
  canonical state.
- Do not mix old and new current versions in one response.
- If a membership/resource/version change is detected, fail closed for affected
  hits and return a smaller valid result or an authorization/infrastructure
  error as appropriate.
- Post-response authorization changes are handled by the next request, which
  re-reads membership and pointers.

### 10.4 Authoritative boundary

**Authorization is PostgreSQL + application policy. Qdrant payload filtering is
defense in depth, never proof of authorization.**

No result may be returned solely because Qdrant matched a filter. The canonical
PostgreSQL validation in §10.1(6) is mandatory.

---

## 11. Failure and degradation taxonomy

### 11.1 Result classes

| Class | HTTP | Meaning |
|---|---|---|
| Valid empty | 200 | Both retrievers completed and the authorized candidate set is empty |
| Degraded | 200 | One retriever or dense component unavailable; safe results remain |
| Retryable infrastructure | 503/504 | PostgreSQL or both retrievers failed, or the deadline expired without a safe result |
| Authorization | 401/404 | No session or inaccessible resource/Workspace |
| Configuration | 200 degraded or 503 | Dense configuration is invalid; lexical may still return |
| Client error | 400 | Invalid query/scope/filter/limit |

### 11.2 Failure matrix

| Failure | Deterministic behavior | Class |
|---|---|---|
| Qdrant unavailable | Lexical-only `200`, `dense-unavailable` | Degraded |
| Qdrant timeout | Lexical-only `200` if lexical completes; otherwise `504` | Degraded / retryable |
| Qdrant 401/403 | Lexical-only `200`, `dense-config-error`; alert | Configuration |
| Qdrant collection missing | Lexical-only `200`, `dense-collection-missing` | Configuration/degraded |
| Collection size/distance mismatch | Lexical-only `200`, `dense-incompatible`; alert | Configuration |
| Fingerprint mismatch | Dense generation excluded; lexical-only `200`, `dense-not-ready` | Degraded |
| Generation incomplete | Dense skipped for affected documents; lexical-only `200`, `dense-not-ready` | Degraded |
| Generation `FAILED` | Same as incomplete; alert on rate | Degraded |
| Stale/missing point | Drop; lexical remains; count the gap | Degraded |
| Superseded generation | Excluded | Normal |
| Query embedding failure | Lexical-only `200`, `embedding-failed` | Degraded |
| Embedding not configured | Lexical-only `200`, `embeddings-not-configured` | Valid degraded |
| Empty query | `400 INVALID_QUERY` | Client error |
| Oversized query | `400 QUERY_TOO_LONG` | Client error |
| Empty candidate set | `200` empty; mode reflects available retrievers | Valid empty |
| PostgreSQL unavailable | `503 RETRIEVAL_UNAVAILABLE` | Retryable infrastructure |
| Lexical failure, dense healthy | Dense-only only if canonical validation/authorization intact; otherwise `503`; `lexical-unavailable` | Degraded/retryable |
| Both retrievers fail | `503` | Retryable infrastructure |
| Deadline exceeded with safe partial | `200` degraded partial | Degraded |
| Deadline exceeded without safe result | `504 RETRIEVAL_TIMEOUT` | Retryable |
| Reconciliation lag | Dense may miss recent chunks; lexical covers; document eventual consistency | Normal/degraded |
| Version activation during retrieval | Snapshot; revalidate; drop stale; no mixed versions | Fail closed |
| ChunkSet replacement during retrieval | Same as version activation | Fail closed |
| Membership/resource change during retrieval | Revalidate; drop affected hits; subsequent requests deny | Fail closed |
| Workspace archived during retrieval | Reads remain allowed; no writes | Normal |

### 11.3 Degradation codes

Recommended stable codes:

- `dense-unavailable`
- `dense-timeout`
- `dense-collection-missing`
- `dense-incompatible`
- `dense-config-error`
- `dense-not-ready`
- `dense-stale-hits-dropped`
- `embedding-failed`
- `embeddings-not-configured`
- `lexical-unavailable`
- `deadline-exceeded`

Codes are additive; clients must tolerate unknown codes.

---

## 12. Retrieval evaluation requirements

### 12.1 Principle

A successful HTTP response is not evidence of good retrieval. A baseline must be
measured; target scores must not be invented.

### 12.2 Dataset

A small curated corpus (for example 3–5 papers, 40–80 queries) with:

- English paper with clear section structure.
- Paper with tables/figures and mixed/OCR provenance.
- Persian-language or Persian-heavy document.
- Chinese-language document.
- Near-duplicate or superseded-version scenario.
- `PRIVATE` resource.
- Second Workspace with an adversarial near-identical paper.
- No-current-version paper.
- Stale/missing Qdrant point scenario.

Each query records:

- text and language;
- scope;
- expected evidence as canonical chunk IDs and page numbers;
- category (exact, phrase, semantic, identifier, multi-document, no-answer);
- optional rank cutoff.

### 12.3 Query categories

1. Exact term/identifier.
2. Phrase.
3. Semantic paraphrase.
4. Persian exact and variant forms.
5. Chinese semantic query (dense-only expectation).
6. Multi-document synthesis.
7. Page-specific evidence.
8. No relevant result.
9. Conflicting/superseded version (current must win).
10. Cross-Workspace adversarial query.
11. `PRIVATE` owner vs non-owner.
12. Archived resource/project behavior.
13. Stale/missing Qdrant point.
14. Version activation during retrieval.

### 12.4 Metrics

- Recall@5 and Recall@10.
- Precision@5 and Precision@10.
- MRR@10.
- nDCG@10.
- Latency p50/p95 for lexical, dense, and hybrid.
- Lexical-only vs dense-only vs hybrid contribution.
- Zero-result rate.
- Degradation rate and reason distribution.
- Cross-tenant leakage count (must be zero).
- Determinism (same query/state → same order).

### 12.5 Baseline and acceptance

1. Build the labeled dataset.
2. Measure lexical-only on the canonical corpus.
3. Measure dense-only with a pinned model (Level 2).
4. Measure hybrid RRF.
5. Record absolute numbers and confidence intervals where meaningful.
6. Agree acceptance thresholds with product after the baseline.
7. Re-run on any chunker, model, normalization, RRF, or filter change.
8. Do not compare legacy `PaperFileExtract` quality directly to canonical
   quality; the corpus and chunking differ.

### 12.6 Security tests as correctness tests

Mandatory pass/fail tests:

- cross-Workspace paper/project scope returns 404 or empty;
- cross-Workspace Qdrant point never returned;
- PRIVATE non-owner 404/empty; OWNER/ADMIN no override;
- `TASK_PARTICIPANTS` fails closed;
- archived Workspace/resource/project behavior matches policy;
- historical version not returned by normal retrieval;
- superseded/stale generation not returned;
- forged/mismatched Qdrant payload dropped;
- caller filters cannot remove Workspace/scope predicates;
- pagination cannot cross tenants;
- no cache in V1;
- errors do not leak cross-tenant identifiers;
- version/chunk-set membership changes during retrieval drop stale hits.

---

## 13. Decision matrix

### 13.1 Existing decisions preserved

| ID | Decision | Status |
|---|---|---|
| `D-10b` | Persisted per-Workspace embeddings; independent dense + lexical; RRF; compatibility filters; lexical fallback | `APPROVED_EXISTING` |
| `D-22` | Workspace-owned document representations | `APPROVED_EXISTING` |
| `D-25` | Current active version/chunk set only | `APPROVED_EXISTING` |
| `D-26` | Dependency-based retention; no purge authorized | `APPROVED_EXISTING` |
| `D-32` | Pinned citations; explicit re-anchor | `APPROVED_EXISTING` |
| `D-37` | Qdrant is the intended vector store | `APPROVED_EXISTING` |
| `D-38` | Qdrant topology/payload/sync/currentness; production model pending | `APPROVED_EXISTING` |
| `D-47` | Workspace/version filters before similarity; Qdrant never authorizes | `APPROVED_EXISTING` |

`D-31` is **not** in this list. It remains `PROPOSED` in the canonical register.
The matrix below records only a disposition recommendation.

`D-38` is an existing resolved technical architecture, not a new product
approval; it is listed as an existing decision for completeness. Its production
embedding-model element remains pending.

### 13.2 T3-7 contract decisions

| ID | Question | Evidence | Alternatives | Recommendation | Consequences | Required approval | Status |
|---|---|---|---|---|---|---|---|
| `D-T37C-01` | D-31 legacy disposition | Legacy route over `PaperFileExtract`; D-31 `PROPOSED`; D-T36-03; backfill scope | Option A canonical-only; Option B bounded bridge; remove legacy route | Option A: canonical-only V1; keep legacy route frozen/separate; never mix | Safest provenance; temporary coverage gaps; no D-31 activation | Product Owner | `RECOMMENDED_PENDING_USER_APPROVAL` |
| `D-T37C-02` | Lexical language contract | `to_tsvector('simple', ...)`; no extensions; no CJK segmentation/stemming/unaccent | Option A minimal; Option B enhanced CJK/unaccent/Persian-Arabic normalization; language configs | Option A minimal V1; Chinese dense-only; no schema/extension | No new dependency; documented quality limits; Chinese lexical fallback unavailable | Product Owner + engineering | `RECOMMENDED_PENDING_USER_APPROVAL` |
| `D-T37C-03` | Production embedding model selection | `EmbeddingConfig` model pending; `modelRevision` default `unpinned`; client symmetric | Select model now; defer; use deterministic test provider | Defer production selection; implement parameterized | Dense quality/acceptance cannot be claimed; no invented model | Product Owner + ops | `BLOCKED` |
| `D-T37C-04` | Query/document embedding rule | Client sends identical input; worker applies normalization; fingerprint fields | Symmetric assumption; add input type/prefix now; require new fingerprint | Same provider/model/revision/dimensions/metric/normalization; normalize query; any vector-space input policy must be in fingerprint/model identity | Prevents mixed spaces; may require additive fingerprint change if model is asymmetric | Engineering (model packet approval where applicable) | `ENGINEERING_DECISION_FINALIZED` |
| `D-T37C-05` | Infrastructure acceptance levels | No live Qdrant/model; T3-5/T3-5a limitations | Block all work; require Level 3; staged levels | Level 1 to begin; Level 1+2 for dense code acceptance; Level 3 for operational | Local development unblocked; no false production claim | Engineering + product/ops for Level 2/3 | `ENGINEERING_DECISION_FINALIZED` |
| `D-T37C-06` | V1 API filters | Schema: paper 1:1 Document; D-25 current-only; task refs never grant access | Include all filters; include document/version/task filters; minimal filter set | `paperIds`, `pageRange`, `blockKinds` only; project via scope; defer document/version/task filters | Simpler, safer API; some future filters deferred | Product Owner + engineering | `RECOMMENDED_PENDING_USER_APPROVAL` |
| `D-T37C-07` | V1 result DTO | Canonical chunk provenance; mission requirements | Minimal IDs; expose internal IDs; full provenance DTO | DTO in §9; no Qdrant/embedding/storage internals | Citation-ready provenance; bounded response | Product Owner + engineering | `RECOMMENDED_PENDING_USER_APPROVAL` |
| `D-T37C-08` | Canonical route/versioning | Existing legacy route; no UI production consumer; two Playwright tests | Replace `/retrieval`; new `/retrieval/v2`; keep both permanently | New `/retrieval/v2`; legacy frozen/separate | Avoids legacy test breakage; clean contract; temporary dual surface | Engineering | `ENGINEERING_DECISION_FINALIZED` |
| `D-T37C-09` | Hybrid ranking defaults | D-10b; Phase 3 §9.6; existing limits | Different depth/k; score normalization; learned reranker | Independent lists; RRF k=60; lexical 100; dense 200/validate 100; cap 5; limit 10/50 | Deterministic baseline; needs benchmark tuning | Engineering | `ENGINEERING_DECISION_FINALIZED` |
| `D-T37C-10` | Security and failure contract | D-47; library policy; audit §11/§15 | Trust Qdrant; post-filter only; silent fallback | PostgreSQL/app authorization; pre-similarity filters; validate every hit; fail closed; taxonomy §10/§11 | Strong isolation; predictable failures | Engineering | `ENGINEERING_DECISION_FINALIZED` |
| `D-T37C-11` | Document/version/research-task filters | Document 1:1 paper; D-25 current-only; task refs never grant access | Add now; defer; create task scope | Defer to a future task/version retrieval decision | Avoids D-25 conflict and access ambiguity | Product + engineering if revisited | `DEFERRED` |
| `D-T37C-12` | Superseded-generation rollback | D-38 says retained for rollback; code never reactivates `SUPERSEDED` | Fix in T3-7; defer; remove rollback claim | Treat `SUPERSEDED` as ineligible; defer rollback | No T3-7 rework; D-38 wording remains a known limitation | Engineering + product | `DEFERRED` |
| `D-T37C-13` | Retrieval evaluation requirements | No canonical benchmark; mission requirements | Ad hoc checks; measured baseline | Curated dataset + metrics + security correctness tests | Evidence-based acceptance; no invented scores | Engineering | `ENGINEERING_DECISION_FINALIZED` |
| `D-T37C-14` | Evaluation acceptance thresholds | No baseline yet | Invent targets; defer until baseline | Measure lexical/dense/hybrid baseline, then approve thresholds | Prevents false acceptance; delays numeric acceptance | Product Owner + engineering | `RECOMMENDED_PENDING_USER_APPROVAL` |
| `D-T37C-15` | Retrieval rate limiting | No general HTTP limiter; no new queue | Add limiter now; defer; edge limiter | Defer; document gap; use existing edge controls if available | Avoids new infrastructure; abuse risk remains | Engineering/ops | `DEFERRED` |
| `D-T37C-16` | Enhanced multilingual lexical support | No extensions; CJK not viable; Option B costs | Add now; defer; targeted CJK only | Defer Option B; require separate additive migration/reindex if Chinese lexical fallback is required | No schema change now; known limitation remains | Product Owner + engineering | `DEFERRED` |

### 13.3 Status semantics

- `APPROVED_EXISTING`: already approved in the canonical register; not a new
  approval.
- `RECOMMENDED_PENDING_USER_APPROVAL`: product/quality choice; no approval
  granted by this document.
- `ENGINEERING_DECISION_FINALIZED`: technical choice consistent with existing
  architecture; no product approval required.
- `BLOCKED`: cannot be completed without external input or infrastructure.
- `DEFERRED`: intentionally outside T3-7 V1.

---

## 14. Required user approvals

### 14.1 Approval packet 1 — D-31 disposition

**Question:** Approve Option A (canonical-only T3-7 V1, legacy route frozen and
separate), or Option B (explicit bounded legacy bridge with separate labeling)?

**Recommendation:** Option A.

**Consequences:**

- Option A: safest provenance and simplest security; temporary gaps for
  unbackfilled/private/archived/digest-only papers.
- Option B: preserves continuity; adds a second retrieval surface that must be
  independently secured, labeled, bounded, deduplicated, and eventually removed.
- Remove legacy route immediately: simplest code, largest continuity regression.

**Exact approval wording requested:**

> Approve Option A: T3-7 V1 is canonical-only; the existing
> `PaperFileExtract` route remains a separate frozen compatibility path and is
> never mixed into canonical results.

### 14.2 Approval packet 2 — lexical language contract

**Question:** Approve Option A (minimal `simple` FTS baseline, Chinese
dense-only, no schema/extension changes), or authorize Option B enhancements?

**Recommendation:** Option A.

**Consequences:**

- Option A: no migration; exact-token lexical behavior; documented limitations;
  Chinese lexical fallback is not available.
- Option B (CJK/unaccent/Persian-Arabic): better multilingual lexical recall;
  requires extensions or write-time normalization, additive migration, reindex,
  operational support, and tests.
- Per-language configurations: high complexity for mixed-language documents; not
  recommended.

**Exact approval wording requested:**

> Approve the minimal V1 lexical contract: `simple` FTS, exact-token/case-folded
> matching, no CJK segmentation or accent folding, and dense retrieval as the
> Chinese/semantic path. Defer enhanced multilingual lexical support to a
> separate additive migration.

### 14.3 Approval packet 3 — production embedding model and query-input contract

**Question:** Select and approve the production embedding provider/model packet:
provider, model, immutable revision, dimensions, distance metric,
normalization, maximum input tokens, truncation policy, query input type,
document input type, prefixes/instructions, batch constraints, error/retry
behavior, and fingerprint consequences.

**Recommendation:** Do not select a model in this mission. Require the model
packet before production vectors are written or dense quality is accepted.

**Consequences:**

- Symmetric model: no provider-adapter change; existing body shape is sufficient.
- Asymmetric model: requires explicit input-type/prefix support and a
  fingerprint/schema-version change before production vectors.
- Wrong model/input contract: silent quality degradation and possible
  incompatible-space mixing.
- Missing max-token/truncation policy: input fingerprints may not match the
  actual embedded text.

**Exact approval wording requested:**

> Approve the production embedding model packet before any production vectors
> are written, including query/document input semantics and all vector-space
> compatibility fields.

### 14.4 Approval packet 4 — infrastructure acceptance level

**Question:** Is Level 1 sufficient for code acceptance, or will Level 2 be
provided for dense-path acceptance? Is Level 3 required before operational
readiness?

**Recommendation:** Level 1 to begin; Level 1+2 for dense code acceptance; Level
3 for operational readiness. If Level 2 is unavailable, accept dense only
conditionally with an explicit limitation.

**Exact approval wording requested:**

> Approve the three-level acceptance model and state whether Level 2
> infrastructure will be provided for T3-7 dense acceptance.

### 14.5 Approval packet 5 — V1 API filters and result DTO

**Question:** Approve `paperIds`, `pageRange`, and `blockKinds` as the only V1
optional filters, project scope via `scope=project`, and the DTO in §9.

**Recommendation:** Approve as proposed. Defer document/version/research-task
filters.

**Exact approval wording requested:**

> Approve the V1 filter set and result DTO; defer `documentIds`,
> `documentVersionIds`, and `researchTaskId` filters.

### 14.6 Approval packet 6 — evaluation thresholds

**Question:** After the canonical baseline is measured, approve Recall/Precision/
MRR/nDCG/latency thresholds.

**Recommendation:** Do not set numeric thresholds before the baseline. Approve
the metric set and baseline process now; approve thresholds after Level 2
measurement.

---

## 15. Proposed T3-7 implementation milestones

### M1 — Canonical scope, lexical retrieval, API skeleton

- Resolve authorized scope to current `Document`/`DocumentVersion`/`ChunkSet`.
- Implement SQL FTS over `DocumentChunk.searchVector` with `simple`,
  `websearch_to_tsquery`, and `ts_rank_cd`.
- Implement strict request validation, new `/retrieval/v2` route, `private,
  no-store`, and the DTO.
- Implement lexical-only result materialization with page/offset/bbox/section
  provenance.
- Tests: scope ACL, current-version eligibility, FTS ranking, phrase/empty
  behavior, Persian/Arabic exact behavior, Chinese non-match, deterministic
  ordering, cross-tenant rejection.
- Gate: Level 1.

### M2 — Dense retrieval

- Add Qdrant vector search and match-any filter support.
- Add a Workspace-mandatory search wrapper.
- Resolve active generations and query embedding; apply normalization.
- Pre-filter by Workspace, active generation IDs, and fingerprint.
- Validate every hit against canonical PostgreSQL.
- Tests: collection compatibility, fingerprint mismatch, stale/missing points,
  superseded generation, dimension mismatch, Qdrant failure, cross-Workspace
  point rejection.
- Gate: Level 1; Level 2 for dense acceptance (or explicit conditional).

### M3 — Hybrid fusion, degradation, observability

- Implement independent lexical/dense lists and RRF.
- Implement per-paper cap, global limit, deterministic tie-break.
- Implement failure taxonomy, deadlines, `no-store`, structured events.
- Update tests for the new canonical route; keep legacy route frozen.
- Tests: RRF math, duplicate union, one-retriever fallback, both-fail,
  deadline, response contract, no leakage in logs.
- Gate: Level 1.

### M4 — Evaluation and adversarial security

- Build the curated benchmark dataset and grader.
- Record lexical-only, dense-only (Level 2), and hybrid baselines.
- Run mandatory cross-tenant/private/archived/historical/stale/version-race
  tests.
- Record latency percentiles and degradation rates.
- Propose acceptance thresholds after the baseline.
- Gate: Level 1 + Level 2 for dense measurements.

### M5 — Acceptance and operational readiness

- Independent code acceptance with no fabricated live-infrastructure claims.
- Level 3 production verification if operational readiness is claimed.
- Publish the implementation report and update the decision register in a
  separate controlled documentation mission.
- Record remaining D-31, model, and infrastructure conditions.

---

## 16. Explicit non-goals

T3-7 V1 does not include:

- Citation schema, resolver, validation, or re-anchor (T3-8).
- Conversation schema/migration (T4-4).
- Full RAG orchestration or LLM answer generation.
- Agent workflows, tools, memory, or prompts.
- Learned reranking, cross-encoders, or external relevance services.
- New embedding model selection or production configuration (this proposal only
  defines the required packet).
- New extraction engines, OCR changes, or Docling changes.
- Knowledge Graph redesign or a graph database.
- UI redesign.
- New queue, scheduler, or worker infrastructure.
- Physical per-Workspace Qdrant collections.
- Cross-Workspace search.
- Historical-version retrieval.
- ResearchTask-scoped retrieval or document/version filters.
- Backfilling `PRIVATE`, archived, or digest-only papers as part of retrieval.
- Activating D-31 without explicit approval.
- Production infrastructure installation or launch.

---

## 17. Final readiness assessment for implementation

### 17.1 Verdict

`CONDITIONALLY READY TO IMPLEMENT`

This is a different verdict from the readiness audit's `CONDITIONALLY READY`:
the contract is now precise enough to implement Level 1 work, while the
remaining product/external conditions are explicitly bounded.

### 17.2 What can begin now

- Canonical scope resolution and current-version/chunk-set eligibility.
- Lexical retrieval over `DocumentChunk.searchVector` with the `simple`
  contract.
- New canonical API route, strict validation, DTO, `no-store`.
- Qdrant search/client work in a parameterized, model-agnostic form.
- Level 1 unit, contract, mocked-adapter, and security tests.
- Evaluation harness scaffolding and labeled dataset creation.
- Failure taxonomy, observability, and TOCTOU/revalidation design.

### 17.3 What requires approval

- D-31 Option A/B (product).
- Lexical Option A/B (product + engineering).
- V1 filters and DTO (product + engineering).
- Evaluation thresholds after baseline (product + engineering).

### 17.4 What is blocked

- Production embedding model selection and vector-space approval.
- Dense quality acceptance and production vectors until the model packet is
  approved.
- Level 3 operational readiness until real infrastructure, model, performance,
  monitoring, and recovery evidence exist.

### 17.5 P0/P1/P2/P3 findings

| Severity | Finding | Status after this proposal |
|---|---|---|
| P0 | None | No P0 blocker |
| P1 | D-31 disposition unresolved | Bound to approval packet 1; Option A recommended |
| P1 | Lexical language contract unresolved | Bound to approval packet 2; Option A recommended |
| P1 | Production embedding/query-input contract unresolved | Bound to approval packet 3; `BLOCKED` |
| P1 | Live Qdrant/model verification unavailable | Bound to Level 2/3; Level 3 blocked |
| P2 | Qdrant client lacks search/match-any | Engineering task in M2 |
| P2 | No canonical lexical/dense retrieval implementation | Expected T3-7 work |
| P2 | Payload lacks `blockKind`; pageNumber not indexed | Post-filter V1; additive change only if approved |
| P2 | Superseded rollback not implemented | Deferred; documented limitation |
| P2 | No retrieval rate limiter | Deferred; existing edge controls if available |
| P2 | Legacy route tests/consumers | Legacy route frozen; new route avoids breakage |
| P2 | Canonical coverage gaps for private/digest/backfilled papers | D-31 decision; no silent fallback |
| P2 | No retrieval observability events | M3 task |
| P2 | TOCTOU between authorization/materialization | Security contract requires revalidation |
| P3 | ANN index, near-duplicate suppression, snippets, historical search, reranker, telemetry | Deferred |

### 17.6 Conditions for each readiness stage

| Stage | Conditions |
|---|---|
| Begin Level 1 implementation | Baseline preserved; this proposal accepted as working contract; no product decision is implied by beginning |
| Independent lexical/canonical code acceptance | Level 1 tests pass; security tests pass; DTO/filter approval or explicit acceptance as implementation target |
| Independent dense code acceptance | Level 1 + Level 2; production model packet or explicitly approved test model; no live claim without evidence |
| Operational readiness | Level 3: production model, deployment Qdrant, network/auth, performance, monitoring, recovery |
| Final API cutover | D-31 disposition approved; legacy route freeze/removal decision recorded |

### 17.7 Final statement

T3-7 can begin implementation without reopening D-10b, D-22, D-25, D-26, D-32,
D-37, D-38, or D-47. The architecture is coherent, the security boundary is
precise, and the remaining product decisions are explicitly listed rather than
silently assumed.

This proposal does not approve those decisions and does not implement Retrieval.

---

**End of proposal.**
