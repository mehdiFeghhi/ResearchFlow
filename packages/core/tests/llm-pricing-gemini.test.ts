import { describe, expect, it } from "vitest";
import { calculateUsageCost, normalizeProviderUsage } from "../src/llm-pricing";

describe("Gemini usage normalization and cost", () => {
  it("treats cachedContentTokenCount as a subset of promptTokenCount", () => {
    const usage = normalizeProviderUsage("GEMINI", {
      promptTokenCount: 10_000,
      candidatesTokenCount: 250,
      cachedContentTokenCount: 8_000,
      thoughtsTokenCount: 120,
      totalTokenCount: 10_370
    });
    expect(usage.inputTokens).toBe(10_000);
    expect(usage.normalInputTokens).toBe(2_000);
    expect(usage.cachedInputTokens).toBe(8_000);
    expect(usage.outputTokens).toBe(250);
    expect(usage.reasoningTokens).toBe(120);
    expect(usage.totalTokens).toBe(10_370);
    expect(usage.cacheAvailable).toBe(true);
    const cost = calculateUsageCost({ provider: "GEMINI", model: "gemini-2.5-flash", usage });
    // baseline: 10k*0.3 + 250*2.5 per million; actual: 2k*0.3 + 8k*0.075 + 250*2.5
    expect(cost.baselineCostUsd).toBeCloseTo(0.003625, 8);
    expect(cost.actualCostUsd).toBeCloseTo(0.001825, 8);
    expect(cost.costSource).toBe("ESTIMATE");
  });

  it("keeps cache unavailable when Gemini omits cachedContentTokenCount", () => {
    const usage = normalizeProviderUsage("GEMINI", { promptTokenCount: 100, candidatesTokenCount: 20 });
    expect(usage.cacheAvailable).toBe(false);
    expect(usage.cachedInputTokens).toBeNull();
  });
});
