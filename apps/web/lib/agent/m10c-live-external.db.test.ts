import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@paper-viewer/db";
import { readAgentConfig } from "./config";
import { setExternalResearchConsent } from "./consent";
import { deriveSandboxToken } from "./security";
import { authenticateSandboxRequest, executeToolCall } from "./tool-gateway";
import { createConversation, createMessageAndRun, getOrCreateAgent } from "./service";

/**
 * Opt-in live path: Tool Gateway -> M10-B client -> real external-search
 * service -> pinned SearXNG / safeFetchUrl.
 *
 * This is not a Hermes model run. It proves the production tool path with real
 * infrastructure. Skipped unless M10C_LIVE_SEARCH_URL and a disposable
 * M10C_TEST_DATABASE_URL are set.
 *
 *   EXTERNAL_SEARCH_INTERNAL_TOKEN=... \
 *   M10C_LIVE_SEARCH_URL=http://127.0.0.1:18090 \
 *   M10C_TEST_DATABASE_URL=postgresql://.../m10c_test \
 *     pnpm --filter @paper-viewer/web exec vitest run \
 *       lib/agent/m10c-live-external.db.test.ts
 */
const databaseUrl = process.env.M10C_TEST_DATABASE_URL;
const serviceUrl = process.env.M10C_LIVE_SEARCH_URL;
const serviceToken = process.env.EXTERNAL_SEARCH_INTERNAL_TOKEN ?? "";
const describeLive = databaseUrl && serviceUrl && serviceToken ? describe : describe.skip;

if (databaseUrl) {
  const name = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (!/test|m10c/i.test(name)) throw new Error(`Refusing to run M10-C live tests against "${name}".`);
}

const AGENT_SECRET = "m10c-live-agent-secret-".padEnd(48, "x");
const config = readAgentConfig({
  AGENT_ENABLED: "true",
  AGENT_INTERNAL_SECRET: AGENT_SECRET,
  AGENT_SANDBOX_DRIVER: "external",
  AGENT_MAX_TOOL_CALLS: "24",
  AGENT_EXTERNAL_MAX_TOTAL_BYTES: "524288",
  AGENT_EXTERNAL_MAX_FETCH_TEXT_CHARS: "12000",
  AGENT_EXTERNAL_SEARCH_TIMEOUT_MS: "20000",
  AGENT_EXTERNAL_FETCH_TIMEOUT_MS: "20000"
});

let sequence = 0;

async function seed() {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `m10c-live-${sequence}-${Date.now()}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `M10-C Live ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const agent = await getOrCreateAgent(prisma, user.id);
  const conversation = await createConversation({ userId: user.id, workspaceId: workspace.id });
  const created = await createMessageAndRun({
    conversationId: conversation.id,
    userId: user.id,
    workspaceId: workspace.id,
    content: "Live external research."
  });
  const sandbox = await prisma.agentSandbox.create({
    data: {
      agentId: agent.id,
      userId: user.id,
      driver: "EXTERNAL",
      status: "READY",
      endpoint: "http://127.0.0.1:9",
      runtimeVersion: "1.0.0"
    }
  });
  await setExternalResearchConsent({
    db: prisma,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    actorId: user.id,
    actorName: user.name,
    enabled: true
  });
  return {
    runId: created.run.id,
    sessionId: conversation.hermesSessionId,
    token: deriveSandboxToken(sandbox.id, AGENT_SECRET)
  };
}

async function call(
  seeded: Awaited<ReturnType<typeof seed>>,
  toolName: string,
  args: Record<string, unknown>
) {
  const identity = await authenticateSandboxRequest({ token: seeded.token, db: prisma, config });
  return executeToolCall({
    db: prisma,
    config,
    identity,
    sessionId: seeded.sessionId,
    toolName,
    args
  });
}

describeLive("M10-C live external service path", () => {
  beforeAll(async () => {
    process.env.EXTERNAL_SEARCH_ENABLED = "true";
    process.env.EXTERNAL_SEARCH_BASE_URL = serviceUrl!;
    process.env.EXTERNAL_SEARCH_INTERNAL_TOKEN = serviceToken;
    process.env.EXTERNAL_SEARCH_ALLOW_PRIVATE_NETWORK = "true";
    process.env.EXTERNAL_SEARCH_TRUSTED_HOSTS = new URL(serviceUrl!).hostname;
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    delete process.env.EXTERNAL_SEARCH_ENABLED;
    delete process.env.EXTERNAL_SEARCH_BASE_URL;
    delete process.env.EXTERNAL_SEARCH_INTERNAL_TOKEN;
    delete process.env.EXTERNAL_SEARCH_ALLOW_PRIVATE_NETWORK;
    delete process.env.EXTERNAL_SEARCH_TRUSTED_HOSTS;
  });

  it("returns English live candidates through the Tool Gateway", async () => {
    const seeded = await seed();
    const result = await call(seeded, "research.external_search", {
      query: "retrieval augmented generation",
      language: "en",
      category: "general",
      maxResults: 3
    });
    const data = result.data as {
      untrusted: boolean;
      results: Array<{ url: string; unverified: boolean; untrusted: boolean }>;
      searchMetadata: { resultCount: number };
    };
    expect(data.untrusted).toBe(true);
    expect(data.results.length).toBeGreaterThan(0);
    expect(data.results.every((row) => row.unverified && row.untrusted)).toBe(true);
    expect(data.results.every((row) => /^https?:/.test(row.url))).toBe(true);
  });

  it("returns Persian live candidates through the Tool Gateway", async () => {
    const seeded = await seed();
    const result = await call(seeded, "research.external_search", {
      query: "محدودیت‌های تولید مبتنی بر بازیابی",
      language: "fa",
      category: "general",
      maxResults: 3
    });
    const data = result.data as { untrusted: boolean; searchMetadata: { queryLanguage: string } };
    expect(data.untrusted).toBe(true);
    expect(data.searchMetadata.queryLanguage).toBe("fa");
  });

  it("fetches a real public page through safeFetchUrl", async () => {
    const seeded = await seed();
    const result = await call(seeded, "research.external_fetch", { url: "https://example.com/" });
    const data = result.data as {
      untrusted: boolean;
      source: { finalUrl: string; httpStatus: number; title: string | null };
      snapshot: { contentHash: string; text: string | null; textFormat: string };
    };
    expect(data.untrusted).toBe(true);
    expect(data.source.httpStatus).toBe(200);
    expect(data.source.finalUrl).toContain("example.com");
    expect(data.snapshot.contentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(data.snapshot.textFormat).toBe("text/plain");
    expect(data.snapshot.text?.length ?? 0).toBeGreaterThan(0);
    expect(data.source.title).toBeTruthy();
  });
});
