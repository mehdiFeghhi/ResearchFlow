"""BGE-M3 inference adapter.

The model is loaded exactly once at service startup. The HTTP layer depends on
the small ``Embedder`` protocol so contract tests can run without torch.

BGE-M3 is symmetric: the same CLS-pooled, L2-normalized embedding is used for
documents and queries. The service still exposes an explicit ``encoding`` mode
so a future compatible service can implement asymmetric query/document encoding
without changing the ResearchFlow contract.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Protocol, Sequence

import numpy as np

from .config import ServiceConfig


@dataclass(frozen=True)
class EmbedResult:
    vector: list[float]
    token_count: int
    truncated: bool


class Embedder(Protocol):
    def metadata(self) -> dict[str, object]: ...

    def embed(self, texts: Sequence[str], encoding: str) -> list[EmbedResult]: ...


def _validate_vector(vector: np.ndarray, dimensions: int, position: int) -> list[float]:
    if vector.shape != (dimensions,):
        raise ValueError(
            f"embedding {position} has shape {vector.shape}, expected ({dimensions},)"
        )
    values = vector.astype(np.float64, copy=False)
    if not np.all(np.isfinite(values)):
        raise ValueError(f"embedding {position} contains a non-finite value")
    norm = float(np.sqrt(np.sum(values * values)))
    if not math.isfinite(norm) or norm == 0.0:
        raise ValueError(f"embedding {position} has zero or non-finite norm")
    return [float(value) for value in values]


class BgeM3Embedder:
    """Real local BGE-M3 embedder used by the independent service."""

    def __init__(self, config: ServiceConfig):
        # Imported lazily so HTTP-contract tests do not need torch installed.
        from sentence_transformers import SentenceTransformer

        self._config = config
        self._model = SentenceTransformer(config.model_path, device=config.device)
        self._model.max_seq_length = config.max_sequence_length
        self._tokenizer = self._model.tokenizer

    def metadata(self) -> dict[str, object]:
        return {
            "provider": "openai-compatible",
            "engine": "bge-m3",
            "model": self._config.model_id,
            "revision": self._config.model_revision,
            "dimensions": self._config.dimensions,
            "max_sequence_length": self._config.max_sequence_length,
            "encoding_modes": ["document", "query"],
            "normalization": self._config.normalization,
            "distance_metric": self._config.distance_metric,
            "api_version": self._config.api_version,
        }

    def _token_count(self, text: str) -> int:
        encoded = self._tokenizer(
            text,
            add_special_tokens=True,
            truncation=False,
            return_attention_mask=False,
        )
        input_ids = encoded.get("input_ids", [])
        if input_ids and isinstance(input_ids[0], list):
            input_ids = input_ids[0]
        return len(input_ids)

    def embed(self, texts: Sequence[str], encoding: str) -> list[EmbedResult]:
        if encoding not in ("document", "query"):
            raise ValueError(f"unsupported encoding mode: {encoding}")
        token_counts = [self._token_count(text) for text in texts]
        vectors = self._model.encode(
            list(texts),
            normalize_embeddings=self._config.normalization == "l2",
            batch_size=min(max(1, len(texts)), self._config.max_batch),
            show_progress_bar=False,
            convert_to_numpy=True,
        )
        results: list[EmbedResult] = []
        for position, vector in enumerate(np.asarray(vectors)):
            results.append(
                EmbedResult(
                    vector=_validate_vector(
                        np.asarray(vector), self._config.dimensions, position
                    ),
                    token_count=token_counts[position],
                    truncated=token_counts[position] > self._config.max_sequence_length,
                )
            )
        return results
