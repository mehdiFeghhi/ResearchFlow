import { describe, expect, it } from "vitest";
import {
  buildProviderRequest,
  opaqueSessionKey,
  type ResolvedProviderCandidate
} from "./runtime";

function candidate(overrides: Partial<ResolvedProviderCandidate> = {}): ResolvedProviderCandidate {
  return {
    connectionId: "c1",
    provider: "OPENROUTER",
    providerLabel: "OpenRouter",
    source: "personal",
    ownerType: "USER",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "anthropic/claude-sonnet-4",
    apiKey: "sk-test",
    cacheMode: "provider-dependent",
    requiresSessionHeader: "x-session-id",
    requiresUserAgent: true,
    localEndpoint: false,
    ...overrides
  };
}

const history = [
  { role: "system", content: "stable system prompt" },
  { role: "user", content: "first question" },
  { role: "assistant", content: "first answer" },
  { role: "user", content: "second question" }
];

describe("provider-native request optimization", () => {
  it("keeps the conversation prefix unchanged and adds OpenRouter sticky session + caching", () => {
    const sessionKey = opaqueSessionKey("conversation-1");
    const request = buildProviderRequest({
      candidate: candidate(),
      baseBody: { model: "ignored", messages: history, stream: true },
      sessionKey,
      stream: true
    });
    expect(request.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(request.headers.Authorization).toBe("Bearer sk-test");
    expect(request.headers["x-session-id"]).toBe(sessionKey);
    expect(request.body.session_id).toBe(sessionKey);
    expect(request.body.cache_control).toEqual({ type: "ephemeral" });
    expect(request.body.stream_options).toEqual({ include_usage: true });
    expect(request.body.messages).toBe(history);
    expect(request.body.messages).toEqual(history);
    expect(sessionKey).not.toContain("conversation-1");
  });

  it("sends OpenCode Go session header and an identifying user agent", () => {
    const request = buildProviderRequest({
      candidate: candidate({
        provider: "OPENCODE_GO",
        providerLabel: "OpenCode Go",
        baseUrl: "https://opencode.ai/inference/go/openai/v1",
        model: "kimi-k3",
        requiresSessionHeader: "x-opencode-session"
      }),
      baseBody: { model: "kimi-k3", messages: history, stream: false },
      sessionKey: "rf_session",
      stream: false
    });
    expect(request.headers["x-opencode-session"]).toBe("rf_session");
    expect(request.headers["User-Agent"]).toContain("ResearchFlow-Hermes");
    expect(request.body.session_id).toBeUndefined();
    expect(request.body.cache_control).toBeUndefined();
    expect(request.body.prompt_cache_key).toBeUndefined();
  });

  it("uses OpenAI prompt_cache_key and only requests stream usage for supported providers", () => {
    const openai = buildProviderRequest({
      candidate: candidate({ provider: "OPENAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", requiresSessionHeader: null }),
      baseBody: { model: "gpt-4o-mini", messages: history, stream: true },
      sessionKey: "rf_key",
      stream: true
    });
    expect(openai.body.prompt_cache_key).toBe("rf_key");
    expect(openai.body.stream_options).toEqual({ include_usage: true });

    const ollama = buildProviderRequest({
      candidate: candidate({ provider: "OLLAMA", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen3", requiresSessionHeader: null, localEndpoint: true }),
      baseBody: { model: "qwen3", messages: history, stream: true },
      sessionKey: "rf_key",
      stream: true
    });
    expect(ollama.body.stream_options).toBeUndefined();
    expect(ollama.body.session_id).toBeUndefined();
    expect(ollama.body.cache_control).toBeUndefined();
  });

  it("derives a stable opaque session key without user identity", () => {
    const a = opaqueSessionKey("conversation-1");
    const b = opaqueSessionKey("conversation-1");
    const c = opaqueSessionKey("conversation-2");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a.startsWith("rf_")).toBe(true);
    expect(a.length).toBeLessThanOrEqual(64);
  });
});
