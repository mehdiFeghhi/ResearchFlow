# T3-7 Product and Technical Contract — Final

**Status:** `AUTHORITATIVE WORKING CONTRACT — PRODUCT DECISIONS PENDING`
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Baseline HEAD:** `0729a5a33ccb9c6894f760d00282d608d9ab78bc`
**Supersedes for decision status:** `T3-7-PRODUCT-AND-TECHNICAL-CONTRACT-PROPOSAL.md`
**Inputs:** T3-7 readiness audit, T3-7 implementation record, independent remediation re-audit, canonical decision register, actual implementation at the baseline above.
**M1 implementation update (2026-12-10):** the paper-scope cap is now scope-aware; project-scope final revalidation checks the current `WorkspacePaper.projectId`; dense validation and embedding-config reads are statement-timeout bounded; the legacy `/api/w/[workspaceId]/retrieval` route has been removed; Document Intelligence V1 is direct-text only and OCR is out of scope. D-31 is implemented as canonical-only.
**M2 implementation update (2026-12-10):** multilingual lexical normalization `m2-v1` is implemented: NFKC/case/accent folding, Persian/Arabic variant/diacritic/tatweel normalization, CJK bigram segmentation, and identical query/document normalization. New chunks persist `searchText`/`searchNormalizationVersion`; pre-M2 chunks keep the legacy text fallback until re-chunked. No extension, external service, public API change, or dense/Qdrant change was introduced.

**M3 implementation update (2026-12-10):** Qdrant payload v2 adds immutable canonical filter metadata (`schemaVersion`, `paperId`, `blockKind`, `pageNumber`, `endPage`, `chunkerVersion`, `extractionRunId`, `indexedAt`). Dense retrieval now filters by the server-resolved Workspace, authorized paper set, active generations, fingerprint and payload schema before similarity, plus requested block/page predicates. Every hit is still revalidated against PostgreSQL, including exact payload-to-chunk metadata. Legacy v1 points are ignored and repaired by reconciliation; no historical backfill is required. Production embedding model selection remains `BLOCKED`. See `M3-DENSE-RETRIEVAL-CONTRACT.md` and `audits/M3-FINAL-VERIFICATION.md`.

> **Authority and approval notice.** This document is the single authoritative
> T3-7 product and technical contract. It consolidates the earlier proposal,
> the remediation implementation, and the independent re-audit. It does **not**
> approve any product decision that was not already approved in the canonical
> register. Decisions marked `PROPOSED` await explicit user authorization.
> Decisions marked `BLOCKED` require missing external input or infrastructure.
> Decisions marked `ENGINEERING_FINALIZED` are technical choices consistent with
> existing approved architecture; they are **not** product approvals.
>
> No runtime, schema, migration, test, package, Docker, host, or `docs/product/`
> file was changed by this mission. This is a documentation-only contract.

---

## 1. Purpose and status taxonomy

### 1.1 Purpose

T3-7 is the canonical hybrid retrieval layer for ResearchFlow. This contract:

1. fixes the T3-7 V1 technical contract that the implementation must satisfy;
2. records which decisions are already approved and which are not;
3. reconciles the earlier proposal, the remediation implementation, and the
   independent re-audit into one internally consistent statement;
4. defines the exact approvals and evidence required before implementation
   freeze, Level 2 live integration, and final acceptance.

### 1.2 Status taxonomy

| Status | Meaning |
|---|---|
| `APPROVED` | Supported by an explicit existing decision in the canonical register or by explicit user authorization. This document does not create a new approval. |
| `PROPOSED` | Recommended but awaiting explicit user/product approval. No approval is implied by implementation or by this document. |
| `ENGINEERING_FINALIZED` | A technical choice within already-approved architecture. It is frozen for implementation but is **not** a product approval and does not promote any product decision. |
| `BLOCKED` | Cannot be completed without named external input, infrastructure, or a product/ops decision. |
| `DEFERRED` | Intentionally outside T3-7 V1. |

If a reader uses a stricter two-value taxonomy (`APPROVED` / `PROPOSED`), read
`ENGINEERING_FINALIZED` as “approved at the engineering-contract level under an
existing approved decision, not product-approved,” and read `BLOCKED`/`DEFERRED`
as not approved.

### 1.3 What this contract freezes

- The T3-7 V1 **technical** contract (scope, eligibility, lexical, dense, fusion,
  API, DTO, security, failure behavior, deadline guarantees) is frozen as
  `ENGINEERING_FINALIZED`.
- The **product** contract is not fully frozen. D-31, the paper-scope cap
  behavior (M1), the multilingual lexical contract (M2) and the scale-safe
  cursor/citation engineering contract (M4) are implemented; product acceptance
  of the V1 filter/DTO and pagination UX, rate limiting, the production
  embedding model, and the Qdrant version remain `PROPOSED` or `BLOCKED`.
- Implementation freeze for Level 2 verification may proceed on the technical
  contract. Final T3-7 acceptance may not proceed until the product decisions
  and Level 2 evidence in §7 are resolved.

---

## 2. Baseline, evidence, and scope

### 2.1 Baseline

| Check | Result |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `0729a5a33ccb9c6894f760d00282d608d9ab78bc` |
| Working tree | Pre-existing modified/untracked T3-7, docs, and Docling work preserved |
| Staged changes | None |
| Runtime changes by this mission | None |
| Schema/migration changes by this mission | None |

### 2.2 Evidence levels

| Level | Definition | Current state |
|---|---|---|
| Level 1 | Code, contract, unit, route, mocked-transport, and disposable-PostgreSQL tests | Verified by the implementation record and the independent re-audit |
| Level 2 | Live Qdrant and real embedding endpoint integration | **NOT VERIFIED** |
| Level 3 | Production deployment, model, performance, monitoring, recovery | **BLOCKED** |

### 2.3 Independent re-audit result

The independent read-only re-audit of the remediation returned
`CONDITIONAL PASS`:

- F-01 through F-05 and F-07 through F-10 are implemented and reproduced.
- F-06 (rate limiting) is an open infrastructure/product decision.
- F-11 (live Qdrant compatibility) is **NOT VERIFIED**.
- F-12 (documentation) is substantially accurate, with minor wording corrections
  incorporated here.
- No P0 or P1 security defect was found.
- Material acceptance conditions remain: F-06, Level 2/3, and product approvals.

This contract adopts those findings and does not upgrade the re-audit verdict.

---

## 3. Authoritative decision register

### 3.1 Existing decisions preserved as `APPROVED`

| ID | Decision | Status | Evidence / note |
|---|---|---|---|
| `D-10b` | Persist per-Workspace embeddings; independent dense + lexical candidate generation; RRF (k≈60); compatibility fingerprint; lexical fallback | `APPROVED` | Product Owner, 2026-11-30, Option C |
| `D-22` | Document representations are Workspace-owned; `Paper` remains global bibliographic identity | `APPROVED` | Product Owner, 2026-11-30 |
| `D-25` | Normal retrieval uses only the active `DocumentVersion`, `ExtractionRun`, and `ChunkSet` | `APPROVED` | Product Owner, 2026-11-30 |
| `D-26` | Dependency-based retention; no purge authorized | `APPROVED` | Product Owner, 2026-11-30 |
| `D-32` | Pinned citations and explicit re-anchor; historical citations resolve separately | `APPROVED` | Product Owner, 2026-11-30; T3-8 implementation |
| `D-37` | Qdrant is the intended derived dense index; PostgreSQL remains canonical | `APPROVED` | Architectural direction |
| `D-38` | Qdrant topology, payload, sync, currentness, and model-independent architecture | `APPROVED` (technical architecture) | Resolved/implemented model-independently 2026-12-08; production model remains a user decision |
| `D-47` | Mandatory Workspace/version filters before similarity; server-side authorization; Qdrant never authorizes | `APPROVED` | Architectural requirement; detailed policies where noted remain `DECISION REQUIRED` |
| `D-20` | Archived Projects remain readable and eligible for authorized retrieval | `APPROVED` | Product Owner, 2026-11-30 |
| Library L1a policy | PRIVATE is owner-only with no OWNER/ADMIN override; `TASK_PARTICIPANTS` fails closed; archive is reversible and synchronizes `LibraryResource`/`WorkspacePaper` state | `APPROVED` | `LIB-L0-02D`, `04A`–`04D`, `05A`–`05C` |

**Important:** `D-38` being resolved does not approve a production embedding
model, dimensions, metric, normalization, or query/document input policy. Those
remain separate user decisions.

### 3.2 T3-7 product decisions (`PROPOSED` or `BLOCKED`)

| ID | Decision | Status | Owner | Current implementation | Acceptance impact |
|---|---|---|---|---|---|
| `D-31` / `D-T37C-01` | Legacy `PaperFileExtract` disposition: canonical-only V1 (Option A) vs bounded legacy bridge (Option B) | `APPROVED` (M1) | Product Owner | Canonical `/retrieval/v2` is the only HTTP retrieval route; legacy `/retrieval` route removed. `PaperFileExtract` data is not a canonical retrieval source. | Resolved for M1; final table retirement remains separate |
| `D-T37C-02` | Multilingual lexical language contract (M2): normalized Persian/Arabic, CJK bigrams, Latin folding, mixed-language queries | `APPROVED` (M2) | Product + engineering | `m2-v1` normalization; new chunks persist normalized text; legacy chunks fall back until re-chunked | Implemented; production quality thresholds remain separate |
| `D-T37C-03` | Production embedding provider/model/revision/dimensions/metric/normalization packet | `BLOCKED` | Product + ops | Parameterized; no production model selected | Blocks production vectors and dense quality acceptance |
| `D-T37C-04` | Query/document input asymmetry, prefixes/instructions, and token/truncation policy | `BLOCKED` | Product + engineering | Symmetric client today; no input-type/prefix | Blocks production model packet |
| `D-T37C-06` | V1 filter set: `paperIds`, `pageRange`, `blockKinds`; project via `scope=project` | `PROPOSED` | Product + engineering | Implemented as specified | Blocks final DTO/filter acceptance |
| `D-T37C-07` | V1 result DTO, including `coverage` and count fields | `PROPOSED` | Product + engineering | Implemented; see §5.6 | Blocks final DTO acceptance |
| `D-T37C-14` | Evaluation acceptance thresholds | `PROPOSED` (metric set frozen; numeric thresholds after baseline) | Product + engineering | No canonical baseline measured | Blocks quality acceptance |
| `D-T37C-17` | Operational paper-scope ceiling value and semantics | `PROPOSED` | Product + engineering | 1,000-paper keyset bound implemented and observable | Blocks final scope-cap approval |
| `D-T37C-15` | Retrieval rate limiting policy and infrastructure | `PROPOSED` | Product + ops | **Not implemented**; no distributed limiter | Open operational acceptance condition |
| `D-T37C-18` | Deployed Qdrant version and query API (`/points/search` vs `/points/query`) | `BLOCKED` | Ops + engineering | `/points/search` implemented; no pinned/deployed version | Blocks Level 2 dense verification |
| `D-T37C-19` | Level 2 live Qdrant/model verification | `BLOCKED` | Ops + engineering | Not performed | Blocks live dense acceptance |
| `D-T37C-20` | Level 3 production operational readiness | `BLOCKED` | Ops + product | Not performed | Blocks operational-readiness claim |

### 3.3 T3-7 engineering contract decisions (`ENGINEERING_FINALIZED`)

| ID | Decision | Status | Basis |
|---|---|---|---|
| `D-T37C-05` | Three-level acceptance model (Level 1 / 2 / 3) | `ENGINEERING_FINALIZED` | Readiness audit; no product approval implied |
| `D-T37C-08` | New canonical route `POST /api/w/[workspaceId]/retrieval/v2`; legacy route removed | `ENGINEERING_FINALIZED` | M1 canonical-only cutover; D-31 implemented |
| `D-T37C-09` | Independent lexical/dense lists, RRF k=60, lexical depth 100, dense search 200, validated depth 100, per-paper cap 5 for list scopes, no artificial cap for paper scope, limit 1–50 default 10 | `ENGINEERING_FINALIZED` | RRF/k≈60 approved by D-10b; M1 makes the cap scope-aware |
| `D-T37C-10` | PostgreSQL/app authorization, pre-similarity filters, canonical validation of every dense hit, fail-closed taxonomy | `ENGINEERING_FINALIZED` | D-47 and Library L1a policy |
| `D-T37C-13` | Evaluation metric set and baseline process | `ENGINEERING_FINALIZED` | No numeric target invented |
| `D-T37C-21` | Scope keyset pagination `(createdAt desc, paperId asc)`, page size 100, ceiling 1,000 | `ENGINEERING_FINALIZED` | Remediation F-01; ceiling value is `PROPOSED` |
| `D-T37C-21b` (M4) | Fused-result signed keyset cursor: RRF/paper/page/ord/chunk ordering, binding to Workspace/viewer/scope/query/filters, `INVALID_CURSOR` fail-closed, bounded candidate window reported as `pagination-window-truncated` | `ENGINEERING_FINALIZED` | M4 implementation; product pagination UX remains `PROPOSED` |
| `D-T37C-21c` (M4) | Typed canonical citation DTO (document version SHA-256/page count, extraction run/chunker, page range/geometry/rotation/text source, geometry status, section path) | `ENGINEERING_FINALIZED` | M4 implementation; no Qdrant metadata |
| `D-T37C-22` | Dense coverage semantics (`full`/`partial`/`none`/`empty`) and `dense-partial` | `ENGINEERING_FINALIZED` | Remediation F-02 |
| `D-T37C-23` | Request-scoped deadline, stage budgets, PostgreSQL statement timeout, Qdrant/embedding transport cancellation | `ENGINEERING_FINALIZED` | Remediation F-05; M1 adds bounds to dense validation and embedding-config reads, plus a pre-return deadline check |
| `D-T37C-24` | Final membership/Workspace/resource revalidation before materialization, including current project filing for project scope | `ENGINEERING_FINALIZED` | Remediation F-03; M1 adds `WorkspacePaper.projectId` revalidation |
| `D-T37C-25` | Canonical dense validation of generation, embedding, run, chunk-set, version, and current pointers | `ENGINEERING_FINALIZED` | Remediation F-04 |
| `D-T37C-26` | Zero-norm rejection under `provider`, `l2`, and `none`; identical query/document normalization | `ENGINEERING_FINALIZED` | Remediation F-07; D-10b compatibility rule |
| `D-T37C-27` | Service-layer scope/filter enum validation, not only route validation | `ENGINEERING_FINALIZED` | Remediation F-08 |
| `D-T37C-28` | Direct paper scope requires the `WorkspacePaper` association; uniform 404 otherwise | `ENGINEERING_FINALIZED` | Remediation F-09 |
| `D-T37C-29` | List scopes require `LibraryResource.state = ACTIVE`; direct archived paper reads remain allowed | `ENGINEERING_FINALIZED` | Remediation F-10; Library L1a policy |
| `D-T37C-30` | `private, no-store` responses; structured retrieval events; no query/chunk text in logs | `ENGINEERING_FINALIZED` | D-47 and existing logging policy |
| `D-T37C-31` | No new migration, schema, extension, Docker resource, or package dependency for T3-7 V1 | `ENGINEERING_FINALIZED` | Existing schema/indexes sufficient |

### 3.4 Deferred decisions (`DEFERRED`)

| ID | Decision | Status | Reason |
|---|---|---|---|
| `D-T37C-11` | `documentIds`, `documentVersionIds`, `researchTaskId` filters | `DEFERRED` | Would conflict with D-25 or create access ambiguity |
| `D-T37C-12` | Superseded-generation rollback/reactivation | `DEFERRED` | Code never reactivates `SUPERSEDED`; D-38 rollback wording is not a T3-7 capability |
| `D-T37C-16` | Enhanced multilingual lexical support (CJK/Persian-Arabic/Unicode folding) | `IMPLEMENTED` (M2) | `m2-v1` additive migration; no extension or external tokenizer |
| — | Historical-version retrieval | `DEFERRED` | D-25; T3-8 citations resolve separately |
| — | Learned reranker / cross-encoder | `DEFERRED` | New architecture decision required |
| — | Server-side retrieval cache | `DEFERRED` | No cache in V1 |
| — | Near-duplicate suppression, snippets/highlighting, quality dashboards | `DEFERRED` | Follow-up work |
| — | `/points/query` migration | `DEFERRED` / `BLOCKED` on deployed Qdrant version | See D-T37C-18 |

### 3.5 Decision summary

- **APPROVED:** the existing register decisions listed in §3.1. No new product
  approval is granted here.
- **APPROVED by M1:** D-31 canonical-only legacy removal and the scope-aware
  paper cap.
- **APPROVED by M2:** `m2-v1` multilingual lexical normalization.
- **ENGINEERING_IMPLEMENTED by M4:** scale-safe scope predicates, signed cursor
  pagination, and typed citation DTOs. This is an engineering contract, not
  product acceptance.
- **PROPOSED:** product acceptance of V1 filters, V1 DTO and pagination UX,
  rate limiting, evaluation thresholds.
- **BLOCKED:** production embedding model, query/document input packet, Qdrant
  version/API, Level 2, Level 3.
- **ENGINEERING_FINALIZED:** the technical contract in §5.
- **DEFERRED:** §3.4.

---

## 4. Product approvals required

No approval below is granted by this document. Each item records the exact
decision requested.

### 4.1 `D-31` — legacy disposition (`APPROVED`; M1 implemented)

**Decision:** Option A — T3-7 V1 is canonical-only. The legacy
`/api/w/[workspaceId]/retrieval` route and its compatibility surface are removed;
`PaperFileExtract` is not a canonical retrieval source. The canonical
`/api/w/[workspaceId]/retrieval/v2` route is the only HTTP retrieval route.

**M1 implementation:** route removed; Playwright project-filing assertions moved
to v2. Final retirement of the legacy `PaperFileExtract` table is a separate
cleanup, not a retrieval compatibility requirement.

### 4.2 Lexical language contract (`APPROVED`; M2 implemented)

**Decision:** Use the versioned `m2-v1` application-side normalization contract
for lexical retrieval:

- Unicode NFKC, lowercasing and combining-mark folding;
- Persian/Arabic variant, diacritic and tatweel normalization;
- overlapping CJK bigrams;
- identical normalization for indexed chunk text and incoming queries;
- mixed-script input split at script boundaries.

New chunks persist `searchText` and `searchNormalizationVersion`. Existing
chunks retain the legacy text fallback until deliberately re-chunked. No
PostgreSQL extension, external tokenizer, or new service is required.

### 4.3 Production embedding model packet (`BLOCKED`)

**Question:** Approve the production provider, model, immutable revision,
dimensions, distance metric, normalization, maximum input tokens, truncation
policy, query/document input types and prefixes, batch constraints, error/retry
behavior, and fingerprint consequences.

**Recommendation:** Do not select a model in this mission. Require the packet
before production vectors are written or dense quality is accepted.

**Exact wording requested:**

> Approve the production embedding model packet before any production vectors
> are written, including query/document input semantics and all vector-space
> compatibility fields.

### 4.4 Query/document input asymmetry (`BLOCKED`)

This is part of the model packet. The engineering rule is frozen: query and
document vectors must use the same provider/model/revision/dimensions/metric/
normalization and the query must be normalized identically. If the selected
model requires distinct query/passage inputs or prefixes, the provider adapter
and compatibility fingerprint must be extended before production vectors exist;
existing vectors from a different space must not be reused.

### 4.5 V1 filters and DTO (`PROPOSED`)

**Question:** Approve `paperIds`, `pageRange`, and `blockKinds` as the only V1
optional filters, project scope via `scope=project`, and the DTO in §5.6,
including `coverage` and count fields.

**Recommendation:** Approve as implemented; defer document/version/task filters.

**Exact wording requested:**

> Approve the V1 filter set and result DTO, including `retrieval.coverage` and
> the retrieval count fields; defer `documentIds`, `documentVersionIds`, and
> `researchTaskId` filters.

### 4.6 Operational paper ceiling (`PROPOSED`)

**Question:** Is a 1,000-paper authorized-scope ceiling with observable
`coverage.scope.complete=false` and `scope-truncated` acceptable for V1, or
should a different cap/behavior be approved?

**Recommendation:** Accept the 1,000-paper engineering bound as the V1
operational ceiling, subject to product approval.

**Exact wording requested:**

> Approve the 1,000-paper operational scope ceiling and its observable
> truncation semantics (`coverage.scope.complete` and `scope-truncated`).

**Note:** The ceiling is already implemented. This approval is about the product
value and semantics, not about whether the bound exists.

### 4.7 Retrieval rate limiting (`PROPOSED`; not implemented)

**Question:** Approve a distributed limiter policy (key, sustained rate, burst,
`429`/`Retry-After`, fail-closed on store failure) or explicitly accept the
unprotected V1 risk.

**Recommendation:** Approve the bounded design recommendation in the
implementation record §10.1 and implement it in a separate mission; do not add
an in-memory limiter as if it were distributed protection.

**Exact wording requested:**

> Approve the retrieval rate-limit policy and shared-store infrastructure, or
> explicitly accept the documented V1 risk of no per-user retrieval limiter.

### 4.8 Qdrant version and API (`BLOCKED`)

**Question:** Which Qdrant version is deployed, and does the deployment support
the implemented `POST /collections/{name}/points/search` contract? If not,
approve a bounded migration to `/points/query`.

**Recommendation:** Pin and verify the deployed version before Level 2. Do not
claim compatibility from mocked tests.

### 4.9 Evaluation thresholds (`PROPOSED`)

**Question:** Approve the metric set and baseline process now; approve numeric
Recall/Precision/MRR/nDCG/latency thresholds after the Level 2 baseline.

**Recommendation:** Do not invent thresholds before measurement.

### 4.10 Level 2 and Level 3 (`BLOCKED`)

- **Level 2:** live Qdrant and a real embedding endpoint, collection
  compatibility, real filtered search, stale/missing point behavior, superseded
  exclusion, cross-Workspace adversarial points, and reconciliation interaction.
- **Level 3:** production model, deployment Qdrant/network/auth/secrets,
  realistic corpus performance, monitoring/alerting, backup/restore/rebuild
  drills.

---

## 5. Frozen technical contract

### 5.1 Scope and eligibility

- Authenticated Workspace is always server-derived from the route; a body
  `workspaceId` is rejected.
- Scopes: `paper`, `project`, `workspace`.
- `paper`: requires the `WorkspacePaper` association and the Library read
  policy; foreign/catalog-only/digest-only papers return uniform `404`.
- `project`: the Project must belong to the Workspace; papers are the visible,
  Library-readable `WorkspacePaper` rows filed to that Project.
- `workspace`: visible, Library-readable `WorkspacePaper` rows in the Workspace.
- List scopes require `LibraryResource.state = ACTIVE`; direct paper scope keeps
  the approved archived-resource read behavior.
- PRIVATE is owner-only; OWNER/ADMIN has no override. `TASK_PARTICIPANTS` fails
  closed.
- Eligibility requires the current `DocumentVersion`, READY status, active
  `ChunkSet`, active `ExtractionRun` with `SUCCEEDED`, and (dense) a READY
  compatible `EmbeddingGeneration` built from the active chunk set.
- Caller `paperIds` are intersected after authorization; they cannot widen
  scope. For `paper` scope they must be omitted or equal the scope id.
- Workspace/Project listing uses keyset pagination
  `(WorkspacePaper.createdAt desc, paperId asc)`, page size 100, ceiling 1,000.
  Reaching the ceiling sets `coverage.scope.complete = false` and emits
  `scope-truncated`.
- The ceiling applies to the authorized scope before caller filters. A caller
  filter cannot reach a paper beyond the ceiling; the response is empty with
  `scope-truncated`.

### 5.2 Lexical retrieval

- Corpus: canonical `DocumentChunk` only.
- Query: trimmed; 1–2,000 characters; normalized with `m2-v1`; empty normalized
  queries return no candidates; `websearch_to_tsquery('simple', $normalized)`;
  parameterized SQL.
- Indexed representation: `searchVector` from `searchText` when present,
  otherwise legacy `text`; new chunks persist the normalized representation.
- Ranking: `ts_rank_cd(searchVector, tsquery)` descending.
- Deterministic tie-break: `paperId` asc, `pageNumber` asc, `ord` asc,
  `chunkId` asc.
- Depth: 100.
- SQL re-asserts current version, READY version/chunk set, active chunk-set/run
  pointers, `ExtractionRun.status = SUCCEEDED`, Workspace, and the authorized
  active chunk-set set.
- `m2-v1` provides Latin accent folding, Persian/Arabic normalization and CJK
  bigrams. It does not provide stemming, lemmatization or linguistic word
  segmentation.

### 5.3 Dense retrieval

- Qdrant search uses the server-built mandatory filter:
  - `workspaceId = <server-derived>`
  - `paperId ∈ <server-resolved authorized paper set>` (M3; never empty)
  - `embeddingGenerationId ∈ <active compatible generation ids>`
  - `configFingerprint = <active fingerprint>`
  - `schemaVersion = 2` (M3 payload v2)
- M3 adds requested filter predicates to the same Qdrant filter:
  - `blockKind ∈ <requested block kinds>`
  - `pageNumber <= pageRange.to`
  - `endPage >= pageRange.from` (inclusive overlap)
- Caller filters can only narrow the server-resolved scope; they cannot replace
  the mandatory conditions. An empty workspace/paper/generation set fails
  closed rather than becoming an unfiltered search.
- The collection is checked for existence, vector size, and distance metric
  before search. Mismatch is a configuration degradation, not a reason to query
  another collection.
- Search request limit: 200; validated candidate depth: 100.
- Every hit is validated against canonical PostgreSQL:
  - payload is complete, typed and `schemaVersion = 2`;
  - payload Workspace equals the authorized Workspace;
  - payload `paperId` is in the authorized paper set (forged ownership is
    dropped before PostgreSQL);
  - generation is in the active set and matches fingerprint, dimensions,
    metric, normalization, collection, version, chunk set and representation
    type;
  - a canonical `Embedding` row exists for the point id, is `UPSERTED`, and
    matches the generation, document, extraction run, chunk, chunk set,
    version, collection, dimensions, metric, normalization, and representation
    type;
  - the chunk is current: current `DocumentVersion`, READY version/chunk set,
    active chunk-set/run pointers, `ExtractionRun.status = SUCCEEDED`;
  - the payload `paperId`, `extractionRunId`, `chunkSetId`,
    `documentVersionId`, `chunkerVersion`, `blockKind`, `pageNumber` and
    `endPage` exactly match the canonical chunk.
- `SUPERSEDED`, `FAILED`, `PENDING`, `EMBEDDING`, `SYNC_PENDING`, and `SYNCING`
  generations are ineligible.
- Qdrant payload text is never returned as content or provenance. Returned text
  comes from `DocumentChunk`.
- Cross-Workspace hits are dropped and logged as an isolation anomaly.

### 5.4 Fusion and ordering

- Independent lexical and dense lists; dense never reranks lexical.
- Union by canonical `DocumentChunk.id`.
- RRF: `Σ 1 / (60 + rank_i)`, 0-based internal ranks.
- A chunk in both lists contributes both terms and is marked `both`.
- Raw lexical/dense scores are never added, normalized, or compared.
- Ordering: RRF desc, `paperId` asc, `pageNumber` asc, `ord` asc, `chunkId` asc.
- Per-paper cap 5 after ordering for workspace/project scopes, then global limit
  1–50 (default 10). Paper scope has no artificial 5-chunk cap; it honors the
  requested limit.
- M4: the ordering is a cursor-stable keyset. String tie-breaks use code-point
  comparison, not locale-dependent comparison. The per-paper cap is applied to
  the full fused list before the cursor, so page boundaries are stable.
- Duplicate dense chunk ids collapse to the best occurrence.
- `mode` reflects channel completion: `hybrid` when both channels complete,
  `lexical` when only lexical completes, `dense` when only dense completes.

### 5.5 API request

`POST /api/w/[workspaceId]/retrieval/v2`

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

- Strict object; unknown fields rejected.
- `scope` in `paper | project | workspace`.
- `scopeId` required for paper/project, forbidden for workspace, max 200.
- `query` trimmed, 1–2,000 characters.
- `limit` integer 1–50; default 10.
- M4: optional `cursor` string ≤ 2,048 characters. It is an opaque signed keyset
  position returned by the previous page; it is bound to the Workspace, viewer,
  scope, query and filters. A malformed, tampered or differently bound cursor is
  `400 INVALID_CURSOR`.
- `paperIds` max 25 entries; trimmed, deduplicated, sorted; duplicates count
  toward the request bound.
- `pageRange` positive integers, `from <= to`, inclusive overlap.
- `blockKinds` subset of the canonical `BlockKind` enum.
- Scope and filter enums are re-validated in the service layer.
- No caller-supplied role, owner, access scope, Workspace, version, generation,
  or task selector is accepted.

### 5.6 Response DTO

```json
{
  "schemaVersion": 1,
  "workspaceId": "ws_...",
  "scope": { "kind": "workspace", "id": null },
  "query": "graph retrieval",
  "retrieval": {
    "mode": "hybrid",
    "degraded": [{ "code": "dense-partial", "retriever": "dense" }],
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

Field rules:

- `authorizedPapers` is the post-caller-filter authorized count;
  `coverage.scope.complete` describes the unfiltered authorized listing.
- `coverage.dense.status`: `full` (all eligible documents covered), `partial`
  (some), `none` (none), `empty` (no eligible documents).
- `dense-partial` is emitted for `partial`.
- `dense-not-ready` is emitted when an active contract exists but no compatible
  READY generation is available; it can coexist with
  `coverage.dense.status = "empty"` or `"none"`.
- Public ranks are 1-based; null when the channel did not return the chunk.
- Text is capped at 8,000 characters with `textTruncated`.
- No Qdrant point id, embedding id, generation id, collection name, provider
  metadata, storage URL, vector, or raw payload is returned.
- Responses use `Cache-Control: private, no-store, max-age=0` and
  `Pragma: no-cache`, including errors.

#### M4 additions (additive)

- `schemaVersion` is `2`.
- `pagination: { limit, hasMore, nextCursor, window: { lexicalDepth,
  denseDepth, truncated } }` is returned. `nextCursor` is null on the last page.
  `window.truncated = true` means a channel was saturated at its configured
  depth; completeness is not claimed.
- `items[].citation` is a typed canonical citation (paper/document/version,
  extraction run and chunker, page range, page geometry, geometry status,
  section path). See `docs/architecture/M4-SCALE-PAGINATION-CITATIONS-CONTRACT.md`.
- `items[].bbox` is the validated `{ x, y, w, h }` PDF-point rectangle or null.
  Invalid stored geometry is reported as `citation.geometry.status = "invalid"`,
  never coerced.
- Existing flat item fields remain for backward compatibility.

### 5.7 Coverage and degradation codes

Emitted codes:

- `dense-unavailable`
- `dense-timeout`
- `dense-collection-missing`
- `dense-incompatible`
- `dense-config-error`
- `dense-not-ready`
- `dense-partial`
- `dense-stale-hits-dropped`
- `embedding-failed`
- `embeddings-not-configured`
- `lexical-unavailable`
- `scope-truncated`
- `pagination-window-truncated` (M4: a channel was saturated at its depth and the
  fused list was exhausted; more matches may exist beyond the window)

`deadline-exceeded` exists in the TypeScript union but is **not emitted** by the
current implementation. Deadline expiry is `504 RETRIEVAL_TIMEOUT`. The code is
reserved; clients must tolerate unknown codes.

### 5.8 Deadline and cancellation guarantees

The deadline is a **request-scoped orchestration deadline**, not a universal
hard-cancellation guarantee.

| Stage | Budget | Real cancellation |
|---|---|---|
| Overall | 8,000 ms | Signal + final elapsed-time checks |
| Lexical | 3,000 ms | PostgreSQL `statement_timeout` + Prisma transaction timeout + stage race |
| Dense | 3,000 ms | Qdrant `AbortSignal`/timeout + provider HTTP timeout + stage race |
| Eligibility | remaining overall budget | PostgreSQL `statement_timeout` + transaction timeout + race |
| Canonical validation | remaining overall budget | PostgreSQL `statement_timeout` + transaction timeout + race |
| Final revalidation | remaining overall budget | PostgreSQL `statement_timeout` + transaction timeout + race |

Guarantees:

- No stage is awaited beyond the overall budget; channel-budget expiry degrades
  only that channel.
- PostgreSQL statements in eligibility, lexical, canonical validation, and
  revalidation are server-cancelled by `statement_timeout` and the transaction
  timeout.
- Qdrant requests are aborted by the deadline signal and their own timeout.
- Query embedding requests are aborted by the provider HTTP timeout bounded by
  the dense budget.
- Late rejections from abandoned stages are handled; they do not become
  unhandled rejections.
- A `504 RETRIEVAL_TIMEOUT` is returned when the overall deadline expires; a
  `503 RETRIEVAL_UNAVAILABLE` is returned when both channels fail before the
  overall deadline.

Limitations:

- `validateDenseHits` and the embedding-config reads now run inside bounded
  PostgreSQL transactions (M1). A dependency that ignores its timeout can still
  finish in the background, but the request never returns its result.
- The dense channel budget and the underlying transport timeout are computed at
  slightly different instants; cancellation is approximately aligned.
- `loadCanonicalChunks` can run two sequential bounded transactions; each has
  its own budget, so aggregate SQL time can exceed the remaining overall budget
  even though the orchestration refuses to wait.
- DTO construction, logging, and route serialization after the final
  `deadline.check("materialization")` are not independently bounded.
- Injected dependencies that ignore their timeout cannot be forcibly stopped.

The phrase “hard deadline” must not be used without these qualifications.

### 5.9 Security contract

1. PostgreSQL is canonical; Qdrant is a derived index and never authorizes.
2. Every query includes the server-derived Workspace predicate.
3. Every Qdrant search includes the mandatory Workspace/generation/fingerprint
   filter by construction.
4. Every dense hit is validated against canonical PostgreSQL.
5. Final revalidation re-reads membership, Workspace state, Library resource
   scope/state/ownership, and list-scope `WorkspacePaper` visibility.
6. PRIVATE is owner-only; OWNER/ADMIN cannot override.
7. `TASK_PARTICIPANTS` fails closed.
8. Archived Workspace remains readable; archived list resources are excluded;
   direct archived paper reads remain allowed.
9. Caller filters narrow only; mandatory predicates are server-built.
10. Foreign/missing/unauthorized direct scopes return uniform 404.
11. No cross-Workspace metadata, Qdrant payloads, or internal ids are returned.
12. Responses are `private, no-store`; no server-side cache in V1.
13. No query text, chunk text, vectors, credentials, provider bodies, or storage
    URLs are logged.

Remaining TOCTOU windows (documented, not security bypasses):

- Between canonical validation and final revalidation, a version/chunk could
  change; the returned chunk is from the earlier canonical snapshot.
- Between final revalidation and response serialization, a membership/resource
  change is not observed until the next request.
- Project-scope revalidation re-checks Workspace visibility but not
  `WorkspacePaper.projectId`; a paper moved out of the project mid-request could
  still be returned (it remains Workspace-authorized).
- There is no snapshot transaction spanning eligibility, canonical validation,
  revalidation, and response.

### 5.10 Failure taxonomy

| Condition | Behavior |
|---|---|
| Embedding not configured | `200` lexical-only, `embeddings-not-configured` |
| Invalid Workspace embedding config | `200` lexical-only, `dense-config-error` |
| Query embedding failure | `200` lexical-only, `embedding-failed` |
| No READY generation with an active contract | `200`, `dense-not-ready`; coverage `none`/`empty` |
| Partial generation coverage | `200`, `dense-partial` (in addition to any channel degradation); coverage `partial` |
| Qdrant configuration error | `200` lexical-only, `dense-config-error` |
| Qdrant not configured/unavailable | `200` lexical-only, `dense-unavailable` |
| Qdrant timeout | `200` lexical-only, `dense-timeout` |
| Qdrant 401/403/invalid request | `200` lexical-only, `dense-config-error` |
| Qdrant collection missing | `200` lexical-only, `dense-collection-missing` |
| Dimension/distance mismatch | `200` lexical-only, `dense-incompatible` |
| Malformed Qdrant response | `200` lexical-only, `dense-unavailable` |
| Stale/invalid dense hits | Drop hits; lexical remains; `dense-stale-hits-dropped` |
| Lexical failure, dense healthy | Dense-only `200` if canonical validation succeeds; `lexical-unavailable` |
| Both channels fail before overall deadline | `503 RETRIEVAL_UNAVAILABLE` |
| Overall deadline exceeded | `504 RETRIEVAL_TIMEOUT`; no success materialized after the check |
| Scope ceiling reached | `200`, `scope-truncated`, `coverage.scope.complete = false` |
| Empty/oversized query | `400 INVALID_QUERY` / `QUERY_TOO_LONG` |
| Invalid scope/filter/limit | `400` with the stable code |
| Unauthorized Workspace | `404 WORKSPACE_NOT_FOUND` |
| Missing/foreign/PRIVATE paper | `404 PAPER_NOT_FOUND` |
| Missing/foreign project | `404 PROJECT_NOT_FOUND` |
| Both channels complete with no candidates | Valid empty `200` |

### 5.10.1 M4 pagination and citation contract

- Cursor: opaque `base64url(envelope).HMAC-SHA256` keyset position in the final
  fused ordering. It is bound to Workspace, viewer, scope, query and filters.
  Invalid/tampered/cross-scope cursors are `400 INVALID_CURSOR` before any
  database or Qdrant work.
- The cursor is stateless. It has no time-based expiry and provides no snapshot
  consistency. Data changes between pages may skip or repeat items.
- Pagination is applied after RRF fusion and after the per-paper cap, never
  independently inside the lexical and dense lists.
- `pagination.window.truncated` and `pagination-window-truncated` report a
  saturated candidate window instead of silently claiming completeness.
- Citations are built only from canonically revalidated rows. Qdrant payloads
  never supply citation metadata. Missing geometry is `status = "missing"`;
  malformed geometry is `status = "invalid"` with `bbox = null`.
- Geometry is PDF points with a top-left origin on the unrotated page, using the
  canonical `{ x, y, w, h }` shape.
- `schemaVersion` is `2`; the change is additive and existing flat item fields
  remain.
- Full contract: `docs/architecture/M4-SCALE-PAGINATION-CITATIONS-CONTRACT.md`.

### 5.11 Observability

- Events: `RETRIEVAL_REQUEST_STARTED`, `RETRIEVAL_REQUEST_COMPLETED`,
  `RETRIEVAL_REQUEST_DEGRADED`, `RETRIEVAL_REQUEST_FAILED`,
  `AUTHZ_WORKSPACE_ISOLATION_VIOLATION`.
- Metadata: Workspace id, scope kind, mode, degradation codes, authorized/eligible/
  generation counts, candidate/validated/stale/invalid counts, latency, active
  fingerprint, RRF k, query length.
- Never logged: query text, chunk text, vectors, credentials, provider bodies,
  storage URLs, raw Qdrant payloads, cross-Workspace identifiers.

### 5.12 Non-goals

No citation schema/resolver (T3-8), conversation schema (T4-4), RAG/LLM answer
generation, agents, learned reranking, new extraction/OCR/Docling changes, graph
redesign, UI redesign, new queue/scheduler/worker, physical per-Workspace Qdrant
collections, cross-Workspace search, historical retrieval, task-scoped retrieval,
backfill of PRIVATE/archived/digest-only papers, or production infrastructure
installation. No migration, schema, extension, Docker, or package change is part
of T3-7 V1.

---

## 6. Reconciliation ledger

This table resolves contradictions among the earlier proposal, the remediation
implementation, and the independent re-audit. The resolution column is
authoritative.

| # | Conflict | Resolution |
|---|---|---|
| R1 | Readiness audit uses `D-T37-10/11/13`; proposal uses `D-T37C-*` | This contract uses `D-T37C-*` as the T3-7 decision set and maps `D-T37-10 → D-T37C-02`, `D-T37-11 → D-T37C-01`, `D-T37-13 → D-T37C-03`. `D-31` remains the register id. |
| R2 | Proposal says partial dense coverage emits `dense-not-ready` | Actual and authoritative: `dense-partial` for partial; `dense-not-ready` only when no compatible READY generation exists. `coverage.dense.status` is authoritative. |
| R3 | Proposal DTO lacks `coverage`, `staleDenseHitsDropped`, `invalidCandidatesDropped` | Authoritative DTO includes them. `schemaVersion` stays 1; the additions are additive and clients tolerate unknown fields/codes. |
| R4 | Proposal code list includes `deadline-exceeded` but omits `dense-partial`/`scope-truncated` | Authoritative emitted list is §5.7. `deadline-exceeded` is reserved/unused; deadline expiry is `504 RETRIEVAL_TIMEOUT`. |
| R5 | Proposal promises cancellation beyond the deadline and a 1 s materialization budget | The 1 s materialization budget is not implemented. M1 adds statement bounds to `validateDenseHits` and the embedding-config reads, and re-checks the deadline after DTO construction. §5.8 remains authoritative. |
| R6 | Proposal has no paper ceiling; remediation added 1,000 | The 1,000-paper keyset bound is an `ENGINEERING_FINALIZED` implementation; the product value/semantics are `PROPOSED` (D-T37C-17). |
| R7 | Proposal says dense `pageRange` can use payload `pageNumber`; audit says payload lacks page/block indexes | M3 implements payload v2 with `paperId`, `blockKind`, `pageNumber`, `endPage`, `chunkerVersion` and `extractionRunId`. Qdrant filters now include the server-resolved paper set, block kinds and inclusive page range before similarity. Canonical validation still re-applies the filters and checks exact payload-to-chunk metadata. |
| R8 | Proposal marks rate limiting `DEFERRED`; re-audit treats F-06 as an open decision | Authoritative status is `PROPOSED` and **not implemented**. It is an explicit acceptance condition, not a silent deferral. |
| R9 | Proposal recommends D-31 Option A; implementation behaves canonical-only | M1 implements Option A: D-31 is `APPROVED`; the legacy route is removed and v2 is the only HTTP retrieval route. |
| R10 | Implementation report says “no success response after the deadline” | M1 adds a post-DTO deadline check; a response is not returned after expiry. Logging/serialization are synchronous and not independently budgeted. |
| R11 | Re-audit found the inactive-chunk-set and failed-run DB tests use a composite fixture | Code checks both conditions; the tests do not isolate them. This is a P3 test-hardening item, not a contract change. |
| R12 | D-38 says superseded generations are retained for rollback; code never reactivates | Rollback is `DEFERRED`; T3-7 treats `SUPERSEDED` as ineligible. D-38 rollback wording is not a T3-7 capability. |
| R13 | Legacy route is used by Playwright tests | M1 moves project-filing retrieval assertions to v2 and removes the legacy route. No internal route caller remains. |
| R14 | Proposal says “symmetric client” while the production model is unknown | The symmetric assumption is an engineering rule for the current adapter, not a model approval. Model-specific asymmetry is `BLOCKED` in D-T37C-04. |
| R15 | Readiness audit says Level 1 is sufficient; re-audit says Level 2 is still missing | Level 1 code/contract is verified; Level 2 dense verification remains `BLOCKED`. Both statements are true at different levels. |
| R16 | Proposal lists a 2 s auth budget and 1 s materialization budget | The implementation has an 8 s overall budget, 3 s lexical, 3 s dense, and no separate auth/materialization budgets. §5.8 is authoritative. |
| R17 | Proposal says `paperIds` is “max 25 unique IDs; duplicates removed” | The request bound is 25 entries; normalization trims/deduplicates/sorts, but duplicates count toward the bound. §5.5 is authoritative. |
| R18 | Proposal says overall deadline expiry with safe lexical results returns `200` degraded partial | Actual: channel-budget expiry (3 s) returns `200` degraded partial; overall deadline expiry (8 s) returns `504 RETRIEVAL_TIMEOUT`. §5.8/§5.10 are authoritative. |

---

## 7. Acceptance gates and current status

### 7.1 Gate table

| Gate | Required evidence | Status |
|---|---|---|
| Technical contract accepted | This document accepted as the working contract | Pending user acknowledgment |
| Level 1 code/contract | Unit, route, mocked transport, disposable-PostgreSQL, security tests | **PASS** (implementation record + independent re-audit) |
| Product decisions | V1 filters/DTO, pagination, rate limiting, thresholds | **PENDING** (D-31/paper-scope cap resolved by M1; lexical contract resolved by M2) |
| Production model packet | Provider/model/revision/dimensions/metric/normalization/input policy | **BLOCKED** |
| Level 2 dense | Live Qdrant + real embedding endpoint; collection/search/stale/race tests | **BLOCKED** |
| Level 3 operational | Production deployment/model/performance/monitoring/recovery | **BLOCKED** |
| Final acceptance | All above + explicit user sign-off | **NOT READY** |

### 7.2 What may proceed now

- M1 retrieval-contract and Document Intelligence scope work (implemented).
- Level 2 test planning and infrastructure provisioning (outside this mission).
- Product review of the remaining `PROPOSED` decisions in §4.
- Test-hardening for the remaining P3 items in §8 (separate mission).

### 7.3 What may not be claimed

- Final T3-7 acceptance.
- Live Qdrant or real-model verification.
- Production readiness.
- Product approval of the production model, the DTO/filters, pagination, or
  rate limiting. D-31 and the paper-scope cap are resolved by M1; the lexical
  contract is implemented by M2.
- That `SUPERSEDED` rollback exists.
- That the deadline is a universal hard-cancellation guarantee.

---

## 8. Remaining findings and risks

### 8.1 Security

- **P0:** none.
- **P1:** none found in the code path. The P1-level items are product decisions
  and Level 2 evidence, not a tenant-isolation defect.
- **P2:** F-06 rate limiting; Qdrant version/API; Level 2/3 evidence.
- **P3:** test-isolation for inactive chunk set/failed run; deadline wording.
  M1 resolved project-scope revalidation drift and the `validateDenseHits` /
  embedding-config statement-timeout gap.

### 8.2 Known limitations to publish

- Lexical retrieval uses `m2-v1` normalization: Latin folding, Persian/Arabic
  variant handling and CJK bigrams. It does not provide stemming, lemmatization
  or linguistic word segmentation; pre-M2 chunks keep the legacy text fallback
  until re-chunked.
- Canonical coverage excludes unbackfilled, PRIVATE, archived, and digest-only
  papers. M1 removes the legacy route; coverage completion remains a separate
  milestone, not a compatibility bridge.
- Dense quality is unmeasured without a production model and Level 2.
- No rate limiter; no cache; no learned reranker; no historical retrieval.
- Superseded rollback is not implemented.
- Qdrant `/points/search` compatibility is unverified; `/points/query` is not
  implemented.

---

## 9. Final verdict

**Contract verdict:** `ENGINEERING CONTRACT FINALIZED — M1 IMPLEMENTED; PRODUCT DECISIONS PENDING`.

- The T3-7 V1 technical and security contract is frozen for implementation and
  Level 2 verification. M1 implements the scope-aware paper cap, project
  revalidation, bounded dense/config reads, legacy-route removal, and the
  direct-text-only Document Intelligence V1 scope. M2 implements `m2-v1`
  multilingual lexical normalization.
- The remaining product contract is **not** approved. The production
  model/query-input packet, V1 filter/DTO acceptance, pagination, rate limiting,
  evaluation thresholds, and the Qdrant version remain `PROPOSED` or `BLOCKED`.
- T3-7 remains `CONDITIONAL PASS` overall. This document does not promote it to
  PASS and does not authorize commit, push, merge, publication, or final
  acceptance.

The next controlled steps are: user decisions on §4, Level 2 infrastructure and
verification, and a final independent acceptance audit against this contract.

---

## Appendix A — Approval checklist

| # | Decision | Status | Owner | Approved? |
|---|---|---|---|---|
| 1 | D-31 Option A vs B | `APPROVED` (M1) | Product Owner | ☑ |
| 2 | Multilingual lexical contract (`m2-v1`) | `APPROVED` (M2) | Product + engineering | ☑ |
| 3 | Production embedding model packet | `BLOCKED` | Product + ops | ☐ |
| 4 | Query/document input asymmetry | `BLOCKED` | Product + engineering | ☐ |
| 5 | V1 filters and DTO | `PROPOSED` | Product + engineering | ☐ |
| 6 | 1,000-paper ceiling | `PROPOSED` | Product + engineering | ☐ |
| 7 | Rate limiting policy | `PROPOSED` | Product + ops | ☐ |
| 8 | Qdrant version/API | `BLOCKED` | Ops + engineering | ☐ |
| 9 | Evaluation thresholds | `PROPOSED` | Product + engineering | ☐ |
| 10 | Level 2 infrastructure | `BLOCKED` | Ops + engineering | ☐ |
| 11 | Level 3 operational readiness | `BLOCKED` | Ops + product | ☐ |

## Appendix B — Source documents

- `docs/architecture/T3-7-READINESS-AUDIT.md`
- `docs/architecture/T3-7-PRODUCT-AND-TECHNICAL-CONTRACT-PROPOSAL.md`
- `docs/architecture/T3-7-CANONICAL-HYBRID-RETRIEVAL-IMPLEMENTATION.md`
- `docs/architecture/ARCHITECTURAL_DECISIONS.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/D-38-QDRANT-EMBEDDING-ARCHITECTURE-DECISION-PROPOSAL.md`
- `docs/architecture/D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md`
- `docs/architecture/SECURITY_DESIGN.md`
- The independent read-only T3-7 remediation re-audit at the same baseline.

---

**End of contract.**
