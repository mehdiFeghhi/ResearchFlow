"""Consistency tests for the canonical Hermes runtime manifest and pinned artifacts."""
from __future__ import annotations

import hashlib
import importlib.util
import json
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
MANIFEST_PATH = ROOT / "services/hermes/runtime-manifest.json"
LOCK_PATH = ROOT / "services/hermes/runtime-image.lock.json"
PLUGIN_DIR = ROOT / "services/hermes-plugin"


def load_build_script():
    path = ROOT / "services/hermes/build-oci-image.py"
    spec = importlib.util.spec_from_file_location("rf_build_oci_image", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class RuntimeManifestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        cls.lock = json.loads(LOCK_PATH.read_text(encoding="utf-8"))

    def test_plugin_pyproject_and_manifest_are_consistent(self) -> None:
        pyproject = (PLUGIN_DIR / "pyproject.toml").read_text(encoding="utf-8")
        version_match = re.search(r'^version\s*=\s*"([^"]+)"', pyproject, flags=re.M)
        self.assertIsNotNone(version_match)
        version = version_match.group(1)
        self.assertEqual(version, "1.4.0")
        plugin_yaml = (PLUGIN_DIR / "researchflow_hermes/plugin.yaml").read_text(encoding="utf-8")
        yaml_version = re.search(r"^version:\s*(\S+)\s*$", plugin_yaml, flags=re.M)
        self.assertIsNotNone(yaml_version)
        self.assertEqual(yaml_version.group(1), version)
        tools = re.findall(r"^  -\s+(research_[a-z0-9_]+)\s*$", plugin_yaml, flags=re.M)
        self.assertEqual(len(tools), len(set(tools)))
        self.assertEqual(len(tools), self.manifest["plugin"]["expectedToolCount"])
        self.assertEqual(self.manifest["plugin"]["expectedToolCount"], 36)

    def test_build_script_validates_the_current_plugin(self) -> None:
        build = load_build_script()
        version, tools = build.validate_plugin(PLUGIN_DIR)
        self.assertEqual(version, "1.4.0")
        self.assertEqual(len(tools), 36)
        self.assertEqual(build.DEFAULT_IMAGE_TAG, self.manifest["image"]["tag"])

    def test_image_lock_matches_manifest_plugin_and_manifest_hash(self) -> None:
        manifest = self.manifest
        lock = self.lock
        self.assertEqual(lock["image"], f"{manifest['image']['repository']}:{manifest['image']['tag']}")
        self.assertEqual(lock["tag"], manifest["image"]["tag"])
        self.assertEqual(lock["hermes"]["commit"], manifest["upstream"]["commit"])
        self.assertEqual(lock["hermes"]["version"], manifest["upstream"]["version"])
        self.assertEqual(lock["plugin"]["name"], manifest["plugin"]["package"])
        self.assertEqual(lock["plugin"]["toolCount"], manifest["plugin"]["expectedToolCount"])
        self.assertEqual(lock["plugin"]["version"], "1.4.0")
        self.assertEqual(lock["python_version"], manifest["runtime"]["pythonVersion"])
        self.assertEqual(lock["sandbox_uid"], manifest["runtime"]["sandboxUid"])
        expected_hash = hashlib.sha256(MANIFEST_PATH.read_bytes()).hexdigest()
        self.assertEqual(lock["runtime_manifest_sha256"], expected_hash)
        for field in ("manifest_digest", "index_digest", "config_digest", "layer_digest"):
            self.assertRegex(lock[field], r"^sha256:[0-9a-f]{64}$")
        self.assertRegex(lock["archive_sha256"], r"^[0-9a-f]{64}$")

    def test_env_templates_and_operator_docs_pin_the_locked_image(self) -> None:
        digest = self.lock["manifest_digest"]
        tag = self.manifest["image"]["tag"]
        env_example = (ROOT / ".env.example").read_text(encoding="utf-8")
        prod_env = (ROOT / "deploy/env/production.env.example").read_text(encoding="utf-8")
        self.assertIn(f'# Digest of researchflow/hermes-agent:{tag}', env_example)
        self.assertIn(f'AGENT_OCI_IMAGE_DIGEST="{digest}"', env_example)
        self.assertIn(f'# Digest of researchflow/hermes-agent:{tag}', prod_env)
        self.assertIn(f"AGENT_OCI_IMAGE_DIGEST={digest}", prod_env)
        self.assertIn(f"researchflow/hermes-agent:{tag}", env_example)
        self.assertIn(f"researchflow/hermes-agent:{tag}", prod_env)
        # Operator guides must not retain the stale plugin/image description.
        for rel in ("docs/architecture/HERMES-OCI-OPERATIONS.md", "docs/architecture/PRODUCTION-DEPLOYMENT.md"):
            text = (ROOT / rel).read_text(encoding="utf-8")
            self.assertIn(digest, text, rel)
            self.assertIn(tag, text, rel)
            self.assertIn("1.4.0", text, rel)
            self.assertNotIn("1.1.0", text, rel)
            self.assertNotIn("1.0.0-rf.3", text, rel)

    def test_dockerfile_defaults_match_manifest(self) -> None:
        dockerfile = (ROOT / "services/hermes/Dockerfile").read_text(encoding="utf-8")
        commit_match = re.search(r"^ARG HERMES_COMMIT=([0-9a-f]{40})$", dockerfile, flags=re.M)
        self.assertIsNotNone(commit_match)
        self.assertEqual(commit_match.group(1), self.manifest["upstream"]["commit"])
        source_match = re.search(r"^ARG HERMES_SOURCE_URL=(\S+)$", dockerfile, flags=re.M)
        self.assertIsNotNone(source_match)
        self.assertTrue(source_match.group(1).endswith(self.manifest["upstream"]["commit"]))
        self.assertIn("1.0.0-rf.4", dockerfile)

    def test_typescript_agent_config_imports_the_single_manifest(self) -> None:
        config = (ROOT / "apps/web/lib/agent/config.ts").read_text(encoding="utf-8")
        self.assertIn("services/hermes/runtime-manifest.json", config)
        self.assertNotIn("2e0157dd930767521e3f9ed1a7f61a7b59a0576d", config)


if __name__ == "__main__":
    unittest.main()
