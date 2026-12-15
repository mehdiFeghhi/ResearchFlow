import { describe, expect, it } from "vitest";
import { parseChatBody } from "./llm-proxy";

describe("LLM proxy request parsing", () => {
  it("preserves tool_calls, tool_call_id, name and content parts across turns", () => {
    const parsed = parseChatBody({
      stream: true,
      max_tokens: 500000,
      messages: [
        { role: "system", content: "sys" },
        { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "tool", arguments: "{}" } }] },
        { role: "tool", tool_call_id: "c1", name: "tool", content: "result" },
        { role: "user", content: [{ type: "text", text: "next" }] }
      ],
      tools: [{ type: "function", function: { name: "tool" } }],
      temperature: 0.3,
      model: "override"
    });
    expect(parsed.stream).toBe(true);
    expect(parsed.maxTokens).toBe(32_000);
    expect(parsed.messages[1]).toMatchObject({ role: "assistant", tool_calls: [{ id: "c1" }] });
    expect(parsed.messages[2]).toMatchObject({ role: "tool", tool_call_id: "c1", name: "tool" });
    expect(parsed.messages[3]!.content).toEqual([{ type: "text", text: "next" }]);
    expect(parsed.passthrough).toEqual({ tools: [{ type: "function", function: { name: "tool" } }], temperature: 0.3 });
    expect(parsed.passthrough.model).toBeUndefined();
  });

  it("rejects provider overrides and invalid messages", () => {
    expect(() => parseChatBody({ messages: [{ role: "user", content: "x" }], base_url: "https://evil" })).toThrow();
    expect(() => parseChatBody({ messages: [] })).toThrow();
    expect(() => parseChatBody({ messages: [{ role: "", content: "x" }] })).toThrow();
  });
});
