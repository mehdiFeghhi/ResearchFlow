# Hermes Native Memory & Skills — Architecture and Operations (M9-C)

**Status:** implemented and validated on the pinned Hermes v1.0.0 runtime.
**Baseline:** ResearchFlow `main` at the M9-B.6 delivery.
**Hermes:** v1.0.0, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`.
**Image:** `researchflow/hermes-agent:1.0.0-rf.3`,
digest `sha256:23c30af4feb3fe75277dbf0f9ee0f2a7e7d148fbf6fea0699c1dc9b072d8f882`.

---

## 1. What is native and what ResearchFlow adds

M9-C does **not** implement a memory engine or a skills engine. Both are
native Hermes v1.0.0 subsystems. ResearchFlow enables them, mounts persistent
per-user storage, exposes an owner-scoped approval/visibility surface, and
keeps every research action behind the existing Tool Gateway.

| Capability | Native Hermes v1.0.0 | ResearchFlow configuration/integration |
|---|---|---|
| `MEMORY.md` agent notes | Yes (`tools/memory_tool.py`, `MemoryStore`) | `memory.memory_enabled: true`, per-user `HERMES_HOME` |
| `USER.md` user profile | Yes | `memory.user_profile_enabled: true` |
| Cross-session recall | Yes, loaded into the system prompt per session | Persistent home bind mount |
| Native `memory` tool | Yes | Added to `platform_toolsets.api_server` |
| Memory write approval | Yes (`approval/write_approval.py`) | `memory.write_approval: true` + owner approval API |
| `SKILL.md` discovery | Yes | `skills` toolset + external read-only dir |
| Progressive skill loading | Yes (`skills_list`, `skill_view`) | Exposed to the model |
| User skill creation/edit/delete | Yes (`skill_manage`) | Approval gate + owner review |
| Read-only external skill dirs | Yes (`skills.external_dirs`) | `/opt/researchflow-skills` mounted read-only |
| Per-user home | Yes (`HERMES_HOME`) | Existing persistent sandbox home, ownership marker |
| Skill listing API | Yes (`GET /v1/skills`) | Verified; also available through the admin helper |
| Memory/skill management HTTP API | **No** | Narrow ResearchFlow wrapper over the native pending store/applier |

Upstream Hermes source was **not modified**. The runtime image digest is
unchanged. All custom code is ResearchFlow-side.

## 2. Storage model

```text
$AGENT_SANDBOX_ROOT/<safeUserId>/       mode 0700, one per ResearchFlow user
├── .researchflow-home.json             ownership marker: sha256(server-resolved userId)
├── config.yaml                         generated: native memory/skills/approval/toolsets
├── memories/
│   ├── MEMORY.md                       native agent notes
│   └── USER.md                         native user profile
├── skills/                             native user + Hermes-bundled skill copies
├── pending/
│   ├── memory/<id>.json                staged memory writes
│   └── skills/<id>.json                staged skill writes
├── SOUL.md                             optional user persona (Hermes-native)
└── ...                                 Hermes runtime state
```

The sandbox bind-mounts only this home at `/home/hermes` and a curated skills
directory at `/opt/researchflow-skills` (read-only). It does not mount the host
repository, another user's home, or unrestricted host directories.

### Ownership and fail-closed rules

`ensureSandboxHome()` (driver) and `runHermesAdmin()` (admin) enforce:

- the home is directly under `AGENT_SANDBOX_ROOT` and is not a symlink;
- it is owned by the service account and mode `0700`;
- `.researchflow-home.json` hashes the **server-resolved** ResearchFlow user id;
- a sanitized-name collision or a tampered marker is a hard error;
- no ephemeral fallback exists: a missing binding makes memory/skills
  unavailable rather than silently losing persistence.

The user id comes from the authenticated ResearchFlow session/run row, never
from a model argument, a Workspace id, or a tool payload. Agent tools have no
identity fields (strict schemas).

### Concurrency

Hermes' `MemoryStore` takes an inter-process file lock for every mutation, and
`skill_manage` takes a per-skill mutation lock. Two conversations for the same
user therefore serialize memory/skill writes. The M9-C validation exercised two
concurrent approvals with no lost entry.

## 3. Sandbox configuration

Generated `config.yaml` (per user, mode 0600):

```yaml
agent:
  disabled_toolsets: [terminal, file, browser, web, code_execution, delegation,
                      cronjob, kanban, computer_use, vision, image_generate, tts,
                      connectors, mcp]
memory:
  memory_enabled: true
  user_profile_enabled: true
  write_approval: true
skills:
  write_approval: true
  project_discovery: false
  external_dirs:
    - /opt/researchflow-skills
platform_toolsets:
  api_server:
    - researchflow
    - memory
    - skills
```

`project_discovery: false` prevents a repository checkout inside the sandbox
from injecting project skills. Only the user's persistent skills dir and the
curated read-only directory are eligible.

## 4. Approval model

Two different mechanisms must not be confused:

| Mechanism | Owner | What it gates |
|---|---|---|
| Native write approval | Hermes | Cross-session memory (`MEMORY.md`/`USER.md`) and skill (`SKILL.md`/files) writes |
| ResearchFlow tool approvals | ResearchFlow | State-changing domain tool calls (unchanged; read-only research tools need none) |

M9-C enables native write approval by default. A memory or skill write is
staged under `$HERMES_HOME/pending/<subsystem>/<id>.json`; the model cannot
approve its own write.

ResearchFlow's owner-scoped API:

| Route | Purpose |
|---|---|
| `GET /api/w/[workspaceId]/agent/memory` | Memory entries, pending writes, skill inventory |
| `GET /api/w/[workspaceId]/agent/memory/pending/[subsystem]/[id]` | Reviewed diff/operations |
| `POST /api/w/[workspaceId]/agent/memory/pending/[subsystem]/[id]` | `{decision:"approve"\|"reject"}` |
| `DELETE /api/w/[workspaceId]/agent/memory/entries` | Remove one exact entry the user owns |

Approval is executed by a **one-shot OCI container** over the same pinned
rootfs and the same `HERMES_HOME`, running `deploy/hermes-admin/admin_cli.py`.
That helper calls Hermes' own `list_pending`, `apply_memory_pending`,
`apply_skill_pending` and `discard_pending`. ResearchFlow never reimplements
the Hermes applier.

The one-shot container has no capabilities, a read-only root, seccomp, private
namespaces and no host route. It is server-triggered only; the model and the
sandbox gateway cannot call it.

### Secret policy

Native memory scans for prompt-injection/exfiltration patterns. ResearchFlow
adds a narrow credential policy at the approval boundary:

- private-key blocks, `sk-…`, `AKIA…`, `ghp_…`, `xox…`, JWT shapes and
  `password/secret/api_key/token = …` assignments are detected;
- a staged write containing one is refused (`SECRET_BLOCKED`);
- displayed memory and pending summaries are redacted and marked.

This is pattern-based defense in depth, not a semantic classification of every
possible secret. Users still review the diff.

### Cross-workspace information

Personal memory is deliberately user-scoped, so it follows the user between
Workspaces. It must contain preferences and working context, not document
dumps or canonical research knowledge. The native memory prompt and the
approval review enforce that policy; M9-C does not copy Workspace/Project
knowledge into memory. Research knowledge remains in PostgreSQL and is read
through the read-only research tools.

## 5. Bundled ResearchFlow skills

Version-controlled at `deploy/hermes-skills/researchflow/`, mounted read-only:

| Skill | Purpose |
|---|---|
| `literature-review` | Plan and run a cited review across Workspace papers |
| `evidence-synthesis` | Combine evidence and report agreement/contradiction |
| `research-gap-analysis` | Derive supported gaps and falsifiable next steps |
| `citation-verification` | Check claims against canonical chunks |
| `paper-comparison` | Compare question, method, data, evaluation and findings |

The UI labels these `researchflow-bundled`. Hermes' own bundled skills remain
available and are labelled `hermes-bundled`; user-created skills are `user`.
Bundled skills are read-only because the directory is an external dir; user
skills are written to `$HERMES_HOME/skills`.

### Skill security

Skills are instructions, not authorization. A skill cannot:

- read PostgreSQL, MinIO, Qdrant or provider keys directly;
- call a tool outside the Tool Gateway;
- add identity/Workspace/role fields (the schemas reject them);
- bypass the sandbox's Landlock/seccomp/egress controls;
- grant itself permissions.

Every actual domain operation still passes through the server-side Tool
Gateway, which authenticates the sandbox, resolves the run's user/Workspace and
enforces authorization.

## 6. Observability

Structured events (no memory text, skill content, secrets or host paths):

| Event | Meaning |
|---|---|
| `AGENT_MEMORY_UNAVAILABLE` | Native memory/skills could not be read (home/runtime/helper) |
| `AGENT_MEMORY_APPROVED` / `AGENT_MEMORY_REJECTED` | Owner decision applied |
| `AGENT_MEMORY_APPROVAL_DENIED` | Approval refused because credential-shaped content was detected |
| `AGENT_MEMORY_DELETED` | Owner removed one memory entry |
| `LLM_REQUEST_STARTED` (DEBUG) | Tool names exposed to the model (count/names only) |

`deploy/scripts/healthcheck.py` reports bound Hermes homes, sandbox posture and
pending-write count. `runtime-facts.json` / `runtime-verification.json` remain
the sandbox posture source.

Diagnostic distinctions: memory disabled (`AGENT_MEMORY_ENABLED=false`),
unavailable (no verified home/runtime/helper), permission denied (home mode or
owner mismatch), pending approval required, approval rejected, skill missing or
invalid (Hermes tool result).

## 7. Configuration reference

| Variable | Default | Meaning |
|---|---|---|
| `AGENT_MEMORY_ENABLED` | `true` | Enable native `MEMORY.md`/`USER.md` and the `memory` tool |
| `AGENT_MEMORY_WRITE_APPROVAL` | `true` | Stage memory writes for owner approval |
| `AGENT_SKILLS_ENABLED` | `true` | Enable native skills discovery/management |
| `AGENT_SKILLS_WRITE_APPROVAL` | `true` | Stage user skill writes for approval |
| `AGENT_BUNDLED_SKILLS_PATH` | `<repo>/deploy/hermes-skills` | Read-only curated skill directory |
| `AGENT_HERMES_ADMIN_PATH` | `<repo>/deploy/hermes-admin` | Native admin helper directory |
| `AGENT_SANDBOX_ROOT` | production `/var/lib/researchflow/hermes/sandboxes` | Per-user persistent homes |

All OCI/runtime variables from M9-B.6 still apply. There is no new database
model or migration.

## 8. Operations

### First provision

1. Configure the variables above.
2. Ensure `AGENT_BUNDLED_SKILLS_PATH` exists and contains the five skills.
3. Ensure the runtime rootfs and admin helper exist.
4. Run one Agent request per user. Provisioning writes the config, copies the
   plugin, mounts the read-only skills dir and creates the ownership marker.
5. Open the Agent page; the "Personal memory & skills" panel lists memory,
   pending writes and the skill inventory.

### Upgrade from M9-B

Existing homes have no ownership marker and their `config.yaml` has memory
disabled. Stop each `rf-hermes-<sandbox>.scope` so the supervisor's health check
fails, then run one Agent request per user. Provisioning writes the marker and
the new config without deleting `memories/`, `skills/` or `pending/`.

### Restart

App/worker restart does not delete homes. The next run re-provisions the relay
and reuses the same home, memory and skills. A kill/recovery cycle was validated
(`PAUSED` → new PID/endpoint → `SUCCEEDED`) with memory and skills intact.

### Backup and restore

`deploy/scripts/backup.sh` now includes a `hermes-homes.tar.gpg` artifact with
each user's `memories/`, `skills/`, `pending/`, `config.yaml` and ownership
marker (plus `SOUL.md` when present), hashed in `homes-manifest.json`.
`restore-verify.sh` restores it to `--target-hermes-root` and verifies every
file hash. Memory/skills are therefore part of the tested restore, not an
untested side channel.

## 9. Troubleshooting

| Symptom | Cause | Action |
|---|---|---|
| Panel says `persistent-home-not-provisioned` | Legacy home without marker, or no provision yet | Run one Agent request or stop the sandbox scope and let it re-provision |
| `native-memory-administration-unavailable` | Runtime/rootfs/admin helper/home missing | Check `AGENT_OCI_ROOTFS`, `AGENT_HERMES_ADMIN_PATH`, home marker and service logs |
| Pending write stays after approve | Hermes refused the write (stale entry, limit) | Read the detail; reject and recreate, or consolidate memory |
| `SECRET_BLOCKED` | Credential-shaped content in the staged write | Do not store credentials in memory; reject the write |
| Memory not recalled next conversation | Write was staged and not approved, or memory disabled | Approve it; check `memory.memory_enabled` |
| Skill not listed | Wrong name/category, disabled, or external mount missing | Check `skills-list`, `AGENT_BUNDLED_SKILLS_PATH`, sandbox config |
| User skill edit rejected | Approval required or validation failed | Review the diff, approve, or fix the frontmatter |
| Two users see the same skill | Only `hermes-bundled`/`researchflow-bundled` skills are shared by design | User-created skills live in that user's home only |

## 10. Known limitations

- M9-B.6 host limitations still apply: AppArmor needs a root profile load;
  cgroup `cpu.max` needs controller delegation; Compose was not executed on the
  validation host; browser E2E over HTTPS needs TLS.
- Memory/skill approval is a file-backed native queue. It is per user, not a
  multi-approver workflow; ResearchFlow does not add a second approval engine.
- Secret detection is pattern-based. It cannot prove every semantic secret is
  absent; the owner reviews the diff.
- Semantic cross-workspace leakage cannot be fully classified server-side.
  The policy is enforced by Hermes' memory prompt, approval review and the
  prohibition on dumping research knowledge into memory.
- Workspace-scoped skill directories are not a Hermes v1.0.0 feature. M9-C
  does not invent one; bundled skills are global read-only, user skills are
  per user.
- The local Qwen3 model is inconsistent about choosing `memory` versus
  `skill_manage` and about tool names. M9-C proves the tools are exposed and
  functional; it does not tune model behavior. A stronger model or prompt
  policy is a separate change.
- No upstream Hermes modification and no Hermes upgrade was performed.
