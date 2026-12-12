#!/usr/bin/env python3
"""ResearchFlow M9-C — native Hermes memory/skills administration helper.

This helper is executed inside a one-shot, unprivileged OCI container over the
same pinned Hermes rootfs and the same per-user ``HERMES_HOME`` as the live
sandbox. It reuses Hermes' own write-approval store, memory applier and skill
applier; it does not reimplement either subsystem.

It is not reachable from the model or from inside an agent run. The
ResearchFlow server invokes it only after authenticating the owning user and
resolving that user's persistent home.

Commands (argv):
  status
  memory-read
  pending-list
  pending-detail <memory|skills> <id>
  pending-approve <memory|skills> <id>
  pending-reject <memory|skills> <id>
  memory-delete <memory|user> <exact-entry>

Output is a single JSON document on stdout. It never prints credentials, host
paths or full memory/skill payloads except the reviewed pending diff.
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, "/opt/hermes")

SUBSYSTEMS = {"memory", "skills"}
TARGETS = {"memory", "user"}

# Narrow secret shapes. Approval refuses a write that contains one; the server
# also redacts displayed entries. Patterns deliberately avoid flagging ordinary
# prose about API keys.
_SECRET_PATTERNS = (
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----"),
    re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
    re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"),
    re.compile(r"(?i)\b(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['\"]?[A-Za-z0-9/+_.=-]{12,}"),
)


def secret_findings(text: str) -> list[str]:
    """Return pattern labels only; never return the matched secret itself."""
    labels: list[str] = []
    for pattern in _SECRET_PATTERNS:
        if pattern.search(text or ""):
            labels.append(pattern.pattern[:24])
    return labels


def redact_secrets(text: str) -> str:
    out = text or ""
    for pattern in _SECRET_PATTERNS:
        out = pattern.sub("[REDACTED]", out)
    return out


def dump(payload: dict) -> None:
    print(json.dumps(payload, ensure_ascii=False))


def skill_origin(entry: dict, manifest: set[str]) -> str:
    if entry.get("tier") == 3:  # TIER_EXTERNAL
        return "researchflow-bundled"
    name = str(entry.get("name") or "")
    relative = str(entry.get("relative_path") or "")
    if name in manifest or relative.split("/")[-1] in manifest:
        return "hermes-bundled"
    return "user"


def read_manifest(home: Path) -> set[str]:
    path = home / "skills" / ".bundled_manifest"
    names: set[str] = set()
    try:
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line:
                continue
            names.add(line.split(":", 1)[0])
    except OSError:
        pass
    return names


def memory_read() -> dict:
    from tools.memory_tool import load_on_disk_store

    store = load_on_disk_store()
    return {
        "ok": True,
        "memory": {
            "enabled": bool(store.memory_enabled),
            "profileEnabled": bool(store.user_profile_enabled),
            "entries": list(store.memory_entries),
            "charLimit": store.memory_char_limit,
            "charCount": sum(len(entry) for entry in store.memory_entries)
        },
        "user": {
            "enabled": bool(store.user_profile_enabled),
            "entries": list(store.user_entries),
            "charLimit": store.user_char_limit,
            "charCount": sum(len(entry) for entry in store.user_entries)
        }
    }


def pending_list() -> dict:
    from approval import write_approval as wa

    out = {}
    for subsystem in sorted(SUBSYSTEMS):
        records = []
        for record in wa.list_pending(subsystem):
            summary = str(record.get("summary") or "").strip()
            secret = bool(secret_findings(summary) or secret_findings(json.dumps(record.get("payload") or {}, ensure_ascii=False)))
            records.append({
                "id": record.get("id"),
                "subsystem": subsystem,
                "action": record.get("action"),
                "summary": redact_secrets(summary) if secret else summary,
                "origin": record.get("origin") or "foreground",
                "createdAt": record.get("created_at"),
                "secretDetected": secret
            })
        out[subsystem] = records
    return {"ok": True, "pending": out}


def pending_detail(subsystem: str, pending_id: str) -> dict:
    from approval import write_approval as wa

    record = wa.get_pending(subsystem, pending_id)
    if not record:
        return {"ok": False, "error": {"code": "NOT_FOUND", "message": "No such pending write"}}
    payload = record.get("payload") or {}
    secret = bool(secret_findings(json.dumps(payload, ensure_ascii=False)))
    detail = {
        "id": record.get("id"),
        "subsystem": subsystem,
        "action": record.get("action"),
        "summary": redact_secrets(str(record.get("summary") or "")) if secret else record.get("summary"),
        "origin": record.get("origin"),
        "createdAt": record.get("created_at"),
        "secretDetected": secret
    }
    if subsystem == "skills":
        try:
            detail["diff"] = redact_secrets(wa.skill_pending_diff(record)) if secret else wa.skill_pending_diff(record)
        except Exception:
            detail["diff"] = ""
        detail["name"] = payload.get("name")
    else:
        operations = payload.get("operations")
        if operations is None:
            operations = [{k: payload.get(k) for k in ("action", "target", "content", "old_text", "new_text") if payload.get(k) is not None}]
        if secret:
            operations = [
                {key: (redact_secrets(value) if isinstance(value, str) else value) for key, value in op.items()}
                if isinstance(op, dict) else op
                for op in operations
            ]
        detail["operations"] = operations
    return {"ok": True, "detail": detail}


def pending_approve(subsystem: str, pending_id: str) -> dict:
    from approval import write_approval as wa

    record = wa.get_pending(subsystem, pending_id)
    if not record:
        return {"ok": False, "error": {"code": "NOT_FOUND", "message": "No such pending write"}}
    payload = record.get("payload") or {}
    findings = secret_findings(json.dumps(payload, ensure_ascii=False))
    if findings:
        return {
            "ok": False,
            "error": {
                "code": "SECRET_BLOCKED",
                "message": "The pending write contains credential-shaped content and was not applied"
            }
        }
    try:
        if subsystem == "memory":
            from tools.memory_tool import apply_memory_pending, load_on_disk_store

            result = apply_memory_pending(payload, load_on_disk_store())
        else:
            from tools.skill_manager_tool import apply_skill_pending

            result = json.loads(apply_skill_pending(payload, origin=record.get("origin", "foreground")))
    except Exception as error:  # pragma: no cover - defensive
        return {"ok": False, "error": {"code": "APPLY_FAILED", "message": str(error)}}
    if not result.get("success"):
        return {
            "ok": False,
            "error": {"code": "APPLY_REJECTED", "message": str(result.get("error") or "Hermes refused the write")}
        }
    wa.discard_pending(subsystem, pending_id)
    return {"ok": True, "applied": True, "id": pending_id, "subsystem": subsystem}


def pending_reject(subsystem: str, pending_id: str) -> dict:
    from approval import write_approval as wa

    if not wa.get_pending(subsystem, pending_id):
        return {"ok": False, "error": {"code": "NOT_FOUND", "message": "No such pending write"}}
    discarded = wa.discard_pending(subsystem, pending_id)
    return {"ok": bool(discarded), "rejected": bool(discarded), "id": pending_id, "subsystem": subsystem}


def memory_delete(target: str, entry: str) -> dict:
    from tools.memory_tool import load_on_disk_store

    store = load_on_disk_store()
    if not store.target_enabled(target):
        return {"ok": False, "error": {"code": "MEMORY_DISABLED", "message": "That memory store is disabled"}}
    result = store.remove(target, entry, matched_entry=entry)
    if not result.get("success"):
        return {"ok": False, "error": {"code": "DELETE_REFUSED", "message": str(result.get("error") or "Refused")}}
    return {"ok": True, "removed": target}


def skills_list() -> dict:
    from tools.skills_tool import _skill_catalog

    home = Path(os.environ.get("HERMES_HOME") or "/home/hermes")
    manifest = read_manifest(home)
    skills = []
    for entry in _skill_catalog(skip_disabled=False):
        skills.append({
            "name": entry.get("load_name") or entry.get("name"),
            "description": entry.get("description"),
            "category": entry.get("category"),
            "origin": skill_origin(entry, manifest),
            "status": entry.get("status") or "unique"
        })
    return {"ok": True, "skills": skills}


def main() -> None:
    if len(sys.argv) < 2:
        dump({"ok": False, "error": {"code": "USAGE", "message": "missing command"}})
        return
    command = sys.argv[1]
    try:
        if command == "status":
            from approval import write_approval as wa

            dump({
                "ok": True,
                "homeBound": bool(os.environ.get("HERMES_HOME")),
                "memoryApproval": wa.write_approval_enabled("memory"),
                "skillsApproval": wa.write_approval_enabled("skills"),
                "pendingMemory": len(wa.list_pending("memory")),
                "pendingSkills": len(wa.list_pending("skills"))
            })
        elif command == "memory-read":
            dump(memory_read())
        elif command == "pending-list":
            dump(pending_list())
        elif command == "pending-detail":
            subsystem, pending_id = sys.argv[2], sys.argv[3]
            dump(pending_detail(subsystem, pending_id) if subsystem in SUBSYSTEMS
                 else {"ok": False, "error": {"code": "USAGE", "message": "bad subsystem"}})
        elif command == "pending-approve":
            subsystem, pending_id = sys.argv[2], sys.argv[3]
            dump(pending_approve(subsystem, pending_id) if subsystem in SUBSYSTEMS
                 else {"ok": False, "error": {"code": "USAGE", "message": "bad subsystem"}})
        elif command == "pending-reject":
            subsystem, pending_id = sys.argv[2], sys.argv[3]
            dump(pending_reject(subsystem, pending_id) if subsystem in SUBSYSTEMS
                 else {"ok": False, "error": {"code": "USAGE", "message": "bad subsystem"}})
        elif command == "memory-delete":
            target, entry = sys.argv[2], sys.argv[3]
            dump(memory_delete(target, entry) if target in TARGETS
                 else {"ok": False, "error": {"code": "USAGE", "message": "bad target"}})
        elif command == "skills-list":
            dump(skills_list())
        else:
            dump({"ok": False, "error": {"code": "USAGE", "message": "unknown command"}})
    except Exception as error:  # pragma: no cover - defensive
        dump({"ok": False, "error": {"code": "ADMIN_FAILED", "message": str(error)}})


if __name__ == "__main__":
    main()
