"""HTTP contract tests for the independent embedding service.

These tests inject a fake embedder and do not load torch or the real model.
Run from `services/embedding-service`:

    python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import math
import unittest

from embedding_service.config import ServiceConfig
from embedding_service.model import EmbedResult
from embedding_service.service import EmbeddingService


class FakeEmbedder:
    def __init__(self, dimensions: int = 4):
        self.dimensions = dimensions
        self.calls: list[tuple[list[str], str]] = []
        self.fail = False
        self.vector_override: list[float] | None = None

    def metadata(self) -> dict[str, object]:
        return {
            "provider": "openai-compatible",
            "engine": "fake",
            "model": "BAAI/bge-m3",
            "revision": "rev-test",
            "dimensions": self.dimensions,
            "max_sequence_length": 8,
            "encoding_modes": ["document", "query"],
            "normalization": "l2",
            "distance_metric": "Cosine",
            "api_version": "m5-v1",
        }

    def embed(self, texts, encoding):
        self.calls.append((list(texts), encoding))
        if self.fail:
            raise RuntimeError("boom")
        results = []
        for position, text in enumerate(texts):
            vector = self.vector_override
            if vector is None:
                vector = [1.0] + [0.0] * (self.dimensions - 1)
            results.append(
                EmbedResult(
                    vector=list(vector),
                    token_count=len(text.split()),
                    truncated=len(text.split()) > 8,
                )
            )
        return results


def config(**overrides) -> ServiceConfig:
    values = dict(
        host="127.0.0.1",
        port=8001,
        model_path="/models/bge-m3",
        model_id="BAAI/bge-m3",
        model_revision="rev-test",
        dimensions=4,
        max_sequence_length=8,
        normalization="l2",
        distance_metric="Cosine",
        api_version="m5-v1",
        api_key=None,
        require_auth=False,
        max_batch=3,
        max_input_chars=100,
        max_request_bytes=1024 * 1024,
        device="cpu",
    )
    values.update(overrides)
    return ServiceConfig(**values)


def service(embedder=None, **overrides) -> EmbeddingService:
    return EmbeddingService(config(**overrides), embedder or FakeEmbedder())


class HealthAndModelsTests(unittest.TestCase):
    def test_health_reports_ready(self):
        status, payload = service().health()
        self.assertEqual(status, 200)
        self.assertEqual(payload["status"], "ok")
        self.assertTrue(payload["ready"])
        self.assertEqual(payload["model"], "BAAI/bge-m3")
        self.assertEqual(payload["revision"], "rev-test")
        self.assertEqual(payload["dimensions"], 4)
        self.assertEqual(payload["api_version"], "m5-v1")

    def test_health_reports_loading_before_model(self):
        svc = EmbeddingService(config())
        status, payload = svc.health()
        self.assertEqual(status, 503)
        self.assertEqual(payload["status"], "loading")
        self.assertFalse(payload["ready"])

    def test_health_reports_failure(self):
        svc = EmbeddingService(config())
        svc.mark_error("Model failed to load: RuntimeError")
        status, payload = svc.health()
        self.assertEqual(status, 503)
        self.assertEqual(payload["status"], "error")
        self.assertIn("error", payload)

    def test_models_exposes_compatibility_metadata(self):
        status, payload = service().models()
        self.assertEqual(status, 200)
        model = payload["data"][0]
        self.assertEqual(model["id"], "BAAI/bge-m3")
        self.assertEqual(model["revision"], "rev-test")
        self.assertEqual(model["dimensions"], 4)
        self.assertEqual(model["encoding_modes"], ["document", "query"])
        self.assertEqual(model["normalization"], "l2")
        self.assertEqual(model["distance_metric"], "Cosine")
        self.assertEqual(model["api_version"], "m5-v1")

    def test_models_unavailable_while_loading(self):
        status, payload = EmbeddingService(config()).models()
        self.assertEqual(status, 503)
        self.assertEqual(payload["error"]["code"], "not_ready")


class EmbeddingTests(unittest.TestCase):
    def test_embeds_a_single_string(self):
        embedder = FakeEmbedder()
        svc = service(embedder)
        status, payload = svc.embeddings(
            {"model": "BAAI/bge-m3", "input": "hello world"}, {}
        )
        self.assertEqual(status, 200)
        self.assertEqual(payload["object"], "list")
        self.assertEqual(len(payload["data"]), 1)
        self.assertEqual(payload["data"][0]["embedding"], [1.0, 0.0, 0.0, 0.0])
        self.assertEqual(payload["data"][0]["dimensions"], 4)
        self.assertFalse(payload["data"][0]["truncated"])
        self.assertEqual(payload["model"], "BAAI/bge-m3")
        self.assertEqual(payload["model_revision"], "rev-test")
        self.assertEqual(payload["encoding"], "document")
        self.assertEqual(embedder.calls, [(["hello world"], "document")])

    def test_embeds_an_array_and_preserves_order(self):
        svc = service()
        status, payload = svc.embeddings({"input": ["a", "b", "c"]}, {})
        self.assertEqual(status, 200)
        self.assertEqual([item["index"] for item in payload["data"]], [0, 1, 2])

    def test_supports_query_encoding(self):
        embedder = FakeEmbedder()
        svc = service(embedder)
        status, payload = svc.embeddings({"input": "q", "encoding": "query"}, {})
        self.assertEqual(status, 200)
        self.assertEqual(payload["encoding"], "query")
        self.assertEqual(embedder.calls[0][1], "query")

    def test_reports_truncation(self):
        svc = service()
        status, payload = svc.embeddings({"input": "one two three four five six seven eight nine"}, {})
        self.assertEqual(status, 200)
        self.assertTrue(payload["data"][0]["truncated"])
        self.assertEqual(payload["data"][0]["token_count"], 9)

    def test_rejects_wrong_model(self):
        status, payload = service().embeddings({"model": "other", "input": "x"}, {})
        self.assertEqual(status, 422)
        self.assertEqual(payload["error"]["code"], "model_mismatch")

    def test_rejects_unsupported_encoding(self):
        status, payload = service().embeddings({"input": "x", "encoding": "passage"}, {})
        self.assertEqual(status, 400)
        self.assertEqual(payload["error"]["code"], "unsupported_encoding")

    def test_rejects_missing_empty_and_mistyped_input(self):
        cases = [
            {},
            {"input": ""},
            {"input": []},
            {"input": [1, 2]},
            {"input": "   "},
        ]
        for body in cases:
            status, payload = service().embeddings(body, {})
            self.assertEqual(status, 400, body)
            self.assertEqual(payload["error"]["code"], "invalid_request", body)

    def test_rejects_batch_over_limit(self):
        status, payload = service().embeddings({"input": ["a", "b", "c", "d"]}, {})
        self.assertEqual(status, 400)
        self.assertEqual(payload["error"]["code"], "too_many_inputs")

    def test_rejects_input_over_character_limit(self):
        status, payload = service(max_input_chars=5).embeddings({"input": "123456"}, {})
        self.assertEqual(status, 400)
        self.assertEqual(payload["error"]["code"], "input_too_large")

    def test_auth_required_when_enabled_without_key(self):
        svc = service(require_auth=True)
        status, payload = svc.embeddings({"input": "x"}, {})
        self.assertEqual(status, 401)
        self.assertEqual(payload["error"]["code"], "unauthorized")
        status, health = svc.health()
        self.assertEqual(status, 200)
        self.assertTrue(health["auth_required"])

    def test_auth_required_when_configured(self):
        svc = service(api_key="secret-key")
        status, payload = svc.embeddings({"input": "x"}, {})
        self.assertEqual(status, 401)
        self.assertEqual(payload["error"]["code"], "unauthorized")

        status, _ = svc.embeddings(
            {"input": "x"}, {"authorization": "Bearer secret-key"}
        )
        self.assertEqual(status, 200)

        status, _ = svc.embeddings({"input": "x"}, {"api-key": "secret-key"})
        self.assertEqual(status, 200)

        status, payload = svc.embeddings(
            {"input": "x"}, {"authorization": "Bearer wrong"}
        )
        self.assertEqual(status, 401)

    def test_inference_failure_is_redacted(self):
        embedder = FakeEmbedder()
        embedder.fail = True
        status, payload = service(embedder).embeddings({"input": "secret document text"}, {})
        self.assertEqual(status, 500)
        self.assertEqual(payload["error"]["code"], "inference_failed")
        self.assertNotIn("secret document text", payload["error"]["message"])

    def test_invalid_vectors_are_rejected(self):
        cases = [
            [1.0, 0.0],  # wrong dimensions
            [math.nan, 0.0, 0.0, 0.0],  # non-finite
            [0.0, 0.0, 0.0, 0.0],  # zero norm
            [1.0, "x", 0.0, 0.0],  # non-numeric
        ]
        for vector in cases:
            embedder = FakeEmbedder()
            embedder.vector_override = vector
            status, payload = service(embedder).embeddings({"input": "x"}, {})
            self.assertEqual(status, 500, vector)
            self.assertEqual(payload["error"]["code"], "inference_failed", vector)

    def test_unexpected_vector_count_is_rejected(self):
        class ShortEmbedder(FakeEmbedder):
            def embed(self, texts, encoding):
                return []

        status, payload = service(ShortEmbedder()).embeddings({"input": ["a", "b"]}, {})
        self.assertEqual(status, 500)
        self.assertEqual(payload["error"]["code"], "inference_failed")


class DispatchTests(unittest.TestCase):
    def test_unknown_path_and_wrong_method(self):
        svc = service()
        status, payload = svc.dispatch("GET", "/nope", {}, None)
        self.assertEqual(status, 404)
        self.assertEqual(payload["error"]["code"], "not_found")

        status, payload = svc.dispatch("GET", "/v1/embeddings", {}, None)
        self.assertEqual(status, 405)
        self.assertEqual(payload["error"]["code"], "method_not_allowed")

        status, payload = svc.dispatch("POST", "/health", {}, None)
        self.assertEqual(status, 405)

    def test_health_and_models_routes(self):
        svc = service()
        self.assertEqual(svc.dispatch("GET", "/health", {}, None)[0], 200)
        self.assertEqual(svc.dispatch("GET", "/v1/models", {}, None)[0], 200)


if __name__ == "__main__":
    unittest.main()
