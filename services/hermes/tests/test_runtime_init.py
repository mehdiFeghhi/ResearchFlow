"""Contract tests for the Hermes sandbox initializer.

Run with:
    python3.12 -m unittest discover -s services/hermes/tests -v
"""
from __future__ import annotations

import importlib.util
import os
import pathlib
import tempfile
import unittest

MODULE_PATH = pathlib.Path(__file__).resolve().parents[1] / "runtime_init.py"
SPEC = importlib.util.spec_from_file_location("rf_runtime_init", MODULE_PATH)
assert SPEC and SPEC.loader
runtime_init = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(runtime_init)


class RuntimeInitTests(unittest.TestCase):
    def test_baseline_enables_only_researchflow_plugin(self) -> None:
        os.environ["RESEARCHFLOW_LLM_BASE_URL"] = "http://127.0.0.1:3000/llm/v1"
        os.environ["HERMES_MAX_TURNS"] = "9"
        config = runtime_init.baseline_config()
        self.assertIn("max_turns: 9", config)
        self.assertIn("plugins:", config)
        self.assertIn("enabled:\n    - researchflow_hermes", config)
        self.assertIn("platform_toolsets:\n  api_server:\n    - researchflow", config)
        self.assertIn("memory_enabled: false", config)
        self.assertIn("user_profile_enabled: false", config)
        for toolset in ("terminal", "browser", "file", "code_execution", "mcp"):
            self.assertIn(f"- {toolset}", config)

    def test_main_copies_plugin_and_writes_provider_profile(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            source = root / "source"
            source.mkdir()
            (source / "__init__.py").write_text("def register(ctx): pass\n")
            (source / "plugin.yaml").write_text("name: researchflow_hermes\n")
            old = (
                runtime_init.HOME,
                runtime_init.PLUGIN_SOURCE,
                runtime_init.PLUGIN_DEST,
                runtime_init.PROVIDER_DIR,
            )
            runtime_init.HOME = root / "home"
            runtime_init.PLUGIN_SOURCE = source
            runtime_init.PLUGIN_DEST = runtime_init.HOME / "plugins" / "researchflow_hermes"
            runtime_init.PROVIDER_DIR = runtime_init.HOME / "plugins" / "model-providers" / "researchflow"
            try:
                runtime_init.main()
                self.assertTrue((runtime_init.PLUGIN_DEST / "plugin.yaml").is_file())
                self.assertTrue((runtime_init.PROVIDER_DIR / "__init__.py").is_file())
                self.assertIn("register_provider", (runtime_init.PROVIDER_DIR / "__init__.py").read_text())
                self.assertTrue((runtime_init.HOME / "config.yaml").is_file())
            finally:
                (
                    runtime_init.HOME,
                    runtime_init.PLUGIN_SOURCE,
                    runtime_init.PLUGIN_DEST,
                    runtime_init.PROVIDER_DIR,
                ) = old


if __name__ == "__main__":
    unittest.main()
