import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  hash: vi.fn(),
  setSession: vi.fn(),
  issueEmailVerification: vi.fn(),
  recordAuditSafe: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({
  prisma: {
    user: {
      findUnique: mocks.findUnique,
      create: mocks.create
    }
  }
}));

vi.mock("bcryptjs", () => ({
  default: { hash: mocks.hash, compare: vi.fn() }
}));

vi.mock("@/lib/session", () => ({ setSession: mocks.setSession }));
vi.mock("@/lib/email-verification", () => ({
  issueEmailVerification: mocks.issueEmailVerification
}));
vi.mock("@/lib/audit", () => ({ recordAuditSafe: mocks.recordAuditSafe }));

const { POST } = await import("./route");
const { accountFlowLimiter } = await import("@/lib/abuse-rate-limit");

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
  return new Request("http://localhost/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: stream,
    duplex: "half"
  } as RequestInit);
}

beforeEach(() => {
  vi.clearAllMocks();
  accountFlowLimiter.reset();
});

describe("POST /api/auth/signup — request body limits", () => {
  it("returns 413 for a chunked body that exceeds the 16 KiB limit", async () => {
    const request = chunkedJsonRequest([
      '{"name":"A","email":"a@example.com","password":"',
      "x".repeat(17 * 1024),
      '"}'
    ]);
    expect(request.headers.get("content-length")).toBeNull();

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "Request body too large" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.hash).not.toHaveBeenCalled();
  });

  it("returns 413 for a declared Content-Length above the limit", async () => {
    const request = chunkedJsonRequest(['{"name":"A"}'], { "content-length": "20000" });

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("still validates a chunked body that is within the limit", async () => {
    const request = chunkedJsonRequest(['{"name":', '"A"}']);

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "Invalid registration details" });
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
});
