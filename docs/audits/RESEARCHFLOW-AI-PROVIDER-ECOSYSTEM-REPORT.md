# ResearchFlow — AI Provider Ecosystem, Prompt Caching and Cost Optimization

**Date:** 2026-12-15
**Branch:** `feat/platform-product-milestone`
**Implementation commit:** `b049c450e5439205b6ab3eda92a510956ee4b977`
**Status:** provider ecosystem, gateway routing, caching controls, usage metadata and cost accounting implemented and unit/mock-tested; live paid provider validation was not performed.

## 1. Executive summary

ResearchFlow gained a canonical provider-connection layer for personal and Workspace-shared AI providers, a policy-controlled Agent LLM proxy with provider-specific request shaping, streaming/non-streaming usage capture, cache-aware cost accounting, a personal/Workspace usage dashboard and an admin AI-operations view. OpenCode Console/Zen and OpenCode Go differences, OpenRouter sticky-session/caching, and direct OpenAI/DeepSeek/custom/local endpoints were explicitly evaluated. Anthropic direct and Gemini native protocol adapters are cataloged with restrictions but deliberately marked unavailable instead of shipping unverified protocol translations.

## 2. Initial architecture findings

- `LlmConfig` stored one encrypted Workspace key + baseUrl + model; it was used by all LLM callers and by the Agent proxy. `resolveLlmConfig` decrypted server-side and fell back to env.
- `llm-key-store.ts` already provided AES-256-GCM envelope encryption, destination binding, key rotation and fail-closed behavior.
- Agent `llm-proxy.ts` only supported OpenAI-compatible `/chat/completions`, forced workspace model, rejected provider overrides, captured usage only on non-streaming responses, had no cache fields/session headers, no retry/fallback policy, and no cost accounting.
- Hermes was integrated through the internal proxy with sandbox tokens; workspace keys never entered the sandbox.
- No OpenRouter/OpenCode/Anthropic/Gemini/DeepSeek-specific code, no pricing table and no usage dashboard existed.

## 3. Provider compatibility and authentication evaluation

Official OpenCode Console/Go documentation (fetched 2026-12-15) and OpenRouter public documentation were inspected. Key findings:

| Provider / plan | Auth supported here | Protocol | Subscription / eligibility | Caching & session | Status |
|---|---|---|---|---|---|
| OpenCode Console (Zen) | Console API key (pay-as-you-go) | OpenAI Chat Completions at `/inference/openai/v1` | Free chat models restricted to OpenCode client; paid/Go works from external client | `x-opencode-session`; model list at `/inference/v1/models` | Supported |
| OpenCode Go | Console API key tied to active Go/Go Plus/Go Teams subscription | OpenAI Chat Completions at `/inference/go/openai/v1` | Designed for coding-agent traffic; stable session header + identifying User-Agent; Go limits/meters | `x-opencode-session`; model list at `/inference/go/v1/models` | Supported (no subscription OAuth/cookie reuse) |
| OpenRouter | API key | OpenAI Chat Completions at `/api/v1` | No subscription reuse | `session_id` / `x-session-id` sticky routing; prompt caching automatic or explicit `cache_control` depending on model; usage `prompt_tokens_details` | Supported |
| OpenAI | API key | OpenAI Chat Completions | API billing only; ChatGPT subscription not reused | Automatic caching; `prompt_cache_key`; stream usage opt-in | Supported |
| DeepSeek | API key | OpenAI-compatible | API billing only | Automatic context caching; `prompt_cache_hit_tokens`/details parsed | Supported |
| OpenAI-compatible / vLLM / Ollama | API key optional for local; local no-auth supported | OpenAI-compatible `/chat/completions` + `/models` | Operator-managed | Cache reported only if server reports it; local cost recorded as zero | Supported |
| Anthropic direct | API key | Anthropic Messages (not wired) | API billing only; OAuth subscription not reusable server-side | Explicit cache blocks/read/write metrics documented | Cataloged — unavailable |
| Google Gemini direct | API key | Gemini generateContent (not wired) | API billing only; app sign-in not reusable | Implicit/explicit caching documented | Cataloged — unavailable |

Matrix is encoded in `packages/core/src/providers.ts` with `PROVIDER_MATRIX_VERSION = "2026-12-15"`. Unsupported direct providers are shown in the catalog/restrictions and rejected by create/test APIs; no fake success is possible.

## 4. Canonical connection architecture

- `ProviderConnection` model: owner type USER/WORKSPACE, nullable userId/workspaceId, provider kind, label, auth method, baseUrl, defaultModel, discovered models JSON, default flag, test status/lastTestedAt/lastTestError, encrypted credential envelope + destination binding, metadata, creator snapshot, revocation.
- Multiple connections per scope allowed; one default per scope updated transactionally. Revoking clears the credential envelope/destination and promotes another connection when needed.
- Base URL policy: HTTPS required except loopback HTTP for local provider kinds (vLLM/Ollama/OpenAI-compatible); credentials-in-URL/query/fragment rejected; private/reserved IP literals blocked for public providers; loopback URLs use `safeFetchUrl` private-network allowance for the exact hostname only.
- Test connection performs a real GET to the provider models endpoint (OpenCode uses its documented `/v1/models` path outside the OpenAI base); it fails when unreachable, HTTP error, or requested model absent. Draft test does not save; saved test persists status/models.
- Credential handling reuses the existing envelope encryption and destination binding. No credential is returned by any API after submit; only a masked hint is shown. Creation/update while `LLM_KEY_ENCRYPTION_SECRET` is missing returns an explicit 503 `CREDENTIAL_ENCRYPTION_UNAVAILABLE` instead of a generic 500.
- Personal credentials are owner-only; Workspace connections are visible to members but managed only by OWNER/ADMIN in writable Workspaces. Admin ops shows metadata only.

## 5. Inference policy and routing

`User.inferencePolicy` controls Agent model requests in `lib/providers/runtime.ts`:

- `SHARED_ONLY` (default): default shared ProviderConnection, else existing `LlmConfig`/env. Personal connections are ignored.
- `PERSONAL_ONLY`: only default personal connection; failure is visible and never falls back.
- `LOCAL_ONLY`: only a default personal/Workspace connection whose provider/local URL is loopback/local; no cloud fallback.
- `EXPLICIT_FALLBACK`: personal default first, then shared Workspace provider; fallback is logged and only happens under this explicit policy. If shared fallback is unavailable but personal exists, personal remains usable. If no eligible provider exists, a clear `UNAVAILABLE` error is returned.

The legacy Workspace `LlmConfig` + env setting remains the existing default for non-Agent LLM features and as shared fallback for the Agent until a Workspace ProviderConnection is marked default. This is an explicit migration boundary; no duplicate routing path was added outside the Agent proxy.

## 6. Prompt caching and prefix stability

### Implemented

- Existing messages array (system instructions, tool turns, conversation history, new user content) is forwarded unchanged; no history truncation or prefix rewriting for caching.
- Opaque session key: `rf_<sha256(...)>` derived from conversation/Hermes session seed, not user identity or email.
- OpenRouter: `x-session-id` header + top-level `session_id`; top-level `cache_control: {type:"ephemeral"}` for Claude/Gemini-family model ids; existing messages untouched.
- OpenCode Go/Zen: `x-opencode-session`; identifying `User-Agent: ResearchFlow-Hermes/1.0 (...)`.
- OpenAI: `prompt_cache_key`.
- Streaming: `stream_options.include_usage=true` injected for OpenAI/OpenCode/OpenRouter/DeepSeek; SSE tee parses final usage frame even when streamed.
- Usage normalization extracts OpenAI/OpenRouter `prompt_tokens_details.cached_tokens`/`cache_write_tokens`, DeepSeek `prompt_cache_hit_tokens`, Anthropic-style usage fields when present, reasoning tokens, provider-reported cost (`usage.cost`) and request ids. Missing cache fields stay NULL/`cacheAvailable=false`.

### Caching layers and limitations

- Provider-native prompt caching is the implemented mechanism. vLLM KV-cache reuse is runtime-internal and not equated to billing savings; cache fields are recorded only if the endpoint reports them.
- No semantic or exact-response application cache was added (avoids cross-user leakage and stale-response risk).
- Prompt construction in Hermes is not modified; existing stable system/tool ordering is preserved by the proxy. Dynamic context card is sent as part of the run input by the worker and therefore can precede some conversation content; changing Hermes prompt layout was not attempted because the runtime is disabled/unavailable in this deployment. This is a potential cache-hit optimization for a future Hermes-runtime milestone.
- Anthropic explicit block breakpoints / Gemini direct caching are only cataloged; no native adapters.
- **Live cache-hit evidence was not collected** because the Agent runtime is disabled and no provider credentials were authorized for paid testing. Mock/local tests validate request shaping, usage parsing and cost calculation, not upstream caching behavior.

## 7. Usage accounting and cost model

- `LlmUsageRecord` (append-only accounting fact per model request) stores tokens, cache metrics, provider/model/agent/run/conversation/connection ids, provider request id, streaming flag, duration and cost fields.
- Pricing table `packages/core/src/llm-pricing.ts` (`PRICING_VERSION = 2026-12-15.1`) uses explicit USD per 1M tokens, including cache-read/write where published (OpenAI/Anthropic-family/DeepSeek/Gemini/OpenRouter entries and OpenCode pricing documented at evaluation time). Unknown models yield `UNAVAILABLE`; local providers yield zero cost.
- Baseline (no caching) = total prompt tokens × input price + output × output price. Actual = normal input × input + cached input × cache-read + cache-write × cache-write + output × output. Provider-reported cost overrides estimated actual and is labelled `PROVIDER`; table-derived values are `ESTIMATE`. Savings can be negative when cache writes cost more than uncached input; no forced positivity.
- Usage persistence failure never breaks the model response; errors are logged and the response still returns.
- UI: `/settings/usage` for personal + Workspace view (OWNER/ADMIN workspace-wide; members own only), with ranges, cache hit ratio, source counts, breakdowns by model/provider/agent/conversation/researcher and recent requests. `/admin/providers` shows provider matrix status and aggregate 30-day usage.

## 8. Tests performed

- Core unit tests (`packages/core/tests/providers.test.ts`): catalog completeness/executable flags, OpenAI/Anthropic usage normalization, cache-available flag, cost calculation with cache write/read, provider-reported cost, unknown model unavailable, local zero cost; all 11 provider/website tests pass.
- Web unit tests (`lib/providers/runtime.test.ts`): conversation history identity, OpenRouter session/cache fields, OpenCode session header/UA, OpenAI prompt_cache_key/stream usage, local endpoint omission, opaque session key.
- Real-browser E2E: local mock OpenAI-compatible models endpoint tested draft connection, save, genuine saved test status Healthy, encrypted keyed connection not leaking secret through UI/API, default/policy switch, revoke, usage page render.
- Repository unit suite 202 files/1,702 passed, 527 skipped.
- No paid provider requests were sent; no real provider cache hit was measured.

## 9. Performance, security and limitations

- No new runtime packages; SSE usage capture streams chunks without buffering whole bodies.
- Proxy keeps existing sandbox-token, active-run, workspace/membership, override-rejection and error-body redaction controls. Credentials remain server-side.
- Limitations: Anthropic direct and Gemini direct native adapters not executable; no OAuth subscription linking; no live provider/caching/billing validation; pricing is a dated static table and must be updated operationally; provider-reported cost availability varies; rate limiting remains per-process; prompt layout in Hermes not optimized for maximum prefix stability; streaming usage frames are only available on providers that emit them.

## 10. Commits and Git state

- Implementation + tests: `b049c450e5439205b6ab3eda92a510956ee4b977` on `feat/platform-product-milestone`.
- Documentation/evidence commit follows; final HEAD reported in delivery. Not merged or pushed.
