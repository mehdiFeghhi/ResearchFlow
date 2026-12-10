"""Start the independent embedding service.

Usage (existing local runtime, no model download):

  cd services/embedding-service
  EMBEDDING_MODEL_PATH=/home/mehd/models/bge-m3 \
  EMBEDDING_SERVICE_HOST=127.0.0.1 \
  EMBEDDING_SERVICE_PORT=8001 \
  /home/mehd/open-webui/.venv/bin/python -m embedding_service
"""

from __future__ import annotations

import json
import signal
import sys
import threading

from .config import load_config
from .model import BgeM3Embedder
from .service import EmbeddingService, serve


def _log(payload: dict[str, object]) -> None:
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def main() -> int:
    config = load_config()
    service = EmbeddingService(config)
    server = serve(config, service)
    stop = threading.Event()

    def load_model() -> None:
        _log(
            {
                "event": "embedding_service_loading",
                "model": config.model_id,
                "revision": config.model_revision,
                "dimensions": config.dimensions,
                "model_path": config.model_path,
            }
        )
        try:
            embedder = BgeM3Embedder(config)
        except Exception as error:  # pragma: no cover - real model load path
            service.mark_error(f"Model failed to load: {type(error).__name__}")
            _log(
                {
                    "event": "embedding_service_load_failed",
                    "error": type(error).__name__,
                }
            )
            return
        service.mark_ready(embedder)
        _log(
            {
                "event": "embedding_service_ready",
                "model": config.model_id,
                "revision": config.model_revision,
                "dimensions": config.dimensions,
            }
        )

    def shutdown(signum: int, _frame: object) -> None:
        _log({"event": "embedding_service_shutdown", "signal": signum})
        stop.set()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)

    loader = threading.Thread(target=load_model, name="model-loader", daemon=True)
    loader.start()
    _log(
        {
            "event": "embedding_service_listening",
            "host": config.host,
            "port": config.port,
            "api_version": config.api_version,
        }
    )
    try:
        server.serve_forever(poll_interval=0.5)
    finally:
        server.server_close()
        _log({"event": "embedding_service_stopped"})
    return 0


if __name__ == "__main__":
    sys.exit(main())
