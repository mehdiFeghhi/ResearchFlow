import type { LlmRuntimeConfig } from "./llm-config";
import type { OutputLanguage } from "@paper-viewer/core/llm-config";
import type { ArxivPaper } from "./arxiv";
import { createLogger } from "./logging/logger";
import { LOG_EVENTS } from "./logging/types";
import { safeFetchUrl } from "./safe-fetch-url";
import { analysisPrompt, isCompleteOverview, overviewPrompt, type Prompt, type SourceMaterial } from "./prompts";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

export type PaperAnalysisResult = {
  title: string;
  arxivId: string;
  summary: string;
  motivation: string;
  problem: string;
  method: string;
  keyFindings: string;
  whyItMatters: string;
  keywords: string[];
  relevanceScore: number;
};

export type DiscoveryResult = {
  overviewSummary: string;
  selectedArxivIds: string[];
  papers: PaperAnalysisResult[];
};

// Statuses worth a retry: transient upstream trouble, most importantly 429 —
// low-tier Kimi accounts allow ONE concurrent request per organization, so an
// interactive chat/analysis racing the digest pipeline is rejected instantly.
const RETRIABLE_STATUS = new Set([429, 500, 502, 503]);
const RETRY_DELAYS_MS = [2_000, 5_000, 10_000];

/** Ceiling on a single non-streaming request; long enough for a per-paper analysis. */
const DEFAULT_TIMEOUT_MS = 120_000;

/**
 * The briefing is the one call that needs longer: it reasons over every paper
 * of the day at once, so it is both the largest prompt and the longest answer.
 * With thinking off it returns in roughly 20s, so this is margin rather than a
 * budget — but it has to stay under the cron route's own maxDuration of 300s,
 * which is what caps it here.
 */
const OVERVIEW_TIMEOUT_MS = 180_000;

/**
 * Turn the model's reasoning pass off, in the shape Moonshot accepts.
 *
 * The briefing summarises analyses the model itself already wrote, so the
 * reasoning pass buys nothing — and it cost everything: kimi-k2.5 spent ~7.5k
 * reasoning tokens and over three minutes before emitting a single character
 * (measured at 212s and 241s on two runs), so every briefing blew past the
 * request timeout and the digest silently fell back to its placeholder. The
 * same prompt with reasoning off answers in 21s at the same length.
 *
 * Sent only to models known to accept the field: an OpenAI-compatible endpoint
 * that does not recognise it rejects the entire request with a 400, and the
 * provider is a per-workspace setting. `reasoning_effort` and `enable_thinking`
 * were both tried against Moonshot and are silently ignored. DeepSeek V4 also
 * thinks by default (at high effort) and takes exactly this field; its docs
 * likewise warn off `reasoning_effort: "none"`.
 */
// Applied to every JSON call, not just the overview: selection and per-paper
// analysis are extraction tasks, and the reasoning pass only spends the 120s
// timeout (k3 measures ~4x slower with it on) for no measurable gain.
function disableThinking(model: string): Record<string, unknown> {
  return /kimi|deepseek/i.test(model) ? { thinking: { type: "disabled" } } : {};
}

/** Never log the full endpoint or credentials: the host identifies the provider. */
function providerHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname;
  } catch {
    return "invalid-endpoint";
  }
}

async function fetchChatCompletions(
  config: LlmRuntimeConfig,
  payload: Record<string, unknown>,
  streaming: boolean,
  timeoutMs: number
): Promise<Response> {
  // An unbounded call lets one hung upstream request run until the serverless
  // platform hard-kills the whole function (skipping finally blocks and
  // leaving e.g. the digest lock stuck); a thrown AbortError is handled
  // cleanly. For streams only the wait for response headers is bounded here —
  // the caller reads the body under the route's own time limit.
  //
  // P1-T03: the request goes through safeFetchUrl — the destination is
  // DNS-validated and the socket is pinned to the validated IP, and because
  // this call carries the API key, redirects are rejected outright rather than
  // followed (no hop may ever receive the Authorization header).
  const url = `${config.baseUrl}/chat/completions`;
  const base = {
    operation: "chat-completions",
    metadata: { provider: providerHost(config.baseUrl), model: config.model, streaming, timeoutMs }
  };
  const startedAt = Date.now();
  log.debug(LOG_EVENTS.LLM_REQUEST_STARTED, {
    ...base,
    message: "LLM request started"
  });

  const init: RequestInit = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${config.apiKey}`
    },
    body: JSON.stringify(payload)
  };
  const options = { redirect: "error" as const, timeoutMs };

  try {
    if (!streaming) {
      const response = await safeFetchUrl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }, options);
      log.debug(LOG_EVENTS.LLM_REQUEST_COMPLETED, {
        ...base,
        message: "LLM response headers received",
        durationMs: Date.now() - startedAt,
        metadata: { ...base.metadata, status: response.status }
      });
      return response;
    }

    const controller = new AbortController();
    const headerTimer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await safeFetchUrl(url, { ...init, signal: controller.signal }, { ...options, timeoutMs: 30_000 });
      log.debug(LOG_EVENTS.LLM_REQUEST_COMPLETED, {
        ...base,
        message: "LLM streaming response headers received",
        durationMs: Date.now() - startedAt,
        metadata: { ...base.metadata, status: response.status }
      });
      return response;
    } finally {
      clearTimeout(headerTimer);
    }
  } catch (error) {
    const timeout = error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
    log.warn(timeout ? LOG_EVENTS.LLM_TIMEOUT : LOG_EVENTS.LLM_REQUEST_FAILED, {
      ...base,
      message: timeout ? "LLM request timed out" : "LLM request failed before a response",
      durationMs: Date.now() - startedAt,
      error
    });
    throw error;
  }
}

/**
 * POST to the chat-completions endpoint, briefly backing off and retrying on
 * 429/5xx before giving up. Network errors and timeouts are NOT retried — they
 * already consumed real time and propagate to the caller.
 */
export async function requestChatCompletions(
  config: LlmRuntimeConfig,
  payload: Record<string, unknown>,
  opts: { streaming?: boolean; retryDelaysMs?: number[]; timeoutMs?: number } = {}
): Promise<Response> {
  const delays = opts.retryDelaysMs ?? RETRY_DELAYS_MS;
  for (let attempt = 0; ; attempt++) {
    const response = await fetchChatCompletions(
      config,
      payload,
      opts.streaming ?? false,
      opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
    );
    const delay = delays[attempt];
    if (response.ok || delay === undefined || !RETRIABLE_STATUS.has(response.status)) {
      return response;
    }
    log.warn(LOG_EVENTS.LLM_RETRY, {
      message: "Retrying LLM request after a transient provider response",
      operation: "chat-completions",
      metadata: {
        provider: providerHost(config.baseUrl),
        model: config.model,
        status: response.status,
        attempt: attempt + 1,
        delayMs: delay
      }
    });
    // Drain the failed body so the connection can be reused, then wait.
    await response.text().catch(() => "");
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

/** The provider refused for pacing reasons, after the HTTP layer's own retries. */
export class LlmRateLimitError extends Error {}

async function callLlm(
  config: LlmRuntimeConfig,
  messages: { role: string; content: string }[],
  maxTokens = 16000,
  opts: { timeoutMs?: number; extraPayload?: Record<string, unknown> } = {}
): Promise<string> {
  const startedAt = Date.now();
  const metadata = {
    provider: providerHost(config.baseUrl),
    model: config.model,
    maxTokens,
    messageCount: messages.length
  };
  log.info(LOG_EVENTS.LLM_REQUEST_STARTED, {
    message: "LLM completion requested",
    operation: "callLlm",
    metadata
  });

  const response = await requestChatCompletions(
    config,
    {
      model: config.model,
      messages,
      max_tokens: maxTokens,
      response_format: { type: "json_object" },
      ...opts.extraPayload
    },
    { timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS }
  );

  if (!response.ok) {
    const text = await response.text();
    const failed = response.status === 429
      ? new LlmRateLimitError(`LLM API error 429: ${text}`)
      : new Error(`LLM API error ${response.status}: ${text}`);
    log.error(response.status === 429 ? LOG_EVENTS.LLM_RATE_LIMITED : LOG_EVENTS.LLM_REQUEST_FAILED, {
      message: response.status === 429 ? "LLM provider rate limit reached" : "LLM completion failed",
      operation: "callLlm",
      durationMs: Date.now() - startedAt,
      error: failed,
      metadata: { ...metadata, status: response.status }
    });
    // 429 keeps its identity: the analysis pool reads it as "the provider is
    // telling us to slow down" and shrinks its parallelism, where every other
    // failure is just a failed paper.
    throw failed;
  }

  const data = await response.json() as {
    choices: { finish_reason?: string; message: { content: string; reasoning_content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };
  const choice = data.choices[0]!;
  // These two mean the text is not what was asked for, whatever it looks like:
  // the provider stopped at a token cap or a content filter. Other values are
  // left alone — this endpoint is workspace-configurable and providers differ.
  if (choice.finish_reason === "length" || choice.finish_reason === "content_filter") {
    const failed = new Error(`LLM stopped early: finish_reason=${choice.finish_reason}`);
    log.error(LOG_EVENTS.LLM_REQUEST_FAILED, {
      message: "LLM completion stopped early",
      operation: "callLlm",
      durationMs: Date.now() - startedAt,
      error: failed,
      metadata: { ...metadata, finishReason: choice.finish_reason }
    });
    throw failed;
  }
  const content = choice.message.content;
  if (!content) {
    const failed = new Error("LLM returned empty content (reasoning model may need higher max_tokens)");
    log.error(LOG_EVENTS.LLM_REQUEST_FAILED, {
      message: "LLM returned an empty completion",
      operation: "callLlm",
      durationMs: Date.now() - startedAt,
      error: failed,
      metadata
    });
    throw failed;
  }
  log.info(LOG_EVENTS.LLM_REQUEST_COMPLETED, {
    message: "LLM completion received",
    operation: "callLlm",
    durationMs: Date.now() - startedAt,
    metadata: {
      ...metadata,
      finishReason: choice.finish_reason ?? "unknown",
      promptTokens: data.usage?.prompt_tokens,
      completionTokens: data.usage?.completion_tokens,
      totalTokens: data.usage?.total_tokens
    }
  });
  return content;
}

function parseJson<T>(text: string): T {
  let jsonStr = text.trim();
  if (jsonStr.startsWith("```")) {
    jsonStr = jsonStr.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  }
  try {
    return JSON.parse(jsonStr) as T;
  } catch (error) {
    log.warn(LOG_EVENTS.LLM_OUTPUT_VALIDATION_FAILED, {
      message: "LLM output was not valid JSON",
      operation: "parseJson",
      error,
      metadata: { outputCharacters: text.length }
    });
    throw error;
  }
}

/**
 * One JSON-mode call for callers outside this file (the Researchers pipeline):
 * the same request, retry, finish_reason checks, thinking-off payload and
 * fence stripping every call here uses. Unparseable output throws SyntaxError.
 */
export async function completeJson<T>(
  config: LlmRuntimeConfig,
  prompt: Prompt,
  opts: { maxTokens: number; timeoutMs: number }
): Promise<T> {
  const text = await callLlm(
    config,
    [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user }
    ],
    opts.maxTokens,
    { timeoutMs: opts.timeoutMs, extraPayload: disableThinking(config.model) }
  );
  return parseJson<T>(text);
}

// Phase 1: Select the most relevant papers
export async function selectPapers(params: {
  config: LlmRuntimeConfig;
  papers: ArxivPaper[];
  topics: string[];
  keywords: string[];
  excludedTopics: string[];
  papersPerDay: number;
}): Promise<string[]> {
  const { config, papers, topics, keywords, excludedTopics, papersPerDay } = params;

  // Pre-filter: score papers by keyword relevance, take top candidates
  const allTerms = [...topics, ...keywords].map((t) => t.toLowerCase());
  const scored = papers.map((p) => {
    const text = `${p.title} ${p.abstract}`.toLowerCase();
    const hits = allTerms.filter((t) => text.includes(t)).length;
    return { paper: p, hits };
  });
  scored.sort((a, b) => b.hits - a.hits);
  const topPapers = scored.slice(0, 50).map((s) => s.paper);

  const paperList = topPapers
    .map((p, i) => `[${i + 1}] ${p.arxivId} | ${p.title}\nAuthors: ${p.authors.slice(0, 3).join(", ")}\nAbstract: ${p.abstract.slice(0, 300)}`)
    .join("\n\n");

  const topicStr = topics.join(", ") || "AI/ML research";
  const keywordStr = keywords.join(", ") || "machine learning";

  const result = await callLlm(config, [
    { role: "system", content: "You are a research paper recommender. Return pure JSON." },
    {
      role: "user",
      content: `Select the ${papersPerDay} most relevant papers for a researcher.

Research interests: ${topicStr}
Keywords: ${keywordStr}
Exclude: ${excludedTopics.join(", ") || "none"}

Selection criteria:
- Prioritize papers closely related to the researcher's interests and keywords
- Prefer papers with novel methods, strong experiments, or from recognized research groups
- Include a mix of core-topic papers and interesting adjacent work
- You MUST select exactly ${papersPerDay} papers (no more, no less)

Candidate papers:

${paperList}

Return JSON: {"selectedArxivIds": ["arxivId1", "arxivId2", ...]}`
    }
  ], 16000, { extraPayload: disableThinking(config.model) });

  const parsed = parseJson<{ selectedArxivIds: string[] }>(result);
  return parsed.selectedArxivIds;
}

// Phase 2: Deep analysis of a single paper
export async function analyzeSinglePaper(
  config: LlmRuntimeConfig,
  paper: ArxivPaper,
  topics: string[],
  language: OutputLanguage,
  /** Defaults to the paper's abstract; callers pass full text when there is none. */
  source?: SourceMaterial
): Promise<PaperAnalysisResult> {
  // The LLM occasionally returns invalid JSON (for example an unescaped quote
  // inside a Chinese string); a single retry all but eliminates it.
  // Only retry on the SyntaxError thrown by JSON.parse: retrying a 401 / 429 /
  // network error is pointless and would just burn another full call.
  try {
    return await analyzeSinglePaperOnce(config, paper, topics, language, source);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    return analyzeSinglePaperOnce(config, paper, topics, language, source);
  }
}

async function analyzeSinglePaperOnce(
  config: LlmRuntimeConfig,
  paper: ArxivPaper,
  topics: string[],
  language: OutputLanguage,
  source?: SourceMaterial
): Promise<PaperAnalysisResult> {
  const prompt = analysisPrompt(language, paper, topics, source);
  const result = await callLlm(config, [
    { role: "system", content: prompt.system },
    { role: "user", content: prompt.user }
  ], 16000, { extraPayload: disableThinking(config.model) });

  return parseJson<PaperAnalysisResult>(result);
}

// Phase 3: Generate daily briefing overview
export async function generateOverview(
  config: LlmRuntimeConfig,
  analyses: PaperAnalysisResult[],
  topics: string[],
  language: OutputLanguage
): Promise<string> {
  const prompt = overviewPrompt(language, analyses, topics);

  // Two attempts: a fragment or a refused finish_reason is rare enough that a
  // fresh call almost always comes back whole, and cheap enough to spend. A
  // second bad answer becomes an error, which the digest turns into its
  // placeholder — a visibly unfinished state a later run knows to replace,
  // where a half-briefing used to ship as if it were done.
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let overview: string;
    try {
      const result = await callLlm(
        config,
        [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user }
        ],
        16000,
        { timeoutMs: OVERVIEW_TIMEOUT_MS, extraPayload: disableThinking(config.model) }
      );
      const parsed = parseJson<{ overviewSummary: string | Record<string, unknown> }>(result);
      overview =
        typeof parsed.overviewSummary === "string"
          ? parsed.overviewSummary
          : Object.values(parsed.overviewSummary)
              .map((v) => (Array.isArray(v) ? v.join("\n") : String(v)))
              .join("\n\n");
    } catch (error) {
      lastError = error;
      continue;
    }
    if (isCompleteOverview(overview, analyses.length, language)) {
      return overview;
    }
    lastError = new Error(
      `LLM returned an incomplete briefing (${overview.length} chars for ${analyses.length} papers)`
    );
  }
  throw lastError;
}
