# M5 — URL-Based Embedding Service Contract

**Status:** Implemented
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m5`
**Implementation branch:** `feat/m5-embedding-service`
**Integration branch:** `main`
**Baseline:** `1d06330` (M1–M4 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

This document defines the integration boundary between ResearchFlow and an
independently running embedding service. The service is replaceable; the model
runtime is not part of the application process.

---

## 1. Design summary

- ResearchFlow calls an embedding service over HTTP through
  `EMBEDDING_SERVICE_URL`.
- The service exposes an OpenAI-compatible `POST /v1/embeddings` endpoint so the
  existing hardened provider client, vector validation, outbox, fingerprint and
  Qdrant lifecycle remain unchanged.
- The service additionally exposes `GET /health` and `GET /v1/models` for
  readiness and compatibility validation.
- The model (initial provider: local BGE-M3) runs in the service process only.
  ResearchFlow contains no model path, tokenizer or inference runtime.
- PostgreSQL remains canonical. Qdrant remains a derived, rebuildable index.
- The service URL is a deployment location, not a model identity. It is not part
  of the embedding compatibility fingerprint.

---

## 2. Service API

### 2.1 `GET /health`

Reports readiness and model identity.

```json
{
  "status": "ok",
  "ready": true,
  "model": "BAAI/bge-m3",
  "revision": "5617a9f61b028005a4858fdac845db406aefb181",
  "dimensions": 1024,
  "api_version": "m5-v1",
  "uptime_seconds": 12.3
}
```

- `200` when ready.
- `503` with `status: "loading"` while the model loads.
- `503` with `status: "error"` if loading failed.
- `error` is a short, redacted diagnostic; it never contains input text,
  vectors, credentials or machine paths.

### 2.2 `GET /v1/models`

Exposes the compatibility metadata ResearchFlow validates before accepting any
vector.

```json
{
  "object": "list",
  "data": [
    {
      "id": "BAAI/bge-m3",
      "object": "model",
      "provider": "openai-compatible",
      "engine": "bge-m3",
      "model": "BAAI/bge-m3",
      "revision": "5617a9f61b028005a4858fdac845db406aefb181",
      "dimensions": 1024,
      "max_sequence_length": 8192,
      "encoding_modes": ["document", "query"],
      "normalization": "l2",
      "distance_metric": "Cosine",
      "api_version": "m5-v1"
    }
  ]
}
```

`id` and `model` must agree when both are present. ResearchFlow rejects
inconsistent or incomplete metadata as `invalid-response`.

### 2.3 `POST /v1/embeddings`

OpenAI-compatible request:

```json
{
  "model": "BAAI/bge-m3",
  "input": ["first text", "second text"],
  "encoding": "document"
}
```

- `input`: string or array of strings; non-empty; bounded by
  `EMBEDDING_SERVICE_MAX_BATCH` and `EMBEDDING_SERVICE_MAX_INPUT_CHARS`.
- `model`: optional; when present it must equal the served model.
- `encoding`: optional, `document` or `query`. BGE-M3 is symmetric, so both
  currently produce the same CLS-pooled, L2-normalized vector. The mode is
  explicit so a future compatible service can implement asymmetric encoding
  without changing ResearchFlow.
- `input_type` is accepted as an alias for `encoding`.

Response:

```json
{
  "object": "list",
  "data": [
    {
      "object": "embedding",
      "index": 0,
      "embedding": [0.0123, -0.0456, "..."],
      "dimensions": 1024,
      "token_count": 7,
      "truncated": false
    }
  ],
  "model": "BAAI/bge-m3",
  "model_revision": "5617a9f61b028005a4858fdac845db406aefb181",
  "dimensions": 1024,
  "normalization": "l2",
  "distance_metric": "Cosine",
  "encoding": "document",
  "api_version": "m5-v1"
}
```

- Vectors are finite, non-zero and exactly `dimensions` long.
- `truncated` is true when the input exceeded
  `max_sequence_length` and the model tokenizer truncated it.
- `token_count` is the tokenizer count before truncation.

---

## 3. Error semantics

Errors are JSON:

```json
{"error":{"code":"invalid_request","message":"...","type":"invalid_request_error"}}
```

| Code | HTTP | Meaning |
|---|---|---|
| `invalid_request` | 400 | Malformed JSON, missing/empty/mistyped input |
| `unauthorized` | 401 | Missing/wrong API key |
| `model_mismatch` | 422 | Requested model is not served here |
| `unsupported_encoding` | 400 | Not `document`/`query` |
| `too_many_inputs` | 400 | Batch over the configured limit |
| `input_too_large` | 400 | Input over the character limit |
| `payload_too_large` | 413 | HTTP body over the byte limit |
| `not_ready` | 503 | Model still loading or failed |
| `inference_failed` | 500 | Inference or vector validation failure |
| `not_found` | 404 | Unknown path |
| `method_not_allowed` | 405 | Wrong method |

ResearchFlow maps service failures to safe embedding errors and never persists
an invalid vector. Provider error bodies are bounded and redacted.

---

## 4. ResearchFlow configuration

The primary connection setting is:

```bash
EMBEDDING_SERVICE_URL=http://127.0.0.1:8001
```

or, if the endpoint already includes the API version:

```bash
EMBEDDING_SERVICE_URL=http://127.0.0.1:8001/v1
```

| Variable | Default | Meaning |
|---|---|---|
| `EMBEDDING_SERVICE_URL` | unset | Enables the deployment-level service |
| `EMBEDDING_SERVICE_API_KEY` | empty | Bearer/`api-key` credential for the service |
| `EMBEDDING_SERVICE_TIMEOUT_MS` | `30000` | Request timeout (1–120 s) |
| `EMBEDDING_SERVICE_API_VERSION` | `m5-v1` | Required service contract version |
| `EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK` | `false` | Permit a private/loopback endpoint |
| `EMBEDDING_SERVICE_TRUSTED_HOSTS` | empty | Exact trusted hostnames (comma-separated) |
| `EMBEDDING_SERVICE_MODEL` | unset | Identity when no Workspace row exists |
| `EMBEDDING_SERVICE_MODEL_REVISION` | unset | Identity when no Workspace row exists |
| `EMBEDDING_SERVICE_DIMENSIONS` | unset | Identity when no Workspace row exists |
| `EMBEDDING_SERVICE_DISTANCE_METRIC` | unset | Defaults to `Cosine` |
| `EMBEDDING_SERVICE_NORMALIZATION` | unset | Defaults to `l2` |
| `EMBEDDING_SERVICE_BATCH_SIZE` | `32` | Batch size when no Workspace row exists |

When `EMBEDDING_SERVICE_URL` is unset, the existing per-Workspace
`EmbeddingConfig` endpoint, encrypted key and destination binding are used
unchanged.

When it is set:

1. the endpoint and connection policy come from the environment;
2. the Workspace `EmbeddingConfig` row, when present, remains the model/vector
   identity anchor;
3. if no row exists, the explicit environment identity is required;
4. `/v1/models` is validated against the effective identity before any vector is
   accepted;
5. the environment API key is used; the Workspace encrypted key is not sent to
   the deployment-level endpoint.

### 4.1 Private-network policy

A loopback or private service is allowed only when both are true:

```bash
EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK=true
EMBEDDING_SERVICE_TRUSTED_HOSTS=127.0.0.1
```

The exact hostname must be listed. The SSRF transport still re-validates DNS and
pins the connection. Public endpoints require HTTPS. No wildcard host is
accepted.

---

## 5. Identity model

Three identities are deliberately separate:

| Identity | Meaning | Part of the fingerprint? |
|---|---|---|
| Service endpoint | Deployment location (`EMBEDDING_SERVICE_URL`) | **No** |
| Model/configuration | provider + model + immutable revision + dimensions + metric + normalization + representation type | **Yes** |
| Embedding generation | One planned vector-space delivery for a document version/chunk set | Derived from the fingerprint |

Consequences:

- Two endpoints serving the same compatible model share the same fingerprint and
  collection. Switching URLs does not create a new vector space.
- A different model, revision, dimension, metric or normalization produces a
  different fingerprint and can never be mixed into an existing generation.
- The service metadata check rejects a URL that serves an incompatible model.
- The Workspace row and the environment identity must agree when both are
  present; disagreement fails closed.

`computeConfigFingerprint` and `computeEmbeddingPointId` are unchanged from M1–M4.
The URL is included only in the non-fingerprint audit hash
(`computeEmbeddingConfigHash`).

---

## 6. URL replacement

Any compatible service can replace the current process by changing only
`EMBEDDING_SERVICE_URL` (and the optional key/policy variables) and restarting
the application/worker:

```bash
EMBEDDING_SERVICE_URL=http://127.0.0.1:8002
```

No application source change is required. The application:

1. reads `/health` and `/v1/models`;
2. validates model/revision/dimensions/metric/normalization/API version;
3. sends document and query embeddings to the new endpoint;
4. keeps the same fingerprint and Qdrant collection when the model identity is
   unchanged;
5. rejects an incompatible endpoint with `service-incompatible` rather than
   mixing vectors.

The service URL is not hardcoded in application logic. The local model path
exists only in the service configuration.

---

## 7. Deployment and startup

The reference implementation is in `services/embedding-service/`.

```bash
cd services/embedding-service

EMBEDDING_MODEL_PATH=/home/mehd/models/bge-m3 \
EMBEDDING_SERVICE_HOST=127.0.0.1 \
EMBEDDING_SERVICE_PORT=8001 \
EMBEDDING_SERVICE_MODEL_ID=BAAI/bge-m3 \
EMBEDDING_SERVICE_MODEL_REVISION=5617a9f61b028005a4858fdac845db406aefb181 \
EMBEDDING_SERVICE_API_KEY=change-me \
/home/mehd/open-webui/.venv/bin/python -m embedding_service
```

Then configure ResearchFlow:

```bash
EMBEDDING_SERVICE_URL=http://127.0.0.1:8001
EMBEDDING_SERVICE_API_KEY=change-me
EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK=true
EMBEDDING_SERVICE_TRUSTED_HOSTS=127.0.0.1
```

The model loads once at startup. `/health` reports `loading` until ready.
`SIGTERM`/`SIGINT` shut the server down gracefully. The service does not
download a model, install Docker, or require an orchestration platform.

---

## 8. Limits and operational behavior

| Limit | Value |
|---|---|
| ResearchFlow input | 32,000 characters |
| ResearchFlow batch | 256 (client) / configured service max (reference: 32) |
| ResearchFlow response | 32 MB |
| ResearchFlow timeout | 1–120 s (default 30 s) |
| Service body | 8 MB |
| Service max batch | 1–256 (default 32) |
| Service max input | 32,000 characters |
| Service truncation | `max_sequence_length` tokens, reported per item |

- Retries use the existing bounded client policy (429/500/502/503 only).
- Query embedding uses one bounded attempt under the retrieval deadline.
- Logs contain method, path, status, duration and counts; never input text,
  vectors, credentials or machine paths.

---

## 9. Compatibility with M1–M4

- PostgreSQL remains the sole authorization and currentness authority.
- Qdrant payload is never an authorization authority; every dense hit is
  revalidated.
- The outbox, generation states, reconciliation and point identity are
  unchanged.
- The lexical, RRF, cursor pagination and typed citation contracts are
  unchanged.
- Existing Workspace-level embedding configuration remains valid when the
  deployment-level URL is unset.
- No second embedding store or parallel lifecycle was introduced.

---

## 10. Non-goals

- No model selection or semantic-quality benchmarking.
- No fine-tuning or model training.
- No large multilingual relevance dataset.
- No frontend redesign.
- No OCR change.
- No new vector database or orchestration stack.
- No production embedding-model approval.
