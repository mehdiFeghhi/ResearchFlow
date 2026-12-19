"""Static regression checks for backup.sh edge cases.

An existing but empty AGENT_SANDBOX_ROOT must still produce a valid backup
artifact; the Python Hermes-home collector needs its destination directory
created before it writes homes-manifest.json.
"""
from __future__ import annotations

import pathlib
import unittest

SCRIPT = pathlib.Path(__file__).with_name("backup.sh")


class BackupScriptTests(unittest.TestCase):
    def test_hermes_home_manifest_destination_is_created_for_empty_root(self) -> None:
        text = SCRIPT.read_text(encoding="utf-8")
        self.assertIn('dest.mkdir(parents=True, exist_ok=True)', text)
        marker = '(dest / "homes-manifest.json").write_text'
        self.assertIn(marker, text)
        self.assertLess(
            text.index('dest.mkdir(parents=True, exist_ok=True)'),
            text.index(marker),
            "destination directory must be created before writing homes-manifest.json",
        )


if __name__ == "__main__":
    unittest.main()
