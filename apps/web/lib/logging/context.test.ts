import { describe, expect, it } from "vitest";
import {
  getLogContext,
  requestContextFromHeaders,
  runWithLogContext,
  updateLogContext
} from "./context";
import { formatTraceParent, parseTraceParent } from "./ids";

const headers = (values: Record<string, string>) => ({
  get(name: string) {
    return values[name] ?? null;
  }
});

describe("correlation context", () => {
  it("keeps concurrent async scopes isolated", async () => {
    const read = (requestId: string) =>
      runWithLogContext({ requestId, traceId: "a".repeat(32) }, async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        updateLogContext({ workspaceId: `w-${requestId}` });
        return { ...getLogContext() };
      });

    const [first, second] = await Promise.all([read("one"), read("two")]);
    expect(first).toMatchObject({ requestId: "one", workspaceId: "w-one" });
    expect(second).toMatchObject({ requestId: "two", workspaceId: "w-two" });
  });

  it("does not mutate a scope when called outside one", () => {
    expect(updateLogContext({ userId: "u1" })).toBe(false);
    expect(getLogContext()).toEqual({});
  });

  it("reuses a valid W3C traceparent and a safe request id", () => {
    const traceId = "0123456789abcdef0123456789abcdef";
    const spanId = "0123456789abcdef";
    const context = requestContextFromHeaders(
      headers({
        traceparent: formatTraceParent(traceId, spanId),
        "x-request-id": "req_client-supplied"
      })
    );
    expect(context.traceId).toBe(traceId);
    expect(context.requestId).toBe("req_client-supplied");
    expect(context.spanId).toMatch(/^[0-9a-f]{16}$/);
  });

  it("generates ids and ignores unsafe or malformed inbound values", () => {
    const context = requestContextFromHeaders(
      headers({
        traceparent: "00-not-a-trace-id-0123456789abcdef-01",
        "x-request-id": "contains spaces and is too long"
      })
    );
    expect(context.requestId).toMatch(/^req_[0-9a-f]{24}$/);
    expect(context.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(context.spanId).toMatch(/^[0-9a-f]{16}$/);
  });

  it("parses only well-formed traceparent values", () => {
    const traceId = "0123456789abcdef0123456789abcdef";
    const spanId = "0123456789abcdef";
    expect(parseTraceParent(formatTraceParent(traceId, spanId))).toEqual({ traceId, spanId });
    expect(parseTraceParent("not-a-traceparent")).toBeNull();
    expect(parseTraceParent(`00-${"0".repeat(32)}-${spanId}-01`)).toBeNull();
  });
});
