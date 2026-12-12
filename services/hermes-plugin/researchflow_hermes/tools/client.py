"""Tool Gateway HTTP client used by the plugin handlers.

Only the standard library is used. The gateway URL and the sandbox token are
injected into the sandbox environment by the ResearchFlow supervisor; the model
never sees either value and cannot change them.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from typing import Any

DEFAULT_TIMEOUT = 30.0
MAX_RESULT_CHARS = 65_536


def _model_json(value: Any) -> str:
    """Serialize a tool result as real UTF-8.

    ``ensure_ascii=True`` (the json default) turns Persian, Arabic and CJK text
    into JSON unicode escapes; the model then sees escape sequences instead of
    words and cannot answer in the document's language. The gateway remains the
    authority for bounds and validation.
    """
    return json.dumps(value, ensure_ascii=False)


class GatewayError(Exception):
    """A safe, structured gateway failure (never includes a token)."""

    def __init__(self, code: str, message: str, status: int = 0) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


def _base_url() -> str:
    base = os.environ.get("RESEARCHFLOW_TOOL_GATEWAY_URL", "").strip()
    if not base:
        raise GatewayError("gateway_unconfigured", "ResearchFlow Tool Gateway is not configured")
    return base.rstrip("/")


def _token() -> str:
    token = os.environ.get("RESEARCHFLOW_TOOL_GATEWAY_TOKEN", "").strip()
    if not token:
        raise GatewayError("gateway_unconfigured", "ResearchFlow sandbox token is missing")
    return token


def call_gateway(tool_name: str, session_id: str, args: dict[str, Any], timeout: float = DEFAULT_TIMEOUT, tool_call_id: str | None = None) -> str:
    """POST one tool call to the gateway and return a bounded JSON string.

    Hermes tools return strings; returning JSON keeps the result structured for
    the model while the gateway remains the authority for validation and bounds.
    """
    if not session_id:
        return _model_json(
            {"ok": False, "error": {"code": "NO_SESSION", "message": "Hermes did not provide a session id"}}
        )
    payload_body: dict[str, Any] = {"session_id": session_id, "args": args or {}}
    if tool_call_id:
        payload_body["hermes_tool_call_id"] = tool_call_id
    body = json.dumps(payload_body).encode("utf-8")
    request = urllib.request.Request(
        f"{_base_url()}/{tool_name}",
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {_token()}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-ResearchFlow-Sandbox": os.environ.get("RESEARCHFLOW_SANDBOX_ID", ""),
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read(MAX_RESULT_CHARS + 1)
    except urllib.error.HTTPError as error:
        try:
            payload = json.loads(error.read(4_096))
        except Exception:
            payload = {}
        nested = payload.get("error") if isinstance(payload, dict) else None
        code = str((nested or {}).get("code") or "gateway_http_error")
        message = str((nested or {}).get("message") or f"Tool Gateway returned HTTP {error.code}")
        return _model_json({"ok": False, "error": {"code": code, "message": message}})
    except urllib.error.URLError:
        return _model_json(
            {"ok": False, "error": {"code": "gateway_unreachable", "message": "Tool Gateway is unreachable"}}
        )

    if len(raw) > MAX_RESULT_CHARS:
        return _model_json(
            {"ok": False, "error": {"code": "result_too_large", "message": "Tool result exceeded the plugin bound"}}
        )
    try:
        payload = json.loads(raw)
    except Exception:
        return _model_json(
            {"ok": False, "error": {"code": "invalid_gateway_response", "message": "Tool Gateway returned invalid JSON"}}
        )
    if not isinstance(payload, dict) or not payload.get("ok"):
        nested = payload.get("error") if isinstance(payload, dict) else None
        return _model_json(
            {
                "ok": False,
                "error": {
                    "code": str((nested or {}).get("code") or "tool_failed"),
                    "message": str((nested or {}).get("message") or "Tool call failed"),
                },
            }
        )
    return _model_json(payload.get("data"))
