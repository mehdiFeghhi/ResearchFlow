/**
 * Provider protocol adapters for the Agent LLM proxy.
 *
 * Hermes always speaks OpenAI Chat Completions. For native Anthropic Messages
 * and Google Gemini generateContent connections, this module translates the
 * request, non-streaming response and provider SSE stream, while preserving
 * conversation history, tool calls/results and provider-reported usage.
 *
 * Conversation history is never removed or reordered. Provider-specific
 * caching hints are additive only: Anthropic cache_control breakpoints on the
 * stable system prompt, tools and latest message; Gemini implicit caching is
 * provider-managed and reported through cachedContentTokenCount.
 */
import type { ProviderKindValue } from "@paper-viewer/core/providers";
import type { ResolvedProviderCandidate } from "./runtime";

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function textOfContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : JSON.stringify(content);
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      const record = asRecord(part);
      if (!record) return "";
      if (typeof record.text === "string") return record.text;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function openAIContentParts(content: unknown): Array<{ type: "text"; text: string } | { type: "image"; mediaType: string; data: string }> {
  if (typeof content === "string") return content.length > 0 ? [{ type: "text", text: content }] : [];
  if (!Array.isArray(content)) return content == null ? [] : [{ type: "text", text: JSON.stringify(content) }];
  const parts: Array<{ type: "text"; text: string } | { type: "image"; mediaType: string; data: string }> = [];
  for (const item of content) {
    if (typeof item === "string") {
      if (item) parts.push({ type: "text", text: item });
      continue;
    }
    const record = asRecord(item);
    if (!record) continue;
    if (record.type === "text" && typeof record.text === "string") {
      parts.push({ type: "text", text: record.text });
    } else if (record.type === "image_url") {
      const image = asRecord(record.image_url);
      const url = typeof image?.url === "string" ? image.url : typeof record.image_url === "string" ? record.image_url : "";
      const match = /^data:([^;,]+);base64,(.+)$/i.exec(url);
      if (match) parts.push({ type: "image", mediaType: match[1]!, data: match[2]! });
    } else if (typeof record.text === "string") {
      parts.push({ type: "text", text: record.text });
    }
  }
  return parts;
}

function parseToolArguments(raw: unknown): JsonRecord {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as JsonRecord;
  if (typeof raw !== "string" || raw.trim().length === 0) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return asRecord(parsed) ?? {};
  } catch {
    return {};
  }
}

type OpenAIMessage = {
  role: string;
  content: unknown;
  name?: string;
  tool_calls?: unknown;
  tool_call_id?: string;
};

function asMessages(messages: unknown): OpenAIMessage[] {
  return asArray(messages)
    .map((item) => asRecord(item))
    .filter((item): item is JsonRecord => item !== null)
    .map((record) => ({
      role: typeof record.role === "string" ? record.role : "user",
      content: record.content ?? "",
      ...(typeof record.name === "string" ? { name: record.name.slice(0, 128) } : {}),
      ...(Array.isArray(record.tool_calls)
        ? {
            tool_calls: record.tool_calls.slice(0, 64).map((call) => {
              const tool = asRecord(call) ?? {};
              const fn = asRecord(tool.function) ?? {};
              return {
                id: typeof tool.id === "string" ? tool.id : undefined,
                type: "function",
                function: {
                  name: typeof fn.name === "string" ? fn.name.slice(0, 128) : "",
                  arguments: typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments ?? {})
                }
              };
            })
          }
        : {}),
      ...(typeof record.tool_call_id === "string" ? { tool_call_id: record.tool_call_id.slice(0, 128) } : {})
    }));
}

function openAIToolsToAnthropic(tools: unknown): JsonRecord[] {
  const converted: JsonRecord[] = [];
  for (const item of asArray(tools).slice(0, 128)) {
    const record = asRecord(item);
    if (!record) continue;
    const fn = asRecord(record.function) ?? record;
    const name = typeof fn.name === "string" ? fn.name : "";
    if (!name) continue;
    const schema = asRecord(fn.parameters) ?? { type: "object", properties: {} };
    converted.push({
      name,
      ...(typeof fn.description === "string" ? { description: fn.description } : {}),
      input_schema: schema
    });
  }
  if (converted.length > 0) {
    (converted[converted.length - 1] as JsonRecord).cache_control = { type: "ephemeral" };
  }
  return converted;
}

function openAIToolChoiceToAnthropic(choice: unknown): unknown {
  if (choice === "auto") return { type: "auto" };
  if (choice === "none") return { type: "none" };
  if (choice === "required") return { type: "any" };
  const record = asRecord(choice);
  if (record?.type === "function") {
    const fn = asRecord(record.function);
    if (typeof fn?.name === "string" && fn.name) return { type: "tool", name: fn.name };
  }
  return undefined;
}

function buildAnthropicMessages(messages: unknown): { system: JsonRecord[] | undefined; messages: Array<{ role: "user" | "assistant"; content: JsonRecord[] }> } {
  const systemTexts: string[] = [];
  const out: Array<{ role: "user" | "assistant"; content: JsonRecord[] }> = [];
  const push = (role: "user" | "assistant", blocks: JsonRecord[]) => {
    if (blocks.length === 0) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const message of asMessages(messages)) {
    if (message.role === "system" || message.role === "developer") {
      const text = textOfContent(message.content);
      if (text) systemTexts.push(text);
      continue;
    }
    if (message.role === "tool") {
      const block: JsonRecord = {
        type: "tool_result",
        tool_use_id: message.tool_call_id ?? "unknown",
        content: textOfContent(message.content)
      };
      // Tool results must immediately follow the assistant tool_use turn. Put
      // them at the front of a merged user turn if one already exists.
      const last = out[out.length - 1];
      if (last && last.role === "user") last.content.unshift(block);
      else out.push({ role: "user", content: [block] });
      continue;
    }
    if (message.role === "assistant") {
      const blocks: JsonRecord[] = [];
      for (const part of openAIContentParts(message.content)) {
        if (part.type === "text") blocks.push({ type: "text", text: part.text });
      }
      for (const rawCall of asArray(message.tool_calls)) {
        const call = asRecord(rawCall);
        const fn = asRecord(call?.function);
        const name = typeof fn?.name === "string" ? fn.name : "";
        if (!name) continue;
        blocks.push({
          type: "tool_use",
          id: typeof call?.id === "string" && call.id ? call.id : `toolu_${blocks.length}`,
          name,
          input: parseToolArguments(fn?.arguments)
        });
      }
      push("assistant", blocks);
      continue;
    }
    const blocks: JsonRecord[] = [];
    for (const part of openAIContentParts(message.content)) {
      if (part.type === "text") blocks.push({ type: "text", text: part.text });
      else blocks.push({ type: "image", source: { type: "base64", media_type: part.mediaType, data: part.data } });
    }
    push("user", blocks);
  }
  const lastMessage = out[out.length - 1];
  const lastBlock = lastMessage?.content[lastMessage.content.length - 1];
  if (lastBlock && lastBlock.cache_control === undefined) {
    lastBlock.cache_control = { type: "ephemeral" };
  }
  const system =
    systemTexts.length > 0
      ? [{ type: "text", text: systemTexts.join("\n\n"), cache_control: { type: "ephemeral" } }]
      : undefined;
  return { system, messages: out };
}

function buildAnthropicRequest(input: {
  candidate: ResolvedProviderCandidate;
  baseBody: Record<string, unknown>;
  stream: boolean;
}): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const { candidate, baseBody } = input;
  const { system, messages } = buildAnthropicMessages(baseBody.messages);
  const tools = openAIToolsToAnthropic(baseBody.tools);
  const toolChoice = openAIToolChoiceToAnthropic(baseBody.tool_choice);
  const body: Record<string, unknown> = {
    model: candidate.model,
    max_tokens:
      typeof baseBody.max_tokens === "number" && Number.isFinite(baseBody.max_tokens)
        ? Math.max(1, Math.floor(baseBody.max_tokens))
        : 4096,
    messages
  };
  if (system) body.system = system;
  if (tools.length > 0) body.tools = tools;
  if (toolChoice !== undefined) body.tool_choice = toolChoice;
  if (typeof baseBody.temperature === "number") body.temperature = baseBody.temperature;
  if (typeof baseBody.top_p === "number") body.top_p = baseBody.top_p;
  if (typeof baseBody.stop === "string") body.stop_sequences = [baseBody.stop];
  else if (Array.isArray(baseBody.stop)) body.stop_sequences = baseBody.stop.filter((item): item is string => typeof item === "string");
  if (input.stream) body.stream = true;
  return {
    url: `${candidate.baseUrl.replace(/\/+$/, "")}/messages`,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": candidate.apiKey,
      "anthropic-version": "2023-06-01",
      "User-Agent": "ResearchFlow-Hermes/1.0"
    },
    body
  };
}

function anthropicStopReason(reason: unknown): string {
  switch (reason) {
    case "end_turn":
    case "stop_sequence":
    case "pause_turn":
      return "stop";
    case "tool_use":
      return "tool_calls";
    case "max_tokens":
      return "length";
    case "refusal":
      return "content_filter";
    default:
      return "stop";
  }
}

function openAIUsageFromAnthropic(raw: JsonRecord): JsonRecord {
  const input = typeof raw.input_tokens === "number" ? raw.input_tokens : 0;
  const cached = typeof raw.cache_read_input_tokens === "number" ? raw.cache_read_input_tokens : 0;
  const cacheWrite = typeof raw.cache_creation_input_tokens === "number" ? raw.cache_creation_input_tokens : 0;
  const output = typeof raw.output_tokens === "number" ? raw.output_tokens : 0;
  const prompt = input + cached + cacheWrite;
  return {
    prompt_tokens: prompt,
    completion_tokens: output,
    total_tokens: prompt + output,
    prompt_tokens_details: { cached_tokens: cached, cache_write_tokens: cacheWrite }
  };
}

function extractAnthropicUsage(raw: unknown): JsonRecord {
  const record = asRecord(raw) ?? {};
  const usage: JsonRecord = {};
  if (typeof record.input_tokens === "number") usage.input_tokens = record.input_tokens;
  if (typeof record.output_tokens === "number") usage.output_tokens = record.output_tokens;
  if (typeof record.cache_read_input_tokens === "number") usage.cache_read_input_tokens = record.cache_read_input_tokens;
  if (typeof record.cache_creation_input_tokens === "number") usage.cache_creation_input_tokens = record.cache_creation_input_tokens;
  return usage;
}

function anthropicToOpenAIResponse(json: JsonRecord, model: string): { json: JsonRecord; usage: JsonRecord } {
  const content = asArray(json.content);
  const texts: string[] = [];
  const toolCalls: JsonRecord[] = [];
  for (const block of content) {
    const record = asRecord(block);
    if (!record) continue;
    if (record.type === "text" && typeof record.text === "string") texts.push(record.text);
    if (record.type === "tool_use") {
      toolCalls.push({
        id: typeof record.id === "string" ? record.id : `toolu_${toolCalls.length}`,
        type: "function",
        function: {
          name: typeof record.name === "string" ? record.name : "tool",
          arguments: JSON.stringify(record.input ?? {})
        }
      });
    }
  }
  const rawUsage = extractAnthropicUsage(json.usage);
  const message: JsonRecord = {
    role: "assistant",
    content: texts.length > 0 ? texts.join("") : toolCalls.length > 0 ? null : ""
  };
  if (toolCalls.length > 0) message.tool_calls = toolCalls;
  return {
    json: {
      id: typeof json.id === "string" ? json.id : `chatcmpl_${Date.now()}`,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, message, finish_reason: anthropicStopReason(json.stop_reason) }],
      usage: openAIUsageFromAnthropic(rawUsage)
    },
    usage: rawUsage
  };
}

type SseHelpers = {
  emit: (payload: unknown) => void;
  raw: (line: string) => void;
};

async function readSseStream(
  source: ReadableStream<Uint8Array>,
  onEvent: (eventName: string | null, dataLines: string[], helpers: SseHelpers) => Promise<void> | void,
  helpers: SseHelpers
): Promise<void> {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const processBlock = async (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName: string | null = null;
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length > 0 || eventName) await onEvent(eventName, dataLines, helpers);
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (block.trim()) await processBlock(block);
        boundary = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, "\n");
    if (buffer.trim()) await processBlock(buffer);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // reader already released
    }
  }
}

function createSseEncoder() {
  const encoder = new TextEncoder();
  return {
    encode: (payload: unknown) => encoder.encode(`data: ${typeof payload === "string" ? payload : JSON.stringify(payload)}\n\n`),
    raw: (text: string) => encoder.encode(text)
  };
}

function transformAnthropicStream(input: {
  candidate: ResolvedProviderCandidate;
  source: ReadableStream<Uint8Array>;
  onUsage: (usage: unknown) => Promise<void> | void;
}): ReadableStream<Uint8Array> {
  const encoder = createSseEncoder();
  const created = Math.floor(Date.now() / 1000);
  const model = input.candidate.model;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let id = `chatcmpl_${Date.now()}`;
      let started = false;
      let finished = false;
      let finishReason = "stop";
      let toolIndex = 0;
      const blockToolIndex = new Map<number, number>();
      const rawUsage: JsonRecord = {};
      const emitChunk = (delta: JsonRecord, finish: string | null = null) => {
        if (finished) return;
        controller.enqueue(
          encoder.encode({
            id,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [{ index: 0, delta, finish_reason: finish }]
          })
        );
      };
      const startedRole = () => {
        if (started) return;
        started = true;
        emitChunk({ role: "assistant", content: "" });
      };
      const finishAll = async () => {
        if (finished) return;
        startedRole();
        emitChunk({}, finishReason);
        finished = true;
        controller.enqueue(
          encoder.encode({
            id,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [],
            usage: openAIUsageFromAnthropic(rawUsage)
          })
        );
        controller.enqueue(encoder.raw("data: [DONE]\n\n"));
        if (Object.keys(rawUsage).length > 0) {
          try {
            await input.onUsage(rawUsage);
          } catch {
            // Usage accounting failures never terminate the client stream.
          }
        }
        controller.close();
      };
      try {
        await readSseStream(
          input.source,
          async (eventName, dataLines) => {
            for (const line of dataLines) {
              if (!line || line === "[DONE]") continue;
              let payload: JsonRecord;
              try {
                payload = asRecord(JSON.parse(line)) ?? {};
              } catch {
                continue;
              }
              const type = typeof payload.type === "string" ? payload.type : eventName;
              if (type === "message_start") {
                const message = asRecord(payload.message);
                if (typeof message?.id === "string") id = message.id;
                const usage = asRecord(message?.usage);
                if (usage) Object.assign(rawUsage, extractAnthropicUsage(usage));
                startedRole();
              } else if (type === "content_block_start") {
                startedRole();
                const index = typeof payload.index === "number" ? payload.index : 0;
                const block = asRecord(payload.content_block);
                if (block?.type === "text" && typeof block.text === "string" && block.text.length > 0) {
                  emitChunk({ content: block.text });
                } else if (block?.type === "tool_use") {
                  const mapped = toolIndex;
                  toolIndex += 1;
                  blockToolIndex.set(index, mapped);
                  emitChunk({
                    tool_calls: [
                      {
                        index: mapped,
                        id: typeof block.id === "string" ? block.id : `toolu_${mapped}`,
                        type: "function",
                        function: { name: typeof block.name === "string" ? block.name : "tool", arguments: "" }
                      }
                    ]
                  });
                }
              } else if (type === "content_block_delta") {
                const index = typeof payload.index === "number" ? payload.index : 0;
                const delta = asRecord(payload.delta);
                if (delta?.type === "text_delta" && typeof delta.text === "string") {
                  emitChunk({ content: delta.text });
                } else if (delta?.type === "input_json_delta" && typeof delta.partial_json === "string") {
                  const mapped = blockToolIndex.get(index);
                  if (mapped !== undefined) {
                    emitChunk({ tool_calls: [{ index: mapped, function: { arguments: delta.partial_json } }] });
                  }
                }
              } else if (type === "message_delta") {
                const delta = asRecord(payload.delta);
                if (delta?.stop_reason) finishReason = anthropicStopReason(delta.stop_reason);
                const usage = asRecord(payload.usage);
                if (usage) {
                  const extracted = extractAnthropicUsage(usage);
                  Object.assign(rawUsage, extracted);
                }
              } else if (type === "message_stop") {
                await finishAll();
                return;
              } else if (type === "error") {
                controller.error(new Error("Provider stream error"));
                return;
              }
            }
          },
          {
            emit: () => undefined,
            raw: () => undefined
          }
        );
        if (!finished) await finishAll();
      } catch {
        if (!finished) {
          finished = true;
          try {
            controller.error(new Error("Provider stream failed"));
          } catch {
            // stream already closed/errored
          }
        }
      }
    }
  });
}

function geminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(geminiSchema);
  const record = asRecord(schema);
  if (!record) return schema;
  const allowed = new Set([
    "type",
    "description",
    "properties",
    "required",
    "items",
    "enum",
    "nullable",
    "format",
    "minimum",
    "maximum",
    "minItems",
    "maxItems",
    "anyOf"
  ]);
  const out: JsonRecord = {};
  for (const [key, value] of Object.entries(record)) {
    if (!allowed.has(key)) continue;
    if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
      const props: JsonRecord = {};
      for (const [prop, def] of Object.entries(value as JsonRecord)) props[prop] = geminiSchema(def);
      out.properties = props;
    } else if (key === "items" || key === "anyOf") {
      out[key] = geminiSchema(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function buildGeminiRequest(input: {
  candidate: ResolvedProviderCandidate;
  baseBody: Record<string, unknown>;
  stream: boolean;
}): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const systemTexts: string[] = [];
  const contents: Array<{ role: "user" | "model"; parts: JsonRecord[] }> = [];
  const toolNamesById = new Map<string, string>();
  const push = (role: "user" | "model", parts: JsonRecord[]) => {
    if (parts.length === 0) return;
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  };
  for (const message of asMessages(input.baseBody.messages)) {
    if (message.role === "system" || message.role === "developer") {
      const text = textOfContent(message.content);
      if (text) systemTexts.push(text);
      continue;
    }
    if (message.role === "tool") {
      const name = toolNamesById.get(message.tool_call_id ?? "") ?? message.name ?? "tool";
      push("user", [
        {
          functionResponse: {
            name,
            response: { result: textOfContent(message.content) }
          }
        }
      ]);
      continue;
    }
    if (message.role === "assistant") {
      const parts: JsonRecord[] = [];
      for (const part of openAIContentParts(message.content)) {
        if (part.type === "text") parts.push({ text: part.text });
      }
      for (const rawCall of asArray(message.tool_calls)) {
        const call = asRecord(rawCall);
        const fn = asRecord(call?.function);
        const name = typeof fn?.name === "string" ? fn.name : "";
        if (!name) continue;
        if (typeof call?.id === "string") toolNamesById.set(call.id, name);
        parts.push({ functionCall: { name, args: parseToolArguments(fn?.arguments) } });
      }
      push("model", parts);
      continue;
    }
    push(
      "user",
      openAIContentParts(message.content).map((part) =>
        part.type === "text"
          ? { text: part.text }
          : { inlineData: { mimeType: part.mediaType, data: part.data } }
      )
    );
  }

  const functionDeclarations: JsonRecord[] = [];
  for (const rawTool of asArray(input.baseBody.tools).slice(0, 128)) {
    const tool = asRecord(rawTool);
    if (!tool) continue;
    const fn = asRecord(tool.function) ?? tool;
    const name = typeof fn.name === "string" ? fn.name : "";
    if (!name) continue;
    const declaration: JsonRecord = {
      name,
      ...(typeof fn.description === "string" ? { description: fn.description } : {})
    };
    const parameters = asRecord(fn.parameters);
    if (parameters) declaration.parameters = geminiSchema(parameters);
    functionDeclarations.push(declaration);
  }

  const body: Record<string, unknown> = {
    contents,
    ...(systemTexts.length > 0 ? { systemInstruction: { parts: [{ text: systemTexts.join("\n\n") }] } } : {})
  };
  if (functionDeclarations.length > 0) {
    body.tools = [{ functionDeclarations }];
    const choice = input.baseBody.tool_choice;
    if (choice === "auto") {
      body.toolConfig = { functionCallingConfig: { mode: "AUTO" } };
    } else if (choice === "none") {
      body.toolConfig = { functionCallingConfig: { mode: "NONE" } };
    } else if (choice === "required") {
      body.toolConfig = { functionCallingConfig: { mode: "ANY" } };
    } else {
      const record = asRecord(choice);
      const fn = record?.type === "function" ? asRecord(record.function) : null;
      if (typeof fn?.name === "string" && fn.name) {
        body.toolConfig = { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [fn.name] } };
      }
    }
  }
  const generationConfig: Record<string, unknown> = {};
  if (typeof input.baseBody.max_tokens === "number" && Number.isFinite(input.baseBody.max_tokens)) {
    generationConfig.maxOutputTokens = Math.max(1, Math.floor(input.baseBody.max_tokens));
  }
  if (typeof input.baseBody.temperature === "number") generationConfig.temperature = input.baseBody.temperature;
  if (typeof input.baseBody.top_p === "number") generationConfig.topP = input.baseBody.top_p;
  if (typeof input.baseBody.stop === "string") generationConfig.stopSequences = [input.baseBody.stop];
  else if (Array.isArray(input.baseBody.stop)) {
    generationConfig.stopSequences = input.baseBody.stop.filter((item): item is string => typeof item === "string");
  }
  const responseFormat = asRecord(input.baseBody.response_format);
  if (responseFormat?.type === "json_object") generationConfig.responseMimeType = "application/json";
  if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig;

  const model = input.candidate.model.replace(/^models\//, "");
  const base = input.candidate.baseUrl.replace(/\/+$/, "");
  const suffix = input.stream ? `:streamGenerateContent?alt=sse` : `:generateContent`;
  return {
    url: `${base}/models/${encodeURIComponent(model)}${suffix}`,
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": input.candidate.apiKey,
      "User-Agent": "ResearchFlow-Hermes/1.0"
    },
    body
  };
}

function geminiFinishReason(reason: unknown): string {
  switch (reason) {
    case "MAX_TOKENS":
      return "length";
    case "SAFETY":
    case "RECITATION":
    case "BLOCKLIST":
    case "PROHIBITED_CONTENT":
    case "SPII":
      return "content_filter";
    default:
      return "stop";
  }
}

function openAIUsageFromGemini(raw: JsonRecord): JsonRecord {
  const prompt = typeof raw.promptTokenCount === "number" ? raw.promptTokenCount : 0;
  const output = typeof raw.candidatesTokenCount === "number" ? raw.candidatesTokenCount : 0;
  const cached = typeof raw.cachedContentTokenCount === "number" ? raw.cachedContentTokenCount : 0;
  const total = typeof raw.totalTokenCount === "number" ? raw.totalTokenCount : prompt + output;
  return {
    prompt_tokens: prompt,
    completion_tokens: output,
    total_tokens: total,
    prompt_tokens_details: { cached_tokens: cached }
  };
}

function extractGeminiUsage(raw: unknown): JsonRecord {
  const record = asRecord(raw) ?? {};
  const usage: JsonRecord = {};
  for (const key of [
    "promptTokenCount",
    "candidatesTokenCount",
    "totalTokenCount",
    "cachedContentTokenCount",
    "thoughtsTokenCount"
  ]) {
    if (typeof record[key] === "number") usage[key] = record[key];
  }
  return usage;
}

function geminiToOpenAIResponse(json: JsonRecord, model: string): { json: JsonRecord; usage: JsonRecord } {
  const candidates = asArray(json.candidates);
  const first = asRecord(candidates[0]);
  const content = asRecord(first?.content);
  const parts = asArray(content?.parts);
  const texts: string[] = [];
  const toolCalls: JsonRecord[] = [];
  for (const part of parts) {
    const record = asRecord(part);
    if (!record) continue;
    if (typeof record.text === "string") texts.push(record.text);
    const call = asRecord(record.functionCall);
    if (call && typeof call.name === "string") {
      toolCalls.push({
        id: `call_${toolCalls.length}_${Date.now().toString(36)}`,
        type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) }
      });
    }
  }
  const rawUsage = extractGeminiUsage(json.usageMetadata);
  const message: JsonRecord = {
    role: "assistant",
    content: texts.length > 0 ? texts.join("") : toolCalls.length > 0 ? null : ""
  };
  if (toolCalls.length > 0) message.tool_calls = toolCalls;
  return {
    json: {
      id: typeof json.responseId === "string" ? json.responseId : `chatcmpl_${Date.now()}`,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: typeof json.modelVersion === "string" ? json.modelVersion : model,
      choices: [{ index: 0, message, finish_reason: geminiFinishReason(first?.finishReason) }],
      usage: openAIUsageFromGemini(rawUsage)
    },
    usage: rawUsage
  };
}

function transformGeminiStream(input: {
  candidate: ResolvedProviderCandidate;
  source: ReadableStream<Uint8Array>;
  onUsage: (usage: unknown) => Promise<void> | void;
}): ReadableStream<Uint8Array> {
  const encoder = createSseEncoder();
  const created = Math.floor(Date.now() / 1000);
  const model = input.candidate.model;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let id = `chatcmpl_${Date.now()}`;
      let started = false;
      let finished = false;
      let finishReason = "stop";
      let toolIndex = 0;
      const rawUsage: JsonRecord = {};
      const emitChunk = (delta: JsonRecord, finish: string | null = null) => {
        if (finished) return;
        controller.enqueue(
          encoder.encode({
            id,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [{ index: 0, delta, finish_reason: finish }]
          })
        );
      };
      const startedRole = () => {
        if (started) return;
        started = true;
        emitChunk({ role: "assistant", content: "" });
      };
      const finishAll = async () => {
        if (finished) return;
        startedRole();
        emitChunk({}, finishReason);
        finished = true;
        controller.enqueue(
          encoder.encode({
            id,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [],
            usage: openAIUsageFromGemini(rawUsage)
          })
        );
        controller.enqueue(encoder.raw("data: [DONE]\n\n"));
        if (Object.keys(rawUsage).length > 0) {
          try {
            await input.onUsage(rawUsage);
          } catch {
            // Usage accounting failures never terminate the client stream.
          }
        }
        controller.close();
      };
      try {
        await readSseStream(
          input.source,
          async (_eventName, dataLines) => {
            for (const line of dataLines) {
              if (!line || line === "[DONE]") continue;
              let payload: JsonRecord;
              try {
                payload = asRecord(JSON.parse(line)) ?? {};
              } catch {
                continue;
              }
              if (payload.error) {
                controller.error(new Error("Provider stream error"));
                return;
              }
              if (typeof payload.responseId === "string") id = payload.responseId;
              const usage = payload.usageMetadata;
              if (usage) Object.assign(rawUsage, extractGeminiUsage(usage));
              const candidate = asRecord(asArray(payload.candidates)[0]);
              if (!candidate) continue;
              startedRole();
              const parts = asArray(asRecord(candidate.content)?.parts);
              for (const part of parts) {
                const record = asRecord(part);
                if (!record) continue;
                if (typeof record.text === "string" && record.text.length > 0) {
                  emitChunk({ content: record.text });
                }
                const call = asRecord(record.functionCall);
                if (call && typeof call.name === "string") {
                  const mapped = toolIndex;
                  toolIndex += 1;
                  emitChunk({
                    tool_calls: [
                      {
                        index: mapped,
                        id: `call_${mapped}_${Date.now().toString(36)}`,
                        type: "function",
                        function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) }
                      }
                    ]
                  });
                }
              }
              if (candidate.finishReason) finishReason = geminiFinishReason(candidate.finishReason);
            }
          },
          { emit: () => undefined, raw: () => undefined }
        );
        if (!finished) await finishAll();
      } catch {
        if (!finished) {
          finished = true;
          try {
            controller.error(new Error("Provider stream failed"));
          } catch {
            // already closed
          }
        }
      }
    }
  });
}

const CACHE_TOP_LEVEL_MODELS = /(claude|anthropic\/|gemini|google\/)/i;
const STREAM_USAGE_PROVIDERS = new Set<ProviderKindValue>([
  "OPENAI",
  "OPENCODE_GO",
  "OPENCODE_ZEN",
  "OPENROUTER",
  "DEEPSEEK"
]);

/**
 * OpenAI-compatible request shaping. Conversation history is untouched; only
 * provider-specific cache/routing hints and streaming usage opt-in are added.
 */
export function buildProviderRequest(input: {
  candidate: ResolvedProviderCandidate;
  baseBody: Record<string, unknown>;
  sessionKey: string;
  stream: boolean;
}): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const { candidate, sessionKey, stream } = input;
  const url = `${candidate.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "ResearchFlow-Hermes/1.0"
  };
  if (candidate.apiKey) headers.Authorization = `Bearer ${candidate.apiKey}`;
  const body: Record<string, unknown> = { ...input.baseBody, model: candidate.model };

  if (stream && STREAM_USAGE_PROVIDERS.has(candidate.provider)) {
    const existing = body.stream_options;
    body.stream_options = {
      ...(existing && typeof existing === "object" && !Array.isArray(existing) ? (existing as Record<string, unknown>) : {}),
      include_usage: true
    };
  }

  if (candidate.provider === "OPENROUTER") {
    headers["x-session-id"] = sessionKey;
    headers["HTTP-Referer"] = process.env.APP_URL ?? "http://localhost:3000";
    headers["X-OpenRouter-Title"] = "ResearchFlow";
    body.session_id = sessionKey;
    const model = typeof body.model === "string" ? body.model : candidate.model;
    if (CACHE_TOP_LEVEL_MODELS.test(model)) {
      body.cache_control = { type: "ephemeral" };
    }
  } else if (candidate.provider === "OPENCODE_GO" || candidate.provider === "OPENCODE_ZEN") {
    headers["x-opencode-session"] = sessionKey;
    headers["User-Agent"] = `ResearchFlow-Hermes/1.0 (${candidate.provider === "OPENCODE_GO" ? "Go" : "Console"})`;
  } else if (candidate.provider === "OPENAI") {
    body.prompt_cache_key = sessionKey;
  } else if (candidate.requiresSessionHeader === "x-opencode-session") {
    headers["x-opencode-session"] = sessionKey;
  } else if (candidate.requiresSessionHeader === "x-session-id") {
    headers["x-session-id"] = sessionKey;
  }

  return { url, headers, body };
}

/** Build the upstream HTTP request for any executable provider protocol. */
export function buildUpstreamHttpRequest(input: {
  candidate: ResolvedProviderCandidate;
  baseBody: Record<string, unknown>;
  sessionKey: string;
  stream: boolean;
}): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  if (input.candidate.provider === "ANTHROPIC") {
    return buildAnthropicRequest({ candidate: input.candidate, baseBody: input.baseBody, stream: input.stream });
  }
  if (input.candidate.provider === "GEMINI") {
    return buildGeminiRequest({ candidate: input.candidate, baseBody: input.baseBody, stream: input.stream });
  }
  return buildProviderRequest(input);
}

/** Convert a native non-streaming provider response to OpenAI shape + raw usage. */
export function normalizeProviderNonStreamResponse(input: {
  candidate: ResolvedProviderCandidate;
  json: unknown;
}): { json: unknown; usage: unknown } {
  const record = asRecord(input.json) ?? {};
  if (input.candidate.provider === "ANTHROPIC") {
    const converted = anthropicToOpenAIResponse(record, input.candidate.model);
    return { json: converted.json, usage: converted.usage };
  }
  if (input.candidate.provider === "GEMINI") {
    const converted = geminiToOpenAIResponse(record, input.candidate.model);
    return { json: converted.json, usage: converted.usage };
  }
  return { json: input.json, usage: record.usage };
}

/**
 * Convert a native streaming provider response to OpenAI SSE chunks. Returns
 * null for OpenAI-compatible providers, where the proxy streams bytes directly.
 */
export function transformProviderStream(input: {
  candidate: ResolvedProviderCandidate;
  source: ReadableStream<Uint8Array>;
  onUsage: (usage: unknown) => Promise<void> | void;
}): ReadableStream<Uint8Array> | null {
  if (input.candidate.provider === "ANTHROPIC") {
    return transformAnthropicStream({ candidate: input.candidate, source: input.source, onUsage: input.onUsage });
  }
  if (input.candidate.provider === "GEMINI") {
    return transformGeminiStream({ candidate: input.candidate, source: input.source, onUsage: input.onUsage });
  }
  return null;
}
