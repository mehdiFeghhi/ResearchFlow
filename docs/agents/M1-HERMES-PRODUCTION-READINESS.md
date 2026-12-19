# M1 — Hermes Production Image and Agent Runtime Readiness

> **2026-12-19 qualification update:** the Agent remains **conditionally qualified — host-native OCI only — with a capable tool-calling model and provider-specific validation**, not universally production-qualified. Real-world qualification validated live isolated turns with real local vLLM `Qwen3.5-4B-AWQ-4bit` at 16k context (single tool, empty workspace, 2-tool multi-step), 15/15 cross-user isolation, 7/7 gateway/proxy auth and 51/51 adversarial OCI isolation with cleanup. The earlier local-7B Ollama limitation is superseded for capable models; 7B remains a model-selection warning. Hosted/larger models are unvalidated, `AGENT_ENABLED=false` remains the default, Compose remains non-Agent, and production Agent enablement is **not authorized**. Host limits (CPU cgroup quota not delegated; AppArmor not loaded, Landlock enforced) remain documented. See [`AI-AND-AGENT-QUALIFICATION.md`](../reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md) and [`V0.1.0-RELEASE-DECISION.md`](../release/V0.1.0-RELEASE-DECISION.md). Historical M1 evidence below is preserved.

**Date:** 2026-12-16 (final-candidate revalidation added 2026-12-17)
**Scope:** canonical Hermes/plugin/image versioning, reproducible OCI image rebuild with repository plugin 1.4.0,
real production OCI runtime validation, Ollama 7B empty-final-answer investigation, and v0.1.0 deployment decision.
**Related audit findings:** RB-02, RB-03, RB-04, H-01, H-02, H-03, S-03.

## 1. Decision

**Agent production profile: validated for host-native OCI deployment and included in the v0.1.0 supported
profile with documented prerequisites/limitations.** `AGENT_ENABLED` remains `false` by default; Compose remains
a non-Agent topology. Operators enable the Agent only on a host that satisfies the documented OCI prerequisites
(`docs/architecture/HERMES-OCI-OPERATIONS.md`, `docs/architecture/PRODUCTION-DEPLOYMENT.md`), pins the image digest
and rootfs below, and accepts the documented host-local limitations. This supersedes the prior phase's
"excluded pending rebuild" status.

## 2. Canonical versioning and build provenance

The previous mismatch (pinned image `1.0.0-rf.3` with plugin 1.1.0/13 tools vs repository plugin 1.4.0/36 tools) is
removed:

| Item | Canonical source / pinned value |
|---|---|
| Hermes upstream version/commit | `services/hermes/runtime-manifest.json`: v1.0.0 @ `2e0157dd930767521e3f9ed1a7f61a7b59a0576d` |
| ResearchFlow Hermes image tag | `researchflow/hermes-agent:1.0.0-rf.4` (manifest) |
| Plugin version | `services/hermes-plugin/pyproject.toml` = **1.4.0** (authoritative); `plugin.yaml` and schema registration must match |
| Tool manifest | `services/hermes-plugin/researchflow_hermes/plugin.yaml` = **36 tools**, schema names verified against `tools/schemas.py`; `expectedToolCount: 36` in manifest |
| Runtime configuration | manifest runtime block + `services/hermes/sandbox/hermes-entrypoint.sh`; TypeScript config imports the manifest directly |
| Reproducible build lock | `services/hermes/runtime-image.lock.json` (manifest/index/config/layer digests, archive hash, plugin version/tool count, Python, manifest hash) |
| Build script | `services/hermes/build-oci-image.py` validates plugin package/version, manifest version, declared tools and registered schemas; refuses tags not matching the manifest; writes deterministic layer and OCI archive |

**Rebuild result (identical across two independent builds):**

- Image: `researchflow/hermes-agent:1.0.0-rf.4`
- Manifest digest: `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0`
- Index digest: `sha256:bf4b8e55e0e8343af9f9d2fc5c14d457ed3d38efbff17186bc07fb5450282198`
- Config digest: `sha256:515237f3870a4b5312ca236220a429fd7969f340d53f075c27398216715f4813`
- Layer digest: `sha256:51dffee8ac9116a57268922211e4a1bd90d5ed3c12c3edd74470ff90b7209353`
- Layer size: `613,928,960` bytes (uncompressed deterministic layer)
- Deterministic archive SHA-256: `26bec831f585088e1fae3f22d64328f144b6465029fce134a04ad28a04595543`
- Hermes: v1.0.0 @ `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`; Plugin: `researchflow_hermes` 1.4.0, 36 tools; Python 3.14.0; sandbox UID 10001.
- Rootfs verification: `/opt/researchflow/hermes-plugin/researchflow_hermes/plugin.yaml` reports `version: 1.4.0` and 36 declared tools; no stale 1.1.0 implementation.
- Runtime/manifest test suites (`services/hermes/tests`, 8 tests: 6 manifest/lock/env/docs/TypeScript checks + 2 runtime initializer tests) passed on the final candidate. The deterministic OCI lock outputs from two independent builds and the committed `services/hermes/runtime-image.lock.json` are byte-identical (SHA-256 `4fd0c9e7465d8543fabd2ffc37f3d26b9167b03c04e8479b08fee847cd35dd9b`), with archive SHA-256 `26bec831f585088e1fae3f22d64328f144b6465029fce134a04ad28a04595543`.

`AGENT_OCI_IMAGE_DIGEST` in `.env.example` and `deploy/env/production.env.example`, and the operator deployment
guides, now reference this digest/tag and plugin 1.4.0/36 tools. `docs/architecture/HERMES-OCI-OPERATIONS.md` records
the canonical manifest, lock file, reproducible build command and `--lock-out`.

## 3. Real production OCI runtime validation

Validation ran on the local Linux host with the production OCI driver, not the development process driver:

- `AGENT_ENABLED=true`, `AGENT_SANDBOX_DRIVER=oci`, `NODE_ENV=production`, `RESEARCHFLOW_DEPLOYMENT_MODE=production`;
  production `next build`/`next start` on `127.0.0.1:3000`, production task worker,
  disposable PostgreSQL 16 database, disposable MinIO bucket, and local Ollama.
- Host capabilities: `crun 1.31`, `unshare -Ur`, `systemd-run --user --scope`, Landlock ABI 7, seccomp profile,
  UID 10001, read-only rootfs, no capabilities after setup, private network namespace, path-prefix egress relay.
- Rootfs: rebuilt `/home/mehd/.cache/m1-hermes/runtime-rootfs` from lock digest above.
- Only local validation host limitation: cgroup cpu controller not delegated (`cpu.max` inert; affinity ceiling still
  enforced); AppArmor not loaded unprivileged (Landlock enforced).

### 3.1 Results

| Required verification | Method | Evidence |
|---|---|---|
| Agent/sandbox startup | `apps/web/scripts/m9b4-oci-smoke.ts` through `OciSandboxDriver` | `health=true`; unauthorized `/v1/runs/unknown` = 401; authorized = 404; runtime version `1.0.0@fe013fdb29379de4631+ll7`; ~11.8 s startup |
| Sandbox isolation | `apps/web/scripts/m12-oci-isolation.ts` with `RESEARCHFLOW_SECURITY_PROBE=1`, two sandboxes | **51/51 checks PASS, verdict PASS**. Distinct namespaces/homes/markers; no host filesystem/runtime socket/default route; Ollama/Postgres/internet/NAT blocked; caps 0; NoNewPrivs 1; seccomp 2; Landlock ABI 7; memory/PID/affinity enforced; kill/re-provision works; fail-closed missing rootfs; Tool/Gateway/LLM auth paths verified (401) |
| Per-user/cross-workspace isolation | `apps/web/scripts/m9b3-isolation.ts` after both users ran | **15/15 PASS**: each sandbox accepts only own token; cross-token 401; no-token 401; forged token 401; cross-run 404; A token+B session at Tool Gateway 404; B cannot read/create in A workspace/conversation/run (404); B workspace has 0 chunks, A has 2 |
| Agent startup/tool execution/final answer | Live public API run (`m9b3-e2e.ts`) with `qwen2.5:7b-m1` on workspace A, question asking model to use `research.list_library` | Run `cmxqkmtks001mi0vdnikscjyw` **SUCCEEDED**; 15 persisted events (`tool.started` 1, `tool.completed` 1, `message.delta` 12, `run.completed` 1); tool call `research.list_library` `SUCCEEDED`/`ALLOWED`; assistant message `COMPLETE`: "The available paper in this workspace is titled \"sample-paper\"." |
| Cross-user live tool run | Live public API run for user B (`m9b3-e2e.ts`) | Run `cmxqkomiy0032i0vdahmil68x` **SUCCEEDED**; 22 events; `research.list_library` ALLOWED; final answer reports empty B library |
| Approval lifecycle | Live active OCI run; Tool Gateway draft (`research.create_report_draft`) → sensitive proposal (`research.propose_report_publication`) → owner decision API | Draft `status=DRAFT`; proposal returned `approval_required`; approval `APPROVED`, artifact `EXECUTED` (`reading_report`), canonical report became `PUBLISHED`; decision replay false; cancellation endpoint 200 |
| Streaming and SSE replay | `apps/web/scripts/m9b3-lifecycle.ts` | Replay: 15 total events, resumed from seq 5, 9 resumed, duplicateSeq 0, contiguous true, pass true |
| Cancellation | `m9b3-lifecycle.ts` live run cancel | saw RUNNING true; cancel HTTP 200; final status **CANCELLED**; pass true |
| Runtime failure and recovery | `m9b3-recovery.ts` killed sandbox PID while RUNNING then sent second run | Failure run `cmxqkng66002ci0vdill4rg4i` saw RUNNING, killed true, final **PAUSED**, not falsely SUCCEEDED; recovery run `cmxqknhub002mi0vdy943ltt8` **SUCCEEDED**, new PID/endpoint, conversation history retained (2 messages); pass true |
| Conversation persistence | Graceful app+worker restart; authenticated API reload of completed conversation | Same conversation returned 2 messages with assistant content preserved; run status SUCCEEDED; worker restarted and processed tasks |
| Resource cleanup | `createSandboxSupervisor(...).stopSandbox(userId)` for both users; checked DB, systemd scopes, crun list, processes | Both `AgentSandbox` rows `STOPPED` with `pid=null`; no `rf-hermes-*` scopes, no crun containers, no Hermes/crun processes |
| Tool Gateway auth / LLM Proxy | Unauthorized and cross-token probes in OCI isolation 51/51 + live tool runs via Hermes | Unauthenticated gateway/proxy 401; wrong/cross session denied; Hermes LLM calls only through server-side proxy |

### 3.2 Ollama 7B empty-final-answer reproduction and root cause

The previously observed failure was reproduced on the first real OCI run (`cmxqki9kj000xi0vdv82zm3na`) with
Ollama `qwen2.5:7b-instruct` at its default **4096-token** context. Only `run.completed` was produced; no tool call
or message delta; the assistant message was empty. ResearchFlow's M1 finalization invariant correctly marked the run
**FAILED / `empty_final_answer`** and assistant message `FAILED` with empty content, rather than false `SUCCEEDED`.

Cause: Hermes' system prompt plus the 36 eager ResearchFlow tool schemas exceed the model's 4096-token serving
context. Ollama truncated/returned an empty completion, and Hermes completed with empty output. This is a model
serving-context configuration issue combined with Hermes reporting an empty completion, not a ResearchFlow
success-classification bug (the latter was fixed and verified by this failure). Creating a derived Ollama model with
`num_ctx=16384` (`qwen2.5:7b-m1`, same weights) and re-running the identical workflow produced a real tool call and a
valid final assistant answer.

Operator guidance: local Ollama deployments must use a tool-capable model with a sufficiently large served context
(e.g. `OLLAMA_CONTEXT_LENGTH=16384` or a derived Modelfile `PARAMETER num_ctx 16384`); do not rely on Ollama's
default 4096 context for the 36-tool Agent. Paid/hosted providers with adequate context were not exercised.

## 4. Production configuration and deployment

- `.env.example` / `deploy/env/production.env.example`: `AGENT_SANDBOX_DRIVER=oci`, `AGENT_ENABLED=false` by default,
  digest `sha256:fe013fdb…514bc0` / tag `1.0.0-rf.4`; Agent startup requires explicit `AGENT_ENABLED=true` and
  `AGENT_INTERNAL_SECRET`.
- `AGENT_LLM_PROXY_BASE_URL` / `AGENT_TOOL_GATEWAY_BASE_URL` now default in OCI mode to the in-sandbox loopback relay
  origin `http://127.0.0.1:3000` even when `APP_URL` is a public origin. Explicit non-loopback/wrong-port overrides
  fail closed before provisioning (`assertOciProxyUrl`); tests cover the config derivation and host/port/protocol
  rejection. The entrypoint/Landlock hardcoded loopback relay now matches validated configuration.
- OCI teardown/state helpers use configured `AGENT_OCI_UNSHARE` instead of hardcoded `unshare`.
- Production remains host-native for Agent: Compose does not support Agent; the app/worker in Compose remain
  non-Agent by design. Do not expose the Agent to untrusted multi-tenant users without reviewing the host-specific
  limitations below.

## 5. Remaining limitations and operator responsibilities

1. **Local model quality/context:** validated with qwen2.5 7B at 16384 context; smaller context fails empty (now
   truthfully FAILED); tool-calling quality varies by model. Hosted paid providers were not exercised in this phase.
2. **Approval path verification:** the approval lifecycle was validated with a live active OCI run via the Tool
   Gateway plus owner decision API and covered by DB/UI tests; a fully model-chosen multi-tool report-then-propose
   chain was not scripted separately.
3. **Host hardening:** AppArmor is not enforced on the validation host (Landlock is the enforced MAC); cgroup CPU quota
   requires controller delegation (affinity ceiling is enforced regardless). Rootfs/image scanning and SBOM are
   generated via the offline build tooling; an operator should review `image-meta.json`/SBOM for their host.
4. **No container runtime on validation host:** app image Compose build/scan is covered by CI; Hermes image was
   produced by the canonical offline OCI build script and executed with real crun.
5. **Resource lifecycle:** sandbox homes persist per user; stop/re-provision and scope/container cleanup were verified.
   Operator should monitor scopes/disk and decommission unused homes per deployment policy.
6. **No fallback to insecure drivers:** process driver is refused in production; explicit `external` remains
   operator-trust and is not isolation-validated. Keep `AGENT_SANDBOX_DRIVER=oci`.

## 6. Verification commands and tests

Executed: `pnpm -r lint`, targeted `vitest` (`config.test.ts`, `oci-driver.test.ts`, `cache-config.test.ts`: 30
passed), `python3 -m unittest discover -s services/hermes/tests -v` (8 passed), `build-oci-image.py` twice with
identical lock, `m9b4-oci-smoke.ts`, `m12-oci-isolation.ts` (51/51 PASS), `m9b3-e2e.ts` (users A/B), `m9b3-lifecycle.ts`
(replay/cancel PASS), `m9b3-recovery.ts` (failure/recovery PASS), `m9b3-isolation.ts` (15/15 PASS), live approval
draft/propose/decide flow, app/worker restart persistence check, and supervisor stop cleanup check. Broader database
suites and canonical Playwright E2E are reported in `docs/release/M1-FINAL-REGRESSION-REPORT.md`.

## 7. Final-candidate revalidation (2026-12-17, integrated code `f94316a`)

The merged runtime implementation is unchanged from the validated PR #37 code; revalidation ran against the final integrated `main` code candidate (`f94316aa232cdd917182b211509acb603f787a1`; application code identical to `062aae4`, PR #40 changed only the Qdrant image/workflow). The disposable agent validation database was upgraded to the final 82-migration schema before running.

| Check | Final-candidate result |
|---|---|
| OCI smoke | `m9b4-oci-smoke.ts`: health true, unauthorized `/v1/runs/unknown` 401, authorized 404, runtime `1.0.0@fe013fdb29379de4631+ll7`, 13.2 s, stopped/cleaned |
| Isolation (adversarial) | `m12-oci-isolation.ts` with security probe: **51/51 PASS, verdict PASS** (namespaces, Landlock ABI 7, seccomp 2, caps 0, NoNewPrivs 1, read-only rootfs, blocked host/Ollama/Postgres/internet/NAT, kill/re-provision, fail-closed) |
| 4096-token failure reproduction | `qwen2.5:7b-instruct` default 4096 context, run `cmxqt2qnn0018i0gs6gufwves`: **FAILED** `empty_final_answer`, empty assistant message, no tool calls |
| 16384-token resolution | `qwen2.5:7b-m1` (`num_ctx=16384`), run `cmxqt2vu0001ki0gs036v7k9e`: **SUCCEEDED**, 15 events (`tool.started` 1, `tool.completed` 1, `message.delta` 12, `run.completed` 1), `research.list_library` `SUCCEEDED`/`ALLOWED`, final answer: `The available paper in this workspace is titled "sample-paper".` |
| User B live tool run | Run `cmxqt381b001xi0gsafqn3fq9`: **SUCCEEDED**, 21 events, `research.list_library` `SUCCEEDED`/`ALLOWED`, answer reports the B library is empty |
| Cross-user/workspace isolation | `m9b3-isolation.ts`: **15/15 passed** (per-sandbox token separation, cross-token 401, cross-run 404, B cannot access A workspace/conversation/run, chunk isolation 2 vs 0) |
| SSE replay / cancellation | `m9b3-lifecycle.ts`: replay 15 events, resumed from seq 5 with 9 contiguous events and 0 duplicates; live run `cmxqt42ry002fi0gso6lofqzu` saw RUNNING, cancel HTTP 200, final **CANCELLED** |
| Crash and recovery | `m9b3-recovery.ts`: killed sandbox PID 241319 during run `cmxqt4542002si0gskmllf251`; run converged to **PAUSED** (not falsely SUCCEEDED); recovery run `cmxqt46s60031i0gscwse5q1a` **SUCCEEDED** with new PID 252987/new endpoint and conversation history retained (2 messages) |
| Approval lifecycle | Draft `DRAFT`, staged `approval_required`, owner decision HTTP 200 `APPROVED`, artifact `EXECUTED`, canonical reading report `PUBLISHED`; run cancel HTTP 200; `pass: true` |
| Persistence across restart | Restarted app and worker; authenticated API returned conversation `cmxqt2vta001fi0gszmvk3mmx` with USER + COMPLETE ASSISTANT messages and SUCCEEDED run; enabled Agent UI (manual browser screenshot) showed the same conversation, `Inspecting the library` activity, SUCCEEDED status, approval decisions and executed artifacts |
| Cleanup | Supervisor stopped both user sandboxes; `AgentSandbox` rows `STOPPED`/`pid=null`; no `rf-hermes-*` scopes, no crun containers, no Hermes/socket-bridge processes |

The 4096 v 16384 comparison used the same workspace/workspace-library prompt and tool configuration, confirming the documented serving-context requirement rather than a success-classification regression: the 4096 run is truthfully failed by `empty_final_answer`, while `num_ctx=16384` completes a real tool call and final answer.
