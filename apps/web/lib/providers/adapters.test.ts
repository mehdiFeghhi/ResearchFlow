import { describe, expect, it } from "vitest";
import type { ResolvedProviderCandidate } from "./runtime";
import {
  buildProviderRequest,
  buildUpstreamHttpRequest,
  normalizeProviderNonStreamResponse,
  transformProviderStream
} from "./adapters";

function candidate(overrides: Partial<ResolvedProviderCandidate>): ResolvedProviderCandidate {
  return {
    connectionId: "c1",
    provider: "ANTHROPIC",
    providerLabel: "Anthropic",
    source: "personal",
    ownerType: "USER",
    baseUrl: "https://api.anthropic.com/v1",
    model: "claude-sonnet-4-5",
    apiKey: "sk-ant-test",
    cacheMode: "explicit-blocks",
    requiresSessionHeader: null,
    requiresUserAgent: false,
    localEndpoint: false,
    ...overrides
  };
}

function sseStream(events: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(event));
      controller.close();
    }
  });
}

async function readStreamText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

describe("Anthropic Messages adapter", () => {
  it("preserves history and tool turns, adds cache breakpoints and native auth headers", () => {
    const request = buildUpstreamHttpRequest({
      candidate: candidate({}),
      baseBody: {
        model: "ignored",
        stream: false,
        max_tokens: 1000,
        messages: [
          { role: "system", content: "Stable system prompt" },
          { role: "user", content: "Question one" },
          {
            role: "assistant",
            content: "Calling a tool",
            tool_calls: [
              { id: "call_1", type: "function", function: { name: "research.get_paper", arguments: '{"paperId":"p1"}' } }
            ]
          },
          { role: "tool", tool_call_id: "call_1", name: "research.get_paper", content: "Paper result" },
          { role: "user", content: "Question two" }
        ],
        tools: [
          {
            type: "function",
            function: {
              name: "research.get_paper",
              description: "Read a paper",
              parameters: { type: "object", properties: { paperId: { type: "string" } }, required: ["paperId"] }
            }
          }
        ],
        tool_choice: "auto"
      },
      sessionKey: "rf_session",
      stream: false
    });
    expect(request.url).toBe("https://api.anthropic.com/v1/messages");
    expect(request.headers["x-api-key"]).toBe("sk-ant-test");
    expect(request.headers["anthropic-version"]).toBe("2023-06-01");
    expect(request.headers.Authorization).toBeUndefined();
    expect(request.body.model).toBe("claude-sonnet-4-5");
    expect(request.body.max_tokens).toBe(1000);
    const system = request.body.system as Array<Record<string, unknown>>;
    expect(system[0]).toMatchObject({ type: "text", text: "Stable system prompt", cache_control: { type: "ephemeral" } });
    const messages = request.body.messages as Array<{ role: string; content: Array<Record<string, unknown>> }>;
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(messages[0]!.content[0]).toEqual({ type: "text", text: "Question one" });
    expect(messages[1]!.content[1]).toMatchObject({ type: "tool_use", id: "call_1", name: "research.get_paper", input: { paperId: "p1" } });
    expect(messages[2]!.content[0]).toMatchObject({ type: "tool_result", tool_use_id: "call_1", content: "Paper result" });
    expect(messages[2]!.content[1]).toEqual({
      type: "text",
      text: "Question two",
      cache_control: { type: "ephemeral" }
    });
    const tools = request.body.tools as Array<Record<string, unknown>>;
    expect(tools[0]).toMatchObject({ name: "research.get_paper", cache_control: { type: "ephemeral" } });
    expect(request.body.tool_choice).toEqual({ type: "auto" });
  });

  it("converts a non-streaming Messages response and keeps raw cache usage", () => {
    const result = normalizeProviderNonStreamResponse({
      candidate: candidate({}),
      json: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-4-5",
        content: [
          { type: "text", text: "Answer" },
          { type: "tool_use", id: "toolu_1", name: "research.get_paper", input: { paperId: "p1" } }
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 100, cache_read_input_tokens: 800, cache_creation_input_tokens: 50, output_tokens: 40 }
      }
    });
    const json = result.json as { choices: Array<{ message: Record<string, unknown>; finish_reason: string }>; usage: Record<string, unknown> };
    expect(json.choices[0]!.finish_reason).toBe("tool_calls");
    expect(json.choices[0]!.message.content).toBe("Answer");
    expect(json.choices[0]!.message.tool_calls).toEqual([
      { id: "toolu_1", type: "function", function: { name: "research.get_paper", arguments: '{"paperId":"p1"}' } }
    ]);
    expect(json.usage.prompt_tokens).toBe(950);
    expect(json.usage.prompt_tokens_details).toEqual({ cached_tokens: 800, cache_write_tokens: 50 });
    expect(result.usage).toEqual({
      input_tokens: 100,
      output_tokens: 40,
      cache_read_input_tokens: 800,
      cache_creation_input_tokens: 50
    });
  });

  it("streams text and tool-use deltas as OpenAI SSE and reports usage once", async () => {
    const events = [
      'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_s","usage":{"input_tokens":50,"cache_read_input_tokens":400,"cache_creation_input_tokens":10,"output_tokens":1}}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hel"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"lo"}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_2","name":"research.get_paper","input":{}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"paperId\\":"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"p1\\"}"}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":25}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n'
    ];
    const usages: unknown[] = [];
    const stream = transformProviderStream({
      candidate: candidate({}),
      source: sseStream(events),
      onUsage: (usage) => {
        usages.push(usage);
      }
    });
    expect(stream).not.toBeNull();
    const text = await readStreamText(stream!);
    expect(text).toContain('"content":"Hel"');
    expect(text).toContain('"content":"lo"');
    expect(text).toContain('"tool_calls":[{"index":0,"id":"toolu_2"');
    expect(text).toContain('"arguments":"{\\"paperId\\":"');
    expect(text).toContain('"finish_reason":"tool_calls"');
    expect(text).toContain("data: [DONE]");
    expect(usages).toHaveLength(1);
    expect(usages[0]).toEqual({
      input_tokens: 50,
      output_tokens: 25,
      cache_read_input_tokens: 400,
      cache_creation_input_tokens: 10
    });
  });
});

describe("Gemini generateContent adapter", () => {
  const gemini = candidate({
    provider: "GEMINI",
    providerLabel: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-flash",
    apiKey: "gemini-key",
    cacheMode: "automatic"
  });

  it("builds systemInstruction, contents, tools and generationConfig with x-goog-api-key", () => {
    const request = buildUpstreamHttpRequest({
      candidate: gemini,
      baseBody: {
        model: "ignored",
        stream: true,
        max_tokens: 500,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Stable system" },
          { role: "user", content: "First" },
          {
            role: "assistant",
            content: "",
            tool_calls: [{ id: "call_a", type: "function", function: { name: "research.get_paper", arguments: '{"paperId":"p9"}' } }]
          },
          { role: "tool", tool_call_id: "call_a", content: "Result body" },
          { role: "user", content: "Second" }
        ],
        tools: [{ type: "function", function: { name: "research.get_paper", parameters: { type: "object", additionalProperties: false, properties: { paperId: { type: "string" } } } } }]
      },
      sessionKey: "rf",
      stream: true
    });
    expect(request.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse"
    );
    expect(request.headers["x-goog-api-key"]).toBe("gemini-key");
    expect(request.headers.Authorization).toBeUndefined();
    expect(request.body.systemInstruction).toEqual({ parts: [{ text: "Stable system" }] });
    const contents = request.body.contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    expect(contents.map((c) => c.role)).toEqual(["user", "model", "user"]);
    expect(contents[1]!.parts[0]).toEqual({ functionCall: { name: "research.get_paper", args: { paperId: "p9" } } });
    expect(contents[2]!.parts[0]).toEqual({ functionResponse: { name: "research.get_paper", response: { result: "Result body" } } });
    expect(contents[2]!.parts[1]).toEqual({ text: "Second" });
    const tools = request.body.tools as Array<{ functionDeclarations: Array<Record<string, unknown>> }>;
    expect(tools[0]!.functionDeclarations[0]!.name).toBe("research.get_paper");
    expect(tools[0]!.functionDeclarations[0]!.parameters).toEqual({ type: "object", properties: { paperId: { type: "string" } } });
    expect(request.body.generationConfig).toMatchObject({
      maxOutputTokens: 500,
      temperature: 0.2,
      responseMimeType: "application/json"
    });
  });

  it("converts a non-streaming response and usageMetadata including cached tokens", () => {
    const result = normalizeProviderNonStreamResponse({
      candidate: gemini,
      json: {
        responseId: "resp_1",
        modelVersion: "gemini-2.5-flash",
        candidates: [
          {
            content: { role: "model", parts: [{ text: "Hi " }, { text: "there" }, { functionCall: { name: "research.search_website", args: { query: "x" } } }] },
            finishReason: "STOP"
          }
        ],
        usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 30, cachedContentTokenCount: 600, totalTokenCount: 930 }
      }
    });
    const json = result.json as { choices: Array<{ message: Record<string, unknown>; finish_reason: string }>; usage: Record<string, unknown> };
    expect(json.choices[0]!.message.content).toBe("Hi there");
    expect(json.choices[0]!.message.tool_calls).toHaveLength(1);
    expect(json.choices[0]!.finish_reason).toBe("stop");
    expect(json.usage).toMatchObject({
      prompt_tokens: 900,
      completion_tokens: 30,
      total_tokens: 930,
      prompt_tokens_details: { cached_tokens: 600 }
    });
    expect(result.usage).toEqual({ promptTokenCount: 900, candidatesTokenCount: 30, totalTokenCount: 930, cachedContentTokenCount: 600 });
  });

  it("transforms Gemini SSE chunks and reports usage once", async () => {
    const events = [
      'data: {"responseId":"r1","candidates":[{"content":{"role":"model","parts":[{"text":"Hello"}]}}]}\n\n',
      'data: {"responseId":"r1","candidates":[{"content":{"role":"model","parts":[{"text":" world"}]}}]}\n\n',
      'data: {"responseId":"r1","candidates":[{"content":{"role":"model","parts":[]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":100,"candidatesTokenCount":12,"cachedContentTokenCount":70,"totalTokenCount":112}}\n\n'
    ];
    const usages: unknown[] = [];
    const stream = transformProviderStream({
      candidate: gemini,
      source: sseStream(events),
      onUsage: (usage) => {
        usages.push(usage);
      }
    });
    const text = await readStreamText(stream!);
    expect(text).toContain('"content":"Hello"');
    expect(text).toContain('"content":" world"');
    expect(text).toContain('"finish_reason":"stop"');
    expect(text).toContain('"cached_tokens":70');
    expect(text).toContain("data: [DONE]");
    expect(usages).toEqual([
      { promptTokenCount: 100, candidatesTokenCount: 12, totalTokenCount: 112, cachedContentTokenCount: 70 }
    ]);
  });
});

describe("OpenAI-compatible adapter selection", () => {
  it("still uses /chat/completions with bearer auth", () => {
    const request = buildUpstreamHttpRequest({
      candidate: candidate({
        provider: "OPENAI",
        providerLabel: "OpenAI",
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-4o-mini",
        apiKey: "sk-test",
        cacheMode: "automatic"
      }),
      baseBody: { model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }], stream: true },
      sessionKey: "rf_key",
      stream: true
    });
    expect(request.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(request.headers.Authorization).toBe("Bearer sk-test");
    expect(request.body.prompt_cache_key).toBe("rf_key");
    expect(buildProviderRequest({ candidate: candidate({ provider: "OPENAI", baseUrl: "https://api.openai.com/v1", apiKey: "k", requiresSessionHeader: null, cacheMode: "automatic", providerLabel: "OpenAI" }), baseBody: { messages: [] }, sessionKey: "rf", stream: false }).url).toBe(
      "https://api.openai.com/v1/chat/completions"
    );
  });

  it("returns null stream transform for OpenAI-compatible providers", () => {
    expect(
      transformProviderStream({
        candidate: candidate({ provider: "OPENAI", baseUrl: "https://api.openai.com/v1", requiresSessionHeader: null, cacheMode: "automatic", providerLabel: "OpenAI" }),
        source: sseStream([]),
        onUsage: () => undefined
      })
    ).toBeNull();
  });
});
