#!/usr/bin/env python3
"""Enforce the ResearchFlow container image vulnerability policy.

Policy (M1):
- CRITICAL findings in the scanned production image always block release.
- HIGH findings block unless an individual, active exception matches the exact
  vulnerability ID and package (and installed version when specified).
- Every exception must name an owner, a justification, and an ISO review/expiry
  date that has not passed. Critical findings cannot be excepted.
- The scanner output is never edited or suppressed; the report is retained as a
  CI artifact and this script evaluates it.

Exit code 0 = policy satisfied; 1 = blocking findings or invalid policy input.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import pathlib
import sys
from typing import Any


class PolicyInputError(Exception):
    pass


def load_report(path: pathlib.Path) -> dict[str, Any]:
    try:
        report = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise PolicyInputError(f"cannot read Trivy JSON report {path}: {exc}") from exc
    if not isinstance(report, dict) or not isinstance(report.get("Results", []), list):
        raise PolicyInputError("Trivy report must be an object with a Results array")
    return report


def validate_exceptions(items: Any, today: dt.date) -> list[dict[str, Any]]:
    if not isinstance(items, list):
        raise PolicyInputError("exceptions must be a list")
    validated: list[dict[str, Any]] = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            raise PolicyInputError(f"exception #{index} must be an object")
        for field in ("id", "package", "justification", "owner", "reviewBy"):
            value = item.get(field)
            if not isinstance(value, str) or not value.strip():
                raise PolicyInputError(f"exception #{index} is missing {field}")
        severity = item.get("severity", "HIGH")
        if severity != "HIGH":
            raise PolicyInputError(
                f"exception #{index} has severity {severity!r}; only HIGH findings may be excepted"
            )
        try:
            review_by = dt.date.fromisoformat(item["reviewBy"])
        except ValueError as exc:
            raise PolicyInputError(
                f"exception #{index} reviewBy must be an ISO date (YYYY-MM-DD)"
            ) from exc
        if review_by < today:
            raise PolicyInputError(
                f"exception #{index} ({item['id']} / {item['package']}) expired on {item['reviewBy']}"
            )
        entry = dict(item)
        entry["severity"] = severity
        entry["_reviewBy"] = review_by
        validated.append(entry)
    return validated


def load_exceptions_from_data(items: Any, today: dt.date) -> list[dict[str, Any]]:
    """Validate an in-memory exceptions list (used by tests and load_exceptions)."""
    return validate_exceptions(items, today)


def load_exceptions(path: pathlib.Path, today: dt.date) -> list[dict[str, Any]]:
    if not path.exists():
        raise PolicyInputError(f"exception policy file is missing: {path}")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise PolicyInputError(f"cannot parse exceptions file {path}: {exc}") from exc
    if not isinstance(raw, dict) or raw.get("schemaVersion") != 1:
        raise PolicyInputError("exceptions file must have schemaVersion: 1")
    return validate_exceptions(raw.get("exceptions"), today)


def exception_matches(exception: dict[str, Any], finding: dict[str, Any]) -> bool:
    if exception["id"] != finding.get("id"):
        return False
    if exception["package"] != finding.get("package"):
        return False
    installed = exception.get("installedVersion")
    if installed is not None and installed != finding.get("installedVersion"):
        return False
    return True


def evaluate(
    report: dict[str, Any],
    exceptions: list[dict[str, Any]],
    today: dt.date,
) -> dict[str, Any]:
    findings: list[dict[str, Any]] = []
    for result in report.get("Results", []):
        if not isinstance(result, dict):
            continue
        target = result.get("Target", "unknown-target")
        result_type = result.get("Type", "unknown")
        for vuln in result.get("Vulnerabilities") or []:
            if not isinstance(vuln, dict):
                continue
            severity = str(vuln.get("Severity", "")).upper()
            if severity not in ("CRITICAL", "HIGH"):
                continue
            findings.append(
                {
                    "id": vuln.get("VulnerabilityID", "UNKNOWN"),
                    "package": vuln.get("PkgName", "unknown-package"),
                    "installedVersion": vuln.get("InstalledVersion", ""),
                    "fixedVersion": vuln.get("FixedVersion", ""),
                    "severity": severity,
                    "status": vuln.get("Status", ""),
                    "target": target,
                    "type": result_type,
                    "title": vuln.get("Title", ""),
                }
            )

    blocking: list[dict[str, Any]] = []
    accepted: list[dict[str, Any]] = []
    used_exception_ids: set[int] = set()
    for finding in findings:
        if finding["severity"] == "CRITICAL":
            blocking.append({**finding, "reason": "CRITICAL findings are never excepted"})
            continue
        matched = None
        for index, exception in enumerate(exceptions):
            if exception_matches(exception, finding):
                matched = (index, exception)
                break
        if matched is None:
            blocking.append({**finding, "reason": "HIGH finding has no matching exception"})
            continue
        index, exception = matched
        used_exception_ids.add(index)
        accepted.append(
            {
                **finding,
                "owner": exception["owner"],
                "reviewBy": exception["reviewBy"],
                "justification": exception["justification"],
            }
        )

    unused = [
        {"id": item["id"], "package": item["package"], "owner": item["owner"]}
        for index, item in enumerate(exceptions)
        if index not in used_exception_ids
    ]
    critical_count = sum(1 for f in findings if f["severity"] == "CRITICAL")
    high_count = sum(1 for f in findings if f["severity"] == "HIGH")
    return {
        "passed": len(blocking) == 0,
        "counts": {"CRITICAL": critical_count, "HIGH": high_count},
        "blocking": blocking,
        "accepted": accepted,
        "unusedExceptions": unused,
        "evaluatedOn": today.isoformat(),
    }


def render_summary(result: dict[str, Any]) -> str:
    lines = [
        "ResearchFlow image vulnerability policy",
        f"  result: {'PASS' if result['passed'] else 'FAIL'}",
        f"  findings: CRITICAL={result['counts']['CRITICAL']} HIGH={result['counts']['HIGH']}",
        f"  accepted HIGH exceptions: {len(result['accepted'])}",
        f"  blocking findings: {len(result['blocking'])}",
    ]
    for item in result["blocking"]:
        lines.append(
            f"  BLOCK [{item['severity']}] {item['id']} {item['package']}@{item['installedVersion']} "
            f"(fixed: {item['fixedVersion'] or 'none'}) — {item['reason']}"
        )
    for item in result["accepted"]:
        lines.append(
            f"  ACCEPTED [HIGH] {item['id']} {item['package']}@{item['installedVersion']} "
            f"owner={item['owner']} reviewBy={item['reviewBy']}"
        )
    for item in result["unusedExceptions"]:
        lines.append(
            f"  UNUSED exception {item['id']} {item['package']} owner={item['owner']} (remove when obsolete)"
        )
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=pathlib.Path, required=True)
    parser.add_argument(
        "--exceptions",
        type=pathlib.Path,
        default=pathlib.Path("deploy/security/image-scan-exceptions.json"),
    )
    parser.add_argument("--summary", type=pathlib.Path)
    parser.add_argument("--today", type=str, default=None, help="override date for tests (YYYY-MM-DD)")
    args = parser.parse_args(argv)
    today = dt.date.fromisoformat(args.today) if args.today else dt.date.today()
    try:
        report = load_report(args.report)
        exceptions = load_exceptions(args.exceptions, today)
    except PolicyInputError as exc:
        print(f"image vulnerability policy error: {exc}", file=sys.stderr)
        return 2
    result = evaluate(report, exceptions, today)
    summary = render_summary(result)
    print(summary, end="")
    if args.summary:
        args.summary.write_text(summary, encoding="utf-8")
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
