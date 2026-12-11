# M9-A — Execution Log

**Status:** implementation complete on the M9-A feature branch.
**Date:** 2026-12-11.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`.
**Implementation status:** Hermes foundation implemented; M9-B/C/D not started.

---

## 1. Initial Git audit

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `366ade9285f6d2db1a682deddac3c9600f51ec98` |
| Upstream | `origin/main` = same SHA; 0/0 divergence |
| Staged | none |
| Unstaged tracked | none |
| Untracked | none |
| Worktrees | `paper-viewer` (`feat/m2-multilingual-lexical`, `ff0436b`, unrelated dirty); M5/M6/M7/M8 feature worktrees |

No reset, clean, broad restore, unsafe stash, force push, `git add .` or
`git add -A` was used. The unrelated `paper-viewer` worktree was not touched.

## 2. Environment audit

| Tool | Result |
|---|---|
| Node.js | v24.13.0 |
| pnpm | 10.30.3 |
| Python | 3.10.12 system; 3.12.11 at `/usr/local/bin/python3.12`; `uv` 0.9.4 |
| PostgreSQL | 16.14, accepting connections |
| Redis | 6.0.16, running |
| Docker/Podman | **not installed** |
| Playwright | chromium-1228 installed |

**Consequence:** the container image and per-user container isolation could not
be built/run here. The implementation provides the image and provisioning
contract, enforces a fail-closed policy, and documents the verification gap.

## 3. Hermes source verification

- Project: Nous Research **Hermes Agent** (`NousResearch/hermes-agent`).
- Release v1.0.0, published 2026-12-08; tag object
  `c53eb4ed1981d8343aa7f64dbdf2444b3628a7a1`; commit
  `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`.
- MIT license; no reuse of Nous Research's Google OAuth client.
- Source inspected at the pinned commit: `run_agent.py`, `agent/conversation_loop.py`,
  `tools/registry.py`, `tools/calls.py`, `tools/toolsets.py`, `agent/memory_provider.py`,
  `persistence/sqlite/_schema_ddl.py`, `gateway/platforms/api_server.py`,
  `gateway/platforms/api_server_runs.py`, `hermes_cli/plugins*.py`,
  `providers/base.py`, `plugins/model-providers/README.md`, and the official docs.
- Verified plugin signature, provider profile contract, Runs API/SSE sequence and
  replay, `resolve-unknown`, config keys, and toolset disabling.

## 4. Implementation stages

### Stage 1 — Canonical schema and migration

- Added `Agent`, `AgentConversation`, `AgentMessage`, `AgentRun`, `AgentStep`,
  `AgentToolCall`, `AgentRunEvent`, `AgentApproval`, `AgentArtifact`,
  `AgentSandbox` and their enums.
- Added `AGENT_*` audit actions.
- Migration `20261210235818_m9a_hermes_foundation` with FK/index/unique
  constraints, USER-owner CHECK, non-empty session CHECK, and partial unique
  indexes for one live run per conversation and per agent.
- Applied to a fresh disposable PostgreSQL database; Prisma client regenerated.

**Failure/resolution:** running `prisma format` reformatted the entire existing
schema (1029 insertions/665 deletions) and broke brittle static migration tests
that assert exact spacing. Restored the original schema from `HEAD`, re-applied
only the M9-A additions, and removed an unrelated `RenameIndex` statement that
`migrate dev` had generated. Re-validated and regenerated.

### Stage 2 — Hermes client and SSE

- `HermesClient`: create/get/stop/resolve-unknown/health/streamEvents.
- Strict base-URL policy (https, or loopback http); bearer token; idempotency key.
- SSE parser with `id`/`seq`, `Last-Event-ID` replay, terminal stop.
- Tested against a real local HTTP/SSE server.

### Stage 3 — Sandbox policy, driver and supervisor

- `assertSandboxDescriptor`: non-empty binding, token length, https/loopback,
  process-driver opt-in, home inside sandbox root and outside the repo, egress
  allowlist.
- `ExternalSandboxDriver` (production contract) and `ProcessSandboxDriver`
  (dev-only, env-scrubbed, per-user home, generated safe config and provider
  profile, health/stop).
- DB-backed idempotent supervisor; one sandbox per user; audit on provision.

### Stage 4 — Tool Gateway

- Sandbox token verification, session→conversation→active run resolution,
  Workspace/membership revalidation, identity-field rejection, strict Zod
  schemas, tool-call budget, result bounds, redaction, `AgentToolCall` and audit,
  idempotent replay.
- M9-A tools: `research.get_run_context`, `research.list_allowed_tools`.

### Stage 5 — LLM Proxy

- OpenAI-compatible endpoint; sandbox auth; active-run→Workspace resolution;
  existing `resolveLlmConfig`/encrypted key store; provider override rejection;
  model forcing; token cap; process-local rate limit; streaming/non-streaming;
  provider key never returned.
- `safeFetchUrl` requires HTTPS except an explicitly loopback provider; only the
  approved destination host may resolve privately.

**Failure/resolution:** loopback HTTP providers were rejected by `safeFetchUrl`
(`requireHttps` default). Resolved by requiring HTTPS unless the approved host is
loopback, with `allowPrivateNetwork`/`trustedPrivateHosts` limited to that host.

### Stage 6 — Event bridge

- Append-only idempotent `AgentRunEvent` mirror; derived steps/tool calls;
  lifecycle transitions; delta coalescing; replay truncation handling; reconcile
  via `GET /v1/runs/{id}`; unknown → `PAUSED`; cancelled never overwritten.

### Stage 7 — Worker, cancellation, recovery

- `agent.run` handler registered in `task-types.ts` and `task-worker.ts`.
- Claim `QUEUED→RUNNING`, sandbox ensure, Hermes create with `Idempotency-Key`,
  SSE consume, assistant message, audit, cancellation monitor, uncertain-outcome
  pause.
- API cancel sets `CANCELLING` and calls Hermes stop.

### Stage 8 — API and UI

- Public Agent routes under `/api/w/[workspaceId]/agent/**`.
- Internal Tool Gateway and LLM Proxy routes under `/api/internal/agent/**`.
- Minimal `/w/[workspaceId]/agent` console + nav entry + `en`/`zh` messages.

### Stage 9 — Plugin

- `services/hermes-plugin/researchflow_hermes`: `register(ctx)`, `researchflow`
  toolset, strict schemas, Tool Gateway HTTP client, inert memory provider.
- Unit tests with a stub context and a real local HTTP gateway.

**Source deviation:** v1.0.0 `register_tool()` does not accept
`execution_timeout`/`max_result_size_chars`. The plugin enforces 30 s/64 KiB and
the gateway enforces the authoritative bounds. Documented; no fork.

### Stage 10 — Tests and docs

- Unit, DB, worker, proxy, plugin and full regression suites.
- `.env.example`, `services/hermes/*`, `services/hermes-plugin/README.md`,
  `M9-A-IMPLEMENTATION.md`, this log and the final report.

## 5. Test results

| Suite | Result |
|---|---|
| Plugin unittest | 4 passed, 1 skipped (real Hermes runtime not installed) |
| Hermes client/SSE | 6 passed |
| Sandbox policy | 8 passed |
| Canonical DB | 9 passed |
| LLM Proxy DB | 5 passed |
| Worker DB | 5 passed |
| Full web | 174 files, 1463 passed, 45 skipped |
| Core | 223 passed |
| DB package | 110 passed, 205 skipped (DB-gated) |
| Storage | 2 passed |
| Typecheck | passed |

DB suites were run against `researchflow_m9a_fresh_test` created from scratch
with all migrations applied.

## 6. Remaining limitations

- No container runtime in the authoring environment: image build and per-user
  container isolation are unverified here.
- Pinned Hermes install did not complete in time for a live runtime run; the
  plugin is verified against the source signature and a stub context, and the
  real-runtime test skips.
- Process driver is dev-only and refused by default.
- No per-tool plugin timeout/result-size fields in the v1.0.0 plugin API.
- M9-A tools are probes; M9-B/C/D remain out of scope.
- LLM-proxy rate limiting is process-local.

## 7. Scope confirmation

No M9-B research tool catalog, M9-C memory/skills product features, M9-D write
tools, External Research, Vane or Perplexica work was started. No Hermes core
source was modified.


---

## 8. Git delivery

| Item | Value |
|---|---|
| Feature branch | `feat/m9a-hermes-foundation` |
| Feature commit | `439b82cd87f10b874f7c1e34a94ff15580e417af` |
| Remote feature | `439b82cd87f10b874f7c1e34a94ff15580e417af` |
| Merge strategy | `git merge --no-ff` |
| Merge commit | `40710c6bb05eb804b9794a1b276d2dc3cc0a407a` |
| Post-merge tree equality | `032ccb619fc3e3674a41adef544faf3a77188372` (feature and `main`) |
| Remote `main` after merge | `40710c6bb05eb804b9794a1b276d2dc3cc0a407a` |

No force push, reset, clean, broad restore, unsafe stash or `git add .`/`-A` was
used. The unrelated `paper-viewer` worktree was preserved.

*End of execution log.*
