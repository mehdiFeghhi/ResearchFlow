"""M9-A memory provider stub.

Hermes built-in memory (`MEMORY.md` / `USER.md`) is disabled in the sandbox
configuration. This provider is intentionally inert in M9-A: it exposes no
tools, returns no prompt block and stores nothing. M9-C replaces it with a
PostgreSQL-backed `USER` / `USER_WORKSPACE` provider through the Tool Gateway.

The class subclasses Hermes' real `MemoryProvider` ABC when Hermes is
importable, and falls back to a local ABC for standalone contract tests.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Optional


try:  # pragma: no cover - exercised by the real Hermes contract test
    from agent.memory_provider import MemoryProvider as _MemoryProviderBase
except Exception:  # pragma: no cover - standalone tests
    class _MemoryProviderBase(ABC):  # type: ignore[no-redef]
        @property
        @abstractmethod
        def name(self) -> str: ...

        @abstractmethod
        def is_available(self) -> bool: ...

        @abstractmethod
        def initialize(self, session_id: str, **kwargs: Any) -> None: ...

        @abstractmethod
        def get_tool_schemas(self) -> list[dict[str, Any]]: ...


class ResearchFlowMemoryProvider(_MemoryProviderBase):
    """Inert M9-A provider; no storage and no tools."""

    def __init__(self) -> None:
        self._session_id: Optional[str] = None

    @property
    def name(self) -> str:
        return "researchflow"

    def is_available(self) -> bool:
        return True

    def initialize(self, session_id: str, **kwargs: Any) -> None:
        self._session_id = session_id

    def unavailable_reason(self) -> str:
        return "ResearchFlow memory is not enabled in M9-A"

    def system_prompt_block(self) -> str:
        return ""

    def prefetch(self, query: str, *, session_id: str = "") -> str:
        return ""

    def queue_prefetch(self, query: str, *, session_id: str = "") -> None:
        return None

    def sync_turn(self, *args: Any, **kwargs: Any) -> None:
        return None

    def get_tool_schemas(self) -> list[dict[str, Any]]:
        return []

    def handle_tool_call(self, tool_name: str, args: dict[str, Any], **kwargs: Any) -> str:
        return '{"ok": false, "error": {"code": "MEMORY_DISABLED", "message": "Memory is not enabled in M9-A"}}'

    def shutdown(self) -> None:
        return None
