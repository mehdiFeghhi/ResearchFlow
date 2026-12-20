import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  recordPresence: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/activity/service", () => ({ recordPresence: mocks.recordPresence }));

const { POST } = await import("./route");

const encoder = new TextEncoder();
const params = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function streamingJsonRequest(
  chunks: string[],
  headers: Record<string, string> = {}
): Request {
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(chunks[index]!));
      index += 1;
    }
  }, { highWaterMark: 0 });
  return new Request("http://localhost/api/w/ws-1/activity/presence", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: stream,
    duplex: "half"
  } as RequestInit);
}

const previousMaxJson = process.env.MAX_JSON_BODY_BYTES;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.MAX_JSON_BODY_BYTES = "4096";
  mocks.resolveApiWorkspace.mockResolvedValue({
    error: null,
    context: {
      workspaceId: "ws-1",
      user: { id: "user-1", name: "Alice", email: "a@example.com" },
      role: "member",
      writable: true
    }
  });
  mocks.recordPresence.mockResolvedValue({ ok: true });
});

describe("POST /api/w/[workspaceId]/activity/presence — request body limits", () => {
  it("returns 413 for a chunked workspace request above the configured JSON limit", async () => {
    const request = streamingJsonRequest([
      '{"contextType":"WORKSPACE","contextId":"ws-1","visible":true,"route":"',
      "x".repeat(5000),
      '"}'
    ]);
    expect(request.headers.get("content-length")).toBeNull();

    const response = await POST(request, params);

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "Request body too large" });
    expect(mocks.recordPresence).not.toHaveBeenCalled();
  });

  it("returns 413 for a declared oversized workspace request", async () => {
    const request = streamingJsonRequest(['{"contextType":"WORKSPACE"}'], {
      "content-length": "5000"
    });

    const response = await POST(request, params);

    expect(response.status).toBe(413);
    expect(mocks.recordPresence).not.toHaveBeenCalled();
  });

  it("accepts a within-limit chunked workspace request", async () => {
    const request = streamingJsonRequest([
      '{"contextType":"WORKSPACE","contextId":"ws-1",',
      '"visible":true}'
    ]);

    const response = await POST(request, params);

    expect(response.status).toBe(200);
    expect(mocks.recordPresence).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        userId: "user-1",
        contextType: "WORKSPACE",
        contextId: "ws-1",
        visible: true
      })
    );
  });
});

afterAll(() => {
  if (previousMaxJson === undefined) {
    delete process.env.MAX_JSON_BODY_BYTES;
  } else {
    process.env.MAX_JSON_BODY_BYTES = previousMaxJson;
  }
});
