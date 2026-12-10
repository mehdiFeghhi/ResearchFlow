# M4 Execution Log — Scale-Safe Retrieval, Cursor Pagination & Typed Citations

**Status:** COMPLETE — PASS WITH DOCUMENTED LIMITATIONS
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4` (isolated worktree)
**Feature branch:** `feat/m4-scale-safe-retrieval`
**Integration branch:** `main`
**Baseline:** `770f66c` (M1 + M2 + M3 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

> This log is appended as the mission progresses. It records actual commands,
> measurements and decisions. It is not a substitute for
> `M4-FINAL-VERIFICATION.md`.

---

## 1. Initial Git state (Phase 0)

Commands:

```bash
git rev-parse HEAD
git branch --show-current
git status --porcelain=v1
git rev-parse origin/main
git worktree list
```

Observed:

```text
HEAD        = 770f66cfcfaaa1e1455248e2b46068360129959a
BRANCH      = feat/m4-scale-safe-retrieval
STATUS      = clean (no staged, unstaged or untracked files)
origin/main = 770f66cfcfaaa1e1455248e2b46068360129959a
```

Worktrees:

```text
/home/mehd/Researcher_Lab/paper-viewer     ff0436b [feat/m2-multilingual-lexical]
/home/mehd/Researcher_Lab/paper-viewer-m4  770f66c [feat/m4-scale-safe-retrieval]
```

The original working tree at `/home/mehd/Researcher_Lab/paper-viewer` remains on
`feat/m2-multilingual-lexical` at `ff0436b` with unrelated Docling/OCR,
benchmark, product-doc and `services/` work preserved. M4 is implemented only in
the isolated worktree, so no existing uncommitted work is touched.

Remote configuration:

```text
origin   https://github.com/mehdiFeghhi/ResearchFlow.git
upstream https://github.com/tshi92/paper-viewer.git
```

`origin/main` was fetched and confirmed at `770f66c` before branching.

---

## 2. Documents read (Phase 0)

- `docs/architecture/audits/M1-FINAL-VERIFICATION.md`
- `docs/architecture/audits/M2-FINAL-VERIFICATION.md`
- `docs/architecture/audits/M3-FINAL-VERIFICATION.md`
- `docs/architecture/M3-DENSE-RETRIEVAL-CONTRACT.md`
- `docs/architecture/T3-7-PRODUCT-CONTRACT-FINAL.md`

All referenced documents exist in the M4 worktree. M3 is recorded as
`PASS WITH DOCUMENTED LIMITATIONS` with the embedding model `BLOCKED`.

---

## 3. Architecture audit (Phase 1)

### 3.1 Current retrieval pipeline

`POST /api/w/[workspaceId]/retrieval/v2` →
`retrieveCanonicalV2` (`apps/web/lib/retrieval-v2/service.ts`):

1. validate request and filters;
2. resolve authenticated Workspace, scope and authorized papers (`scope.ts`);
3. resolve eligible current documents, chunk sets, extraction runs and active
   embedding generations;
4. run lexical PostgreSQL search (`lexical.ts`) and filter-aware Qdrant search
   (`dense.ts`) independently;
5. validate every candidate against canonical PostgreSQL (`canonical.ts`);
6. fuse by RRF (`fusion.ts`), apply a per-paper cap for list scopes, take
   `limit`;
7. materialize the flat result DTO.

### 3.2 Findings relevant to M4

| Finding | Evidence | Risk |
|---|---|---|
| No cursor/offset pagination on fused results | `RetrievalV2Result` has only `limit`; fusion slices to `limit` | Clients cannot page beyond the first page; a naive offset would be unstable |
| Fusion sorts with `localeCompare` | `fusion.ts` tie-break | Locale-dependent ordering is a poor cursor key |
| Flat result item, no typed citation object | `RetrievalV2ResultItem` | Citation metadata (page geometry, rotation, extraction identity) is incomplete or untyped |
| Scope resolution uses sequential `IN` queries | `scope.ts` `resolveEligibleDocuments` | Large authorized sets create several large parameter lists and round trips |
| Lexical SQL filters by `chunkSetId IN (...)` | `lexical.ts` | Parameter list grows with eligible documents; paper scope is the natural bound |
| Dense filter sends paper and generation arrays | `dense.ts` `buildDenseFilter` | Bounded by the 1,000-paper scope ceiling, but the bound is implicit |
| Candidate depths are fixed | `types.ts` | Pagination must signal candidate-window exhaustion instead of silently claiming completeness |
| No citation DTO unit tests | test inventory | Geometry/rotation/version behavior is unverified |

### 3.3 Current limits

- `limit` 1–50, default 10.
- Lexical depth 100; dense search 200; dense validated depth 100.
- Per-paper cap 5 for workspace/project scopes; no artificial cap for paper scope.
- Workspace/project scope keyset page size 100, ceiling 1,000 papers.
- Overall budget 8,000 ms; lexical/dense stage budgets 3,000 ms each.

---

## 4. Phase 2 — scale-safe scope design (planned and implemented)

Design decisions:

1. **Paper-scoped lexical predicate.** Lexical SQL filters on the
   server-resolved authorized `paperId` set (bounded by the 1,000-paper scope
   ceiling) instead of a `chunkSetId` list that grows with eligible documents.
   The SQL still re-asserts the current version, active chunk set, active run
   and `SUCCEEDED` run state, so authorization and currentness do not change.
2. **Batched `IN` queries.** Eligibility resolution splits large `IN` lists into
   bounded batches (250 ids) so no single statement receives an unbounded
   parameter list.
3. **Explicit ceiling enforcement.** The paper ceiling remains 1,000. Dense
   filters are bounded by that ceiling; the filter builder rejects an empty
   workspace/paper/generation set and never sends a global search.
4. **No second authorization subsystem.** All paper visibility still comes from
   `libraryResourceReadScopeWhere`, `canAccessPaperForUser` and
   `evaluateLibraryResourcePolicy`. Qdrant remains an optimization.

(Implementation details and test evidence are appended below as they are
completed.)

---

## 5. Phase 3 — cursor pagination implementation

Files:

- `apps/web/lib/retrieval-v2/cursor.ts` — signed cursor envelope, binding
  fingerprint, encode/decode, uniform `INVALID_CURSOR` failures.
- `apps/web/lib/retrieval-v2/fusion.ts` — code-point ordering, keyset
  comparison, per-paper cap before the cursor, full-list cap.
- `apps/web/lib/retrieval-v2/service.ts` — cursor decode before database work,
  `limit + 1` fetch for `hasMore`, `pagination` DTO, window-truncation signal.
- `apps/web/app/api/w/[workspaceId]/retrieval/v2/route.ts` — `cursor` request
  field and `INVALID_CURSOR` mapping.

Cursor envelope:

```text
base64url(JSON({ v: 1, b: <binding sha256>, k: { s, p, pg, o, c } })) + "." + HMAC-SHA256
```

Binding covers Workspace, viewer, scope kind/id, trimmed query and canonicalized
filters. The secret is `AUTH_SECRET` in production; a process-local ephemeral
secret is used only when no configured secret exists (unit tests/local tools).

Ordering is exactly:

```text
RRF score desc, paperId asc, pageNumber asc, ord asc, chunkId asc
```

String comparisons are code-point comparisons, not `localeCompare`. The
per-paper cap is applied to the full fused list before the cursor.

Pagination behavior:

| Case | Result |
|---|---|
| More fused items than the page | `hasMore=true`, signed `nextCursor` |
| Last page | `hasMore=false`, `nextCursor=null` |
| Cursor at the end | empty `items`, `hasMore=false` |
| Malformed/tampered/cross-scope cursor | `400 INVALID_CURSOR` before DB/Qdrant |
| Channel saturated at depth on the last page | `pagination-window-truncated` |

No snapshot consistency is claimed. Data changes between pages may skip or
repeat items; this is documented in the M4 contract.

---

## 6. Phase 4 — typed citation DTO implementation

Files:

- `apps/web/lib/retrieval-v2/citation.ts` — pure builder and geometry validation.
- `apps/web/lib/retrieval-v2/canonical.ts` — canonical chunk now carries
  document SHA-256/page count, extraction engine/version, chunker version and
  the `ExtractedPage` geometry row.
- `apps/web/lib/retrieval-v2/types.ts` — typed `RetrievalV2Citation`,
  `RetrievalV2BBox`, `RetrievalV2CitationPage`, geometry status.
- `apps/web/lib/retrieval-v2/service.ts` — builds citations only from
  canonically validated chunks.

Contract:

- Geometry is PDF points, top-left origin, unrotated page, canonical
  `{ x, y, w, h }`.
- Missing bbox → `status = "missing"`, `bbox = null`.
- Malformed/non-positive bbox → `status = "invalid"`, `bbox = null`.
- Rotation is represented only for `0/90/180/270`; other values are `null`.
- Non-positive page dimensions are `null`.
- `pagesComplete` is true only when the full page range is known. Current T3-3
  chunks are single-page.
- `section.headingLevel` is `null` because `DocumentChunk` does not store a
  structured heading depth.
- No citation field comes from Qdrant.

---

## 7. Phase 5A — local embedding inventory

Inspection commands (read-only):

```bash
ls -la ~/.cache/huggingface/hub
ls -la /home/mehd/models/bge-m3
cat /home/mehd/models/bge-m3/config.json
cat /home/mehd/models/bge-m3/sentence_bert_config.json
cat /home/mehd/models/bge-m3/modules.json
cat /home/mehd/models/bge-m3/1_Pooling/config.json
```

Findings:

| Candidate | Local path | Revision | Dimensions | Max sequence | Pooling | Runtime | Usable |
|---|---|---|---|---|---|---|---|
| `BAAI/bge-m3` | `/home/mehd/models/bge-m3` | `5617a9f61b028005a4858fdac845db406aefb181` | 1,024 | 8,192 | CLS + L2 normalize | existing `sentence-transformers` + `torch` venv | yes (CPU) |
| `sentence-transformers/all-MiniLM-L6-v2` | HF cache | `c9745ed1d9f207416be6d2e6f8de32d1f16199bf` | 384 | 256 | mean | existing | English-only; not suitable for the multilingual evaluation |
| HF cache `models--BAAI--bge-m3` | `~/.cache/huggingface/hub` | ref only | — | — | — | — | empty snapshot; not used |
| Ollama `qwen3:8b`, `gemma3:4b`, `enterprise-ai` | Ollama | local | 4,096 / 2,560 | — | — | — | completion/vision models; no embedding capability advertised |

Selected local evaluation model: `BAAI/bge-m3`. No model was downloaded.

Model facts verified from the local files:

- XLM-RoBERTa architecture, hidden size 1,024;
- CLS pooling (`pooling_mode_cls_token = true`);
- `2_Normalize` module present;
- `max_seq_length = 8192`;
- multilingual model card and tokenizer available locally.

Smoke test:

```text
dimensions 1024
norms [1.0, 1.0, 1.0, 1.0]
cos(en,fa) 0.7191
```

The embedding runtime used is an existing local virtual environment; no
packages or models were downloaded for this mission.

---

## 8. Phase 5B — Qdrant inventory

Inspection:

```bash
which qdrant docker podman
ss -ltnp
find /home/mehd /opt /usr/local /tmp -maxdepth 5 -iname '*qdrant*'
```

Findings:

- No `qdrant` binary on `PATH`.
- No Docker or Podman runtime.
- No Qdrant HTTP service listening on the inspected ports.
- No existing user collection was found or touched.
- M3 previously verified Qdrant `1.20.3` with a disposable local instance; that
  instance and its storage were removed at the end of M3.

M4 downloaded a disposable Qdrant `1.20.3` binary. It extracted successfully but
the binary requires GLIBC 2.38/2.43; this host runs GLIBC 2.35 (Pop!_OS 22.04).
It was not usable.

A disposable Qdrant `1.16.3` binary was downloaded instead. It runs on this host
and was used for the M4 integration run:

```text
endpoint  http://127.0.0.1:16334
version   1.16.3 (commit bd49f45a8a2d4e4774cac50fa29507c4e8375af2)
storage   /tmp/opencode/m4-qdrant-116-storage
auth      disposable API key
```

Results:

- `lib/qdrant/client.integration.test.ts`: **6 passed**;
- `lib/retrieval-v2/retrieval-v2.db.test.ts` with real Qdrant: **38 passed**,
  including the combined canonically validated dense search;
- local BGE-M3 + real Qdrant HTTP smoke test: 33 points, 1,024 dimensions,
  Cosine, 15 queries, `topicHit@5 = 1.0`.

Only uniquely named test collections were created and removed. No existing
collection was recreated or modified. The API surface used by the application
(collection create/inspect, payload indexes, upsert, delete, scroll, count,
`/points/search`) is unchanged between 1.16.3 and 1.20.3.

---

## 9. Phase 5C/5D — local dense/hybrid evaluation

Fixture (offline, `/tmp/opencode/m4_eval/m4_eval.py`):

- 33 chunks, 15 queries, 9 topics;
- languages: English, Persian, Arabic, CJK, mixed;
- 6 same-language queries, 6 cross-language queries, 3 exact-identifier
  queries;
- relevance: all chunks of the queried topic are relevant (topic-level binary
  relevance);
- lexical method: BM25 over the M2-style normalization. This is an evaluation
  baseline, **not** the production PostgreSQL FTS channel.

Model: local `BAAI/bge-m3`, 1,024 dimensions, L2-normalized cosine.

Results (mean over 15 queries):

| Method | Recall@3 | Precision@3 | MRR | nDCG@3 | Recall@5 | Precision@5 | nDCG@5 |
|---|---|---|---|---|---|---|---|
| Dense | 0.680 | 0.867 | 1.000 | 1.000 | 1.000 | 0.840 | 1.000 |
| Lexical baseline | 0.440 | 0.467 | 1.000 | 0.694 | 0.440 | 0.280 | 0.557 |
| Hybrid (RRF k=60) | 0.667 | 0.844 | 1.000 | 0.984 | 0.960 | 0.800 | 0.970 |

Cross-language subset (6 queries):

| Method | Recall@3 | Precision@3 | nDCG@3 | Recall@5 | Precision@5 | nDCG@5 |
|---|---|---|---|---|---|---|
| Dense | 0.600 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| Lexical baseline | 0.267 | 0.444 | 0.568 | 0.267 | 0.267 | 0.410 |
| Hybrid | 0.567 | 0.944 | 0.961 | 0.900 | 0.900 | 0.926 |

Interpretation:

- Dense BGE-M3 is strong on this small multilingual fixture, including
  cross-language queries.
- The lexical baseline only matches exact language variants; it cannot retrieve
  the other language variants of the same topic.
- Hybrid RRF is close to dense here and is not a relevance improvement on this
  fixture because dense already dominates. This is a fixture-level result, not
  a production quality claim.
- MRR is 1.000 for all methods because the first result is always relevant on
  this small, well-separated fixture.
- These numbers are **not** production relevance evidence. They demonstrate
  that the local model, vector dimension, normalization and multilingual
  behavior are real and usable for a smoke-level evaluation.

Production embedding-model approval remains **BLOCKED** (no approved
provider/model/revision/dimension/metric packet, licensing/cost/latency
evidence or production corpus).

### 9.1 Real Qdrant dense smoke

Same 33-chunk fixture, real BGE-M3 vectors, disposable Qdrant `1.16.3` over
HTTP:

```text
dimensions  1024
distance    Cosine
points      33
queries     15
topicHit@5  1.0
```

This verifies embedding generation, vector dimension, Cosine metric, upsert and
dense search through the real Qdrant HTTP surface. It is infrastructure and
smoke evidence, not a production relevance benchmark. PostgreSQL canonical
validation and hybrid fusion are covered by the PostgreSQL suite.

---

## 10. Phase 6 — performance and reliability measurements

Benchmark environment: local disposable PostgreSQL `t3_7_m4_test`, workspace
with 39 authorized papers and 39 eligible documents, no dense generation
(lexical-only path). Command:

```bash
DATABASE_URL=postgresql://mehd@127.0.0.1:5432/t3_7_m4_test \
  corepack pnpm --filter @paper-viewer/db exec tsx /tmp/opencode/m4_bench/bench.ts
```

Observed (7 runs, first warm-up excluded):

```text
eligibility: min 11.01 ms, median 13.92 ms, max 14.32 ms
retrieval:   min 32.86 ms, median 45.25 ms, max 46.39 ms
pagination:  min 33.87 ms, median 42.54 ms, max 65.84 ms per page
             (6 pages, 30 items)
```

Limitations:

- No dense channel was active in this benchmark, so dense latency is not
  measured here.
- The dataset is small (39 papers). The 1,000-paper ceiling and 250-id batching
  are structural bounds, not a production latency guarantee.
- No production latency SLO is claimed.

Reliability behavior verified by tests:

- invalid/tampered/cross-scope cursors fail before database/Qdrant work;
- empty pages are valid and distinct from degraded channels;
- repeated cursors are deterministic under stable data;
- a cursor held by a user returns nothing after the underlying paper becomes
  PRIVATE to another owner (authorization is revalidated on every page);
- both-channel failure is `503`, overall deadline is `504`;
- a saturated candidate window is reported, not hidden;
- the dense filter ceiling fails closed.

---

## 11. Phase 7 — test results

Commands and results are recorded in
`docs/architecture/audits/M4-FINAL-VERIFICATION.md` after the final run. The
working records so far:

- focused retrieval unit suite: **93 passed** (8 files);
- retrieval route tests: **8 passed**;
- PostgreSQL retrieval suite with real Qdrant: **38 passed**;
- real Qdrant client integration: **6 passed**;
- embedding lifecycle suite: **11 passed**;
- full web suite (disposable PG + real Qdrant 1.16.3): **1422 passed / 357
  skipped**, 167 files passed / 34 skipped;
- core suite: **195 passed**;
- DB unit/migration suite: **110 passed / 205 skipped**;
- storage suite: **2 passed**;
- `pnpm -r lint`: **PASS**;
- `git diff --check`: **PASS**.

---

## 12. Known limitations

1. No snapshot-consistent pagination. Data changes between pages can skip or
   repeat items; the cursor is stateless.
2. The candidate window is fixed (lexical 100, dense validated 100). A
   saturated window is reported, but later matches beyond it are not reachable
   through the cursor.
3. The 1,000-paper scope ceiling remains an operational limit. Reaching it is
   observable, not silent.
4. Real Qdrant integration is skipped unless a disposable local instance is
   available; M3's real-Qdrant evidence remains the last verified run.
5. The production embedding model is still `BLOCKED`; the local BGE-M3
   evaluation is fixture-level only.
6. The lexical evaluation baseline is BM25 over M2-style normalization, not the
   production PostgreSQL FTS channel.
7. `section.headingLevel` is always null because the canonical chunk model does
   not store it.
8. Multi-page chunk geometry is represented honestly as incomplete; current
   T3-3 chunks are single-page.
9. No rate limiter, cache, learned reranker or historical-version retrieval.

---

## 13. Git delivery record

- Feature branch: `feat/m4-scale-safe-retrieval`.
- Feature commit: `570f21edbb5254a37bccb8895a7c73ef2a011929`.
- Feature push: `origin/feat/m4-scale-safe-retrieval` verified at the same SHA.
- Integration branch before merge: `main` =
  `770f66cfcfaaa1e1455248e2b46068360129959a`.
- Merge strategy: `git merge --no-ff`.
- Merge commit: `4c1d8295bae1c3578d741f1f346002bae55dc511`.
- Post-merge tree equality: feature and `main` trees are both
  `27185c893714c3546875e4637d5c1040b4cfa430`.
- Post-merge checks: `pnpm -r lint` PASS; focused 81-test retrieval suite PASS;
  `git diff --check` PASS.
- Remote `main`: recorded in the delivery-record commit after the merge push.
- No force-push, reset, clean, stash or destructive restore was used.
- Original dirty worktree `/home/mehd/Researcher_Lab/paper-viewer` remains on
  `feat/m2-multilingual-lexical` at `ff0436b` with unrelated Docling/OCR work
  preserved.
