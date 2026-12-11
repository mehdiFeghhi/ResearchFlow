"""Strict JSON schemas for the M9-A `researchflow` toolset."""

from __future__ import annotations

from typing import Any

_EMPTY_PARAMETERS: dict[str, Any] = {
    "type": "object",
    "properties": {},
    "additionalProperties": False,
}

TOOLS: tuple[dict[str, Any], ...] = (
    {
        "name": "research_get_run_context",
        "gateway_name": "research.get_run_context",
        "description": (
            "Return the authorized ResearchFlow run/Workspace context for this session. "
            "Read-only; identity and Workspace are resolved server-side."
        ),
        "schema": {
            "name": "research_get_run_context",
            "description": (
                "Return the authorized ResearchFlow run/Workspace context for this session. "
                "Read-only; identity and Workspace are resolved server-side."
            ),
            "parameters": _EMPTY_PARAMETERS,
        },
    },
    {
        "name": "research_list_allowed_tools",
        "gateway_name": "research.list_allowed_tools",
        "description": "List the ResearchFlow tools available to this run. Read-only.",
        "schema": {
            "name": "research_list_allowed_tools",
            "description": "List the ResearchFlow tools available to this run. Read-only.",
            "parameters": _EMPTY_PARAMETERS,
        },
    },
)
