# Hermes Runtime Image and Per-User OCI Sandbox

This directory contains the **deployment artifact** for the ResearchFlow Hermes
runtime. Application supervision lives in `apps/web/lib/agent/`.

## Canonical version pin

`services/hermes/runtime-manifest.json` is the single source of truth for:

- upstream Hermes version, commit and repository;
- ResearchFlow Hermes image repository/tag;
- expected plugin tool count, runtime Python version, sandbox UID and the
  in-sandbox loopback proxy origin.

The plugin version is authoritative in `services/hermes-plugin/pyproject.toml`;
`plugin.yaml` and the registered schemas must match it and the manifest tool
count (validated by `build-oci-image.py` and `services/hermes/tests`).
`services/hermes/runtime-image.lock.json` records the built reproducible image
digests and provenance. Do not manually edit it; regenerate it with the build.

| Component | Pinned value |
|---|---|
| Upstream | Hermes Agent v1.0.0 @ `2e0157dd930767521e3f9ed1a7f61a7b59a0576d` (MIT) |
| ResearchFlow image | `researchflow/hermes-agent:1.0.0-rf.4` |
| Plugin | `researchflow_hermes` 1.4.0, **36 tools** (read, auto-write, approval-gated, external research) |
| Python | 3.14.0 |
| Sandbox user | UID/GID `10001:10001` |
| Image manifest digest | `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0` |
| OCI index digest | `sha256:bf4b8e55e0e8343af9f9d2fc5c14d457ed3d38efbff17186bc07fb5450282198` |
| Config / layer digest | `sha256:515237f3870a4b5312ca236220a429fd7969f340d53f075c27398216715f4813` / `sha256:51dffee8ac9116a57268922211e4a1bd90d5ed3c12c3edd74470ff90b7209353` |
| Deterministic archive SHA-256 | `26bec831f585088e1fae3f22d64328f144b6465029fce134a04ad28a04595543` |

Do not build from a floating branch. Do not patch upstream source. The plugin is
layered into the image from `services/hermes-plugin` and copied per-user by the
supervisor/entrypoint.

## Reproducible offline OCI build

`services/hermes/build-oci-image.py` builds the minimal root filesystem and OCI
image from verified local inputs (pinned Hermes source + locked `.venv`, Python
3.14, plugin, sandbox helpers, seccomp). It validates plugin package/version,
`plugin.yaml` tool list and registered schemas before writing output, refuses a
tag that differs from the manifest, and writes deterministic layer/OCI archive
digests.

```bash
python3 services/hermes/build-oci-image.py \
  --source /var/lib/researchflow/hermes-src \
  --python /path/to/cpython-3.14.0-linux-x86_64-gnu \
  --plugin services/hermes-plugin \
  --sandbox-dir services/hermes/sandbox \
  --seccomp services/hermes/seccomp.json \
  --out /var/lib/researchflow/hermes/image \
  --lock-out services/hermes/runtime-image.lock.json \
  --extract
```

`--out` contains `runtime-rootfs/` (used as `AGENT_OCI_ROOTFS`),
`image-meta.json`, the layer and `researchflow-hermes-agent-1.0.0-rf.4.oci.tar`.
Two builds from identical inputs were verified to produce the same lock file and
digests. The image contains `/opt/researchflow/hermes-plugin` (1.4.0, 36 tools)
and a per-boot home copy is made into `$HERMES_HOME/plugins/researchflow_hermes`.

The alternative `services/hermes/Dockerfile` builds from the same pinned commit
and plugin for registry-based environments; its defaults are checked against the
manifest by `services/hermes/tests/test_runtime_manifest.py`. A source-archive
SHA-256 build arg is required for production builds.

## Per-user provisioning contract (production OCI driver)

The application uses `AGENT_SANDBOX_DRIVER=oci` in production (the default when
`NODE_ENV=production`). The process driver is a development harness and is
refused in production; the external driver is operator-managed and not
isolation-validated.

| Control | Requirement |
|---|---|
| Identity | One OCI container bound to one `AgentSandbox.userId`; separate agent/user binding enforced in DB |
| Filesystem | Read-only rootfs, dedicated per-user home bind, tmpfs `/tmp`, seccomp, Landlock, no capabilities after setup |
| Network | No IP route; container loopback `127.0.0.1:3000` is bridged to a host egress relay that forwards only the configured LLM Proxy and Tool Gateway path prefixes; an API socket publishes Hermes only to the host relay |
| Secrets | Scoped HMAC sandbox token only; no DB URL, provider key, session cookie or host secret enters the sandbox |
| Resources | systemd user scope MemoryMax/TasksMax/CPUQuota, affinity ceiling, rlimits, Landlock verification fail-closed |
| Tools | `researchflow` toolset from the pinned 1.4.0 plugin; 36 tools; approval-gated actions staged by the Tool Gateway and decided by the run owner |
| LLM | Hermes calls the server-side LLM Proxy; provider credentials stay in the app and Ollama/hosted endpoints are never directly reachable from the sandbox |

The supervisor resolves `AgentSandbox` per user and re-provisions on health
failure. The worker restart case re-provisions a fresh endpoint on the next run;
the persistent home survives and is bound to the user by marker/hash. See
`docs/architecture/HERMES-OCI-OPERATIONS.md` and
`docs/architecture/PRODUCTION-DEPLOYMENT.md` for host prerequisites and
operations.

## Plugin contract

`services/hermes-plugin/` is the standalone `researchflow_hermes` package
(version 1.4.0, 36 tools). Every tool posts to the Tool Gateway with the
Hermes-injected `session_id` and `tool_call_id`; identity and workspace are never
model inputs. Tool schemas are strict (`additionalProperties: false`) and
identity fields are forbidden. Tools return real UTF-8 JSON
(`ensure_ascii=False`) so Persian/Arabic/CJK evidence reaches the model intact.

```bash
python3 -m unittest discover -s services/hermes-plugin/tests -v
python3 -m unittest discover -s services/hermes/tests -v
python3 -m unittest discover -s deploy/scripts -p 'test_*.py' -v
```

## M1 production validation (2026-12-16)

The rebuilt `1.0.0-rf.4` rootfs was exercised through the real production OCI
driver (`crun 1.31`, `systemd-run --user --scope`, `unshare -Ur`, Landlock ABI 7,
seccomp, UID 10001) with the production Next.js build, task worker, PostgreSQL
16 and MinIO on a disposable host:

- Single-sandbox OCI smoke: health true, unauthorized `/v1/runs/unknown` 401,
  authorized 404, runtime version pinned to the manifest digest.
- Two-sandbox adversarial isolation (`m12-oci-isolation.ts`): **51/51 checks passed**
  (namespaces, caps, no-new-privs, seccomp, Landlock, memory/PID/affinity,
  no host/runtime socket, no default route, cross-home visibility denied,
  kill/re-provision, fail-closed missing rootfs, gateway/proxy auth).
- Live Agent runs with a tool-using conversation (`research.list_library`) over
  the OCI sandbox and LLM Proxy produced streamed events and a valid final
  assistant answer; cross-user/tool-gateway isolation probes passed **15/15**.
- Approval lifecycle on a live run staged `research.propose_report_publication`,
  executed the approved artifact, and published the canonical report.
- SSE replay, cancellation, runtime kill/recovery, conversation persistence
  across app/worker restart, and sandbox stop/scope/container cleanup were
  exercised. Full evidence and limitations are in
  [`docs/agents/M1-HERMES-PRODUCTION-READINESS.md`](../../docs/agents/M1-HERMES-PRODUCTION-READINESS.md).

### Ollama context-size finding

With Ollama's default 4096-token context, the 36-tool prompt produced an empty
model completion; ResearchFlow now records that run as `FAILED empty_final_answer`
instead of false success. Re-running with an Ollama model context of 16384
(`num_ctx`) produced a real tool call and valid final answer. Operators using local
Ollama must raise the context window for the selected model (for example via
`OLLAMA_CONTEXT_LENGTH=16384` or a derived Modelfile `PARAMETER num_ctx 16384`)
and use a tool-capable model.

## Upgrade, rollback, and limitations

1. Update `runtime-manifest.json` (upstream commit/tag as deliberate change),
   rebuild with `build-oci-image.py`, review the generated lock/SBOM/scan, and
   update env/docs pins (manifest tests enforce consistency).
2. Re-run plugin tests, OCI smoke/isolation, and a live Agent workflow.
3. Roll back by restoring the previous `AGENT_OCI_ROOTFS` and
   `AGENT_OCI_IMAGE_DIGEST` and restarting the worker; no DB migration is needed
   for an image-only rollback.
4. Never `pip install` at runtime or edit source inside a running sandbox.

Known limitations: AppArmor cannot be loaded unprivileged on the validation host
(Landlock is enforced); cgroup CPU quota is inert when the cpu controller is not
delegated (affinity ceiling still enforced); Hermes v1.0.0 plugin registration
does not expose per-tool execution timeout/result-size fields (Tool Gateway
enforces bounds); local small models require an adequate context window and
tool-call quality.
