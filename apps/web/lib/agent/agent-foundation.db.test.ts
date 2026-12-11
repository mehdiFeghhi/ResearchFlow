import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@paper-viewer/db";
import { PrismaClient } from "@prisma/client";
import {
  appendRunEvent,
  applyHermesEvent,
  loadBridgeState,
  persistAssistantMessage,
  type BridgeState
} from "./event-bridge";
import { readAgentConfig } from "./config";
import { deriveSandboxToken } from "./security";
import { authenticateSandboxRequest, executeToolCall } from "./tool-gateway";
import {
  cancelRun,
  createConversation,
  createMessageAndRun,
  getConversation,
  getOrCreateAgent,
  getRun
} from "./service";

/**
 * M9-A database invariants. Requires a disposable PostgreSQL database with the
 * full migration history applied. Skipped unless M9A_TEST_DATABASE_URL is set.
 *
 *   createdb researchflow_m9a_test
 *   DATABASE_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma
 *   M9A_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run lib/agent/agent-foundation.db.test.ts
 */
const databaseUrl = process.env.M9A_TEST_DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

if (databaseUrl) {
  const name = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (!/test|m9a/i.test(name)) {
    throw new Error(`Refusing to run M9-A DB tests against "${name}": the database name must contain "test" or "m9a".`);
  }
}

const config = readAgentConfig({
  AGENT_ENABLED: "true",
  AGENT_INTERNAL_SECRET: "m9a-test-secret-".padEnd(40, "x"),
  AGENT_SANDBOX_DRIVER: "external",
  AGENT_HERMES_BASE_URL: "http://127.0.0.1:9",
  AGENT_EGRESS_ALLOWLIST: "127.0.0.1",
  AGENT_MAX_TOOL_CALLS: "24"
});

let sequence = 0;

async function seed(): Promise<{ userId: string; workspaceId: string; agentId: string }> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `m9a-user-${sequence}-${Date.now()}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `M9A Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const agent = await getOrCreateAgent(prisma, user.id);
  return { userId: user.id, workspaceId: workspace.id, agentId: agent.id };
}

async function seedSandbox(userId: string, agentId: string): Promise<{ sandboxId: string; token: string }> {
  const sandbox = await prisma.agentSandbox.create({
    data: {
      agentId,
      userId,
      driver: "EXTERNAL",
      status: "READY",
      endpoint: "http://127.0.0.1:9",
      runtimeVersion: "1.0.0"
    }
  });
  return { sandboxId: sandbox.id, token: deriveSandboxToken(sandbox.id, config.internalSecret) };
}

describeDb("M9-A canonical foundation", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates one Personal Agent per user idempotently", async () => {
    const { userId } = await seed();
    const first = await getOrCreateAgent(prisma, userId);
    const second = await getOrCreateAgent(prisma, userId);
    expect(first.id).toBe(second.id);
    expect(first.ownerType).toBe("USER");
    expect(first.ownerUserId).toBe(userId);
  });

  it("binds a conversation to one workspace and rejects cross-workspace context", async () => {
    const a = await seed();
    const b = await seed();
    const conversation = await createConversation({
      userId: a.userId,
      workspaceId: a.workspaceId,
      title: "Test"
    });
    expect(conversation.workspaceId).toBe(a.workspaceId);
    expect(conversation.userId).toBe(a.userId);

    const project = await prisma.project.create({
      data: { workspaceId: b.workspaceId, name: "Other project" }
    });
    await expect(
      createConversation({
        userId: a.userId,
        workspaceId: a.workspaceId,
        context: { projectId: project.id }
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("creates a message, run and durable task; replays by idempotency key", async () => {
    const a = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const key = `idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const first = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Hello",
      idempotencyKey: key
    });
    const replay = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Hello",
      idempotencyKey: key
    });
    expect(replay.run.id).toBe(first.run.id);
    expect(first.run.status).toBe("QUEUED");
    await expect(
      createMessageAndRun({
        conversationId: conversation.id,
        userId: a.userId,
        workspaceId: a.workspaceId,
        content: "Different content",
        idempotencyKey: key
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const task = await prisma.backgroundTask.findFirst({
      where: { workspaceId: a.workspaceId, type: "agent.run" }
    });
    expect(task).not.toBeNull();
    expect((task?.payload as { runId?: string }).runId).toBe(first.run.id);

    // A second distinct run while the first is live is rejected before a new
    // message is written.
    await expect(
      createMessageAndRun({
        conversationId: conversation.id,
        userId: a.userId,
        workspaceId: a.workspaceId,
        content: "Second"
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("does not leave an orphan message when concurrent sends are rejected", async () => {
    const a = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const results = await Promise.allSettled([
      createMessageAndRun({
        conversationId: conversation.id,
        userId: a.userId,
        workspaceId: a.workspaceId,
        content: "concurrent one"
      }),
      createMessageAndRun({
        conversationId: conversation.id,
        userId: a.userId,
        workspaceId: a.workspaceId,
        content: "concurrent two"
      })
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected && rejected.status === "rejected" ? rejected.reason : null).toMatchObject({
      code: "CONFLICT"
    });
    expect(await prisma.agentMessage.count({ where: { conversationId: conversation.id } })).toBe(1);
    expect(await prisma.agentRun.count({ where: { conversationId: conversation.id } })).toBe(1);
  });

  it("maps an interrupted Hermes run to recoverable PAUSED", async () => {
    const a = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const created = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Interrupted"
    });
    const run = await prisma.agentRun.update({
      where: { id: created.run.id },
      data: { status: "RUNNING" }
    });
    const state: BridgeState = { assistantText: "", nextStepSeq: 0, lastHermesSeq: null };
    const terminal = await applyHermesEvent({
      db: prisma,
      run,
      event: {
        seq: 4,
        type: "run.interrupted",
        data: { seq: 4, error: "gateway stopped" }
      },
      state
    });
    expect(terminal.status).toBe("PAUSED");
    const fresh = await prisma.agentRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(fresh.status).toBe("PAUSED");
    expect(fresh.errorCode).toBe("runtime_interrupted");
  });

  it("enforces ownership on conversation and run reads", async () => {
    const a = await seed();
    const b = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const created = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Private"
    });
    await expect(
      getConversation({ conversationId: conversation.id, userId: b.userId, workspaceId: b.workspaceId })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      getRun({ runId: created.run.id, userId: b.userId, workspaceId: b.workspaceId })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("cancels a queued run and its background task", async () => {
    const a = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const created = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Cancel me"
    });
    const cancelled = await cancelRun({
      runId: created.run.id,
      userId: a.userId,
      workspaceId: a.workspaceId
    });
    expect(cancelled.status).toBe("CANCELLED");
    const task = await prisma.backgroundTask.findFirst({
      where: { workspaceId: a.workspaceId, type: "agent.run" }
    });
    expect(task?.status).toBe("CANCELLED");
  });

  it("resolves session identity in the Tool Gateway and rejects forged identity", async () => {
    const a = await seed();
    const sandbox = await seedSandbox(a.userId, a.agentId);
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const created = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Tool test"
    });
    await prisma.agentRun.update({ where: { id: created.run.id }, data: { status: "RUNNING" } });

    const identity = await authenticateSandboxRequest({
      token: sandbox.token,
      db: prisma,
      config
    });
    expect(identity.agent.id).toBe(a.agentId);

    const result = await executeToolCall({
      db: prisma,
      config,
      identity,
      sessionId: conversation.hermesSessionId,
      toolName: "research.get_run_context",
      args: {}
    });
    expect(result.ok).toBe(true);
    expect((result.data as { workspaceId: string }).workspaceId).toBe(a.workspaceId);

    await expect(
      executeToolCall({
        db: prisma,
        config,
        identity,
        sessionId: conversation.hermesSessionId,
        toolName: "research.get_run_context",
        args: { userId: "attacker" }
      })
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });

  it("denies a sandbox token for another user's session", async () => {
    const a = await seed();
    const b = await seed();
    const sandboxB = await seedSandbox(b.userId, b.agentId);
    const conversationA = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const created = await createMessageAndRun({
      conversationId: conversationA.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "A only"
    });
    await prisma.agentRun.update({ where: { id: created.run.id }, data: { status: "RUNNING" } });

    const identityB = await authenticateSandboxRequest({ token: sandboxB.token, db: prisma, config });
    await expect(
      executeToolCall({
        db: prisma,
        config,
        identity: identityB,
        sessionId: conversationA.hermesSessionId,
        toolName: "research.get_run_context",
        args: {}
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("mirrors Hermes events idempotently and finalizes the run", async () => {
    const a = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const created = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Event test"
    });
    const run = await prisma.agentRun.update({
      where: { id: created.run.id },
      data: { status: "RUNNING" }
    });
    const state: BridgeState = { assistantText: "", nextStepSeq: 0, lastHermesSeq: null };

    await appendRunEvent({
      db: prisma,
      runId: run.id,
      source: "HERMES",
      eventType: "run.started",
      hermesEventSeq: 0,
      payload: { seq: 0 }
    });
    await appendRunEvent({
      db: prisma,
      runId: run.id,
      source: "HERMES",
      eventType: "run.started",
      hermesEventSeq: 0,
      payload: { seq: 0 }
    });
    const eventsAfterDuplicate = await prisma.agentRunEvent.count({ where: { runId: run.id } });
    expect(eventsAfterDuplicate).toBe(1);

    await applyHermesEvent({
      db: prisma,
      run,
      event: {
        seq: 1,
        type: "tool.started",
        data: { tool: "research.get_run_context", tool_call_id: "call-1", seq: 1 }
      },
      state
    });
    await applyHermesEvent({
      db: prisma,
      run,
      event: {
        seq: 2,
        type: "tool.completed",
        data: { tool: "research.get_run_context", tool_call_id: "call-1", duration: 0.2, error: false, seq: 2 }
      },
      state
    });
    const terminal = await applyHermesEvent({
      db: prisma,
      run,
      event: {
        seq: 3,
        type: "run.completed",
        data: { output: "Final answer", usage: { total_tokens: 12 }, seq: 3 }
      },
      state
    });
    expect(terminal.terminal).toBe(true);
    expect(state.assistantText).toBe("Final answer");

    const finished = await prisma.agentRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(finished.status).toBe("SUCCEEDED");
    expect(finished.finishedAt).not.toBeNull();

    await persistAssistantMessage({
      db: prisma,
      run: finished,
      content: state.assistantText,
      status: "COMPLETE"
    });
    const assistant = await prisma.agentMessage.findFirst({
      where: { runId: run.id, role: "ASSISTANT" }
    });
    expect(assistant?.content).toBe("Final answer");
  });



  it("is idempotent for repeated non-terminal SSE frames", async () => {
    const a = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const created = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Duplicate frames"
    });
    const run = await prisma.agentRun.update({
      where: { id: created.run.id },
      data: { status: "RUNNING" }
    });
    const state: BridgeState = { assistantText: "", nextStepSeq: 0, lastHermesSeq: null };
    const toolStarted = {
      seq: 1,
      type: "tool.started",
      data: { seq: 1, tool: "research_get_run_context", tool_call_id: "dup-call" }
    };
    await applyHermesEvent({ db: prisma, run, event: toolStarted, state });
    await applyHermesEvent({ db: prisma, run, event: toolStarted, state });
    expect(await prisma.agentStep.count({ where: { runId: run.id } })).toBe(1);
    expect(await prisma.agentToolCall.count({ where: { runId: run.id } })).toBe(1);

    const delta = { seq: 2, type: "message.delta", data: { seq: 2, delta: "hello " } };
    await applyHermesEvent({ db: prisma, run, event: delta, state });
    await applyHermesEvent({ db: prisma, run, event: delta, state });
    expect(state.assistantText).toBe("hello ");
    const restored = await loadBridgeState(prisma, run.id);
    expect(restored.assistantText).toBe("hello ");
    expect(restored.lastHermesSeq).toBe(2);
  });

  it("merges the event projection into the authoritative gateway tool row", async () => {
    const a = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const created = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Tool merge"
    });
    const run = await prisma.agentRun.update({
      where: { id: created.run.id },
      data: { status: "RUNNING" }
    });
    const gatewayRow = await prisma.agentToolCall.create({
      data: {
        runId: run.id,
        toolName: "research.get_run_context",
        toolVersion: "1.0.0",
        status: "SUCCEEDED",
        authorization: "ALLOWED",
        resultBytes: 309,
        outputPreview: { workspaceId: a.workspaceId }
      }
    });
    const state: BridgeState = { assistantText: "", nextStepSeq: 0, lastHermesSeq: null };
    await applyHermesEvent({
      db: prisma,
      run,
      event: { seq: 1, type: "tool.started", data: { seq: 1, tool: "research_get_run_context", tool_call_id: "merge-call" } },
      state
    });
    await applyHermesEvent({
      db: prisma,
      run,
      event: { seq: 2, type: "tool.completed", data: { seq: 2, tool: "research_get_run_context", tool_call_id: "merge-call", duration: 0.1, error: false } },
      state
    });
    const rows = await prisma.agentToolCall.findMany({ where: { runId: run.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(gatewayRow.id);
    expect(rows[0]?.toolName).toBe("research.get_run_context");
    expect(rows[0]?.hermesToolCallId).toBe("merge-call");
    expect(rows[0]?.stepId).not.toBeNull();
    expect(await prisma.agentStep.count({ where: { runId: run.id } })).toBe(1);
  });

  it("never overwrites a cancelled run with a late successful completion", async () => {
    const a = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    const created = await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "Cancel then late success"
    });
    const run = await prisma.agentRun.update({
      where: { id: created.run.id },
      data: { status: "CANCELLED", finishedAt: new Date() }
    });
    const state: BridgeState = { assistantText: "", nextStepSeq: 0, lastHermesSeq: null };
    const terminal = await applyHermesEvent({
      db: prisma,
      run,
      event: { seq: 9, type: "run.completed", data: { seq: 9, output: "late success" } },
      state
    });
    expect(terminal.status).toBe("CANCELLED");
    const fresh = await prisma.agentRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(fresh.status).toBe("CANCELLED");
  });

  it("does not create human ActivitySession rows", async () => {
    const before = await prisma.activitySession.count();
    const a = await seed();
    const conversation = await createConversation({ userId: a.userId, workspaceId: a.workspaceId });
    await createMessageAndRun({
      conversationId: conversation.id,
      userId: a.userId,
      workspaceId: a.workspaceId,
      content: "No human time"
    });
    const after = await prisma.activitySession.count();
    expect(after).toBe(before);
  });
});

// Keep the generated client import referenced so the test file type-checks
// even when the DB suite is skipped.
export type _Client = PrismaClient;
