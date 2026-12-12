# M9-C — Hermes Native Memory & Skills Integration Plan

**Date:** 2026-12-12
**Baseline inspected:** `main` `52fc4c2ca260ccab90565ca6fa63651639804254` (M9-B.6 delivery)
**Reported baseline in mission:** `fa3a848d70dbf4435f09bc30b75d6c7cc8052f9d`
**Difference:** the checkout is three commits ahead of the reported SHA. Remote `main`
matches `52fc4c2`; the M9-B.6 feature and merge are present and the worktree is clean.
No history was rewritten.

## 1. Native Hermes v1.0.0 capability evidence

Source inspected in the pinned runtime rootfs at
`/home/mehd/researchflow/hermes/rootfs/opt/hermes` (Hermes v1.0.0,
commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`).

| Capability | Present in pinned v1.0.0 | Configuration required | Integration required | Evidence |
|---|---|---|---|---|
| `MEMORY.md` + `USER.md` stores | Yes | `memory.memory_enabled`, `memory.user_profile_enabled` | Enable in generated `config.yaml` | `tools/memory_tool.py`, `tools/memory_tool_store.py`, `agent/agent_init.py` |
| Cross-session memory load | Yes | Memory enabled | Persistent `HERMES_HOME` | `MemoryStore.load_from_disk`, frozen system-prompt snapshot |
| Native `memory` tool | Yes | `memory` toolset enabled | Add to `platform_toolsets.api_server`; remove from `disabled_toolsets` | `tools/memory_tool.py` |
| Memory write approval | Yes | `memory.write_approval: true` | ResearchFlow approval surface/API | `approval/write_approval.py` |
| Pending memory store | Yes, file-backed | Approval on | Read/apply via native helper | `<HERMES_HOME>/pending/memory/<id>.json` |
| `skills/` discovery | Yes | `skills` toolset enabled | Add to platform toolsets | `tools/skills_tool.py`, `agent/skill_utils.py` |
| `SKILL.md` progressive disclosure | Yes | Skills enabled | None (native) | `skills_list` / `skill_view` |
| User skill creation/editing/deletion | Yes | `skills` toolset enabled | Native `skill_manage` through Hermes | `tools/skill_manager_tool.py` |
| Skill write approval | Yes | `skills.write_approval: true` | ResearchFlow approval surface/API | `approval/write_approval.py`, `skill_pending_diff` |
| Read-only external skill dirs | Yes | `skills.external_dirs` | Mount a curated read-only directory | `cli-config.yaml.example` §skills |
| Bundled skill sync | Yes | Native default | None; ResearchFlow uses an external dir instead of writing bundled skills into the home | `tools/skills_sync.py` |
| Skill execution | Yes, instructions only | `skills` toolset | Skills call ResearchFlow tools | `tools/skills_tool.py` |
| Per-user Hermes home | Yes | `HERMES_HOME` | Existing per-user bind mount | `oci-driver.ts`, `hermes_constants.py` |
| Native skill listing API | Yes | API server | `GET /v1/skills` | `gateway/platforms/api_server.py` |
| Memory/skill management HTTP API | No | — | ResearchFlow wrapper around native pending/applier code | API routes are runs/sessions/skills-list only |

Conclusions:

- Native memory and native skills are fully present in v1.0.0. M9-C must **not**
  build a second engine.
- The approved production design is: enable the native subsystems, keep
  `HERMES_HOME` on the existing per-user persistent mount, stage memory and
  skill writes through the native approval gate, and apply/reject them with the
  native applier executed in a one-shot, unprivileged OCI container over the
  same rootfs and home.
- ResearchFlow adds no Prisma model for `MEMORY.md`, `SKILL.md` or pending
  records. The filesystem is the correct persistence layer for this Hermes
  release.
- Workspace/Project research knowledge remains in PostgreSQL and is reachable
  only through the existing read-only research tools.

## 2. Architecture

```text
ResearchFlow app/worker (host native)
  └─ per-user HERMES_HOME  (0700, persistent)
       ├─ memories/MEMORY.md, USER.md      native Hermes
       ├─ skills/                            native Hermes user skills
       ├─ pending/{memory,skills}/*.json     native approval queue
       └─ config.yaml                        generated: native memory+skills on

Sandbox (per user, OCI, no network route)
  ├─ /home/hermes            ← per-user home (rw)
  ├─ /opt/researchflow-skills ← curated bundled skills (ro)
  └─ Hermes gateway with `researchflow`, `memory`, `skills` toolsets

ResearchFlow approval API
  └─ one-shot OCI container (same rootfs/home, no caps, seccomp, read-only root)
       └─ deploy/hermes-admin/admin_cli.py → native Hermes applier
```

## 3. Work packages

| WP | Scope |
|---|---|
| A | Enable native memory + skills in the generated Hermes config and toolsets |
| B | Persistent-home ownership/mount validation and fail-closed behavior |
| C | Curated read-only ResearchFlow skills mounted as an external dir |
| D | Native pending-write inspection and approve/reject through the native applier |
| E | ResearchFlow API + Agent UI for memory, pending approvals and skill inventory |
| F | Secret redaction/refusal policy and structured observability |
| G | Tests: config, binding, policy, plugin, real sandbox persistence/isolation |
| H | Documentation and git delivery |

## 4. Non-goals

No new memory engine, no skill engine, no workspace memory platform, no
Perplexica/web research, no M9-D artifacts, no Hermes upgrade, no UI redesign.
