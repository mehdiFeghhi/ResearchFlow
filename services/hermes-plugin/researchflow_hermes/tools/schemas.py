"""Strict JSON schemas for the M9-B read-only `researchflow` toolset.

Every schema rejects unexpected properties. Identity and authorization values
(user/workspace/membership/permission) are never part of any tool input: the
Tool Gateway injects them server-side.
"""

from __future__ import annotations

from typing import Any


def _object(
    properties: dict[str, Any] | None = None,
    required: list[str] | None = None,
) -> dict[str, Any]:
    schema: dict[str, Any] = {
        "type": "object",
        "properties": properties or {},
        "additionalProperties": False,
    }
    if required:
        schema["required"] = required
    return schema


_EMPTY_PARAMETERS = _object()


def _tool(name: str, description: str, parameters: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": name,
        "gateway_name": name.replace("_", ".", 1),
        "description": description,
        "schema": {
            "name": name,
            "description": description,
            "parameters": parameters,
        },
    }


TOOLS: tuple[dict[str, Any], ...] = (
    _tool(
        "research_get_run_context",
        "Return the authorized ResearchFlow run/Workspace context for this session. "
        "Read-only; identity and Workspace are resolved server-side.",
        _EMPTY_PARAMETERS,
    ),
    _tool(
        "research_list_allowed_tools",
        "List the read-only ResearchFlow tools available to this run.",
        _EMPTY_PARAMETERS,
    ),
    _tool(
        "research_search_papers",
        "Search readable Papers by title, author, DOI, arXiv id, source or abstract. "
        "Returns bounded metadata and extraction availability.",
        _object(
            {
                "query": {"type": "string", "maxLength": 200},
                "projectId": {"type": "string", "maxLength": 200},
                "limit": {"type": "integer", "minimum": 1, "maximum": 10},
            }
        ),
    ),
    _tool(
        "research_get_paper",
        "Read one readable Paper's metadata, topics and extraction availability.",
        _object({"paperId": {"type": "string", "minLength": 1, "maxLength": 200}}, ["paperId"]),
    ),
    _tool(
        "research_search_evidence",
        "Search extracted document evidence in authorized Papers using ResearchFlow "
        "hybrid retrieval. Returns canonical chunks with stable handles like E1 that "
        "can be cited as [E1].",
        _object(
            {
                "query": {"type": "string", "minLength": 1, "maxLength": 2000},
                "scope": {"type": "string", "enum": ["workspace", "project", "paper"]},
                "scopeId": {"type": "string", "minLength": 1, "maxLength": 200},
                "paperIds": {
                    "type": "array",
                    "items": {"type": "string", "minLength": 1, "maxLength": 200},
                    "maxItems": 10,
                },
                "pageFrom": {"type": "integer", "minimum": 1, "maximum": 100000},
                "pageTo": {"type": "integer", "minimum": 1, "maximum": 100000},
                "blockKinds": {
                    "type": "array",
                    "items": {
                        "type": "string",
                        "enum": ["PARAGRAPH", "HEADING", "TABLE", "FIGURE", "LIST", "CODE"],
                    },
                    "maxItems": 6,
                },
                "limit": {"type": "integer", "minimum": 1, "maximum": 8},
            },
            ["query"],
        ),
    ),
    _tool(
        "research_read_evidence",
        "Read one previously retrieved evidence item (by handle, e.g. E1) or a "
        "canonical chunk id, optionally with bounded surrounding context.",
        _object(
            {
                "evidenceId": {"type": "string", "pattern": "^E[0-9]{1,4}$"},
                "chunkId": {"type": "string", "minLength": 1, "maxLength": 200},
                "includeContext": {"type": "boolean"},
            }
        ),
    ),
    _tool(
        "research_list_topics",
        "List authorized Workspace Topics with names, descriptions, depth and parent.",
        _object(
            {
                "includeArchived": {"type": "boolean"},
                "parentId": {"type": "string", "minLength": 1, "maxLength": 200},
                "limit": {"type": "integer", "minimum": 1, "maximum": 100},
            }
        ),
    ),
    _tool(
        "research_get_topic",
        "Read one Workspace Topic: description, hierarchy, semantic relations and "
        "related readable Papers.",
        _object(
            {
                "topicId": {"type": "string", "minLength": 1, "maxLength": 200},
                "includeGraph": {"type": "boolean"},
            },
            ["topicId"],
        ),
    ),
    _tool(
        "research_list_projects",
        "List authorized Workspace Projects with name, description, lead and task counts.",
        _object(
            {
                "includeArchived": {"type": "boolean"},
                "query": {"type": "string", "maxLength": 200},
                "limit": {"type": "integer", "minimum": 1, "maximum": 25},
            }
        ),
    ),
    _tool(
        "research_get_project_context",
        "Read one authorized Project: description, lead, task counts and bounded tasks.",
        _object({"projectId": {"type": "string", "minLength": 1, "maxLength": 200}}, ["projectId"]),
    ),
    _tool(
        "research_list_research_tasks",
        "List authorized ResearchTasks, optionally restricted to a Project or status.",
        _object(
            {
                "projectId": {"type": "string", "minLength": 1, "maxLength": 200},
                "status": {
                    "type": "string",
                    "enum": ["TODO", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"],
                },
                "limit": {"type": "integer", "minimum": 1, "maximum": 25},
            }
        ),
    ),
    _tool(
        "research_get_task_context",
        "Read one authorized ResearchTask: status, priority, assignee, dependencies "
        "and deliverables.",
        _object({"taskId": {"type": "string", "minLength": 1, "maxLength": 200}}, ["taskId"]),
    ),
    _tool(
        "research_list_library",
        "List authorized Library resources with catalog metadata, access scope and state.",
        _object(
            {
                "query": {"type": "string", "maxLength": 200},
                "category": {
                    "type": "string",
                    "enum": [
                        "PAPER",
                        "BOOK",
                        "TECHNICAL_REPORT",
                        "DATASET",
                        "DOCUMENTATION",
                        "OTHER",
                    ],
                },
                "state": {"type": "string", "enum": ["ACTIVE", "ARCHIVED"]},
                "limit": {"type": "integer", "minimum": 1, "maximum": 25},
            }
        ),
    ),
)
