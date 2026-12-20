import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyEmailToken: vi.fn()
}));

vi.mock("@/lib/email-verification", () => ({
  verifyEmailToken: mocks.verifyEmailToken
}));

const { POST } = await import("./route");
const encoder = new TextEncoder();

function chunkedJsonRequest(chunks: string[], headers: Record<string, string> = {}): Request {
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
  return new Request("http://localhost/api/auth/verify-email", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: stream,
    duplex: "half"
  } as RequestInit);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/auth/verify-email — request body limits", () => {
  it("returns 413 for a chunked body above the 8 KiB limit", async () => {
    const request = chunkedJsonRequest([
      '{"token":"',
      "a".repeat(9 * 1024),
      '"}'
    ]);

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "Request body too large" });
    expect(mocks.verifyEmailToken).not.toHaveBeenCalled();
  });

  it("processes a within-limit chunked body", async () => {
    mocks.verifyEmailToken.mockResolvedValue({ status: "invalid" });

    const response = await POST(chunkedJsonRequest(['{"token":', '"bad-token"}']));

    expect(response.status).toBe(400);
    expect(mocks.verifyEmailToken).toHaveBeenCalledWith("bad-token");
  });
});
