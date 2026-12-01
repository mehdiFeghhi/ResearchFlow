/**
 * P1-T03 integration check for the user-controlled PDF import route. A blocked
 * destination must be rejected before the outbound transport is reached — no
 * socket, no bytes, no credential/URL reflected into the error body.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSafeFetchDnsLookupForTests, setSafeFetchTransportForTests } from "@/lib/safe-fetch-url";

const { requireCurrentUser, getEnv } = vi.hoisted(() => ({
  requireCurrentUser: vi.fn(),
  getEnv: vi.fn()
}));
vi.mock("@/lib/auth", () => ({ requireCurrentUser }));
vi.mock("@/lib/env", () => ({ getEnv, getS3Config: () => null }));
vi.mock("@paper-viewer/db", () => ({ prisma: {} }));
vi.mock("@vercel/blob", () => ({ put: vi.fn() }));
vi.mock("@paper-viewer/storage/pdf-storage", () => ({
  createPdfObjectKey: vi.fn(),
  createS3Client: vi.fn(),
  putPdfObject: vi.fn()
}));
vi.mock("@/lib/arxiv", () => ({ fetchArxivMetadata: vi.fn() }));
vi.mock("@/lib/library-dedup", () => ({ findLibraryDuplicate: vi.fn() }));
vi.mock("@/lib/llm-config", () => ({ resolveLlmConfig: vi.fn() }));
vi.mock("@/lib/topics", () => ({ getExistingTopics: vi.fn(), assignTopics: vi.fn() }));
vi.mock("@/lib/pdf-extract", () => ({ extractPdfText: vi.fn() }));

const { POST } = await import("./route");

const transport = vi.fn(async () => new Response("%PDF-1.7 fake pdf"));

function importRequest(url: string): Request {
  return new Request("http://localhost/api/papers", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url })
  });
}

describe("POST /api/papers — SSRF-safe PDF import", () => {
  beforeEach(() => {
    transport.mockClear();
    setSafeFetchTransportForTests(transport);
    requireCurrentUser.mockResolvedValue({ workspaceId: "ws-1", role: "owner" });
    getEnv.mockReturnValue({ MAX_PDF_UPLOAD_MB: 50 });
  });

  afterEach(() => {
    setSafeFetchTransportForTests(undefined);
    setSafeFetchDnsLookupForTests(undefined);
    vi.clearAllMocks();
  });

  it("rejects a cloud metadata URL before any outbound request", async () => {
    const response = await POST(
      importRequest("http://169.254.169.254/latest/meta-data/iam/security-credentials")
    );

    expect(response.status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain("credentials");
  });

  it("rejects a hostname resolving to a private address before any outbound request", async () => {
    setSafeFetchDnsLookupForTests(async () => [{ address: "192.168.1.10", family: 4 }]);

    const response = await POST(importRequest("https://internal.example/paper.pdf"));

    expect(response.status).toBe(400);
    expect(transport).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain("internal.example");
  });
});
