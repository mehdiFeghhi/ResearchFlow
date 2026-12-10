"""Optional real-model smoke test.

Skipped unless EMBEDDING_SERVICE_RUN_REAL=1. It loads the local BGE-M3 model
once and verifies dimensions, finiteness, L2 normalization and multilingual
behavior. Run with an environment that has sentence-transformers + torch:

    EMBEDDING_SERVICE_RUN_REAL=1 \
    /home/mehd/open-webui/.venv/bin/python -m unittest tests.test_bge_m3_smoke -v
"""

from __future__ import annotations

import math
import os
import unittest

from embedding_service.config import load_config
from embedding_service.model import BgeM3Embedder


@unittest.skipUnless(
    os.environ.get("EMBEDDING_SERVICE_RUN_REAL") == "1",
    "set EMBEDDING_SERVICE_RUN_REAL=1 to load the local BGE-M3 model",
)
class BgeM3SmokeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.config = load_config()
        cls.embedder = BgeM3Embedder(cls.config)

    def test_metadata(self):
        metadata = self.embedder.metadata()
        self.assertEqual(metadata["dimensions"], 1024)
        self.assertEqual(metadata["max_sequence_length"], 8192)
        self.assertEqual(metadata["normalization"], "l2")
        self.assertEqual(metadata["encoding_modes"], ["document", "query"])
        self.assertTrue(metadata["revision"])

    def test_multilingual_vectors_are_finite_and_normalized(self):
        texts = [
            "machine learning retrieval",
            "یادگیری ماشین",
            "تعلم الآلة",
            "机器学习",
        ]
        results = self.embedder.embed(texts, "document")
        self.assertEqual(len(results), len(texts))
        for result in results:
            self.assertEqual(len(result.vector), 1024)
            self.assertTrue(all(math.isfinite(value) for value in result.vector))
            norm = math.sqrt(sum(value * value for value in result.vector))
            self.assertAlmostEqual(norm, 1.0, places=4)
            self.assertFalse(result.truncated)

    def test_query_and_document_encoding_are_symmetric(self):
        document = self.embedder.embed(["graph retrieval"], "document")[0].vector
        query = self.embedder.embed(["graph retrieval"], "query")[0].vector
        self.assertEqual(document, query)

    def test_truncation_is_observable(self):
        long_text = "word " * (self.config.max_sequence_length + 100)
        result = self.embedder.embed([long_text], "document")[0]
        self.assertTrue(result.truncated)
        self.assertGreater(result.token_count, self.config.max_sequence_length)


if __name__ == "__main__":
    unittest.main()
