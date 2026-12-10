# T3-7 Canonical Hybrid Retrieval — Implementation Record

**Status:** `REMEDIATED — INDEPENDENT RE-AUDIT: CONDITIONAL PASS — CONTRACT FINALIZED, PRODUCT DECISIONS PENDING`
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Implementation baseline:** `0729a5a33ccb9c6894f760d00282d608d9ab78bc`
**Predecessors:** `T3-7-READINESS-AUDIT.md`, `T3-7-PRODUCT-AND-TECHNICAL-CONTRACT-PROPOSAL.md`
**Remediation basis:** `T3-7 Independent Acceptance Audit` (verdict `CONDITIONAL PASS`), findings F-01 through F-12.
**M1 update (2026-12-10):** the paper-scope cap is scope-aware; project-scope final revalidation checks the current `WorkspacePaper.projectId`; dense validation and embedding-config reads are statement-timeout bounded; the legacy `/retrieval` route is removed; Document Intelligence V1 is direct-text only with OCR out of scope. The statements below that describe the legacy route as live, the unconditional paper cap, or the pre-M1 deadline/revalidation gaps are historical and superseded by M1.

This revision records the bounded remediation of the independent audit. It does
**not** claim final acceptance. The independent read-only re-audit returned
`CONDITIONAL PASS`; the next stage is product decisions and Level 2 live
verification.

> **Authoritative contract.** The decision status, DTO, degradation-code,
> deadline-guarantee, paper-ceiling, and rate-limit statements in
> `docs/architecture/T3-7-PRODUCT-CONTRACT-FINAL.md` are authoritative where
> they differ from this implementation record. This record remains the
> implementation and test-evidence history.

> **Decision-status notice.** This record implements the technically
> independent canonical retrieval path. It does **not** approve D-31, the
> production embedding model, the lexical language product contract, or the
> final API cutover. Product decisions remain explicitly pending where noted.
> No decision register, roadmap, schema, migration, Docker resource, or
> `docs/product/` file was modified by this mission.

---

## 1. Scope and result

T3-7 V1 now has a canonical hybrid retrieval path over the published T3-1 through
T3-6 substrate:

```
Authenticated request
→ Workspace authorization
→ strict request/filter validation
→ current DocumentVersion / active ChunkSet / successful ExtractionRun
→ active READY EmbeddingGeneration (dense only)
→ independent PostgreSQL lexical and Qdrant dense candidates
→ canonical PostgreSQL revalidation
→ Reciprocal Rank Fusion
→ deterministic ordering
→ provenance-preserving DTO
```

Implemented components:

- Canonical scope and eligibility resolution with deterministic keyset
  pagination (no silent 25-paper truncation).
- PostgreSQL lexical retrieval over `DocumentChunk.searchVector`.
- Qdrant vector search with mandatory Workspace / active-generation /
  fingerprint filters.
- Query embedding under the active Workspace contract with identical
  normalization and zero-norm rejection in every normalization mode.
- Canonical PostgreSQL validation of every dense hit and every returned chunk,
  including a fresh `EmbeddingGeneration` / `Embedding` re-read.
- Request-scoped overall deadline with bounded PostgreSQL statements and
  cancellation propagation to the Qdrant transport.
- Explicit dense-coverage and scope-coverage reporting.
- Membership and Workspace revalidation before materialization.
- Reciprocal Rank Fusion with deterministic tie-breaking and per-paper cap.
- New canonical route `POST /api/w/[workspaceId]/retrieval/v2`.
- `private, no-store` response policy, including error responses.
- Structured retrieval observability and isolation-anomaly logging.
- Unit, route, mocked-Qdrant and disposable-PostgreSQL integration tests.
- No PostgreSQL migration.

### 1.1 Audit remediation summary

| Finding | Remediation |
|---|---|
| F-01 silent 25-paper window | Replaced with `(createdAt desc, paperId asc)` keyset pagination, page size 100, explicit 1,000-paper operational ceiling, `coverage.scope.complete` and `scope-truncated`. |
| F-02 partial dense coverage | `retrieval.coverage.dense` reports `full / partial / none / empty`; `dense-partial` is emitted explicitly. |
| F-03 stale membership/Workspace | Final revalidation re-reads membership and Workspace from PostgreSQL. |
| F-04 generation currentness | Canonical dense validation re-reads generation status, fingerprint, chunk set, run and `Embedding.syncStatus`. |
| F-05 soft deadline | Request-scoped deadline races every stage, bounds PostgreSQL statements and cancels the Qdrant HTTP request. |
| F-06 retrieval rate limiting | No suitable distributed limiter exists; documented gap and bounded design recommendation. No in-memory claim. |
| F-07 zero-norm query | Rejected for `provider`, `l2` and `none`. |
| F-08 service enum validation | Scope and filter enums are validated in `service.ts`, not only at the route. |
| F-09 foreign shared-paper scope | Direct paper scope now requires the WorkspacePaper association and returns the uniform 404. |
| F-10 archived list rows | List-scope predicates require `LibraryResource.state = ACTIVE`; direct archived reads remain available. |
| F-11 Qdrant API | `/points/search` is the implemented legacy path; no deployed Qdrant version exists in this repository, so live compatibility is **NOT VERIFIED**. |
| F-12 documentation | Sections below state limits, coverage, cancellation and verification gaps accurately. |

The legacy `POST /api/w/[workspaceId]/retrieval` route and
`apps/web/lib/retrieval.ts` remain untouched. They are **not** part of canonical
T3-7 retrieval and their results are never mixed into canonical RRF.

---

## 2. Decision status

| Item | Status | Notes |
|---|---|---|
| `D-10b` persisted hybrid retrieval | `APPROVED_EXISTING` | Implemented by this path |
| `D-22` Workspace-owned representations | `APPROVED_EXISTING` | Every query is Workspace-scoped |
| `D-25` current version/chunk set only | `APPROVED_EXISTING` | Enforced in SQL and canonical validation |
| `D-37` Qdrant direction | `APPROVED_EXISTING` | Qdrant is the dense index only |
| `D-38` Qdrant topology/payload/currentness | `APPROVED_EXISTING` | Consumed, not redefined |
| `D-47` filter-before-similarity, Qdrant never authorizes | `APPROVED_EXISTING` | Mandatory filter + PostgreSQL validation |
| `D-31` legacy bridge disposition | `RECOMMENDED_PENDING_USER_APPROVAL` | Canonical-only route implemented; legacy route frozen and separate |
| Lexical V1 `simple` contract | Implementation `ENGINEERING_DECISION_FINALIZED`; product limitation approval `RECOMMENDED_PENDING_USER_APPROVAL` | No CJK segmentation, stemming or accent folding |
| Production embedding model packet | `BLOCKED` | No provider/model/revision/dimension invented |
| Query embedding engineering rule | `ENGINEERING_DECISION_FINALIZED` | Same contract and normalization as documents |
| New canonical route `/retrieval/v2` | `ENGINEERING_DECISION_FINALIZED` | Legacy route remains frozen |
| V1 filters and DTO | Implemented as proposed; product acceptance `RECOMMENDED_PENDING_USER_APPROVAL` | `paperIds`, `pageRange`, `blockKinds` |
| Level 1 verification | `COMPLETE` | Code, contract and tests |
| Level 2 live Qdrant/model verification | `NOT VERIFIED` | No Qdrant instance or embedding endpoint was used |
| Level 3 operational readiness | `BLOCKED` | Production model and deployment evidence absent |
| Retrieval rate limiting | `OPEN — INFRASTRUCTURE DECISION` | No distributed limiter exists; bounded design only (§10.1) |
| Superseded-generation rollback | `DEFERRED` | `SUPERSEDED` is ineligible |
| Historical-version retrieval | `DEFERRED` | D-25; citation resolution is T3-8 |

---

## 3. Implemented files

### Runtime

- `apps/web/lib/retrieval-v2/types.ts` — request/response vocabulary, limits,
  error taxonomy, DTO types, safe error mapping.
- `apps/web/lib/retrieval-v2/scope.ts` — authenticated scope resolution,
  deterministic keyset pagination, current canonical eligibility, active
  embedding contract/fingerprint, fresh membership/Workspace revalidation.
- `apps/web/lib/retrieval-v2/deadline.ts` — request-scoped overall deadline,
  stage racing, channel budgets and cancellation signal.
- `apps/web/lib/retrieval-v2/bounded-db.ts` — PostgreSQL statement-timeout
  transactions for eligibility, canonical validation and revalidation.
- `apps/web/lib/retrieval-v2/lexical.ts` — parameterized `websearch_to_tsquery`
  SQL, `ts_rank_cd`, deterministic tie-break, statement timeout.
- `apps/web/lib/retrieval-v2/canonical.ts` — batched canonical currentness
  validation, generation/embedding revalidation and page/block filters.
- `apps/web/lib/retrieval-v2/dense.ts` — mandatory Qdrant filter builder,
  metric-aware ordering, payload validation, canonical outbox validation.
- `apps/web/lib/retrieval-v2/query-embedding.ts` — active-contract query
  embedding, fingerprint compatibility, normalization and dimension checks.
- `apps/web/lib/retrieval-v2/fusion.ts` — RRF, candidate union, deterministic
  ordering, per-paper cap.
- `apps/web/lib/retrieval-v2/service.ts` — orchestration, coverage reporting,
  degradation, deadlines, observability.
- `apps/web/app/api/w/[workspaceId]/retrieval/v2/route.ts` — strict request
  schema, authentication, request signal propagation, no-store response, stable
  error DTOs.

### Transport and observability

- `apps/web/lib/qdrant/client.ts` — added vector search and match-any filters
  to the existing transport; a search without a `workspaceId` filter is rejected
  before any request.
- `apps/web/lib/logging/types.ts` — additive `RETRIEVAL` subsystem and retrieval
  event identifiers.

### Tests

- `apps/web/lib/retrieval-v2/fusion.test.ts`
- `apps/web/lib/retrieval-v2/dense.test.ts`
- `apps/web/lib/retrieval-v2/query-embedding.test.ts`
- `apps/web/lib/retrieval-v2/canonical.test.ts`
- `apps/web/lib/retrieval-v2/scope.test.ts`
- `apps/web/lib/retrieval-v2/service.test.ts`
- `apps/web/lib/retrieval-v2/retrieval-v2.db.test.ts`
- `apps/web/lib/qdrant/client.test.ts` (extended)
- `apps/web/lib/embedding/provider.test.ts` (zero-norm coverage)
- `apps/web/app/api/w/[workspaceId]/retrieval/v2/route.test.ts`

---

## 4. Lexical contract and limitations

### 4.1 Baseline

- Corpus: canonical `DocumentChunk` only.
- Vector: existing `searchVector` trigger
  `to_tsvector('simple', COALESCE(text, ''))`.
- Index: existing GIN index.
- Query parser: `websearch_to_tsquery('simple', $query)`.
- Ranking: `ts_rank_cd(searchVector, tsquery)`.
- Tie-break: rank desc, `paperId` asc, `pageNumber` asc, `ord` asc, chunk id asc.
- Depth: 100 candidates.
- SQL is parameterized with Prisma tagged templates; no string interpolation.
- A `tsquery` with no lexemes yields an empty candidate list, not an error.
- Original query text is passed unchanged to the embedding provider.

The SQL also re-asserts:

- `Document.currentVersionId = DocumentChunk.documentVersionId`;
- `DocumentVersion.status = READY`;
- `DocumentVersion.activeChunkSetId = DocumentChunk.chunkSetId`;
- `DocumentVersion.activeExtractionRunId = DocumentChunk.extractionRunId`;
- `ChunkSet.status = READY`;
- `ExtractionRun.status = SUCCEEDED`;
- the server-derived `workspaceId` and the active chunk-set set.

### 4.2 Language behavior

| Language | V1 lexical behavior | Consequence |
|---|---|---|
| English | Exact token, case-folded; no stemming | Identifiers/terms work; dense carries morphology |
| Persian | Whitespace tokenization; no stemming or variant mapping | Exact forms only |
| Arabic | Whitespace tokenization; no diacritic normalization | Exact forms only |
| French | Accents preserved; no stemming | Accented forms must match |
| German | No compound splitting or stemming | Exact compounds only |
| Simplified Chinese | No segmentation; contiguous runs are not searchable | Lexical FTS is not viable; dense is the V1 path |

No extension, migration, reindex or language-specific configuration was added.
No universal multilingual lexical support is claimed.

---

## 5. Dense retrieval and embedding compatibility

### 5.1 Collection and contract

- Active contract comes from the Workspace `EmbeddingConfig` via
  `resolveEmbeddingContract` (no key decryption on the retrieval read path).
- Fingerprint is computed with the existing
  `computeConfigFingerprint`; collection name with
  `collectionNameForFingerprint`.
- The collection is validated through `getCollection` before search:
  - missing collection → `dense-collection-missing`;
  - dimension mismatch → `dense-incompatible`;
  - distance mismatch → `dense-incompatible`.
- No alternative collection is queried on mismatch.

### 5.2 Query embedding

- Runtime config is resolved with `resolveEmbeddingConfig`; the destination
  binding and encrypted key rules are unchanged.
- The runtime fingerprint must equal the active generation fingerprint, and
  provider/model/revision/dimensions/metric/normalization must match.
- The query is embedded with a single input using the same provider adapter as
  document indexing.
- `validateAndNormalizeVectors` applies the configured normalization.
- A zero/non-finite/wrong-dimensional vector is rejected; no vector is
  fabricated or zero-filled.
- The retrieval-scoped timeout is `min(configured provider timeout, dense
  budget)`.

### 5.3 Mandatory Qdrant filter

Every dense search includes:

```text
must:
  workspaceId = <server-derived workspaceId>
  embeddingGenerationId ∈ <active compatible generation ids>
  configFingerprint = <active fingerprint>
```

Caller filters are never passed as Qdrant filters and cannot replace these
conditions. If the active generation set is empty, no Qdrant request is issued.
The existing transport rejects a search without a non-empty `workspaceId`
condition.

### 5.4 Canonical validation of dense hits

A hit is dropped unless all of the following hold:

- payload is complete and typed;
- payload `workspaceId` equals the authorized Workspace;
- payload generation is in the active set;
- payload and generation fingerprints/dimensions/metric match the active
  contract;
- a canonical `Embedding` row exists for the point id in the same Workspace;
- `Embedding.syncStatus = UPSERTED`;
- the embedding's chunk, chunk set, version, generation, collection, dimensions,
  metric and normalization match;
- the chunk still resolves to the current `DocumentVersion`, active `ChunkSet`,
  successful `ExtractionRun` and READY chunk set;
- the associated canonical `EmbeddingGeneration` is still `READY`, still has the
  active fingerprint, dimensions, metric, normalization, representation and
  collection, and still points at the candidate chunk set, version and run;
- the associated `Embedding` row still exists, is `UPSERTED`, and matches the
  active contract and canonical pointers;
- the Library resource is still readable and, for list scopes, the
  `WorkspacePaper` is still visible.

Generation and run checks are performed from canonical PostgreSQL in
`validateCanonicalDenseCandidates` and are directly exercised without relying on
lexical SQL or Qdrant. A generation that was eligible at request start but is
`SUPERSEDED`, failed, or incompatible by the time of validation cannot supply a
current dense ranking.

Qdrant payload content is never returned as canonical content. The response text
and provenance come from PostgreSQL.

### 5.5 Qdrant API compatibility evidence

- The implemented transport calls
  `POST /collections/{collectionName}/points/search` with a server-built filter.
- No Qdrant container is defined in `docker-compose.yml` or
  `docker-compose.prod.yml`, and `QDRANT_URL` defaults to empty. There is no
  pinned Qdrant image or deployment manifest in this repository.
- Because no live instance or pinned version was available, we do **not** claim
  compatibility with the newer `/points/query` API or with any specific Qdrant
  release. `/points/search` is treated as the implemented legacy path.
- If a deployment requires `/points/query`, that must be implemented in a
  separate bounded change after confirming the deployed API contract (request
  shape, response shape and filter compatibility). The canonical validation and
  authorization boundary do not depend on the endpoint choice.

---

## 6. RRF and ordering

- `RRF_score(d) = Σ 1 / (60 + rank_i(d))`, 0-based internal ranks.
- Lexical and dense lists are independent; dense never reranks lexical.
- Union is by canonical `DocumentChunk.id`.
- A chunk in both lists contributes both terms and is marked `both`.
- Raw lexical and dense scores are never added, normalized or compared.
- Ordering: RRF desc, `paperId` asc, `pageNumber` asc, `ord` asc, chunk id asc.
- Per-paper cap 5 is applied after ordering; then the global `limit` (1–50,
  default 10).
- Duplicate chunk ids from a malformed dense response collapse to the first
  (best) occurrence.

---

## 7. API contract

### 7.1 Route

```text
POST /api/w/[workspaceId]/retrieval/v2
```

Authentication and Workspace resolution use the existing
`resolveApiWorkspace` / `requireWorkspaceContext` path. The route Workspace is
authoritative; a body `workspaceId` is rejected by the strict schema.

Request:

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

Validation:

- strict object; unknown fields rejected;
- `scope` in `paper | project | workspace`;
- `scopeId` required for paper/project, forbidden for workspace, max 200;
- `query` trimmed, 1–2,000 characters;
- `limit` integer 1–50, default 10;
- `paperIds` max 25 unique values, intersected with the authorized set; callers
  can narrow but never widen scope;
- `pageRange` positive integers, `from <= to`, inclusive overlap;
- `blockKinds` subset of the canonical `BlockKind` enum;
- scope and filter enums are re-validated in the service layer, not only by the
  route schema;
- no role, owner, access scope, version or generation selector is accepted.

Workspace and Project scope completeness:

- Records are read with keyset pagination ordered by
  `(WorkspacePaper.createdAt desc, paperId asc)`, page size 100.
- The explicit operational ceiling is 1,000 authorized papers. This is a
  documented memory/query bound, not a silent window.
- Reaching the ceiling sets `retrieval.coverage.scope.complete = false` and adds
  the stable `scope-truncated` degradation code. A caller can therefore tell a
  complete result set from a truncated one.
- Caller `paperIds` filtering is applied after authorized-scope resolution and
  cannot target a paper outside the authorized set.

### 7.2 Response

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
      "denseValidated": 97,
      "staleDenseHitsDropped": 3,
      "invalidCandidatesDropped": 0
    },
    "coverage": {
      "scope": { "authorizedPapers": 3, "complete": true },
      "dense": { "eligibleDocuments": 3, "coveredDocuments": 2, "status": "partial" }
    }
  },
  "limit": 10,
  "items": [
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
      "bbox": null,
      "charStart": 120,
      "charEnd": 480,
      "text": "...",
      "textTruncated": false,
      "retrieval": "both",
      "lexicalRank": 3,
      "denseRank": 1,
      "rrfScore": 0.032258
    }
  ]
}
```

- Text is capped at 8,000 characters with `textTruncated`.
- Public ranks are 1-based; null when the channel did not return the chunk.
- No Qdrant point id, embedding id, generation id, collection name, provider
  metadata, storage URL, vector, or raw payload is returned.
- Responses use `Cache-Control: private, no-store, max-age=0` and
  `Pragma: no-cache`, including error responses.

---

## 8. Authorization and privacy

- Workspace membership is re-read from PostgreSQL on every request and again
  immediately before materialization.
- Archived Workspaces remain readable; retrieval performs no writes.
- Scope resolution reuses `resolveLibraryWorkspaceAccess`,
  `canAccessPaperForUser` and `libraryResourceReadScopeWhere`, with
  retrieval-specific keyset list helpers for Workspace and Project scopes.
- A direct paper scope additionally requires the `WorkspacePaper` association.
  A foreign/catalog shared paper with no canonical Workspace link therefore
  returns the same `404 PAPER_NOT_FOUND` as any other unauthorized paper; no
  existence oracle is introduced.
- `PRIVATE` is owner-only with no OWNER/ADMIN override.
- `TASK_PARTICIPANTS` fails closed in list scopes and returns uniform 404 for a
  direct paper scope.
- Missing, foreign, PRIVATE non-owner, and unsupported-scope resources are
  indistinguishable from not found.
- List scopes require `LibraryResource.state = ACTIVE`; direct paper scope
  retains the approved archived-resource read behavior.
- Caller `paperIds` can only narrow the authorized set.
- Every dense candidate is validated against PostgreSQL; Qdrant never
  authorizes and never proves currentness.
- Cross-Workspace dense hits are dropped and logged as an isolation anomaly.
- No server-side cache is used.

### 8.1 Consistency and revalidation boundary

The authorization and eligibility snapshot is resolved at request start.
Immediately before materialization the service re-reads:

- the current Workspace membership (an inactive or removed membership drops
  every candidate);
- the current Workspace state (a deleted Workspace drops every candidate; an
  archived Workspace remains readable under the approved policy);
- Library resource scope/state/ownership and, for list scopes, the current
  `WorkspacePaper` visibility;
- chunk currentness, active chunk set, extraction-run success and the canonical
  `EmbeddingGeneration` / `Embedding` state for dense candidates.

This is **not** full snapshot isolation: a change committed after the final
revalidation can be observed by the next request. The guarantee is:

- no result is returned solely because Qdrant matched;
- no result is returned from a stale membership or Workspace snapshot alone;
- a candidate that is already stale at validation is dropped;
- a request can return fewer results than the pre-change candidate set;
- stale data is never used to enlarge or widen the response.

The archived-Workspace read policy is unchanged: archived Workspaces remain
readable. `PRIVATE` remains owner-only with no OWNER/ADMIN override, and
`TASK_PARTICIPANTS` remains fail-closed.

---

## 9. Failure and degradation matrix

| Condition | Behavior |
|---|---|
| Embedding not configured | `200` lexical-only, `embeddings-not-configured` |
| Invalid Workspace embedding config | `200` lexical-only, `dense-config-error` |
| Query embedding provider failure | `200` lexical-only, `embedding-failed` |
| Query embedding dimension mismatch | `200` lexical-only, `embedding-failed` |
| No active READY generation for any eligible document | `200`, `dense-not-ready`; dense coverage `none` |
| READY generation for only part of the eligible documents | `200`, `dense-partial`; dense coverage `partial` |
| Qdrant not configured | `200` lexical-only, `dense-unavailable` |
| Qdrant timeout | `200` lexical-only, `dense-timeout` |
| Qdrant 401/403/invalid request | `200` lexical-only, `dense-config-error` |
| Qdrant collection missing | `200` lexical-only, `dense-collection-missing` |
| Collection dimension/distance mismatch | `200` lexical-only, `dense-incompatible` |
| Malformed Qdrant response | `200` lexical-only, `dense-unavailable` |
| Stale/invalid dense hits | Drop hits; lexical remains; `dense-stale-hits-dropped` |
| Lexical SQL failure, dense healthy | Dense-only `200` with `lexical-unavailable` if canonical validation succeeds |
| Both channels fail before the overall deadline | `503 RETRIEVAL_UNAVAILABLE` |
| Overall request deadline exceeded (any stage) | `504 RETRIEVAL_TIMEOUT`; no success response is materialized |
| Authorized scope ceiling reached | `200` with `scope-truncated` and `coverage.scope.complete = false` |
| Empty query | `400 INVALID_QUERY` |
| Oversized query | `400 QUERY_TOO_LONG` |
| Invalid scope/filter/limit | `400` with the corresponding stable code |
| Unauthorized Workspace | `404 WORKSPACE_NOT_FOUND` from the shared resolver |
| Missing/foreign/PRIVATE paper | `404 PAPER_NOT_FOUND` |
| Missing/foreign project | `404 PROJECT_NOT_FOUND` |
| Both channels complete with no candidates | Valid empty `200` |

No failure converts to a successful empty result unless both channels completed
and the authorized candidate set was empty. A retriever failure that leaves
another safe, fully validated channel can degrade to that channel.

---

## 10. Observability

Events (existing structured logger, `RETRIEVAL` subsystem):

- `RETRIEVAL_REQUEST_STARTED`
- `RETRIEVAL_REQUEST_COMPLETED`
- `RETRIEVAL_REQUEST_DEGRADED`
- `RETRIEVAL_REQUEST_FAILED`
- `AUTHZ_WORKSPACE_ISOLATION_VIOLATION` for dropped cross-Workspace hits

Bounded metadata:

- Workspace id from the authenticated context;
- scope kind (raw private scope id is not logged);
- mode and degradation codes;
- authorized paper / eligible document / dense generation counts;
- lexical, dense, validated, stale and invalid candidate counts;
- lexical/dense/total latency;
- active config fingerprint and RRF `k`;
- query length.

Never logged: query text, chunk text, vectors, credentials, provider bodies,
storage URLs, raw Qdrant payloads or cross-Workspace identifiers.

No new telemetry stack, dashboard or distributed rate limiter was introduced.

### 10.1 Retrieval rate limiting — implemented protection vs. limitation

**Implemented protection:** none beyond the per-request deadline, bounded
candidate depths and the existing authentication/membership checks.

**Limitation (F-06):** the repository has no distributed request limiter. The
only existing `LlmRateLimitError` path handles an upstream provider `429`; it is
not a per-user request policy. Adding an in-memory limiter would not be a
correct multi-instance protection, and introducing Redis or a database-backed
limiter requires an explicit infrastructure/product decision that this mission
does not have.

**Bounded design recommendation (requires approval, not implemented):**

- key: `(workspaceId, authenticated userId)` with an optional Workspace-wide
  aggregate;
- suggested envelope: 60 requests/minute sustained, burst 10, keyed on the
  server-derived identity and not on caller filters or `paperIds`;
- store: a shared atomic counter (the deployment already defines Redis in
  `docker-compose.yml`, but no approved limiter contract exists for application
  use);
- response: stable `429` with `Retry-After` and a safe JSON code, fail-closed on
  limiter-store failure (never silently unlimited);
- boundaries: applied before eligibility resolution so lexically distinct
  queries or changed filters cannot bypass the limit.

This is an infrastructure/product decision (`DEFERRED`, explicit approval
required). The implementation report must not present it as implemented.

---

## 11. Test and verification evidence

### 11.1 Commands and results

This table is updated in §16.3 after the final verification run. All database
tests use a newly created disposable database with both `DATABASE_URL` and
`DIRECT_URL` pointed at it; the shared E2E database is never used. No migration
was added by T3-7 or by this remediation.

### 11.2 Covered behaviors

Unit/contract:

- query validation and bounds;
- payload parsing and malformed payload rejection;
- mandatory Qdrant filter shape and match-any;
- search without Workspace filter rejected before transport;
- metric-aware dense ordering;
- fingerprint/dimension/generation compatibility;
- query normalization and dimension validation;
- RRF math, union, duplicate fusion, deterministic tie-break, per-paper cap;
- page-range overlap and block-kind filters;
- degradation paths and fail-closed behavior;
- no internal ids/collection names in the response;
- service-layer scope/filter enum validation;
- dense-only success when lexical fails;
- `dense-stale-hits-dropped` and canonical dense-candidate drops;
- full / partial / none / empty dense coverage;
- overall deadline on eligibility and canonical validation (`504`);
- channel-level dense and lexical budget expiry (`200` degradation or `503`,
  never a false `504`);
- no success response after the overall deadline;
- zero-norm query rejection under `provider`, `l2` and `none`;
- no-store headers on success and error responses;
- membership/Workspace revalidation drops a revoked or deleted request;
- archived-Workspace reads and PRIVATE owner-only behavior remain intact.

Disposable PostgreSQL:

- Workspace isolation;
- current `DocumentVersion` only;
- active `ChunkSet` and successful `ExtractionRun` only;
- non-current version exclusion;
- READY generation inclusion and SUPERSEDED exclusion;
- `PRIVATE` owner-only and direct-scope 404, including a foreign paper;
- `TASK_PARTICIPANTS` fail-closed;
- archived resource direct-read and archived Workspace read;
- project scope;
- page-range and block-kind filters;
- caller paper filter cannot widen scope;
- deterministic repeated ordering;
- empty/oversized query rejection;
- more than 25 authorized Workspace and Project papers, including retrieval of
  the oldest paper outside the previous window;
- caller `paperIds` targeting an older authorized paper;
- keyset pagination with no duplicates or omissions across pages;
- partial and full dense coverage;
- direct canonical validation for current, non-current version, inactive chunk
  set, failed run, another Workspace, SUPERSEDED generation, incompatible
  fingerprint and non-`UPSERTED` embedding candidates.

Mocked transport:

- Qdrant response shape validation;
- non-finite score rejection;
- bounded limits;
- cross-Workspace and mismatched-payload drops;
- missing/non-UPSERTED embedding row drops;
- Qdrant timeout degradation.

### 11.3 Not verified

- No live Qdrant instance was used. Dense live behavior is **NOT VERIFIED**
  (Level 2).
- No deployed Qdrant version is pinned in this repository. The transport uses
  the legacy `POST /collections/{name}/points/search` endpoint. We did not claim
  compatibility with `/points/query` or with a specific Qdrant release, because
  neither a running instance nor a pinned image was available to verify the
  contract.
- No real embedding provider/model endpoint was used. Dense quality and
  production model compatibility are **BLOCKED** (Level 2/3).
- No production-like deployment, latency, backup/restore, monitoring or
  operational drill was performed. Level 3 is **BLOCKED**.
- `next build` was not run because it would write `.next` build artifacts in a
  workspace with pre-existing uncommitted user files and could connect to the
  shared environment through the repository `.env`. TypeScript project checks
  passed instead.

---

## 12. Performance and query safety

- Scope reads use keyset pagination (page size 100, explicit 1,000-paper
  ceiling); each page is bounded and the cursor advances strictly.
- Lexical query is bounded to 100 candidates and uses the existing GIN index.
- Workspace and active chunk-set predicates are server-built before FTS match.
- Statement timeout is set to the remaining request budget via
  `set_config('statement_timeout', …, true)` in bounded transactions for
  eligibility, canonical validation and final revalidation; the lexical query
  uses the same mechanism.
- Dense search is bounded to 200 hits and 100 validated candidates.
- Candidate validation is batched by chunk id/generation; no per-result N+1
  validation.
- `loadCanonicalChunks` and `revalidateReadablePaperIds` are single bounded
  queries over the union of candidate ids/papers.
- Query embedding runs once per request, only when a dense path is available.
- No full document or chunk-set scan is performed in application memory.
- Raw SQL is parameterized; no user text is interpolated.

### 12.1 Deadline and cancellation guarantees

- The overall budget (8,000 ms) is enforced by a request-scoped deadline.
- Every orchestration stage is raced against the deadline signal.
- Individual channel budgets (3,000 ms lexical, 3,000 ms dense) are separate:
  their expiry degrades only that channel and does not claim the overall
  deadline expired.
- Qdrant requests receive the deadline signal through `safeFetchUrl`, so the
  in-flight HTTP request is actually aborted when the deadline fires.
- PostgreSQL stages set a server-side `statement_timeout` for the remaining
  budget, so PostgreSQL cancels long statements.
- A dependency injected by a test or a future provider that ignores its timeout
  cannot be forcibly stopped. The orchestration stops waiting and never returns
  its result, but the underlying work may settle later. This limitation is
  explicit and is not described as hard cancellation.

---

## 13. Migrations

**No migration was added or modified.** The existing schema and indexes were
sufficient:

- `DocumentChunk.searchVector` + GIN index;
- `Embedding`, `EmbeddingGeneration`, `EmbeddingConfig`;
- current/active pointers on `Document` and `DocumentVersion`;
- existing Qdrant payload indexes.

No extension, CJK normalization, `blockKind` payload field or page-number Qdrant
index was introduced.

---

## 14. Deferred and outstanding items

### Product decisions requiring approval

- `D-31`: keep canonical-only V1 and freeze the legacy route (recommended), or
  approve a bounded explicitly labeled legacy bridge. The canonical path does
  not depend on this decision; final route cutover does.
- Lexical language contract: accept `simple` exact-token behavior and Chinese
  dense-only retrieval, or authorize a separate additive normalization migration.
- V1 filter set and DTO product acceptance.
- Evaluation thresholds after a measured baseline.

### Blocked

- Production embedding provider/model/revision/dimension/metric/normalization
  packet.
- Live Qdrant/model Level 2 verification.
- Level 3 operational readiness.

### Deferred

- Retrieval rate limiting: requires an explicit shared-store / product decision
  (§10.1). No in-memory limiter is presented as distributed protection.
- Near-duplicate suppression, snippets/highlighting, learned reranking.
- Historical-version retrieval.
- Superseded-generation rollback.
- Document/version/research-task filters.
- Physical per-Workspace Qdrant collections and cross-Workspace search.
- `/points/query` migration after a deployed Qdrant version is pinned and its
  contract is verified.

### Findings

- No P0 defect was introduced or found by this remediation.
- P1 items remain the D-31 product disposition, lexical product contract,
  production embedding model, and live infrastructure verification. They are
  bounded above and do not block the implemented canonical/security path.
- P2 remaining: no retrieval rate limiter (explicit infrastructure decision);
  dense payload lacks `blockKind`/page indexes (dense filters remain
  post-validation); canonical coverage gaps remain for unbackfilled,
  PRIVATE, archived and digest-only papers.
- P3: ANN tuning, quality benchmark, dashboards, snippets and Qdrant API
  migration remain future work.

---

## 15. Publication status

The change set is ready for:

- independent **read-only re-audit** of this remediation;
- user review of the product decisions listed in §14;
- commit and push **only after explicit authorization**.

Dense live acceptance and production operational readiness must not be claimed
until the missing Level 2/3 evidence exists.

---

## 16. Remediation evidence and remaining limitations

### 16.1 Finding-by-finding status

| Finding | Status | Evidence / limitation |
|---|---|---|
| F-01 truncation | Remediated | Keyset pagination, explicit ceiling, coverage field, `scope-truncated`; DB tests cover >25-paper Workspace/Project retrieval and pagination integrity. |
| F-02 dense coverage | Remediated | `coverage.dense` and `dense-partial`; unit/DB tests for full, partial, none, empty and authorization-filtered scope. |
| F-03 revalidation | Remediated | Membership/Workspace re-read before materialization; unit tests for disabled/removed membership, deleted/archived Workspace, PRIVATE and TASK_PARTICIPANTS. |
| F-04 generation currentness | Remediated | Direct canonical validation re-reads generation, embedding, run and pointers; direct DB tests cover all listed invalid candidates and a valid current candidate. |
| F-05 request deadline | Remediated | Request-scoped deadline, stage races, bounded PostgreSQL statements, Qdrant signal; service tests cover deadline and channel-budget behavior. Injected dependencies that ignore timeouts cannot be forcibly stopped (documented). |
| F-06 rate limiting | **Open — infrastructure decision** | No distributed limiter exists. Design recommendation in §10.1. Not implemented or claimed. |
| F-07 zero norm | Remediated | All normalization modes reject zero-norm vectors; provider/query tests. |
| F-08 service enums | Remediated | Scope/filter validation in `service.ts`; service tests. |
| F-09 foreign shared paper | Remediated | Direct paper scope requires `WorkspacePaper`; foreign direct scope returns uniform 404; DB test. |
| F-10 archived list rows | Remediated | List predicates require `state = ACTIVE`; direct archived read policy preserved. |
| F-11 Qdrant API | **Documented limitation** | `/points/search` is implemented; no deployed version pinned; live compatibility NOT VERIFIED. |
| F-12 documentation | Remediated | This document now states scope limits, coverage, cancellation, rate-limit gap and Qdrant evidence. |

### 16.2 Database safety

- Test databases: newly created disposable databases named
  `t3_7_remediation_test_<timestamp>` and `t3_7_final_test_<timestamp>` (plus an
  earlier `t3_7_remediation_` database used for the first retrieval run); all
  were dropped after verification.
- Both `DATABASE_URL` and `DIRECT_URL` were set to the same disposable URL
  before `prisma migrate deploy`; the output confirmed 65 applied migrations on
  the disposable database.
- The shared E2E database was never used for migration or destructive tests.
  Suites that require `DATABASE_URL` to differ from the test URL were run with
  `DATABASE_URL` pointed at a deliberately nonexistent guard database, so a
  missed dependency could only fail, never mutate shared state.
- No migration was added or modified.
- No Docker, host service or system configuration was changed.

### 16.3 Test evidence

| Command | Result |
|---|---|
| `pnpm -r lint` | PASS — 4 projects (`core`, `storage`, `db`, `web`) |
| `vitest run` in `apps/web` | PASS — 163 files, 1,331 tests passed, 36 files / 391 tests skipped |
| `vitest run lib/retrieval-v2 lib/qdrant/client.test.ts app/api/w/[workspaceId]/retrieval/v2/route.test.ts lib/embedding` | PASS — 13 files / 120 tests (DB suites skipped) |
| `T3_7_TEST_DATABASE_URL=… vitest run lib/retrieval-v2/retrieval-v2.db.test.ts` | PASS — 25 tests |
| T3-4a/T3-5 integration + document task handlers on disposable PostgreSQL | PASS — 2 files / 28 tests |
| T3-6 lifecycle + embedding index worker + chunking runtime on disposable PostgreSQL | PASS — 3 files / 65 tests |
| `packages/db` chunk-persistence / embedding-metadata DB suites | PASS — 24 tests |
| `packages/db` generation DB suite | PASS — 11 tests |
| `packages/db` embedding-identity (13) + unit suite (106) | PASS — 119 passed, 205 skipped |
| `packages/core` suite | PASS — 185 tests |
| `git diff --check` | PASS (exit 0) |

`next build` was not run: it would write `.next` artifacts into a workspace that
contains pre-existing uncommitted user files and would load the repository
`.env`. TypeScript checks passed for every workspace project.

### 16.4 Product decisions still pending

- `D-31` canonical-only V1 vs. bounded legacy bridge.
- Lexical language contract beyond the `simple` baseline.
- Production embedding provider/model/revision/dimensions/metric/normalization.
- Query/document embedding input asymmetry and token limits.
- Final acceptance of the V1 filters and DTO.
- Any explicit operational paper-scope cap beyond the documented 1,000-paper
  retrieval ceiling.
- Retrieval rate-limiting infrastructure and policy (F-06).
