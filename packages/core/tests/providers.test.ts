import { describe, expect, it } from "vitest";
import {
  PROVIDER_CATALOG,
  PROVIDER_KINDS,
  isExecutableProvider,
  isInferencePolicy,
  isProviderKind,
  providerLabel
} from "../src/providers";
import {
  calculateUsageCost,
  normalizeProviderUsage,
  pricingForModel
} from "../src/llm-pricing";

describe("provider catalogue", () => {
  it("covers every canonical provider kind exactly once", () => {
    expect(Object.keys(PROVIDER_CATALOG).sort()).toEqual([...PROVIDER_KINDS].sort());
    expect(isProviderKind("OPENCODE_GO")).toBe(true);
    expect(isProviderKind("unknown")).toBe(false);
    expect(providerLabel("OPENROUTER")).toBe("OpenRouter");
    expect(isInferencePolicy("EXPLICIT_FALLBACK")).toBe(true);
    expect(isInferencePolicy("AUTO")).toBe(false);
  });

  it("distinguishes executable providers from cataloged-only adapters", () => {
    expect(isExecutableProvider("OPENCODE_GO")).toBe(true);
    expect(isExecutableProvider("OPENCODE_ZEN")).toBe(true);
    expect(isExecutableProvider("OPENROUTER")).toBe(true);
    expect(isExecutableProvider("ANTHROPIC")).toBe(true);
    expect(isExecutableProvider("GEMINI")).toBe(true);
    expect(PROVIDER_CATALOG.ANTHROPIC.protocol).toBe("anthropic-messages");
    expect(PROVIDER_CATALOG.GEMINI.promptCaching).toBe("automatic");
    expect(PROVIDER_CATALOG.OPENCODE_GO.requiresSessionHeader).toBe("x-opencode-session");
    expect(PROVIDER_CATALOG.OPENROUTER.requiresSessionHeader).toBe("x-session-id");
  });
});

describe("usage normalization and cost accounting", () => {
  it("normalizes OpenAI-style cached tokens as a subset of prompt tokens", () => {
    const usage = normalizeProviderUsage("OPENROUTER", {
      prompt_tokens: 10339,
      completion_tokens: 60,
      total_tokens: 10399,
      prompt_tokens_details: { cached_tokens: 10318, cache_write_tokens: 0 }
    });
    expect(usage.inputTokens).toBe(10339);
    expect(usage.normalInputTokens).toBe(21);
    expect(usage.cachedInputTokens).toBe(10318);
    expect(usage.outputTokens).toBe(60);
    expect(usage.cacheAvailable).toBe(true);
  });

  it("normalizes Anthropic-style separate cache tokens", () => {
    const usage = normalizeProviderUsage("ANTHROPIC", {
      input_tokens: 100,
      cache_read_input_tokens: 800,
      cache_creation_input_tokens: 100,
      output_tokens: 50
    });
    expect(usage.inputTokens).toBe(1000);
    expect(usage.normalInputTokens).toBe(100);
    expect(usage.cachedInputTokens).toBe(800);
    expect(usage.cacheCreationInputTokens).toBe(100);
  });

  it("marks cache as unavailable when the provider reports no cache fields", () => {
    const usage = normalizeProviderUsage("OLLAMA", { prompt_tokens: 20, completion_tokens: 5 });
    expect(usage.cacheAvailable).toBe(false);
    expect(usage.cachedInputTokens).toBeNull();
  });

  it("computes actual, baseline and savings with cache read and write pricing", () => {
    const usage = normalizeProviderUsage("OPENAI", {
      prompt_tokens: 1_000_000,
      completion_tokens: 100_000,
      prompt_tokens_details: { cached_tokens: 800_000, cache_write_tokens: 100_000 }
    });
    const pricing = pricingForModel("OPENAI", "gpt-4o");
    expect(pricing.pricing?.inputPerMillion).toBe(2.5);
    const cost = calculateUsageCost({ provider: "OPENAI", model: "gpt-4o", usage });
    // baseline: 1M*2.5 + 0.1M*10 = 3.5; actual: 0.1M*2.5 + 0.8M*1.25 + 0.1M*2.5 + 0.1M*10 = 2.5
    expect(cost.costSource).toBe("ESTIMATE");
    expect(cost.baselineCostUsd).toBe(3.5);
    expect(cost.actualCostUsd).toBe(2.5);
    expect(cost.savingsUsd).toBe(1);
  });

  it("prefers provider-reported cost and never invents unknown pricing", () => {
    const usage = normalizeProviderUsage("OPENCODE_GO", {
      prompt_tokens: 1000,
      completion_tokens: 100,
      prompt_tokens_details: { cached_tokens: 500 },
      cost: 0.0012
    });
    const cost = calculateUsageCost({ provider: "OPENCODE_GO", model: "unknown-model", usage });
    expect(cost.costSource).toBe("PROVIDER");
    expect(cost.actualCostUsd).toBe(0.0012);
    expect(cost.baselineCostUsd).toBeNull();
    expect(cost.savingsUsd).toBeNull();
    const unknown = calculateUsageCost({
      provider: "OPENAI_COMPATIBLE",
      model: "mystery-model",
      usage
    });
    expect(unknown.costSource).toBe("PROVIDER");
  });

  it("records local inference as zero cost rather than fabricated savings", () => {
    const usage = normalizeProviderUsage("OLLAMA", { prompt_tokens: 10_000, completion_tokens: 1000 });
    const cost = calculateUsageCost({ provider: "OLLAMA", model: "llama3", usage });
    expect(cost.actualCostUsd).toBe(0);
    expect(cost.baselineCostUsd).toBe(0);
    expect(cost.savingsUsd).toBe(0);
    expect(cost.costSource).toBe("ESTIMATE");
  });
});
