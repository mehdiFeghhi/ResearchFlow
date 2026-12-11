import { describe, expect, it } from "vitest";
import { prisma } from "@paper-viewer/db";
import type { AgentRun } from "@prisma/client";
import { readAgentConfig } from "./config";
import { createAgentRunHandler } from "./worker";
import { createConversation, createMessageAndRun, getOrCreateAgent } from "./service";
import type { HermesClient } from "./hermes/client";
import { HermesApiError } from "./hermes/client";
import type { HermesRunEvent } from "./hermes/types";
import type { SandboxSupervisor } from "./sandbox/supervisor";
import type { TaskHandlerContext } from "../background/handlers";

const databaseUrl = process.env.M9A_TEST_DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

const config = readAgentConfig({
  AGENT_ENABLED: "true",
  AGENT_INTERNAL_SECRET: "m9a-worker-secret-".padEnd(40, "x"),
  AGENT_SANDBOX_DRIVER: "external",
  AGENT_HERMES_BASE_URL: "http://127.0.0.1:9",
  AGENT_EGRESS_ALLOWLIST: "127.0.0.1",
  AGENT_RUN_TIMEOUT_MS: "10000"
});

let sequence = 0;

async function seedQueuedRun(): Promise<{ run: AgentRun; workspaceId: string; userId: string }> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `m9a-worker-${sequence}-${Date.now()}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `M9A Worker ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  await getOrCreateAgent(prisma, user.id);
  const conversation = await createConversation({ userId: user.id, workspaceId: workspace.id });
  const created = await createMessageAndRun({
    conversationId: conversation.id,
    userId: user.id,
    workspaceId: workspace.id,
    content: "Run me"
  });
  return { run: created.run, workspaceId: workspace.id, userId: user.id };
}

function supervisor(): SandboxSupervisor {
  return {
    ensureSandbox: async () => ({
      row: { id: "sandbox-1" },
      descriptor: {
        id: "sandbox-1",
        agentId: "agent-1",
        userId: "user-1",
        driver: "external",
        endpoint: "http://127.0.0.1:9",
        homePath: null,
        runtimeVersion: "1.0.0",
        token: "t".repeat(40)
      }
    }),
    getReadySandbox: async () => null,
    stopSandbox: async () => undefined,
    clientFor: () => {
      throw new Error("not used");
    },
    tokenFor: () => "t".repeat(40),
    driver: {} as never,
    config
  } as unknown as SandboxSupervisor;
}

function context(run: AgentRun, workspaceId: string): TaskHandlerContext {
  return {
    taskId: "task-1",
    workspaceId,
    type: "agent.run",
    payload: { runId: run.id },
    createdById: run.runAsUserId,
    reportProgress: async () => undefined
  };
}

function fakeClient(options: {
  events?: HermesRunEvent[];
  createError?: Error;
  finalStatus?: string;
}): HermesClient {
  return {
    createRun: async () => {
      if (options.createError) throw options.createError;
      return { runId: "hermes-run-1", status: "started" };
    },
    streamEvents: async function* () {
      for (const event of options.events ?? []) yield event;
    },
    getRun: async () => ({
      runId: "hermes-run-1",
      status: (options.finalStatus ?? "completed") as never,
      output: "done",
      raw: {}
    }),
    stopRun: async () => ({ status: "stopping" }),
    resolveUnknown: async () => ({ status: "interrupted" }),
    health: async () => true
  } as unknown as HermesClient;
}

const successEvents: HermesRunEvent[] = [
  { seq: 0, type: "run.started", data: { seq: 0 } },
  { seq: 1, type: "tool.started", data: { seq: 1, tool: "research_get_run_context", tool_call_id: "c1" } },
  { seq: 2, type: "tool.completed", data: { seq: 2, tool: "research_get_run_context", tool_call_id: "c1", duration: 0.1, error: false } },
  { seq: 3, type: "run.completed", data: { seq: 3, output: "Research answer", usage: { total_tokens: 9 } } }
];

describeDb("agent.run worker", () => {
  it("claims the run, mirrors events and persists the assistant message", async () => {
    const seeded = await seedQueuedRun();
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () => fakeClient({ events: successEvents })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("SUCCEEDED");

    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("SUCCEEDED");
    expect(run.hermesRunId).toBe("hermes-run-1");
    expect(run.runtimeVersion).toBe("1.0.0");

    const assistant = await prisma.agentMessage.findFirst({
      where: { runId: run.id, role: "ASSISTANT" }
    });
    expect(assistant?.content).toBe("Research answer");
    expect(await prisma.agentRunEvent.count({ where: { runId: run.id } })).toBe(4);
  });

  it("does not start a second worker for an already-running run", async () => {
    const seeded = await seedQueuedRun();
    await prisma.agentRun.update({ where: { id: seeded.run.id }, data: { status: "RUNNING" } });
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () => fakeClient({ events: successEvents })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.skipped).toBe(true);
  });

  it("finalizes a cancellation requested before the run starts", async () => {
    const seeded = await seedQueuedRun();
    await prisma.agentRun.update({ where: { id: seeded.run.id }, data: { status: "CANCELLING" } });
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () => fakeClient({ events: successEvents })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("CANCELLED");
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("CANCELLED");
  });

  it("pauses an uncertain run instead of replaying it", async () => {
    const seeded = await seedQueuedRun();
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () =>
        fakeClient({ createError: new Error("socket hang up") })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("PAUSED");
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("PAUSED");
    expect(run.errorCode).toBe("runtime_unknown");
  });

  it("fails safely on a Hermes session conflict", async () => {
    const seeded = await seedQueuedRun();
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () =>
        fakeClient({ createError: new HermesApiError(409, "permission_denied", "session owned elsewhere") })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("FAILED");
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("FAILED");
    expect(run.errorCode).toBe("runtime_session_conflict");
  });
});
