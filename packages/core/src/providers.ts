/**
 * Canonical AI provider catalogue.
 *
 * This is declarative product metadata, not a second routing engine. The
 * ResearchFlow LLM gateway/proxy uses these capabilities to build a safe
 * provider request and to explain, in the UI, which authentication methods,
 * caching behaviour and limitations apply. Live availability still requires a
 * genuine provider health/model-access check.
 */

export const PROVIDER_KINDS = [
  "OPENCODE_GO",
  "OPENCODE_ZEN",
  "OPENROUTER",
  "OPENAI",
  "ANTHROPIC",
  "GEMINI",
  "DEEPSEEK",
  "OPENAI_COMPATIBLE",
  "VLLM",
  "OLLAMA"
] as const;

export type ProviderKindValue = (typeof PROVIDER_KINDS)[number];

export type ProviderProtocol = "openai-chat" | "anthropic-messages" | "gemini";

export type ProviderCachingMode =
  | "automatic"
  | "automatic-with-session"
  | "explicit-top-level"
  | "explicit-blocks"
  | "provider-dependent"
  | "none";

export type ProviderCatalogEntry = {
  kind: ProviderKindValue;
  label: string;
  family: "opencode" | "aggregator" | "direct" | "local";
  authMethods: readonly ("api_key" | "none")[];
  protocol: ProviderProtocol;
  /** True when the current gateway can actually execute this protocol. */
  executable: boolean;
  defaultBaseUrl: string;
  /** Models endpoint path relative to the provider origin, when documented. */
  modelsPath: string | null;
  requiresApiKey: boolean;
  localEndpoint: boolean;
  requiresSessionHeader: "x-opencode-session" | "x-session-id" | null;
  requiresUserAgent: boolean;
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsModelDiscovery: boolean;
  promptCaching: ProviderCachingMode;
  cacheReadMetrics: boolean;
  cacheWriteMetrics: boolean;
  stickyRouting: boolean;
  subscriptionEligible: boolean;
  defaultModel: string | null;
  restrictions: readonly string[];
  integrationStatus: "supported" | "cataloged-unavailable";
};

/**
 * Compatibility matrix version. Update when a provider's documented behaviour
 * is re-verified; reports record this version alongside test dates.
 */
export const PROVIDER_MATRIX_VERSION = "2026-12-15";

export const PROVIDER_CATALOG: Readonly<Record<ProviderKindValue, ProviderCatalogEntry>> = {
  OPENCODE_ZEN: {
    kind: "OPENCODE_ZEN",
    label: "OpenCode Zen (Console)",
    family: "opencode",
    authMethods: ["api_key"],
    protocol: "openai-chat",
    executable: true,
    defaultBaseUrl: "https://opencode.ai/inference/openai/v1",
    modelsPath: "/v1/models",
    requiresApiKey: true,
    localEndpoint: false,
    requiresSessionHeader: "x-opencode-session",
    requiresUserAgent: true,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "automatic-with-session",
    cacheReadMetrics: true,
    cacheWriteMetrics: true,
    stickyRouting: true,
    subscriptionEligible: true,
    defaultModel: "deepseek-v4.1-flash",
    restrictions: [
      "Free-tier chat models are only available from the OpenCode client; paid models or Go work from an API key.",
      "OpenCode Console API keys are pay-as-you-go; Go requires a Go/Go Plus/Go Teams subscription on the same Console key.",
      "Send x-opencode-session for route/cache stability and identify the client with its own User-Agent."
    ],
    integrationStatus: "supported"
  },
  OPENCODE_GO: {
    kind: "OPENCODE_GO",
    label: "OpenCode Go",
    family: "opencode",
    authMethods: ["api_key"],
    protocol: "openai-chat",
    executable: true,
    defaultBaseUrl: "https://opencode.ai/inference/go/openai/v1",
    modelsPath: "/v1/models",
    requiresApiKey: true,
    localEndpoint: false,
    requiresSessionHeader: "x-opencode-session",
    requiresUserAgent: true,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "automatic-with-session",
    cacheReadMetrics: true,
    cacheWriteMetrics: true,
    stickyRouting: true,
    subscriptionEligible: true,
    defaultModel: "kimi-k3",
    restrictions: [
      "Requires an active OpenCode Go subscription on the Console workspace that owns the API key.",
      "Designed for coding-agent style traffic; x-opencode-session and a client User-Agent are required.",
      "Subscription usage is reported by OpenCode Go meters; this integration never reuses personal session cookies."
    ],
    integrationStatus: "supported"
  },
  OPENROUTER: {
    kind: "OPENROUTER",
    label: "OpenRouter",
    family: "aggregator",
    authMethods: ["api_key"],
    protocol: "openai-chat",
    executable: true,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    modelsPath: "/models",
    requiresApiKey: true,
    localEndpoint: false,
    requiresSessionHeader: "x-session-id",
    requiresUserAgent: true,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "provider-dependent",
    cacheReadMetrics: true,
    cacheWriteMetrics: true,
    stickyRouting: true,
    subscriptionEligible: false,
    defaultModel: "openai/gpt-4o-mini",
    restrictions: [
      "Caching depends on the routed model/provider; cached and cache-write tokens are read from prompt_tokens_details when reported.",
      "session_id / x-session-id enables explicit sticky provider routing; automatic message-hash stickiness remains available.",
      "Provider fallback inside OpenRouter may change the underlying cache and pricing; cost is shown as estimated unless provider-reported."
    ],
    integrationStatus: "supported"
  },
  OPENAI: {
    kind: "OPENAI",
    label: "OpenAI",
    family: "direct",
    authMethods: ["api_key"],
    protocol: "openai-chat",
    executable: true,
    defaultBaseUrl: "https://api.openai.com/v1",
    modelsPath: "/models",
    requiresApiKey: true,
    localEndpoint: false,
    requiresSessionHeader: null,
    requiresUserAgent: false,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "automatic",
    cacheReadMetrics: true,
    cacheWriteMetrics: true,
    stickyRouting: true,
    subscriptionEligible: false,
    defaultModel: "gpt-4o-mini",
    restrictions: [
      "API-key billing only; ChatGPT subscriptions are not reusable through this gateway.",
      "Automatic prompt caching applies above the provider minimum; newer models may charge cache writes.",
      "Cache usage is read from prompt_tokens_details when present; prompt_cache_key carries the opaque session routing key."
    ],
    integrationStatus: "supported"
  },
  ANTHROPIC: {
    kind: "ANTHROPIC",
    label: "Anthropic",
    family: "direct",
    authMethods: ["api_key"],
    protocol: "anthropic-messages",
    executable: true,
    defaultBaseUrl: "https://api.anthropic.com/v1",
    modelsPath: "/models",
    requiresApiKey: true,
    localEndpoint: false,
    requiresSessionHeader: null,
    requiresUserAgent: false,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "explicit-blocks",
    cacheReadMetrics: true,
    cacheWriteMetrics: true,
    stickyRouting: false,
    subscriptionEligible: false,
    defaultModel: "claude-sonnet-4-5",
    restrictions: [
      "API-key billing only; Claude Pro/Max subscription OAuth tokens are not supported by this server-hosted gateway.",
      "Prompt caching uses explicit cache_control breakpoints on the system prompt, tools and latest message; short prompts below the model minimum do not create a cache.",
      "Usage reports cache_read_input_tokens and cache_creation_input_tokens separately; cache writes can cost more than normal input."
    ],
    integrationStatus: "cataloged-unavailable"
  },
  GEMINI: {
    kind: "GEMINI",
    label: "Google Gemini",
    family: "direct",
    authMethods: ["api_key"],
    protocol: "gemini",
    executable: true,
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    modelsPath: "/models",
    requiresApiKey: true,
    localEndpoint: false,
    requiresSessionHeader: null,
    requiresUserAgent: false,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "automatic",
    cacheReadMetrics: true,
    cacheWriteMetrics: false,
    stickyRouting: false,
    subscriptionEligible: false,
    defaultModel: "gemini-2.5-flash",
    restrictions: [
      "API-key billing only; Google app/Gemini subscription sign-in is not usable as a server API credential.",
      "Implicit context caching is provider-managed and eligible prefixes/models only; cachedContentTokenCount is recorded when reported, explicit cachedContent lifecycle is not managed by ResearchFlow.",
      "Gemini has no cache-write token billing category exposed here."
    ],
    integrationStatus: "cataloged-unavailable"
  },
  DEEPSEEK: {
    kind: "DEEPSEEK",
    label: "DeepSeek",
    family: "direct",
    authMethods: ["api_key"],
    protocol: "openai-chat",
    executable: true,
    defaultBaseUrl: "https://api.deepseek.com/v1",
    modelsPath: "/models",
    requiresApiKey: true,
    localEndpoint: false,
    requiresSessionHeader: null,
    requiresUserAgent: false,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "automatic",
    cacheReadMetrics: true,
    cacheWriteMetrics: false,
    stickyRouting: false,
    subscriptionEligible: false,
    defaultModel: "deepseek-chat",
    restrictions: [
      "Automatic context caching is billed as cache-hit/cache-miss input tokens.",
      "Cache-hit tokens are read from prompt_cache_hit_tokens or prompt_tokens_details.cached_tokens."
    ],
    integrationStatus: "supported"
  },
  OPENAI_COMPATIBLE: {
    kind: "OPENAI_COMPATIBLE",
    label: "OpenAI-compatible endpoint",
    family: "local",
    authMethods: ["api_key", "none"],
    protocol: "openai-chat",
    executable: true,
    defaultBaseUrl: "",
    modelsPath: "/models",
    requiresApiKey: false,
    localEndpoint: false,
    requiresSessionHeader: null,
    requiresUserAgent: false,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "provider-dependent",
    cacheReadMetrics: true,
    cacheWriteMetrics: true,
    stickyRouting: false,
    subscriptionEligible: false,
    defaultModel: null,
    restrictions: [
      "Behaviour depends entirely on the endpoint operator; caching is recorded only when usage metadata reports it.",
      "HTTPS is required except for an explicitly loopback endpoint."
    ],
    integrationStatus: "supported"
  },
  VLLM: {
    kind: "VLLM",
    label: "vLLM",
    family: "local",
    authMethods: ["api_key", "none"],
    protocol: "openai-chat",
    executable: true,
    defaultBaseUrl: "http://127.0.0.1:8000/v1",
    modelsPath: "/models",
    requiresApiKey: false,
    localEndpoint: true,
    requiresSessionHeader: null,
    requiresUserAgent: false,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "automatic",
    cacheReadMetrics: false,
    cacheWriteMetrics: false,
    stickyRouting: false,
    subscriptionEligible: false,
    defaultModel: null,
    restrictions: [
      "Runtime KV-cache reuse is not provider-native billing caching; cached tokens are recorded only if the server reports them.",
      "Local endpoints are operator-supplied and must be loopback or explicitly configured private hosts."
    ],
    integrationStatus: "supported"
  },
  OLLAMA: {
    kind: "OLLAMA",
    label: "Ollama",
    family: "local",
    authMethods: ["none", "api_key"],
    protocol: "openai-chat",
    executable: true,
    defaultBaseUrl: "http://127.0.0.1:11434/v1",
    modelsPath: "/models",
    requiresApiKey: false,
    localEndpoint: true,
    requiresSessionHeader: null,
    requiresUserAgent: false,
    supportsStreaming: true,
    supportsTools: true,
    supportsModelDiscovery: true,
    promptCaching: "none",
    cacheReadMetrics: false,
    cacheWriteMetrics: false,
    stickyRouting: false,
    subscriptionEligible: false,
    defaultModel: null,
    restrictions: [
      "Local inference has no provider billing; cost is recorded as zero rather than a fabricated saving.",
      "Caching is runtime-managed and not reported as provider cache metrics."
    ],
    integrationStatus: "supported"
  }
};

export const PROVIDER_KIND_LIST: readonly ProviderCatalogEntry[] = PROVIDER_KINDS.map(
  (kind) => PROVIDER_CATALOG[kind]
);

export function isProviderKind(value: unknown): value is ProviderKindValue {
  return typeof value === "string" && (PROVIDER_KINDS as readonly string[]).includes(value);
}

export function providerLabel(kind: string): string {
  return isProviderKind(kind) ? PROVIDER_CATALOG[kind].label : kind;
}

export function isExecutableProvider(kind: ProviderKindValue): boolean {
  return PROVIDER_CATALOG[kind].executable;
}

export const INFERENCE_POLICIES = [
  "SHARED_ONLY",
  "PERSONAL_ONLY",
  "LOCAL_ONLY",
  "EXPLICIT_FALLBACK"
] as const;
export type InferencePolicyValue = (typeof INFERENCE_POLICIES)[number];

export function isInferencePolicy(value: unknown): value is InferencePolicyValue {
  return typeof value === "string" && (INFERENCE_POLICIES as readonly string[]).includes(value);
}
