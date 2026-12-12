# Hermes runtime image and per-user sandbox (M9-A → M9-B)

This directory contains the **deployment artifact** for the Hermes runtime. The
application code that supervises it lives in `apps/web/lib/agent/`.

## Version pin

| Item | Value |
|---|---|
| Upstream | `https://github.com/NousResearch/hermes-agent` |
| Release | v1.0.0 |
| Commit | `2e0157dd930767521e3f9ed1a7f61a7b59a0576d` |
| License | MIT (Copyright 2025 Nous Research) |
| Python | **3.14 only** (`uv.lock` supported-markers; image uses 3.14.11) |

Do not build from `main`. Do not patch the upstream source. The ResearchFlow
plugin is installed as a separate package.

## Build

```bash
docker build -f services/hermes/Dockerfile \
  --build-arg HERMES_SOURCE_SHA256=<sha256-of-source-archive> \
  -t researchflow/hermes-agent:1.0.0-rf.2 \
  .
```

Build from the repository root: the image copies `services/hermes-plugin`.
Hermes v1.0.0 is installed with `uv sync --frozen` because its lockfile
contains overrides that a plain `pip install` cannot resolve. The wheel/sdist
build guard in upstream `setup.py` also forbids a normal `pip install .`.

The image writes `uv pip freeze` output to `/opt/researchflow/sbom.txt` and copies
the upstream license to `/opt/researchflow/HERMES-LICENSE`. Archive both with
the image digest.

> **Verification status:** the M9-A.1 validation environment built this image
> with Podman/Buildah chroot isolation and ran the resulting root filesystem
> under a bubblewrap sandbox.
>
> | Item | Verified value |
> |---|---|
> | Image ID | `558618634f77f4a731352966827ff8b10792daa8899c1def5d8b7d46158cc8bd` |
> | Image digest | `sha256:23faa6d72152659bfbd9813881ed89f51350b73497e387f093ce21a8a9164b45` |
> | Python | 3.14.11 |
> | SBOM | 78 packages in `/opt/researchflow/sbom.txt` |
> | Plugin doctor | `researchflow_hermes 1.0.0 (standalone)`, 2 tools, 0 hooks |
> | Plugin tests | 5/5 inside the image |
>
> The OCI container itself was not started: this host has no setuid
> `newuidmap`, so only the single host-mapped UID exists. See
> `docs/architecture/audits/M9-A1-FINAL-REPORT.md` for that explicit gate.
>
> **M9-B note:** plugin 1.1.0 (13 read-only tools) was validated on this pinned
> root filesystem with the committed plugin layered in by the validation
> harness. The `1.0.0-rf.2` image rebuild was blocked by this environment's
> PyPI outage; CI with registry access must build and scan it. `hermes plugins
> doctor` on the validated root filesystem reported 13 tools, standalone.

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

- `agent.max_turns: 12` (configurable through `HERMES_MAX_TURNS`)
- `agent.disabled_toolsets`: terminal, file, browser, web, code_execution,
  delegation, cronjob, memory, skills, kanban, computer_use, vision,
  image_generate, tts, connectors, mcp
- the `researchflow` toolset provides only read-only research tools
- `platform_toolsets.api_server: [researchflow]`
- `memory.memory_enabled: false`, `memory.user_profile_enabled: false`
- `plugins.isolation: host`
- `plugins.enabled: [researchflow_hermes]` (standalone plugins are opt-in)
- `approvals.mode: off`, `unattended_mode: deny`, `cron_mode: deny`
- `model.provider: researchflow`, `model.base_url: <LLM proxy>`

The `researchflow` provider profile is written to
`$HERMES_HOME/plugins/model-providers/researchflow/` and points at the proxy.

`/opt/researchflow/entrypoint.sh` runs after the per-user home volume is
mounted. It copies the installed `researchflow_hermes` plugin into
`$HERMES_HOME/plugins/researchflow_hermes`, writes the provider profile, and
writes a safe baseline `config.yaml` only when one does not already exist.

## Plugin

`services/hermes-plugin/` is the standalone `researchflow_hermes` package
(version 1.1.0). M9-B registers the full read-only research catalog: paper
search/metadata, evidence retrieval and context reads, Topics, Projects,
ResearchTasks and Library inspection. Every handler posts to the Tool Gateway
with the Hermes-injected `session_id` and `tool_call_id`; identity and
Workspace are never model inputs.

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

- The M9-A.1 host has no setuid `newuidmap`, so OCI UID mapping other than a
  single host-mapped UID is unavailable. The runtime was verified under
  bubblewrap with real namespaces and non-root UID 10001; an OCI runtime start
  remains a deployment-pipeline gate.
- Hermes v1.0.0 `PluginContext.register_tool()` does not expose
  `execution_timeout` or `max_result_size_chars`; the Tool Gateway enforces the
  real bounds.
- The process driver is a local development harness and is refused unless
  `AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=true`; it is not a tenant boundary.

## M9-B.3 runtime validation (2026-12-12)

The pinned source was recovered from the GitHub tree and run with its locked
dependencies (Python 3.14.0, 77 packages) under bubblewrap. `hermes plugins
doctor researchflow_hermes` reports `1.1.0 (standalone)`, **13 tools, 0 hooks**.

Two runtime settings are required for a small read-only toolset:

- `tools.tool_search.enabled: off` — otherwise Hermes defers the 13 tools behind
  a `tool_search`/`tool_call` bridge that a local model can call with the wrong
  shape. The generated config sets this.
- Tool results must be UTF-8 (`ensure_ascii=False` in the plugin client), or
  Persian/Arabic/CJK text reaches the model as `\uXXXX` escapes.

The `1.0.0-rf.2` OCI image, its digest, SBOM and vulnerability scan remain
blocked on hosts without a container runtime and setuid `newuidmap`. See
`docs/architecture/audits/M9-B3-FINAL-REPORT.md`.

## M9-B.4 production runtime validation (2026-12-12)

The final image was built and validated on a host without a container runtime:

```text
researchflow/hermes-agent:1.0.0-rf.2
manifest sha256:a02d5463753f95e980a6a4e8402649a4cd66574f5044092e7ca841e0a57edfa8
user 10001:10001  entrypoint /usr/local/bin/hermes-entrypoint.sh
```

- **Build:** `services/hermes/build-oci-image.py` assembles the image offline
  from the verified source, the locked venv, the plugin, a minimal glibc/libssl
  closure and BusyBox; the layer is deterministic and digest-verified.
- **Run:** `crun 1.31` under `systemd-run --user --scope` and `unshare -Ur`,
  with `services/hermes/seccomp.json` (default deny + 56 EPERM denials),
  read-only root, no capabilities, `NoNewPrivs`, memory/PID cgroup limits and a
  private network namespace. Podman 6.2.1 is used to load and inspect the image
  (it cannot run rootless containers without `newuidmap`).
- **Network:** the container has no IP route. Two per-sandbox UNIX sockets are
  the only paths; the host egress broker forwards only the exact LLM Proxy and
  Tool Gateway path prefixes.
- **Helpers:** `sandbox/netup.c`, `sandbox/capsdrop.c`, `sandbox/sandbox-probe.c`,
  `sandbox/socket-bridge.py`, `sandbox/hermes-entrypoint.sh`.
- **Evidence:** `docs/architecture/audits/M9-B4-FINAL-REPORT.md`,
  `M9-B4-SECURITY-EVIDENCE.json`, `M9-B4-RUNTIME-PROVENANCE.json`,
  `M9-B4-SBOM.cdx.json`, `M9-B4-VULNERABILITY-SCAN.json`.

**Blocked on this host:** AppArmor/equivalent MAC (kernel denies unprivileged
profile load), CPU cgroup quota (not delegated), OS-package CVE scan (no distro
DB; Trivy DB host blocked), hosted provider (no credential), multi-UID mapping
(no `newuidmap`).

## M9-B.5 host security, CPU governance and supply chain (2026-12-12)

```text
researchflow/hermes-agent:1.0.0-rf.3
manifest sha256:23c30af4feb3fe75277dbf0f9ee0f2a7e7d148fbf6fea0699c1dc9b072d8f882
```

- **MAC:** Landlock ABI 7 is applied inside the sandbox by
  `sandbox/landlock-confine.c` (filesystem, execute, TCP bind/connect and
  signal/abstract-socket scopes). AppArmor cannot be loaded unprivileged on the
  build host; that remains a deployment gate.
- **CPU:** `sched_setaffinity` enforces `AGENT_OCI_CPU_CORES` (default 1) before
  Hermes starts; a cgroup `cpu.max` quota is applied and verified only when the
  cpu controller is delegated. Benchmark: 1.00 core governed vs 7.99 control.
- **Fail-closed:** the driver validates the sandbox's `runtime-facts.json` and
  `/proc/<pid>` and refuses to run an unconfined or mis-limited sandbox.
- **Supply chain:** real `/etc/os-release` + `/var/lib/dpkg/status`, pinned
  signed security updates (`security-updates.json`,
  `fetch-security-updates.py`), `pip` removed, Hermes metadata corrected to
  1.0.0, SBOM with 25 OS components, Trivy 0.77.0 (0 critical, 0 high).
- **Verification:** `verify-runtime.py` and `sandbox/cpu-bench.py` reproduce the
  MAC and CPU evidence; `sandbox/sandbox-probe.c` records it in the live
  sandbox.
- **Evidence:** `docs/architecture/audits/M9-B5-*` and
  `docs/architecture/HERMES-OCI-OPERATIONS.md`.
