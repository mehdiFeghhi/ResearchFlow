# ResearchFlow v0.1.0 — Agent and Integration Governance

**Date:** 2026-12-19
**Milestone:** Release Governance & Controlled Launch Preparation
**Verified main baseline:** `bf882f92a7a3f74af0d99d9f588cdf43f3b95227`
**Conditions addressed:** REL-04 (optional/hosted integrations) and REL-05 (Agent governance)
**Release profile:** Profile A — self-hosted, single-node, **non-Agent** (`AGENT_ENABLED=false`)
**Document status:** **GOVERNANCE DECISION RECORD — HUMAN APPROVAL PENDING; NO AGENT OR HOSTED INTEGRATION ENABLED**

> **Boundary:** no Agent was enabled, no hosted/paid provider credentials were created or used, no optional profile was turned on, no external infrastructure was changed. This document audits repository defaults and prior dated validation evidence against current code/docs. It does not repeat expensive Agent/provider tests because no application code changed since the previous qualification.

---

## 1. Status legend

- **VERIFIED** — confirmed from current code/config/docs or dated executed evidence.
- **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** — adapter/service exists and is contract-tested, but live external credential/service validation is absent.
- **PENDING HUMAN APPROVAL** — requires named human authorization; not approved here.
- **NOT VERIFIED** — no live evidence.
- **DEFERRED TO FUTURE RELEASE** — planned separate qualification.

---

## 2. Release-profile default decisions (VERIFIED)

| Capability | Default / current release setting | Verification evidence | v0.1.0 decision |
|---|---|---|---|
| Agent runtime (`AGENT_ENABLED`) | `false` in env templates and code default; Compose sets `AGENT_ENABLED: ${AGENT_ENABLED:-false}` on app and worker; Compose is explicitly non-Agent | `.env.example` line ~304 `AGENT_ENABLED="false"`; `deploy/env/production.env.example` `AGENT_ENABLED=false`; `apps/web/lib/agent/config.ts` `boolFromEnv(env,"AGENT_ENABLED",false)`; `docker-compose.prod.yml` app/worker default false; isolated rehearsal verified `404 AGENT_DISABLED` on conversation creation | **VERIFIED — keep disabled** |
| Optional embedding profile | `EMBEDDING_SERVICE_URL=` blank in production template; Compose `embedding` profile opt-in; Qdrant started by Compose core but optional to app behavior (lexical fallback works) | `deploy/env/production.env.example` blank URL/key; `docker-compose.prod.yml` `profiles: ["embedding"]`; rehearsal without embedding config works; optional embedding outage degrades to lexical | **VERIFIED — optional, off by default** |
| External web search / SearXNG profile | `EXTERNAL_SEARCH_ENABLED=false` default; Compose services under `profiles: ["external-search"]`; internal token required; SearXNG secret required | `.env.example` `EXTERNAL_SEARCH_ENABLED="false"`; Compose `app` default false; `apps/web/lib/external-research/config.ts` default false; profile services not in default stack | **VERIFIED — optional, off by default** |
| Hosted/paid LLM providers | No centralized provider credentials ship; providers configured only by workspace/user via Settings with encrypted destination-bound keys; no provider preset enabled with keys | `.env.example` no provider keys; provider registry docs; `docs/integrations/V0.1.0-PROVIDER-VALIDATION.md` | **IMPLEMENTED — NOT LIVE-VALIDATED; disabled/unconfigured for release** |
| Website browser renderer | `WEBSITE_BROWSER_RENDERING=off` default; `auto`/`require` launches Chromium with `--no-sandbox` | `apps/web/lib/env.ts` enum default `"off"`; `apps/web/lib/websites/extract.ts` default `"off"`; `browser-render.ts` includes `--no-sandbox`; docs warn | **VERIFIED — keep off in v0.1.0** |
| Semantic Scholar | disabled by default; requires operator env enable + workspace license acknowledgement + key; persistent cache opt-in | `.env.example` `GALAXY_SEMANTIC_SCHOLAR_ENABLED="false"`, `..._LICENSE_ACKNOWLEDGED="false"`, `..._ALLOW_PERSISTENT_CACHE="false"`; `apps/web/lib/galaxy/config.ts` default false; provider validation report | **VERIFIED — keep disabled** |
| Docling structured extraction | optional operator-provided sidecar; URL/key blank by default; FAST_TEXT works out of the box; OCR/VLM unsupported | `.env.example` blank `DOCLING_SERVICE_URL`/`DOCLING_API_KEY`; `PRODUCTION-DEPLOYMENT.md` §6; provider docs | **VERIFIED — optional, not bundled** |
| Email delivery | `EMAIL_PROVIDER` unset defaults to auto-detect (`resend`/`smtp` only if configured); `file` outbox only non-production (and explicit provider `file` is for dev/capture); production requires SMTP TLS/STARTTLS or Resend | `apps/web/lib/email.ts` provider selection lines; `SMTP_ALLOW_INSECURE` rejected in production in `apps/web/lib/env.ts`; local TLS SMTP verified in rehearsal | **IMPLEMENTED — production relay external; PENDING OPERATOR VALIDATION** |
| Public scholarly APIs | OpenAlex/Crossref/arXiv adapters available with outbound HTTPS; no centralized keys; Crossref intermittent timeout observed | Live search evidence in prior qualification; provider validation doc | **VERIFIED (public live) — subject to external availability; keep available optional** |
| Agent Tool Gateway / LLM Proxy / OCI sandbox | Implemented for host-native OCI Agent profile; not exposed/enabled in v0.1.0 release profile; Agent routes 404 when disabled | `SECURITY_POSTURE.md`; prior OCI isolation/gateway evidence; Compose non-Agent; rehearsal `AGENT_DISABLED` | **VERIFIED — excluded from v0.1.0 default; DEFERRED to separate qualification** |

---

## 3. Integration-by-integration audit

### 3.1 LLM provider connections (workspace/user-owned)

- **Configuration requirements (VERIFIED):** provider connection is created through workspace Settings/API with provider kind, base URL, default model, auth method and API key (when required). No provider credentials are required for core Profile A; no centralized ResearchFlow keys ship. Legacy paper-chat `/api/settings/llm` requires an HTTPS upstream because safe-fetch rejects loopback HTTP (documented limitation); the newer workspace provider-connection path supports local loopback providers such as Ollama/vLLM.
- **Authentication boundaries (VERIFIED):** provider draft test (`/api/providers/test`) requires a non-disabled user with verified email and active OWNER/ADMIN workspace membership before loopback model discovery (PR #30 fix). Workspace-scoped provider connections enforce workspace auth; Agent LLM Proxy rejects provider/base_url/key overrides and revalidates run/workspace/membership; legacy settings routes remain same-user session-default compatibility (ACC-02.5).
- **Secret handling (VERIFIED):** provider keys encrypted with AES-256-GCM + HKDF, bound to saved base URL destination (AAD); KEK `LLM_KEY_ENCRYPTION_SECRET` required and backed up out-of-band; rotation via versioned keyring (`LLM_KEY_ENCRYPTION_VERSION`/historical secrets); keys masked/never returned to browser or logs; destination change requires re-entering key; fail-closed on missing/short KEK.
- **Network exposure (VERIFIED):** outbound requests through safe-fetch (private/metadata address blocking, DNS/IP pinning, redirect handling, response size/time limits); provider endpoints are external HTTPS or explicitly permitted local providers; no inbound listener.
- **Resource requirements:** local LLM/vLLM/Ollama inference requires significant GPU/RAM outside the core stack (prior local vLLM Qwen3.5-4B AWQ required ~6 GB GPU with language-only mode); hosted APIs use network/credits. Not required by core Profile A.
- **Failure isolation (VERIFIED/dated):** provider auth failure/429/timeout produce structured errors without secret leakage; failure does not block core Library/PDF/Journey/Galaxy; provider-specific errors logged with redaction.
- **Validation status:** local vLLM and Ollama provider connection/discovery/draft tests verified; real local vLLM streaming/tool/timeout/auth/concurrency validated in dated qualification; **hosted/paid APIs (OpenAI, Anthropic native, Gemini native, DeepSeek, OpenRouter, OpenCode, other OpenAI-compatible) are contract-tested but NOT LIVE-VALIDATED** — **IMPLEMENTED — NOT EXTERNALLY PROVISIONED**.
- **Docs accuracy (VERIFIED):** docs distinguish validated local models from unvalidated hosted APIs; provider-neutral hints/defaults corrected in prior PRs; legacy paper-chat HTTPS-provider limitation documented.
- **v0.1.0 disposition:** no hosted provider is configured/enabled by default; operators may configure local or hosted connections after per-deployment validation; **hosted/paid enablement requires operator validation + human acceptance (REL-04)**. Core release guarantee does not include hosted providers.

### 3.2 Embedding service and dense retrieval

- **Configuration requirements (VERIFIED):** optional Compose `embedding` profile; requires model files (BGE-M3 ~2.3 GB) and non-placeholder `EMBEDDING_SERVICE_API_KEY`; production startup rejects configured URL with missing/placeholder key; blank URL = lexical-only. Qdrant starts in core Compose but retrieval degrades to lexical if Qdrant/embedding unavailable; Qdrant is a derived index.
- **Authentication boundaries (VERIFIED):** embedding service requires bearer API key (default `EMBEDDING_SERVICE_REQUIRE_AUTH=true`; rehearsal unauth 401); app-to-service private network trusted hosts configured in Compose; Qdrant API key required (unauth 401); external embedding API path uses safe-fetch.
- **Secret handling (VERIFIED):** API keys environment-only; no secrets logged; Qdrant API key required in Compose; embedding service key not exposed to browser.
- **Network exposure (VERIFIED):** embedding service has no published host port in Compose; Qdrant no host port; services communicate on internal Compose networks; health endpoint used locally; service verifies model identity/dimensions at startup (no silent model substitution).
- **Resource requirements:** CPU inference measured ~5.3 CPU cores and ~2.3 GB RSS during 12-user load (primary bottleneck); model files ~2.3 GB disk; GPU optional; embedding Compose service lacks explicit memory/PID ceilings (REV-8/REL-08 gap).
- **Failure isolation (VERIFIED):** stop embedding/Qdrant → retrieval returns HTTP 200 `mode=lexical` with explicit `degraded` reasons (`embedding-failed`/`dense-unavailable`); restart recovers `mode=hybrid`; core upload/lexical retrieval works without embedding.
- **Validation status:** local real BGE-M3 service (1024-d, L2, `m5-v1`, auth, dimensions, batch throughput, hybrid indexing/retrieval/restore) **VERIFIED (dated)**; external/hosted embedding API **NOT LIVE-VALIDATED** (contract only).
- **Docs accuracy (VERIFIED):** production template blank embedding URL; docs state lexical fallback and model pin.
- **v0.1.0 disposition:** optional, default off; hosted external embedding requires live validation + acceptance (REL-04); keep default lexical-only or local verified BGE-M3 profile.

### 3.3 Email delivery (SMTP / Resend / local file capture)

- **Configuration requirements (VERIFIED):** configure `EMAIL_PROVIDER=smtp` with `SMTP_HOST` and TLS/STARTTLS (default port 587 with `SMTP_SECURE=false` or 465 with secure), or `EMAIL_PROVIDER=resend` with `RESEND_API_KEY` (+ `RESEND_WEBHOOK_SECRET` for Svix webhook verify), plus `EMAIL_FROM`. `file` outbox is local capture only (non-production; production `SMTP_ALLOW_INSECURE=true` rejected). Without email configured, signup verification/password reset/invitations cannot actually deliver mail; admin status reports email provider unconfigured.
- **Authentication boundaries (VERIFIED/dated):** verification/reset tokens are hashed, single-use, expiry-bound; Resend webhook HMAC verified; delivery records contain no bodies/tokens; local TLS SMTP STARTTLS + AUTH rehearsal passed verification and password-reset flows.
- **Secret handling (VERIFIED):** SMTP password/Resend key/webhook secret environment-only; not logged/client-exposed; outbox captures message HTML/text in dev only.
- **Network exposure (VERIFIED):** outbound SMTP 465/587 or HTTPS 443 to provider; no inbound service; no SMTP server in Compose.
- **Failure isolation:** send failures recorded as `EmailDelivery` FAILED with retryable codes (2 attempts); auth flows return generic responses; core app remains usable. Not all email-dependent flows work without delivery.
- **Validation status:** local TLS STARTTLS SMTP verified (dated rehearsal); external SMTP relay and Resend live delivery **NOT VERIFIED** (no credentials); adapters/Svix tests exist.
- **Docs accuracy (VERIFIED):** production template includes explicit email variables (PR #56); docs state file outbox non-production and production email configuration required.
- **v0.1.0 disposition:** **IMPLEMENTED — NOT EXTERNALLY PROVISIONED**; public deployment requires operator-configured, tested production email (REL-04/REL-01 checklist). Human acceptance required for external provider terms/credentials.

### 3.4 External web search / SearXNG profile

- **Configuration requirements (VERIFIED):** enable optional Compose profile `external-search`; requires `EXTERNAL_SEARCH_INTERNAL_TOKEN` (≥32 chars), `SEARXNG_SECRET` (non-placeholder), `EXTERNAL_SEARCH_ENABLED=true` in app environment and correct base URL/trusted host; workspace consent still required for Agent external research; core Profile A works with profile off.
- **Authentication boundaries (VERIFIED/dated):** external-search service bearer token constant-time compare; fails closed if token missing/short; SearXNG internal-only on `search_api`/`search_egress` networks, no published ports, only external-search can reach SearXNG; app passes no DB/S3/Qdrant/Hermes/LLM secrets to external-search. Service tested: unauth `/v1/search` 401, provider-unavailable 502, `/readyz` 503 degraded; live SearXNG not run locally (no Docker runtime) — Compose profile config/static and CI may vary; mark live SearXNG **NOT VERIFIED**.
- **Secret handling:** SearXNG/internal tokens env-only; entrypoint fails closed on missing/weak `SEARXNG_SECRET`; no secret logging.
- **Network exposure:** no public ports; internal network + isolated egress network; SearXNG read-only rootfs, UID 977, cap_drop ALL; external-search read-only rootfs, tmpfs `/tmp`, cap_drop ALL, mem/cpus/pids limits.
- **Resource requirements:** SearXNG/external-search each limited 512 MB/1 CPU/256 PIDs in Compose; outbound 80/443.
- **Failure isolation:** profile optional; app core and scholarly providers work without it; failures no retries on SearXNG (documented gap), provider-unavailable returns structured error; workspace consent required for Agent use.
- **Docs accuracy (VERIFIED):** README/deployment/provider docs state opt-in, default false, no live SearXNG validation; provider validation report notes local Node service health/degraded/auth smoke.
- **v0.1.0 disposition:** **IMPLEMENTED — OFF BY DEFAULT; live SearXNG NOT VERIFIED**; keep disabled or validate live deployment with real token before enabling (REL-04).

### 3.5 Galaxy scholarly providers (OpenAlex, Crossref, arXiv, Semantic Scholar, keyed providers)

- **Configuration requirements (VERIFIED):** public OpenAlex/Crossref/arXiv work without API keys via outbound HTTPS (polite mailto optional); Semantic Scholar disabled by default and requires operator env flag + license acknowledgement + key; keyed OpenAlex/Semantic Scholar credentials not configured; no centralized ResearchFlow credentials ship.
- **Authentication boundaries (VERIFIED):** provider keys for scholarly APIs stay server-side environment/encrypted settings; workspace cannot re-enable a provider disabled by operator env (PR #30 master-disable fix); Semantic Scholar license acknowledgement/persistent cache controlled by operator + workspace OWNER/ADMIN.
- **Secret handling (VERIFIED):** keys never returned to browser/client/logs; OpenAlex key query-param exposure residual low-severity documented; no provider response bodies leaked in errors.
- **Network exposure (VERIFIED):** outbound HTTPS via safe-fetch SSRF protections; no inbound port; provider calls are isolated per provider; timeouts/retries bounded; response size limited.
- **Resource requirements:** low CPU/memory; outbound bandwidth/rate limits governed by provider; no bundled credentials.
- **Failure isolation (VERIFIED/dated):** per-provider `allSettled`, `providerErrors` surfaced without blocking other providers; live OpenAlex/arXiv worked, Crossref had one intermittent ~16.9 s network timeout; failures do not block core Library/Journey/search internal.
- **Docs accuracy (VERIFIED):** provider validation doc and release notes accurately distinguish live public APIs vs disabled Semantic Scholar/keyed/hosted providers; licensing guidance exists (`docs/architecture/GALAXY-PROVIDER-LICENSING.md`).
- **v0.1.0 disposition:** public providers optional and validated live subject to external availability; keep Semantic Scholar/keyed providers disabled unless operator reviews license and live-validates credentials (REL-04).

### 3.6 Docling structured extraction sidecar

- **Configuration requirements (VERIFIED):** optional operator-provided sidecar; `DOCLING_SERVICE_URL`/`DOCLING_API_KEY` blank by default; `DOCLING_ALLOW_PRIVATE_NETWORK=false`, trusted hosts empty; FAST_TEXT is default/works; STRUCTURED requires sidecar; OCR/VLM unsupported.
- **Authentication boundaries / secret handling:** optional API key env; safe-fetch client prevents private-network access unless explicitly trusted; sidecar not bundled/shipped; runs outside core Compose; no provider secret exposure to client.
- **Network exposure:** optional operator sidecar; outbound from app via safe-fetch; no inbound public exposure from ResearchFlow; operator must isolate sidecar and restrict network.
- **Resource requirements:** external sidecar CPU/GPU/RAM chosen by operator (not included).
- **Failure isolation:** optional; extraction fails/falls back per configured strategy? At minimum core FAST_TEXT works without sidecar; structured extraction unavailable is explicit. State: optional path not live-executed in current evidence; client tests/mocks exist.
- **Docs accuracy (VERIFIED):** docs state optional/not bundled, OCR/VLM unsupported; env template blank.
- **Validation status:** **IMPLEMENTED — NOT LIVE-VERIFIED; NOT BUNDLED**; live sidecar validation required before enabling (REL-04). Keep optional/disabled.

### 3.7 Website browser renderer

- **Configuration requirements (VERIFIED):** `WEBSITE_BROWSER_RENDERING=off` default (`auto`/`require` opt-in); optional executable path/timeout; browser Chromium launched with `--no-sandbox` (documented risk).
- **Authentication boundaries:** Website research routes require workspace auth; session cookies are origin-bound/encrypted per security posture; renderer itself has no network listener; optional Chromium process is local to app/worker host.
- **Secret handling:** website session headers bound/encrypted; no provider secrets passed to renderer; do not enable on shared host without isolation.
- **Network exposure:** outbound rendering to arbitrary websites (SSRF/safe-fetch controls at app layer for fetch; browser renderer must be host-isolated); no inbound port.
- **Resource requirements:** extra Chromium process CPU/RAM; not included in default resource estimates.
- **Failure isolation:** off by default; if enabled, browser crash/timeout affects website extraction path only; respects timeout `WEBSITE_BROWSER_TIMEOUT_MS`; core app remains.
- **Docs accuracy (VERIFIED):** security review/posture and deployment docs accurately flag `--no-sandbox` and default-off; ACC-02.2 pending human acceptance.
- **v0.1.0 disposition:** keep `off`; **PENDING HUMAN APPROVAL for any future enablement with host/container isolation**; not part of release guarantee.

### 3.8 Agent runtime and Hermes (REL-05)

- **Configuration requirements (VERIFIED):** `AGENT_ENABLED=false` default; Compose app/worker explicitly non-Agent and cannot run Agent sandboxer (requires host-native systemd/crun/user namespaces; process driver refused in production; default sandbox driver `oci`). Enabling requires explicit `AGENT_INTERNAL_SECRET`, host prerequisites (`crun`, user namespaces, Landlock, seccomp, cgroup/systemd user scopes, rootfs, seccomp profile, pinned Agent image digest `sha256:fe013fdb...` / `researchflow/hermes-agent:1.0.0-rf.4`, plugin 1.4.0/36 tools), config/state/bundle paths, egress allowlist, and a validated capable tool-calling model/provider with adequate context.
- **Authentication boundaries (VERIFIED):** Agent routes return 404 `AGENT_DISABLED` when disabled (production rehearsal verified); sandbox token HMAC-SHA256 constant-time; Tool Gateway authenticates sandbox/run/user/membership and enforces tool schema/allowlist/policy/role/budgets/approval/idempotency/audit; LLM Proxy server-side key isolation, no overrides, safe-fetch; approval exact-payload hash-bound/atomic/TTL; OCI fail-closed on missing runtime/rootfs/seccomp/digest/egress; host-native OCI only.
- **Secret handling (VERIFIED):** sandbox env excludes DB/session/API secrets; Provider keys decrypted only server-side; Agent internal secret env; logs redacted; no secrets in sandbox; plugin exposes only 36 allowlisted ResearchFlow tools (no shell/file/browser/code/MCP).
- **Network exposure (VERIFIED):** host-native OCI sandbox with distinct namespaces, read-only root, no host FS/socket, network isolation, egress path-prefix allowlist relay, loopback proxy origin enforced; not exposed in Compose; not enabled in v0.1.0.
- **Resource requirements:** OCI memory 1 GiB, 512 PIDs, CPU affinity 1 core (CPU quota not delegated on validation host; AppArmor not loaded—Landlock ABI7 enforced); Agent model latency/GPU requirements external (local Qwen3.5-4B 16k context first turn ~26 s/multi-step ~7 s warm in prior dated evidence); host/systemd prerequisites.
- **Failure isolation:** disabled default; Agent run errors fail truthfully (final-answer invariant; approval/recovery/cancel fixes in prior PR #32); Compose stays non-Agent; process driver unavailable in production; enabling failure cannot fall back to unsafe process driver.
- **Validation evidence (dated):** host-native OCI live turns with local vLLM Qwen3.5-4B (single tool, empty workspace, multi-step 2-tool), 15/15 cross-user isolation, 7/7 gateway/proxy auth, 51/51 adversarial OCI isolation/cleanup; earlier 7B context issue documented. **NOT production-authorised; hosted/larger models unvalidated; host limits documented.**
- **Docs accuracy (VERIFIED):** current docs consistently mark Agent conditionally qualified host-native OCI only, `AGENT_ENABLED=false`, Compose non-Agent; release notes list conditional; no doc claims production enablement authorized.
- **v0.1.0 disposition:** **EXCLUDED FROM RELEASE PROFILE / KEEP DISABLED**; production enablement requires separate future qualification plan and explicit human authorization (REL-05/REL-10).

### 3.9 Optional integration summary matrix

| Integration | Default | Network/exposure | Auth/secret handling | Validation | v0.1.0 status |
|---|---|---|---|---|---|
| Local LLM (Ollama/vLLM) provider connection | Not configured | Outbound user-configured endpoint | Encrypted destination-bound workspace key | Local live validated (dated) | Optional, operator-configured |
| Hosted/paid LLM APIs | Not configured; no bundled keys | Outbound HTTPS | Encrypted server-side key | Contract tests only | **IMPLEMENTED — NOT LIVE-VALIDATED**; keep disabled/validate before enable |
| Embedding service + Qdrant | URL blank; profile opt-in; Qdrant derived | Internal/loopback; no host ports | API key/Qdrant key required | Real BGE-M3 + Qdrant validated (dated) | Optional; keep default off or verified local service |
| External embedding API | Not configured | Outbound HTTPS | Key server-side | Contract only | **NOT LIVE-VALIDATED**; keep disabled |
| SMTP email | Provider none unless configured | Outbound 465/587 | TLS + env creds | Local TLS SMTP validated (dated) | **IMPLEMENTED — EXTERNAL RELAY NOT PROVISIONED** |
| Resend email | No key | Outbound HTTPS | API key + Svix webhook HMAC | Mock/contract only | **NOT LIVE-VALIDATED**; keep disabled |
| External search / SearXNG | Profile off; flag false | Internal networks; no public port | ≥32-char token + SearXNG secret; fail closed | Node service auth/degraded smoke; live SearXNG not run | Optional; off by default; validate before enable |
| OpenAlex/Crossref/arXiv | Available optional | Outbound HTTPS | No bundled keys; safe-fetch | Live dated validation; Crossref intermittent timeout | Optional public; subject to provider availability |
| Semantic Scholar | Disabled default | Outbound HTTPS if enabled | Key + license acknowledgement required | Unit/contract only | Keep disabled unless licensed/validated |
| Docling sidecar | URL blank; not bundled | Operator sidecar; safe-fetch | Optional API key env | Contract/mock only | Optional; not live-verified; keep off |
| Website Chromium renderer | `off` | Outbound web; local Chromium | No secret in renderer; session headers bound | Prior manual/browser tests with renderer? Not required for default | Keep off; unsandboxed risk requires acceptance/isolation |
| Agent/Hermes | `AGENT_ENABLED=false`; Compose non-Agent | Host-native OCI only; not public | Sandbox token HMAC; server-side proxy keys; OCI isolation | Dated host-native OCI live/isolation evidence | **EXCLUDED / KEEP DISABLED**; separate future qualification |

---

## 4. Failure-isolation and operator-containment summary

- Core Profile A (Workstations, Library, PDF upload/extraction/reader, Journey, internal Galaxy, lexical retrieval, tasks) works with all optional integrations disabled. Optional dependency outage must not fail `/api/health` (only env+DB required); Qdrant/embedding failures degrade hybrid retrieval to lexical with explicit reasons; provider errors are isolated per provider; email failures are recorded without token/body leakage; Agent routes return 404 when disabled; renderer/Docling/SearXNG are opt-in profiles/features.
- Operator duties: keep optional services unpublished; use TLS/auth/keys; restrict outbound egress where feasible; validate credentials and provider terms; keep `AGENT_ENABLED=false`; keep renderer off; configure email for verification/reset/invitations; monitor optional services if enabled; never commit secrets; rotate credentials/KEK per `PRODUCTION-DEPLOYMENT.md` §3.1 and `SECURITY_POSTURE.md`.

---

## 5. REL-04 / REL-05 human governance decisions (PENDING)

| Decision | Recommended option | Human decision / signature | Date (UTC) |
|---|---|---|---|
| REL-04: release with **no hosted/paid integrations enabled** (default) | Approve default-off release scope; per-integration live validation required before any future enablement | `[ ]` Approved `[ ]` Rejected | |
| REL-04: external SMTP/Resend for public deployment | Require operator-configured, tested production email before public exposure; accept provider terms | `[ ]` Accepted condition `[ ]` Rejected | |
| REL-04: embedding/Qdrant optional profile | Allow default lexical-only or verified local BGE-M3; no hosted embedding API claims | `[ ]` Approved `[ ]` Rejected | |
| REL-04: external-search/SearXNG | Keep profile off unless live-validated with real token/secret and operator approval | `[ ]` Approved `[ ]` Rejected | |
| REL-04: Docling/website renderer/Semantic Scholar/keyed scholarly | Keep off/disabled in v0.1.0; future validation/licensing required | `[ ]` Approved `[ ]` Rejected | |
| REL-05: Agent for v0.1.0 public release | **Keep disabled (`AGENT_ENABLED=false`) and Compose non-Agent; exclude from release profile**; separate future qualification and authorization | `[ ]` Approved keep disabled `[ ]` Rejected / request future plan | |
| REL-05: Agent production enablement | **NOT AUTHORIZED** by this milestone; require future qualification plan exit criteria and separate human authorization | `[ ]` Acknowledged | |

**Release manager / security reviewer / engineering reviewer signatures:** see [`RELEASE-AUTHORIZATION-CHECKLIST.md`](./RELEASE-AUTHORIZATION-CHECKLIST.md).

---

## 6. Future Agent enablement qualification plan (DEFERRED — separate release/authorization)

**Goal:** qualify a host-native OCI Agent profile with a specific, pinned model/provider and host before any real-user enablement. This plan is not executed in v0.1.0 and does not imply approval.

### 6.1 Scope and prerequisites (entry gates)

1. **Separate human authorization and scope:** named owner, target deployment topology (host-native systemd only; Compose remains non-Agent), user/data scope, retention policy, acceptable-use and model provider terms/license review.
2. **Host posture validation (evidence required):** supported Linux host with `crun` at pinned version, user namespaces, Landlock ABI enforcement, seccomp profile, cgroup v2/systemd user scopes including delegated CPU quota where required, AppArmor/LSM policy, NTP, host patching, disk/memory headroom; record host facts. Validation host limitations (CPU quota not delegated, AppArmor not loaded) must be resolved or explicitly risk-accepted by human.
3. **Artifact pinning:** `services/hermes/runtime-manifest.json`, `runtime-image.lock.json`, `researchflow/hermes-agent:1.0.0-rf.4` digest `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0` (or newer rebuilt image with reproducible-build verification), plugin 1.4.0/36 tools alignment, seccomp/rootfs manifest, `AGENT_INTERNAL_SECRET` high-entropy secret, egress allowlist relay config; verify `services/hermes/verify-runtime.py` and image/plugin/manifest tests.
4. **Model/provider qualification:** chosen tool-calling model must pass tool-call schema adherence, multi-step tools, context length (≥ needed for 36-tool schema + task), streaming/non-streaming, timeout/cancel, auth failure, 429/rate-limit/backoff, concurrent runs, no-empty-answer invariant, latency/quality acceptance; validate each provider/base URL/destination binding and key encryption/rotation; no provider hardcoding or shared keys.
5. **Security qualification tests (fresh evidence on the target host/artifacts):** adversarial OCI isolation suite (namespaces, host FS/socket/process isolation, network egress allowlist, read-only root, seccomp/Landlock, resource limits, kill/re-provision/cleanup, no orphan processes/scopes); cross-user isolation; Tool Gateway/LLM Proxy auth/token forgery/cross-run/cross-workspace rejection; approval exact-payload/atomic/TTL/bypass; prompt-injection/tool-output boundary; secret non-leakage; rate/budget/concurrency limits; audit/event completeness; crash/recovery/upgrade/rollback.
6. **Functional and UX validation:** live conversational turns with populated/empty workspaces, single/multi-tool, UI/SSE/replay/cancel/approval flows, error states, RTL/LTR and accessibility scope for Agent surfaces; browser E2E for Agent flows on the target build.
7. **Operations and resource validation:** monitoring of `researchflow_agent_runs{status}`, sandbox lifecycle, worker/Agent queue, disk/CPU/memory/GPU usage, error alerts, log redaction, backup/restore with Hermes homes (populated tree, not only empty root), upgrade/rollback procedure, incident/disable kill switch (`AGENT_ENABLED=false` and sandbox cleanup), capacity/soak test at target concurrency.
8. **Documentation updates:** Agent-specific deployment/runbook, host prerequisites, model/provider compatibility matrix, security posture updates, known limitations, operator duties; no stale claims.
9. **Release process:** separate focused changes with regression tests; all 9 required checks green; new security risk acceptance/approval record signed by owner/security/release manager; separate explicit authorization to enable; staged rollout/observation plan and rollback criteria.

### 6.2 Exit criteria (all required, no waiver without recorded human acceptance)

- All entry prerequisites evidenced on the target host and pinned artifacts.
- Security/isolation/authorization tests pass with zero unresolved critical/high findings; any residual risk explicitly accepted by authorized humans.
- Functional/tool/model/provider/browser/accessibility scope passes on the release build.
- Monitoring/alerting/backup/restore/incident kill-switch validated.
- Documentation accurate; operator training/runbook recorded; separate human authorization signed.

**Current status:** **DEFERRED TO FUTURE RELEASE / NOT AUTHORIZED**; no Agent capability is enabled in v0.1.0 release profile.
