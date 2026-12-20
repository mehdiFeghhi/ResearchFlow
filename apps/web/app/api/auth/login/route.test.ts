import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  compare: vi.fn(),
  setSession: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({
  prisma: { user: { findUnique: mocks.findUnique } }
}));

vi.mock("bcryptjs", () => ({
  default: { compare: mocks.compare, hash: vi.fn() }
}));

vi.mock("@/lib/session", () => ({ setSession: mocks.setSession }));

vi.mock("next/navigation", () => ({
  redirect: (url: string) =>
    new Response(null, { status: 307, headers: { location: url } })
}));

import { POST } from "./route";
import { authRateLimiter, recordAuthFailure } from "@/lib/auth/rate-limit";

function loginRequest(email: string, password: string): Request {
  const form = new FormData();
  form.set("email", email);
  form.set("password", password);
  return new Request("http://localhost/api/auth/login", { method: "POST", body: form });
}

const encoder = new TextEncoder();

function multipartChunks(
  boundary: string,
  fields: Record<string, string>,
  chunkSize = 64
): Uint8Array[] {
  const text = [
    ...Object.entries(fields).map(
      ([name, value]) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
    ),
    `--${boundary}--\r\n`
  ].join("");
  const bytes = encoder.encode(text);
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    chunks.push(bytes.slice(offset, offset + chunkSize));
  }
  return chunks;
}

function streamingMultipartRequest(
  chunks: Uint8Array[],
  headers: Record<string, string> = {}
): Request {
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(chunks[index]!);
      index += 1;
    }
  }, { highWaterMark: 0 });
  return new Request("http://localhost/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "multipart/form-data; boundary=----rf-login-boundary",
      ...headers
    },
    body: stream,
    duplex: "half"
  } as RequestInit);
}

beforeEach(() => {
  authRateLimiter.reset();
  mocks.findUnique.mockReset();
  mocks.compare.mockReset();
  mocks.setSession.mockReset();
});

describe("POST /api/auth/login", () => {
  it("signs a session in for valid credentials", async () => {
    mocks.findUnique.mockResolvedValue({ id: "user-1", passwordHash: "stored-hash" });
    mocks.compare.mockResolvedValue(true);

    const response = await POST(loginRequest("User@Example.com", "correct-password"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/");
    expect(mocks.findUnique).toHaveBeenCalledWith({ where: { email: "user@example.com" } });
    expect(mocks.setSession).toHaveBeenCalledWith("user-1");
  });

  it("performs a dummy bcrypt comparison for an unknown account", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.compare.mockResolvedValue(false);

    const response = await POST(loginRequest("nobody@example.com", "guessed-password"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/login?error=invalid");
    expect(mocks.compare).toHaveBeenCalledTimes(1);
    const hash = mocks.compare.mock.calls[0]?.[1] as string;
    expect(hash).toMatch(/^\$2[aby]\$12\$/);
    expect(hash).not.toBe("stored-hash");
  });

  it("returns 429 with Retry-After after the account limit is exhausted", async () => {
    const attempt = { ip: "local", account: "target@example.com" };
    for (let index = 0; index < 10; index += 1) recordAuthFailure(attempt);

    const response = await POST(loginRequest("target@example.com", "any-password"));

    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("does not reveal whether a rate-limited account exists", async () => {
    const attempt = { ip: "local", account: "does-not-exist@example.com" };
    for (let index = 0; index < 10; index += 1) recordAuthFailure(attempt);

    const known = await POST(loginRequest("does-not-exist@example.com", "x"));
    const unknown = await POST(loginRequest("does-not-exist@example.com", "x"));

    expect(known.status).toBe(429);
    expect(unknown.status).toBe(429);
  });


  it("accepts a chunked multipart login without Content-Length", async () => {
    mocks.findUnique.mockResolvedValue({ id: "user-1", passwordHash: "stored-hash" });
    mocks.compare.mockResolvedValue(true);
    const chunks = multipartChunks("----rf-login-boundary", {
      email: "User@Example.com",
      password: "correct-password"
    });
    const request = streamingMultipartRequest(chunks);
    expect(request.headers.get("content-length")).toBeNull();

    const response = await POST(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/");
    expect(mocks.findUnique).toHaveBeenCalledWith({ where: { email: "user@example.com" } });
  });

  it("returns 413 for a chunked multipart login that exceeds the 16 KiB limit", async () => {
    const chunks = multipartChunks("----rf-login-boundary", {
      email: "user@example.com",
      password: "x".repeat(17 * 1024)
    });
    const request = streamingMultipartRequest(chunks);
    expect(request.headers.get("content-length")).toBeNull();

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "Request body too large" });
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("returns 413 for a declared oversized login body before parsing", async () => {
    const chunks = multipartChunks("----rf-login-boundary", {
      email: "user@example.com",
      password: "short"
    });
    const request = streamingMultipartRequest(chunks, { "content-length": "20000" });

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
});
