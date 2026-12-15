# ResearchFlow — AI Provider Ecosystem Completion

**Date:** 2026-12-15
**Scope:** native Anthropic/Gemini protocol adapters, provider capability/authentication matrix, credential security, inference policy, local real provider validation.

## 1. Provider architecture

The milestone-3 canonical `ProviderConnection` model, encryption/destination binding and `User.inferencePolicy` routing remain the single provider architecture. No second gateway was added.

Changes in this milestone:

- `apps/web/lib/providers/adapters.ts` implements native request/response/stream adapters while Hermes continues to speak OpenAI Chat Completions:
  - `ANTHROPIC`: `POST {base}/messages`, `x-api-key` + `anthropic-version: 2023-06-01`; maps OpenAI system/user/assistant/tool messages to Anthropic system blocks, messages and `tool_use`/`tool_result` blocks; maps tools and tool_choice; converts non-streaming responses and translates Anthropic SSE (`message_start`, `content_block_*`, `message_delta`, `message_stop`) into OpenAI SSE chunks; captures raw `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`.
  - `GEMINI`: `POST {base}/models/{model}:generateContent` or `:streamGenerateContent?alt=sse`, `x-goog-api-key`; maps systemInstruction/contents/functionCall/functionResponse/tools/toolConfig/generationConfig; converts responses and SSE chunks; captures `usageMetadata` including `cachedContentTokenCount`, `thoughtsTokenCount`, `totalTokenCount`.
- `apps/web/lib/providers/runtime.ts` re-exports the OpenAI-compatible request shaper and no longer owns duplicate constants; `buildUpstreamHttpRequest` selects the native adapter then falls back to OpenAI-compatible shaping.
- `apps/web/lib/agent/llm-proxy.ts` now preserves `tool_calls`, `tool_call_id`, `name` and structured content parts in `parseChatBody` (a latent bug that previously dropped tool conversation fields and changed the cacheable prefix), uses `buildUpstreamHttpRequest`, converts non-stream responses back to OpenAI shape while recording raw provider usage, and transforms native SSE streams while recording usage once.
- Model discovery (`lib/providers/connections.ts`) adds Anthropic (`x-api-key`, `/models`) and Gemini (`x-goog-api-key`, `models[]` with `models/` prefix stripped) authentication/response handling.
- `packages/core/src/providers.ts`: ANTHROPIC and GEMINI are now `executable: true` with updated restrictions; Gemini caching mode is `automatic` (implicit), Anthropic `explicit-blocks`.
- `packages/core/src/llm-pricing.ts`: Gemini `promptTokenCount`/`candidatesTokenCount`/`cachedContentTokenCount`/`thoughtsTokenCount`/`totalTokenCount` normalization and existing Gemini pricing.

## 2. Capability and authentication matrix (as implemented / evaluated)

| Provider | Authentication permitted here | Protocol | Models | Streaming | Tool calling | Usage metadata | Prompt caching | External/third-party use status |
|---|---|---|---|---|---|---|---|---|
| OpenCode Zen/Console | Console API key (pay-as-you-go) | OpenAI Chat Completions (`/inference/openai/v1`) | `/inference/v1/models` discovery | Yes | Yes | Prompt/completion/cached fields normalized when provided | Automatic with stable `x-opencode-session`; provider/cache fields only if returned | Supported via Console API key; free chat models restricted to OpenCode client; no OAuth/cookie reuse |
| OpenCode Go | Console API key for active Go/Go Plus/Go Teams subscription | OpenAI Chat Completions (`/inference/go/openai/v1`) | `/inference/go/v1/models` | Yes | Yes | As reported; billing on Console subscription meter | `x-opencode-session` + identifying User-Agent; no client-cookie/session import | Supported only through documented Console API key; subscription login/OAuth not implemented or assumed |
| OpenRouter | API key | OpenAI Chat Completions (`/api/v1`) | `/models` | Yes | Yes (depends on routed model) | `prompt_tokens_details.cached_tokens/cache_write_tokens`, usage fields | `session_id`/`x-session-id` sticky routing; automatic/explicit cache behavior depends on upstream provider; optional top-level `cache_control` for Claude/Gemini-family ids | Supported with API key; billing is OpenRouter account; underlying provider fallback may change pricing/caching |
| OpenAI | API key | OpenAI Chat Completions | `/models` | Yes | Yes | Prompt/completion/cached details/reasoning where reported | Automatic prompt caching; `prompt_cache_key`; `stream_options.include_usage` | Supported with API key; ChatGPT subscription is not API access |
| Anthropic | API key | **Native Messages adapter** | `/models` with `x-api-key` + version | Yes (SSE translated) | Yes (`tool_use`/`tool_result`) | `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens` | Explicit `cache_control: {type:"ephemeral"}` breakpoints on system/tools/last message; minimum prompt length/provider TTL apply | Supported with API key; Claude Pro/Max subscription OAuth/cookies not supported/reused |
| Google Gemini | API key | **Native generateContent adapter** | `/models` with models[] parsing | Yes (SSE translated) | Yes (functionCall/functionResponse) | `promptTokenCount`, `candidatesTokenCount`, `cachedContentTokenCount`, `thoughtsTokenCount`, `totalTokenCount` | Implicit provider-managed caching; read from `usageMetadata`; no explicit cachedContent lifecycle | Supported with API key; consumer app sign-in not API access |
| DeepSeek | API key | OpenAI-compatible | `/models` | Yes | Yes where supported | `prompt_cache_hit_tokens`/details parsed | Automatic context caching | Supported with API key |
| OpenAI-compatible / vLLM / Ollama | API key optional (Ollama/vLLM local no-auth supported) | OpenAI-compatible | `/models` | Yes | Endpoint-dependent | Recorded only if server reports | Only if reported; vLLM runtime KV cache is not billed prompt caching | Operator-managed local endpoints; loopback HTTP allowed only for local provider kinds |
| Anthropic/Gemini unsupported subscription auth | Not permitted | — | — | — | — | — | — | Explicitly not implemented; no cookie extraction, reverse-engineered endpoints, CAPTCHA bypass or subscription reuse |

All provider authentication is API-key based (or no-auth local). User-supplied website session headers are separate from AI provider credentials and are never used for provider authentication.

## 3. Credential security

- Connection credentials remain AES-256-GCM envelope encrypted (`lib/encryption.ts` / `lib/llm-key-store.ts`) and bound to normalized base URL destination; unreadable envelope or missing KEK fails closed; changing destination requires re-entering the key.
- API responses only return a masked hint (`sk-***last4` style); tests assert key secret never appears in UI/API response.
- Revocation clears `credentialEnvelope`/`credentialDestination`, marks revoked and promotes another active connection; revoked connections are excluded by `resolveAgentProviderCandidates`.
- Provider error bodies are drained and not returned to the sandbox; proxy errors are generic (`UNAVAILABLE`) and logs contain hostname/model/status only (no keys/prompts/body).
- Native adapters authenticate only with explicit headers (`x-api-key`, `x-goog-api-key`); OpenAI-compatible keeps bearer; no credentials cross provider protocols.
- Personal vs Workspace connection ownership and OWNER/ADMIN-only shared management unchanged; admin operations show metadata only.

## 4. Inference policies

No changes to the four policies:

- `SHARED_ONLY` (default): Workspace shared connection or legacy `LlmConfig`/env; personal ignored.
- `PERSONAL_ONLY`: default personal connection only; failure surfaces, no fallback.
- `LOCAL_ONLY`: default personal/Workspace connection must be local/loopback; no cloud fallback.
- `EXPLICIT_FALLBACK`: personal first, then shared; fallback logged; if shared unavailable but personal exists, personal remains candidate; if none, explicit `UNAVAILABLE`.

The proxy never switches to another paid account silently.

## 5. Tests executed

- `apps/web/lib/providers/adapters.test.ts` (8): Anthropic request with history/tool calls/tool results/cache breakpoints/native auth; non-stream response conversion and cache usage; SSE text/tool delta translation + usage once; Gemini request system/contents/function calls/responses/tools/generationConfig/auth; non-stream response + cached usage; SSE translation + usage once; OpenAI-compatible selection and null stream transform.
- `apps/web/lib/agent/llm-proxy-body.test.ts` (2): tool_calls/tool_call_id/name/content part preservation, bounded max_tokens, override rejection and message validation.
- `packages/core/tests/providers.test.ts` (4), `llm-pricing-gemini.test.ts` (2): catalog executable flags/protocol/caching mode, Gemini usage normalization/cost/unavailable cache.
- `apps/web/lib/providers/live-ollama.test.ts` (`LIVE_OLLAMA_TEST=1`, **passed**): real local Ollama `qwen2.5:7b-instruct` request through ResearchFlow request builder + `safeFetchUrl`; real model response contained expected content; provider-reported token usage captured; Ollama reported `cached_tokens` (llama.cpp runtime KV reuse) recorded as provider metadata; local cost = $0.
- Existing provider E2E (`product-milestone.spec.ts`) remains passing: local mock provider draft test, save, saved test Healthy, masked key/no secret leakage, policy switch, revoke, usage page.
- Real-browser provider connections page and admin AI operations audited by axe/responsive matrix.

## 6. Unverified / blocked items

- **No paid provider API requests were executed.** Live Anthropic Messages, Gemini generateContent, OpenRouter routing/caching, OpenCode Go/Zen and OpenAI requests are **BLOCKED BY EXTERNAL DEPENDENCY** (no credentials/authorization). Native adapters are unit/mock validated, not live-verified against the real APIs.
- Anthropic/Gemini model discovery parsing is unit-shaped but live `/models` calls were not executed.
- Gemini explicit `cachedContent` creation/lifecycle is not managed; only implicit caching metadata is recorded.
- Provider pricing is a dated static table (`PRICING_VERSION 2026-12-15.1`); unknown models/costs are `UNAVAILABLE` rather than guessed.
- Tool-calling behavior across every routed OpenRouter model cannot be guaranteed by ResearchFlow; the provider matrix states provider-dependent.
- Live per-provider streaming/tool-call compatibility remains to be validated with credentials in a future integration test window.
