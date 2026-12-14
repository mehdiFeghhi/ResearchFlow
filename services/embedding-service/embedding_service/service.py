"""HTTP contract for the independent embedding service.

Endpoints
---------
GET  /health
GET  /v1/models
POST /v1/embeddings

The embedding endpoint is OpenAI-compatible so ResearchFlow can reuse its
existing hardened provider client. Extra metadata (model revision, dimensions,
truncation) is additive and ignored by older clients.
"""

from __future__ import annotations

import hmac
import json
import math
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Mapping, Sequence

from .config import ServiceConfig
from .model import Embedder, EmbedResult

MAX_ERROR_MESSAGE_CHARS = 200


def _error(code: str, message: str, status: int) -> tuple[int, dict[str, Any]]:
    return status, {
        "error": {
            "code": code,
            "message": message[:MAX_ERROR_MESSAGE_CHARS],
            "type": "invalid_request_error" if status < 500 else "server_error",
        }
    }


def _validate_vector(
    vector: Sequence[float], dimensions: int, position: int
) -> list[float]:
    if len(vector) != dimensions:
        raise ValueError(
            f"embedding {position} has {len(vector)} dimensions, expected {dimensions}"
        )
    values: list[float] = []
    for value in vector:
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            raise ValueError(f"embedding {position} contains a non-numeric value")
        number = float(value)
        if not math.isfinite(number):
            raise ValueError(f"embedding {position} contains a non-finite value")
        values.append(number)
    norm = math.sqrt(sum(value * value for value in values))
    if not math.isfinite(norm) or norm == 0.0:
        raise ValueError(f"embedding {position} has zero or non-finite norm")
    return values


class EmbeddingService:
    def __init__(self, config: ServiceConfig, embedder: Embedder | None = None):
        self.config = config
        self._embedder = embedder
        self._ready = embedder is not None
        self._error: str | None = None
        self._started_at = time.time()
        if config.require_auth and not config.api_key:
            self._error = "Embedding service authentication is required but no API key is configured."

    def mark_ready(self, embedder: Embedder) -> None:
        self._embedder = embedder
        self._ready = True
        self._error = None

    def mark_error(self, message: str) -> None:
        self._embedder = None
        self._ready = False
        self._error = message[:MAX_ERROR_MESSAGE_CHARS]

    @property
    def ready(self) -> bool:
        return self._ready and self._embedder is not None

    def health(self) -> tuple[int, dict[str, Any]]:
        status = "ok" if self.ready else ("error" if self._error else "loading")
        payload: dict[str, Any] = {
            "status": status,
            "ready": self.ready,
            "model": self.config.model_id,
            "revision": self.config.model_revision,
            "dimensions": self.config.dimensions,
            "api_version": self.config.api_version,
            "auth_required": self.config.require_auth,
            "uptime_seconds": round(max(0.0, time.time() - self._started_at), 3),
        }
        if self._error:
            payload["error"] = self._error
        return (200 if self.ready else 503), payload

    def models(self) -> tuple[int, dict[str, Any]]:
        if not self.ready or self._embedder is None:
            return _error("not_ready", "Embedding service is not ready.", 503)
        metadata = self._embedder.metadata()
        return 200, {
            "object": "list",
            "data": [
                {
                    "id": metadata["model"],
                    "object": "model",
                    **metadata,
                }
            ],
        }

    def _authorized(self, headers: Mapping[str, str]) -> bool:
        expected = self.config.api_key
        if not expected:
            # Secure default: with no configured key, require_auth (on unless
            # explicitly disabled for local development) denies every request.
            return not self.config.require_auth
        authorization = headers.get("authorization", "")
        api_key = headers.get("api-key", "")
        supplied = ""
        if authorization.lower().startswith("bearer "):
            supplied = authorization[7:].strip()
        elif api_key:
            supplied = api_key.strip()
        if not supplied:
            return False
        return hmac.compare_digest(supplied, expected)

    def embeddings(
        self, body: Any, headers: Mapping[str, str]
    ) -> tuple[int, dict[str, Any]]:
        if not self._authorized(headers):
            return _error("unauthorized", "A valid embedding service API key is required.", 401)
        if not self.ready or self._embedder is None:
            return _error("not_ready", "Embedding service is not ready.", 503)
        if not isinstance(body, dict):
            return _error("invalid_request", "Request body must be a JSON object.", 400)

        raw_input = body.get("input")
        if isinstance(raw_input, str):
            texts = [raw_input]
        elif isinstance(raw_input, list) and all(isinstance(value, str) for value in raw_input):
            texts = list(raw_input)
        else:
            return _error(
                "invalid_request", "input must be a string or an array of strings.", 400
            )
        if not texts:
            return _error("invalid_request", "input must not be empty.", 400)
        if len(texts) > self.config.max_batch:
            return _error(
                "too_many_inputs",
                f"input exceeds the maximum batch size of {self.config.max_batch}.",
                400,
            )
        for position, text in enumerate(texts):
            if not text.strip():
                return _error("invalid_request", f"input[{position}] is empty.", 400)
            if len(text) > self.config.max_input_chars:
                return _error(
                    "input_too_large",
                    f"input[{position}] exceeds {self.config.max_input_chars} characters.",
                    400,
                )

        requested_model = body.get("model")
        if requested_model is not None and requested_model != self.config.model_id:
            return _error(
                "model_mismatch",
                f"This service serves model {self.config.model_id!r}, not {requested_model!r}.",
                422,
            )

        encoding = body.get("encoding", body.get("input_type", "document"))
        if encoding not in ("document", "query"):
            return _error(
                "unsupported_encoding",
                "encoding must be 'document' or 'query'.",
                400,
            )

        try:
            results = self._embedder.embed(texts, encoding)
        except ValueError as error:
            return _error("inference_failed", str(error), 500)
        except Exception:
            # Never echo the provider/library exception: it may contain input
            # text or machine paths.
            return _error("inference_failed", "Embedding inference failed.", 500)

        if len(results) != len(texts):
            return _error(
                "inference_failed",
                "Embedding service returned an unexpected vector count.",
                500,
            )
        data: list[dict[str, Any]] = []
        try:
            for position, result in enumerate(results):
                if not isinstance(result, EmbedResult):
                    raise ValueError("invalid embedder result")
                data.append(
                    {
                        "object": "embedding",
                        "index": position,
                        "embedding": _validate_vector(
                            result.vector, self.config.dimensions, position
                        ),
                        "dimensions": self.config.dimensions,
                        "token_count": result.token_count,
                        "truncated": result.truncated,
                    }
                )
        except ValueError as error:
            return _error("inference_failed", str(error), 500)

        return 200, {
            "object": "list",
            "data": data,
            "model": self.config.model_id,
            "model_revision": self.config.model_revision,
            "dimensions": self.config.dimensions,
            "normalization": self.config.normalization,
            "distance_metric": self.config.distance_metric,
            "encoding": encoding,
            "api_version": self.config.api_version,
        }

    def dispatch(
        self, method: str, path: str, headers: Mapping[str, str], body: Any
    ) -> tuple[int, dict[str, Any]]:
        if path == "/health":
            if method != "GET":
                return _error("method_not_allowed", "Use GET /health.", 405)
            return self.health()
        if path == "/v1/models":
            if method != "GET":
                return _error("method_not_allowed", "Use GET /v1/models.", 405)
            return self.models()
        if path == "/v1/embeddings":
            if method != "POST":
                return _error("method_not_allowed", "Use POST /v1/embeddings.", 405)
            return self.embeddings(body, headers)
        return _error("not_found", "Unknown endpoint.", 404)


def make_handler(service: EmbeddingService) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        server_version = "ResearchFlowEmbedding/1.0"
        sys_version = ""

        def log_message(self, fmt: str, *args: Any) -> None:  # noqa: A003
            # Keep the default access log, but never include request bodies.
            super().log_message(fmt, *args)

        def _write(self, status: int, payload: dict[str, Any]) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _read_body(self) -> tuple[Any, int | None]:
            raw_length = self.headers.get("Content-Length")
            if raw_length is None:
                return None, 411
            try:
                length = int(raw_length)
            except ValueError:
                return None, 400
            if length < 0 or length > service.config.max_request_bytes:
                return None, 413
            raw = self.rfile.read(length) if length else b""
            try:
                return (json.loads(raw.decode("utf-8")) if raw else None), None
            except (UnicodeDecodeError, json.JSONDecodeError):
                return None, 400

        def _handle(self, method: str) -> None:
            started = time.monotonic()
            body = None
            body_error: int | None = None
            if method == "POST":
                body, body_error = self._read_body()
            if body_error == 411:
                status, payload = _error(
                    "invalid_request", "Content-Length is required.", 411
                )
            elif body_error == 413:
                status, payload = _error("payload_too_large", "Request body is too large.", 413)
            elif body_error == 400:
                status, payload = _error("invalid_request", "Request body is not valid JSON.", 400)
            else:
                status, payload = service.dispatch(
                    method, self.path.split("?", 1)[0], self.headers, body
                )
            self._write(status, payload)
            duration_ms = round((time.monotonic() - started) * 1000, 2)
            print(
                json.dumps(
                    {
                        "event": "embedding_service_request",
                        "method": method,
                        "path": self.path.split("?", 1)[0],
                        "status": status,
                        "duration_ms": duration_ms,
                    }
                ),
                flush=True,
            )

        def do_GET(self) -> None:  # noqa: N802
            self._handle("GET")

        def do_POST(self) -> None:  # noqa: N802
            self._handle("POST")

        def do_PUT(self) -> None:  # noqa: N802
            self._handle("PUT")

        def do_DELETE(self) -> None:  # noqa: N802
            self._handle("DELETE")

    return Handler


def serve(config: ServiceConfig, service: EmbeddingService) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer((config.host, config.port), make_handler(service))
    server.daemon_threads = True
    return server
