"""Regression tests for deploy/scripts/healthcheck.py.

The generic storage probe is tested against deterministic local HTTP servers
that implement S3 `HeadBucket` semantics (including Moto-like path-style
responses). These tests do not claim live AWS verification.
"""
from __future__ import annotations

import argparse
import contextlib
import importlib.util
import io
import json
import pathlib
import socket
import tempfile
import threading
import time
import unittest
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODULE_PATH = pathlib.Path(__file__).with_name("healthcheck.py")
spec = importlib.util.spec_from_file_location("healthcheck", MODULE_PATH)
healthcheck = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(healthcheck)

SECRET = "super-secret-access-key-123456"
ACCESS_KEY = "AKIAEXAMPLEKEY123"


class FakeS3Handler(BaseHTTPRequestHandler):
    requests: list[dict] = []
    minio_status = 404

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return

    def _record(self) -> None:
        self.__class__.requests.append({
            "method": self.command,
            "path": self.path,
            "headers": {k.lower(): v for k, v in self.headers.items()},
        })

    def _send(self, status: int, body: bytes = b"", headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD" and body:
            self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        self._record()
        if self.path == "/api/health":
            self._send(200, json.dumps({"status": "ok"}).encode(), {"Content-Type": "application/json"})
        elif self.path == "/minio/health/ready":
            self._send(self.__class__.minio_status)
        else:
            self._send(404)

    def do_HEAD(self) -> None:  # noqa: N802
        self._record()
        if self.path == "/paper-pdfs":
            self._send(200)
        elif self.path == "/missing-bucket":
            self._send(404)
        elif self.path == "/forbidden-bucket":
            self._send(403)
        elif self.path == "/unauthorized-bucket":
            self._send(401)
        elif self.path == "/unavailable-bucket":
            self._send(503)
        elif self.path == "/redirect-bucket":
            self._send(301, headers={"x-amz-bucket-region": "eu-west-2"})
        elif self.path == "/bad-request-bucket":
            self._send(400)
        elif self.path == "/slow-bucket":
            time.sleep(0.8)
            self._send(200)
        else:
            self._send(404)


@contextlib.contextmanager
def fake_s3_server():
    FakeS3Handler.requests = []
    FakeS3Handler.minio_status = 404
    server = ThreadingHTTPServer(("127.0.0.1", 0), FakeS3Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}", server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def s3_env(endpoint: str, bucket: str = "paper-pdfs", **overrides: str) -> dict[str, str]:
    env = {
        "S3_ENDPOINT": endpoint,
        "S3_REGION": "us-east-1",
        "S3_BUCKET": bucket,
        "S3_ACCESS_KEY_ID": ACCESS_KEY,
        "S3_SECRET_ACCESS_KEY": SECRET,
        "S3_FORCE_PATH_STYLE": "true",
    }
    env.update(overrides)
    return env


def args_for(app_url: str, **overrides) -> argparse.Namespace:
    values = {
        "app_url": app_url,
        "worker_unit": "researchflow-worker.service",
        "skip_systemd": True,
        "sandbox_root": "",
        "minio_readiness": False,
        "s3_timeout": 2.0,
        "minio_timeout": 1.0,
    }
    values.update(overrides)
    return argparse.Namespace(**values)


def write_env_file(directory: str, env: dict[str, str]) -> pathlib.Path:
    path = pathlib.Path(directory) / "production.env"
    path.write_text("\n".join(f"{key}={value}" for key, value in env.items()) + "\n")
    return path


class S3RequestSigningTests(unittest.TestCase):
    def test_path_style_request_uses_sigv4_and_bucket_path(self) -> None:
        config = healthcheck.parse_s3_config(s3_env("http://127.0.0.1:9000"))
        assert config is not None
        request = healthcheck.build_s3_head_bucket_request(
            config,
            now=healthcheck.datetime.datetime(2026, 12, 20, 12, 0, 0, tzinfo=healthcheck.datetime.timezone.utc),
        )
        self.assertEqual(request.get_method(), "HEAD")
        self.assertEqual(request.full_url, "http://127.0.0.1:9000/paper-pdfs")
        self.assertEqual(request.get_header("Host"), "127.0.0.1:9000")
        auth = request.get_header("Authorization")
        self.assertTrue(auth.startswith("AWS4-HMAC-SHA256 Credential="))
        self.assertIn(f"Credential={ACCESS_KEY}/20261220/us-east-1/s3/aws4_request", auth)
        self.assertIn("SignedHeaders=host;x-amz-content-sha256;x-amz-date", auth)
        self.assertEqual(request.get_header("X-amz-date"), "20261220T120000Z")
        self.assertEqual(
            request.get_header("X-amz-content-sha256"),
            healthcheck.hashlib.sha256(b"").hexdigest(),
        )

    def test_virtual_hosted_style_and_region_are_respected(self) -> None:
        config = healthcheck.parse_s3_config(
            s3_env("https://s3.example.test", S3_FORCE_PATH_STYLE="false", S3_REGION="eu-west-1")
        )
        assert config is not None
        request = healthcheck.build_s3_head_bucket_request(
            config,
            now=healthcheck.datetime.datetime(2026, 12, 20, 12, 0, 0, tzinfo=healthcheck.datetime.timezone.utc),
        )
        self.assertEqual(request.full_url, "https://paper-pdfs.s3.example.test/")
        self.assertEqual(request.get_header("Host"), "paper-pdfs.s3.example.test")
        self.assertIn("/eu-west-1/s3/aws4_request", request.get_header("Authorization"))


class S3ProbeTests(unittest.TestCase):
    def test_healthy_aws_compatible_response(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            config = healthcheck.parse_s3_config(s3_env(endpoint))
            assert config is not None
            ok, detail, category = healthcheck.probe_s3_bucket(config)
            self.assertTrue(ok)
            self.assertEqual(detail, "HTTP 200 HeadBucket")
            self.assertEqual(category, "healthy")

    def test_healthy_minio_and_moto_style_endpoint_without_minio_health_path(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            config = healthcheck.parse_s3_config(s3_env(endpoint))
            assert config is not None
            ok, detail, category = healthcheck.probe_s3_bucket(config)
            self.assertTrue(ok)
            self.assertEqual(category, "healthy")
            paths = [entry["path"] for entry in FakeS3Handler.requests]
            self.assertIn("/paper-pdfs", paths)
            self.assertNotIn("/minio/health/ready", paths)

    def test_missing_bucket(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            config = healthcheck.parse_s3_config(s3_env(endpoint, bucket="missing-bucket"))
            assert config is not None
            ok, detail, category = healthcheck.probe_s3_bucket(config)
            self.assertFalse(ok)
            self.assertEqual(category, "bucket-missing")
            self.assertIn("HTTP 404", detail)

    def test_invalid_credentials_and_access_denied_are_auth_failures(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            for bucket, status in (("forbidden-bucket", 403), ("unauthorized-bucket", 401)):
                config = healthcheck.parse_s3_config(s3_env(endpoint, bucket=bucket))
                assert config is not None
                ok, detail, category = healthcheck.probe_s3_bucket(config)
                self.assertFalse(ok)
                self.assertEqual(category, "auth")
                self.assertIn(f"HTTP {status}", detail)

    def test_service_unavailable(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            config = healthcheck.parse_s3_config(s3_env(endpoint, bucket="unavailable-bucket"))
            assert config is not None
            ok, detail, category = healthcheck.probe_s3_bucket(config)
            self.assertFalse(ok)
            self.assertEqual(category, "unavailable")
            self.assertIn("HTTP 503", detail)

    def test_endpoint_misconfiguration_and_wrong_region(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            config = healthcheck.parse_s3_config(s3_env(endpoint, bucket="redirect-bucket"))
            assert config is not None
            ok, detail, category = healthcheck.probe_s3_bucket(config)
            self.assertFalse(ok)
            self.assertEqual(category, "misconfigured")
            self.assertIn("eu-west-2", detail)

            config = healthcheck.parse_s3_config(s3_env(endpoint, bucket="bad-request-bucket"))
            assert config is not None
            ok, detail, category = healthcheck.probe_s3_bucket(config)
            self.assertFalse(ok)
            self.assertEqual(category, "misconfigured")

    def test_invalid_s3_configuration_is_rejected(self) -> None:
        with self.assertRaises(healthcheck.HealthcheckConfigError):
            healthcheck.parse_s3_config({"S3_ENDPOINT": "not-a-url", "S3_ACCESS_KEY_ID": "a", "S3_SECRET_ACCESS_KEY": "b"})
        with self.assertRaises(healthcheck.HealthcheckConfigError):
            healthcheck.parse_s3_config({"S3_ENDPOINT": "http://user:pass@127.0.0.1:9000", "S3_ACCESS_KEY_ID": "a", "S3_SECRET_ACCESS_KEY": "b"})
        with self.assertRaises(healthcheck.HealthcheckConfigError):
            healthcheck.parse_s3_config({"S3_ENDPOINT": "http://127.0.0.1:9000"})
        self.assertIsNone(healthcheck.parse_s3_config({}))

    def test_timeout(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            config = healthcheck.parse_s3_config(s3_env(endpoint, bucket="slow-bucket"))
            assert config is not None
            ok, detail, category = healthcheck.probe_s3_bucket(config, timeout=0.1)
            self.assertFalse(ok)
            self.assertEqual(category, "timeout")
            self.assertIn("timed out", detail)

    def test_connection_refused_is_unavailable_and_redacted(self) -> None:
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        config = healthcheck.parse_s3_config(s3_env(f"http://127.0.0.1:{port}"))
        assert config is not None
        ok, detail, category = healthcheck.probe_s3_bucket(config, timeout=0.5)
        self.assertFalse(ok)
        self.assertEqual(category, "unavailable")
        self.assertNotIn(SECRET, detail)
        self.assertNotIn(ACCESS_KEY, detail)
        self.assertNotIn("Authorization", detail)


class HealthcheckIntegrationTests(unittest.TestCase):
    def test_generic_check_does_not_require_minio_endpoint(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            env = s3_env(endpoint)
            checks = healthcheck.run_checks(args_for(endpoint), env)
            by_name = {item["name"]: item for item in checks}
            self.assertTrue(by_name["s3"]["ok"])
            self.assertTrue(by_name["minio-readiness"]["ok"])
            self.assertFalse(by_name["minio-readiness"]["required"])
            self.assertIn("disabled", by_name["minio-readiness"]["detail"])
            self.assertNotIn("/minio/health/ready", [entry["path"] for entry in FakeS3Handler.requests])

    def test_minio_readiness_is_explicit_and_conditional(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            env = s3_env(endpoint)
            checks = healthcheck.run_checks(args_for(endpoint, minio_readiness=True), env)
            by_name = {item["name"]: item for item in checks}
            self.assertFalse(by_name["minio-readiness"]["ok"])
            self.assertTrue(by_name["minio-readiness"]["required"])

            FakeS3Handler.minio_status = 200
            checks = healthcheck.run_checks(args_for(endpoint, minio_readiness=True), env)
            by_name = {item["name"]: item for item in checks}
            self.assertTrue(by_name["minio-readiness"]["ok"])
            self.assertTrue(by_name["s3"]["ok"])

    def test_main_exit_codes_and_credential_redaction(self) -> None:
        with fake_s3_server() as (endpoint, _server), tempfile.TemporaryDirectory() as tmp:
            healthy = write_env_file(tmp, s3_env(endpoint))
            stdout = io.StringIO()
            with contextlib.redirect_stdout(stdout):
                healthcheck.main(["--env-file", str(healthy), "--app-url", endpoint, "--skip-systemd"])
            payload = json.loads(stdout.getvalue())
            self.assertTrue(payload["ok"])
            self.assertEqual(payload["failures"], [])
            serialized = stdout.getvalue()
            self.assertNotIn(SECRET, serialized)
            self.assertNotIn(ACCESS_KEY, serialized)
            self.assertNotIn("Authorization", serialized)
            self.assertNotIn("X-Amz-Signature", serialized)

            forbidden = write_env_file(tmp, s3_env(endpoint, bucket="forbidden-bucket"))
            stdout = io.StringIO()
            with contextlib.redirect_stdout(stdout):
                with self.assertRaises(SystemExit) as failed_exit:
                    healthcheck.main(["--env-file", str(forbidden), "--app-url", endpoint, "--skip-systemd"])
            self.assertEqual(failed_exit.exception.code, 1)
            payload = json.loads(stdout.getvalue())
            self.assertFalse(payload["ok"])
            self.assertEqual(payload["failures"], ["s3"])
            self.assertIn("auth", next(item for item in payload["checks"] if item["name"] == "s3")["category"])

            stdout = io.StringIO()
            stderr = io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                with self.assertRaises(SystemExit) as missing_exit:
                    healthcheck.main(["--env-file", str(pathlib.Path(tmp) / "missing.env"), "--skip-systemd"])
            self.assertEqual(missing_exit.exception.code, 2)

    def test_blob_only_deployment_does_not_require_s3(self) -> None:
        with fake_s3_server() as (endpoint, _server):
            env = {"BLOB_READ_WRITE_TOKEN": "blob-token-example"}
            checks = healthcheck.run_checks(args_for(endpoint), env)
            by_name = {item["name"]: item for item in checks}
            self.assertTrue(by_name["s3"]["ok"])
            self.assertFalse(by_name["s3"]["required"])
            self.assertEqual(by_name["s3"]["category"], "disabled")


if __name__ == "__main__":
    unittest.main()
