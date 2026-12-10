# M5 Execution Log — URL-Based Embedding Service Integration

**Status:** IN PROGRESS
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m5` (isolated worktree)
**Feature branch:** `feat/m5-embedding-service`
**Integration branch:** `main`
**Baseline:** `1d06330` (M1–M4 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

> This log is appended as the mission progresses. It records actual commands,
> decisions, evidence and failures. It is not a substitute for
> `M5-FINAL-VERIFICATION.md`.

---

## 1. Initial Git state (Phase 0)

Commands:

```bash
git rev-parse HEAD
git branch --show-current
git status --porcelain=v1
git worktree list
git remote -v
```

Observed:

```text
M4 worktree /home/mehd/Researcher_Lab/paper-viewer-m4
  branch main, HEAD 1d0633016363c6895d924f941360246de10423c7
  status clean
  origin/main = 1d0633016363c6895d924f941360246de10423c7

Original worktree /home/mehd/Researcher_Lab/paper-viewer
  branch feat/m2-multilingual-lexical, HEAD ff0436b
  unrelated modified/untracked Docling, benchmark, product-doc and services/ work
```

M5 is implemented in a new isolated worktree:

```text
/home/mehd/Researcher_Lab/paper-viewer-m5
  branch feat/m5-embedding-service
  HEAD 1d06330
```

The original dirty worktree was not modified.

---

## 2. Environment findings (Phase 0)

### 2.1 Local BGE-M3

```text
path        /home/mehd/models/bge-m3
revision    5617a9f61b028005a4858fdac845db406aefb181
architecture XLM-RoBERTa
dimensions  1024
max seq     8192
pooling     CLS
normalize   yes (2_Normalize module)
runtime     sentence-transformers + torch (existing local venv)
```

No model was downloaded.

### 2.2 Existing Python runtimes

| Environment | sentence-transformers | torch | qdrant-client |
|---|---|---|---|
| `/home/mehd/open-webui/.venv` | 5.1.1 | 2.9.0 | no |
| `/home/mehd/ai/VISIONFLOW/.venv` | 5.2.2 | 2.5.1 | 1.19.1 |

The embedding service uses the existing `open-webui` environment (or any
environment with `sentence-transformers` + `torch`). No new model is installed.

### 2.3 PostgreSQL

Local PostgreSQL 16 is available at `127.0.0.1:5432` (user `mehd`). A disposable
database `t3_7_m5_test` was created and migrated with `prisma migrate deploy`
for M5 integration tests.

### 2.4 Qdrant

No persistent Qdrant installation. A disposable Qdrant `1.16.3` binary was
downloaded to `/tmp/opencode/m5-qdrant` for integration testing. Qdrant `1.20.3`
requires GLIBC 2.38/2.43; this host has GLIBC 2.35. `1.16.3` is the newest
locally runnable release and exposes the same REST surface used by ResearchFlow.

### 2.5 Ports

Disposable ports reserved for M5 verification:

- embedding service: `127.0.0.1:8001`
- Qdrant HTTP: `127.0.0.1:16334`
- Qdrant gRPC: `127.0.0.1:16335`

---

## 3. Architecture investigation

### 3.1 Existing embedding abstraction

- `apps/web/lib/embedding/types.ts` — `EmbeddingRuntimeConfig`,
  `EmbeddingProvider = "openai-compatible"`, bounded dimensions/batch/timeouts.
- `apps/web/lib/embedding/config.ts` — resolves the per-Workspace
  `EmbeddingConfig` row, decrypts the bound API key and returns a runtime config.
- `apps/web/lib/embedding/client.ts` — hardened OpenAI-compatible
  `POST {baseUrl}/embeddings` client through `safeFetchUrl`.
- `apps/web/lib/embedding/provider.ts` — provider adapter and vector validation
  (count, dimensions, finiteness, zero norm, normalization).
- `apps/web/lib/embedding/index-task-handler.ts` — outbox delivery worker.
- `apps/web/lib/embedding/sink.ts` — Qdrant/in-memory derived-vector sink.
- `apps/web/lib/embedding/reconcile.ts` — drift/orphan reconciliation.
- `apps/web/lib/retrieval-v2/query-embedding.ts` — query embedding under the
  same contract.
- `packages/db/src/embedding-identity.ts` — compatibility fingerprint, input
  fingerprint and UUIDv5 point identity.

### 3.2 Key constraints discovered

1. The model identity/fingerprint is
   `provider + model + modelRevision + dimensions + distanceMetric +
   normalization + representationType`. The URL is not part of it.
2. The existing client appends `/embeddings` to the configured `baseUrl`.
3. The existing settings path requires HTTPS and a destination-bound encrypted
   key. A local HTTP service is blocked by the SSRF policy unless the endpoint
   is explicitly trusted.
4. The worker and query path both call `resolveEmbeddingConfig`, so a single
   service-aware resolver can enforce URL-based connectivity and metadata
   compatibility for both.
5. The outbox, generation and Qdrant sink lifecycle must not be replaced.

### 3.3 M5 design decision

- The independent service exposes an OpenAI-compatible
  `POST /v1/embeddings` endpoint plus `GET /health` and `GET /v1/models`.
  Reusing the OpenAI wire format materially simplifies the existing provider
  abstraction and preserves every M1–M4 identity/lifecycle contract.
- `EMBEDDING_SERVICE_URL` is a deployment-level endpoint override. When set:
  - the endpoint and connection policy come from the environment;
  - the Workspace `EmbeddingConfig` row (when present) remains the model/vector
    identity anchor;
  - if no row exists, an explicit environment model identity may be used;
  - the service `/v1/models` metadata must match the effective identity;
  - the URL is never part of the compatibility fingerprint.
- When `EMBEDDING_SERVICE_URL` is unset, the existing per-Workspace endpoint and
  encrypted-key behavior is unchanged.

---

## 4. Embedding service implementation

Location: `services/embedding-service/`.

Files:

- `embedding_service/config.py` — environment-driven service configuration.
- `embedding_service/model.py` — lazy BGE-M3 loader and vector validation.
- `embedding_service/service.py` — HTTP contract, auth, batching, errors,
  readiness and safe shutdown.
- `embedding_service/__main__.py` — startup, background model load, signals.
- `tests/test_service.py` — dependency-free HTTP contract tests.
- `tests/test_bge_m3_smoke.py` — optional real-model smoke test.
- `README.md` — startup, configuration and replacement instructions.

Design decisions:

- The model loads once in a background thread; `/health` reports `loading` until
  ready.
- `POST /v1/embeddings` is OpenAI-compatible so the existing hardened client is
  reused. Extra metadata is additive.
- BGE-M3 is symmetric; `encoding=document|query` is accepted and echoed, and the
  service documents that both currently produce the same vector.
- Truncation is explicit (`token_count`, `truncated`).
- Vectors are validated for count, dimensions, finiteness and non-zero norm.
- Errors are bounded, machine-readable and never echo input text or credentials.
- Optional API key auth uses `hmac.compare_digest`.
- The service uses the existing local Python environment; no model or runtime was
  downloaded.

Contract tests (no torch):

```text
Ran 24 tests in 0.001s
OK (skipped=4)
```

Real BGE-M3 smoke tests (existing `open-webui` venv):

```text
Ran 4 tests in 46.635s
OK
```

Verified: 1,024 dimensions, finite components, unit L2 norm, multilingual
English/Persian/Arabic/CJK inputs, symmetric document/query encoding, observable
truncation.

---

## 5. ResearchFlow integration

Files:

- `apps/web/lib/embedding/service-config.ts` — `EMBEDDING_SERVICE_URL`,
  connection policy, timeout/batch bounds, URL root/`/v1` split, optional
  identity overrides.
- `apps/web/lib/embedding/service-metadata.ts` — `/v1/models` parsing,
  compatibility validation, bounded cache, `/health` probe, identity merge.
- `apps/web/lib/embedding/config.ts` — service-aware runtime/contract/metadata
  resolution. When the deployment URL is unset, the previous Workspace behavior
  is unchanged.
- `apps/web/lib/embedding/client.ts` — passes the trusted private-network policy
  to `safeFetchUrl`.
- `apps/web/lib/embedding/types.ts` — optional private-network policy and the
  `service-incompatible` error code.
- `.env.example` — documents every `EMBEDDING_SERVICE_*` setting.
- `docs/EMBEDDING_ARCHITECTURE.md` — M5 update note.

Key behavior:

1. `EMBEDDING_SERVICE_URL` is a deployment-level endpoint override.
2. The Workspace `EmbeddingConfig` row remains the model/vector identity anchor.
3. If no row exists, an explicit environment identity is required.
4. `/v1/models` must match model, revision, dimensions, metric, normalization and
   API version before any vector is accepted.
5. The service URL is not part of the compatibility fingerprint.
6. The environment API key is used instead of the Workspace encrypted key when
   the deployment URL is active; the stored key is never sent to a different
   destination.
7. The existing outbox, provider validation, Qdrant sink, reconciliation and
   retrieval contracts are untouched.

---

## 6. Test evidence

### 6.1 Unit and contract tests

```text
embedding service (Python, no torch): 24 tests, 20 passed, 4 skipped
real BGE-M3 smoke:                    4 passed
service-config:                       9 passed
service-metadata:                    16 passed
config (including M5):               16 passed
client:                              20 passed
provider:                             8 passed
query embedding (existing):           8 passed
```

### 6.2 PostgreSQL lifecycle suite (fake HTTP service)

`apps/web/lib/embedding/m5-embedding-service.db.test.ts`:

```text
✓ 5 tests passed
```

Covers:

- full outbox lifecycle through a real HTTP service;
- canonical embeddings persisted and `UPSERTED`;
- Qdrant/in-memory payload identity and compatibility fields;
- idempotent second worker run;
- query embedding through the same URL;
- endpoint replacement with the same model identity;
- incompatible endpoint rejection (`service-incompatible`, generation `FAILED`,
  no `UPSERTED` rows, no points);
- HTTP 500 failure then retry of the same generation without duplicate canonical
  embeddings.

### 6.3 Real BGE-M3 + PostgreSQL + Qdrant

`apps/web/lib/embedding/m5-bge-m3-qdrant.db.test.ts`:

```text
✓ 2 tests passed
```

Covers:

- real local BGE-M3 service over HTTP;
- document chunk embedding, validation and persistence;
- Qdrant collection creation, payload indexes, point upsert and count;
- query embedding through the same service;
- dense retrieval with PostgreSQL canonical revalidation;
- typed citation output;
- cross-Workspace isolation (`PAPER_NOT_FOUND`).

### 6.4 Full web suite with disposable resources

Command:

```bash
T3_5_TEST_DATABASE_URL=postgresql://mehd@127.0.0.1:5432/t3_7_m5_test \
T3_7_TEST_DATABASE_URL=postgresql://mehd@127.0.0.1:5432/t3_7_m5_test \
EMBEDDING_SERVICE_TEST_URL=http://127.0.0.1:8001 \
EMBEDDING_SERVICE_TEST_API_KEY=m5-service-key \
QDRANT_TEST_URL=http://127.0.0.1:16334 \
QDRANT_TEST_API_KEY=m5-disposable-key \
corepack pnpm --filter @paper-viewer/web test
```

Result:

```text
Test Files  171 passed | 34 skipped (205)
Tests       1461 passed | 357 skipped (1818)
```

This includes the M5 fake lifecycle (5), the real BGE-M3 + Qdrant integration
(2), the M4 retrieval DB suite (38) and the real Qdrant client suite (6).

### 6.5 Lint and diff

```text
pnpm --filter @paper-viewer/web lint: PASS
git diff --check: PASS
```

### 6.6 Real URL replacement with two BGE-M3 services

Two independent BGE-M3 services were started on `127.0.0.1:8001` and
`127.0.0.1:8002` with the same model/revision/dimensions and API key.

A real client run resolved the runtime and embedded the same text twice, changing
only `EMBEDDING_SERVICE_URL` between calls:

```text
8001  resolvedBaseUrl http://127.0.0.1:8001/v1  dimensions 1024  finite true
8002  resolvedBaseUrl http://127.0.0.1:8002/v1  dimensions 1024  finite true
```

Both service logs show:

```text
GET  /v1/models      200
POST /v1/embeddings  200
```

The vectors were identical because both endpoints serve the same model identity.
No application source change was made; only the environment variable changed.

---

## 7. Problems and resolutions

| Problem | Resolution |
|---|---|
| Existing client requires HTTPS and blocks loopback | Added an explicit `EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK` + exact trusted-host policy, mirroring Qdrant/Docling; the default remains blocked. |
| Workspace row key is bound to its stored destination | When `EMBEDDING_SERVICE_URL` is active, use the environment service key and never send the stored key to a different URL. The row remains the identity anchor. |
| No Workspace row in a URL-only deployment | Added optional explicit environment identity; incomplete identity fails closed with `not-configured`. |
| `1.20.3` Qdrant binary needs GLIBC 2.38/2.43 | Used disposable Qdrant `1.16.3`, which runs on this host and exposes the same REST surface. |
| Test fixture created a `Paper` directly and tripped the F-01 path guard | The guard now skips the `test-support` directory; production creation paths remain guarded. |
| Real integration test used the `prisma` singleton instead of the disposable DB | Injected `resolveContract`/`resolveRuntimeConfig` bound to the test Prisma client. |
| Test fixture did not make the document current | Added READY version, active run/chunk-set pointers and `Document.currentVersionId`. |
| Real Qdrant test initially saw no dense channel | The fixture was not retrieval-eligible until the current pointers were set; fixed and re-ran. |

---

## 8. Git delivery record

- Feature branch: `feat/m5-embedding-service`.
- Feature commit: `1e143f95acf05055fa93855ac7ba7cb6a680d039`
  (`feat(embedding): integrate URL-based embedding service`).
- Feature push: `origin/feat/m5-embedding-service` verified at the same SHA.
- Integration branch before merge: `main` =
  `1d0633016363c6895d924f941360246de10423c7`.
- Merge strategy: `git merge --no-ff`.
- Merge commit: `1f7490ec509e6da2fad1d2b30c566a62e8fc21dc`.
- Post-merge tree equality: feature and `main` trees are both
  `5fceec245f0a7a424a759e5cf2e4ecd9d0365b4a`.
- Post-merge checks: `pnpm -r lint` PASS; full web suite with disposable
  PostgreSQL, real BGE-M3 service and real Qdrant PASS
  (1461 passed / 357 skipped); `git diff --check` PASS.
- Remote `main` after merge: `1f7490ec509e6da2fad1d2b30c566a62e8fc21dc`.
- A delivery-record documentation commit follows on `main`; the final report
  records the resulting remote SHA.
- No force-push, reset, clean, stash or destructive restore was used.
- Original dirty worktree `/home/mehd/Researcher_Lab/paper-viewer` remains on
  `feat/m2-multilingual-lexical` at `ff0436b` with unrelated Docling/OCR work
  preserved.
