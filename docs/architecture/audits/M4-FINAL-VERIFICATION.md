# M4 Final Verification — Scale-Safe Retrieval, Cursor Pagination & Typed Citations

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4` (isolated worktree)
**Feature branch:** `feat/m4-scale-safe-retrieval`
**Integration branch:** `main`
**Baseline:** `770f66c` (M1 + M2 + M3 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

> Implementation correctness, security, integration and operational readiness are
> reported separately. A successful local BGE-M3 evaluation is not a production
> embedding-model approval.

---

## 1. Verdict

### Implementation correctness: PASS

- Scope resolution is bounded by the 1,000-paper ceiling and batched at 250 ids
  per `IN` statement.
- The lexical SQL now filters by the authorized `paperId` set instead of a
  `chunkSetId` list; it still re-asserts current version, active chunk set,
  active run and `SUCCEEDED` run state.
- Cursor pagination is a signed keyset position in the final fused ordering.
- Cursor binding covers Workspace, viewer, scope, query and filters.
- Every page is revalidated through the full eligibility, canonical and final
  authorization pipeline.
- Typed citation DTOs are built only from canonically validated rows.
- Missing and malformed geometry are represented explicitly, never fabricated.

### Security verification: PASS

- Cross-Workspace, forged-paper, PRIVATE, TASK_PARTICIPANTS, archived, stale,
  deleted and non-current candidates remain rejected.
- A cursor cannot be reused across users, scopes, queries or filters.
- A tampered or malformed cursor fails with `400 INVALID_CURSOR` before any
  database or Qdrant work.
- Qdrant payloads never supply authorization or citation metadata.
- Missing/empty workspace, paper or generation sets fail closed.

### Integration verification: PASS (disposable real Qdrant 1.16.3)

- Isolated PostgreSQL database `t3_7_m4_test`, migrated for this mission.
- Disposable Qdrant `1.16.3` on `127.0.0.1:16334` with a disposable API key.
- Real Qdrant client integration: 6 passed.
- PostgreSQL retrieval suite with real Qdrant: 38 passed, including the combined
  canonically validated dense search.
- Embedding lifecycle suite: 11 passed.
- Local BGE-M3 + real Qdrant HTTP smoke test: 33 points, 1,024 dimensions,
  Cosine, topicHit@5 = 1.0 over 15 multilingual queries.
- The Qdrant `1.20.3` binary was downloaded but requires GLIBC 2.38/2.43; this
  host has GLIBC 2.35. Qdrant `1.16.3` is API-compatible for the surface used.
- No user collection was recreated or modified.

### Retrieval quality evidence: PASS (local fixture, limited scope)

- Local `BAAI/bge-m3` model, 1,024 dimensions, L2-normalized cosine.
- Dense: Recall@3 0.680, Precision@3 0.867, MRR 1.000, nDCG@3 1.000;
  Recall@5 1.000, Precision@5 0.840, nDCG@5 1.000.
- Lexical baseline: Recall@3 0.440, Precision@3 0.467, MRR 1.000,
  nDCG@3 0.694; Recall@5 0.440, Precision@5 0.280, nDCG@5 0.557.
- Hybrid RRF: Recall@3 0.667, Precision@3 0.844, MRR 1.000, nDCG@3 0.984;
  Recall@5 0.960, Precision@5 0.800, nDCG@5 0.970.
- This is a 33-chunk / 15-query fixture with topic-level relevance. It is not a
  production benchmark and not a quality guarantee.

### Embedding model decision: `BLOCKED`

No production provider/model/revision/dimension/metric packet with
Persian/Arabic/CJK quality, latency, memory, licensing and cost evidence was
approved. The local BGE-M3 model is evaluation evidence only.

**Final M4 verdict: `PASS WITH DOCUMENTED LIMITATIONS`.**
**Production embedding model verdict: `BLOCKED`.**

---

## 2. M4 implementation summary

### 2.1 Scale-safe scope

- `apps/web/lib/retrieval-v2/scope.ts`:
  - `IN` predicates are batched at 250 ids;
  - the paper ceiling remains 1,000 and is observable through
    `scopeComplete` / `scope-truncated`;
  - no second authorization subsystem was introduced.
- `apps/web/lib/retrieval-v2/lexical.ts`:
  - lexical SQL filters on the server-resolved authorized paper set;
  - currentness predicates are unchanged.
- `apps/web/lib/retrieval-v2/dense.ts`:
  - a Qdrant filter larger than the 1,000-value ceiling fails closed with
    `invalid-request`.

### 2.2 Cursor pagination

- `apps/web/lib/retrieval-v2/cursor.ts`: signed cursor envelope and binding
  fingerprint.
- `apps/web/lib/retrieval-v2/fusion.ts`: code-point ordering, keyset
  comparison, per-paper cap before the cursor.
- `apps/web/lib/retrieval-v2/service.ts`: cursor decode before database work,
  `limit + 1` fetch, `pagination` DTO, window truncation.
- `apps/web/app/api/w/[workspaceId]/retrieval/v2/route.ts`: `cursor` field and
  `INVALID_CURSOR` mapping.

### 2.3 Typed citations

- `apps/web/lib/retrieval-v2/citation.ts`: pure builder and geometry
  validation.
- `apps/web/lib/retrieval-v2/canonical.ts`: canonical chunk now carries
  document SHA-256/page count, extraction engine/version, chunker version and
  the `ExtractedPage` geometry.
- `apps/web/lib/retrieval-v2/types.ts`: typed citation, bbox and page types.

### 2.4 Response schema

`RETRIEVAL_V2_SCHEMA_VERSION = 2`. The change is additive: `pagination` and
`items[].citation` are new; existing flat item fields remain.

---

## 3. Scope scalability results

| Bound | Value | Observable |
|---|---|---|
| Workspace/Project scope page size | 100 | keyset pagination |
| Authorized paper ceiling | 1,000 | `coverage.scope.complete=false`, `scope-truncated` |
| Eligibility `IN` batch | 250 | internal |
| Lexical paper predicate | ≤ 1,000 | fail-closed over limit |
| Dense filter values | ≤ 1,000 | `invalid-request` over limit |
| Lexical candidate depth | 100 | `pagination.window.lexicalDepth` |
| Dense search / validated depth | 200 / 100 | `pagination.window.denseDepth` |

Tests:

- a 30+ paper workspace resolves the oldest paper beyond the previous 25-paper
  window;
- a capped listing returns `complete=false` with exactly the ceiling count;
- the dense filter rejects 1,001 values and accepts 1,000;
- project and paper scopes do not broaden access.

---

## 4. Cursor pagination contract

Envelope:

```text
base64url(JSON({ v: 1, b: <binding sha256>, k: { s, p, pg, o, c } })) + "." + HMAC-SHA256
```

Binding: Workspace, viewer, scope kind/id, trimmed query, canonicalized filters.
Ordering: `RRF score desc, paperId asc, pageNumber asc, ord asc, chunkId asc`.

| Case | Behavior |
|---|---|
| Next page exists | `hasMore=true`, `nextCursor` |
| Last page | `hasMore=false`, `nextCursor=null` |
| Cursor at end | `200`, empty `items` |
| Invalid/tampered/cross-scope | `400 INVALID_CURSOR` before DB/Qdrant |
| Channel saturated at depth | `pagination-window-truncated` |
| Repeated cursor, stable data | Same page |
| Data changed between pages | May skip/repeat; no snapshot consistency claimed |

No time-based expiry. Invalidated by binding change, `AUTH_SECRET` rotation or
cursor version change.

---

## 5. Citation DTO contract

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
  section: { path: string | null; headingLevel: number | null };
};
```

- Geometry is PDF points, top-left origin, unrotated page.
- Missing geometry is `missing`; malformed/non-positive geometry is `invalid`.
- Rotation is represented only for `0/90/180/270`; other values are null.
- `pagesComplete` is true only when the full page range is known.
- `headingLevel` is null because `DocumentChunk` does not store it.
- No citation field comes from Qdrant.

---

## 6. Local embedding inventory

| Candidate | Path | Revision | Dimensions | Max sequence | Pooling | Usable |
|---|---|---|---|---|---|---|
| `BAAI/bge-m3` | `/home/mehd/models/bge-m3` | `5617a9f61b028005a4858fdac845db406aefb181` | 1,024 | 8,192 | CLS + L2 | yes (CPU) |
| `all-MiniLM-L6-v2` | HF cache | `c9745ed1d9f207416be6d2e6f8de32d1f16199bf` | 384 | 256 | mean | English-only |
| HF `models--BAAI--bge-m3` | HF cache | ref only | — | — | — | empty snapshot |
| Ollama models | Ollama | local | 4,096 / 2,560 | — | — | completion/vision, no embedding capability advertised |

Runtime: existing local `sentence-transformers` + `torch` virtual environment.
No model or package was downloaded for M4.

Smoke test:

```text
dimensions 1024
norms [1.0, 1.0, 1.0, 1.0]
cos(en,fa) 0.7191
```

---

## 7. Qdrant installation and version status

- No persistent `qdrant` binary on `PATH`.
- No Docker/Podman runtime.
- No Qdrant HTTP service was listening at inventory time.
- No existing user collection was found or touched.
- A disposable Qdrant `1.20.3` binary was downloaded, but it requires GLIBC
  2.38/2.43 and this host has GLIBC 2.35 (Pop!_OS 22.04).
- A disposable Qdrant `1.16.3` binary runs on this host and was used for the
  M4 integration tests:
  - endpoint `http://127.0.0.1:16334`;
  - disposable API key;
  - storage under `/tmp/opencode/m4-qdrant-116-storage`;
  - only uniquely named test collections were created and removed.
- The API surface used by the application (collection create/inspect, payload
  indexes, upsert, delete, scroll, count, `/points/search`) is unchanged between
  1.16.3 and the M3-tested 1.20.3.
- The disposable Qdrant instance and storage are removed after verification; no
  user data is retained.

---

## 8. Local dense/hybrid evaluation

Fixture: 33 chunks, 15 queries, 9 topics, English/Persian/Arabic/CJK/mixed.
Relevance: all chunks of the queried topic are relevant (topic-level binary).
Lexical method: BM25 over M2-style normalization (evaluation baseline, not the
production PostgreSQL FTS channel).

| Method | Recall@3 | Precision@3 | MRR | nDCG@3 | Recall@5 | Precision@5 | nDCG@5 |
|---|---|---|---|---|---|---|---|
| Dense | 0.680 | 0.867 | 1.000 | 1.000 | 1.000 | 0.840 | 1.000 |
| Lexical baseline | 0.440 | 0.467 | 1.000 | 0.694 | 0.440 | 0.280 | 0.557 |
| Hybrid RRF | 0.667 | 0.844 | 1.000 | 0.984 | 0.960 | 0.800 | 0.970 |

Cross-language subset (6 queries):

| Method | Recall@3 | Precision@3 | nDCG@3 | Recall@5 | Precision@5 | nDCG@5 |
|---|---|---|---|---|---|---|
| Dense | 0.600 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| Lexical baseline | 0.267 | 0.444 | 0.568 | 0.267 | 0.267 | 0.410 |
| Hybrid RRF | 0.567 | 0.944 | 0.961 | 0.900 | 0.900 | 0.926 |

These are fixture-level results. They demonstrate that the local model,
dimension, normalization and multilingual behavior are real. They are not a
production relevance guarantee. MRR is 1.000 because the first result is always
relevant on this small, well-separated fixture.

Real Qdrant HTTP smoke test with the same BGE-M3 vectors:

```text
engine      qdrant 1.16.3 (HTTP, disposable collection)
dimensions  1024
distance    Cosine
points      33
queries     15
topicHit@5  1.0
```

The smoke test verifies embedding generation, vector dimension, Cosine metric,
point upsert and dense search through a real Qdrant HTTP endpoint. It does not
replace the PostgreSQL canonical-validation suite or a production benchmark.

---

## 9. Performance measurements

Environment: local disposable PostgreSQL `t3_7_m4_test`, 39 authorized papers,
39 eligible documents, no dense generation (lexical-only). Seven runs, first
warm-up excluded.

```text
eligibility: min 11.01 ms, median 13.92 ms, max 14.32 ms
retrieval:   min 32.86 ms, median 45.25 ms, max 46.39 ms
pagination:  min 33.87 ms, median 42.54 ms, max 65.84 ms per page
             (6 pages, 30 items)
```

Limitations:

- No dense channel active; dense latency is not measured here.
- Small dataset. The 1,000-paper ceiling and 250-id batching are structural
  bounds, not a production latency SLO.
- No production latency claim is made.

---

## 10. Security verification

- Cursor binding rejects reuse across Workspace, viewer, scope, query and
  filters.
- Tampered/malformed cursors fail before database or Qdrant work.
- Every page re-runs eligibility, canonical validation and final authorization
  revalidation. A cursor held by a user still returns nothing after the
  underlying paper becomes PRIVATE to another owner.
- PRIVATE is owner-only; TASK_PARTICIPANTS fails closed; archived behavior is
  unchanged.
- Forged Qdrant payload metadata cannot bypass canonical validation.
- Missing workspace/paper/generation identity fails closed.
- Citation metadata comes only from canonical PostgreSQL rows.
- No query text, chunk text, vectors, credentials or storage URLs are logged.

---

## 11. Test results

| Check | Result |
|---|---|
| Retrieval V2 unit suite | **93 passed** (8 files) |
| Retrieval V2 route tests | **8 passed** |
| PostgreSQL retrieval suite (real Qdrant) | **38 passed** |
| Real Qdrant client integration | **6 passed** |
| Embedding lifecycle suite | **11 passed** |
| Full web suite (disposable PG + real Qdrant 1.16.3) | **1422 passed / 357 skipped**, 167 files passed / 34 skipped |
| Core suite | **195 passed** |
| DB unit/migration suite | **110 passed / 205 skipped** |
| Storage suite | **2 passed** |
| `pnpm -r lint` | **PASS** (4 workspace projects, `tsc --noEmit`) |
| `git diff --check` | **PASS** |

The full web suite was run with `T3_7_TEST_DATABASE_URL`,
`T3_5_TEST_DATABASE_URL`, `QDRANT_TEST_URL` and `QDRANT_TEST_API_KEY` pointing
at disposable resources. The DB suites and real-Qdrant integration ran in that
invocation.

---

## 12. Known limitations

1. No snapshot-consistent pagination. Data changes between pages may skip or
   repeat items.
2. The candidate window is fixed (lexical 100, dense validated 100). A
   saturated window is reported, but later matches beyond it are not reachable
   through the cursor.
3. The 1,000-paper scope ceiling remains an operational limit.
4. Real Qdrant integration was verified with disposable `1.16.3` (the `1.20.3`
   binary requires a newer GLIBC than this host). The API surface used is
   unchanged, but 1.20.3 was not re-run in M4.
5. The production embedding model is `BLOCKED`; the local BGE-M3 evaluation is
   fixture-level.
6. The lexical evaluation baseline is BM25 over M2-style normalization, not the
   production PostgreSQL FTS channel.
7. `section.headingLevel` is always null because the canonical chunk model does
   not store it.
8. Multi-page chunk geometry is represented honestly as incomplete; current
   T3-3 chunks are single-page.
9. No rate limiter, cache, learned reranker or historical-version retrieval.

---

## 13. Audit document paths

- `docs/architecture/audits/M4-EXECUTION-LOG.md`
- `docs/architecture/audits/M4-FINAL-VERIFICATION.md` (this file)
- `docs/architecture/M4-SCALE-PAGINATION-CITATIONS-CONTRACT.md`
- `docs/architecture/T3-7-PRODUCT-CONTRACT-FINAL.md` (M4 update)

---

## 14. Git delivery record

- Feature branch: `feat/m4-scale-safe-retrieval`
- Feature commit: `570f21edbb5254a37bccb8895a7c73ef2a011929`
  (`feat(retrieval): implement scale-safe pagination and citations`).
- Feature push verification: `git ls-remote origin
  refs/heads/feat/m4-scale-safe-retrieval` returned
  `570f21edbb5254a37bccb8895a7c73ef2a011929`.
- Integration branch before merge: `main` =
  `770f66cfcfaaa1e1455248e2b46068360129959a` (unchanged; feature branch was one
  commit ahead and zero behind).
- Merge strategy: `git merge --no-ff` (repository merge-commit convention).
- Merge commit: `4c1d8295bae1c3578d741f1f346002bae55dc511`
  (`Merge branch 'feat/m4-scale-safe-retrieval' into main`).
- Post-merge tree equality: feature tree and `main` tree are both
  `27185c893714c3546875e4637d5c1040b4cfa430`.
- Post-merge checks: `pnpm -r lint` passed; focused 81-test retrieval suite
  passed; `git diff --check` passed.
- Remote `main` verification: recorded in the delivery-record commit after the
  merge push.
- No force-push, reset, clean, stash or destructive restore was used.
- The original dirty working tree at `/home/mehd/Researcher_Lab/paper-viewer`
  remains on `feat/m2-multilingual-lexical` at `ff0436b` with its unrelated
  Docling/OCR work preserved.
