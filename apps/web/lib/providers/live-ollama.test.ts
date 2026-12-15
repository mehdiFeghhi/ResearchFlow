import { describe, expect, it } from "vitest";
import { calculateUsageCost, normalizeProviderUsage } from "@paper-viewer/core/llm-pricing";
import { safeFetchUrl } from "@/lib/safe-fetch-url";
import { buildUpstreamHttpRequest, normalizeProviderNonStreamResponse } from "./adapters";
import type { ResolvedProviderCandidate } from "./runtime";

const describeLive = process.env.LIVE_OLLAMA_TEST === "1" ? describe : describe.skip;

describeLive("live local provider integration (Ollama OpenAI-compatible endpoint)", () => {
  it("executes a real local model request, returns content and provider-reported token usage without paid cost", async () => {
    const candidate: ResolvedProviderCandidate = {
      connectionId: null,
      provider: "OLLAMA",
      providerLabel: "Ollama",
      source: "personal",
      ownerType: "USER",
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "qwen2.5:7b-instruct",
      apiKey: "",
      cacheMode: "none",
      requiresSessionHeader: null,
      requiresUserAgent: false,
      localEndpoint: true
    };
    const request = buildUpstreamHttpRequest({
      candidate,
      baseBody: {
        model: candidate.model,
        messages: [
          { role: "system", content: "Answer with one short sentence." },
          { role: "user", content: "Name the capital of France." }
        ],
        stream: false,
        max_tokens: 40,
        temperature: 0
      },
      sessionKey: "rf_live_local_test",
      stream: false
    });
    expect(request.url).toBe("http://127.0.0.1:11434/v1/chat/completions");
    const response = await safeFetchUrl(
      request.url,
      { method: "POST", headers: request.headers, body: JSON.stringify(request.body) },
      { redirect: "error", timeoutMs: 60_000, requireHttps: false, allowPrivateNetwork: true, trustedPrivateHosts: ["127.0.0.1"] }
    );
    expect(response.ok).toBe(true);
    const upstreamJson = (await response.json()) as unknown;
    const normalized = normalizeProviderNonStreamResponse({ candidate, json: upstreamJson });
    const openai = normalized.json as { choices: Array<{ message: { content: string } }>; usage?: Record<string, unknown> };
    const content = openai.choices[0]?.message?.content ?? "";
    expect(content.toLowerCase()).toContain("paris");
    const usage = normalizeProviderUsage("OLLAMA", normalized.usage);
    expect(usage.inputTokens ?? 0).toBeGreaterThan(0);
    expect(usage.outputTokens ?? 0).toBeGreaterThan(0);
    // Ollama/llama.cpp may report prompt_tokens_details.cached_tokens from its
    // runtime KV reuse; ResearchFlow records only what the provider reports and
    // never invents cache fields when they are absent.
    expect(usage.cacheAvailable).toBe(
      usage.cachedInputTokens !== null || usage.cacheCreationInputTokens !== null
    );
    const cost = calculateUsageCost({ provider: "OLLAMA", model: candidate.model, usage });
    expect(cost.actualCostUsd).toBe(0);
    expect(cost.costSource).toBe("ESTIMATE");
  });
});
