import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { prisma } from "@paper-viewer/db";
import { setAllowedIpAddressesForTests } from "../safe-fetch-url";
import { readAgentConfig } from "./config";
import { deriveSandboxToken } from "./security";
import { handleChatCompletions } from "./llm-proxy";
import { createConversation, createMessageAndRun, getOrCreateAgent } from "./service";

const databaseUrl = process.env.M9A_TEST_DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

const config = readAgentConfig({
  AGENT_ENABLED: "true",
  AGENT_INTERNAL_SECRET: "m9a-llm-proxy-secret-".padEnd(40, "x"),
  AGENT_SANDBOX_DRIVER: "external",
  AGENT_HERMES_BASE_URL: "http://127.0.0.1:9",
  AGENT_EGRESS_ALLOWLIST: "127.0.0.1",
  AGENT_LLM_REQUESTS_PER_MINUTE: "1000"
});

let provider: Server;
let providerUrl: string;
const providerCalls: Array<{ headers: Record<string, unknown>; body: Record<string, unknown> }> = [];
let sequence = 0;

beforeAll(async () => {
  setAllowedIpAddressesForTests(() => true);
  provider = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => (raw += String(chunk)));
    request.on("end", () => {
      const body = JSON.parse(raw || "{}") as Record<string, unknown>;
      providerCalls.push({ headers: request.headers, body });
      if (body.stream === true) {
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n');
        response.end("data: [DONE]\n\n");
        return;
      }
      const payload = JSON.stringify({
        id: "chat-1",
        object: "chat.completion",
        model: body.model,
        choices: [{ index: 0, message: { role: "assistant", content: "hello" } }],
        usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 }
      });
      response.writeHead(200, { "Content-Type": "application/json", "Content-Length": String(payload.length) });
      response.end(payload);
    });
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  const address = provider.address();
  if (typeof address !== "object" || !address) throw new Error("no provider address");
  providerUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  setAllowedIpAddressesForTests(undefined);
  await new Promise<void>((resolve) => provider.close(() => resolve()));
  await prisma.$disconnect();
});

async function seedRunningRun(): Promise<{ token: string; runId: string; workspaceId: string; userId: string }> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `m9a-llm-${sequence}-${Date.now()}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `M9A LLM ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const agent = await getOrCreateAgent(prisma, user.id);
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
  const conversation = await createConversation({ userId: user.id, workspaceId: workspace.id });
  const created = await createMessageAndRun({
    conversationId: conversation.id,
    userId: user.id,
    workspaceId: workspace.id,
    content: "Proxy test"
  });
  await prisma.agentRun.update({ where: { id: created.run.id }, data: { status: "RUNNING" } });
  await prisma.llmConfig.create({
    data: {
      workspaceId: workspace.id,
      baseUrl: providerUrl,
      model: "workspace-model",
      apiKey: "provider-secret-key",
      apiKeyEnvelope: null,
      apiKeyDestination: providerUrl
    }
  });
  return {
    token: deriveSandboxToken(sandbox.id, config.internalSecret),
    runId: created.run.id,
    workspaceId: workspace.id,
    userId: user.id
  };
}

function proxyRequest(token: string, body: unknown): Request {
  return new Request("http://localhost/api/internal/agent/llm/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

describeDb("ResearchFlow LLM proxy", () => {
  it("forwards to the workspace provider and never leaks the provider key", async () => {
    const seeded = await seedRunningRun();
    const response = await handleChatCompletions({
      request: proxyRequest(seeded.token, {
        model: "attacker-model",
        messages: [{ role: "user", content: "hi" }]
      }),
      db: prisma,
      config
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { choices: Array<{ message: { content: string } }> };
    expect(body.choices[0]?.message.content).toBe("hello");

    const call = providerCalls.at(-1);
    expect(call?.body.model).toBe("workspace-model");
    expect(call?.headers.authorization).toBe("Bearer provider-secret-key");
    expect(JSON.stringify(call?.body)).not.toContain(seeded.token);
    expect(call?.headers.authorization).not.toBe(`Bearer ${seeded.token}`);
    expect(JSON.stringify(body)).not.toContain("provider-secret-key");
  });

  it("streams provider output through the proxy", async () => {
    const seeded = await seedRunningRun();
    const response = await handleChatCompletions({
      request: proxyRequest(seeded.token, {
        messages: [{ role: "user", content: "hi" }],
        stream: true
      }),
      db: prisma,
      config
    });
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const text = await response.text();
    expect(text).toContain('"content":"hi"');
    expect(text).toContain("[DONE]");
  });

  it("rejects provider endpoint overrides from the sandbox", async () => {
    const seeded = await seedRunningRun();
    await expect(
      handleChatCompletions({
        request: proxyRequest(seeded.token, {
          messages: [{ role: "user", content: "hi" }],
          base_url: "http://attacker.internal"
        }),
        db: prisma,
        config
      })
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });

  it("rejects a request with no active run", async () => {
    const seeded = await seedRunningRun();
    await prisma.agentRun.update({ where: { id: seeded.runId }, data: { status: "SUCCEEDED" } });
    await expect(
      handleChatCompletions({
        request: proxyRequest(seeded.token, { messages: [{ role: "user", content: "hi" }] }),
        db: prisma,
        config
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows the next model call while a sensitive tool awaits approval", async () => {
    const seeded = await seedRunningRun();
    await prisma.agentRun.update({
      where: { id: seeded.runId },
      data: { status: "WAITING_APPROVAL" }
    });
    const response = await handleChatCompletions({
      request: proxyRequest(seeded.token, {
        messages: [{ role: "user", content: "continue after approval request" }]
      }),
      db: prisma,
      config
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { choices: Array<{ message: { content: string } }> };
    expect(body.choices[0]?.message.content).toBe("hello");
  });

  it("rejects model calls for an archived workspace", async () => {
    const seeded = await seedRunningRun();
    await prisma.workspace.update({
      where: { id: seeded.workspaceId },
      data: { status: "ARCHIVED" }
    });
    await expect(
      handleChatCompletions({
        request: proxyRequest(seeded.token, { messages: [{ role: "user", content: "hi" }] }),
        db: prisma,
        config
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects an invalid sandbox token", async () => {
    await expect(
      handleChatCompletions({
        request: proxyRequest("rf1.fake.invalid", { messages: [{ role: "user", content: "hi" }] }),
        db: prisma,
        config
      })
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
});
