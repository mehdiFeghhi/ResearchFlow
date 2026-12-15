/**
 * Versioned provider/model pricing and usage normalization.
 *
 * Prices are USD per one million tokens. The table is deliberately small and
 * explicit: an unknown model is reported as "cost unavailable" rather than
 * guessed. A provider-reported numeric cost always wins over the table and is
 * labelled PROVIDER; table-derived values are labelled ESTIMATE.
 */

export const PRICING_VERSION = "2026-12-15.1";

export type ModelPricing = {
  inputPerMillion: number;
  outputPerMillion: number;
  cacheReadPerMillion?: number;
  cacheWritePerMillion?: number;
};

const OPENCODE_PRICING: Record<string, ModelPricing> = {
  "deepseek-v4.1-flash": { inputPerMillion: 0.12, outputPerMillion: 0.48, cacheReadPerMillion: 0.0024 },
  "deepseek-v4.1-flash-fast": { inputPerMillion: 0.6, outputPerMillion: 2.4, cacheReadPerMillion: 0.012 },
  "deepseek-v4.1-flash-ultra-fast": { inputPerMillion: 1.2, outputPerMillion: 4.8, cacheReadPerMillion: 0.024 },
  "kimi-k2.6": { inputPerMillion: 0.95, outputPerMillion: 4, cacheReadPerMillion: 0.16 },
  "kimi-k3": { inputPerMillion: 3, outputPerMillion: 15, cacheReadPerMillion: 0.3, cacheWritePerMillion: 3 },
  "claude-sonnet-5.5": { inputPerMillion: 2, outputPerMillion: 10, cacheReadPerMillion: 0.1, cacheWritePerMillion: 2.5 },
  "claude-opus-5": { inputPerMillion: 5, outputPerMillion: 25, cacheReadPerMillion: 0.5, cacheWritePerMillion: 6.25 },
  "gemini-3.5-flash": { inputPerMillion: 1.5, outputPerMillion: 9, cacheReadPerMillion: 0.15 },
  "qwen3.8-max": { inputPerMillion: 2, outputPerMillion: 6, cacheReadPerMillion: 0.25, cacheWritePerMillion: 2.5 },
  "glm-5.3-flash": { inputPerMillion: 0.15, outputPerMillion: 0.5, cacheReadPerMillion: 0.03 },
  "minimax-m3": { inputPerMillion: 0.3, outputPerMillion: 1.2, cacheReadPerMillion: 0.06 },
  "gpt-6-luna": { inputPerMillion: 0.1, outputPerMillion: 0.5, cacheReadPerMillion: 0.01, cacheWritePerMillion: 0.125 },
  "gpt-6-sol": { inputPerMillion: 2, outputPerMillion: 10, cacheReadPerMillion: 0.2, cacheWritePerMillion: 2.5 }
};

const DIRECT_PRICING: Record<string, Record<string, ModelPricing>> = {
  OPENAI: {
    "gpt-4o": { inputPerMillion: 2.5, outputPerMillion: 10, cacheReadPerMillion: 1.25 },
    "gpt-4o-mini": { inputPerMillion: 0.15, outputPerMillion: 0.6, cacheReadPerMillion: 0.075 },
    "gpt-4.1": { inputPerMillion: 2, outputPerMillion: 8, cacheReadPerMillion: 0.5 },
    "gpt-4.1-mini": { inputPerMillion: 0.4, outputPerMillion: 1.6, cacheReadPerMillion: 0.1 },
    "gpt-4.1-nano": { inputPerMillion: 0.1, outputPerMillion: 0.4, cacheReadPerMillion: 0.025 }
  },
  DEEPSEEK: {
    "deepseek-chat": { inputPerMillion: 0.27, outputPerMillion: 1.1, cacheReadPerMillion: 0.07 },
    "deepseek-reasoner": { inputPerMillion: 0.55, outputPerMillion: 2.19, cacheReadPerMillion: 0.14 }
  },
  ANTHROPIC: {
    "claude-3-5-sonnet": { inputPerMillion: 3, outputPerMillion: 15, cacheReadPerMillion: 0.3, cacheWritePerMillion: 3.75 },
    "claude-sonnet-4": { inputPerMillion: 3, outputPerMillion: 15, cacheReadPerMillion: 0.3, cacheWritePerMillion: 3.75 },
    "claude-3-5-haiku": { inputPerMillion: 0.8, outputPerMillion: 4, cacheReadPerMillion: 0.08, cacheWritePerMillion: 1 }
  },
  GEMINI: {
    "gemini-2.5-flash": { inputPerMillion: 0.3, outputPerMillion: 2.5, cacheReadPerMillion: 0.075 },
    "gemini-2.5-pro": { inputPerMillion: 1.25, outputPerMillion: 10, cacheReadPerMillion: 0.31 }
  },
  OPENROUTER: {
    "openai/gpt-4o": { inputPerMillion: 2.5, outputPerMillion: 10, cacheReadPerMillion: 1.25 },
    "openai/gpt-4o-mini": { inputPerMillion: 0.15, outputPerMillion: 0.6, cacheReadPerMillion: 0.075 },
    "openai/gpt-4.1": { inputPerMillion: 2, outputPerMillion: 8, cacheReadPerMillion: 0.5 },
    "openai/gpt-4.1-mini": { inputPerMillion: 0.4, outputPerMillion: 1.6, cacheReadPerMillion: 0.1 },
    "deepseek/deepseek-chat": { inputPerMillion: 0.27, outputPerMillion: 1.1, cacheReadPerMillion: 0.07 },
    "anthropic/claude-sonnet-4": { inputPerMillion: 3, outputPerMillion: 15, cacheReadPerMillion: 0.3, cacheWritePerMillion: 3.75 },
    "anthropic/claude-3.5-sonnet": { inputPerMillion: 3, outputPerMillion: 15, cacheReadPerMillion: 0.3, cacheWritePerMillion: 3.75 },
    "google/gemini-2.5-flash": { inputPerMillion: 0.3, outputPerMillion: 2.5, cacheReadPerMillion: 0.075 },
    "google/gemini-2.5-pro": { inputPerMillion: 1.25, outputPerMillion: 10, cacheReadPerMillion: 0.31 }
  }
};

const LOCAL_PROVIDERS = new Set(["OLLAMA", "VLLM"]);

export type UsageNormalization = {
  inputTokens: number | null;
  normalInputTokens: number | null;
  cachedInputTokens: number | null;
  cacheCreationInputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
  providerReportedCostUsd: number | null;
  cacheAvailable: boolean;
};

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    const parsed = finiteNumber(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

export function normalizeProviderUsage(
  provider: string,
  rawUsage: unknown
): UsageNormalization {
  const usage = record(rawUsage) ?? {};
  const promptDetails = record(usage.prompt_tokens_details) ?? record(usage.input_tokens_details) ?? {};
  const completionDetails =
    record(usage.completion_tokens_details) ?? record(usage.output_tokens_details) ?? {};

  const rawInput = firstNumber(
    usage.prompt_tokens,
    usage.input_tokens,
    usage.promptTokenCount,
    usage.inputTokens
  );
  const rawOutput = firstNumber(
    usage.completion_tokens,
    usage.output_tokens,
    usage.candidatesTokenCount,
    usage.outputTokens
  );
  const cached = firstNumber(
    promptDetails.cached_tokens,
    usage.prompt_cache_hit_tokens,
    usage.cache_read_input_tokens,
    usage.cachedContentTokenCount,
    usage.cacheReadInputTokens,
    usage.cached_input_tokens
  );
  const cacheWrite = firstNumber(
    promptDetails.cache_write_tokens,
    usage.cache_creation_input_tokens,
    usage.cacheCreationInputTokens,
    usage.cache_write_tokens
  );
  const reasoning = firstNumber(
    completionDetails.reasoning_tokens,
    usage.reasoning_tokens,
    usage.thoughtsTokenCount,
    usage.reasoningTokens
  );
  const total = firstNumber(usage.total_tokens, usage.totalTokenCount, usage.totalTokens);
  const providerReportedCostUsd = firstNumber(usage.cost, usage.total_cost, usage.totalCost);

  const cacheAvailable = cached !== null || cacheWrite !== null;
  const anthropicStyle = provider === "ANTHROPIC";

  let normalInputTokens: number | null = null;
  let inputTokens: number | null = null;
  if (rawInput !== null) {
    if (anthropicStyle) {
      normalInputTokens = rawInput;
      inputTokens = rawInput + (cached ?? 0) + (cacheWrite ?? 0);
    } else {
      inputTokens = rawInput;
      normalInputTokens = Math.max(0, rawInput - (cached ?? 0) - (cacheWrite ?? 0));
    }
  }

  return {
    inputTokens,
    normalInputTokens,
    cachedInputTokens: cached,
    cacheCreationInputTokens: cacheWrite,
    outputTokens: rawOutput,
    reasoningTokens: reasoning,
    totalTokens: total,
    providerReportedCostUsd,
    cacheAvailable
  };
}

export function pricingForModel(
  provider: string,
  model: string
): { pricing: ModelPricing | null; local: boolean } {
  const kind = provider.toUpperCase();
  if (LOCAL_PROVIDERS.has(kind) && kind !== "VLLM" && kind !== "OLLAMA") {
    return { pricing: null, local: false };
  }
  if (LOCAL_PROVIDERS.has(kind)) {
    return { pricing: { inputPerMillion: 0, outputPerMillion: 0, cacheReadPerMillion: 0, cacheWritePerMillion: 0 }, local: true };
  }
  const trimmed = model.trim();
  if (kind === "OPENCODE_GO" || kind === "OPENCODE_ZEN") {
    const exact = OPENCODE_PRICING[trimmed];
    if (exact) return { pricing: exact, local: false };
    const suffix = trimmed.replace(/^opencode(?:-go)?\//, "");
    const stripped = OPENCODE_PRICING[suffix];
    return { pricing: stripped ?? null, local: false };
  }
  const table = DIRECT_PRICING[kind];
  if (table) {
    if (table[trimmed]) return { pricing: table[trimmed]!, local: false };
    // Provider model IDs can include dated suffixes; match the longest known prefix.
    const match = Object.keys(table)
      .filter((key) => trimmed.startsWith(key))
      .sort((a, b) => b.length - a.length)[0];
    if (match) return { pricing: table[match]!, local: false };
  }
  // OpenRouter-style ids on unknown providers: try a known family by suffix.
  for (const family of Object.values(DIRECT_PRICING)) {
    if (family[trimmed]) return { pricing: family[trimmed]!, local: false };
  }
  return { pricing: null, local: false };
}

export type CostCalculation = {
  actualCostUsd: number | null;
  baselineCostUsd: number | null;
  savingsUsd: number | null;
  costSource: "PROVIDER" | "ESTIMATE" | "UNAVAILABLE";
  pricingVersion: string | null;
};

const round8 = (value: number): number => Math.round(value * 1e8) / 1e8;

export function calculateUsageCost(input: {
  provider: string;
  model: string;
  usage: UsageNormalization;
}): CostCalculation {
  const { pricing, local } = pricingForModel(input.provider, input.model);
  const usage = input.usage;
  const normal = usage.normalInputTokens;
  const cached = usage.cachedInputTokens ?? 0;
  const cacheWrite = usage.cacheCreationInputTokens ?? 0;
  const output = usage.outputTokens;

  let baseline: number | null = null;
  let estimated: number | null = null;
  if (pricing && normal !== null && output !== null) {
    baseline = round8(
      ((normal + cached + cacheWrite) * pricing.inputPerMillion +
        output * pricing.outputPerMillion) /
        1_000_000
    );
    estimated = round8(
      (normal * pricing.inputPerMillion +
        cached * (pricing.cacheReadPerMillion ?? pricing.inputPerMillion) +
        cacheWrite * (pricing.cacheWritePerMillion ?? pricing.inputPerMillion) +
        output * pricing.outputPerMillion) /
        1_000_000
    );
  } else if (pricing && local) {
    baseline = 0;
    estimated = 0;
  }

  if (usage.providerReportedCostUsd !== null) {
    const actual = round8(usage.providerReportedCostUsd);
    return {
      actualCostUsd: actual,
      baselineCostUsd: baseline,
      savingsUsd: baseline === null ? null : round8(baseline - actual),
      costSource: "PROVIDER",
      pricingVersion: baseline === null ? null : PRICING_VERSION
    };
  }

  if (estimated !== null && baseline !== null) {
    return {
      actualCostUsd: estimated,
      baselineCostUsd: baseline,
      savingsUsd: round8(baseline - estimated),
      costSource: "ESTIMATE",
      pricingVersion: PRICING_VERSION
    };
  }

  return {
    actualCostUsd: null,
    baselineCostUsd: null,
    savingsUsd: null,
    costSource: "UNAVAILABLE",
    pricingVersion: null
  };
}
