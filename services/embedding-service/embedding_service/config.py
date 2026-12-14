"""Runtime configuration for the independent embedding service.

The model path and service identity belong to this process, never to the
ResearchFlow application. Every value is environment-driven so the service can
be replaced without touching the application.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

DEFAULT_MODEL_PATH = "/models/bge-m3"
DEFAULT_MODEL_ID = "BAAI/bge-m3"
DEFAULT_MODEL_REVISION = "5617a9f61b028005a4858fdac845db406aefb181"
DEFAULT_DIMENSIONS = 1024
DEFAULT_MAX_SEQUENCE_LENGTH = 8192
DEFAULT_API_VERSION = "m5-v1"
DEFAULT_MAX_BATCH = 32
DEFAULT_MAX_INPUT_CHARS = 32_000
DEFAULT_MAX_REQUEST_BYTES = 8 * 1024 * 1024
MIN_TIMEOUT_S = 1
MAX_TIMEOUT_S = 600


def _bool_env(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _int_env(name: str, default: int, minimum: int, maximum: int) -> int:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return max(minimum, min(value, maximum))


@dataclass(frozen=True)
class ServiceConfig:
    host: str
    port: int
    model_path: str
    model_id: str
    model_revision: str
    dimensions: int
    max_sequence_length: int
    normalization: str
    distance_metric: str
    api_version: str
    api_key: str | None
    # When true (the deployment default), an absent key is a configuration
    # error and every embedding request is rejected. Only an explicit local
    # development flag may disable it.
    require_auth: bool
    max_batch: int
    max_input_chars: int
    max_request_bytes: int
    device: str


def load_config() -> ServiceConfig:
    config = ServiceConfig(
        host=os.environ.get("EMBEDDING_SERVICE_HOST", "127.0.0.1"),
        port=_int_env("EMBEDDING_SERVICE_PORT", 8001, 1, 65_535),
        model_path=os.environ.get("EMBEDDING_MODEL_PATH", DEFAULT_MODEL_PATH),
        model_id=os.environ.get("EMBEDDING_SERVICE_MODEL_ID", DEFAULT_MODEL_ID),
        model_revision=os.environ.get(
            "EMBEDDING_SERVICE_MODEL_REVISION", DEFAULT_MODEL_REVISION
        ),
        dimensions=_int_env(
            "EMBEDDING_SERVICE_DIMENSIONS", DEFAULT_DIMENSIONS, 1, 8_192
        ),
        max_sequence_length=_int_env(
            "EMBEDDING_SERVICE_MAX_SEQUENCE_LENGTH",
            DEFAULT_MAX_SEQUENCE_LENGTH,
            1,
            1_000_000,
        ),
        normalization=os.environ.get("EMBEDDING_SERVICE_NORMALIZATION", "l2"),
        distance_metric=os.environ.get("EMBEDDING_SERVICE_DISTANCE_METRIC", "Cosine"),
        api_version=os.environ.get("EMBEDDING_SERVICE_API_VERSION", DEFAULT_API_VERSION),
        api_key=(os.environ.get("EMBEDDING_SERVICE_API_KEY") or "").strip() or None,
        require_auth=_bool_env("EMBEDDING_SERVICE_REQUIRE_AUTH", True),
        max_batch=_int_env("EMBEDDING_SERVICE_MAX_BATCH", DEFAULT_MAX_BATCH, 1, 256),
        max_input_chars=_int_env(
            "EMBEDDING_SERVICE_MAX_INPUT_CHARS", DEFAULT_MAX_INPUT_CHARS, 1, 1_000_000
        ),
        max_request_bytes=_int_env(
            "EMBEDDING_SERVICE_MAX_REQUEST_BYTES",
            DEFAULT_MAX_REQUEST_BYTES,
            1_024,
            64 * 1024 * 1024,
        ),
        device=os.environ.get("EMBEDDING_SERVICE_DEVICE", "cpu"),
    )
    if config.require_auth and not config.api_key:
        raise ValueError(
            "EMBEDDING_SERVICE_API_KEY is required when "
            "EMBEDDING_SERVICE_REQUIRE_AUTH is enabled (the default). "
            "Set a strong key, or set EMBEDDING_SERVICE_REQUIRE_AUTH=false only "
            "for an isolated local development run."
        )
    return config
