#!/usr/bin/env python3
"""Query OSV.dev for known vulnerabilities in the locked Python inventory.

The scan is a real network query against the OSV database; it does not consult
a local allowlist or suppress findings. If OSV is unreachable the script exits
non-zero and records the blocker instead of claiming a clean result.

OSV covers the Python packages in the image. The small glibc/libssl closure is
copied from the host distribution and is not covered by OSV; a distro CVE
scanner is required for that surface and is reported separately.
"""
from __future__ import annotations

import argparse
import datetime
import json
import pathlib
import subprocess
import sys
import time

BATCH_URL = "https://api.osv.dev/v1/querybatch"
VULN_URL = "https://api.osv.dev/v1/vulns/"
ECOSYSTEM = "PyPI"


def request_json(url: str, payload: dict | None = None, tries: int = 5) -> dict:
    """Use curl -4; the host has no usable IPv6 route and Python's TLS stack
    is rejected by the OSV frontend (403), while curl is accepted."""
    last = "unknown"
    for attempt in range(tries):
        command = [
            "curl", "-4", "-sS", "--max-time", "120", "--retry", "3",
            "-H", "Content-Type: application/json", "-H", "User-Agent: researchflow-m9b4",
            "-w", "\n%{http_code}",
        ]
        if payload is not None:
            command += ["-X", "POST", "--data-binary", json.dumps(payload)]
        command.append(url)
        result = subprocess.run(command, capture_output=True, text=True)
        body, _, status = result.stdout.rpartition("\n")
        if result.returncode == 0 and status.strip() == "200":
            return json.loads(body)
        last = f"curl exit={result.returncode} status={status.strip()} stderr={result.stderr.strip()[:200]}"
        time.sleep(2 + attempt * 2)
    raise RuntimeError(f"OSV request failed: {url}: {last}")


def parse_dependencies(path: pathlib.Path) -> list[tuple[str, str]]:
    packages: list[tuple[str, str]] = []
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "==" not in line:
            continue
        name, version = line.split("==", 1)
        packages.append((name.strip(), version.strip()))
    return sorted(set(packages))


def severity_of(vuln: dict) -> str:
    database = vuln.get("database_specific") or {}
    if isinstance(database.get("severity"), str):
        return database["severity"].upper()
    severities = vuln.get("severity") or []
    if severities:
        score = severities[0].get("score")
        if isinstance(score, str):
            return score
    return "UNKNOWN"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dependencies", type=pathlib.Path, required=True)
    parser.add_argument("--out", type=pathlib.Path, required=True)
    args = parser.parse_args()

    packages = parse_dependencies(args.dependencies)
    queries = [
        {"package": {"name": name, "ecosystem": ECOSYSTEM}, "version": version}
        for name, version in packages
    ]
    # The public batch endpoint rejects very large payloads with 403 under
    # load. Query bounded chunks; a failed chunk is recorded, never treated as
    # a clean result.
    results: list[dict] = []
    failures: list[str] = []
    chunk_size = 1
    for start in range(0, len(queries), chunk_size):
        chunk = queries[start:start + chunk_size]
        try:
            batch = request_json(BATCH_URL, {"queries": chunk}, tries=6)
            results.extend(batch.get("results") or [])
        except RuntimeError as exc:
            failures.append(f"chunk {start}: {exc}")
            results.extend({} for _ in chunk)
        time.sleep(0.25)
    if failures:
        result = {
            "status": "PARTIAL",
            "scanned_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "scanner": "OSV.dev querybatch (chunked)",
            "ecosystem": ECOSYSTEM,
            "packages": len(packages),
            "reason": "; ".join(failures),
        }
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result, indent=2))
        sys.exit(2)
    by_package: dict[str, list[str]] = {}
    ids: set[str] = set()
    for (name, version), entry in zip(packages, results):
        vulns = entry.get("vulns") or []
        if vulns:
            by_package[f"{name}@{version}"] = [vuln.get("id", "unknown") for vuln in vulns]
            ids.update(by_package[f"{name}@{version}"])

    findings = []
    for vuln_id in sorted(ids):
        try:
            detail = request_json(VULN_URL + vuln_id)
        except RuntimeError as exc:
            findings.append({"id": vuln_id, "error": str(exc)})
            continue
        affected = []
        for affected_package in detail.get("affected") or []:
            package = affected_package.get("package") or {}
            ranges = affected_package.get("ranges") or []
            fixed = []
            for range_entry in ranges:
                for event in range_entry.get("events") or []:
                    if "fixed" in event:
                        fixed.append(event["fixed"])
            affected.append(
                {
                    "package": package.get("name"),
                    "ecosystem": package.get("ecosystem"),
                    "fixed": sorted(set(fixed)),
                }
            )
        findings.append(
            {
                "id": vuln_id,
                "aliases": detail.get("aliases") or [],
                "summary": detail.get("summary"),
                "details": (detail.get("details") or "")[:500],
                "severity": severity_of(detail),
                "published": detail.get("published"),
                "modified": detail.get("modified"),
                "affected": affected,
                "references": [ref.get("url") for ref in (detail.get("references") or [])][:5],
            }
        )

    result = {
        "status": "COMPLETED",
        "scanned_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "scanner": "OSV.dev querybatch + vuln detail",
        "ecosystem": ECOSYSTEM,
        "packages": len(packages),
        "packages_with_findings": by_package,
        "findings": findings,
        "clean": not findings,
        "limitations": [
            "OSV covers the Python packages, not the host glibc/libssl closure.",
            "The image contains no distro package database; a distro CVE scanner is required for OS packages.",
        ],
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({k: result[k] for k in ("status", "packages", "clean")}, indent=2))
    print(f"findings={len(findings)} -> {args.out}")


if __name__ == "__main__":
    main()
