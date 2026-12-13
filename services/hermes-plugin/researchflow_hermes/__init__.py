"""ResearchFlow Hermes plugin entry point.

Hermes calls ``register(ctx)`` once per plugin load. This module registers the
`researchflow` toolset. It never imports ResearchFlow application code and
never receives database credentials; every tool call goes through the Tool
Gateway over HTTP. M10-C external search/fetch tools are consent-gated and
budgeted by the Gateway; their output is untrusted and never evidence.

M9-C uses Hermes' native memory (`MEMORY.md` / `USER.md`) and native skills
subsystems. No external memory provider is registered: registering an inert
stub would add a provider surface without adding capability, and ResearchFlow
does not mirror workspace knowledge into personal memory.
"""

from __future__ import annotations

from .tools import register_tools

__all__ = ["register"]


def register(ctx) -> None:
    register_tools(ctx)
