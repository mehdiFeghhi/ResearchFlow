"""Package entry point for the independent BGE-M3 embedding service."""

from .config import load_config
from .model import BgeM3Embedder
from .service import EmbeddingService, serve

__all__ = ["load_config", "BgeM3Embedder", "EmbeddingService", "serve"]
