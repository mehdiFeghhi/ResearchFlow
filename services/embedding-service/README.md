# Independent Embedding Service (BGE-M3)

A small, replaceable HTTP service that serves embeddings from a locally
installed model. ResearchFlow connects to it only through
`EMBEDDING_SERVICE_URL`; the model path and runtime belong to this process.

This is not a general model-serving platform. It exposes the minimum surface
ResearchFlow needs:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Readiness and model identity |
| `GET` | `/v1/models` | Compatibility metadata |
| `POST` | `/v1/embeddings` | Document/query embeddings (OpenAI-compatible) |

The `POST /v1/embeddings` response is OpenAI-compatible (`data[].embedding`) so
ResearchFlow can reuse its existing hardened provider client. Extra fields
(`model_revision`, `dimensions`, `truncated`, `api_version`) are additive.

## Requirements

- Python 3.10+
- `sentence-transformers`, `torch`, `numpy`
- A local model directory (default `/home/mehd/models/bge-m3`)

No model is downloaded by this service. The default local model is
`BAAI/bge-m3` at revision `5617a9f61b028005a4858fdac845db406aefb181`
(1,024 dimensions, 8,192 max sequence length, CLS pooling, L2 normalization).

## Start

Use an existing environment that already has the model runtime. For example:

```bash
cd services/embedding-service

EMBEDDING_MODEL_PATH=/home/mehd/models/bge-m3 \
EMBEDDING_SERVICE_HOST=127.0.0.1 \
EMBEDDING_SERVICE_PORT=8001 \
EMBEDDING_SERVICE_MODEL_ID=BAAI/bge-m3 \
EMBEDDING_SERVICE_MODEL_REVISION=5617a9f61b028005a4858fdac845db406aefb181 \
/home/mehd/open-webui/.venv/bin/python -m embedding_service
```

The model is loaded once at startup in a background thread. `/health` returns
`503` with `status: "loading"` until the model is ready, then `200` with
`status: "ok"`. `SIGTERM`/`SIGINT` shut the server down gracefully.

Check readiness:

```bash
curl -s http://127.0.0.1:8001/health | jq
curl -s http://127.0.0.1:8001/v1/models | jq
```

Embed:

```bash
curl -s -X POST http://127.0.0.1:8001/v1/embeddings \
  -H 'Content-Type: application/json' \
  -d '{"model":"BAAI/bge-m3","input":["hello world","سلام دنیا"],"encoding":"document"}' \
  | jq '{model, model_revision, dimensions, count: (.data|length), first_dim: (.data[0].embedding|length)}'
```

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `EMBEDDING_SERVICE_HOST` | `127.0.0.1` | Bind host |
| `EMBEDDING_SERVICE_PORT` | `8001` | Bind port |
| `EMBEDDING_MODEL_PATH` | `/home/mehd/models/bge-m3` | Local model directory |
| `EMBEDDING_SERVICE_MODEL_ID` | `BAAI/bge-m3` | Model identity reported to clients |
| `EMBEDDING_SERVICE_MODEL_REVISION` | `5617a9f...` | Immutable revision |
| `EMBEDDING_SERVICE_DIMENSIONS` | `1024` | Expected vector size |
| `EMBEDDING_SERVICE_MAX_SEQUENCE_LENGTH` | `8192` | Tokenizer truncation limit |
| `EMBEDDING_SERVICE_NORMALIZATION` | `l2` | `l2` or `provider` |
| `EMBEDDING_SERVICE_DISTANCE_METRIC` | `Cosine` | Similarity metric |
| `EMBEDDING_SERVICE_API_VERSION` | `m5-v1` | Contract version |
| `EMBEDDING_SERVICE_API_KEY` | unset | Optional Bearer/`api-key` auth |
| `EMBEDDING_SERVICE_MAX_BATCH` | `32` | Max inputs per request |
| `EMBEDDING_SERVICE_MAX_INPUT_CHARS` | `32000` | Max characters per input |
| `EMBEDDING_SERVICE_MAX_REQUEST_BYTES` | `8388608` | HTTP body cap |
| `EMBEDDING_SERVICE_DEVICE` | `cpu` | `cpu` or a torch device |

If `EMBEDDING_SERVICE_API_KEY` is set, clients must send
`Authorization: Bearer <key>` or `api-key: <key>`. The service compares it with
`hmac.compare_digest`.

## Encoding modes

BGE-M3 is symmetric: `document` and `query` produce the same CLS-pooled,
L2-normalized embedding. The service still accepts an explicit `encoding`
(`document` or `query`) so a future compatible service can implement asymmetric
encoding without changing the ResearchFlow contract.

## Truncation

Inputs longer than `EMBEDDING_SERVICE_MAX_SEQUENCE_LENGTH` tokens are truncated
deterministically by the model tokenizer. Each response item includes
`token_count` and `truncated`, so truncation is observable rather than silent.
The service does not reject long inputs solely for truncation; the ResearchFlow
client enforces its own 32,000-character input bound.

## Errors

Errors are JSON:

```json
{"error":{"code":"invalid_request","message":"...","type":"invalid_request_error"}}
```

| Code | HTTP | Meaning |
|---|---|---|
| `invalid_request` | 400 | Malformed JSON, empty/mistyped input |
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

Error messages never echo input text, vectors or credentials.

## Replacing the service

Any implementation that satisfies the same contract can replace this process.
ResearchFlow only needs:

```bash
EMBEDDING_SERVICE_URL=http://127.0.0.1:8001
```

or a URL that already includes `/v1`:

```bash
EMBEDDING_SERVICE_URL=http://127.0.0.1:8001/v1
```

The application validates `/v1/models` against the Workspace's expected
model/revision/dimensions/metric/normalization before using vectors. An
incompatible service is rejected rather than mixed into an existing generation.

## Tests

Contract tests use a fake embedder and do not require torch:

```bash
cd services/embedding-service
python3 -m unittest discover -s tests -v
```

The optional real-model smoke test loads the local BGE-M3 model:

```bash
EMBEDDING_SERVICE_RUN_REAL=1 \
/home/mehd/open-webui/.venv/bin/python -m unittest tests.test_bge_m3_smoke -v
```
