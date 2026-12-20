import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getLogContext } from "./context";
import { withApiCorrelation, withRequestLogging } from "./http";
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

describe("API correlation wrapper", () => {
  it("normalizes unsafe inbound ids and exposes consistent response headers", async () => {
    let seen: { requestId?: string | undefined; traceId?: string | undefined } = {};
    const handler = withApiCorrelation(async () => {
      seen = getLogContext();
      return Response.json({ ok: true });
    });
    const traceId = "0123456789abcdef0123456789abcdef";
    const response = await handler(
      new Request("http://localhost/api/items", {
        headers: {
          traceparent: `00-${traceId}-0123456789abcdef-01`,
          "x-request-id": "bad id with spaces"
        }
      })
    );
    const requestId = response.headers.get("x-request-id");
    expect(requestId).toMatch(/^req_[0-9a-f]{24}$/);
    expect(requestId).not.toBe("bad id with spaces");
    expect(response.headers.get("x-trace-id")).toBe(traceId);
    expect(response.headers.get("traceparent")).toMatch(
      new RegExp(`^00-${traceId}-[0-9a-f]{16}-01$`)
    );
    expect(seen.requestId).toBe(requestId);
    expect(seen.traceId).toBe(traceId);
  });

  it("reuses safe inbound request ids and works for no-argument handlers", async () => {
    const withRequest = withApiCorrelation(async () => Response.json({ ok: true }));
    const response = await withRequest(
      new Request("http://localhost/api/items", {
        headers: { "x-request-id": "req_client-supplied" }
      })
    );
    expect(response.headers.get("x-request-id")).toBe("req_client-supplied");

    const noArgs = withApiCorrelation(async () => Response.json({ ok: true }));
    const generated = await noArgs();
    expect(generated.headers.get("x-request-id")).toMatch(/^req_[0-9a-f]{24}$/);
    expect(generated.headers.get("traceparent")).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  });

  it("adds restrictive CSP only to API responses with active content types", async () => {
    const svg = withApiCorrelation(async () =>
      new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } })
    );
    const svgResponse = await svg(new Request("http://localhost/api/image"));
    expect(svgResponse.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(svgResponse.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");

    const json = withApiCorrelation(async () => Response.json({ ok: true }));
    const jsonResponse = await json(new Request("http://localhost/api/json"));
    expect(jsonResponse.headers.get("content-security-policy")).toBeNull();
  });
});
