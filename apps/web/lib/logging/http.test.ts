import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withRequestLogging } from "./http";
import { setLogSinkForTests } from "./sink";
import type { LogRecord } from "./types";

let records: LogRecord[] = [];

beforeEach(() => {
  records = [];
  setLogSinkForTests((record) => records.push(record));
  Object.assign(process.env, { NODE_ENV: "test" });
  process.env.LOG_LEVEL = "DEBUG";
});

afterEach(() => setLogSinkForTests(undefined));

describe("HTTP request instrumentation", () => {
  it("emits start/completion records, exposes correlation headers and passes route context", async () => {
    const handler = withRequestLogging(
      async (request: Request, context: { params: Promise<{ id: string }> }) => {
        const { id } = await context.params;
        return Response.json({ id });
      },
      { route: "/api/items/[id]", operation: "getItem" }
    );

    const traceId = "0123456789abcdef0123456789abcdef";
    const response = await handler(
      new Request("http://localhost/api/items/42", {
        headers: {
          traceparent: `00-${traceId}-0123456789abcdef-01`,
          "x-request-id": "req_external"
        }
      }),
      { params: Promise.resolve({ id: "42" }) }
    );

    expect(await response.json()).toEqual({ id: "42" });
    expect(response.headers.get("x-request-id")).toBe("req_external");
    expect(response.headers.get("x-trace-id")).toBe(traceId);
    expect(records.map((record) => record.event)).toEqual([
      "HTTP_REQUEST_STARTED",
      "HTTP_REQUEST_COMPLETED"
    ]);
    expect(records[0]).toMatchObject({ requestId: "req_external", traceId, operation: "getItem" });
    expect(records[1]).toMatchObject({ outcome: "SUCCESS", metadata: { status: 200 } });
  });

  it("classifies 4xx as denied and 5xx as failure", async () => {
    const denied = withRequestLogging(async () => Response.json({}, { status: 404 }), { route: "/x" });
    await denied(new Request("http://localhost/x"));
    const failed = withRequestLogging(async () => Response.json({}, { status: 500 }), { route: "/y" });
    await failed(new Request("http://localhost/y"));
    expect(
      records
        .filter((record) => record.event === "HTTP_REQUEST_COMPLETED")
        .map((record) => record.outcome)
    ).toEqual(["DENIED", "FAILURE"]);
  });

  it("logs and rethrows unexpected exceptions", async () => {
    const handler = withRequestLogging(async () => {
      throw new Error("unexpected");
    }, { route: "/boom" });
    await expect(handler(new Request("http://localhost/boom"))).rejects.toThrow("unexpected");
    expect(records.at(-1)).toMatchObject({
      event: "HTTP_REQUEST_FAILED",
      outcome: "FAILURE",
      error: { message: "unexpected" }
    });
  });

  it("does not treat redirect/notFound control flow as a failure", async () => {
    const redirect = Object.assign(new Error("redirect"), { digest: "NEXT_REDIRECT;login" });
    const handler = withRequestLogging(async () => {
      throw redirect;
    }, { route: "/login" });
    await expect(handler(new Request("http://localhost/login"))).rejects.toBe(redirect);
    expect(records.some((record) => record.event === "HTTP_REQUEST_FAILED")).toBe(false);
  });
});
