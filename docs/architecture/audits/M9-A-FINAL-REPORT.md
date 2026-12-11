> **M9-A.1 addendum (2026-12-11):** this report was produced before runtime validation. The M9-A.1 milestone built the real pinned image, ran Hermes in two isolated sandboxes, exercised the plugin/Tool Gateway/LLM Proxy/PostgreSQL/SSE/cancellation/recovery paths and browser E2E, and fixed the defects recorded in `M9-A1-EXECUTION-LOG.md`. Use `M9-A1-FINAL-REPORT.md` for current evidence and remaining production gates.

# M9-A — Hermes Adoption & Integration Foundation — Final Report

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Phase:** M9-A — Hermes Adoption, Customization & Integration Foundation
**Implementation status:** Hermes foundation implemented. M9-B, M9-C, M9-D and
External Research were **not** started.

---

## 1. Initial Git state

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `366ade9285f6d2db1a682deddac3c9600f51ec98` |
| Upstream | `origin/main` = same SHA; 0/0 divergence |
| Staged / unstaged / untracked | none |
| Worktrees | `paper-viewer` (`feat/m2-multilingual-lexical`, `ff0436b`, unrelated dirty); M5/M6/M7/M8 feature worktrees |

No reset, clean, broad restore, unsafe stash, force push, `git add .` or
`git add -A` was used. The unrelated worktree was preserved.

## 2. Hermes version and exact commit

| Item | Value |
|---|---|
| Project | Nous Research **Hermes Agent** |
| Repository | `https://github.com/NousResearch/hermes-agent` |
| Release | v1.0.0 (“The Olympus Release”) |
| Published | 2026-12-08T12:23:18Z |
| Tag object | `c53eb4ed1981d8343aa7f64dbdf2444b3628a7a1` |
| **Pinned commit** | **`2e0157dd930767521e3f9ed1a7f61a7b59a0576d`** |
| License | MIT (Copyright 2025 Nous Research) |
| Runtime | Python 3.11–3.14 (image uses 3.12) |
| Persistence | SQLite per profile, FTS5; no PostgreSQL backend |

The plugin/API contracts were verified against the pinned source. The image
builds from the commit; no fork and no source patch.

## 3. Runtime deployment model

Option C, as approved: **one isolated Hermes runtime per ResearchFlow user**,
plus ResearchFlow-owned integration services.

```text
Browser → Agent API → PostgreSQL AgentRun → BackgroundTask(agent.run)
        → per-user sandbox supervisor → Hermes runtime (v1.0.0)
            → ResearchFlow LLM Proxy (workspace LlmConfig)
            → ResearchFlow Tool Gateway (authorization + domain tools)
        ← SSE /v1/runs/{id}/events → event bridge → AgentRunEvent
```

Hermes is never embedded in Next.js, never exposed to the browser and never
shared across users as a security boundary.

## 4. Sandbox architecture and verification

- Production driver: `ExternalSandboxDriver`, requiring an operator-provisioned
  isolated container/VM endpoint per user.
- Development driver: `ProcessSandboxDriver`, refused unless
  `AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=true` and never enabled in production.
- Policy gate (`sandbox/policy.ts`): one user/agent binding, scoped token,
  https or loopback, home inside `AGENT_SANDBOX_ROOT` and outside the repo,
  explicit egress allowlist, process-driver opt-in.
- Deployment contract: non-root, read-only root, per-user `HERMES_HOME`, dropped
  capabilities, seccomp/AppArmor, resource limits, private ingress, egress
  allowlist to the LLM Proxy and Tool Gateway only.
- Environment scrubbing test proves `DATABASE_URL`, `AUTH_SECRET`,
  `LLM_API_KEY`, `S3_SECRET_ACCESS_KEY` are not passed to a sandbox.

**Verification gap:** the authoring environment has no Docker/Podman. The image
and container isolation were not built/run here. The code is fail-closed and
does not fall back to an insecure shared runtime; production rollout is gated
on the container build/run verification described in `services/hermes/README.md`.

## 5. Prisma models and migrations

Added `Agent`, `AgentConversation`, `AgentMessage`, `AgentRun`, `AgentStep`,
`AgentToolCall`, `AgentRunEvent`, `AgentApproval`, `AgentArtifact`,
`AgentSandbox` and their enums; added `AGENT_*` audit actions.

Migration: `packages/db/prisma/migrations/20261210235818_m9a_hermes_foundation/`.

Key invariants:

- `Agent.ownerUserId` unique; USER owner required (CHECK).
- `AgentConversation.hermesSessionId` unique; non-empty (CHECK).
- `AgentRun.idempotencyKey` unique; `(agentId, hermesRunId)` unique.
- One live run per conversation and per agent (partial unique indexes).
- `AgentRunEvent` idempotent on `(runId, source, hermesEventSeq)` and
  `(runId, seq)`.
- `AgentToolCall` unique on `(runId, idempotencyKey)` and
  `(runId, gatewayRequestId)`.

Applied to a freshly created PostgreSQL database and exercised by the DB suites.

## 6. Implemented APIs

Public (authenticated + Workspace-resolved):

- `GET /api/w/[workspaceId]/agent`
- `GET|POST /api/w/[workspaceId]/agent/conversations`
- `GET /api/w/[workspaceId]/agent/conversations/[conversationId]`
- `POST /api/w/[workspaceId]/agent/conversations/[conversationId]/messages`
- `GET /api/w/[workspaceId]/agent/runs/[runId]`
- `GET /api/w/[workspaceId]/agent/runs/[runId]/events` (SSE replay)
- `POST /api/w/[workspaceId]/agent/runs/[runId]/cancel`

Internal (sandbox token only):

- `POST /api/internal/agent/tools/[toolName]`
- `POST /api/internal/agent/llm/v1/chat/completions`

The Next.js production build includes all routes and the `/w/[workspaceId]/agent`
page.

## 7. Supervisor architecture

`createSandboxSupervisor` (`apps/web/lib/agent/sandbox/supervisor.ts`):

- Verifies the Agent belongs to the user and is ACTIVE.
- Loads/creates one `AgentSandbox` per user; derives the token from
  `AGENT_INTERNAL_SECRET` + sandbox id.
- Health-checks a READY sandbox; re-provisions a failed one.
- Audits provisioning; records endpoint/home/pid/runtime version.
- Never selects another user's sandbox; no shared fallback.

## 8. Plugin architecture

`services/hermes-plugin/researchflow_hermes`:

- `register(ctx)` registers the `researchflow` toolset and an inert memory
  provider stub.
- Tools: `research_get_run_context`, `research_list_allowed_tools`.
- Handlers receive the Hermes-injected `session_id`, POST to the Tool Gateway
  with the scoped token, and return bounded JSON.
- No terminal/file/browser/code/delegation/cron/MCP tool.
- Provider profile is written into the sandbox home and points at the LLM Proxy.

**Source deviation:** v1.0.0 `register_tool()` does not expose
`execution_timeout`/`max_result_size_chars`; the plugin enforces 30 s/64 KiB and
the gateway enforces the authoritative bounds. No fork.

## 9. LLM Proxy integration

`POST /api/internal/agent/llm/v1/chat/completions`:

- Sandbox token auth; single active run → Workspace.
- Reuses `resolveLlmConfig`/encrypted key store.
- Rejects `base_url`/`api_key`/`provider`/`endpoint`/`headers` overrides.
- Forces the Workspace model; caps output tokens; per-run rate limit.
- HTTPS required except an explicitly loopback provider; only the approved
  destination may resolve privately.
- Streams or returns JSON; never returns the provider key or provider body.

Tested against a real local provider server for both streaming and
non-streaming, including key-isolation assertions.

## 10. Tool Gateway implementation

- HMAC sandbox token → READY sandbox.
- `session_id` → conversation → active run → user/Workspace.
- Revalidates ACTIVE Workspace and ACTIVE membership every call.
- Rejects model-supplied identity fields; strict Zod schemas.
- Per-run tool-call budget; bounded/redacted results.
- Records `AgentToolCall` and audit; idempotent replay.
- M9-A tools are read-only probes only.

DB tests cover success, forged identity rejection and cross-user denial.

## 11. Event Bridge implementation

- Consumes `/v1/runs/{id}/events` with `Last-Event-ID`.
- Append-only, idempotent `AgentRunEvent`; derived steps/tool calls.
- Coalesces deltas; persists only bounded/redacted payloads.
- Handles replay truncation and socket closure by reconciling via
  `GET /v1/runs/{id}`.
- Never replays an unknown outcome; maps `unknown` to `PAUSED`.
- Cancelled runs are never overwritten by a late success.

## 12. BackgroundTask integration

- `agent.run` registered in `task-types.ts` with `USER` ownership and
  `workspaceContext: REQUIRED`.
- Registered in the standalone worker (`task-worker.ts`).
- Handler claims `QUEUED → RUNNING`, ensures the sandbox, creates the Hermes run
  with `Idempotency-Key = AgentRun.id`, consumes events, persists the assistant
  message and audit.
- `maxAttempts = 1`: an uncertain execution is paused, not retried/replayed.

## 13. Cancellation and recovery

- API sets `CANCELLING` and calls Hermes `stop`; the worker also monitors
  `CANCELLING` every 2 s and calls `stop`.
- Hermes `run.cancelled` → `CANCELLED`; late success cannot overwrite it.
- `interrupted` → `FAILED` (`runtime_interrupted`); `unknown` → `PAUSED`
  (`runtime_unknown`) and requires `resolve-unknown` or a new run.
- A retry creates a new `AgentRun`; the failed run is immutable.
- Tested: pre-start cancellation, already-running skip, uncertain pause,
  Hermes 409 session conflict.

## 14. Security test results

| Check | Result |
|---|---|
| Sandbox policy (opt-in, root/home overlap, cleartext, egress) | 8/8 pass |
| Env scrubbing (no DB/auth/provider/S3 secrets) | pass |
| Tool Gateway forged identity rejection | pass |
| Tool Gateway cross-user session denial | pass |
| Workspace ownership on conversation/run reads | pass |
| LLM Proxy provider override rejection | pass |
| LLM Proxy key isolation (provider key not returned; sandbox token not forwarded) | pass |
| No human `ActivitySession` rows | pass |
| Cancellation not overwritten by late success | implemented; unit/DB covered |
| Internal routes require sandbox token; no public Hermes route | implemented |

## 15. Real Hermes integration test results

**Not executed.** The pinned Hermes install from
`git+https://github.com/NousResearch/hermes-agent@2e0157dd…` was attempted with
`uv` in a Python 3.12 venv; the fetch stalled while updating the repository and
was stopped after ~19 minutes. There is no container runtime to run the image.
The plugin contract test that imports the real `MemoryProvider`/`PluginContext`
therefore **skips** with an explicit reason.

What was verified instead:

- Plugin registration, toolset isolation, strict schemas, missing-session
  rejection and real HTTP posting to a fake gateway.
- The Hermes client/SSE contract against a real local HTTP/SSE server using the
  documented event/sequence/replay shape.
- The LLM Proxy against a real local OpenAI-compatible provider (streaming and
  non-streaming).
- Canonical DB/worker/event/cancellation behavior against real PostgreSQL.

This is not claimed as a real Hermes runtime pass.

## 16. Browser E2E results

**Not executed.** A full browser flow requires a running Hermes runtime to
complete a streamed answer; the environment has none. The Next.js production
build and the UI page compile; API/DB/worker/proxy tests cover the contracts.
The UI is feature-flagged and defaults off (`AGENT_ENABLED=false`).

## 17. Regression test counts

| Suite | Files | Tests |
|---|---|---|
| Web (unit + component + route) | 174 passed, 45 skipped | 1463 passed, 462 skipped |
| Core | 21 passed | 223 passed |
| DB package (static/unit) | 17 passed, 16 skipped | 110 passed, 205 skipped |
| Storage | 2 passed | 2 passed |
| M9-A DB suites (fresh DB) | 3 passed | 19 passed |
| Plugin unittest | — | 4 passed, 1 skipped |
| Hermes client/SSE | — | 6 passed |
| Sandbox policy | — | 8 passed |
| Typecheck (web/db) | — | pass |
| Next.js production build | — | pass |

## 18. Skipped tests and reasons

- DB suites in the default run: skipped without `M9A_TEST_DATABASE_URL`; run
  explicitly against `researchflow_m9a_fresh_test` (19 passed).
- Real Hermes plugin ABC test: skipped because the pinned runtime is not
  installed in this environment.
- Existing DB-gated suites (205 skipped in the DB package): unchanged behavior.
- Browser E2E: not run (no Hermes runtime; see §16).

## 19. Known limitations

1. **Container image unverified:** no Docker/Podman in the authoring
   environment. The Dockerfile, provisioning contract and network policy are
   delivered; build/run is a deployment-pipeline gate.
2. **Real Hermes runtime run unverified:** the pinned install stalled; no live
   run. Production rollout must pass a real smoke test.
3. **Process driver is development-only:** not a tenant boundary; refused by
   default.
4. **No per-tool plugin timeout/result-size fields** in the v1.0.0 plugin API;
   the gateway enforces the real bounds.
5. **M9-A tools are probes:** the read-only research catalog is M9-B; memory and
   curated skills are M9-C; writes are M9-D.
6. **LLM-proxy rate limiting is process-local**; a multi-instance deployment
   should use a shared store.
7. **Browser E2E and live streaming UI** are not exercised end-to-end without a
   Hermes runtime.

None of these changes the canonical authorization, persistence or
event-idempotency boundaries, which are implemented and tested. Items 1, 2 and 7
are **production gates**, not claims of a verified runtime.

## 20. Exact changed files

New:

- `apps/web/lib/agent/` (config, errors, security, service, context, worker,
  event-bridge, tool-gateway, llm-proxy; `hermes/`, `sandbox/`, `tools/`; tests)
- `apps/web/app/api/w/[workspaceId]/agent/**`
- `apps/web/app/api/internal/agent/**`
- `apps/web/app/w/[workspaceId]/agent/page.tsx`
- `apps/web/components/agent/agent-console.tsx`
- `packages/db/prisma/migrations/20261210235818_m9a_hermes_foundation/`
- `services/hermes/` (Dockerfile, README)
- `services/hermes-plugin/` (package, tools, memory stub, tests, README)
- `docs/architecture/M9-A-IMPLEMENTATION.md`
- `docs/architecture/audits/M9-A-EXECUTION-LOG.md`
- `docs/architecture/audits/M9-A-FINAL-REPORT.md`

Modified:

- `packages/db/prisma/schema.prisma`
- `apps/web/lib/audit.ts`
- `apps/web/lib/background/task-types.ts`
- `apps/web/scripts/task-worker.ts`
- `apps/web/components/app-shell.tsx`
- `apps/web/messages/en.json`, `apps/web/messages/zh.json`
- `.env.example`, `.gitignore`
- `docs/architecture/AGENT-IMPLEMENTATION-ROADMAP.md`
- `docs/architecture/HERMES-CUSTOMIZATION-STRATEGY.md`

No unrelated application code was changed.

## 21. Commit SHA

`439b82cd87f10b874f7c1e34a94ff15580e417af` — `feat(agent): implement M9-A Hermes integration foundation`.

## 22. Feature branch and remote SHA

| Item | Value |
|---|---|
| Branch | `feat/m9a-hermes-foundation` |
| Feature commit | `439b82cd87f10b874f7c1e34a94ff15580e417af` |
| Remote feature | `439b82cd87f10b874f7c1e34a94ff15580e417af` (`origin/feat/m9a-hermes-foundation`) |

## 23. Merge commit and integration branch SHA

| Item | Value |
|---|---|
| Merge strategy | `git merge --no-ff` |
| Merge commit | `40710c6bb05eb804b9794a1b276d2dc3cc0a407a` |
| Integration branch | `main` |
| Post-merge tree equality | `032ccb619fc3e3674a41adef544faf3a77188372` (feature and `main`) |

## 24. Remote verification evidence

```text
$ git ls-remote origin refs/heads/main refs/heads/feat/m9a-hermes-foundation
439b82cd87f10b874f7c1e34a94ff15580e417af	refs/heads/feat/m9a-hermes-foundation
40710c6bb05eb804b9794a1b276d2dc3cc0a407a	refs/heads/main
```

The final metadata-only commit that records these SHAs is reported in the delivery response; `main` is verified again after it.

## 25. Scope confirmation

M9-B (read-only research tool catalog), M9-C (memory/curated skills), M9-D
(approval-gated writes), M10 (Research Journey) and External Research/Vane/
Perplexica were **not started**. No Hermes core source was modified.

---

## Verdict

`PASS WITH DOCUMENTED LIMITATIONS`

The code-level M9-A foundation is implemented and tested: canonical PostgreSQL
records, per-user supervisor, Tool Gateway, LLM Proxy, event bridge, durable
worker, cancellation/recovery, plugin and minimal API/UI, with fail-closed
sandbox policy and no parallel Agent runtime.

Production rollout is gated on the two environment-dependent items that could
not be verified here: building/running the pinned container image with real
per-user isolation, and executing a live Hermes run against the proxy/gateway.
The implementation does not claim those passed.
