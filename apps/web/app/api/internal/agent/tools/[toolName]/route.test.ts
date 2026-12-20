import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAgentConfig: vi.fn(),
  authenticateSandboxRequest: vi.fn(),
  executeToolCall: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: {} }));
vi.mock("@/lib/agent/config", () => ({ getAgentConfig: mocks.getAgentConfig }));
vi.mock("@/lib/agent/tool-gateway", () => ({
  authenticateSandboxRequest: mocks.authenticateSandboxRequest,
  executeToolCall: mocks.executeToolCall
}));

const { POST } = await import("./route");

const params = { params: Promise.resolve({ toolName: "research.get_run_context" }) };

function toolRequest(body: Record<string, unknown>, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/internal/agent/tools/research.get_run_context", {
    method: "POST",
    headers: {
      authorization: "Bearer sandbox-token",
      "content-type": "application/json",
      ...headers
    },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getAgentConfig.mockReturnValue({ enabled: true });
  mocks.authenticateSandboxRequest.mockResolvedValue({ sandbox: {}, agent: {}, user: {} });
  mocks.executeToolCall.mockResolvedValue({ data: { ok: true }, truncated: false, usage: {} });
});

describe("POST /api/internal/agent/tools/[toolName] — correlation", () => {
  it("replaces an unsafe inbound x-request-id with a normalized generated id", async () => {
    const response = await POST(
      toolRequest(
        { session_id: "session-1", args: {} },
        { "x-request-id": "bad id with spaces" }
      ),
      params
    );

    expect(response.status).toBe(200);
    const headerId = response.headers.get("x-request-id");
    expect(headerId).toMatch(/^req_[0-9a-f]{24}$/);
    expect(headerId).not.toBe("bad id with spaces");
    expect(mocks.executeToolCall).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: headerId })
    );
  });

  it("reuses a safe inbound x-request-id and normalizes body requestId", async () => {
    const response = await POST(
      toolRequest(
        { session_id: "session-1", args: {} },
        { "x-request-id": "req_client-supplied" }
      ),
      params
    );
    expect(response.headers.get("x-request-id")).toBe("req_client-supplied");
    expect(mocks.executeToolCall).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: "req_client-supplied" })
    );

    await POST(
      toolRequest({
        session_id: "session-1",
        args: {},
        requestId: "unsafe body id with spaces"
      }),
      params
    );
    const secondCall = mocks.executeToolCall.mock.calls.at(-1)?.[0] as { requestId?: string };
    expect(secondCall.requestId).toMatch(/^req_[0-9a-f]{24}$/);
  });

  it("keeps HTTP correlation separate from a caller-supplied gateway idempotency key", async () => {
    const response = await POST(
      toolRequest(
        { session_id: "session-1", args: {}, requestId: "req_body-idempotency" },
        { "x-request-id": "req_header-correlation" }
      ),
      params
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe("req_header-correlation");
    expect(mocks.executeToolCall).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: "req_body-idempotency" })
    );
  });
});
