# ResearchFlow — Provider-Native Prompt Caching and Cost Accounting Validation

**Date:** 2026-12-15
**Status:** protocol/caching shaping, prefix preservation, streaming usage capture and cost accounting implemented and validated with unit/mock tests plus one real local Ollama request. **Real paid-provider cache-hit/billing validation is blocked: no paid provider credentials were available or authorized.**

## 1. What is implemented

### Prefix stability and conversation construction

- The Agent LLM Proxy (`lib/agent/llm-proxy.ts` + `lib/providers/adapters.ts`) forwards the complete ordered message history unchanged. It does not remove history, summarize, or reorder instructions to chase cache hits.
- **Defect fixed in this milestone:** `parseChatBody` previously normalized each message to `{role, content}` only, dropping assistant `tool_calls`, tool `tool_call_id`/`name` and non-string content parts. It now preserves bounded `name`, `tool_calls`, `tool_call_id` and structured content, so multi-turn tool conversations remain semantically intact and their prefix is stable/cacheable. Test `llm-proxy-body.test.ts`.
- Opaque session key `rf_<sha256(...)>` derived from conversation/Hermes session seed (not user id/email) is stable for a conversation.

### Provider-specific request shaping

| Provider | Request-shaping added | Notes |
|---|---|---|
| Anthropic native | Explicit `cache_control: {type:"ephemeral"}` on the final system block, final tool definition and final message content block (≤3 breakpoints); tool_use/tool_result blocks preserved | Provider enforces minimum cacheable prompt length and TTL; not every short prompt caches. Cache write can cost more than input. |
| Gemini native | Conversation mapped to `contents`/`systemInstruction`; implicit provider-managed caching; no fabricated cache hints | `cachedContentTokenCount` recorded when provider reports it. |
| OpenRouter | `session_id` + `x-session-id`; top-level `cache_control` for Claude/Gemini-family model ids; `HTTP-Referer`/`X-OpenRouter-Title` | Underlying routed provider determines actual cache/price. |
| OpenCode Go/Zen | `x-opencode-session`; identifying User-Agent | Cached fields read only when provider returns them. |
| OpenAI | `prompt_cache_key`; `stream_options.include_usage` for streaming | Automatic caching; minimum token thresholds apply. |
| DeepSeek | OpenAI-compatible; `stream_options.include_usage` | `prompt_cache_hit_tokens`/details parsed. |
| Local vLLM/Ollama/OpenAI-compatible | No cache hints; no invented cache metrics | Provider/runtime metrics recorded only when present; runtime KV cache is not treated as billed provider caching. |

### Usage capture

- Non-streaming: raw provider usage is normalized per provider (OpenAI/OpenRouter prompt details; Anthropic separate cache read/write; Gemini usageMetadata; DeepSeek cache hit; reasoning tokens).
- Streaming: OpenAI-compatible SSE is tee'd by `captureStreamUsage`; native Anthropic/Gemini streams are translated to OpenAI SSE and collect usage from `message_start`/`message_delta` or `usageMetadata`; usage is recorded once on flush/end. No token counts are inferred from prompt length.
- Missing cache fields leave cached/creation counts NULL and `cacheAvailable=false`.
- `LlmUsageRecord` stores provider/model/connection/agent/run/conversation/user/workspace, request id, streaming flag, token categories, duration, cost source, pricing version and bounded raw usage; `AgentRun.usage` updated when available.
- Cost calculation (`packages/core/src/llm-pricing.ts`): baseline (all prompt tokens at input price + output), actual (normal input + cache read + cache write + output), provider-reported numeric cost wins (`PROVIDER`), table result is `ESTIMATE`, unknown model is `UNAVAILABLE`; local providers cost zero; savings may be negative if cache write premium exceeds savings. Never claims estimated savings are provider-verified.
- Usage dashboard `/settings/usage` shows input/normal/cached/cache-write/output tokens, cache hit ratio, actual/baseline cost, savings and counts of provider-reported vs estimated vs unavailable rows; personal/Workspace scoping enforced.

## 2. Validation evidence

### Unit / integration tests (mock/provider-shaped)

- `adapters.test.ts`:
  - Anthropic request includes system/tool/message cache_control breakpoints and unchanged history/tool turns.
  - Anthropic response conversion returns raw `{input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens}` while OpenAI-shaped usage has `prompt_tokens_details.cached_tokens/cache_write_tokens`.
  - Anthropic SSE translation emits text/tool argument deltas, `finish_reason: tool_calls`, one final usage chunk and calls `onUsage` once with raw Anthropic usage.
  - Gemini request/response/SSE preserves content and usage including `cachedContentTokenCount`; `onUsage` once.
- `packages/core/tests/providers.test.ts` & `llm-pricing-gemini.test.ts`: normalization/cost for OpenAI cached details, Anthropic separate cache fields, Gemini cached metadata, cache unavailable when fields absent, provider-reported cost precedence, local zero cost.
- `lib/providers/runtime.test.ts`: conversation history identity, OpenRouter session/cache fields, OpenCode/OpenAI headers, opaque session key.
- Existing LLM proxy DB-gated test remains in repo (`llm-proxy.db.test.ts`) for proxy auth/stream behavior; it was not run in this pass because the dedicated test DB env was not configured.

### Real local provider (not paid, no billing cache)

- `LIVE_OLLAMA_TEST=1 pnpm --filter @paper-viewer/web exec vitest run lib/providers/live-ollama.test.ts` **passed** against local Ollama `qwen2.5:7b-instruct` via `http://127.0.0.1:11434/v1`:
  - Real model response returned expected answer content.
  - Real provider `usage` included `prompt_tokens`, `completion_tokens`, `total_tokens` and `prompt_tokens_details.cached_tokens` (llama.cpp runtime prefix reuse observed, e.g. 3 cached tokens in a direct probe); ResearchFlow recorded only reported values.
  - Cost for local provider = $0; cache savings not fabricated.
  - This confirms the OpenAI-compatible request/response usage pipeline against a live local server, **not** paid provider-native caching/billing.

## 3. Real cache-hit validation status by layer

| Claim | Status |
|---|---|
| Request shaping and prefix preservation implemented | **COMPLETE** (code + tests) |
| Anthropic explicit cache_control breakpoints emitted | **COMPLETE** (mock/unit validated) |
| Gemini implicit cache metadata parsed when provider reports | **COMPLETE** (unit validated) |
| OpenAI/OpenRouter/DeepSeek/OpenCode cache usage fields normalized | **COMPLETE** (unit/mock validated) |
| Streaming and non-stream usage capture | **COMPLETE** (unit tests) |
| Cost/savings accounting distinguishes provider vs estimate vs unavailable | **COMPLETE** (unit tests) |
| Real local model request/usage | **VERIFIED** (Ollama, zero cost, runtime cached_tokens observed as reported) |
| Paid provider real cache hit, cache write billing, TTL/minimum threshold behavior, sticky routing cache-hit effect | **BLOCKED BY EXTERNAL DEPENDENCY** — no paid API credentials/authorization; must be run in a future credential-enabled validation window |
| Provider-native caching operational in production | **NOT CLAIMED** until paid/live validation above is performed |

## 4. Follow-up validation procedure (when credentials are available)

1. Configure a personal/Workspace provider connection with a model documented to support prompt caching and a sufficiently long stable prefix (system instructions + tools + ≥ provider minimum prompt tokens).
2. Turn 1: send conversation with a large stable prefix and user message A; record returned `usage` (input, cache_creation/cache_write, cache_read/cached).
3. Turn 2: send the same history + assistant response + user message B; verify provider returns cached tokens and that new tokens are accounted separately.
4. Turn 3: repeat and compare hit ratio/cache reads.
5. Verify provider billing dashboard matches `actualCostUsd` and distinguish from `baselineCostUsd`/`savingsUsd`; record screenshots/exports.
6. For Anthropic verify cache write tokens/premium and TTL; for Gemini verify `cachedContentTokenCount`; for OpenRouter verify underlying provider routing and sticky `session_id`; for OpenAI verify `prompt_cache_key` effect.
7. Test isolation: two conversations/users with identical-looking prefixes must not share private application state (there is no cross-user app response cache).
