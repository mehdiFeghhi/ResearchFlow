# Hermes runtime image and per-user sandbox (M9-A)

This directory contains the **deployment artifact** for the Hermes runtime. The
application code that supervises it lives in `apps/web/lib/agent/`.

## Version pin

| Item | Value |
|---|---|
| Upstream | `https://github.com/NousResearch/hermes-agent` |
| Release | v1.0.0 |
| Commit | `2e0157dd930767521e3f9ed1a7f61a7b59a0576d` |
| License | MIT (Copyright 2025 Nous Research) |
| Python | 3.11–3.14 (image uses 3.12) |

Do not build from `main`. Do not patch the upstream source. The ResearchFlow
plugin is installed as a separate package.

## Build

```bash
docker build \
  --build-arg HERMES_COMMIT=2e0157dd930767521e3f9ed1a7f61a7b59a0576d \
  -t researchflow/hermes-agent:1.0.0-rf.1 \
  services/hermes
```

The image writes `pip freeze` output to `/opt/researchflow/sbom.txt` and copies
the upstream license to `/opt/researchflow/HERMES-LICENSE`. Archive both with
the image digest.

> **Verification status:** the M9-A authoring environment has no container
> runtime, so this image was not built there. The pinned install, plugin
> package and contract tests were verified with Python 3.12. Building and
> running the image is a deployment-pipeline step and must be verified before
> production traffic.

## Per-user provisioning contract

The supervisor provisions **one container per ResearchFlow user**:

| Control | Requirement |
|---|---|
| Identity | Container is bound to exactly one `AgentSandbox.userId`; never shared |
| Home | Dedicated `HERMES_HOME` volume mounted at `/home/hermes/.hermes` |
| Process | Non-root (`uid 10001`), read-only root filesystem, writable home + `/tmp` |
| Capabilities | Drop all; `no-new-privileges`; seccomp/AppArmor profile |
| Network | No public ingress. The API server is reachable only from the supervisor on a private network. Egress allowlist: ResearchFlow LLM Proxy + Tool Gateway only. No metadata endpoint, no general internet |
| Secrets | Only `API_SERVER_KEY`, `RESEARCHFLOW_LLM_TOKEN`, `RESEARCHFLOW_TOOL_GATEWAY_TOKEN` (all scoped service tokens). No DB URL, no workspace provider key, no user token |
| Resources | CPU/memory/PID limits; one live run per user; idle shutdown |
| Tools | Only the `researchflow` toolset; built-in memory/skills/cron/browser/terminal/file/code/MCP disabled by config |

Example run (the supervisor generates the token; never hard-code it):

```bash
docker run --rm \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,size=64m \
  --cap-drop ALL \
  --security-opt no-new-privileges \
  --user 10001:10001 \
  -v /srv/researchflow/agent/<userId>:/home/hermes/.hermes:rw \
  -e API_SERVER_KEY="$SANDBOX_TOKEN" \
  -e RESEARCHFLOW_LLM_BASE_URL="https://app.internal/api/internal/agent/llm/v1" \
  -e RESEARCHFLOW_LLM_TOKEN="$SANDBOX_TOKEN" \
  -e RESEARCHFLOW_TOOL_GATEWAY_URL="https://app.internal/api/internal/agent/tools" \
  -e RESEARCHFLOW_TOOL_GATEWAY_TOKEN="$SANDBOX_TOKEN" \
  --network researchflow-agent-<userId> \
  researchflow/hermes-agent:1.0.0-rf.1
```

The supervisor derives the token from `AGENT_INTERNAL_SECRET` and the
`AgentSandbox.id`; it is never stored in plaintext. The gateway and proxy
verify it and resolve the sandbox's single active run.

## Configuration written by the supervisor

`config.yaml` (see `renderHermesConfig` in `apps/web/lib/agent/sandbox/driver.ts`):

- `agent.max_turns: 12`
- `agent.disabled_toolsets`: terminal, file, browser, web, code_execution,
  delegation, cronjob, memory, skills, kanban, computer_use, vision,
  image_generate, tts, connectors, mcp
- `platform_toolsets.api_server: [researchflow]`
- `memory.memory_enabled: false`, `memory.user_profile_enabled: false`
- `plugins.isolation: host`
- `approvals.mode: off`, `unattended_mode: deny`, `cron_mode: deny`
- `model.provider: researchflow`, `model.base_url: <LLM proxy>`

The `researchflow` provider profile is written to
`$HERMES_HOME/plugins/model-providers/researchflow/` and points at the proxy.

## Plugin

`services/hermes-plugin/` is the standalone `researchflow_hermes` package. It
registers only `research_get_run_context` and `research_list_allowed_tools` in
M9-A; both call the Tool Gateway with the Hermes-injected `session_id`.

```bash
python3.12 -m unittest discover -s services/hermes-plugin/tests -v
```

## Upgrade and rollback

1. Build a candidate image from a new pinned upstream commit.
2. Run the plugin contract tests and the M9-A DB/unit suites.
3. Canary with a disposable user/Workspace.
4. Promote by image tag; keep the previous tag.
5. Roll back by tag. If the upstream session schema changed, do not downgrade
   in place; start a fresh `HERMES_HOME` and rebuild the session from canonical
   PostgreSQL history.

Never `pip install` at runtime. Never edit the source tree inside a running
container.

## Known limitations (documented, non-blocking for M9-A)

- Container build/run is unverified in the authoring environment (no Docker).
- Hermes v1.0.0 `PluginContext.register_tool()` does not expose
  `execution_timeout` or `max_result_size_chars`; the Tool Gateway enforces the
  real bounds.
- The process driver is a local development harness and is refused unless
  `AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=true`; it is not a tenant boundary.
