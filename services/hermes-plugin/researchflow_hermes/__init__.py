"""ResearchFlow Hermes plugin entry point.

Hermes calls ``register(ctx)`` once per plugin load. This module registers the
read-only `researchflow` toolset and the (inert in M9-A) memory provider stub.
It never imports ResearchFlow application code and never receives database
credentials; every tool call goes through the Tool Gateway over HTTP.
"""

from __future__ import annotations

from .tools import register_tools

__all__ = ["register"]


def register(ctx) -> None:
    register_tools(ctx)
    # The memory provider is registered as a stub for M9-A. Built-in Hermes
    # memory is disabled in the sandbox config; M9-C activates the real
    # USER/USER_WORKSPACE provider through the documented memory-provider
    # contract.
    try:
        from .memory.provider import ResearchFlowMemoryProvider

        ctx.register_memory_provider(ResearchFlowMemoryProvider())
    except Exception:  # pragma: no cover - registration is best-effort in M9-A
        # A missing memory seam must not prevent the toolset from loading.
        pass
