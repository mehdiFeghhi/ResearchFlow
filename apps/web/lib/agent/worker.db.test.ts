import { describe, expect, it } from "vitest";
import { prisma } from "@paper-viewer/db";
import type { AgentRun } from "@prisma/client";
import { readAgentConfig } from "./config";
import { createAgentRunHandler } from "./worker";
import { appendRunEvent, loadBridgeState } from "./event-bridge";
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
  streamError?: Error;
  getRunError?: Error;
  hangStream?: boolean;
  stopCalls?: string[];
}): HermesClient {
  return {
    createRun: async () => {
      if (options.createError) throw options.createError;
      return { runId: "hermes-run-1", status: "started" };
    },
    streamEvents: async function* (_runId: string, streamOptions?: { signal?: AbortSignal }) {
      if (options.streamError) throw options.streamError;
      if (options.hangStream) {
        await new Promise<never>((_resolve, reject) => {
          const signal = streamOptions?.signal;
          if (!signal) return;
          if (signal.aborted) reject(new Error("aborted"));
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      }
      for (const event of options.events ?? []) yield event;
    },
    getRun: async () => {
      if (options.getRunError) throw options.getRunError;
      return {
        runId: "hermes-run-1",
        status: (options.finalStatus ?? "completed") as never,
        output: "done",
        raw: {}
      };
    },
    stopRun: async (runId: string) => {
      options.stopCalls?.push(runId);
      return { status: "stopping" };
    },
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
    await prisma.agentRun.update({
      where: { id: seeded.run.id },
      data: { status: "RUNNING", lastHeartbeatAt: new Date() }
    });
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

  it("pauses promptly when the runtime disappears while the SSE socket is open", async () => {
    const seeded = await seedQueuedRun();
    const stopCalls: string[] = [];
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      monitorIntervalMs: 100,
      clientFactory: () =>
        fakeClient({
          hangStream: true,
          getRunError: new Error("ECONNREFUSED"),
          stopCalls
        })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("PAUSED");
    expect(stopCalls).toEqual(["hermes-run-1"]);
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("PAUSED");
    expect(run.errorCode).toBe("runtime_unknown");
  });

  it("pauses and stops an execution when the event stream fails after creation", async () => {
    const seeded = await seedQueuedRun();
    const stopCalls: string[] = [];
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () => fakeClient({ streamError: new Error("socket closed"), getRunError: new Error("status unavailable"), stopCalls })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("PAUSED");
    expect(stopCalls).toEqual(["hermes-run-1"]);
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("PAUSED");
    expect(run.errorCode).toBe("runtime_unknown");
  });

  it("pauses a stale RUNNING run instead of replaying it after a worker restart", async () => {
    const seeded = await seedQueuedRun();
    await prisma.agentRun.update({
      where: { id: seeded.run.id },
      data: {
        status: "RUNNING",
        startedAt: new Date(Date.now() - 120_000),
        lastHeartbeatAt: new Date(Date.now() - 120_000)
      }
    });
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      staleRunMs: 1_000,
      clientFactory: () => fakeClient({ events: successEvents })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("PAUSED");
    expect(result.errorCode).toBe("runtime_worker_lost");
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("PAUSED");
    expect(run.errorCode).toBe("runtime_worker_lost");
  });

  it("fails a run whose final answer is empty instead of marking it succeeded", async () => {
    const seeded = await seedQueuedRun();
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () =>
        fakeClient({
          events: [
            { seq: 0, type: "run.started", data: { seq: 0 } },
            { seq: 1, type: "tool.started", data: { seq: 1, tool: "research_search", tool_call_id: "c1" } },
            { seq: 2, type: "tool.completed", data: { seq: 2, tool: "research_search", tool_call_id: "c1" } },
            { seq: 3, type: "run.completed", data: { seq: 3, output: "" } }
          ]
        })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("FAILED");
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("FAILED");
    expect(run.errorCode).toBe("empty_final_answer");
    const assistant = await prisma.agentMessage.findFirst({
      where: { runId: run.id, role: "ASSISTANT" }
    });
    expect(assistant?.status).toBe("FAILED");
    expect(assistant?.content).toBe("");
  });

  it("treats Hermes' fallback no-reply diagnostic as a failed run, not an answer", async () => {
    const seeded = await seedQueuedRun();
    const fallback =
      "⚠️ No reply: researchflow-default didn't produce a reply this time, even after retries. Send `continue` to try again, or switch models with /model.";
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () =>
        fakeClient({
          events: [
            { seq: 0, type: "run.started", data: { seq: 0 } },
            { seq: 1, type: "tool.completed", data: { seq: 1, tool: "research_search", tool_call_id: "c1" } },
            { seq: 2, type: "run.completed", data: { seq: 2, output: fallback } }
          ]
        })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("FAILED");
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("FAILED");
    expect(run.errorCode).toBe("missing_final_answer");
    const assistant = await prisma.agentMessage.findFirst({
      where: { runId: run.id, role: "ASSISTANT" }
    });
    expect(assistant?.status).toBe("FAILED");
    expect(assistant?.content).toBe("");
    expect(assistant?.content ?? "").not.toContain("No reply");
  });

  it("preserves a streamed answer when run.completed carries no output", async () => {
    const seeded = await seedQueuedRun();
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () =>
        fakeClient({
          events: [
            { seq: 0, type: "run.started", data: { seq: 0 } },
            { seq: 1, type: "message.delta", data: { seq: 1, delta: "Hello " } },
            { seq: 2, type: "message.delta", data: { seq: 2, delta: "world" } },
            { seq: 3, type: "run.completed", data: { seq: 3, output: "" } }
          ]
        })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("SUCCEEDED");
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("SUCCEEDED");
    const assistant = await prisma.agentMessage.findFirst({
      where: { runId: run.id, role: "ASSISTANT" }
    });
    expect(assistant?.status).toBe("COMPLETE");
    expect(assistant?.content).toBe("Hello world");
  });

  it("replays streamed deltas without letting an empty completion erase them", async () => {
    const seeded = await seedQueuedRun();
    await appendRunEvent({
      db: prisma,
      runId: seeded.run.id,
      source: "HERMES",
      eventType: "message.delta",
      hermesEventSeq: 1,
      payload: { delta: "Hello " }
    });
    await appendRunEvent({
      db: prisma,
      runId: seeded.run.id,
      source: "HERMES",
      eventType: "message.delta",
      hermesEventSeq: 2,
      payload: { delta: "world" }
    });
    await appendRunEvent({
      db: prisma,
      runId: seeded.run.id,
      source: "HERMES",
      eventType: "run.completed",
      hermesEventSeq: 3,
      payload: { output: "" }
    });
    const state = await loadBridgeState(prisma, seeded.run.id);
    expect(state.assistantText).toBe("Hello world");
  });

  it("converges a cancelled run to CANCELLED when the stream is lost", async () => {
    const seeded = await seedQueuedRun();
    const base = fakeClient({ streamError: new Error("socket closed"), finalStatus: "running" });
    const client = {
      ...base,
      createRun: async () => {
        await prisma.agentRun.update({
          where: { id: seeded.run.id },
          data: { status: "CANCELLING" }
        });
        return { runId: "hermes-run-1", status: "started" as const };
      }
    } as unknown as HermesClient;
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () => client
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("CANCELLED");
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("CANCELLED");
    const assistant = await prisma.agentMessage.findFirst({
      where: { runId: run.id, role: "ASSISTANT" }
    });
    expect(assistant?.status).toBe("FAILED");
  });

  it("pauses a recovered WAITING_APPROVAL run when no pending approval remains", async () => {
    const seeded = await seedQueuedRun();
    await prisma.agentRun.update({
      where: { id: seeded.run.id },
      data: { status: "WAITING_APPROVAL" }
    });
    const handler = createAgentRunHandler({
      db: prisma,
      config,
      supervisor: supervisor(),
      clientFactory: () => fakeClient({ events: successEvents })
    });
    const result = await handler(context(seeded.run, seeded.workspaceId));
    expect(result.status).toBe("PAUSED");
    expect(result.errorCode).toBe("approval_unavailable");
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: seeded.run.id } });
    expect(run.status).toBe("PAUSED");
    expect(run.errorCode).toBe("approval_unavailable");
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
