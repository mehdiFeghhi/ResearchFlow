#!/usr/bin/env python3
"""M12 — deliver an operational alert to a configured webhook.

The destination is an operator-supplied HTTPS endpoint (Slack-compatible
incoming webhook, ntfy, or an internal receiver). The payload contains only a
short kind, message and timestamp; it never includes environment values,
connection strings or credentials.

Configuration (usually in production.env):
  RESEARCHFLOW_ALERT_WEBHOOK_URL=https://...
  RESEARCHFLOW_ALERT_WEBHOOK_TOKEN=...   # optional Bearer token

Exit codes: 0 delivered, 2 no destination configured, 1 delivery failed.
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request


def load_env_file(path: str | None) -> None:
    if not path:
        return
    file = pathlib.Path(path)
    if not file.is_file():
        return
    for line in file.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key and key not in os.environ:
            os.environ[key] = value.strip().strip('"').strip("'")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--kind", default="operational")
    parser.add_argument("--message", required=True)
    parser.add_argument("--env-file", default="")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    load_env_file(args.env_file)
    url = os.environ.get("RESEARCHFLOW_ALERT_WEBHOOK_URL", "").strip()
    if not url:
        print("notify: RESEARCHFLOW_ALERT_WEBHOOK_URL is not configured", file=sys.stderr)
        # A missing destination is an explicit non-delivery, not success.
        sys.exit(2)

    payload = json.dumps({
        "source": "researchflow",
        "kind": args.kind,
        "message": args.message,
        "at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }).encode()
    if args.dry_run:
        print(json.dumps({"delivered": False, "dryRun": True, "bytes": len(payload)}))
        return

    request = urllib.request.Request(url, data=payload, method="POST")
    request.add_header("Content-Type", "application/json")
    token = os.environ.get("RESEARCHFLOW_ALERT_WEBHOOK_TOKEN", "").strip()
    if token:
        request.add_header("Authorization", f"Bearer {token}")

    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            status = response.status
    except urllib.error.HTTPError as error:
        print(f"notify: webhook returned HTTP {error.code}", file=sys.stderr)
        sys.exit(1)
    except Exception as error:  # network, DNS, timeout
        print(f"notify: delivery failed: {error}", file=sys.stderr)
        sys.exit(1)

    print(json.dumps({"delivered": 200 <= status < 300, "status": status, "kind": args.kind}))
    if not 200 <= status < 300:
        sys.exit(1)


if __name__ == "__main__":
    main()
