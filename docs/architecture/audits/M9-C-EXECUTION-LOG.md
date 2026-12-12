# M9-C — Execution Log

**Date:** 2026-12-13
**Branch:** `feat/m9c-memory-skills`
**Baseline:** actual `main` `52fc4c2ca260ccab90565ca6fa63651639804254` (M9-B.6);
mission-reported `fa3a848d70dbf4435f09bc30b75d6c7cc8052f9d` was three commits
behind.
**Feature commit:** `4e2c534b1843e38865dd03f3c2f140d87326502b`
**Merge commit:** `6032636b980a264e5da042971163051859d5d098`
**Post-merge tree:** `688fe5fac2f1435b5f72104b005b409f20b74ef8`

## 0. Scope discipline

Only native memory/skills integration, persistence, approval, UI/API,
documentation and backup were implemented. No M9-C2/M9-D feature, no new memory
or skill engine, no Hermes upgrade, no new Prisma model, no UI redesign.

## 1. Repository and host audit

- `git status` clean; remote `main` matched `52fc4c2`.
- M9-B.5/M9-B.6 reports and `HERMES-OCI-OPERATIONS.md` read.
- Unrelated `paper-viewer` worktree at `ff0436b` with 14 changes remained
  untouched.
- Pinned Hermes source inspected in
  `/home/mehd/researchflow/hermes/rootfs/opt/hermes`.

## 2. Native capability inspection

Confirmed in v1.0.0 source:

- `tools/memory_tool.py` + `tools/memory_tool_store.py` (`MEMORY.md`, `USER.md`,
  add/patch/remove/batch, file lock, frozen prompt snapshot).
- `approval/write_approval.py` (per-subsystem `write_approval`, pending JSON,
  discard; atomic appliers).
- `tools/skills_tool.py` + `tools/skill_manager_tool.py` + `agent/skill_utils.py`
  (`SKILL.md`, progressive disclosure, external dirs, `skill_manage`).
- `gateway/platforms/api_server.py` `GET /v1/skills`; no memory/skill mutation
  HTTP API.
- `plugins` contract and existing ResearchFlow plugin.

Capability matrix: `docs/architecture/audits/M9-C-CAPABILITY-MATRIX.json`.

## 3. Implementation

- Branch `feat/m9c-memory-skills`.
- `agent/config.ts`: memory/skills enable + approval flags, bundled/admin paths.
- `sandbox/driver.ts`: native memory/skills config, toolsets, external skills
  dir, `ensureSandboxHome` ownership marker.
- `sandbox/oci-driver.ts`: extra read-only mount, home validation, skills path
  fail-closed.
- `sandbox/admin.ts`: one-shot OCI admin runner.
- `deploy/hermes-admin/admin_cli.py`: native pending/applier commands.
- `agent/memory-policy.ts`, `agent/memory.ts`: owner-scoped service + secret
  policy.
- API routes and `agent-memory-panel.tsx`; i18n en/zh/fa.
- Five curated skills under `deploy/hermes-skills/researchflow/`.
- Plugin 1.2.0: removed inert external memory provider registration.
- `backup.sh` / `restore-verify.sh`: Hermes-home artifact + hash verification.
- `healthcheck.py`: bound-home and pending checks.
- Docs: `M9-C-MEMORY-SKILLS.md`, production deployment/checklist/OCI/roadmap.

## 4. Defects found and fixed

| Defect | Fix |
|---|---|
| Admin preflight used `existsSync` on the venv `python` symlink, which targets a container-absolute path | Check the real `hermes` launcher instead |
| JS regex used inline `(?i)` (invalid in JavaScript) | Use the `i` flag |
| i18n test type expects flat `Record<string, string>`; nested `agent.memory` failed typecheck | Flattened to `memory*` keys |
| Secret pending summaries/diffs were visible in the review API | Redacted in both the Python helper and the TypeScript service |
| `recordAuditSafe` does not accept new `AGENT_MEMORY_*` enum values without a migration | Reused `AGENT_APPROVAL_DECIDED` with metadata; no schema change |
| Validation script provisioned sandboxes in a short-lived process, so host relays closed on exit | Re-provisioned through the worker with a real Agent request |
| Legacy homes lacked ownership markers, so the admin path returned unavailable | `ensureSandboxHome(create:true)` writes the marker on the next provision; documented upgrade step |
| Backup did not include native memory/skills | Added `hermes-homes.tar.gpg` and 933-file hash verification |

Model behavior note: Qwen3 sometimes chose `skill_manage` for a memory request
and sometimes invented dotted tool names. Proxy logs proved all 17 approved
tools were exposed; this is model selection, not an integration defect.

## 5. Validation commands (representative)

```bash
# Native memory staging (one-shot OCI over the pinned rootfs/home)
/tmp/opencode/rf-one-shot.sh "$HOME_A" /tmp/opencode/m9c-stage-memory.py

# Native pending list + approval + secret refusal
runHermesAdmin(config, user, ["pending-list"])
runHermesAdmin(config, user, ["pending-approve", "memory", id])
runHermesAdmin(config, user, ["pending-approve", "memory", secretId])  # SECRET_BLOCKED

# Native skills
runHermesAdmin(config, user, ["skills-list"])
/tmp/opencode/rf-one-shot.sh "$HOME_A" /tmp/opencode/m9c-skill.py create
runHermesAdmin(config, user, ["pending-approve", "skills", id])

# Isolation / lifecycle / recovery
tsx apps/web/scripts/m9b3-isolation.ts        # 15/15
tsx apps/web/scripts/m9b3-lifecycle.ts        # replay + cancellation pass
tsx apps/web/scripts/m9b3-recovery.ts         # PAUSED -> SUCCEEDED

# Backup + isolated restore (including Hermes homes)
deploy/scripts/backup.sh --env-file ... --out ...
deploy/scripts/restore-verify.sh --backup ... --target-hermes-root ... --recreate
```

Evidence files: `/tmp/opencode/m9c-isolation3.json`,
`/tmp/opencode/m9c-lifecycle.json`, `/tmp/opencode/m9c-recovery.json`,
`/tmp/opencode/m9c-restore.json`, `/tmp/opencode/m9c-retry-2.json`, and
`/home/mehd/researchflow/backups/20261212T203954Z/restore-report.json`.

## 6. Tests

| Suite | Result |
|---|---|
| Web | 1568 passed / 444 skipped |
| Core | 233 passed |
| Database | 110 passed / 205 skipped |
| Storage | 2 passed |
| Agent targeted | 111 passed |
| Plugin | 8 tests, 1 skipped |
| Lint/typecheck/build/Prisma/diff | pass |

## 7. Backup/restore evidence

- `hermes-homes.tar.gpg`: 3,070,440 bytes; 3 homes, 933 files, 8,051,944 bytes
  uncompressed.
- Restore: 933/933 file hashes verified; fresh DB/bucket/Qdrant; all canonical
  counts identical.
- Isolated Qdrant `:6340`, restored DB `researchflow_m9c_restore`, bucket
  `paper-pdfs-m9c-restore`.

## 8. Remaining host actions

1. Load AppArmor (or SELinux) as root; re-run `verify-runtime.py`.
2. Delegate `cpu`; verify `cpu.max`.
3. Execute the Compose data plane on a host with Docker/Podman.
4. Terminate TLS; run the browser suite.
5. Re-provision M9-B homes after upgrade; confirm markers/config.
6. Keep the KEK and backup passphrase off-host.

## 9. Verdict

`PASS WITH DOCUMENTED LIMITATIONS`. Native Hermes memory and skills are
implemented, persistent, isolated, approval-gated and covered by backup/restore.
No M9-D/M9-C2 work was started.
