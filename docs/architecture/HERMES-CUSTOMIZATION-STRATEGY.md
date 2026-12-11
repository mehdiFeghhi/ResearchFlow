# Hermes Customization and Upgrade Strategy — M0-R1

**Status:** `FROZEN FOR IMPLEMENTATION` (2026-12-11)
**Scope:** How ResearchFlow customizes Hermes without forking it, and how it tracks, tests and upgrades the pinned runtime.
**Canonical architecture:** `docs/architecture/HERMES-INTEGRATION-ARCHITECTURE.md`.
**Assessment:** `docs/architecture/audits/M0-R1-HERMES-ASSESSMENT.md`.
**Implementation status:** **Not started.**

---

## 1. Principle

Prefer the **least invasive** customization that satisfies ResearchFlow’s requirements:

```text
configuration
  → adapter / plugin using the published API
    → separate ResearchFlow extension package
      → upstream generic hook/PR
        → long-lived fork (last resort)
          → direct source modification (not allowed)
```

ResearchFlow will **not** maintain a long-lived Hermes fork for v1. Hermes is consumed as a pinned, separately deployed dependency.

---

## 2. Options evaluated

### Option 1 — Configuration-only customization

Use Hermes `config.yaml`, toolset selection, memory/provider settings, API server settings and limits.

**Pros:** trivial upgrades; no code; upstream-supported.

**Cons:** cannot add ResearchFlow domain tools, memory scopes, LLM proxy or event semantics.

**Use for:** toolset disabling, limits, API server, approvals off, memory built-ins off, provider profile, `plugins.isolation`.

### Option 2 — Adapter-based customization (published plugin API)

Ship a ResearchFlow plugin package that uses `ctx.register_tool`, the `MemoryProvider` ABC, a `ProviderProfile`, and hooks. No core edits.

**Pros:** upstream-supported; survives upgrades if the public API is stable; no fork; can run under `plugins.isolation: host`.

**Cons:** constrained to the published API; some behavior (e.g., per-run identity) must be modeled through session ids and the Tool Gateway.

**Use for:** ResearchFlow tools, memory provider, provider profile, optional hooks.

### Option 3 — Separate ResearchFlow extension package

A standalone Python package (`researchflow_hermes`) installed into the Hermes image, containing the plugin, memory provider, provider profile and shared client code.

**Pros:** clean boundary; versioned independently; testable; no core tree changes; can be open-sourced or kept private.

**Cons:** must track the plugin API; packaging/install must be reproducible.

**Selected as the primary customization vehicle**, combined with Option 1 configuration.

### Option 4 — Long-lived custom fork

Fork Hermes and modify core.

**Pros:** maximum control.

**Cons:** high maintenance; security patches diverge; upgrade cost; licensing/attribution obligations; violates the “least invasive” principle; the hard parts are ResearchFlow-owned anyway.

**Rejected for v1.** Reconsider only if a required capability cannot be achieved through the published API and an upstream generic hook is refused.

### Option 5 — Direct source modification

Patch the pinned source in the image without a fork.

**Pros:** quick fix.

**Cons:** unreviewable drift; breaks reproducibility; impossible to upgrade safely; hides changes from upstream.

**Not allowed.**

---

## 3. Selected strategy

> **Configuration + a standalone `researchflow_hermes` extension package using the published plugin API, on a pinned upstream image, with no fork.**

### 3.1 Components

```text
researchflow_hermes/                 # standalone Python package, installed in the image
├── pyproject.toml
├── README.md
├── researchflow_hermes/
│   ├── __init__.py                  # plugin entry point: register(ctx)
│   ├── plugin.yaml                  # manifest (kind: general)
│   ├── tools/
│   │   ├── __init__.py              # register_tools(ctx)
│   │   ├── schemas.py               # strict JSON schemas
│   │   ├── client.py                # Tool Gateway client (mTLS/service token)
│   │   └── read.py                  # read-only tool handlers
│   ├── memory/
│   │   ├── __init__.py              # MemoryProvider implementation
│   │   └── provider.py
│   ├── provider/
│   │   └── __init__.py              # ProviderProfile → ResearchFlow LLM proxy
│   └── config.py                    # env/config resolution, no secrets in logs
└── tests/
    ├── test_tool_schemas.py
    ├── test_tool_gateway_client.py
    ├── test_memory_provider.py
    └── test_provider_profile.py
```

### 3.2 Plugin entry point (illustrative)

```python
# researchflow_hermes/__init__.py
from researchflow_hermes.tools import register_tools
from researchflow_hermes.memory.provider import ResearchFlowMemoryProvider

def register(ctx):
    register_tools(ctx)
    ctx.register_memory_provider(ResearchFlowMemoryProvider)
    # provider profile is registered via plugins/model-providers/researchflow/
```

The exact registration calls must match the v1.0.0 plugin API; the M9-A spike verifies them against `hermes_cli/plugins_context.py` and `hermes_cli/data/plugin_api.json`.

### 3.3 Tool registration (illustrative)

```python
# researchflow_hermes/tools/read.py
from researchflow_hermes.tools.client import call_gateway
from researchflow_hermes.tools.schemas import SEARCH_WORKSPACE

def register_tools(ctx):
    ctx.register_tool(
        name="research_search_workspace",
        toolset="researchflow",
        schema=SEARCH_WORKSPACE,
        handler=search_workspace,
        description="Search authorized Workspace papers and passages.",
        execution_timeout=30.0,
        max_result_size_chars=64_000,
    )

def search_workspace(args, session_id=None, **kwargs):
    # session_id is injected by Hermes' dispatcher; never taken from args.
    return call_gateway("research.search_workspace", session_id, args)
```

The handler declares `session_id`; Hermes’ registry filters kwargs by signature (`tools/registry.py:1031`) and the dispatcher supplies it (`tools/calls.py:316`). The model cannot set it.

### 3.4 Memory provider (illustrative)

```python
# researchflow_hermes/memory/provider.py
from agent.memory_provider import MemoryProvider

class ResearchFlowMemoryProvider(MemoryProvider):
    @property
    def name(self): return "researchflow"

    def is_available(self): return True

    def initialize(self, session_id, **kwargs):
        self._session_id = session_id
        # resolve run/user/workspace via the Tool Gateway; bind instance state

    def system_prompt_block(self):
        return call_gateway("memory.system_block", self._session_id, {})

    def prefetch(self, query, *, session_id=""):
        return call_gateway("memory.prefetch", session_id or self._session_id, {"query": query})

    def sync_turn(self, user_content, assistant_content, **kwargs):
        # propose candidates as PENDING_REVIEW; never auto-activate
        call_gateway("memory.propose_turn", self._session_id,
                     {"user": user_content, "assistant": assistant_content})

    def get_tool_schemas(self): return []
    def handle_tool_call(self, tool_name, args, **kwargs): ...
    def shutdown(self): ...
```

### 3.5 Provider profile

A `plugins/model-providers/researchflow/__init__.py` registers a `ProviderProfile` with:

- `base_url` = ResearchFlow LLM Proxy;
- `api_mode = "chat_completions"`;
- API key = per-sandbox scoped token from the sandbox environment;
- no fallback providers (the proxy owns fallback).

---

## 4. Configuration baseline

Configuration is the first customization layer. The M9-A implementation must verify every key against v1.0.0.

| Area | Setting | Value |
|---|---|---|
| Agent loop | `agent.max_turns` | 12 (not Hermes default 500) |
| Toolsets | `agent.disabled_toolsets` | terminal, file, browser, web, code_execution, delegation, cronjob, memory, skills, kanban, computer_use, vision, image_generate, tts, connectors, mcp |
| Toolsets | enabled | `researchflow` only |
| Memory | `memory.memory_enabled` / `user_profile_enabled` | false / false |
| Memory | `memory.provider` | `researchflow` |
| Plugins | `plugins.isolation` | `host` |
| Plugins | enabled | `researchflow_hermes` only |
| Approvals | `approvals.mode` | `off` (dangerous tools disabled) |
| Approvals | `approvals.unattended_mode` | `deny` |
| Approvals | `approvals.cron_mode` | `deny` |
| API server | `gateway.api_server.enabled` | true |
| API server | `host` | loopback/private socket |
| API server | `key` | per-sandbox secret |
| API server | `max_concurrent_runs` | 2 |
| Skills | bundled/optional/hub | disabled; curated only |
| Cron | disabled | no jobs |
| Network | egress | LLM Proxy + Tool Gateway only |

If a key does not exist or behaves differently in v1.0.0, the M9-A spike records the exact key and updates this table before implementation.

---

## 5. Upstream tracking and version pinning

### 5.1 Pin

| Item | Value |
|---|---|
| Release | v1.0.0 (“The Olympus Release”) |
| Commit | `2e0157dd930767521e3f9ed1a7f61a7b59a0576d` |
| Tag object | `c53eb4ed1981d8343aa7f64dbdf2444b3628a7a1` |
| Image | `researchflow/hermes-agent:1.0.0-rf.<build>` |
| Plugin package | `researchflow_hermes==<version>` |
| Python | 3.11–3.14 (image pins one, e.g. 3.12) |

### 5.2 Tracking

- Subscribe to upstream releases, security advisories and `SECURITY.md` changes.
- Record each upstream release’s diff summary, breaking changes and plugin-API changes.
- Run the contract test suite (below) against every candidate release.
- Do not auto-upgrade in production; promote through staging.

### 5.3 Upgrade procedure

1. Fetch the candidate tag/commit; verify the license and notices.
2. Build a candidate image with the pinned `researchflow_hermes` package.
3. Run contract tests: plugin registration, tool dispatch/session_id, memory provider lifecycle, provider profile, API server routes, run events, stop/recovery.
4. Run security tests: toolset allowlist, no dangerous tools, no secrets, egress policy, sandbox controls.
5. Run a staging canary with a test user/Workspace.
6. Promote the image tag; keep the previous tag for rollback.
7. Update the pin record and `M0-R1`/milestone docs.

### 5.4 Rollback

- Roll back the image tag; the per-user `HERMES_HOME` volume must remain compatible.
- If the upstream session schema changed, do not downgrade in place; start a fresh volume and rebuild the session from PostgreSQL canonical history.
- Keep the previous image and its SBOM for the retention window.

### 5.5 Patch management

- Security patches: prefer a new upstream release; if urgent, build a patched image from the pinned commit with a minimal, documented patch, and upstream it.
- ResearchFlow plugin patches: release a new `researchflow_hermes` version; no core patch.
- Never edit the Hermes source tree inside the running container.

---

## 6. Compatibility contract tests

The contract suite is the guardrail against upstream drift. It must run in CI against the pinned image and every candidate upgrade.

| Test | Asserts |
|---|---|
| Plugin discovery | `researchflow_hermes` loads; no third-party plugins |
| Tool registration | Only `researchflow` tools are exposed; schemas are strict |
| Tool dispatch context | Handler receives `session_id`; model-supplied identity is absent/rejected |
| Tool allowlist | Terminal/file/browser/web/code/delegation/cron/MCP tools are not callable |
| Memory provider | `initialize`/`prefetch`/`sync_turn`/`shutdown` lifecycle; scopes enforced |
| Provider profile | Requests reach the LLM proxy with the scoped token; no workspace key in the sandbox |
| API server | `/v1/runs`, `/events`, `/stop`, `/resolve-unknown` behave as expected |
| Event mapping | `tool.started`/`tool.completed`/`run.completed` map to the ResearchFlow mirror |
| Cancellation | `/stop` ends the run at a safe point |
| Recovery | Interrupted/unknown runs are surfaced; no blind replay |
| Security | No secrets in env/logs; egress blocked; non-root/read-only root |
| Licensing | LICENSE/NOTICE present; no Nous OAuth client credentials |

A failing contract test blocks the upgrade.

---

## 7. Extension boundaries

| Boundary | ResearchFlow may | ResearchFlow must not |
|---|---|---|
| Hermes core | Call the published API, use hooks/tools/memory/provider seams | Modify `run_agent.py`, `cli.py`, `gateway/run.py`, `hermes_cli/main.py`, core tools |
| Plugins | Ship one signed package; use `ctx` and `plugin_api.json` | Import private core modules; register third-party plugins |
| Skills | Ship curated prompt-only skills | Ship scripts, executable helpers or user-authored skills |
| Memory | Implement `MemoryProvider` | Write Hermes `MEMORY.md`/`USER.md` directly; bypass ResearchFlow scopes |
| Provider | Register a `ProviderProfile` | Put workspace keys in the sandbox; bypass the LLM proxy |
| Tools | Register ResearchFlow tools | Add terminal/browser/file/code/HTTP tools; authorize in Hermes |
| Approvals | Use ResearchFlow two-phase approvals | Use Hermes’ shell approval for domain writes |
| Persistence | Mirror events/messages | Make Hermes SQLite the canonical product store |

---

## 8. Why not a fork

A fork would:

- duplicate upstream security fixes and require ongoing merge work;
- make the security review harder (unknown diffs);
- increase licensing/attribution complexity;
- couple ResearchFlow to unstable internals;
- contradict the assessment’s finding that the hard parts (tenancy, tools, approvals, audit) are ResearchFlow-owned anyway.

The only acceptable fork trigger is a documented capability gap that cannot be closed through the published API and an upstream generic hook. Even then, prefer a small, upstreamable patch over a permanent fork.

---

## 9. Decision record

- **Selected:** configuration + standalone `researchflow_hermes` extension package on a pinned upstream image; no fork.
- **Rejected:** long-lived fork; direct source modification; embedding Hermes in Next.js; shared multi-tenant Hermes process.
- **Upgrade cadence:** deliberate, contract-tested, image-tag rollback.
- **Status:** `FROZEN`; implementation in M9-A.

---

*End of customization strategy.*

---

## 10. M9-A implementation record (2026-12-11)

This section records what the implementation actually found, including places
where the pinned source differs from the design assumption. It does not change
the selected strategy (configuration + standalone plugin, no fork).

### 10.1 Verified plugin contract

- General plugins are directories with `__init__.py` exposing `register(ctx)`
  and an optional `plugin.yaml`; the loader calls `register(ctx)`
  (`hermes_cli/plugins_loader.py`).
- `ctx.register_tool(...)` signature in v1.0.0:
  `name, toolset, schema, handler, check_fn, requires_env, is_async,
  description, emoji, override, default_platforms`.
- `schema` is the inner function object (`name`, `description`, `parameters`);
  the registry wraps it as `{"type": "function", "function": ...}`.
- `ctx.register_memory_provider(provider)` accepts a `MemoryProvider` instance;
  activation is owned by the memory-provider surface (`memory.provider`).

**Deviation:** `ToolEntry` has `execution_timeout` and
`max_result_size_chars`, but `register_tool()` does not expose them. The plugin
cannot set per-tool bounds through the published API. Resolution: the plugin
enforces a 30 s client timeout and a 64 KiB result cap, and the ResearchFlow
Tool Gateway enforces the authoritative per-run timeout, tool-call count and
result-byte budget. No upstream modification is needed.

### 10.2 Verified provider contract

`ProviderProfile` is registered with `register_provider(profile)` from a
directory under `$HERMES_HOME/plugins/model-providers/<name>/`. Fields used:
`name`, `aliases`, `display_name`, `description`, `env_vars`, `base_url`,
`auth_type="api_key"`, `api_mode="chat_completions"`, `fallback_models`. The
supervisor writes this profile into each sandbox home; the API key env var is
the scoped sandbox token, and the base URL is the ResearchFlow LLM Proxy.

### 10.3 Verified Runs API/SSE contract

- `POST /v1/runs` accepts `input`, `session_id`, `instructions`,
  `conversation_history`; `Idempotency-Key` is honored durably.
- `GET /v1/runs/{id}/events` emits SSE with a monotonic `id`/payload `seq`,
  supports `Last-Event-ID`/`last_seq` replay, and emits `replay.truncated` when
  the retained backlog no longer covers the requested sequence.
- Event types observed: `run.started`, `message.delta`, `message.interim`,
  `tool.started`, `tool.completed`, `tool.failed`, `run.completed`,
  `run.failed`, `run.cancelled`, `run.interrupted`, `approval.request`,
  `clarify.request`.
- `POST /v1/runs/{id}/stop` returns `{"status":"stopping"}`; the terminal state
  arrives as `run.cancelled`.
- `POST /v1/runs/{id}/resolve-unknown` requires `admission_id` and
  `execution_generation`.
- `GET /v1/runs/{id}` reports `interrupted` (terminal) or `unknown`
  (non-terminal, requires resolution).

The event bridge uses the SSE sequence for idempotency and replay, and
reconciles through `GET /v1/runs/{id}` when the socket closes early. It never
replays a run whose outcome is unknown.

### 10.4 Verified configuration keys

| Key | Verified | Notes |
|---|---|---|
| `agent.max_turns` | yes | Default 500 upstream; ResearchFlow sets 12 |
| `agent.disabled_toolsets` | yes | Used to remove dangerous toolsets |
| `platform_toolsets.api_server` | yes | Set to `[researchflow]` only |
| `memory.memory_enabled` / `memory.user_profile_enabled` | yes | Both false |
| `plugins.isolation` | yes | `host` |
| `approvals.mode` / `unattended_mode` / `cron_mode` | yes | `off` / `deny` / `deny` |
| `model.provider` / `model.base_url` | yes | Point at the proxy profile |
| `API_SERVER_ENABLED` / `API_SERVER_HOST` / `API_SERVER_PORT` / `API_SERVER_KEY` | yes | Per-sandbox env |

The process driver writes this baseline; the external/container deployment must
apply the same baseline to the image's `HERMES_HOME`.

### 10.5 Environment constraints in the authoring environment

- No Docker/Podman: the container image was authored but not built or run.
- Python 3.12 and `uv` are available; the pinned Hermes install was attempted
  for real contract testing. If it does not complete, the plugin contract is
  verified against a stub context plus the source-level signature above, and the
  final report records the limitation explicitly.
- The process driver is refused unless `AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=true`
  and is never enabled in production.

### 10.6 What remains deferred

- Full read-only research tool catalog (M9-B).
- `USER`/`USER_WORKSPACE` memory activation and curated skills (M9-C).
- Two-phase write tools and approvals (M9-D).
- User-authored skills (requires a separate security design; Hermes skills
  execute Python at import time).

### 10.7 M9-A.1 runtime findings (2026-12-11)

- **Python 3.14 only.** `uv.lock` declares `supported-markers = ["python_full_version >= '3.14'"]`; the Python 3.11–3.13 ranges only keep legacy installs updatable. A Python 3.12 image installs the package but none of its runtime dependencies. The ResearchFlow image now uses Python 3.14 and `uv sync --frozen`.
- **Install method.** Upstream v1.0.0 `setup.py` intentionally rejects wheel/sdist builds outside Nix, and its lockfile contains an override that plain pip cannot resolve (`Pillow`/`browser-harness`). The image must use the pinned source plus `uv.lock`.
- **Plugin manifest.** Hermes auto-detects a plugin that imports `MemoryProvider` as `kind: exclusive` and skips it in the general loader. The ResearchFlow plugin now declares `kind: standalone` and `provides_tools`; the sandbox config also sets `plugins.enabled: [researchflow_hermes]`.
- **Plugin placement.** Installing the plugin package is not sufficient for discovery. The container entrypoint copies it into `$HERMES_HOME/plugins/researchflow_hermes` after the per-user volume is mounted.
- **Build context.** The image must be built from the repository root because it copies `services/hermes-plugin`; the earlier `services/hermes` context could never build.
- **Tool-call identity.** Hermes injects `tool_call_id` into plugin handlers. Forwarding it lets the Tool Gateway adopt the event-projection row instead of creating a duplicate `AgentToolCall`.
- **Interruption semantics.** `run.interrupted` and a lost runtime map to `PAUSED`, not a terminal success. They remain explicitly recoverable.
