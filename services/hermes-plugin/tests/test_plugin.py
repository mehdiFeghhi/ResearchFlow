"""Contract tests for the ResearchFlow Hermes plugin.

Run with:
    python3.12 -m unittest discover -s services/hermes-plugin/tests -v
"""

from __future__ import annotations

import json
import os
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import researchflow_hermes  # noqa: E402
from researchflow_hermes.memory.provider import ResearchFlowMemoryProvider  # noqa: E402


class StubContext:
    def __init__(self) -> None:
        self.tools: dict[str, dict] = {}
        self.memory_provider = None

    def register_tool(self, **kwargs):
        self.tools[kwargs["name"]] = kwargs
        return None

    def register_memory_provider(self, provider):
        self.memory_provider = provider


class GatewayHandler(BaseHTTPRequestHandler):
    captured: dict = {}

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")
        GatewayHandler.captured = {
            "path": self.path,
            "authorization": self.headers.get("Authorization"),
            "body": body,
        }
        payload = json.dumps({"ok": True, "data": {"hello": "world"}, "truncated": False}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *_args):  # silence
        return


class PluginContractTests(unittest.TestCase):
    def setUp(self) -> None:
        self.ctx = StubContext()
        researchflow_hermes.register(self.ctx)

    def test_registers_only_researchflow_toolset(self) -> None:
        expected = [
            "research_add_task_progress_note",
            "research_annotate_website",
            "research_compare_website_versions",
            "research_create_finding",
            "research_create_note",
            "research_create_report_draft",
            "research_create_task",
            "research_get_paper",
            "research_get_project_context",
            "research_get_run_context",
            "research_get_task_context",
            "research_get_topic",
            "research_list_allowed_tools",
            "research_list_library",
            "research_list_projects",
            "research_list_websites",
            "research_list_research_tasks",
            "research_list_topics",
            "research_propose_finding_publication",
            "research_propose_report_publication",
            "research_propose_task_assignment",
            "research_propose_task_completion",
            "research_read_evidence",
            "research_read_website",
            "research_record_task_work",
            "research_refresh_website_snapshot",
            "research_search_evidence",
            "research_search_papers",
            "research_search_website",
            "research_update_finding",
            "research_update_note",
            "research_update_report_draft",
            "research_update_task",
            "research_update_task_status",
            "research_external_fetch",
            "research_external_search",
        ]
        self.assertEqual(sorted(self.ctx.tools), sorted(expected))
        for name, entry in self.ctx.tools.items():
            self.assertEqual(entry["toolset"], "researchflow", name)
            self.assertEqual(entry["schema"]["parameters"]["additionalProperties"], False, name)
            self.assertNotIn("terminal", name)
            self.assertNotIn("browser", name)
            self.assertNotIn("delete", name)
            self.assertNotIn("shell", name)
            self.assertNotIn("exec", name)

    def test_manifest_lists_every_registered_tool(self) -> None:
        """The Hermes manifest must not drift from the registered toolset.

        Hermes reads `provides_tools` for discovery; a partial list silently
        hides tools that the plugin actually registers.
        """
        manifest_path = Path(__file__).resolve().parents[1] / "researchflow_hermes" / "plugin.yaml"
        manifest = manifest_path.read_text(encoding="utf-8")
        declared = {
            line.strip()[2:].strip()
            for line in manifest.splitlines()
            if line.strip().startswith("- research_")
        }
        self.assertEqual(declared, set(self.ctx.tools))

    def test_no_tool_schema_accepts_identity_fields(self) -> None:
        forbidden = {
            "userId",
            "workspaceId",
            "membershipId",
            "ownerId",
            "role",
            "permission",
            "accessScope",
            "runAsUserId",
        }
        for name, entry in self.ctx.tools.items():
            properties = entry["schema"]["parameters"].get("properties", {})
            self.assertEqual(forbidden.intersection(properties), set(), name)

    def test_search_evidence_requires_query(self) -> None:
        schema = self.ctx.tools["research_search_evidence"]["schema"]["parameters"]
        self.assertEqual(schema.get("required"), ["query"])
        self.assertFalse(schema["additionalProperties"])

    def test_external_tool_schemas_are_bounded_and_explicit(self) -> None:
        search = self.ctx.tools["research_external_search"]["schema"]["parameters"]
        self.assertEqual(search["required"], ["query"])
        self.assertEqual(search["properties"]["category"]["enum"], ["general", "science", "news"])
        self.assertEqual(search["properties"]["maxResults"]["maximum"], 10)
        self.assertFalse(search["additionalProperties"])
        self.assertNotIn("url", search["properties"])

        fetch = self.ctx.tools["research_external_fetch"]["schema"]["parameters"]
        self.assertEqual(fetch["required"], ["url"])
        self.assertFalse(fetch["additionalProperties"])
        # Arbitrary upstream/provider options are never model inputs.
        for forbidden in ("maxBytes", "timeoutMs", "category", "language", "candidateId"):
            self.assertNotIn(forbidden, fetch["properties"])

    def test_website_tool_schemas_are_bounded_and_bind_reports(self) -> None:
        read = self.ctx.tools["research_read_website"]["schema"]["parameters"]
        self.assertFalse(read["additionalProperties"])
        self.assertNotIn("workspaceId", read["properties"])
        self.assertIn("websiteId", read["properties"])
        self.assertIn("url", read["properties"])

        annotate = self.ctx.tools["research_annotate_website"]["schema"]["parameters"]
        self.assertEqual(annotate["required"], ["websiteId", "quote"])
        self.assertEqual(annotate["properties"]["quote"]["maxLength"], 2000)

        refresh = self.ctx.tools["research_refresh_website_snapshot"]["schema"]["parameters"]
        self.assertEqual(refresh["required"], ["websiteId"])
        self.assertFalse(refresh["additionalProperties"])

        report = self.ctx.tools["research_create_report_draft"]["schema"]["parameters"]
        self.assertIn("websiteId", report["properties"])
        self.assertIn("websiteSnapshotVersion", report["properties"])
        self.assertEqual(report["properties"]["websiteSnapshotVersion"]["maximum"], 1000000)
        note = self.ctx.tools["research_create_note"]["schema"]["parameters"]
        self.assertIn("websiteId", note["properties"])

    def test_registers_no_external_memory_provider(self) -> None:
        # M9-C enables Hermes' native memory; an external provider stub would
        # add a second memory surface without adding capability.
        self.assertIsNone(self.ctx.memory_provider)

    def test_tool_result_preserves_utf8_for_the_model(self) -> None:
        from researchflow_hermes.tools.client import _model_json

        text = _model_json(
            {"ok": True, "data": {"title": "بازیابی ترکیبی متون علمی فارسی", "note": "机器学习"}}
        )
        self.assertIn("بازیابی ترکیبی", text)
        self.assertIn("机器学习", text)
        self.assertNotIn("\\u06", text)
        self.assertNotIn("\\u673a", text)

    def test_handler_rejects_missing_session(self) -> None:
        handler = self.ctx.tools["research_get_run_context"]["handler"]
        result = json.loads(handler({}, session_id=None))
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"]["code"], "NO_SESSION")

    def test_handler_posts_session_and_args_to_gateway(self) -> None:
        server = HTTPServer(("127.0.0.1", 0), GatewayHandler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            port = server.server_address[1]
            os.environ["RESEARCHFLOW_TOOL_GATEWAY_URL"] = f"http://127.0.0.1:{port}"
            os.environ["RESEARCHFLOW_TOOL_GATEWAY_TOKEN"] = "rf1.test.token"
            handler = self.ctx.tools["research_get_run_context"]["handler"]
            result = json.loads(handler({}, session_id="session-123", tool_call_id="call-abc"))
            self.assertEqual(result, {"hello": "world"})
            captured = GatewayHandler.captured
            self.assertEqual(captured["path"], "/research.get_run_context")
            self.assertEqual(captured["authorization"], "Bearer rf1.test.token")
            self.assertEqual(captured["body"]["session_id"], "session-123")
            self.assertEqual(captured["body"]["args"], {})
            self.assertEqual(captured["body"]["hermes_tool_call_id"], "call-abc")
        finally:
            server.shutdown()
            server.server_close()
            os.environ.pop("RESEARCHFLOW_TOOL_GATEWAY_URL", None)
            os.environ.pop("RESEARCHFLOW_TOOL_GATEWAY_TOKEN", None)

    def test_real_hermes_plugin_context_when_installed(self) -> None:
        try:
            from agent.memory_provider import MemoryProvider  # noqa: F401
            from hermes_cli.plugins_context import PluginContext  # noqa: F401
        except Exception:
            self.skipTest("Pinned Hermes runtime is not installed in this environment")
        # Importing the real ABC must succeed and the stub must satisfy it.
        self.assertTrue(issubclass(ResearchFlowMemoryProvider, MemoryProvider))


if __name__ == "__main__":
    unittest.main()
