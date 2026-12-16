#!/usr/bin/env python3
"""M9-B.6 — single operational health probe for a ResearchFlow deployment.

Checks the application, PostgreSQL, MinIO, Qdrant, the embedding service, the
worker unit and per-user Hermes sandbox posture. Emits one JSON document and
exits non-zero when a required component is unhealthy.

    python3 deploy/scripts/healthcheck.py \
      --env-file /var/lib/researchflow/config/production.env

The probe is read-only and never prints credentials. `--skip-systemd` is for
container deployments where the worker is not a user unit.
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request


def load_env(path: pathlib.Path) -> dict[str, str]:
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
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read()
            try:
                return response.status, json.loads(body)
            except json.JSONDecodeError:
                return response.status, None
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read())
        except Exception:
            return error.code, None
    except Exception as error:  # network/DNS/timeout
        return 0, {"error": str(error)}


def check(checks: list[dict], name: str, ok: bool, detail: str, required: bool = True) -> None:
    checks.append({"name": name, "ok": ok, "required": required, "detail": detail})


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env-file", required=True, type=pathlib.Path)
    parser.add_argument("--app-url", default="http://127.0.0.1:3000")
    parser.add_argument("--worker-unit", default="researchflow-worker.service")
    parser.add_argument("--skip-systemd", action="store_true")
    parser.add_argument("--sandbox-root", default="")
    args = parser.parse_args()

    env = load_env(args.env_file)
    checks: list[dict] = []

    status, body = http_json(f"{args.app_url}/api/health")
    check(checks, "application", status == 200 and (body or {}).get("status") in ("ok", "degraded"),
          f"HTTP {status} status={(body or {}).get('status')}")

    status, body = http_json(f"{env.get('S3_ENDPOINT', 'http://127.0.0.1:9000')}/minio/health/ready")
    check(checks, "minio", status == 200, f"HTTP {status}")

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
        except Exception as error:
            check(checks, "sandboxes", False, f"query failed: {error}", required=False)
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
