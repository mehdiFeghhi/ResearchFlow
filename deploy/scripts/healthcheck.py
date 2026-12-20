#!/usr/bin/env python3
"""M9-B.6 — single operational health probe for a ResearchFlow deployment.

Checks the application, S3-compatible object storage, optional MinIO readiness,
Qdrant, the embedding service, the worker unit and per-user Hermes sandbox
posture. Emits one JSON document and exits non-zero when a required component is
unhealthy.

    python3 deploy/scripts/healthcheck.py \
      --env-file /var/lib/researchflow/config/production.env

The generic object-storage probe is an authenticated, bucket-scoped S3
`HeadBucket` (signed with AWS Signature Version 4) using the same `S3_*`
configuration as the application. It works with AWS S3, MinIO, Moto and other
S3-compatible services; it does not require the MinIO-only
`/minio/health/ready` endpoint. A MinIO-specific readiness probe is available
only when explicitly requested with `--minio-readiness` or
`MINIO_HEALTHCHECK=true`.

The probe is read-only and never prints credentials, signed request URLs or
Authorization headers. It never follows HTTP redirects: a 3xx response is
classified as a misconfigured endpoint so SigV4 Authorization and API-key
headers cannot be forwarded to another origin and `HEAD` cannot be replayed as
`GET`. `--skip-systemd` is for container deployments where the worker is not a
user unit.

Exit codes:
  0  all required checks passed
  1  one or more required checks failed (the JSON document names them)
  2  invocation/configuration error (for example missing env file)
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import hmac
import json
import pathlib
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_S3_TIMEOUT_SECONDS = 5.0
DEFAULT_MINIO_TIMEOUT_SECONDS = 5.0


class HealthcheckConfigError(Exception):
    """Invocation/configuration problem that prevents a meaningful probe."""


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Refuse redirects so probe credentials never leave the configured origin.

    Returning ``None`` from ``redirect_request`` makes urllib raise
    ``HTTPError`` for the 3xx response instead of following ``Location``. This
    preserves the original HTTP method and prevents Authorization/api-key
    headers from being forwarded to another host.
    """

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001
        return None


_NO_REDIRECT_OPENER = urllib.request.build_opener(_NoRedirectHandler())


def load_env(path: pathlib.Path) -> dict[str, str]:
    if not path.is_file():
        raise HealthcheckConfigError(f"env file not found: {path}")
    env: dict[str, str] = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def http_json(url: str, headers: dict[str, str] | None = None, timeout: float = 5.0) -> tuple[int, dict | None]:
    request = urllib.request.Request(url, headers=headers or {})
    try:
        with _NO_REDIRECT_OPENER.open(request, timeout=timeout) as response:
            body = response.read()
            try:
                return response.status, json.loads(body)
            except json.JSONDecodeError:
                return response.status, None
    except urllib.error.HTTPError as error:
        code = error.code
        if 300 <= code < 400:
            try:
                error.close()
            except Exception:
                pass
            return code, None
        try:
            return code, json.loads(error.read())
        except Exception:
            return code, None
    except Exception as error:  # network/DNS/timeout
        return 0, {"error": str(error)}


def check(checks: list[dict], name: str, ok: bool, detail: str, required: bool = True,
          category: str | None = None) -> None:
    item: dict = {"name": name, "ok": ok, "required": required, "detail": detail}
    if category:
        item["category"] = category
    checks.append(item)


# ---------------------------------------------------------------------------
# Generic S3-compatible object-storage probe (authenticated HeadBucket)
# ---------------------------------------------------------------------------


def parse_s3_config(env: dict[str, str]) -> dict[str, object] | None:
    """Build the same S3 configuration the application uses.

    Returns None when no S3 variables are configured (a Vercel Blob-only
    deployment). Raises HealthcheckConfigError for incomplete configuration.
    """
    endpoint = env.get("S3_ENDPOINT", "").strip()
    access_key = env.get("S3_ACCESS_KEY_ID", "").strip()
    secret_key = env.get("S3_SECRET_ACCESS_KEY", "").strip()
    if not (endpoint or access_key or secret_key):
        return None
    if not (endpoint and access_key and secret_key):
        raise HealthcheckConfigError(
            "S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are all required"
        )
    try:
        parsed = urllib.parse.urlsplit(endpoint)
        hostname = parsed.hostname
    except ValueError as error:
        raise HealthcheckConfigError("S3_ENDPOINT must be an http(s) URL with a host") from error
    if parsed.scheme not in ("http", "https") or not hostname:
        raise HealthcheckConfigError("S3_ENDPOINT must be an http(s) URL with a host")
    if parsed.username or parsed.password:
        raise HealthcheckConfigError("S3_ENDPOINT must not embed credentials")
    force_path_style = env.get("S3_FORCE_PATH_STYLE", "true").strip().lower() != "false"
    if not force_path_style and ":" in hostname:
        raise HealthcheckConfigError(
            "S3 virtual-hosted-style requests are not supported for IPv6 endpoint "
            "literals; set S3_FORCE_PATH_STYLE=true"
        )
    return {
        "endpoint": endpoint.rstrip("/"),
        "region": env.get("S3_REGION", "us-east-1").strip() or "us-east-1",
        "bucket": env.get("S3_BUCKET", "paper-pdfs").strip() or "paper-pdfs",
        "access_key_id": access_key,
        "secret_access_key": secret_key,
        "force_path_style": force_path_style,
    }


def _sign(key: bytes, message: str) -> bytes:
    return hmac.new(key, message.encode("utf-8"), hashlib.sha256).digest()


def build_s3_head_bucket_request(
    config: dict[str, object],
    now: datetime.datetime | None = None,
) -> urllib.request.Request:
    """Create a SigV4-signed HEAD request for the configured bucket.

    Uses only the Python standard library so the deployed healthcheck has no
    third-party Python dependency. The signed headers and Authorization value
    are never logged or returned in the healthcheck JSON.
    """
    endpoint = str(config["endpoint"])
    region = str(config["region"])
    bucket = str(config["bucket"])
    access_key = str(config["access_key_id"])
    secret_key = str(config["secret_access_key"])
    force_path_style = bool(config["force_path_style"])

    parsed = urllib.parse.urlsplit(endpoint)
    base_path = parsed.path.rstrip("/")
    host = parsed.hostname or ""
    is_ipv6 = ":" in host and not host.startswith("[")
    # IPv6 literals must stay bracketed in both the URL authority and Host
    # header, and in the SigV4 canonical host header.
    host_literal = f"[{host}]" if is_ipv6 else host
    default_port = (
        (parsed.scheme == "http" and parsed.port == 80)
        or (parsed.scheme == "https" and parsed.port == 443)
    )
    if parsed.port is not None and not default_port:
        host_header = f"{host_literal}:{parsed.port}"
    else:
        host_header = host_literal

    encoded_bucket = urllib.parse.quote(bucket, safe="-_.~")
    if force_path_style:
        url_host = host_header
        canonical_path = f"{base_path}/{encoded_bucket}" or f"/{encoded_bucket}"
        netloc = host_header
        url = urllib.parse.urlunsplit((parsed.scheme, netloc, canonical_path, "", ""))
    else:
        if is_ipv6:
            raise ValueError(
                "S3 virtual-hosted-style requests are not supported for IPv6 endpoint "
                "literals; use path-style addressing"
            )
        url_host = f"{bucket}.{host_header}"
        canonical_path = base_path or "/"
        netloc = f"{bucket}.{host_header}"
        url = urllib.parse.urlunsplit((parsed.scheme, netloc, canonical_path, "", ""))

    timestamp = (now or datetime.datetime.now(datetime.timezone.utc)).strftime("%Y%m%dT%H%M%SZ")
    date_stamp = timestamp[:8]
    payload_hash = hashlib.sha256(b"").hexdigest()
    signed_headers = "host;x-amz-content-sha256;x-amz-date"
    canonical_headers = (
        f"host:{url_host}\n"
        f"x-amz-content-sha256:{payload_hash}\n"
        f"x-amz-date:{timestamp}\n"
    )
    canonical_request = "\n".join([
        "HEAD",
        canonical_path,
        "",
        canonical_headers,
        signed_headers,
        payload_hash,
    ])
    scope = f"{date_stamp}/{region}/s3/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        timestamp,
        scope,
        hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
    ])
    signing_key = _sign(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    signing_key = _sign(signing_key, region)
    signing_key = _sign(signing_key, "s3")
    signing_key = _sign(signing_key, "aws4_request")
    signature = hmac.new(signing_key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    authorization = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    headers = {
        "Host": url_host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": timestamp,
        "Authorization": authorization,
    }
    return urllib.request.Request(url, headers=headers, method="HEAD")


def probe_s3_bucket(
    config: dict[str, object],
    timeout: float = DEFAULT_S3_TIMEOUT_SECONDS,
) -> tuple[bool, str, str]:
    """Return (ok, safe_detail, category) for an authenticated HeadBucket."""
    try:
        request = build_s3_head_bucket_request(config)
    except Exception:
        return False, "S3 request could not be constructed (check S3 configuration)", "misconfigured"

    status: int | None = None
    response_headers: dict[str, str] = {}
    try:
        with _NO_REDIRECT_OPENER.open(request, timeout=timeout) as response:
            status = response.status
            response_headers = {key.lower(): value for key, value in response.headers.items()}
    except urllib.error.HTTPError as error:
        status = error.code
        response_headers = {key.lower(): value for key, value in error.headers.items()}
        try:
            error.close()
        except Exception:
            pass
    except (TimeoutError, socket.timeout):
        return False, "S3 HeadBucket timed out", "timeout"
    except urllib.error.URLError as error:
        if isinstance(error.reason, (TimeoutError, socket.timeout)):
            return False, "S3 HeadBucket timed out", "timeout"
        return False, "S3 endpoint is unreachable", "unavailable"
    except OSError:
        return False, "S3 endpoint is unreachable", "unavailable"

    if status == 200:
        return True, "HTTP 200 HeadBucket", "healthy"
    if status in (401, 403):
        return False, f"HTTP {status} authentication or authorization failed", "auth"
    if status == 404:
        return False, "HTTP 404 bucket not found or endpoint is not S3-compatible", "bucket-missing"
    if status in (301, 302, 303, 307, 308):
        bucket_region = response_headers.get("x-amz-bucket-region", "")
        redirect_note = " (redirect not followed)" if response_headers.get("location") else ""
        if bucket_region and re.fullmatch(r"[A-Za-z0-9-]{1,64}", bucket_region):
            return (
                False,
                f"HTTP {status} wrong region or endpoint (bucket region: {bucket_region}){redirect_note}",
                "misconfigured",
            )
        return False, f"HTTP {status} wrong region or endpoint{redirect_note}", "misconfigured"
    if status == 400:
        return False, "HTTP 400 endpoint misconfiguration or invalid request", "misconfigured"
    if status is not None and status >= 500:
        return False, f"HTTP {status} S3 service unavailable", "unavailable"
    return False, f"HTTP {status} unexpected S3 response", "unavailable"


def minio_readiness_url(env: dict[str, str]) -> str:
    configured = env.get("MINIO_HEALTHCHECK_URL", "").strip()
    if configured:
        return configured
    endpoint = env.get("S3_ENDPOINT", "").strip().rstrip("/")
    return f"{endpoint}/minio/health/ready" if endpoint else ""


def probe_minio_readiness(url: str, timeout: float = DEFAULT_MINIO_TIMEOUT_SECONDS) -> tuple[bool, str]:
    if not url:
        return False, "S3_ENDPOINT or MINIO_HEALTHCHECK_URL is not configured"
    status, _ = http_json(url, timeout=timeout)
    if status == 200:
        return True, "HTTP 200"
    if status == 0:
        return False, "MinIO readiness endpoint is unreachable"
    return False, f"HTTP {status}"


# ---------------------------------------------------------------------------
# Main health probe
# ---------------------------------------------------------------------------


def run_checks(args: argparse.Namespace, env: dict[str, str]) -> list[dict]:
    checks: list[dict] = []

    status, body = http_json(f"{args.app_url}/api/health")
    check(checks, "application", status == 200 and (body or {}).get("status") in ("ok", "degraded"),
          f"HTTP {status} status={(body or {}).get('status')}")

    # Generic S3-compatible storage check (AWS S3, MinIO, Moto, other S3 APIs).
    try:
        s3_config = parse_s3_config(env)
    except HealthcheckConfigError as error:
        s3_config = None
        check(checks, "s3", False, str(error), category="misconfigured")
    else:
        if s3_config is None:
            if env.get("BLOB_READ_WRITE_TOKEN", "").strip():
                check(
                    checks,
                    "s3",
                    True,
                    "S3 not configured (Vercel Blob backend)",
                    required=False,
                    category="disabled",
                )
            else:
                check(
                    checks,
                    "s3",
                    False,
                    "S3 storage is not configured (S3_ENDPOINT and credentials are missing)",
                    category="misconfigured",
                )
        else:
            ok, detail, category = probe_s3_bucket(s3_config, timeout=args.s3_timeout)
            check(checks, "s3", ok, detail, category=category)

    # MinIO-only readiness is opt-in: generic S3 endpoints do not implement it.
    minio_enabled = args.minio_readiness or env.get("MINIO_HEALTHCHECK", "").strip().lower() == "true"
    if minio_enabled:
        url = minio_readiness_url(env)
        ok, detail = probe_minio_readiness(url, timeout=args.minio_timeout)
        check(checks, "minio-readiness", ok, detail, required=True,
              category="healthy" if ok else "unavailable")
    else:
        check(
            checks,
            "minio-readiness",
            True,
            "disabled (generic S3 HeadBucket check is authoritative)",
            required=False,
            category="disabled",
        )

    qdrant_url = env.get("QDRANT_URL", "").rstrip("/")
    if qdrant_url:
        status, body = http_json(f"{qdrant_url}/collections", headers={"api-key": env.get("QDRANT_API_KEY", "")})
        names = [item["name"] for item in ((body or {}).get("result") or {}).get("collections", [])] if body else []
        check(checks, "qdrant", status == 200, f"HTTP {status} collections={len(names)}")
    else:
        check(checks, "qdrant", False, "QDRANT_URL is not configured", required=False)

    embedding = env.get("EMBEDDING_SERVICE_URL", "").rstrip("/")
    if embedding:
        root = embedding[:-3] if embedding.endswith("/v1") else embedding
        status, body = http_json(f"{root}/health")
        check(checks, "embedding", status == 200 and bool((body or {}).get("ready")),
              f"HTTP {status} ready={(body or {}).get('ready')} model={(body or {}).get('model')}")
    else:
        check(checks, "embedding", False, "EMBEDDING_SERVICE_URL is not configured (lexical-only)", required=False)

    # M10-B — optional external search foundation. It is not required for the
    # current product surface (M10-C wires it into the Tool Gateway), so a
    # degraded provider is reported without failing the whole deployment.
    if (env.get("EXTERNAL_SEARCH_ENABLED", "").strip().lower() == "true"):
        external = env.get("EXTERNAL_SEARCH_BASE_URL", "").rstrip("/")
        if external:
            status, body = http_json(f"{external}/readyz")
            check(checks, "external-search",
                  status == 200 and (body or {}).get("status") == "ready",
                  f"HTTP {status} status={(body or {}).get('status')} provider={(body or {}).get('provider')}",
                  required=False)
        else:
            check(checks, "external-search", False, "EXTERNAL_SEARCH_BASE_URL is not configured", required=False)
    else:
        check(checks, "external-search", True, "disabled", required=False)

    if not args.skip_systemd and shutil.which("systemctl"):
        active = subprocess.run(["systemctl", "--user", "is-active", args.worker_unit],
                                capture_output=True, text=True).stdout.strip()
        check(checks, "worker-unit", active == "active", f"systemctl is-active={active or 'unknown'}")
        log_path = pathlib.Path(env.get("LOG_DIR", "")) / "worker.log"
        if log_path.exists():
            age = time.time() - log_path.stat().st_mtime
            check(checks, "worker-log", age < 900, f"last write {int(age)}s ago", required=False)
    else:
        check(checks, "worker-unit", True, "systemd check skipped", required=False)

    db_url = env.get("DATABASE_URL", "").split("?")[0]
    if db_url and shutil.which("psql"):
        try:
            output = subprocess.run(
                ["psql", db_url, "-Atc", 'select status, count(*) from "AgentSandbox" group by status'],
                capture_output=True, text=True, timeout=10, check=True).stdout.strip()
            sandboxes = dict(line.split("|") for line in output.splitlines() if "|" in line)
            check(checks, "sandboxes", True, f"database rows: {sandboxes}")
        except Exception:
            # Never include the connection string or subprocess command in output.
            check(checks, "sandboxes", False, "database query failed", required=False)
    else:
        check(checks, "sandboxes", True, "database query skipped", required=False)

    raw_root = (args.sandbox_root or env.get("AGENT_SANDBOX_ROOT", "")).strip()
    root = pathlib.Path(raw_root) if raw_root else None
    problems: list[str] = []
    unbound: list[str] = []
    pending_total = 0
    memory_homes = 0
    if root is not None and root.exists():
        for home in sorted(path for path in root.iterdir() if path.is_dir()):
            if not (home / ".researchflow-home.json").is_file():
                unbound.append(home.name)
                continue
            memory_homes += 1
            for pending in (home / "pending").glob("*/*.json"):
                pending_total += 1
        for verification in root.glob("*/runtime-verification.json"):
            try:
                data = json.loads(verification.read_text())
            except Exception:
                problems.append(f"{verification.parent.name}: unreadable verification")
                continue
            if data.get("problems"):
                problems.append(f"{verification.parent.name}: {data['problems']}")
    check(checks, "sandbox-posture", not problems, f"{len(problems)} problem(s)" if root is not None else "AGENT_SANDBOX_ROOT not configured (skipped)")
    check(checks, "hermes-homes", not unbound, f"{memory_homes} bound home(s); unbound={unbound}" if root is not None else "AGENT_SANDBOX_ROOT not configured (skipped)")
    check(checks, "hermes-pending", True, f"{pending_total} pending write(s)", required=False)
    return checks


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env-file", required=True, type=pathlib.Path)
    parser.add_argument("--app-url", default="http://127.0.0.1:3000")
    parser.add_argument("--worker-unit", default="researchflow-worker.service")
    parser.add_argument("--skip-systemd", action="store_true")
    parser.add_argument("--sandbox-root", default="")
    parser.add_argument(
        "--minio-readiness",
        action="store_true",
        help="also probe the MinIO-specific /minio/health/ready endpoint (opt-in)",
    )
    parser.add_argument("--s3-timeout", type=float, default=DEFAULT_S3_TIMEOUT_SECONDS)
    parser.add_argument("--minio-timeout", type=float, default=DEFAULT_MINIO_TIMEOUT_SECONDS)
    args = parser.parse_args(argv)

    try:
        env = load_env(args.env_file)
    except HealthcheckConfigError as error:
        print(f"healthcheck: {error}", file=sys.stderr)
        sys.exit(2)

    checks = run_checks(args, env)
    failed = [item for item in checks if item["required"] and not item["ok"]]
    print(json.dumps({
        "ok": not failed,
        "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "checks": checks,
        "failures": [item["name"] for item in failed],
    }, indent=2))
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
