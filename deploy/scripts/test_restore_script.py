"""Regression checks for restore-verify.sh connection and safety behavior.

The shell script is exercised without a live PostgreSQL server for the safety
guards; the connection-string check guards against regressing to libpq's
default local socket/port instead of the DATABASE_URL in the env file.
"""
from __future__ import annotations

import pathlib
import subprocess
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).with_name("restore-verify.sh")
REPO = SCRIPT.parents[2]


class RestoreVerifyScriptTests(unittest.TestCase):
    def test_postgres_commands_use_the_env_file_connection(self) -> None:
        text = SCRIPT.read_text(encoding="utf-8")
        self.assertIn('POSTGRES_URL="${SQL_BASE}/postgres"', text)
        self.assertIn('TARGET_URL="${SQL_BASE}/${TARGET_DB}"', text)
        self.assertIn('psql "$POSTGRES_URL"', text)
        self.assertIn('-d "$TARGET_URL"', text)
        self.assertIn('["psql", target_url, "-Atc", query]', text)
        for forbidden in (
            "psql -d postgres",
            'psql -d "$TARGET_DB"',
            'createdb "$TARGET_DB"',
            'dropdb "$TARGET_DB"',
        ):
            self.assertNotIn(forbidden, text)

    def test_refuses_live_database_target_before_connecting(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            backup = root / "backup"
            backup.mkdir()
            (backup / "manifest.json").write_text(
                '{"encryption":"none","artifacts":[],"counts":{}}', encoding="utf-8"
            )
            env_file = root / "production.env"
            env_file.write_text(
                "\n".join(
                    [
                        "DATABASE_URL=postgresql://user:pass@127.0.0.1:25432/live_db?schema=public",
                        "S3_BUCKET=live-bucket",
                        "",
                    ]
                ),
                encoding="utf-8",
            )
            result = subprocess.run(
                [
                    "bash",
                    str(SCRIPT),
                    "--env-file",
                    str(env_file),
                    "--backup",
                    str(backup),
                    "--target-db",
                    "live_db",
                    "--target-bucket",
                    "restore-bucket",
                ],
                cwd=REPO,
                text=True,
                capture_output=True,
                timeout=30,
            )
            self.assertEqual(result.returncode, 2, result.stderr)
            self.assertIn("refusing to restore over the live database", result.stderr)

    def test_refuses_invalid_target_database_identifier(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            backup = root / "backup"
            backup.mkdir()
            (backup / "manifest.json").write_text(
                '{"encryption":"none","artifacts":[],"counts":{}}', encoding="utf-8"
            )
            env_file = root / "production.env"
            env_file.write_text(
                "DATABASE_URL=postgresql://user:pass@127.0.0.1:25432/live_db?schema=public\n"
                "S3_BUCKET=live-bucket\n",
                encoding="utf-8",
            )
            result = subprocess.run(
                [
                    "bash",
                    str(SCRIPT),
                    "--env-file",
                    str(env_file),
                    "--backup",
                    str(backup),
                    "--target-db",
                    'restore_verify"; DROP DATABASE live_db; --',
                    "--target-bucket",
                    "restore-bucket",
                ],
                cwd=REPO,
                text=True,
                capture_output=True,
                timeout=30,
            )
            self.assertEqual(result.returncode, 2, result.stderr)
            self.assertIn("refusing invalid --target-db", result.stderr)


if __name__ == "__main__":
    unittest.main()
