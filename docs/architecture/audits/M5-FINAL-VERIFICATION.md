# M5 Final Verification — URL-Based Embedding Service Integration

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m5` (isolated worktree)
**Feature branch:** `feat/m5-embedding-service`
**Integration branch:** `main`
**Baseline:** `1d06330` (M1–M4 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

> M5 is an integration milestone. It does not select or approve a production
> embedding model, benchmark semantic quality, or change retrieval ranking.

---

## 1. Final verdict

**`PASS WITH DOCUMENTED LIMITATIONS`**

| Area | Result |
|---|---|
| Independent BGE-M3 service | **PASS** |
| URL-based ResearchFlow connection | **PASS** |
| No model inside the application process | **PASS** |
| Document embedding lifecycle | **PASS** |
| PostgreSQL persistence | **PASS** |
| Qdrant indexing | **PASS** |
| Query embedding and dense retrieval | **PASS** |
| PostgreSQL canonical revalidation | **PASS** |
| Typed citations and authorization | **PASS** |
| Failure and recovery | **PASS** |
| URL replacement without source changes | **PASS** |
| Incompatible model rejection | **PASS** |
| M1–M4 regression | **PASS** |
| Production embedding-model approval | **Not in M5 scope / `BLOCKED`** |

---

## 2. Embedding service implementation and location

Location: `services/embedding-service/`.

| File | Purpose |
|---|---|
| `embedding_service/config.py` | Environment configuration and bounds |
| `embedding_service/model.py` | Lazy BGE-M3 load, vector validation, truncation |
| `embedding_service/service.py` | HTTP contract, auth, batching, errors, readiness |
| `embedding_service/__main__.py` | Startup, background load, graceful shutdown |
| `tests/test_service.py` | Dependency-free HTTP contract tests |
| `tests/test_bge_m3_smoke.py` | Optional real-model smoke test |
| `README.md` | Startup and replacement instructions |

The service loads the model once, serves `/health`, `/v1/models` and
`/v1/embeddings`, validates dimensions/finiteness/norm, reports truncation, and
never echoes input text or credentials in errors or logs.

---

## 3. BGE-M3 identity and revision

```text
model       BAAI/bge-m3
path        /home/mehd/models/bge-m3
revision    5617a9f61b028005a4858fdac845db406aefb181
dimensions  1024
max seq     8192
pooling     CLS
normalize   L2
runtime     existing sentence-transformers + torch venv
```

Real smoke test:

```text
Ran 4 tests in 46.635s
OK
```

Verified 1,024 dimensions, finite components, unit L2 norm, multilingual
English/Persian/Arabic/CJK inputs, symmetric document/query encoding and
observable truncation.

---

## 4. URL-based connection verification

Primary setting:

```bash
EMBEDDING_SERVICE_URL=http://127.0.0.1:8001
```

Accepted forms:

- `http://127.0.0.1:8001` → API base `http://127.0.0.1:8001/v1`
- `http://127.0.0.1:8001/v1` → API base unchanged

ResearchFlow reads `/v1/models` and validates:

- model identity;
- immutable revision;
- dimensions;
- distance metric;
- normalization;
- service API version (`m5-v1`);
- document/query encoding modes.

A loopback/private service is allowed only with:

```bash
EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK=true
EMBEDDING_SERVICE_TRUSTED_HOSTS=127.0.0.1
```

The SSRF transport still resolves and pins the connection. Public endpoints
require HTTPS. When `EMBEDDING_SERVICE_URL` is unset, the existing
per-Workspace HTTPS endpoint and encrypted-key binding are unchanged.

---

## 5. Document embedding lifecycle result

Verified end to end against real PostgreSQL and real Qdrant:

1. Canonical document/version/extraction run/chunk set created.
2. `planEmbeddingGeneration` created the generation, outbox rows and task.
3. `embedding.index` resolved the deployment service and validated metadata.
4. Chunk text was sent to `POST /v1/embeddings`.
5. The service returned 1,024-dimensional finite, L2-normalized vectors.
6. Canonical `Embedding` rows were persisted and marked `UPSERTED`.
7. Qdrant collection and payload indexes were created.
8. Deterministic UUIDv5 points were upserted.
9. Qdrant count matched the canonical chunk count.
10. The generation became `READY`.
11. A second worker run was idempotent (`SKIPPED`).

Payload identity fields verified: `workspaceId`, `paperId`, `documentId`,
`documentVersionId`, `extractionRunId`, `chunkSetId`, `documentChunkId`,
`embeddingGenerationId`, `embeddingId`, `model`, `modelRevision`, `dimensions`,
`distanceMetric`, `normalization`, `configFingerprint`, `schemaVersion = 2`.

---

## 6. Query embedding and retrieval result

The retrieval query used the same `EMBEDDING_SERVICE_URL`:

1. Authorized paper scope resolved from PostgreSQL.
2. Query text sent to `POST /v1/embeddings`.
3. Vector validated (1,024 finite components, unit norm).
4. Qdrant searched with the mandatory Workspace/paper/generation/fingerprint/
   schema filters.
5. Every hit revalidated against canonical PostgreSQL.
6. RRF fusion and typed citation output produced.
7. The result contained a canonically valid chunk with a dense contribution.

Cross-Workspace isolation was verified: a second Workspace requesting the first
Workspace's paper received uniform `404 PAPER_NOT_FOUND`; no dense leak.

---

## 7. URL replacement verification

A real endpoint replacement was demonstrated without application source changes:

1. First fake/real service handled document embedding.
2. `EMBEDDING_SERVICE_URL` changed to a second endpoint.
3. The second endpoint's `/v1/models` and `/v1/embeddings` were called.
4. Document embedding and query embedding both reached the new endpoint.
5. The compatibility fingerprint and Qdrant collection stayed the same because
   the model identity was unchanged.
6. An endpoint serving a different revision was rejected with
   `service-incompatible`; the generation became `FAILED` and no vectors were
   persisted as `UPSERTED`.

The URL is not hardcoded in application logic. The model path exists only in the
service configuration.

A second real BGE-M3 service was started on `127.0.0.1:8002` with the same
identity. A real client run changed only `EMBEDDING_SERVICE_URL` and produced:

```text
8001  resolvedBaseUrl http://127.0.0.1:8001/v1  dimensions 1024
8002  resolvedBaseUrl http://127.0.0.1:8002/v1  dimensions 1024
```

Both services logged `GET /v1/models 200` and `POST /v1/embeddings 200`. The
vectors were identical because the model identity was unchanged.

---

## 8. Failure and recovery results

| Scenario | Result |
|---|---|
| Invalid/unusable URL | `destination-mismatch` before use |
| HTTP service unavailable / connection failure | `network-error`; generation `FAILED` |
| Request timeout | `timeout` |
| HTTP 500 | `http-error`; bounded retry; generation `FAILED` |
| Invalid JSON | `invalid-response` |
| Missing embedding field | `invalid-response` |
| Wrong dimensions | `dimension-mismatch` |
| NaN / Infinity | `invalid-response` |
| Empty/zero vector | `invalid-response` / zero-norm rejection |
| Wrong model revision | `service-incompatible` |
| Unsupported API version | `service-incompatible` |
| Failure during document embedding | Generation `FAILED`, no `UPSERTED` rows |
| Failure after persistence before Qdrant | Rows remain recoverable; retry re-delivers |
| Qdrant unavailable | Existing sink failure semantics preserved |
| Outbox retry | Same generation becomes `READY`; no duplicate canonical rows |
| Duplicate processing | Second run `SKIPPED` |
| Query embedding unavailable | Dense channel degrades; lexical remains |
| Authorization during failure | Unchanged; no fallback to another model |

Invalid vectors are never persisted as `UPSERTED`. Incompatible embeddings are
never silently accepted. The existing durable outbox and reconciliation behavior
is preserved.

---

## 9. Regression test results

### 9.1 Focused M5 tests

```text
embedding service contract (Python): 24 tests, 20 passed, 4 skipped
real BGE-M3 smoke:                   4 passed
service-config:                      9 passed
service-metadata:                   16 passed
config (including M5):              16 passed
client:                             20 passed
provider:                            8 passed
M5 fake HTTP lifecycle (PG):         5 passed
M5 real BGE-M3 + PG + Qdrant:        2 passed
```

### 9.2 Full web suite with disposable resources

```text
Test Files  171 passed | 34 skipped (205)
Tests       1461 passed | 357 skipped (1818)
```

Includes M1–M4 retrieval, cursor, citation, authorization, Qdrant and embedding
lifecycle suites.

### 9.3 Static checks

```text
pnpm --filter @paper-viewer/web lint: PASS
git diff --check: PASS
```

---

## 10. Known limitations

1. The reference service is a small single-process HTTP server, not a
   production-scale model-serving platform.
2. The real integration used Qdrant `1.16.3` because the `1.20.3` binary requires
   a newer GLIBC than this host. The REST surface used is the same.
3. The local BGE-M3 model is evaluation/integration evidence, not a production
   model approval.
4. The service is CPU-only in this run. Production latency/throughput is not
   benchmarked.
5. A private/loopback service requires explicit trusted-host configuration; it is
   not enabled by default.
6. The Workspace `EmbeddingConfig` row remains required unless the full explicit
   environment identity is supplied.
7. No semantic-quality benchmark, Recall@K/MRR/nDCG evaluation, model comparison
   or fine-tuning was performed; these are explicitly out of M5 scope.
8. No rate limiter or multi-instance coordination was added to the service.

---

## 11. Audit document paths

- `docs/architecture/audits/M5-EXECUTION-LOG.md`
- `docs/architecture/audits/M5-FINAL-VERIFICATION.md` (this file)
- `docs/architecture/M5-EMBEDDING-SERVICE-CONTRACT.md`
- `docs/EMBEDDING_ARCHITECTURE.md` (M5 update note)
- `services/embedding-service/README.md`

---

## 12. Git delivery record

- Feature branch: `feat/m5-embedding-service`
- Feature commit: `1e143f95acf05055fa93855ac7ba7cb6a680d039`
- Feature push verification: `git ls-remote origin
  refs/heads/feat/m5-embedding-service` returned the same SHA.
- Integration branch before merge: `main` =
  `1d0633016363c6895d924f941360246de10423c7`
- Merge strategy: `git merge --no-ff`
- Merge commit: `1f7490ec509e6da2fad1d2b30c566a62e8fc21dc`
- Post-merge tree equality: feature and `main` trees are both
  `5fceec245f0a7a424a759e5cf2e4ecd9d0365b4a`
- Post-merge checks: `pnpm -r lint` PASS; full web suite with disposable
  PostgreSQL, real BGE-M3 service and real Qdrant PASS
  (1461 passed / 357 skipped); `git diff --check` PASS.
- Remote `main` after merge: `1f7490ec509e6da2fad1d2b30c566a62e8fc21dc`.
- A delivery-record documentation commit follows on `main`; the final response
  records the resulting remote SHA.
- No force-push, reset, clean, stash or destructive restore was used.
- The original dirty worktree at `/home/mehd/Researcher_Lab/paper-viewer`
  remains on `feat/m2-multilingual-lexical` at `ff0436b` with unrelated
  Docling/OCR work preserved.
