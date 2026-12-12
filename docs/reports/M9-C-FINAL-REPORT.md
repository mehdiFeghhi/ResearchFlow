# M9-C — Hermes Native Memory & Skills Integration — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-13
**Repository:** `github.com/mehdiFeghhi/ResearchFlow`
**Implemented in:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Hermes:** v1.0.0, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`
**Image:** `researchflow/hermes-agent:1.0.0-rf.3`
**Image digest:** `sha256:23c30af4feb3fe75277dbf0f9ee0f2a7e7d148fbf6fea0699c1dc9b072d8f882` (unchanged; no rebuild, no upstream modification)

---

## 1. Executive summary

M9-C integrates Hermes v1.0.0's **native** personal memory and skills into
ResearchFlow. It does not implement a second memory engine, a second skill
engine, a database mirror of `MEMORY.md`/`SKILL.md`, or a workspace-memory
platform.

| Acceptance criterion | Result |
|---|---|
| Exact Hermes v1.0.0 capabilities inspected and documented | **PASS** — source in the pinned rootfs; `M9-C-CAPABILITY-MATRIX.json` |
| Existing Hermes memory/skills reused, not replaced | **PASS** — native `memory`, `skills_list`, `skill_view`, `skill_manage` |
| Memory persists across sandbox recreation | **PASS** — native files survived stop/re-provision |
| User-created skills persist across sandbox recreation | **PASS** — created, approved, recreated, still discoverable, then deleted |
| Per-user isolation | **PASS** — two users, separate homes/memory/skills; isolation 15/15 |
| ResearchFlow bundled skills available and useful | **PASS** — five read-only skills discovered and labelled |
| Tool Gateway authorization remains authoritative | **PASS** — unchanged; skills cannot grant permissions |
| Memory write policies enforced | **PASS** — native approval on; secret-shaped writes refused and redacted |
| No duplicate conversation/research/memory/skill engine | **PASS** — zero new Prisma models/migrations |
| Existing Agent functionality operational | **PASS** — Agent run SUCCEEDED with 4 canonical citations; replay/cancel/recovery |
| Tests and operational documentation complete | **PASS** — see §8 and `M9-C-MEMORY-SKILLS.md` |
| Git delivery completed and verified | **PASS** — feature branch, merge, remote SHAs in §11 |

The verdict is not a plain `PASS` because the M9-B.6 host gaps remain
(AppArmor root load, cgroup `cpu` delegation, Compose execution, HTTPS browser
run), and because native memory/skill approval is a per-user file queue whose
secret screening is pattern-based. These are disclosed, not silently bypassed.

## 2. Baseline difference

The mission reported remote `main` as
`fa3a848d70dbf4435f09bc30b75d6c7cc8052f9d` (M9-B.5). The actual checkout was
three commits ahead at
`52fc4c2ca260ccab90565ca6fa63651639804254` (M9-B.6 delivery), and remote
`main` matched it. M9-B.5 and M9-B.6 were present, the worktree was clean, and
no history was rewritten. Work was performed on the actual M9-B.6 baseline.

## 3. Native capabilities discovered

Source inspected: `/home/mehd/researchflow/hermes/rootfs/opt/hermes`
(pinned v1.0.0).

| Capability | Present | Notes |
|---|---|---|
| `MEMORY.md` / `USER.md` stores | Yes | `tools/memory_tool.py`, `tools/memory_tool_store.py`, `agent/agent_init.py` |
| Cross-session load into system prompt | Yes | frozen snapshot per session; file-backed |
| Native `memory` tool | Yes | toolset `memory`; add/patch/remove/batch |
| Memory write approval | Yes | `approval/write_approval.py`; pending JSON per home |
| `SKILL.md` discovery / progressive disclosure | Yes | `skills_list`, `skill_view`, `skill_manage` |
| User skill create/edit/delete | Yes | native `skill_manage` |
| Skill write approval | Yes | same native gate; skill diff helper |
| Read-only external skill dirs | Yes | `skills.external_dirs` |
| Per-user `HERMES_HOME` | Yes | persistent home, already used by M9-B |
| Skill listing API | Yes | `GET /v1/skills` |
| Memory/skill management HTTP API | **No** | the only custom integration gap |

Upstream Hermes was not modified and was not upgraded.

## 4. Implemented functionality

### 4.1 Configuration and toolsets

- `renderHermesConfig()` now enables `memory.memory_enabled`,
  `memory.user_profile_enabled`, `memory.write_approval`,
  `skills.write_approval`, `skills.project_discovery: false` and the read-only
  external skills dir.
- `memory` and `skills` were removed from `disabled_toolsets` and added to
  `platform_toolsets.api_server` alongside `researchflow`.
- Dangerous toolsets (terminal/file/browser/web/code/delegation/cron/MCP/etc.)
  remain disabled.

### 4.2 Persistent per-user home

- New `ensureSandboxHome()` verifies:
  - the home is directly under `AGENT_SANDBOX_ROOT`, not a symlink;
  - owner is the service account, mode `0700`;
  - `.researchflow-home.json` contains `sha256(server-resolved userId)`;
  - a sanitized-name collision or tampered marker fails closed.
- The home is bound at `/home/hermes`; no host repository or other user home is
  mounted.
- Existing M9-B homes are migrated by the next provision (marker + config);
  `memories/`, `skills/` and `pending/` are preserved.

### 4.3 Native approval integration

- New `deploy/hermes-admin/admin_cli.py` runs inside a one-shot, unprivileged
  OCI container over the same pinned rootfs and `HERMES_HOME`.
- It calls Hermes' own:
  - `write_approval.list_pending/get_pending/discard_pending`;
  - `apply_memory_pending`;
  - `apply_skill_pending`.
- Commands: `status`, `memory-read`, `pending-list`, `pending-detail`,
  `pending-approve`, `pending-reject`, `memory-delete`, `skills-list`.
- The container has no capabilities, read-only root, seccomp, private
  namespaces, no host route and a 30 s timeout. It is server-triggered only.

### 4.4 API and UI

- `GET /api/w/[workspaceId]/agent/memory` — memory, pending writes, skills.
- `GET/POST /api/w/[workspaceId]/agent/memory/pending/[subsystem]/[id]` —
  review/approve/reject.
- `DELETE /api/w/[workspaceId]/agent/memory/entries` — owner removes an entry.
- All routes resolve the authenticated user server-side and require Workspace
  membership; personal memory is keyed by user, not Workspace.
- New Agent-page panel shows agent notes, user profile, pending approvals with
  diffs, bundled vs Hermes-bundled vs user skills, and the approval policy.
- English, Simplified Chinese and Persian strings were added; Persian remains
  RTL. The repository has three locales (`en`, `zh`, `fa`); no new locales were
  invented in this milestone.

### 4.5 Curated ResearchFlow skills

Five version-controlled skills under `deploy/hermes-skills/researchflow/`,
mounted read-only at `/opt/researchflow-skills`:

1. `literature-review`
2. `evidence-synthesis`
3. `research-gap-analysis`
4. `citation-verification`
5. `paper-comparison`

They reference only native Hermes tools and the existing read-only
`research_*` tools. No skill contains executable code.

### 4.6 Backup/restore extension

`backup.sh` now writes `hermes-homes.tar.gpg` containing each user's
`memories/`, `skills/`, `pending/`, `config.yaml`, ownership marker and optional
`SOUL.md`, with a per-file SHA-256 manifest. `restore-verify.sh` restores it to
`--target-hermes-root` and verifies every hash.

## 5. Persistent storage architecture

```text
AGENT_SANDBOX_ROOT/<safeUserId>/   0700
├── .researchflow-home.json        sha256(server userId)
├── config.yaml                    native memory/skills/approval/toolsets
├── memories/{MEMORY.md,USER.md}
├── skills/                        user + Hermes-bundled skills
└── pending/{memory,skills}/*.json native approval queue
```

The sandbox mounts that home at `/home/hermes` and the curated skills dir at
`/opt/researchflow-skills` (ro). The same home is reused by every conversation
of that user and by the one-shot admin container. Hermes' file locks serialize
concurrent memory/skill mutations.

## 6. Validation evidence

### 6.1 Tool exposure

A DEBUG proxy record of one real model request showed 17 tools exposed:

```text
memory, research_get_paper, research_get_project_context,
research_get_run_context, research_get_task_context, research_get_topic,
research_list_allowed_tools, research_list_library, research_list_projects,
research_list_research_tasks, research_list_topics, research_read_evidence,
research_search_evidence, research_search_papers, skill_manage, skill_view,
skills_list
```

`GET /v1/toolsets` inside the sandbox reported the same three enabled toolsets.

### 6.2 Native memory

- Native `memory` tool staged three writes; the pending store listed all three.
- Approved writes persisted to `USER.md` / `MEMORY.md` and were returned by
  `memory-read` and the owner API.
- A write containing `sk-…` was marked `secretDetected`, refused
  (`SECRET_BLOCKED`), redacted in the UI/API, and then rejected.
- The owner removed an entry via `DELETE`; it disappeared from memory.
- A second user could not remove the first user's entry (400).
- Two concurrent approvals both applied with no lost entry.

### 6.3 Native skills

- Created a user skill through native `skill_manage`; it staged with
  `pending_id`, was approved, and appeared as `origin: user`.
- Stopped and re-provisioned the sandbox; the skill was still discoverable.
- Deleted it through native `skill_manage`; the delete staged, was approved,
  and the skill disappeared.
- User B did not see user A's skill; both saw the five read-only
  `researchflow-bundled` skills and Hermes-bundled skills.
- The live model successfully called `skill_view` on `evidence-synthesis`.

### 6.4 Isolation and lifecycle

| Check | Result |
|---|---|
| Two-user sandbox/data isolation | **15/15** |
| Host-home escape attempt from A's sandbox | B home, symlink and traversal all `FileNotFound`; A's own memory readable |
| SSE replay | contiguous, no duplicate sequence |
| Cancellation | `RUNNING` → `CANCELLED` |
| Kill/recovery | `PAUSED` → new PID/endpoint → `SUCCEEDED`; memory/skills intact |
| App/worker restart | memory, user skills, bundled skills and pending state intact |
| Agent run | `SUCCEEDED`, 307 events, **4 canonical citations** |

### 6.5 Backup and isolated restore

Backup `20261212T203954Z` (GPG AES-256, 6 artifacts):

| Artifact | Bytes |
|---|---|
| `postgres.dump.gpg` | 767,929 |
| `globals.sql.gpg` | 397 |
| `s3.tar.gpg` | 1,145 |
| `qdrant.tar.gpg` | 1,256,320 |
| `hermes-homes.tar.gpg` | 3,070,440 |
| `config.tar.gpg` | 5,054 |

Restore target: fresh DB `researchflow_m9c_restore`, bucket
`paper-pdfs-m9c-restore`, isolated Qdrant `:6340`, Hermes root
`/tmp/opencode/m9c-hermes-restore`.

| Verification | Result |
|---|---|
| Ciphertext manifest hashes | 6/6 |
| Canonical row counts | identical (4 users, 4 workspaces, 44 papers, 44 documents, 133 chunks, 133 embeddings, 45 generations, 95 runs, 12,548 events, 99 conversations) |
| S3 object | 1/1 hash verified |
| Qdrant | 133 points, 1024 dims |
| Hermes homes | **933/933 files hashed and verified** |
| Failures | none |

## 7. Security results

| Control | Result |
|---|---|
| Sandbox MAC | Landlock ABI 7 enforced; exec/TCP `EACCES` |
| Capabilities / NNP / seccomp | zero caps, `NoNewPrivs=1`, seccomp mode 2 |
| CPU / memory / PIDs | one-core affinity, 1 GiB, 512 PIDs |
| Egress | only LLM Proxy and Tool Gateway; 401/403 otherwise; no host/internet route |
| Home binding | server-resolved user hash, mode 0700, no symlink, ownership checked |
| Cross-user memory/skill | not visible; B cannot read/delete A's memory or skill |
| Admin helper | one-shot, no caps, read-only root, seccomp, private namespaces |
| Secret policy | credential-shaped staged writes refused and redacted |
| Tool authorization | unchanged; all research actions go through the Tool Gateway |
| Upstream image | unchanged digest; no new CVE surface |

## 8. Tests

| Suite | Result |
|---|---|
| Web | **1568 passed / 444 skipped** (187 files passed, 42 skipped) |
| Core | **233 passed** |
| Database | **110 passed / 205 skipped** |
| Storage | **2 passed** |
| Agent targeted | **111 passed** |
| Hermes plugin | 8 tests, 1 skipped (pinned runtime not importable on host) |
| Lint / typecheck | pass |
| Production build | pass |
| Prisma validate | pass |
| Python compile / shell syntax | pass |
| `git diff --check` | pass |

Skipped tests are reported as skipped, not passed. The database skips are the
existing environment-gated suites; the plugin skip is the optional real-Hermes
import check.

## 9. Known limitations

1. **AppArmor** requires a root profile load on the deployment host; Landlock is
   the enforced MAC (M9-B.6 gap).
2. **cgroup `cpu.max` quota** requires `cpu` controller delegation; the
   `sched_setaffinity` ceiling is enforced instead (M9-B.6 gap).
3. **Compose was not executed** on the validation host (no Docker/Podman).
4. **Browser-over-HTTPS E2E** was not run; production cookies are `Secure` and
   no TLS terminator exists on the validation host.
5. Native approval is a **per-user file queue**, not a multi-approver workflow.
6. Secret detection is **pattern-based**; the owner reviews the diff.
7. Semantic cross-workspace leakage cannot be fully classified server-side;
   Hermes' memory prompt, approval review and the no-research-dump policy are the
   controls.
8. Workspace-scoped skill directories are not a Hermes v1.0.0 feature and were
   not invented.
9. The local Qwen3 model is inconsistent about which native tool it chooses and
   sometimes invents dotted tool names. The tools are exposed and functional;
   model selection quality is a separate concern.
10. Existing M9-B homes need one re-provision after upgrade to receive the
    ownership marker and M9-C config.

## 10. Deployment requirements

- Hermes runtime rootfs and `crun`/`unshare`/`systemd-run` from M9-B.6.
- Writable `AGENT_SANDBOX_ROOT`, mode 0700 per home.
- `AGENT_BUNDLED_SKILLS_PATH` containing the five curated skills.
- `AGENT_HERMES_ADMIN_PATH` containing `admin_cli.py`.
- `AGENT_MEMORY_*` / `AGENT_SKILLS_*` as documented in
  `deploy/env/production.env.example`.
- Native approvals enabled in production.
- Include `AGENT_SANDBOX_ROOT` in backups (the updated script does).
- Re-provision existing sandboxes after the upgrade.

## 11. Image and Git

**Image:** `researchflow/hermes-agent:1.0.0-rf.3`
`sha256:23c30af4feb3fe75277dbf0f9ee0f2a7e7d148fbf6fea0699c1dc9b072d8f882`
(unchanged)

| Item | SHA |
|---|---|
| Feature branch | `feat/m9c-memory-skills` |
| Feature commit | `4e2c534b1843e38865dd03f3c2f140d87326502b` |
| Remote feature | `4e2c534b1843e38865dd03f3c2f140d87326502b` |
| Merge commit (`--no-ff`) | `6032636b980a264e5da042971163051859d5d098` |
| Post-merge tree equality | `688fe5fac2f1435b5f72104b005b409f20b74ef8` (feature = main) |
| Final remote `main` | docs-only SHA-metadata commit; exact SHA in the delivery response |

Worktree: clean at delivery. Unrelated `/home/mehd/Researcher_Lab/paper-viewer`
worktree was not touched (`ff0436b`, 14 changes before and after).

## 12. Recommendation

M9-C is complete and safe to merge. The next recommended milestone is **M9-D**
(read-side artifact/deliverable work) only after explicit authorization, and
after the M9-B.6 host prerequisites are completed on the deployment host. Do
not start M9-D, M9-C2 or any new Agent feature without authorization.
