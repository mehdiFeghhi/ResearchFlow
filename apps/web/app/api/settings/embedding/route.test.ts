import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { maskApiKey } from "@paper-viewer/core/llm-config";
import type { EmbeddingConfigRow } from "@/lib/embedding/config";

const { embeddingConfig, activity, requireCurrentUser, getEnv, probeEmbeddingProvider } = vi.hoisted(() => ({
  embeddingConfig: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
  activity: { create: vi.fn() },
  requireCurrentUser: vi.fn(),
  getEnv: vi.fn(),
  probeEmbeddingProvider: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: { embeddingConfig, activity } }));
vi.mock("@/lib/auth", () => ({ requireCurrentUser }));
vi.mock("@/lib/env", () => ({ getEnv }));
vi.mock("@/lib/embedding/client", () => ({ probeEmbeddingProvider }));

const { GET, PUT, POST } = await import("./route");
const { decryptApiKey } = await import("@/lib/llm-key-store");

const ACTIVE_MATERIAL = "active-key-material-at-least-32-bytes";
const PLAINTEXT = "sk-embedding-abcdefghijklmnop";
const MASKED = "sk-***mnop";
const BASE_URL = "https://embed.example/v1";
const ATTACKER_URL = "https://attacker.example/v1";

type Row = EmbeddingConfigRow & { id: string; workspaceId: string; createdAt: Date; updatedAt: Date };

function request(method: "PUT" | "POST", body: unknown): Request {
  return new Request("http://localhost/api/settings/embedding", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

async function read(response: Response): Promise<{ text: string; json: Record<string, unknown> }> {
  const text = await response.text();
  return { text, json: JSON.parse(text) as Record<string, unknown> };
}

const validBody = {
  baseUrl: BASE_URL,
  model: "text-embedding-test",
  dimensions: 3,
  apiKey: PLAINTEXT,
  batchSize: 8,
  timeoutMs: 10_000
};

let stored: Row | null;

function seed(overrides: Partial<Row> = {}): Row {
  stored = {
    id: "row-1",
    workspaceId: "ws-1",
    provider: "openai-compatible",
    baseUrl: BASE_URL,
    model: "text-embedding-test",
    modelRevision: "rev-1",
    dimensions: 3,
    distanceMetric: "Cosine",
    normalization: "provider",
    batchSize: 8,
    timeoutMs: 10_000,
    apiKeyEnvelope: "",
    apiKeyDestination: BASE_URL,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides
  };
  return stored;
}

beforeEach(() => {
  stored = null;
  requireCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "owner", email: "o@x.test" });
  getEnv.mockReturnValue({
    LLM_KEY_ENCRYPTION_SECRET: ACTIVE_MATERIAL,
    LLM_KEY_ENCRYPTION_VERSION: 2
  });
  embeddingConfig.findUnique.mockImplementation(async () => (stored ? { ...stored } : null));
  embeddingConfig.upsert.mockImplementation(async (args: { update: Partial<Row>; create: Partial<Row> }) => {
    stored = {
      ...(stored ?? { id: "row-1", workspaceId: "ws-1", createdAt: new Date(), updatedAt: new Date() }),
      ...(stored ? args.update : args.create)
    } as Row;
    return { ...stored };
  });
  embeddingConfig.update.mockImplementation(async (args: { data: Partial<Row> }) => {
    stored = { ...stored!, ...args.data };
    return { ...stored };
  });
  activity.create.mockResolvedValue({ id: "activity-1" });
  probeEmbeddingProvider.mockResolvedValue({ model: "reported-model", dimensions: 4 });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/settings/embedding", () => {
  it("requires authentication and workspace admin", async () => {
    requireCurrentUser.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);

    requireCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "member" });
    expect((await GET()).status).toBe(403);
  });

  it("reports an unconfigured workspace without secrets", async () => {
    const { json, text } = await read(await GET());
    expect(json).toMatchObject({ configured: false, apiKeyMasked: "" });
    expect(text).not.toContain("apiKeyEnvelope");
  });

  it("returns only a masked key for a configured workspace", async () => {
    seed();
    const row = stored!;
    const { encryptApiKey } = await import("@/lib/llm-key-store");
    row.apiKeyEnvelope = encryptApiKey(PLAINTEXT);

    const { json, text } = await read(await GET());
    expect(json).toMatchObject({ configured: true, model: "text-embedding-test", apiKeyMasked: MASKED });
    expect(text).not.toContain(PLAINTEXT);
    expect(text).not.toContain(row.apiKeyEnvelope);
    expect(json).not.toHaveProperty("apiKey");
  });
});

describe("PUT /api/settings/embedding", () => {
  it("encrypts the key, binds the destination and never echoes the secret", async () => {
    const { json, text } = await read(await PUT(request("PUT", validBody)));

    expect(json).toMatchObject({ configured: true, baseUrl: BASE_URL, apiKeyMasked: MASKED });
    expect(text).not.toContain(PLAINTEXT);
    expect(json).not.toHaveProperty("apiKey");
    expect(json).not.toHaveProperty("apiKeyEnvelope");

    expect(stored).toMatchObject({
      workspaceId: "ws-1",
      baseUrl: BASE_URL,
      apiKeyDestination: BASE_URL,
      dimensions: 3,
      batchSize: 8,
      timeoutMs: 10_000
    });
    expect(stored!.apiKeyEnvelope).not.toBe(PLAINTEXT);
    expect(decryptApiKey(stored!.apiKeyEnvelope)).toBe(PLAINTEXT);
    expect(activity.create.mock.calls[0]?.[0].data).toMatchObject({
      type: "USER_SETTINGS_CHANGED",
      resourceType: "embedding_config",
      actorId: "u1"
    });
    const metadata = JSON.stringify(activity.create.mock.calls[0]?.[0].data.metadata);
    expect(metadata).not.toContain(PLAINTEXT);
    expect(metadata).not.toContain(BASE_URL);
  });

  it("requires https and valid numeric limits", async () => {
    expect((await PUT(request("PUT", { ...validBody, baseUrl: "http://embed.example/v1" }))).status).toBe(400);
    expect((await PUT(request("PUT", { ...validBody, dimensions: 0 }))).status).toBe(400);
    expect((await PUT(request("PUT", { ...validBody, batchSize: 9999 }))).status).toBe(400);
    expect((await PUT(request("PUT", { ...validBody, timeoutMs: 10 }))).status).toBe(400);
    expect(embeddingConfig.upsert).not.toHaveBeenCalled();
  });

  it("rejects a non-admin caller", async () => {
    requireCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "member" });
    expect((await PUT(request("PUT", validBody))).status).toBe(403);
    expect(embeddingConfig.upsert).not.toHaveBeenCalled();
  });

  it("requires a key for the first save", async () => {
    const withoutKey: Record<string, unknown> = { ...validBody };
    delete withoutKey.apiKey;
    const response = await PUT(request("PUT", withoutKey));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("API key") });
  });

  it("keeps the existing key when only non-secret fields change", async () => {
    const { encryptApiKey } = await import("@/lib/llm-key-store");
    seed({ apiKeyEnvelope: encryptApiKey(PLAINTEXT) });
    const envelope = stored!.apiKeyEnvelope;

    const withoutKey: Record<string, unknown> = { ...validBody };
    delete withoutKey.apiKey;
    const { json } = await read(await PUT(request("PUT", { ...withoutKey, model: "new-model", dimensions: 4 })));

    expect(json).toMatchObject({ configured: true, model: "new-model", dimensions: 4, apiKeyMasked: MASKED });
    expect(stored!.apiKeyEnvelope).toBe(envelope);
    expect(stored!.apiKeyDestination).toBe(BASE_URL);
  });

  it("refuses a base URL change without re-entering the key", async () => {
    const { encryptApiKey } = await import("@/lib/llm-key-store");
    seed({ apiKeyEnvelope: encryptApiKey(PLAINTEXT) });

    const withoutKey: Record<string, unknown> = { ...validBody };
    delete withoutKey.apiKey;
    const response = await PUT(request("PUT", { ...withoutKey, baseUrl: ATTACKER_URL }));

    expect(response.status).toBe(400);
    expect(stored!.baseUrl).toBe(BASE_URL);
    expect(stored!.apiKeyDestination).toBe(BASE_URL);
    expect(embeddingConfig.update).not.toHaveBeenCalled();
  });

  it("treats a GET-then-PUT masked key as 'keep the existing credential'", async () => {
    const { encryptApiKey } = await import("@/lib/llm-key-store");
    seed({ apiKeyEnvelope: encryptApiKey(PLAINTEXT) });
    const before = stored!.apiKeyEnvelope;
    const current = await read(await GET());

    const { json } = await read(await PUT(request("PUT", { ...validBody, apiKey: current.json.apiKeyMasked })));

    expect(json.apiKeyMasked).toBe(MASKED);
    expect(stored!.apiKeyEnvelope).toBe(before);
    expect(decryptApiKey(stored!.apiKeyEnvelope)).toBe(PLAINTEXT);
    expect(activity.create.mock.calls[0]?.[0].data.metadata).toMatchObject({ keyChanged: false });
  });

  it("explicitly replaces the credential and rebinds the destination", async () => {
    const { encryptApiKey } = await import("@/lib/llm-key-store");
    seed({ apiKeyEnvelope: encryptApiKey(PLAINTEXT) });
    const replacement = "sk-replacement-key-abcdefgh";

    const { json } = await read(
      await PUT(request("PUT", { ...validBody, baseUrl: ATTACKER_URL, apiKey: replacement }))
    );

    expect(json.apiKeyMasked).toBe(maskApiKey(replacement));
    expect(decryptApiKey(stored!.apiKeyEnvelope)).toBe(replacement);
    expect(stored!.apiKeyDestination).toBe(ATTACKER_URL);
    expect(activity.create.mock.calls[0]?.[0].data.metadata).toMatchObject({ keyChanged: true });
  });

  it("rejects a masked value that is not the current mask", async () => {
    const { encryptApiKey } = await import("@/lib/llm-key-store");
    seed({ apiKeyEnvelope: encryptApiKey(PLAINTEXT) });
    const before = stored!.apiKeyEnvelope;

    const response = await PUT(request("PUT", { ...validBody, apiKey: "sk-***wrong" }));

    expect(response.status).toBe(400);
    expect(stored!.apiKeyEnvelope).toBe(before);
    expect(embeddingConfig.upsert).not.toHaveBeenCalled();
  });

  it("rejects a mask-shaped value on first save", async () => {
    const response = await PUT(request("PUT", { ...validBody, apiKey: "***" }));
    expect(response.status).toBe(400);
    expect(embeddingConfig.upsert).not.toHaveBeenCalled();
  });

  it("normalizes trailing slashes and nested API paths, but rejects query strings and fragments", async () => {
    const nested = "https://embed.example/api/v1///";
    expect((await PUT(request("PUT", { ...validBody, baseUrl: nested }))).status).toBe(200);
    expect(stored!.baseUrl).toBe("https://embed.example/api/v1");

    for (const baseUrl of [
      "https://embed.example/v1?token=secret",
      "https://embed.example/v1#section"
    ]) {
      const response = await PUT(request("PUT", { ...validBody, baseUrl }));
      expect(response.status).toBe(400);
    }
  });
});

describe("POST /api/settings/embedding (connection test)", () => {
  it("probes with a submitted key and returns no secret", async () => {
    const { json, text } = await read(await POST(request("POST", validBody)));

    expect(json).toEqual({ ok: true, model: "reported-model", dimensions: 4 });
    expect(text).not.toContain(PLAINTEXT);
    expect(probeEmbeddingProvider).toHaveBeenCalledWith({
      baseUrl: BASE_URL,
      model: "text-embedding-test",
      apiKey: PLAINTEXT,
      timeoutMs: 10_000
    });
  });

  it("uses the stored key only for its bound destination", async () => {
    const { encryptApiKey } = await import("@/lib/llm-key-store");
    seed({ apiKeyEnvelope: encryptApiKey(PLAINTEXT) });

    const withoutKey: Record<string, unknown> = { ...validBody };
    delete withoutKey.apiKey;
    await POST(request("POST", withoutKey));
    expect(probeEmbeddingProvider).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: PLAINTEXT, baseUrl: BASE_URL })
    );

    probeEmbeddingProvider.mockClear();
    const response = await POST(request("POST", { ...withoutKey, baseUrl: ATTACKER_URL }));
    expect(response.status).toBe(400);
    expect(probeEmbeddingProvider).not.toHaveBeenCalled();
  });

  it("rejects http URLs and non-admin callers", async () => {
    expect((await POST(request("POST", { ...validBody, baseUrl: "http://embed.example/v1" }))).status).toBe(400);
    requireCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "member" });
    expect((await POST(request("POST", validBody))).status).toBe(403);
  });

  it("rejects query strings and fragments in the test base URL", async () => {
    for (const baseUrl of [
      "https://embed.example/v1?token=secret",
      "https://embed.example/v1#section"
    ]) {
      const response = await POST(request("POST", { ...validBody, baseUrl }));
      expect(response.status).toBe(400);
    }
    expect(probeEmbeddingProvider).not.toHaveBeenCalled();
  });

  it("maps provider failures to a safe error body", async () => {
    const { EmbeddingError } = await import("@/lib/embedding/types");
    probeEmbeddingProvider.mockRejectedValue(
      new EmbeddingError("http-error", "Embedding provider returned HTTP 401.", 401)
    );
    const { json } = await read(await POST(request("POST", validBody)));
    expect(json).toEqual({
      ok: false,
      code: "http-error",
      status: 401,
      message: "Embedding provider returned HTTP 401."
    });
  });
});
