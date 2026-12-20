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
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

MODULE_PATH = pathlib.Path(__file__).with_name("healthcheck.py")
spec = importlib.util.spec_from_file_location("healthcheck", MODULE_PATH)
healthcheck = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(healthcheck)

# Clearly fake, non-production fixture values used only in memory.
TEST_KEY_ID = "fixture-id-0001"
TEST_KEY_VALUE = "fixture-signing-material-0001"
FIXED_NOW = healthcheck.datetime.datetime(2026, 12, 20, 12, 0, 0, tzinfo=healthcheck.datetime.timezone.utc)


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


class RedirectTargetHandler(BaseHTTPRequestHandler):
    """Second local origin that must never be contacted by a probe."""

    requests: list[dict] = []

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
        self._send(200, json.dumps({"status": "ok"}).encode(), {"Content-Type": "application/json"})

    def do_HEAD(self) -> None:  # noqa: N802
        self._record()
        self._send(200)


class RedirectSourceHandler(BaseHTTPRequestHandler):
    """First local origin returning a 3xx with a cross-origin Location."""

    requests: list[dict] = []
    status = 302
    location = ""
    extra_headers: dict[str, str] = {}

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return

    def _record(self) -> None:
        self.__class__.requests.append({
            "method": self.command,
            "path": self.path,
            "headers": {k.lower(): v for k, v in self.headers.items()},
        })

    def _send(self, status: int, headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _handle(self) -> None:
        self._record()
        headers = {"Location": self.__class__.location}
        headers.update(self.__class__.extra_headers)
        self._send(self.__class__.status, headers=headers)

    do_GET = _handle
    do_HEAD = _handle


@contextlib.contextmanager
def local_server(handler_cls):
    handler_cls.requests = []
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}", server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


@contextlib.contextmanager
def fake_s3_server():
    with local_server(FakeS3Handler) as (endpoint, server):
        FakeS3Handler.minio_status = 404
        yield endpoint, server


def s3_env(endpoint: str, bucket: str = "paper-pdfs", **overrides: str) -> dict[str, str]:
    env = {
        "S3_ENDPOINT": endpoint,
        "S3_REGION": "us-east-1",
        "S3_BUCKET": bucket,
        "S3_ACCESS_KEY_ID": TEST_KEY_ID,
        "S3_SECRET_ACCESS_KEY": TEST_KEY_VALUE,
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


def write_plain_env_file(directory: str, values: dict[str, str]) -> pathlib.Path:
    path = pathlib.Path(directory) / "production.env"
    path.write_text("\n".join(f"{key}={value}" for key, value in values.items()) + "\n")
    return path


class EnvFileTests(unittest.TestCase):
    def test_load_env_parses_comments_quotes_and_plain_configuration(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "production.env"
            path.write_text(
                "\n".join([
                    "# deployment configuration",
                    "S3_REGION=\"eu-west-1\"",
                    "S3_FORCE_PATH_STYLE='false'",
                    "MINIO_HEALTHCHECK=true",
                    "S3_BUCKET=paper-pdfs",
                ]) + "\n"
            )
            loaded = healthcheck.load_env(path)
            self.assertEqual(loaded["S3_REGION"], "eu-west-1")
            self.assertEqual(loaded["S3_FORCE_PATH_STYLE"], "false")
            self.assertEqual(loaded["MINIO_HEALTHCHECK"], "true")
            self.assertEqual(loaded["S3_BUCKET"], "paper-pdfs")

    def test_load_env_missing_file_is_configuration_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(healthcheck.HealthcheckConfigError):
                healthcheck.load_env(pathlib.Path(tmp) / "missing.env")


class S3RequestSigningTests(unittest.TestCase):
    def test_path_style_request_uses_sigv4_and_bucket_path(self) -> None:
        config = healthcheck.parse_s3_config(s3_env("http://127.0.0.1:9000"))
        assert config is not None
        request = healthcheck.build_s3_head_bucket_request(config, now=FIXED_NOW)
        self.assertEqual(request.get_method(), "HEAD")
        self.assertEqual(request.full_url, "http://127.0.0.1:9000/paper-pdfs")
        self.assertEqual(request.get_header("Host"), "127.0.0.1:9000")
        auth = request.get_header("Authorization")
        self.assertTrue(auth.startswith("AWS4-HMAC-SHA256 Credential="))
        self.assertIn(f"Credential={TEST_KEY_ID}/20261220/us-east-1/s3/aws4_request", auth)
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
        request = healthcheck.build_s3_head_bucket_request(config, now=FIXED_NOW)
        self.assertEqual(request.full_url, "https://paper-pdfs.s3.example.test/")
        self.assertEqual(request.get_header("Host"), "paper-pdfs.s3.example.test")
        self.assertIn("/eu-west-1/s3/aws4_request", request.get_header("Authorization"))

    def test_sigv4_signature_matches_known_answer_vectors(self) -> None:
        # Vectors independently computed with botocore 1.45.5 SigV4Auth.
        cases = [
            (
                s3_env("http://127.0.0.1:9000"),
                "http://127.0.0.1:9000/paper-pdfs",
                "127.0.0.1:9000",
                "806ae88bd048e455d1d551a5ed571315803883e24e6a79dbd6649c39f78d0bea",
            ),
            (
                s3_env("https://s3.example.test", S3_FORCE_PATH_STYLE="false"),
                "https://paper-pdfs.s3.example.test/",
                "paper-pdfs.s3.example.test",
                "1d9bcefafb0f959335a2d8aa43010fd60f961bdf1bc3c513c04da802c6e4a262",
            ),
        ]
        for env, expected_url, expected_host, expected_signature in cases:
            config = healthcheck.parse_s3_config(env)
            assert config is not None
            request = healthcheck.build_s3_head_bucket_request(config, now=FIXED_NOW)
            self.assertEqual(request.full_url, expected_url)
            self.assertEqual(request.get_header("Host"), expected_host)
            auth = request.get_header("Authorization")
            self.assertIn(f"Signature={expected_signature}", auth)

    def test_path_style_ipv6_endpoint_uses_bracketed_host(self) -> None:
        config = healthcheck.parse_s3_config(s3_env("http://[::1]:9000"))
        assert config is not None
        request = healthcheck.build_s3_head_bucket_request(config, now=FIXED_NOW)
        self.assertEqual(request.full_url, "http://[::1]:9000/paper-pdfs")
        self.assertEqual(request.get_header("Host"), "[::1]:9000")
        self.assertIn(
            "Signature=485c5d3308fe6fc8eba3cf4c9a48e1db40f6a7cbde8c1fd57323f899c05dcf3e",
            request.get_header("Authorization"),
        )

        default_port = healthcheck.parse_s3_config(s3_env("http://[::1]"))
        assert default_port is not None
        default_request = healthcheck.build_s3_head_bucket_request(default_port, now=FIXED_NOW)
        self.assertEqual(default_request.full_url, "http://[::1]/paper-pdfs")
        self.assertEqual(default_request.get_header("Host"), "[::1]")
        self.assertIn(
            "Signature=9baae2c9d89d83be2764c99be40b23c9cdeb623d8f2c3f257841dde1f2e5c3b8",
            default_request.get_header("Authorization"),
        )

    def test_virtual_hosted_ipv6_endpoint_is_rejected_explicitly(self) -> None:
        with self.assertRaises(healthcheck.HealthcheckConfigError) as raised:
            healthcheck.parse_s3_config(
                s3_env("http://[::1]:9000", S3_FORCE_PATH_STYLE="false")
            )
        self.assertIn("IPv6", str(raised.exception))

        config = {
            "endpoint": "http://[::1]:9000",
            "region": "us-east-1",
            "bucket": "paper-pdfs",
            "access_key_id": TEST_KEY_ID,
            "secret_access_key": TEST_KEY_VALUE,
            "force_path_style": False,
        }
        with self.assertRaises(ValueError):
            healthcheck.build_s3_head_bucket_request(config, now=FIXED_NOW)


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

    def test_redirects_with_location_are_not_followed_or_forwarded(self) -> None:
        with local_server(RedirectTargetHandler) as (target_endpoint, _target), \
                local_server(RedirectSourceHandler) as (source_endpoint, _source):
            for status in (301, 302, 303, 307, 308):
                RedirectSourceHandler.status = status
                RedirectSourceHandler.location = f"{target_endpoint}/redirected-bucket"
                RedirectSourceHandler.extra_headers = {}
                RedirectSourceHandler.requests = []
                RedirectTargetHandler.requests = []
                config = healthcheck.parse_s3_config(s3_env(source_endpoint))
                assert config is not None
                ok, detail, category = healthcheck.probe_s3_bucket(config, timeout=2)
                self.assertFalse(ok)
                self.assertEqual(category, "misconfigured")
                self.assertIn(f"HTTP {status}", detail)
                self.assertIn("redirect not followed", detail)
                # The redirect target must never be contacted, so neither the
                # SigV4 Authorization header nor x-amz-* headers can be forwarded.
                self.assertEqual(RedirectTargetHandler.requests, [])
                self.assertEqual(len(RedirectSourceHandler.requests), 1)
                source_request = RedirectSourceHandler.requests[0]
                self.assertEqual(source_request["method"], "HEAD")
                self.assertTrue(
                    source_request["headers"].get("authorization", "").startswith(
                        "AWS4-HMAC-SHA256 Credential="
                    )
                )
                self.assertIn("x-amz-content-sha256", source_request["headers"])

    def test_http_json_does_not_follow_redirects_or_forward_api_key(self) -> None:
        with local_server(RedirectTargetHandler) as (target_endpoint, _target), \
                local_server(RedirectSourceHandler) as (source_endpoint, _source):
            for status in (301, 302, 303, 307, 308):
                RedirectSourceHandler.status = status
                RedirectSourceHandler.location = f"{target_endpoint}/collections"
                RedirectSourceHandler.extra_headers = {}
                RedirectSourceHandler.requests = []
                RedirectTargetHandler.requests = []
                code, body = healthcheck.http_json(
                    f"{source_endpoint}/collections",
                    headers={"api-key": "fixture-api-key"},
                    timeout=2,
                )
                self.assertEqual(code, status)
                self.assertIsNone(body)
                self.assertEqual(RedirectTargetHandler.requests, [])
                self.assertEqual(len(RedirectSourceHandler.requests), 1)
                source_request = RedirectSourceHandler.requests[0]
                self.assertEqual(source_request["method"], "GET")
                self.assertEqual(source_request["headers"].get("api-key"), "fixture-api-key")

    def test_invalid_s3_configuration_is_rejected(self) -> None:
        with self.assertRaises(healthcheck.HealthcheckConfigError):
            healthcheck.parse_s3_config({"S3_ENDPOINT": "not-a-url", "S3_ACCESS_KEY_ID": "a", "S3_SECRET_ACCESS_KEY": "b"})
        with self.assertRaises(healthcheck.HealthcheckConfigError):
            healthcheck.parse_s3_config({"S3_ENDPOINT": "http://[::1", "S3_ACCESS_KEY_ID": "a", "S3_SECRET_ACCESS_KEY": "b"})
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
        self.assertNotIn(TEST_KEY_VALUE, detail)
        self.assertNotIn(TEST_KEY_ID, detail)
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

    def test_qdrant_redirect_is_not_healthy_and_target_is_not_contacted(self) -> None:
        with fake_s3_server() as (endpoint, _server), \
                local_server(RedirectTargetHandler) as (target_endpoint, _target), \
                local_server(RedirectSourceHandler) as (source_endpoint, _source):
            RedirectSourceHandler.status = 302
            RedirectSourceHandler.location = f"{target_endpoint}/collections"
            RedirectSourceHandler.extra_headers = {}
            RedirectTargetHandler.requests = []
            env = s3_env(endpoint, QDRANT_URL=source_endpoint, QDRANT_API_KEY="fixture-api-key")
            checks = healthcheck.run_checks(args_for(endpoint), env)
            by_name = {item["name"]: item for item in checks}
            self.assertFalse(by_name["qdrant"]["ok"])
            self.assertIn("HTTP 302", by_name["qdrant"]["detail"])
            self.assertEqual(RedirectTargetHandler.requests, [])

    def test_main_exit_codes_and_credential_redaction(self) -> None:
        with fake_s3_server() as (endpoint, _server), tempfile.TemporaryDirectory() as tmp:
            env_path = pathlib.Path(tmp) / "production.env"
            with mock.patch.object(healthcheck, "load_env", return_value=s3_env(endpoint)):
                stdout = io.StringIO()
                with contextlib.redirect_stdout(stdout):
                    healthcheck.main(["--env-file", str(env_path), "--app-url", endpoint, "--skip-systemd"])
            payload = json.loads(stdout.getvalue())
            self.assertTrue(payload["ok"])
            self.assertEqual(payload["failures"], [])
            serialized = stdout.getvalue()
            self.assertNotIn(TEST_KEY_VALUE, serialized)
            self.assertNotIn(TEST_KEY_ID, serialized)
            self.assertNotIn("Authorization", serialized)
            self.assertNotIn("X-Amz-Signature", serialized)

            forbidden_env = s3_env(endpoint, bucket="forbidden-bucket")
            with mock.patch.object(healthcheck, "load_env", return_value=forbidden_env):
                stdout = io.StringIO()
                with contextlib.redirect_stdout(stdout):
                    with self.assertRaises(SystemExit) as failed_exit:
                        healthcheck.main(["--env-file", str(env_path), "--app-url", endpoint, "--skip-systemd"])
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
