# M9-A.1 — Runtime Operational Validation & Production Readiness — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Baseline:** `main` at `c6268ff16e8450761ebe4cd31400258727493af5`
**Pinned Hermes:** v1.0.0, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`

---

## A. Executive summary

M9-A.1 built the real pinned Hermes image, ran Hermes in two independent
non-root sandboxes, loaded the ResearchFlow plugin, exercised a real tool call
through the Tool Gateway, streamed a run through the LLM Proxy, persisted the
canonical run/messages/steps/tool calls in PostgreSQL, reconnected an SSE client
mid-stream without duplicates, cancelled a live run, killed a runtime and
verified recovery, and completed a real Chromium browser E2E with two users.

Eight product defects were found and fixed:

1. Dockerfile build context, Python-version and install-method defects.
2. Plugin discovery/enablement defects (`kind: exclusive` detection, missing
   `plugins.enabled`, package not copied into `HERMES_HOME`).
3. Worker path-alias command that could not start.
4. Duplicate canonical `AgentToolCall` rows from gateway + event bridge.
5. SSE duplicate-frame processing, lost partial text on reconnect, and late
   success overwriting a cancelled run.
6. Missing runtime heartbeat detection and stale-worker recovery.
7. UI refresh/resume, delayed-callback cross-run stream closure, send-before-
   conversation, conversation ordering, and cancellation refresh defects.
8. Concurrent send leaving an orphan user message.

The implementation is runtime-verified. Three production gates remain:

- The OCI container itself could not be started on this host (no setuid
  `newuidmap`); the image root filesystem was executed under bubblewrap with a
  real non-root UID and namespaces instead.
- No real LLM provider credential exists in the environment. Live tests used a
  local OpenAI-compatible HTTP provider, not an LLM.
- Production seccomp/AppArmor and network-egress enforcement were not applied by
  the local bubblewrap harness.

M9-B can safely begin because the Tool Gateway authorization, plugin dispatch,
canonical persistence and recovery behavior are verified. Production rollout of
M9-A itself remains gated on the three items above.

## B. Runtime evidence

| Item | Value |
|---|---|
| Hermes source | `https://github.com/NousResearch/hermes-agent` |
| Release | v1.0.0 |
| Commit | `2e0157dd930767521e3f9ed1a7f61a7b59a0576d` |
| Source files verified | 3,848 selected runtime files, all Git blob SHAs matched GitHub’s tree |
| Source bytes | 74,622,438 |
| Source manifest SHA-256 | `e5e06b96225254b718b499d1873ad933c096b81b3b3cd138a3157139b5509e5e` |
| Image ID | `558618634f77f4a731352966827ff8b10792daa8899c1def5d8b7d46158cc8bd` |
| Image digest | `sha256:23faa6d72152659bfbd9813881ed89f51350b73497e387f093ce21a8a9164b45` |
| Image size | 389,300,662 bytes |
| Python | 3.14.11 |
| Commit marker | `/opt/researchflow/HERMES-COMMIT` = pinned commit |
| MIT notice | preserved; SHA-256 `15557f5853f3906298ffc1da1b977def39b65bd7f7c63d6cc3d5161ea5c505e3` |
| SBOM | 78 packages in `/opt/researchflow/sbom.txt` |
| Plugin doctor | `researchflow_hermes 1.0.0 (standalone)`, 2 tools, 0 hooks |
| Plugin tests in image | 5/5 passed |
| Runtime health | `GET /health` → 200 for both sandboxes |
| Parallelism | 2 independent sandboxes on 39101/39102, separate homes and tokens |
| Runtime supervisor | One sandbox row per user; idempotent re-provisioning; no shared fallback |

Image build used Podman/Buildah **chroot isolation** because the host has no
setuid `newuidmap`. The image was exported and run as a root filesystem under
bubblewrap with UID 10001. An OCI-runtime start is **not claimed**.

## C. Security evidence

| Check | Actual command / observation | Result |
|---|---|---|
| Non-root | `id` inside sandbox → `uid=10001(hermes) gid=10001(hermes)`; UID map `10001 0 1` | PASS |
| No privilege gain | `/proc/self/status` → `NoNewPrivs: 1`, `CapEff: 0000000000000000` | PASS |
| Read-only root | `touch /etc/rf-probe` → `Read-only file system` | PASS |
| No host source | `ls /home/mehd` → `No such file or directory` | PASS |
| No unrestricted env | sandbox env has no `DATABASE_URL`, `AUTH_SECRET`, provider key; only scoped sandbox token | PASS |
| Capabilities | all dropped; no `--cap-add` in the Hermes sandbox | PASS |
| PID/IPC/UTS/cgroup/user namespaces | `--unshare-user --unshare-pid --unshare-ipc --unshare-uts --unshare-cgroup`; `/proc/1/comm` = `bwrap` | PASS |
| seccomp | `/proc/self/status` → `Seccomp: 0` in the local bwrap harness | **NOT VERIFIED** |
| AppArmor | `/proc/self/attr/current` → `unconfined` in the local bwrap harness | **NOT VERIFIED** |
| Network, isolated | with `--unshare-net`, PostgreSQL 5432, app 3000 and `1.1.1.1:443` all blocked | PASS |
| Network, execution | shared host loopback for app/provider reachability; DB port reachable at network layer | **LIMITATION** |
| Resource limits | `Max processes 8192`, `Max open files 4096`, `Max address space 6 GiB` | PASS |
| Per-user runtime | separate homes, ports, tokens; A token → B API `401`; B token → A API `401` | PASS |
| Per-user files | A sandbox sees only its bound `/home/hermes`; B home is a separate host directory | PASS |
| Cross-user data | B → A conversation/run `404`; B → A Agent page `307 /no-access` | PASS |
| Workspace isolation | A → B conversation list `404`; A conversation with B project `404 Project not found` | PASS |
| Membership revocation | disabled membership → Tool Gateway `403 FORBIDDEN` | PASS |
| Forged identity | `args.userId` → `400 INVALID_ARGUMENT` | PASS |
| Invalid/unknown tool | bad token `401`; unknown tool `404` | PASS |
| Cross-session token | A token + B session → `404 NOT_FOUND` | PASS |
| Provider key isolation | provider key decrypted only in ResearchFlow; not in sandbox env/logs/responses | PASS |
| Sandbox token revocation | status changes/secret rotation; no TTL; documented below | PASS with limitation |

The local sandbox shares the host network for execution because the unprivileged
environment cannot build a veth/egress-filter path. A separate `--unshare-net`
probe proves the Hermes rootfs has no implicit network capability. Production
must enforce the documented egress allowlist in the OCI runtime/network policy.

## D. End-to-end evidence

### D.1 Request path exercised

```text
Chromium / public API
  → ResearchFlow Agent API (session + route Workspace)
  → PostgreSQL AgentRun + BackgroundTask(agent.run)
  → background worker
  → per-user Hermes sandbox (Python 3.14.11, v1.0.0)
  → ResearchFlow LLM Proxy (workspace LlmConfig)
  → test OpenAI-compatible HTTP provider
  → Hermes plugin
  → ResearchFlow Tool Gateway
  → canonical AgentToolCall / AgentStep / AgentRunEvent / AgentMessage
  → SSE back to the browser
```

### D.2 Provider

The live tests used a **local, real HTTP OpenAI-compatible provider** that emits
a tool call and then a final answer containing the authorized tool result. It is
not an LLM. A real provider smoke test is **BLOCKED**: no provider credential is
present in the environment, and none was invented or exposed.

### D.3 Canonical run

- `AgentRun.status = SUCCEEDED`
- `hermesRunId` correlated to the Hermes run
- assistant message persisted exactly once, `COMPLETE`
- one `AgentStep` (`TOOL`, `SUCCEEDED`)
- one `AgentToolCall` for the call, with `authorization=ALLOWED`,
  `status=SUCCEEDED`, `hermesToolCallId=call_m9a1_1`, linked `stepId`
- tool result contained the current run’s `runId`, `conversationId`,
  `agentId`, `workspaceId`, `RUNNING` status and read-only policy

### D.4 SSE reconnect

- First client read sequences 0–13 and disconnected.
- Reconnect sent `Last-Event-ID: 13`, resumed at 14.
- Union 0–70: 71 unique events, no duplicate sequence, one assistant message.

### D.5 Cancellation

- Public cancel returned 200 and set `CANCELLING`.
- Hermes status became `cancelled`.
- Canonical run became `CANCELLED`; assistant message was `PARTIAL`.
- A cancelled run is never overwritten by late success.

### D.6 Recovery

- Abrupt Hermes process kill: worker detected loss in ~1 s and persisted
  `PAUSED` (`runtime_unknown`).
- Graceful interruption: `PAUSED` (`runtime_interrupted`).
- Sandboxes were reprovisioned; the original conversation and `PAUSED` run
  remained readable through the public API.
- Stale worker-restart runs are paused with `runtime_worker_lost` and never
  replayed.

### D.7 Browser E2E

`apps/web/tests/agent-runtime.spec.ts` passed **2/2** in Chromium:

- login → Agent page → new conversation → send → streamed answer;
- refresh → persisted answer and `SUCCEEDED`;
- slow run → cancel → `CANCELLED`;
- User B cannot access User A’s Workspace.

## E. Test matrix

| Category | What ran | Result |
|---|---|---|
| Source-level / unit | Web, core, DB package, storage | 1463 + 223 + 110 + 2 passed; known skips |
| Mock/contract | Hermes client/SSE, plugin handlers, sandbox policy, runtime init | 6 + 4 + 8 + 2 passed; 1 plugin skip on host |
| Real PostgreSQL | M9-A DB suites on freshly migrated `researchflow_m9a1_final_test` | **27/27 passed** |
| Real container | Image build + rootfs inspection | Build PASS; **OCI start BLOCKED** (no setuid newuidmap) |
| Real Hermes runtime | Two sandboxes, plugin doctor, run, SSE, cancel, kill/restart | **PASS** under bubblewrap |
| Real provider | — | **BLOCKED** (no credential) |
| Real browser E2E | Chromium against live app + Hermes + provider stub | **2/2 passed** |

Regression totals:

| Suite | Files / tests |
|---|---|
| Web | 174 files; **1463 passed**, 470 skipped |
| Core | **223 passed** |
| DB package | **110 passed**, 205 skipped (DB-gated) |
| Storage | **2 passed** |
| M9-A DB | **27 passed** |
| Browser E2E | **2 passed** |
| Plugin (image) | **5 passed** |
| Runtime init | **2 passed** |
| Typecheck/lint (all packages) | passed |
| Next.js production build | passed |
| Prisma validate + fresh migration deploy | passed |
| `git diff --check` | passed |

Skipped reasons: DB-gated suites without `M9A_TEST_DATABASE_URL`; the host
plugin ABC test skips because the real runtime is only inside the image (5/5
there); browser suite is opt-in via `M9A1_RUNTIME_E2E=1`.

## F. Remaining limitations

| # | Limitation | Risk | Production impact | Follow-up | Blocks M9-B? | Blocks production? |
|---|---|---|---|---|---|---|
| 1 | OCI container start not verified | Runtime isolation differs from deployment | **High** | Run image on Docker/Podman with setuid newuidmap; verify non-root/read-only/caps/seccomp/AppArmor/egress | No | **Yes** |
| 2 | Real LLM provider not tested | Provider compatibility unknown | Medium | Add a real workspace key and run a minimal smoke test; do not print it | No | **Yes** |
| 3 | Local execution shares host network | Egress policy unverified locally | High in production | Enforce egress allowlist in OCI network policy; verify PostgreSQL blocked | No | **Yes** |
| 4 | Seccomp/AppArmor unconfined in bwrap | Kernel attack surface | Medium | Apply runtime profiles and verify from inside | No | **Yes** (security policy) |
| 5 | Sandbox tokens have no TTL | Long-lived scoped credential | Low | Rotate `AGENT_INTERNAL_SECRET` / status transitions; add TTL in M9-B hardening | No | No |
| 6 | LLM proxy rate limit is process-local | Multi-replica overspend | Medium | Shared store/Rate limit at edge | No | No for single replica |
| 7 | Hermes session retains prior tool results across failed turns | Model may reuse stale context | Low (same user/Workspace) | Add canonical-history replay/rotation in M9-B hardening | No | No |
| 8 | M9-A tools are probes only | No research capability yet | By design | M9-B | — | No |

Production rollout is **not** claimed until 1–4 are verified.

## G. Git delivery

| Item | SHA |
|---|---|
| Feature branch | `feat/m9a1-runtime-validation` |
| Feature commit | `64903a4bf161643ff184b5b212a43bd13fd915dc` |
| Remote feature | `64903a4bf161643ff184b5b212a43bd13fd915dc` |
| Merge strategy | `git merge --no-ff` |
| Merge commit | `2b3bc85eaf9dae63c4b9e725cba3cfa1b4661a92` |
| Post-merge tree equality | `f915b940c083a407825b220a4f54105435255c4c` (feature = main) |
| Final remote `main` | docs-only metadata commit containing this report; exact SHA verified with `git ls-remote` and reported in the delivery response |

`2b3bc85eaf9dae63c4b9e725cba3cfa1b4661a92` is the integration result. The
metadata commit changes only this report/execution log and does not alter the
merged tree. No force push was used.

## H. M9-B readiness

**M9-B can safely begin.** The verified boundary is exactly the one M9-B needs:
authenticated user/Workspace resolution, server-controlled tool authorization,
bounded results, canonical tool-call records, idempotent events, cancellation,
and recoverable interruption. M9-B must keep using the same Tool Gateway and
must not treat Hermes prompts as a security boundary.

M9-B must not be used to bypass the production gates above. The read-only
research tools can be developed and tested against the validated sandbox, but
production exposure remains gated on OCI isolation, egress/seccomp/AppArmor, and
a real-provider smoke test.

## I. Scope confirmation

M9-B research tools, M9-C memory/skills, M9-D writes, M10, External Research,
Vane and Perplexica were **not started**. No Hermes core source was modified.
