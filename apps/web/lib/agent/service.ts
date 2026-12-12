/**
 * M9-A — canonical Agent service.
 *
 * All operations resolve identity from the authenticated session and the route
 * Workspace. No client-supplied user/workspace/role is trusted. Conversations
 * are Workspace-bound; runs are idempotent and enforce one live run per
 * conversation/agent via DB constraints.
 */
import { randomUUID } from "node:crypto";
import type { Agent, AgentConversation, AgentRun, Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "@paper-viewer/db";
import { recordAuditSafe } from "../audit";
import { createTask } from "../background/store";
import { AgentError } from "./errors";
import { AGENT_RUN_TASK_TYPE } from "./config";
import { buildContextCard, renderContextCard } from "./context";
import { cancelRunApprovals } from "./actions/approvals";

type Db = PrismaClient;

const ACTIVE_RUN_STATUSES = ["QUEUED", "RUNNING", "CANCELLING", "WAITING_APPROVAL"] as const;
const MAX_CONTENT = 20_000;

export type AgentContextInput = {
  projectId?: string | null | undefined;
  taskId?: string | null | undefined;
  paperId?: string | null | undefined;
  topicId?: string | null | undefined;
};

export async function getOrCreateAgent(db: Db, userId: string): Promise<Agent> {
  const existing = await db.agent.findUnique({ where: { ownerUserId: userId } });
  if (existing) return existing;
  try {
    return await db.agent.create({
      data: { ownerType: "USER", ownerUserId: userId, name: "Research Agent" }
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002") {
      const raced = await db.agent.findUnique({ where: { ownerUserId: userId } });
      if (raced) return raced;
    }
    throw error;
  }
}

async function validateContext(
  db: Db,
  workspaceId: string,
  context: AgentContextInput
): Promise<void> {
  if (context.projectId) {
    const project = await db.project.findFirst({
      where: { id: context.projectId, workspaceId },
      select: { id: true }
    });
    if (!project) throw new AgentError("NOT_FOUND", "Project not found");
  }
  if (context.taskId) {
    const task = await db.researchTask.findFirst({
      where: { id: context.taskId, workspaceId },
      select: { id: true }
    });
    if (!task) throw new AgentError("NOT_FOUND", "Task not found");
  }
  if (context.paperId) {
    const link = await db.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId, paperId: context.paperId } },
      select: { state: true }
    });
    if (!link || link.state !== "visible") throw new AgentError("NOT_FOUND", "Paper not found");
  }
  if (context.topicId) {
    const topic = await db.topic.findFirst({
      where: { id: context.topicId, workspaceId, archivedAt: null },
      select: { id: true }
    });
    if (!topic) throw new AgentError("NOT_FOUND", "Topic not found");
  }
}

export async function createConversation(input: {
  db?: Db;
  userId: string;
  workspaceId: string;
  title?: string | null;
  context?: AgentContextInput;
}): Promise<AgentConversation> {
  const db = input.db ?? defaultPrisma;
  const context = input.context ?? {};
  await validateContext(db, input.workspaceId, context);
  const agent = await getOrCreateAgent(db, input.userId);
  const conversation = await db.agentConversation.create({
    data: {
      agentId: agent.id,
      userId: input.userId,
      workspaceId: input.workspaceId,
      title: input.title?.slice(0, 200) ?? null,
      hermesSessionId: randomUUID(),
      ...(context.projectId ? { projectId: context.projectId } : {}),
      ...(context.taskId ? { taskId: context.taskId } : {}),
      ...(context.paperId ? { paperId: context.paperId } : {}),
      ...(context.topicId ? { topicId: context.topicId } : {})
    }
  });
  await recordAuditSafe({
    workspaceId: input.workspaceId,
    workspaceName: "ResearchFlow Agent",
    actor: { id: input.userId, name: null },
    action: "AGENT_CONVERSATION_CREATED",
    targetType: "AgentConversation",
    targetId: conversation.id
  });
  return conversation;
}

export async function listConversations(input: {
  db?: Db;
  userId: string;
  workspaceId: string;
  limit?: number;
}): Promise<AgentConversation[]> {
  const db = input.db ?? defaultPrisma;
  return db.agentConversation.findMany({
    where: { userId: input.userId, workspaceId: input.workspaceId, status: "ACTIVE" },
    orderBy: [
      { lastMessageAt: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" }
    ],
    take: Math.min(Math.max(input.limit ?? 30, 1), 100)
  });
}

export async function getConversation(input: {
  db?: Db;
  conversationId: string;
  userId: string;
  workspaceId: string;
}): Promise<{
  conversation: AgentConversation;
  messages: Array<{
    id: string;
    role: string;
    status: string;
    content: string;
    citations: unknown;
    contentJson: unknown;
    seq: number;
    createdAt: Date;
    runId: string | null;
  }>;
  runs: AgentRun[];
}> {
  const db = input.db ?? defaultPrisma;
  const conversation = await db.agentConversation.findFirst({
    where: {
      id: input.conversationId,
      userId: input.userId,
      workspaceId: input.workspaceId,
      status: { not: "DELETED" }
    }
  });
  if (!conversation) throw new AgentError("NOT_FOUND", "Conversation not found");
  const [messages, runs] = await Promise.all([
    db.agentMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { seq: "asc" },
      take: 500
    }),
    db.agentRun.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: "desc" },
      take: 50
    })
  ]);
  return {
    conversation,
    messages: messages.map((message) => ({
      id: message.id,
      role: message.role,
      status: message.status,
      content: message.content,
      citations: message.citations,
      contentJson: message.contentJson,
      seq: message.seq,
      createdAt: message.createdAt,
      runId: message.runId
    })),
    runs
  };
}

export async function createMessageAndRun(input: {
  db?: Db;
  conversationId: string;
  userId: string;
  workspaceId: string;
  content: string;
  idempotencyKey?: string | null;
}): Promise<{ run: AgentRun; messageId: string }> {
  const db = input.db ?? defaultPrisma;
  const content = input.content.trim();
  if (content.length === 0 || content.length > MAX_CONTENT) {
    throw new AgentError("INVALID_ARGUMENT", "Message must be between 1 and 20000 characters");
  }
  const conversation = await db.agentConversation.findFirst({
    where: {
      id: input.conversationId,
      userId: input.userId,
      workspaceId: input.workspaceId,
      status: "ACTIVE"
    }
  });
  if (!conversation) throw new AgentError("NOT_FOUND", "Conversation not found");

  const idempotencyKey = (input.idempotencyKey ?? randomUUID()).slice(0, 200);
  if (input.idempotencyKey) {
    const replay = await db.agentRun.findUnique({ where: { idempotencyKey } });
    if (replay) {
      const original = replay.inputMessageId
        ? await db.agentMessage.findUnique({ where: { id: replay.inputMessageId }, select: { content: true } })
        : null;
      if (original && original.content !== content) {
        throw new AgentError("CONFLICT", "Idempotency key was reused with different content");
      }
      return { run: replay, messageId: replay.inputMessageId ?? "" };
    }
  }
  const active = await db.agentRun.findFirst({
    where: {
      OR: [
        { conversationId: conversation.id },
        { agentId: conversation.agentId }
      ],
      status: { in: [...ACTIVE_RUN_STATUSES] }
    },
    select: { id: true, conversationId: true }
  });
  if (active) {
    throw new AgentError(
      "CONFLICT",
      active.conversationId === conversation.id
        ? "A run is already active for this conversation"
        : "The Agent is already running a task"
    );
  }

  let run: AgentRun;
  let messageId: string;
  try {
    // Message + run creation is atomic: the partial unique live-run index
    // rejects a concurrent second run and rolls back its message, so a rejected
    // send can never leave an orphan user message in canonical history.
    const created = await db.$transaction(async (tx) => {
      const lastMessage = await tx.agentMessage.aggregate({
        where: { conversationId: conversation.id },
        _max: { seq: true }
      });
      const messageSeq = (lastMessage._max.seq ?? -1) + 1;
      const message = await tx.agentMessage.create({
        data: {
          conversationId: conversation.id,
          role: "USER",
          status: "COMPLETE",
          content,
          seq: messageSeq
        }
      });
      const newRun = await tx.agentRun.create({
        data: {
          conversationId: conversation.id,
          agentId: conversation.agentId,
          workspaceId: conversation.workspaceId,
          runAsUserId: input.userId,
          status: "QUEUED",
          hermesSessionId: conversation.hermesSessionId,
          idempotencyKey,
          inputMessageId: message.id
        }
      });
      return { message, run: newRun };
    });
    run = created.run;
    messageId = created.message.id;
  } catch (error) {
    const code = typeof error === "object" && error !== null ? (error as { code?: string }).code : undefined;
    if (code === "P2002") {
      const existing = await db.agentRun.findUnique({ where: { idempotencyKey } });
      if (existing) return { run: existing, messageId: existing.inputMessageId ?? "" };
      throw new AgentError("CONFLICT", "A run is already active for this conversation or agent");
    }
    throw error;
  }

  const card = await buildContextCard({
    db,
    workspaceId: conversation.workspaceId,
    projectId: conversation.projectId,
    taskId: conversation.taskId,
    paperId: conversation.paperId,
    topicId: conversation.topicId
  });
  await db.agentRun.update({
    where: { id: run.id },
    data: { request: { contextCard: renderContextCard(card) } as Prisma.InputJsonValue }
  });
  await db.agentConversation.update({
    where: { id: conversation.id },
    data: { lastMessageAt: new Date() }
  });
  await createTask(db, {
    workspaceId: conversation.workspaceId,
    createdById: input.userId,
    type: AGENT_RUN_TASK_TYPE,
    payload: { runId: run.id } as Prisma.InputJsonValue,
    idempotencyKey: `agent.run:${run.id}`,
    maxAttempts: 1
  });
  return { run, messageId };
}

export async function getRun(input: {
  db?: Db;
  runId: string;
  userId: string;
  workspaceId: string;
}): Promise<{
  run: AgentRun;
  steps: Array<{
    id: string;
    seq: number;
    kind: string;
    status: string;
    title: string | null;
    latencyMs: number | null;
    errorCode: string | null;
    createdAt: Date;
  }>;
  toolCalls: Array<{
    id: string;
    toolName: string;
    status: string;
    authorization: string | null;
    latencyMs: number | null;
    errorCode: string | null;
    createdAt: Date;
  }>;
  approvals: Array<{
    id: string;
    status: string;
    payload: unknown;
    expiresAt: Date;
    decidedAt: Date | null;
  }>;
  artifacts: Array<{
    id: string;
    kind: string;
    status: string;
    canonicalType: string | null;
    canonicalId: string | null;
    errorCode: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
  eventCount: number;
}> {
  const db = input.db ?? defaultPrisma;
  const run = await db.agentRun.findFirst({
    where: { id: input.runId, workspaceId: input.workspaceId, runAsUserId: input.userId }
  });
  if (!run) throw new AgentError("NOT_FOUND", "Run not found");
  const [steps, toolCalls, eventCount, approvals, artifacts] = await Promise.all([
    db.agentStep.findMany({
      where: { runId: run.id },
      orderBy: { seq: "asc" },
      take: 500
    }),
    db.agentToolCall.findMany({
      where: { runId: run.id },
      orderBy: { createdAt: "asc" },
      take: 500
    }),
    db.agentRunEvent.count({ where: { runId: run.id } }),
    db.agentApproval.findMany({
      where: { runId: run.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, status: true, payload: true, expiresAt: true, decidedAt: true }
    }),
    db.agentArtifact.findMany({
      where: { runId: run.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        kind: true,
        status: true,
        canonicalType: true,
        canonicalId: true,
        errorCode: true,
        createdAt: true,
        updatedAt: true
      }
    })
  ]);
  return {
    run,
    steps: steps.map((step) => ({
      id: step.id,
      seq: step.seq,
      kind: step.kind,
      status: step.status,
      title: step.title,
      latencyMs: step.latencyMs,
      errorCode: step.errorCode,
      createdAt: step.createdAt
    })),
    toolCalls: toolCalls.map((call) => ({
      id: call.id,
      toolName: call.toolName,
      status: call.status,
      authorization: call.authorization,
      latencyMs: call.latencyMs,
      errorCode: call.errorCode,
      createdAt: call.createdAt
    })),
    approvals: approvals.map((approval) => ({
      id: approval.id,
      status: approval.status,
      payload: approval.payload,
      expiresAt: approval.expiresAt,
      decidedAt: approval.decidedAt
    })),
    artifacts,
    eventCount
  };
}

export async function listRunEvents(input: {
  db?: Db;
  runId: string;
  userId: string;
  workspaceId: string;
  afterSeq?: number;
  limit?: number;
}): Promise<Array<{ seq: number; eventType: string; source: string; createdAt: Date; payload: unknown }>> {
  const db = input.db ?? defaultPrisma;
  const run = await db.agentRun.findFirst({
    where: { id: input.runId, workspaceId: input.workspaceId, runAsUserId: input.userId },
    select: { id: true }
  });
  if (!run) throw new AgentError("NOT_FOUND", "Run not found");
  const events = await db.agentRunEvent.findMany({
    where: { runId: run.id, ...(input.afterSeq !== undefined ? { seq: { gt: input.afterSeq } } : {}) },
    orderBy: { seq: "asc" },
    take: Math.min(Math.max(input.limit ?? 200, 1), 1_000)
  });
  return events.map((event) => ({
    seq: event.seq,
    eventType: event.eventType,
    source: event.source,
    createdAt: event.createdAt,
    payload: event.payload
  }));
}

export async function cancelRun(input: {
  db?: Db;
  runId: string;
  userId: string;
  workspaceId: string;
  stopHermes?: (run: AgentRun) => Promise<void>;
}): Promise<AgentRun> {
  const db = input.db ?? defaultPrisma;
  const run = await db.agentRun.findFirst({
    where: { id: input.runId, workspaceId: input.workspaceId, runAsUserId: input.userId }
  });
  if (!run) throw new AgentError("NOT_FOUND", "Run not found");
  if (!(ACTIVE_RUN_STATUSES as readonly string[]).includes(run.status)) return run;

  if (run.status === "QUEUED") {
    const updated = await db.agentRun.updateMany({
      where: { id: run.id, status: "QUEUED" },
      data: { status: "CANCELLED", finishedAt: new Date() }
    });
    if (updated.count > 0) {
      await db.backgroundTask
        .updateMany({
          where: {
            workspaceId: run.workspaceId,
            type: AGENT_RUN_TASK_TYPE,
            status: { in: ["PENDING", "QUEUED"] },
            payload: { path: ["runId"], equals: run.id }
          },
          data: { status: "CANCELLED", finishedAt: new Date() }
        })
        .catch(() => undefined);
      await recordAuditSafe({
        workspaceId: run.workspaceId,
        workspaceName: "ResearchFlow Agent",
        actor: { id: input.userId, name: null },
        action: "AGENT_RUN_CANCELLED",
        targetType: "AgentRun",
        targetId: run.id
      });
      await cancelRunApprovals({ db, runId: run.id }).catch(() => undefined);
      const fresh = await db.agentRun.findUnique({ where: { id: run.id } });
      return fresh ?? run;
    }
  }

  await db.agentRun.updateMany({
    where: { id: run.id, status: { in: ["RUNNING", "WAITING_APPROVAL", "QUEUED"] } },
    data: { status: "CANCELLING" }
  });
  await cancelRunApprovals({ db, runId: run.id }).catch(() => undefined);
  if (run.hermesRunId && input.stopHermes) {
    await input.stopHermes(run).catch(() => undefined);
  }
  await recordAuditSafe({
    workspaceId: run.workspaceId,
    workspaceName: "ResearchFlow Agent",
    actor: { id: input.userId, name: null },
    action: "AGENT_RUN_CANCELLED",
    targetType: "AgentRun",
    targetId: run.id
  });
  const fresh = await db.agentRun.findUnique({ where: { id: run.id } });
  return fresh ?? run;
}

export async function getAgentOverview(input: {
  db?: Db;
  userId: string;
  workspaceId: string;
}): Promise<{
  agent: Agent;
  sandbox: { status: string; runtimeVersion: string | null; lastHealthyAt: Date | null } | null;
  activeRun: AgentRun | null;
  recentRuns: AgentRun[];
}> {
  const db = input.db ?? defaultPrisma;
  const agent = await getOrCreateAgent(db, input.userId);
  const [sandbox, activeRun, recentRuns] = await Promise.all([
    db.agentSandbox.findUnique({
      where: { userId: input.userId },
      select: { status: true, runtimeVersion: true, lastHealthyAt: true }
    }),
    db.agentRun.findFirst({
      where: {
        agentId: agent.id,
        runAsUserId: input.userId,
        status: { in: [...ACTIVE_RUN_STATUSES] }
      },
      orderBy: { createdAt: "desc" }
    }),
    db.agentRun.findMany({
      where: { agentId: agent.id, runAsUserId: input.userId, workspaceId: input.workspaceId },
      orderBy: { createdAt: "desc" },
      take: 20
    })
  ]);
  return { agent, sandbox, activeRun, recentRuns };
}
