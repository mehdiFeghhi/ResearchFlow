# M0-R1 — Hermes Agent Source Assessment

**Status:** `ASSESSMENT COMPLETE` (2026-12-11)
**Purpose:** Source-level assessment of the Hermes Agent project required by D-40 and the M0-R1 correction of D10.
**Implementation status:** **Not started.** This document authorizes no runtime code, dependency, schema, migration, API, UI or environment change.

**Canonical follow-up documents:**

- `docs/architecture/HERMES-INTEGRATION-ARCHITECTURE.md`
- `docs/architecture/HERMES-CUSTOMIZATION-STRATEGY.md`
- `docs/architecture/AGENT-ARCHITECTURE-DECISIONS.md` (D1–D11, as amended by M0-R1)
- `docs/architecture/AGENT-SECURITY-CONTRACT.md`

---

## 1. Exact project examined

The existing ResearchFlow decision records (`D-39`, ADR-033, `AGENT_RUNTIME_ARCHITECTURE.md`) refer to “the open-source **Hermes Agent** project” and exclude its CLI-as-UI, Telegram, Discord, gateway, desktop and scheduler surfaces. Those surfaces identify the project unambiguously.

| Item | Value |
|---|---|
| Project | **Hermes Agent** by Nous Research |
| Upstream repository | `https://github.com/NousResearch/hermes-agent` |
| Release examined | **v1.0.0** — “The Olympus Release” |
| Release publication date | **2026-12-08T12:23:18Z** |
| Tag object | `c53eb4ed1981d8343aa7f64dbdf2444b3628a7a1` |
| **Pinned commit** | **`2e0157dd930767521e3f9ed1a7f61a7b59a0576d`** |
| License | **MIT** (`LICENSE`: “MIT License, Copyright (c) 2025 Nous Research”) |
| Runtime language | **Python** (`requires-python = ">=3.11,<3.15"`) |
| Default persistence | **SQLite** per profile (`persistence/sqlite/`), FTS5 |
| Product surfaces | CLI, TUI, Electron desktop, web dashboard, ACP editors, messaging gateway (25+ platforms), cron, API server, batch runner, Python library |

### 1.1 Why this is the correct project

The repository’s `AGENTS.md` describes Hermes as “a personal AI agent that runs one agent core across a CLI, a TUI, an Electron desktop app, a web dashboard, ACP editors and a messaging gateway (25+ platform plugins).” Its `gateway/platforms/` and `plugins/platforms/` trees include Telegram, Discord, Slack, WhatsApp, Signal, email and related adapters; `cron/` is a first-class scheduler; Hermes’ `apps/desktop/` is the desktop product. These are exactly the surfaces D-39 excluded.

No other project with the name “Hermes” matches that surface set. The ResearchFlow repository contains **no vendored Hermes code, no Hermes dependency and no local checkout**; the assessment therefore used the upstream source at the pinned commit.

### 1.2 Licensing note

The MIT license covers the source code. The `LICENSE` file adds a **third-party credentials and fork notice**: a fork or redistribution must not reuse Nous Research’s Google Cloud OAuth client ID, and the MIT license does not grant permission to reuse those registered credentials. ResearchFlow will not use Nous Research’s OAuth client. Any ResearchFlow deployment must use its own provider credentials or the ResearchFlow LLM proxy described in the integration architecture.

Third-party Python dependencies are exact-pinned in `pyproject.toml` (for example `openai==2.54.0`, `httpx[socks]==0.28.1`, `pydantic==2.14.1`). This reduces supply-chain drift but requires a deliberate dependency-update process when the pinned Hermes image is rebuilt.

---

## 2. Executive finding

Hermes is a mature, MIT-licensed, single-tenant personal-agent harness with a real agent loop, a large tool registry, provider abstraction, skills, memory, session persistence, streaming, cancellation, retries, recovery, a plugin system and an OpenAI-compatible API server with a Runs API.

It is **not** a multi-tenant agent platform. Its own security policy states:

> “Hermes Agent is a single-tenant personal agent.” (`SECURITY.md:34`)
>
> “**The only security boundary against an adversarial LLM is the operating system.** Nothing inside the agent process constitutes containment — not the approval gate, not output redaction, not any pattern scanner, not any tool allowlist.” (`SECURITY.md:60-63`)
>
> “**Profiles are not tenants.** Every profile under one OS user is inside the same trust envelope.” (`SECURITY.md:218`)

It also states that skills “execute arbitrary Python at import time” (`SECURITY.md:153`) and that plugins run with full agent privileges (`SECURITY.md:157-166`).

**Conclusion:** ResearchFlow can and should adopt Hermes as the Agent foundation, but only as a **separately deployed, per-user isolated runtime** with ResearchFlow-owned authorization, tools, persistence mirroring and approvals. Hermes must not be embedded in the Next.js process, must not be shared across users as a security boundary, and must not receive ResearchFlow database credentials or workspace provider keys.

This is the basis of the selected architecture in `HERMES-INTEGRATION-ARCHITECTURE.md`.

---

## 3. Architecture and process model

### 3.1 One core, many entry points

`AGENTS.md` and `website/docs/developer-guide/architecture.md` describe one agent core (`AIAgent`, exposed by the `run_agent.py` facade; the loop lives in `agent/conversation_loop.py` and `agent/turn_*.py`) used by CLI, gateway, ACP, API server, batch runner and library callers.

```text
Entry points (CLI, gateway, ACP, API server, batch, library)
        │
        ▼
AIAgent (run_agent.py:216)
  ├─ prompt_builder / system_prompt
  ├─ provider resolution (runtime_provider.py)
  ├─ tool dispatch (tools/calls.py, tools/registry.py)
  ├─ compression / prompt caching
  └─ session persistence (persistence/sqlite/)
```

The loop is synchronous per turn, with interruptible API calls, retries, fallbacks, context compression, prompt caching and post-turn hooks (`website/docs/developer-guide/agent-loop.md`).

### 3.2 Process model

- CLI/TUI/desktop are interactive entry points.
- `hermes gateway` is a long-running process serving messaging platforms, the API server, cron ticking and background maintenance.
- `plugins.isolation: host` can run non-bundled plugins in a per-profile host child process (`plugins/AGENTS.md` §“Plugin host boundary”).
- One process can serve several profiles, but **profiles are not tenants** and share the same OS trust envelope (`SECURITY.md:218`).

### 3.3 Deployment options documented upstream

- Local host execution (default).
- Terminal backends: local, Docker, SSH, Modal, Daytona, Vercel Sandbox, plus plugin backends.
- Whole-process wrapping: Hermes Docker image/Compose, or NVIDIA OpenShell per-session sandboxes.
- The security policy explicitly recommends whole-process wrapping for untrusted input surfaces and production/shared deployments (`SECURITY.md` §2.2).

---

## 4. Capability inventory and classification

Classification vocabulary:

- **Reuse as-is** — suitable without ResearchFlow changes.
- **Reuse via configuration** — suitable after Hermes configuration.
- **Reuse via adapter** — suitable behind a ResearchFlow-owned adapter/plugin.
- **ResearchFlow extension required** — Hermes provides a seam, but ResearchFlow must implement the policy/domain behavior.
- **Upstream modification required** — would require changing Hermes source (not selected).
- **Not suitable** — must be disabled or replaced for ResearchFlow.

| Capability | Hermes implementation (evidence) | Classification | ResearchFlow decision |
|---|---|---|---|
| Agent execution loop | `run_agent.py:216`; `agent/conversation_loop.py:1823`; `agent/turn_*.py` | **Reuse as-is** | Hermes owns the loop. ResearchFlow does not build a parallel loop. |
| Model/provider abstraction | `providers/README.md`; `ProviderProfile`; 18+ providers; 3 API modes (`chat_completions`, `codex_responses`, `anthropic_messages`) | **Reuse via adapter** | Point a custom OpenAI-compatible provider at the ResearchFlow LLM proxy. No workspace keys in Hermes. |
| Conversation/session management | `persistence/sqlite/_schema_ddl.py` `sessions` (line 189), `messages` (line 261); FTS5 (line 784); lineage/compression | **Reuse as-is (runtime-local)** | Hermes SQLite is the runtime transcript; PostgreSQL remains canonical for product-visible conversations/runs. Mirror events/messages. |
| Tool registry and invocation | `tools/registry.py` `ToolEntry` (line 151), `register`/`dispatch` (line 1014); `tools/calls.py` `_execute_tool` (line 309) | **Reuse via adapter** | Register only ResearchFlow tools via a ResearchFlow plugin. Disable every other toolset. |
| Tool authorization | Registry has availability `check_fn` and schema validation, but no domain authorization | **ResearchFlow extension required** | Authorization is enforced by the ResearchFlow Tool Gateway, not Hermes. |
| Tool context injection | `tools/calls.py:316` passes `session_id`, `task_id`, `conversation_id` to handlers that accept them; `tools/registry.py:1031` filters kwargs by handler signature | **Reuse via adapter** | ResearchFlow tool handlers declare `session_id` and use it to resolve the run in the Tool Gateway. The model cannot supply identity. |
| Skills | `skills/`, `optional-skills/`; `SKILL.md` frontmatter; progressive disclosure; curator; scripts | **Not suitable for user-authored content; reuse for curated prompt-only skills** | Ship only reviewed, prompt-only ResearchFlow skills. User-authored skills are deferred; Hermes skills can execute Python at import time. |
| Memory | Built-in `MEMORY.md`/`USER.md` per profile; `memory` tool; `MemoryProvider` ABC (`agent/memory_provider.py:84`); external providers | **Reuse via adapter** | Disable built-in file memory; implement a ResearchFlow `MemoryProvider` backed by PostgreSQL with `USER`/`USER_WORKSPACE` scopes. |
| Session persistence | SQLite + FTS5; leases (`session_turn_leases` line 441); compression locks; `hermes sessions recover` | **Reuse as-is (runtime-local)** | Runtime recovery uses Hermes; canonical product history uses PostgreSQL mirror. |
| Streaming/events | API server `/v1/runs/{id}/events` SSE; tool started/completed events; `run.completed`/`run.failed`/`run.cancelled` | **Reuse via adapter** | ResearchFlow event bridge consumes SSE and writes `AgentRunEvent`. |
| Background execution | Cron scheduler; async delegation; gateway background maintenance | **Not suitable for v1** | Disable cron and delegation. ResearchFlow owns background orchestration via its worker/supervisor. |
| Cancellation | `/v1/runs/{id}/stop`; interruptible API calls (`agent-loop.md` §“Interruptible API Calls”) | **Reuse as-is** | ResearchFlow calls stop and mirrors the terminal state. |
| Retry/recovery | Provider retries/fallbacks; run `interrupted`/`unknown`; `/v1/runs/{id}/resolve-unknown`; session recovery | **Reuse as-is** | Map to `AgentRun` statuses and require reconciliation. |
| Security boundaries | Single-tenant; OS-level isolation only; in-process heuristics not boundaries (`SECURITY.md`) | **Requires deployment boundary** | Per-user sandbox/container; no dangerous tools; no secrets; restricted network. |
| Plugin system | `ctx.register_tool` (`hermes_cli/plugins_context.py:302`); hooks; `plugins.isolation: host` | **Reuse via adapter** | Ship one signed ResearchFlow plugin package. No third-party plugins. |
| API server | `gateway/platforms/api_server.py`; `/v1/chat/completions`, `/v1/responses`, `/v1/runs`, `/api/sessions`, `/v1/skills`, `/v1/toolsets`, `/api/jobs`; bearer auth | **Reuse via adapter** | ResearchFlow supervisor calls `/v1/runs` over an internal authenticated channel. Do not expose publicly. |
| MCP | MCP client in `tools/mcp/` | **Not suitable for v1** | Disable; only the ResearchFlow tool gateway is allowed. |
| Browser/terminal/code execution | `browser/`, `tools/terminal_tool.py`, `tools/code_execution_tool.py` | **Not suitable** | Disable toolsets. |
| Delegation/subagents | `tools/delegate_task_tool.py`, `agent/subagents/` | **Not suitable for v1** | Disable. Multi-Agent remains deferred. |
| Cron/scheduler | `cron/` | **Not suitable for v1** | Disable. Autonomous execution remains deferred. |
| Approvals | `approval/gate.py` dangerous-command gate; `/v1/runs/{id}/approval` | **Not sufficient for domain writes** | Use ResearchFlow two-phase approvals bound to payload hash/expiry. Hermes approval remains for shell only, which is disabled. |
| Audit | Logs, hooks, run events | **ResearchFlow extension required** | ResearchFlow `AuditEvent` is canonical; Hermes events are mirrored/sanitized. |

---

## 5. Source-level evidence by subsystem

### 5.1 Agent loop

- `run_agent.py:216` defines `AIAgent`; `agent/conversation_loop.py:1823` defines `run_conversation`.
- The loop handles provider selection, prompt construction, tool execution, retries, fallbacks, callbacks, compression and persistence (`website/docs/developer-guide/architecture.md` §“Agent Loop”).
- Default iteration budget is 500 (`website/docs/developer-guide/agent-loop.md` §“Iteration Budget”, configurable via `agent.max_turns`). ResearchFlow must set a much lower cap (recommended 12).
- API calls are interruptible; `/stop` and signals cancel at safe points (`agent-loop.md` §“Interruptible API Calls”).

### 5.2 Provider resolution

- `providers/README.md` documents a `ProviderProfile` registry and 18+ providers.
- Provider profiles are plugins under `plugins/model-providers/<name>/`; the registry is lazy.
- Three API modes are supported: `chat_completions`, `codex_responses`, `anthropic_messages`.
- A custom OpenAI-compatible provider can be configured with `base_url` and API key. ResearchFlow will use this to point Hermes at its LLM proxy.

### 5.3 Tool registry and dispatch

- `tools/registry.py:151` `ToolEntry` carries `name`, `toolset`, `schema`, `handler`, `check_fn`, `requires_env`, `is_async`, `description`, `emoji`, `max_result_size_chars` (line 164), `execution_timeout` (line 168), `deadline_floor` and `default_platforms`.
- `tools/registry.py:1014` `dispatch` validates args (`tools/arg_validation.py`), filters handler kwargs by signature (line 1031), calls the handler, normalizes results and bounds errors.
- `tools/calls.py:309` `_execute_tool` builds `dispatch_kwargs` with `task_id`, `session_id`, `conversation_id` (line 316) and forwards them to the handler.
- **Implication:** a ResearchFlow plugin tool can declare `session_id` and receive the Hermes session id without trusting model input. That is the identity handle for the ResearchFlow Tool Gateway.
- There is **no per-tool domain authorization** in Hermes. `check_fn` is an availability probe, not an authorization decision. ResearchFlow must authorize in the Tool Gateway.

### 5.4 Toolsets and dangerous capabilities

`tools/toolsets.py:33` defines `_HERMES_CORE_TOOLS`, including:

- `terminal`, `process_manage`
- `read_file`, `write_file`, `patch`, `search_files`
- `browser_exec`, `browser_cdp`, `browser_dialog`
- `execute_code`
- `delegate_task`
- `cronjob_manage`
- `web_search`, `web_extract`
- `memory`, `skills_list`, `skill_view`, `skill_manage`
- `computer_use`, connectors, kanban.

ResearchFlow must disable these toolsets and enable only the ResearchFlow toolset. Hermes supports `agent.disabled_toolsets` and platform toolset selection (`tools/toolsets.py` docstring; `hermes_cli/tools_config.py`).

### 5.5 Skills

- `skills/AGENTS.md` documents two surfaces: bundled `skills/` and optional `optional-skills/`.
- `SKILL.md` frontmatter includes `name`, `description`, `version`, `author`, `license`, `platforms`, tags/category and config.
- Skills may ship `scripts/`, `references/`, `templates/`, `assets/`.
- `SECURITY.md:153` states: “skills execute arbitrary Python at import time.”
- `SECURITY.md` §2.4 says Skills Guard is a review aid, not a boundary; the boundary for third-party skills is operator review.
- `skills.write_approval` gates `skill_manage` writes, but does not sandbox execution.
- **Implication:** user-authored skills are code execution. ResearchFlow v1 must not accept user-authored Hermes skills. Curated, reviewed, prompt-only ResearchFlow skills are acceptable; scripts must be absent and dangerous toolsets disabled.

### 5.6 Memory

- Built-in memory: `MEMORY.md` (2,200 chars) and `USER.md` (1,375 chars) per profile, injected as a frozen snapshot at session start; `memory` tool add/patch/remove; `memory.write_approval` (`website/docs/user-guide/features/memory.md`).
- External providers implement `MemoryProvider` (`agent/memory_provider.py:84`) with `initialize` (line 121), `prefetch` (line 151), `sync_turn` (line 164), `get_tool_schemas` (line 173), `handle_tool_call`, `shutdown` and optional hooks.
- One external provider at a time (`memory.provider`); external providers run alongside built-in memory by default.
- No PostgreSQL backend; provider plugins own their storage.
- **Implication:** disable built-in memory and implement a ResearchFlow `MemoryProvider` that reads/writes PostgreSQL through the Tool Gateway. This supports `USER` and `USER_WORKSPACE` scopes; shared `WORKSPACE` memory remains deferred.

### 5.7 Sessions and persistence

- `persistence/sqlite/_schema_ddl.py` defines `sessions` (line 189), `messages` (line 261), `session_model_usage` (line 294), `session_turn_leases` (line 441), `compression_locks` (line 434), `async_delegations` (line 448), `resumable_subagents` (line 482).
- FTS5 virtual tables at lines 784 and 904 (plus rebuild variants).
- Session lineage via `parent_session_id`; compression can split sessions.
- `website/docs/developer-guide/session-storage.md` documents recovery (`hermes sessions recover`), write contention handling, and that a killed gateway leaves no durable `running` run; active runs become `interrupted` or `unknown`.
- **Implication:** Hermes SQLite is a runtime store, not the canonical product store. ResearchFlow must mirror the product-visible trace into PostgreSQL and retain enough information to display/audit when Hermes is unavailable.

### 5.8 API server

`gateway/platforms/api_server.py` exposes (routes at lines 65-81):

- `POST /v1/chat/completions`
- `POST /v1/responses`, `GET/DELETE /v1/responses/{id}`
- `GET /v1/models`, `GET /api/model/options`, `GET /v1/capabilities`
- `POST /v1/runs`, `GET /v1/runs/{run_id}`, `GET /v1/runs/{run_id}/events`
- `POST /v1/runs/{run_id}/stop`, `/approval`, `/clarify`, `/resolve-unknown`, `/steer`
- `GET/POST /api/sessions`, `GET/PATCH/DELETE /api/sessions/{id}`, messages, fork, chat, chat/stream, model lock
- `GET /v1/skills`, `GET /v1/toolsets`
- `GET/POST /api/jobs` and job controls.

Authentication is a bearer token (`API_SERVER_KEY`); multi-profile routing uses `/p/<profile>/...` with per-profile keys. The docs warn: “The API server gives full access to hermes-agent's toolset, **including terminal commands**.” (`website/docs/user-guide/features/api-server.md` §Authentication).

**Implication:** the API server is the correct integration surface, but it must never be exposed to browsers or the public internet. ResearchFlow calls it server-to-server over an internal authenticated channel. Its full toolset must be constrained by configuration and the ResearchFlow plugin.

### 5.9 Plugins

- `plugins/AGENTS.md` documents plugin kinds: general, memory provider, model provider, context engine, image-gen, delegation, platform adapters.
- General plugins register tools via `ctx.register_tool` (`hermes_cli/plugins_context.py:302`), hooks (`pre_tool_call`, `post_tool_call`, `pre_llm_call`, `post_llm_call`, `on_session_start`, `on_session_end`), CLI commands and locales.
- `plugins.isolation: host` runs non-bundled plugins in a per-profile host child process (`plugins/AGENTS.md` §“Plugin host boundary”).
- Plugins never modify core; they use the published `ctx` API and `hermes_cli/data/plugin_api.json`.
- **Implication:** ResearchFlow can ship a standalone plugin package without forking Hermes. `plugins.isolation: host` is defense-in-depth, not a tenant boundary.

### 5.10 Security policy

`SECURITY.md` is unusually explicit and is the most important input to the integration design:

- Single-tenant personal agent (`:34`).
- Only OS-level isolation is a security boundary (`:60-63`).
- Approval gate, output redaction and pattern scanners are in-process heuristics, not boundaries (`:66-75`, §2.4).
- Skills execute arbitrary Python at import time (`:153`).
- Plugins run with full agent privileges (`:157-166`).
- Credential scoping reduces casual exfiltration but is not containment (`:120-134`).
- Profiles are not tenants (`:218`).
- Network-exposed surfaces require allowlists; session IDs are routing handles, not authorization boundaries (`:190-225`).
- Whole-process wrapping (Docker/OpenShell) is the supported posture for untrusted input and production/shared deployments (`SECURITY.md` §2.2).

**Implication:** ResearchFlow's security model cannot rely on Hermes prompts, profiles, approval gate, Skills Guard or tool allowlists. It must rely on OS/container isolation, network policy, disabled dangerous tools, a ResearchFlow Tool Gateway that authorizes every call, and no secrets in Hermes.

---

## 6. D-40 component decisions

D-40 asked for a component-by-component decision: reuse, adapt, independent equivalent, dependencies/coupling, security/multi-tenant implications, licensing/attribution, and maintenance/upgrade strategy.

| Component | Decision | Rationale |
|---|---|---|
| Agent loop | **Reuse** | Mature, tested loop with retries, fallbacks, compression, interrupts. Building another loop is the duplication M0-R1 prohibits. |
| Provider abstraction | **Reuse via adapter** | Point a custom provider at the ResearchFlow LLM proxy. Keeps keys server-side. |
| Tool registry/dispatch | **Reuse via adapter** | Register only ResearchFlow tools; disable all other toolsets. |
| Tool authorization | **ResearchFlow extension** | Hermes has no domain authorization. Tool Gateway enforces. |
| Conversation/session storage | **Reuse runtime-local + mirror** | Hermes SQLite is the runtime transcript; PostgreSQL is canonical. |
| Skills | **Curated only** | Hermes skills can execute Python; user-authored skills are deferred. |
| Memory | **Adapter** | Disable built-in files; implement `MemoryProvider` backed by ResearchFlow. |
| Streaming/events | **Reuse via adapter** | Consume `/v1/runs/{id}/events`; mirror into `AgentRunEvent`. |
| Cancellation/recovery | **Reuse** | `/stop`, `interrupted`/`unknown`, `resolve-unknown`. |
| Approvals | **ResearchFlow extension** | Hermes approval is for dangerous shell, not domain writes. |
| Plugin system | **Reuse via adapter** | One ResearchFlow plugin package; no third-party plugins. |
| Cron/delegation/browser/terminal/code | **Disable** | Out of scope; high risk. |
| Product surfaces (CLI/TUI/desktop/dashboard/gateway) | **Exclude** | D-39 already excludes them; ResearchFlow provides the UI. |

### 6.1 Licensing/attribution

- MIT license; preserve the copyright and permission notice in the distributed image and any source redistribution.
- Do not reuse Nous Research’s Google OAuth client credentials.
- Track third-party dependency licenses (exact-pinned Python packages). Produce a NOTICE/SBOM for the Hermes image.
- No Hermes code is copied into ResearchFlow source; Hermes is a separately deployed dependency. This reduces attribution complexity but does not remove it.

### 6.2 Maintenance/upgrade strategy

- Pin the exact commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d` (v1.0.0).
- Build a ResearchFlow-owned Hermes image; do not run `pip install` at runtime.
- Track upstream releases and security advisories; upgrade deliberately with contract tests.
- Keep the ResearchFlow plugin package on the published plugin API; no core patches.
- If a required capability is missing, prefer a generic upstream hook/PR over a fork.
- Roll back by image tag; keep the previous image and schema-compatible session store.

---

## 7. Integration options evaluated

### Option A — Embedded Hermes in the Next.js application

Hermes is Python; Next.js is Node/TypeScript. Embedding would require a Python sidecar or a subprocess, which is operationally a separate service anyway. It would couple release cycles, complicate sandboxing and make the API server boundary ambiguous.

**Rejected.**

### Option B — One shared Hermes service for all ResearchFlow users

Efficient, but Hermes is explicitly single-tenant and profiles are not tenants. A shared process would place all users’ sessions, memory, skills and tool execution in one trust envelope. Prompt injection or a plugin bug could cross users. In-process heuristics cannot contain it.

**Rejected for multi-tenant production.** Acceptable only for a single-tenant self-hosted deployment with one trusted operator.

### Option C — Isolated Hermes runtime per user + ResearchFlow integration layer (selected)

- Hermes runs as a separate Python service/container per ResearchFlow user (or per tenant in a single-tenant deployment).
- ResearchFlow owns identity, workspace authorization, tools, approvals, canonical persistence, UI and audit.
- Hermes owns the loop, provider transport, tool orchestration, session runtime, streaming, cancellation and recovery.
- A ResearchFlow plugin exposes only ResearchFlow tools; a Tool Gateway authorizes every call.
- An LLM proxy keeps workspace provider keys out of Hermes.
- An event bridge mirrors Hermes run events into PostgreSQL.

This is the only option that preserves both Hermes’ strengths and ResearchFlow’s multi-tenant security model.

**Selected.** See `HERMES-INTEGRATION-ARCHITECTURE.md`.

---

## 8. Risks and open questions

| Risk / question | Impact | Mitigation / status |
|---|---|---|
| Hermes is single-tenant | Cross-user leakage if shared | Per-user sandbox; no shared process across users. |
| Skills execute Python at import time | User-authored skills are code execution | Curated prompt-only skills only; user skills deferred. |
| Plugins run with full privileges | Supply-chain/escape risk | One signed ResearchFlow plugin; `plugins.isolation: host`; no third-party plugins. |
| No PostgreSQL backend | Runtime store differs from canonical store | SQLite runtime + PostgreSQL mirror; recovery/reconciliation. |
| API server full toolset | Model could reach terminal/browser | Disable toolsets; only ResearchFlow tools; network egress allowlist. |
| Provider keys in Hermes | Secret sprawl | LLM proxy; Hermes holds only a scoped service token. |
| Session/run ID mapping | Trace divergence | ResearchFlow-generated session id; `hermesRunId` mapping; idempotency keys. |
| Upstream API/plugin changes | Upgrade breakage | Pin v1.0.0; contract tests; no fork; staged upgrades. |
| Approval semantics | Writes could bypass review | Two-phase ResearchFlow approvals; Hermes approval not used for domain writes. |
| Per-user runtime cost | Operational overhead | On-demand start, idle shutdown, resource limits; single-tenant deployment can share. |
| Exact memory provider behavior | Scope leakage | ResearchFlow provider enforces scopes; built-in memory disabled. |
| Prompt injection | Unauthorized tool calls | Tool Gateway authorization; no dangerous tools; citation validation; injection tests. |

None of these blocks M9-A, but the skills and per-user runtime items are documented limitations that must be validated in the M9-A spike.

---

## 9. D-40 conclusion

**D-40 is resolved for the v1 implementation baseline** with the following conditions:

1. Hermes v1.0.0 (commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`) is pinned.
2. Hermes runs as a separately deployed, per-user isolated runtime; it is never embedded in Next.js and never shared across users as a security boundary.
3. Only ResearchFlow tools are enabled; terminal, file, browser, web, code execution, delegation, cron, MCP, computer-use, kanban and third-party plugins are disabled.
4. Hermes receives no ResearchFlow database credentials, workspace provider keys or user tokens.
5. Built-in memory is disabled; ResearchFlow provides memory through a `MemoryProvider` adapter.
6. User-authored Hermes skills are not supported in v1; only curated, prompt-only ResearchFlow skills are shipped.
7. Domain writes are approval-gated by ResearchFlow, not by Hermes’ dangerous-command approval.
8. Canonical product state remains in PostgreSQL; Hermes SQLite is a runtime store with an event/message mirror.
9. MIT notices and the no-OAuth-client-reuse notice are preserved.
10. Upgrades are pinned, contract-tested and rolled back by image tag; no long-lived fork.

This satisfies D-40’s requirement for a source-level reuse/adapt/independent decision, dependency/coupling, security/multi-tenant, licensing/attribution and maintenance assessment.

---

## 10. Evidence index

| Claim | Evidence |
|---|---|
| Project identity and surfaces | `AGENTS.md`; `website/docs/developer-guide/architecture.md` |
| Release/commit | GitHub tag `v1.0.0` → tag object `c53eb4e…` → commit `2e0157d…`; release published 2026-12-08 |
| MIT license and OAuth notice | `LICENSE` |
| Python/runtime/deps | `pyproject.toml` lines 6, 15, 17 and dependency block |
| Single-tenant/OS boundary | `SECURITY.md:34`, `:60-63`, `:218` |
| Skills execute Python | `SECURITY.md:153`; `skills/AGENTS.md` |
| Plugins full privileges | `SECURITY.md:157-166`; `plugins/AGENTS.md` |
| Agent loop | `run_agent.py:216`; `agent/conversation_loop.py:1823`; `website/docs/developer-guide/agent-loop.md` |
| Tool registry/dispatch | `tools/registry.py:151`, `:164`, `:168`, `:1014`, `:1031`; `tools/calls.py:309`, `:316` |
| Dangerous toolsets | `tools/toolsets.py:33`; `hermes_cli/tools_config.py` |
| Memory ABC | `agent/memory_provider.py:84`, `:121`, `:151`, `:164`, `:173` |
| Session schema | `persistence/sqlite/_schema_ddl.py:189`, `:261`, `:441`, `:784` |
| API server routes/auth | `gateway/platforms/api_server.py:65-81`; `website/docs/user-guide/features/api-server.md` |
| Plugin context/tools | `hermes_cli/plugins_context.py:302`; `plugins/AGENTS.md` |
| Provider registry | `providers/README.md`; `plugins/model-providers/` |
| Recovery/unknown runs | `website/docs/user-guide/features/api-server.md` §Runs API; `website/docs/developer-guide/session-storage.md` |
| Cron/delegation/browser/code | `cron/`; `tools/delegate_task_tool.py`; `browser/`; `tools/code_execution_tool.py` |

---

*End of assessment.*
