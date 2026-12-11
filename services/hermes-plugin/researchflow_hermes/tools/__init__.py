"""Registration of the ResearchFlow `researchflow` toolset."""

from __future__ import annotations

from typing import Any, Callable

from .client import call_gateway
from .schemas import TOOLS

TOOLSET = "researchflow"
# The gateway enforces the real timeout/result bounds. Hermes v1.0.0's
# PluginContext.register_tool() does not expose per-tool execution_timeout /
# max_result_size_chars, so the plugin cannot set them here; see the M9-A
# source-compatibility note in docs/architecture/HERMES-CUSTOMIZATION-STRATEGY.md.
TOOL_TIMEOUT_SECONDS = 30.0
MAX_RESULT_CHARS = 65_536


def _make_handler(gateway_name: str) -> Callable[..., str]:
    def handler(
        args: dict[str, Any] | None = None,
        session_id: str | None = None,
        tool_call_id: str | None = None,
        **kwargs: Any,
    ) -> str:
        # ``session_id`` and ``tool_call_id`` are injected by Hermes' dispatcher,
        # never by the model.
        return call_gateway(
            gateway_name,
            session_id or "",
            args or {},
            timeout=TOOL_TIMEOUT_SECONDS,
            tool_call_id=tool_call_id,
        )

    return handler


def register_tools(ctx) -> list[str]:
    registered: list[str] = []
    for tool in TOOLS:
        ctx.register_tool(
            name=tool["name"],
            toolset=TOOLSET,
            schema=tool["schema"],
            handler=_make_handler(tool["gateway_name"]),
            description=tool["description"],
        )
        registered.append(tool["name"])
    return registered
