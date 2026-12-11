# M9-A.1 — Runtime Operational Validation — Execution Log

**Status:** complete; delivered on the M9-A.1 feature branch.
**Date:** 2026-12-11.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`.
**Baseline:** `main` at `c6268ff16e8450761ebe4cd31400258727493af5`.
**Scope:** M9-A.1 only. M9-B/C/D, M10 and External Research were not started.

---

## 1. Initial Git and environment audit

| Item | Observed |
|---|---|
| Branch | `main` |
| HEAD | `c6268ff16e8450761ebe4cd31400258727493af5` |
| Upstream | `origin/main`, 0/0 divergence |
| Working tree | clean |
| Worktrees | unrelated `paper-viewer` (`ff0436b`, dirty) plus M5–M8 worktrees |
| Node / pnpm | v24.13.0 / 10.30.3 |
| Python | 3.10.12 system, 3.12.11 at `/usr/local/bin/python3.12` |
| PostgreSQL | 16.14, accepting connections |
| Docker / Podman | **not installed** |
| bubblewrap | `/usr/bin/bwrap`; user namespaces work |
| setuid `newuidmap` | absent; `sudo` requires a password |

No reset, clean, broad restore, unsafe stash, force push, `git add .` or
`git add -A` was used. The unrelated worktree was not touched.

## 2. Container runtime investigation

A user-level Podman 3.4.4 toolchain was extracted under `/tmp/opencode`; no
system packages or global configuration were changed. Podman initializes inside
a bubblewrap user namespace with an explicit capability set and successfully
pulls OCI images.

The host has `/etc/subuid` and `/etc/subgid`, but no setuid `newuidmap`/
`newgidmap`. Consequently:

- `podman run --uidmap ...` fails (`/proc/<pid>/uid_map: Operation not permitted`);
- rootful `crun`/`runc` in the single-ID user namespace cannot map a non-root
  container UID;
- an OCI container with the image's `USER hermes` (10001) cannot be started.

This is an environment limitation. The image was built with Podman/Buildah
**chroot isolation**, exported, and executed under bubblewrap with a real
non-root UID mapping (`10001` → host `1000`), real user/mount/PID/UTS/IPC/cgroup
namespaces, read-only root and no capabilities.

Container image metadata:

| Item | Value |
|---|---|
| Image ID | `558618634f77f4a731352966827ff8b10792daa8899c1def5d8b7d46158cc8bd` |
| Digest | `sha256:23faa6d72152659bfbd9813881ed89f51350b73497e387f093ce21a8a9164b45` |
| Size | 389,300,662 bytes |
| Python | 3.14.11 |
| Configured user | `hermes` (10001) |
| Entrypoint | `/opt/researchflow/entrypoint.sh` |
| CMD | `hermes gateway` |

## 3. Defects found and fixed

### 3.1 Dockerfile could not build

- `COPY hermes-plugin` was relative to `services/hermes`, but the package lives
  at `services/hermes-plugin`; the documented build context could never work.
- `pip install git+…@commit` is rejected by upstream `setup.py`, which forbids
  wheel/sdist builds outside Nix.
- Plain pip cannot resolve the lockfile override
  (`Pillow==13.0.0` vs `browser-harness`'s `pillow==12.3.0`).
- Python 3.12 installs the package but **no runtime dependencies**; `uv.lock`
  declares Python 3.14 as the supported runtime.
- `python:3.14-slim` lacks `groupadd`/`useradd`.

Fixes: build from the repository root; Python 3.14; `uv==0.13.14` with
`uv sync --frozen`; pinned source archive with optional SHA-256 verification;
script-based download/extraction; script-based user creation; explicit build
context and updated README.

### 3.2 Plugin was never enabled

- Hermes standalone plugins are opt-in (`plugins.enabled`).
- Hermes auto-detected the plugin as `kind: exclusive` because its `__init__.py`
  imports `MemoryProvider`, and the general loader skips exclusive plugins.
- Installing the package does not place it under `$HERMES_HOME/plugins`, so
  discovery found nothing.

Fixes: manifest declares `kind: standalone` and `provides_tools`; the sandbox
config writes `plugins.enabled: [researchflow_hermes]`; the image entrypoint
copies the plugin into the per-user home after the volume is mounted.

### 3.3 Worker could not start from the documented command

`tsx` run from `packages/db` did not load the web `@/` alias. The root
`tasks:worker` script and Compose worker command now pass
`--tsconfig ../../apps/web/tsconfig.json`.

### 3.4 Duplicate canonical tool-call rows

The gateway and event bridge each created an `AgentToolCall` for one Hermes
call. Fixes: the plugin forwards Hermes `tool_call_id`; the gateway adopts the
event projection row; the bridge merges a late gateway row into the projection;
the bridge no longer overwrites an authoritative result preview.

### 3.5 SSE idempotency/state gaps

- Repeated non-terminal frames created duplicate steps/tool calls. They are now
  ignored after the event row already exists.
- `loadBridgeState` reconstructed no text; it now rebuilds deltas from canonical
  events.
- A late `run.completed` could be returned as `SUCCEEDED` even when the run was
  already `CANCELLED`; terminal helpers now return the effective canonical
  status.

### 3.6 Runtime loss/recovery gaps

- The worker had no heartbeat monitor; a dead runtime left the SSE socket and
  run hanging until the full timeout. A 5 s Hermes status probe now aborts the
  stream and pauses the run.
- A worker restart left a stale `RUNNING` run. A stale run without a heartbeat
  becomes `PAUSED` (`runtime_worker_lost`) and is never replayed.
- `run.interrupted` mapped to terminal `FAILED`; it now maps to recoverable
  `PAUSED` (`runtime_interrupted`).

### 3.7 UI/state gaps

- The Agent page did not resume streaming after refresh. It now subscribes to
  an active run and replays canonical events.
- A delayed completion callback from a previous run could close a newer run's
  stream; it is now guarded to the current source.
- Send was enabled before a conversation existed; it is disabled until an
  active conversation is selected.
- Conversation ordering put `NULL lastMessageAt` first under PostgreSQL `DESC`;
  nulls now sort last.
- Cancellation now clears the active-run view immediately and refetches after
  message persistence.

### 3.8 Concurrent send orphan message

Two simultaneous sends could insert a user message before the second run was
rejected. Message and run creation are now one transaction; a rejected send
rolls the message back.

## 4. Runtime validation

### 4.1 Security probe (inside the sandbox)

Command shape:

```bash
bwrap --unshare-user --uid 10001 --gid 10001 \
  --unshare-pid --unshare-ipc --unshare-uts --unshare-cgroup \
  --ro-bind <image-rootfs> / \
  --bind <per-user-home> /home/hermes \
  --bind <per-user-tmp> /tmp --bind <per-user-run> /run \
  --dev /dev --proc /proc ...
```

Observed:

| Check | Result |
|---|---|
| Effective UID/GID | `uid=10001(hermes) gid=10001(hermes)` |
| UID map | `10001 0 1` |
| Capabilities | `CapEff: 0000000000000000` |
| No-new-privs | `NoNewPrivs: 1` |
| Root filesystem | read-only (`touch /etc/rf-probe` → `Read-only file system`) |
| Host repo | `/home/mehd` absent |
| Secret env | no `DATABASE_URL`, `AUTH_SECRET`, provider key or token in the sandbox env beyond the scoped sandbox token |
| PID namespace | `cat /proc/1/comm` → `bwrap`; only sandbox processes visible |
| Seccomp | `Seccomp: 0` (not applied in the local bwrap harness) |
| AppArmor | `unconfined` in the local bwrap harness |
| Network namespace probe | with `--unshare-net`, PostgreSQL, app port and 1.1.1.1 are all blocked |
| Shared-net execution | host loopback is reachable (documented validation limitation; production must enforce the egress allowlist) |
| Resource limits | `Max processes 8192`, `Max open files 4096`, `Max address space 6 GiB` |
| Per-user homes | separate `/tmp/opencode/m9a1-runtime/a` and `.../b` |
| Tokens | different per sandbox; A token → B API `401`; B token → A API `401` |

### 4.2 Image and plugin

- Image built successfully from `services/hermes/Dockerfile` at the pinned
  commit; the source archive contained 3,848 selected files (74,622,438 bytes)
  whose Git blob SHAs all matched GitHub's tree for
  `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`. Aggregate manifest SHA-256:
  `e5e06b96225254b718b499d1873ad933c096b81b3b3cd138a3157139b5509e5e`.
- `/opt/researchflow/HERMES-COMMIT` = pinned commit.
- MIT license preserved; SHA-256
  `15557f5853f3906298ffc1da1b977def39b65bd7f7c63d6cc3d5161ea5c505e3`.
- SBOM: 78 installed packages in `/opt/researchflow/sbom.txt`.
- `hermes plugins doctor` reports `researchflow_hermes 1.0.0 (standalone)`,
  2 tools, 0 hooks.
- Plugin suite against the real installed Hermes runtime: 5/5 passed.

### 4.3 Live end-to-end path

Test users/workspaces were seeded in a disposable PostgreSQL database; two
sandboxes ran on ports 39101/39102.

Successful run:

- Public API created a conversation and a durable `agent.run` task.
- Worker claimed it, created a Hermes run with `Idempotency-Key = AgentRun.id`.
- Hermes called the provider profile; the provider emitted a tool call.
- Hermes dispatched `research_get_run_context` through the plugin and Tool
  Gateway.
- The gateway resolved the active run, workspace and membership; result was
  `RUNNING`, correct run/conversation/workspace ids, read-only policy.
- The assistant message persisted once; the run became `SUCCEEDED`.
- Exactly one `AgentToolCall` row remained, with:
  `toolName=research.get_run_context`, `status=SUCCEEDED`,
  `authorization=ALLOWED`, `hermesToolCallId=call_m9a1_1`, `stepId` attached.

### 4.4 SSE disconnect/reconnect

- First client read sequences 0–13, then disconnected.
- Reconnect sent `Last-Event-ID: 13` and started at sequence 14.
- Union of sequences 0–70 had no duplicates; 71 canonical events; one assistant
  message.

### 4.5 Cancellation

- Cancellation API returned 200 and set `CANCELLING`.
- Hermes `GET /v1/runs/{id}` reported `cancelled`.
- Canonical run: `CANCELLED`; assistant message: `PARTIAL`; late data did not
  overwrite the terminal state.

### 4.6 Interruption and recovery

- Abrupt `SIGKILL` of the Hermes process: worker detected the lost runtime in
  about 1 s, stopped the run and persisted `PAUSED` (`runtime_unknown`).
- Graceful interruption produced `PAUSED` (`runtime_interrupted`) after the
  mapping fix.
- Sandboxes were reprovisioned; the original conversation and `PAUSED` run
  remained readable (HTTP 200), proving canonical state survived runtime
  replacement.

### 4.7 Tool Gateway negative tests

| Request | Result |
|---|---|
| Invalid token | `401 UNAUTHENTICATED` |
| A token + B session | `404 NOT_FOUND` |
| Forged `userId` in args | `400 INVALID_ARGUMENT` |
| Unknown tool | `404 NOT_FOUND` |
| Valid tool | `200 ok` with authorized context |
| Replay of same valid call | `200`, no extra durable row |
| Membership disabled before call | `403 FORBIDDEN` |
| Conversation with a project from another Workspace | `404 NOT_FOUND` |
| User B reading A conversation/run | `404 Workspace not found` |
| User B opening A Agent page | `307` → `/no-access` |

### 4.8 Browser E2E

`tests/agent-runtime.spec.ts` passed 2/2 in Chromium against the live app,
Hermes sandboxes and provider stub:

- login → Agent page → new conversation → send → streamed answer;
- refresh → persisted answer and `SUCCEEDED` run;
- slow run → public cancel → `CANCELLED`;
- User B cannot reach User A's workspace.

## 5. Regression results

| Suite | Result |
|---|---|
| Web unit/component/route | 174 files, **1463 passed**, 470 skipped |
| Core | **223 passed** |
| DB package | **110 passed**, 205 skipped (DB-gated) |
| Storage | **2 passed** |
| M9-A DB suites on fresh DB | **27 passed** |
| Plugin (host) | 4 passed, 1 skipped (real runtime unavailable on host) |
| Plugin (inside image) | **5 passed** |
| Runtime initializer | **2 passed** |
| Browser E2E | **2 passed** |
| Typecheck / lint (all packages) | passed |
| Next.js production build | passed |
| Prisma validate + fresh migration deploy | passed |
| `git diff --check` | passed |

## 6. Remaining production gates

1. OCI container start on a host with setuid `newuidmap` (or a real OCI
   supervisor) and runtime verification of seccomp/AppArmor/egress policy.
2. A real LLM provider credential; the live tests used a local
   OpenAI-compatible HTTP provider, not an LLM.
3. Production network egress enforcement; the local sandbox shared host network.

## 7. Scope confirmation

No M9-B research tool catalog, M9-C memory/skills product features, M9-D write
tools, M10 or External Research work was started. No Hermes core source was
modified.


## 8. Git delivery

| Item | Value |
|---|---|
| Feature branch | `feat/m9a1-runtime-validation` |
| Feature commit | `64903a4bf161643ff184b5b212a43bd13fd915dc` |
| Remote feature | `64903a4bf161643ff184b5b212a43bd13fd915dc` |
| Merge strategy | `git merge --no-ff` |
| Merge commit | `2b3bc85eaf9dae63c4b9e725cba3cfa1b4661a92` |
| Post-merge tree equality | `f915b940c083a407825b220a4f54105435255c4c` (feature = main) |
| Final remote `main` | docs-only metadata commit; exact SHA reported in the delivery response |

No force push, reset, clean, broad restore, unsafe stash, `git add .` or
`git add -A` was used. The unrelated `paper-viewer` worktree was preserved.

*End of execution log.*
