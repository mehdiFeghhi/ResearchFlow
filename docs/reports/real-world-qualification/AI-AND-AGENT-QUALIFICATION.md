# ResearchFlow — AI and Agent Production Qualification Report

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification — Phase G
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** for AI integration; **AGENT CONDITIONALLY QUALIFIED (host-native OCI, capable tool-calling model required; `AGENT_ENABLED=false` remains default)**. Hosted/paid providers, external embedding APIs, and live SearXNG/keyed scholarly credentials were unavailable.

---

## 1. LLM provider validation (real reachable model)

**Provider-neutral path tested:** the existing provider-connection system (`VLLM` provider kind; protocol `openai-chat`, local loopback allowed by catalog policy) plus the generic provider draft/test path. A real local **vLLM 0.32.0** server was started on loopback `127.0.0.1:18050` serving **`/home/mehd/models/Qwen3.5-4B-AWQ-4bit`** with `--served-model-name qwen3.5-4b --max-model-len 16384 --language-model-only --enable-auto-tool-choice --tool-call-parser qwen3_coder`, API-key bearer auth with a disposable staging key. (Initial multimodal/full 16k launch OOM-ed on the 6 GB RTX 4050; `--language-model-only` started in 28 s with model weights ~3.88 GiB.)

| Test | Result | Evidence |
|---|---|---|
| Workspace provider connection creation | **PASS** | HTTP 201; provider `VLLM`, executable true, base URL `http://127.0.0.1:18050/v1`, default model `qwen3.5-4b`; API key encrypted/bound server-side. |
| Model discovery / connection test | **PASS** | `POST /api/providers/:id/test` → HTTP 200; `result.ok=true`, `status=200`, models `["qwen3.5-4b"]`, `modelFound=true`; connection status became `HEALTHY`. |
| Non-streaming inference | **PASS** | Direct real vLLM request → HTTP 200, p50 ~148–154 ms for short prompt with thinking disabled via template kwarg; content `PONG`; usage prompt 18, completion 3 tokens. |
| Streaming inference | **PASS** | Real SSE stream and `[DONE]`; 16 chunks / 13 chars in ~455 ms (17 chunks / 14 chars in ~503 ms on repeat); `text/event-stream` completed cleanly. |
| Tool calling | **PASS** | Real request with `tools` + `tool_choice:auto` returned `finish_reason=tool_calls`, tool `get_time`, arguments `{"timezone":"UTC"}` (2.0–2.3 s with model reasoning). |
| Context handling | **PASS (moderate)** | Request with ~823 prompt tokens returned HTTP 200 and `finish_reason=stop`; 16,384-token served context configured. No very-long 60k-word truncation test repeated; operators must pick context compatible with Agent tool schemas. |
| Timeout handling | **PASS** | `AbortSignal.timeout(50)` against real vLLM → `TimeoutError` at ~51 ms; client aborted cleanly. |
| Authentication failure | **PASS** | Wrong bearer key direct vLLM → HTTP 401; through app provider draft test `POST /api/providers/test` returned `{ok:false,status:401}` with no secret leakage; workspace connection creation/use respects destination binding. |
| Rate limiting | **PASS (controlled provider)** | Local vLLM has no rate limit; a controlled loopback mock returning HTTP 429 was used with app provider draft test → structured `{ok:false,status:429}`; existing retry/error contracts retained. Real hosted-provider 429 not available. |
| Concurrent requests | **PASS** | 4 simultaneous real vLLM chat requests → 4/4 HTTP 200; latencies 114.5–114.9 ms (max ~115 ms). |
| Hosted paid provider | **NOT TESTED** | No hosted credentials available; generic OpenAI-compatible/Anthropic/Gemini paths remain contract-tested in repository suites; operators must live-validate chosen provider before production enablement. |

**Legacy paper-chat path observation (documented limitation):** `PUT /api/settings/llm` saved an encrypted workspace LlmConfig (source `db`, key masked). Calling `POST /api/papers/:id/chat` with the local HTTP vLLM upstream returned HTTP 500 because the legacy chat safe-fetch path enforces HTTPS/public-host policy and rejected the loopback HTTP endpoint with `SafeFetchError: disallowed-scheme`. This is a deliberate SSRF/HTTPS security boundary; local HTTP loopback providers are supported by the newer provider-connection path (used here for provider discovery and Agent), while paper-chat legacy config requires a reachable HTTPS provider. A hosted HTTPS provider was unavailable, so live paper-chat streaming success is **not claimed**; reproduction requires configuring a real HTTPS LLM provider.

---

## 2. Embedding provider validation (real BGE-M3 service)

Service: repository `services/embedding-service`, real model files `/home/mehd/models/bge-m3` (`BAAI/bge-m3`, revision `5617a9f61b028005a4858fdac845db406aefb181`, 1024 dims), CPU, API key required, loopback `18001`.

| Test | Result | Evidence |
|---|---|---|
| Startup / model identity | **PASS** | `/health` 200 ready, model `BAAI/bge-m3`, pinned revision, dimensions 1024, `api_version=m5-v1`, `auth_required=true`; ready ~6 s after cold restart. |
| Real inference / dimensions | **PASS** | 3 texts returned 3 vectors × 1024 dimensions; cosine similarity paraphrase pair **0.8043** vs unrelated pair **0.4535**; latency ~196–278 ms for 3 inputs; single query p50 **108.4 ms**. |
| Batch throughput | **PASS** | 32-text batches: 1.89 s / 2.46 s / 2.43 s → **13.0–17.0 embeddings/s** on CPU (host shared with app/worker). |
| Auth / validation failures | **PASS** | No key → 401 `unauthorized`; wrong key → 401; wrong model → 422 `model_mismatch`; empty input → 400 `invalid_request`. |
| Persistence / retrieval | **PASS** | 12-document concurrent load persisted 24 chunks/embeddings; Qdrant collection indexed 1024-dim vectors (78 points in backup fixture); hybrid retrieval check 11/11 pass; restored Qdrant restart/restore retained points and hybrid retrieval. |
| Worker integration | **PASS** | Worker processed `embedding.index` jobs; `EmbeddingGeneration` reached READY; Qdrant payload contained workspace/paper/document/chunk/embedding IDs, model revision, dimensions, fingerprint. |
| Failure recovery | **PASS** | Stopping embedding service made retrieval degrade to lexical (`embedding-failed`, HTTP 200); restarting service restored hybrid retrieval with no degradation. Worker queue drained after worker restart. |
| Hosted/external embedding API | **NOT TESTED** | No external embedding API credentials; same generic OpenAI-compatible contract would require live validation before production enablement. |

---

## 3. Agent qualification (host-native OCI runtime)

The previous milestone recorded `ACC-03`: a local **7B Ollama model** returned an empty response for the Agent's 36-tool system context, so Agent conversational deployment was not claimed. This milestone re-evaluated the Agent against the capable local tool-calling model available on this host, on an **isolated loopback staging instance** with `AGENT_ENABLED=true` (the deployed staging app and Compose profile remained `AGENT_ENABLED=false`).

### 3.1 Runtime and security posture

- **Driver:** production `oci` driver (`crun 1.31`, user namespaces, Landlock ABI7, seccomp, systemd user scopes, read-only rootfs, path-prefix egress relay), pinned image digest `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0`, rootfs `/home/mehd/.cache/m1-hermes/runtime-rootfs` with plugin **1.4.0 / 36 tools**, Hermes v1.0.0 commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`.
- **Model:** real local vLLM `qwen3.5-4b` (Qwen3.5-4B AWQ 4-bit, 16,384 context, tool parser `qwen3_coder`) through workspace provider connection; no provider hardcoding in application.
- **Isolation instance:** app on `127.0.0.1:3000`, worker with `AGENT_ENABLED=true`, separate sandbox/state/bundle roots and logs; main staging worker stopped during test and restored afterward.
- **Default safety:** `AGENT_ENABLED=false` and Compose non-Agent unchanged; main staging Agent routes returned 404 `AGENT_DISABLED`.

### 3.2 Live conversational and tool results

| Test | Result | Evidence |
|---|---|---|
| Complete conversational turn (user A, populated workspace) | **PASS** | Run `cmxtn2qqx0008i0p3du9gwqkt` **SUCCEEDED**, 26 s, 115 persisted events; steps 1; tool call `research.list_library` **SUCCEEDED / ALLOWED**; assistant message `COMPLETE` summarized the 10 active papers returned by the tool. |
| Cross-user empty workspace turn (user B) | **PASS** | Run **SUCCEEDED**, 19 s, 74 events; tool `research.list_library` `SUCCEEDED / ALLOWED`; answer: “No papers found in the library.” |
| Multi-step / multiple tool selection & result handling | **PASS** | Run **SUCCEEDED**, 7 s, 74 events, steps 2; `research.search_papers` then `research.list_library`, both `SUCCEEDED / ALLOWED`; final answer reported search returned 0 results and list returned 10 results. |
| Tool argument / execution correctness | **PASS** | `research.list_library` and `research.search_papers` called with valid arguments; results grounded in workspace (10 vs 0); `research.search_papers` with query “transformer attention” returned 0 matching workspace papers (expected, synthetic library titles did not match). |
| Invalid tool arguments / unknown tool | **PASS (gateway rejection)** | Direct Tool Gateway with valid sandbox token: unknown tool `research.shell_exec` → **404 Unknown tool**; missing `session_id` → **400 INVALID_ARGUMENT**; invalid/expired-session tool call → **404** “No active run for this session”. Existing contract tests cover schema-level argument validation. |
| Unauthorized tool requests | **PASS** | Tool Gateway unauthenticated → 401, wrong token → 401; LLM Proxy unauthenticated/wrong token → 401; unknown tool denied; Hermes plugin exposes only the 36 allowlisted ResearchFlow tools (no terminal/file/browser/code/MCP tool). |
| Session isolation / cross-user workspace isolation | **PASS** | `m9b3-isolation.ts` **15/15 PASS**: sandbox A/B endpoints accept only own token (cross-token/forged/none 401), cannot read each other's run (404), B cannot read/create A workspace agent/conversation/run (403/404), A/B token/session confusion denied; B workspace has 0 A chunks while A contains corpus. |
| Network isolation | **PASS** | Adversarial OCI isolation **51/51 PASS**: distinct mount/net/pid/user/ipc/uts namespaces; no host filesystem/shadow/runtime socket; Ollama/Postgres/internet blocked; empty default route; egress allowlist only (non-allowlisted path 403); Tool Gateway/LLM Proxy 401 unauthenticated. |
| Resource limits | **PASS WITH HOST LIMITATION** | OCI memory limit 1 GiB and PIDs 512 enforced; CPU affinity ceiling enforced; cgroup CPU quota not delegated on this host (`cpu.max` EACCES, documented host limitation); AppArmor not loaded unprivileged (Landlock ABI7 enforced). |
| Graceful termination / cleanup | **PASS** | Adversarial kill/re-provision check passed (health down after kill, re-provision new PID healthy); supervisor stop for both test users moved `AgentSandbox` rows to `STOPPED`/`pid=null`; `crun list` empty; no Hermes/socket-bridge processes or user scopes remained. |
| Timeout behavior | **PASS WITH LIMITATION** | Provider abort timeout verified at 50 ms (`TimeoutError`); OCI sandbox stop grace/recovery and fail-closed missing rootfs verified (51/51). A full Agent run exceeding `AGENT_RUN_TIMEOUT_MS=300000` was not deliberately run to timeout (would take 5 min); model/tool timeout handling is covered by runtime/timeouts and provider checks. |

### 3.3 Agent qualification decision

- **Conversational/tool-calling capability:** **QUALIFIED with a capable tool-calling model** in the isolated host-native OCI staging profile; previous local-7B `ACC-03` failure is superseded **for capable models** (the 7B context/capability issue remains a model-selection warning; provider connection context/quality must be verified by the operator).
- **Production enablement:** **NOT authorized by this milestone**. Keep `AGENT_ENABLED=false` default and Compose non-Agent. Operators who choose to enable Agent must satisfy OCI prerequisites, pin the image/rootfs/plugin, configure an explicit `AGENT_INTERNAL_SECRET`, use a verified tool-calling model with adequate context, and accept host limitations (cgroup quota/AppArmor on this host, model latency/quality, single-host OCI). Hosted paid providers were not validated; the 4B local model is verbose and took 26 s for the first full turn (multi-step 7 s warm) — larger/hosted tool-capable models may offer better quality/latency but require their own qualification.

---

## 4. External provider and optional service notes

- Public scholarly providers: live search returned 12 normalized results in 3.8 s with no provider errors (OpenAlex/Crossref); health OpenAlex ok ~1.6 s, arXiv ok ~1.3 s, Crossref intermittently timed out once (16.9 s `NETWORK`); Semantic Scholar disabled by default (400 `DISABLED`). No keyed scholarly provider credentials were available.
- Optional external-search Node service: `/healthz` 200, `/readyz` 503 degraded without SearXNG, unauth `/v1/search` 401, authenticated provider-unavailable 502, graceful SIGTERM shutdown; live SearXNG container/SearXNG profile not run locally (no container runtime).
- SMTP: real local TLS SMTP STARTTLS/AUTH delivery verified; external relay/Resend credentials unavailable.
- Live AI provider validation used local vLLM; paid hosted LLM/embedding credentials unavailable.

---

## 5. Limitations and required actions

1. `AGENT_ENABLED=false` remains the default; no production/public Agent enablement is authorized here.
2. Agent qualification used a local 4B AWQ model via vLLM at 16k context; hosted or larger tool-calling providers require their own live qualification (tool schema/context quality, timeout, rate limits, auth failure). Model quality/latency varies.
3. Legacy paper-chat workspace config requires an HTTPS LLM endpoint; local loopback HTTP is rejected by safe-fetch policy. Hosted HTTPS provider streaming for paper chat not live-validated.
4. External embedding API, external SMTP/Resend, live SearXNG, keyed scholarly providers, and paid hosted LLM credentials were unavailable; validate before enabling in production.
5. Host OCI limitations on this validation host: cgroup CPU quota not delegated (affinity enforced) and AppArmor not loaded (Landlock enforced). Operators must verify host posture.
6. No public Agent exposure was created.

---

## 6. Conclusion

Real local LLM inference (vLLM/Qwen3.5-4B), real BGE-M3 embedding inference, provider discovery/auth/rate-limit/timeout/tool/concurrency handling, and host-native OCI Agent conversational turns—including multi-step tool calls, cross-user isolation, network/resource boundaries, and cleanup—were successfully validated with isolated synthetic data. This substantially reduces the prior Agent conversational limitation, while keeping Agent disabled by default and documenting provider/host/credential conditions.
