/**
 * M9-D — exact-payload domain approvals.
 *
 * This module reuses the canonical `AgentApproval` / `AgentArtifact` tables and
 * the existing audit + run-event infrastructure. It is not a second approval
 * engine: it is the ResearchFlow-owned bridge between a proposed canonical
 * action and the human decision that authorizes it.
 *
 * Invariants:
 *   - only the authenticated run owner can decide;
 *   - the stored payload is the only executable payload;
 *   - the payload hash is checked before execution;
 *   - the run, Workspace and membership are revalidated at decision time;
 *   - a sensitive tool is never executed by the Tool Gateway directly;
 *   - replaying a decision never repeats the canonical mutation.
 */
import type {
  AgentApproval,
  AgentArtifact,
  AgentConversation,
  AgentRun,
  Prisma,
  PrismaClient,
  Workspace,
  WorkspaceMembership
} from "@prisma/client";
import { recordAuditSafe } from "../../audit";
import type { AgentConfig } from "../config";
import { AgentError } from "../errors";
import { appendRunEvent } from "../event-bridge";
import { hashPayload } from "../security";
import type { AgentToolManifest } from "../tools/types";
import { getAgentTool } from "../tools/registry";
import { actionPermissionAllows, getAgentActionPolicy } from "./policy";
import { buildTrustedToolContext } from "./execution";
import { getReadingReport, getResearchFinding } from "../../research-outputs";
import { getResearchTask } from "../../research-tasks";

type Db = PrismaClient;

const MAX_LIST = 50;

export type ApprovalDecision = "APPROVE" | "REJECT";

export type ApprovalPayload = {
  version: 1;
  tool: string;
  toolVersion: string;
  args: Record<string, unknown>;
  target: { type: string; id: string | null; label: string };
  /**
   * Hash of the canonical target content/version at staging time. When present,
   * the decision re-reads the target and refuses if it changed after the user
   * was shown the approval.
   */
  targetHash?: string;
  consequences: string[];
  artifactId?: string;
  runId: string;
  workspaceId: string;
  requestedAt: string;
};

export type ApprovalView = {
  id: string;
  status: AgentApproval["status"];
  tool: string;
  target: { type: string; id: string | null; label: string };
  consequences: string[];
  args: Record<string, unknown>;
  payloadHash: string;
  runId: string;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  artifact: {
    id: string;
    status: AgentArtifact["status"];
    canonicalType: string | null;
    canonicalId: string | null;
    errorCode: string | null;
  } | null;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function payloadOf(approval: AgentApproval): ApprovalPayload | null {
  const record = asRecord(approval.payload);
  if (record.version !== 1 || typeof record.tool !== "string") return null;
  return record as unknown as ApprovalPayload;
}

export function approvalPayloadHash(input: {
  tool: string;
  toolVersion: string;
  args: Record<string, unknown>;
}): string {
  return hashPayload({ tool: input.tool, toolVersion: input.toolVersion, args: input.args });
}

type DescribedTarget = {
  target: { type: string; id: string | null; label: string };
  targetHash?: string;
};

async function describeTarget(input: {
  db: Db;
  workspaceId: string;
  userId: string;
  args: Record<string, unknown>;
}): Promise<DescribedTarget> {
  const args = input.args;
  if (typeof args.taskId === "string") {
    const task = await getResearchTask(
      { workspaceId: input.workspaceId, taskId: args.taskId, includeArchived: true },
      input.db
    ).catch(() => null);
    if (!task) throw new AgentError("NOT_FOUND", "Task not found or not readable");
    return {
      target: { type: "task", id: args.taskId, label: task.title },
      targetHash: hashPayload({
        title: task.title,
        description: task.description,
        status: task.status,
        priority: task.priority,
        dueAt: task.dueAt,
        assigneeId: task.assignee?.id ?? null
      })
    };
  }
  if (typeof args.reportId === "string") {
    const report = await getReadingReport(
      {
        workspaceId: input.workspaceId,
        viewerId: input.userId,
        reportId: args.reportId,
        includeArchived: true
      },
      input.db
    ).catch(() => null);
    if (!report) throw new AgentError("NOT_FOUND", "Report not found or not readable");
    return {
      target: { type: "report", id: args.reportId, label: report.title },
      targetHash: hashPayload({
        title: report.title,
        body: report.body,
        status: report.status,
        visibility: report.visibility,
        citations: report.citations
      })
    };
  }
  if (typeof args.findingId === "string") {
    const finding = await getResearchFinding(
      {
        workspaceId: input.workspaceId,
        viewerId: input.userId,
        findingId: args.findingId,
        includeArchived: true
      },
      input.db
    ).catch(() => null);
    if (!finding) throw new AgentError("NOT_FOUND", "Finding not found or not readable");
    return {
      target: {
        type: "finding",
        id: args.findingId,
        label: finding.statement.slice(0, 200)
      },
      targetHash: hashPayload({
        statement: finding.statement,
        detail: finding.detail,
        status: finding.status,
        claimKind: finding.claimKind,
        citations: finding.citations
      })
    };
  }
  if (typeof args.paperId === "string") {
    const paper = await input.db.paper.findUnique({
      where: { id: args.paperId },
      select: { title: true }
    });
    return { target: { type: "paper", id: args.paperId, label: paper?.title ?? args.paperId } };
  }
  if (typeof args.assigneeEmail === "string") {
    return { target: { type: "member", id: null, label: args.assigneeEmail.slice(0, 200) } };
  }
  return { target: { type: "workspace", id: null, label: "Workspace" } };
}

export type StageApprovalResult = {
  approval: AgentApproval;
  artifact: AgentArtifact;
  payload: ApprovalPayload;
  replayed: boolean;
};

/**
 * Persist a pending approval for a sensitive action. The Tool Gateway calls
 * this instead of executing the manifest. Repeated tool calls reuse the same
 * approval row because `idempotencyKey` is unique.
 */
export async function stageApproval(input: {
  db: Db;
  config: AgentConfig;
  run: AgentRun;
  conversation: AgentConversation;
  workspace: Pick<Workspace, "id" | "name">;
  membership: WorkspaceMembership;
  toolCallId: string;
  manifest: AgentToolManifest;
  args: Record<string, unknown>;
}): Promise<StageApprovalResult> {
  const policy = getAgentActionPolicy(input.manifest.name);
  if (!policy || policy.approval !== "REQUIRED") {
    throw new AgentError("FORBIDDEN", "This action is not approval-gated");
  }
  if (!actionPermissionAllows(policy.permission, input.membership.role as "owner" | "admin" | "member")) {
    throw new AgentError("FORBIDDEN", "You are not allowed to request this action");
  }

  const payloadHash = approvalPayloadHash({
    tool: input.manifest.name,
    toolVersion: input.manifest.version,
    args: input.args
  });
  const idempotencyKey = `agent-approval:${input.run.id}:${input.toolCallId}:${payloadHash}`.slice(0, 230);
  const existing = await input.db.agentApproval.findUnique({ where: { idempotencyKey } });
  if (existing) {
    const payload = payloadOf(existing);
    if (!payload) throw new AgentError("CONFLICT", "Stored approval payload is invalid");
    const artifact = payload.artifactId
      ? await input.db.agentArtifact.findUnique({ where: { id: payload.artifactId } })
      : await input.db.agentArtifact.findFirst({ where: { runId: input.run.id, kind: input.manifest.name } });
    if (!artifact) throw new AgentError("CONFLICT", "Approval artifact is missing");
    return { approval: existing, artifact, payload, replayed: true };
  }

  const described = await describeTarget({
    db: input.db,
    workspaceId: input.workspace.id,
    userId: input.run.runAsUserId,
    args: input.args
  }).catch((error: unknown) => {
    if (error instanceof AgentError) throw error;
    const status = (error as { status?: unknown } | null)?.status;
    const message = (error as { message?: unknown } | null)?.message;
    throw new AgentError(
      status === 403 ? "FORBIDDEN" : status === 404 ? "NOT_FOUND" : "INVALID_ARGUMENT",
      typeof message === "string" ? message.slice(0, 300) : "The target is not available"
    );
  });
  const now = new Date();
  const expiresAt = new Date(now.getTime() + input.config.approvalTtlMs);
  const target = described.target;
  const payload: ApprovalPayload = {
    version: 1,
    tool: input.manifest.name,
    toolVersion: input.manifest.version,
    args: input.args,
    target,
    ...(described.targetHash ? { targetHash: described.targetHash } : {}),
    consequences: [...policy.consequences],
    runId: input.run.id,
    workspaceId: input.workspace.id,
    requestedAt: now.toISOString()
  };

  let approval: AgentApproval;
  try {
    approval = await input.db.agentApproval.create({
      data: {
        runId: input.run.id,
        toolCallId: input.toolCallId,
        status: "PENDING",
        payloadHash,
        payload: payload as unknown as Prisma.InputJsonValue,
        idempotencyKey,
        requestedByUserId: input.run.runAsUserId,
        expiresAt
      }
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002") {
      const raced = await input.db.agentApproval.findUnique({ where: { idempotencyKey } });
      if (raced) {
        const racedPayload = payloadOf(raced);
        if (!racedPayload) throw new AgentError("CONFLICT", "Stored approval payload is invalid");
        const artifact = racedPayload.artifactId
          ? await input.db.agentArtifact.findUnique({ where: { id: racedPayload.artifactId } })
          : await input.db.agentArtifact.findFirst({ where: { runId: input.run.id, kind: input.manifest.name } });
        if (!artifact) throw new AgentError("CONFLICT", "Approval artifact is missing");
        return { approval: raced, artifact, payload: racedPayload, replayed: true };
      }
    }
    throw error;
  }

  let artifact: AgentArtifact;
  try {
    artifact = await input.db.agentArtifact.create({
      data: {
        runId: input.run.id,
        kind: input.manifest.name,
        status: "PROPOSED",
        idempotencyKey: `agent-approval-artifact:${approval.id}`.slice(0, 230),
        payload: {
          target,
          consequences: payload.consequences
        } as Prisma.InputJsonValue
      }
    });
  } catch (error) {
    await input.db.agentApproval.delete({ where: { id: approval.id } }).catch(() => undefined);
    throw error;
  }

  const withArtifact: ApprovalPayload = { ...payload, artifactId: artifact.id };
  approval = await input.db.agentApproval.update({
    where: { id: approval.id },
    data: { payload: withArtifact as unknown as Prisma.InputJsonValue }
  });

  if (input.run.status === "RUNNING" || input.run.status === "QUEUED") {
    await input.db.agentRun.updateMany({
      where: { id: input.run.id, status: { in: ["RUNNING", "QUEUED"] } },
      data: { status: "WAITING_APPROVAL" }
    });
  }

  await appendRunEvent({
    db: input.db,
    runId: input.run.id,
    source: "RESEARCHFLOW",
    eventType: "approval.requested",
    payload: {
      approvalId: approval.id,
      artifactId: artifact.id,
      tool: input.manifest.name,
      target,
      expiresAt: expiresAt.toISOString()
    }
  });
  await recordAuditSafe({
    workspaceId: input.workspace.id,
    workspaceName: input.workspace.name,
    actor: { id: input.run.runAsUserId, name: null },
    action: "AGENT_APPROVAL_REQUESTED",
    targetType: target.type,
    targetId: target.id,
    metadata: {
      approvalId: approval.id,
      runId: input.run.id,
      tool: input.manifest.name,
      runIdempotency: input.run.idempotencyKey
    }
  });

  return { approval, artifact, payload: withArtifact, replayed: false };
}

export function serializeApproval(input: {
  approval: AgentApproval;
  artifact: AgentArtifact | null;
}): ApprovalView {
  const payload = payloadOf(input.approval);
  return {
    id: input.approval.id,
    status: input.approval.status,
    tool: payload?.tool ?? "unknown",
    target: payload?.target ?? { type: "workspace", id: null, label: "Workspace" },
    consequences: payload?.consequences ?? [],
    args: payload?.args ?? {},
    payloadHash: input.approval.payloadHash,
    runId: input.approval.runId,
    createdAt: input.approval.createdAt.toISOString(),
    expiresAt: input.approval.expiresAt.toISOString(),
    decidedAt: input.approval.decidedAt?.toISOString() ?? null,
    artifact: input.artifact
      ? {
          id: input.artifact.id,
          status: input.artifact.status,
          canonicalType: input.artifact.canonicalType,
          canonicalId: input.artifact.canonicalId,
          errorCode: input.artifact.errorCode
        }
      : null
  };
}

async function artifactsForApprovals(
  db: Db,
  approvals: AgentApproval[]
): Promise<Map<string, AgentArtifact>> {
  const ids = approvals
    .map((approval) => payloadOf(approval)?.artifactId)
    .filter((id): id is string => typeof id === "string");
  if (ids.length === 0) return new Map();
  const rows = await db.agentArtifact.findMany({ where: { id: { in: ids } } });
  return new Map(rows.map((row) => [row.id, row] as const));
}

export async function listApprovals(input: {
  db: Db;
  workspaceId: string;
  userId: string;
  status?: AgentApproval["status"] | undefined;
}): Promise<ApprovalView[]> {
  await expirePendingApprovals({ db: input.db, workspaceId: input.workspaceId });
  const approvals = await input.db.agentApproval.findMany({
    where: {
      requestedByUserId: input.userId,
      run: { workspaceId: input.workspaceId },
      ...(input.status ? { status: input.status } : {})
    },
    orderBy: [{ createdAt: "desc" }],
    take: MAX_LIST
  });
  const artifacts = await artifactsForApprovals(input.db, approvals);
  return approvals.map((approval) =>
    serializeApproval({
      approval,
      artifact: (() => {
        const id = payloadOf(approval)?.artifactId;
        return id ? artifacts.get(id) ?? null : null;
      })()
    })
  );
}

export async function expirePendingApprovals(input: {
  db: Db;
  workspaceId?: string | undefined;
  limit?: number | undefined;
}): Promise<number> {
  const now = new Date();
  const stale = await input.db.agentApproval.findMany({
    where: {
      status: "PENDING",
      expiresAt: { lt: now },
      ...(input.workspaceId ? { run: { workspaceId: input.workspaceId } } : {})
    },
    select: { id: true, runId: true, payload: true },
    take: Math.min(input.limit ?? 50, 200)
  });
  let expired = 0;
  for (const approval of stale) {
    const changed = await input.db.agentApproval.updateMany({
      where: { id: approval.id, status: "PENDING", expiresAt: { lt: now } },
      data: { status: "EXPIRED", decidedAt: now }
    });
    if (changed.count !== 1) continue;
    expired += 1;
    const payload = asRecord(approval.payload);
    if (typeof payload.artifactId === "string") {
      await input.db.agentArtifact
        .updateMany({
          where: { id: payload.artifactId, status: "PROPOSED" },
          data: { status: "REJECTED", errorCode: "APPROVAL_EXPIRED", errorMessage: "Approval expired" }
        })
        .catch(() => undefined);
    }
    await appendRunEvent({
      db: input.db,
      runId: approval.runId,
      source: "RESEARCHFLOW",
      eventType: "approval.expired",
      payload: { approvalId: approval.id }
    }).catch(() => undefined);
  }
  return expired;
}

export async function cancelRunApprovals(input: {
  db: Db;
  runId: string;
}): Promise<number> {
  const pending = await input.db.agentApproval.findMany({
    where: { runId: input.runId, status: "PENDING" },
    select: { id: true, payload: true },
    take: 100
  });
  let cancelled = 0;
  for (const approval of pending) {
    const changed = await input.db.agentApproval.updateMany({
      where: { id: approval.id, status: "PENDING" },
      data: { status: "CANCELLED", decidedAt: new Date() }
    });
    if (changed.count !== 1) continue;
    cancelled += 1;
    const payload = asRecord(approval.payload);
    if (typeof payload.artifactId === "string") {
      await input.db.agentArtifact
        .updateMany({
          where: { id: payload.artifactId, status: "PROPOSED" },
          data: {
            status: "REJECTED",
            errorCode: "RUN_CANCELLED",
            errorMessage: "The Agent run was cancelled"
          }
        })
        .catch(() => undefined);
    }
  }
  if (cancelled > 0) {
    await appendRunEvent({
      db: input.db,
      runId: input.runId,
      source: "RESEARCHFLOW",
      eventType: "approval.cancelled",
      payload: { count: cancelled }
    }).catch(() => undefined);
  }
  return cancelled;
}

export type DecisionResult = {
  approval: AgentApproval;
  artifact: AgentArtifact | null;
  replayed: boolean;
  canonical: { type: string | null; id: string | null } | null;
};

/**
 * Decide an approval. `approve` revalidates every authorization boundary and
 * executes the exact stored payload through the canonical tool handler, which
 * calls the canonical domain service.
 */
export async function decideApproval(input: {
  db: Db;
  config: AgentConfig;
  approvalId: string;
  workspaceId: string;
  userId: string;
  decision: ApprovalDecision;
  expectedPayloadHash?: string | undefined;
}): Promise<DecisionResult> {
  await expirePendingApprovals({ db: input.db, workspaceId: input.workspaceId });
  const approval = await input.db.agentApproval.findFirst({
    where: { id: input.approvalId, run: { workspaceId: input.workspaceId } },
    include: { run: true }
  });
  if (!approval) throw new AgentError("NOT_FOUND", "Approval not found");
  if (approval.requestedByUserId !== input.userId || approval.run.runAsUserId !== input.userId) {
    throw new AgentError("FORBIDDEN", "Only the requesting user can decide this approval");
  }
  if (input.expectedPayloadHash && input.expectedPayloadHash !== approval.payloadHash) {
    throw new AgentError("CONFLICT", "The approval payload changed after it was proposed");
  }
  const payload = payloadOf(approval);
  if (!payload) throw new AgentError("CONFLICT", "Stored approval payload is invalid");
  const recomputedHash = approvalPayloadHash({
    tool: payload.tool,
    toolVersion: payload.toolVersion,
    args: payload.args
  });
  if (recomputedHash !== approval.payloadHash) {
    throw new AgentError("CONFLICT", "Stored approval payload failed integrity validation");
  }

  const artifact = payload.artifactId
    ? await input.db.agentArtifact.findUnique({ where: { id: payload.artifactId } })
    : null;

  if (input.decision === "REJECT") {
    if (approval.status !== "PENDING") {
      if (approval.status === "REJECTED" || approval.status === "EXPIRED" || approval.status === "CANCELLED") {
        return { approval, artifact, replayed: true, canonical: null };
      }
      throw new AgentError("CONFLICT", `Approval is already ${approval.status.toLowerCase()}`);
    }
    const changed = await input.db.agentApproval.updateMany({
      where: { id: approval.id, status: "PENDING" },
      data: { status: "REJECTED", decidedByUserId: input.userId, decidedAt: new Date() }
    });
    if (changed.count !== 1) throw new AgentError("CONFLICT", "Approval changed concurrently");
    if (artifact) {
      await input.db.agentArtifact.updateMany({
        where: { id: artifact.id, status: "PROPOSED" },
        data: { status: "REJECTED", errorCode: "APPROVAL_REJECTED", errorMessage: "Rejected by the user" }
      });
    }
    await appendRunEvent({
      db: input.db,
      runId: approval.runId,
      source: "RESEARCHFLOW",
      eventType: "approval.rejected",
      payload: { approvalId: approval.id }
    });
    await recordAuditSafe({
      workspaceId: input.workspaceId,
      workspaceName: "ResearchFlow Agent",
      actor: { id: input.userId, name: null },
      action: "AGENT_APPROVAL_DECIDED",
      targetType: "AgentApproval",
      targetId: approval.id,
      outcome: "DENIED",
      metadata: {
        runId: approval.runId,
        approvalId: approval.id,
        decision: "REJECT",
        tool: payload.tool
      }
    });
    const fresh = await input.db.agentApproval.findUniqueOrThrow({ where: { id: approval.id } });
    return { approval: fresh, artifact, replayed: false, canonical: null };
  }

  // APPROVE path -----------------------------------------------------------
  // A replay of an already-executed approval is safe and must remain idempotent
  // even though execution intentionally changed the target (for example
  // DRAFT -> PUBLISHED). Check this before the content binding.
  if (artifact?.status === "EXECUTED") {
    return {
      approval,
      artifact,
      replayed: true,
      canonical: { type: artifact.canonicalType, id: artifact.canonicalId }
    };
  }

  // Bind execution to the canonical target content the user reviewed, not just
  // to the resource id. Drafts can be edited by AUTO tools while an approval is
  // pending; a changed body must be re-proposed and re-reviewed. Rejection is
  // always allowed, even when the target has changed.
  if (payload.targetHash) {
    const current = await describeTarget({
      db: input.db,
      workspaceId: input.workspaceId,
      userId: approval.run.runAsUserId,
      args: payload.args
    }).catch(() => null);
    if (!current?.targetHash || current.targetHash !== payload.targetHash) {
      throw new AgentError("CONFLICT", "The approval target changed after it was proposed");
    }
  }

  // Expiry applies to an already-APPROVED row too. A decision that was queued
  // but not executed before the TTL must not execute after it.
  if (
    (approval.status === "PENDING" || approval.status === "APPROVED") &&
    approval.expiresAt.getTime() <= Date.now()
  ) {
    if (approval.status === "PENDING") {
      await expirePendingApprovals({ db: input.db, workspaceId: input.workspaceId, limit: 1 });
    } else {
      const expired = await input.db.agentApproval.updateMany({
        where: { id: approval.id, status: "APPROVED" },
        data: { status: "EXPIRED", decidedAt: new Date() }
      });
      if (expired.count === 1 && artifact) {
        await input.db.agentArtifact.updateMany({
          where: { id: artifact.id, status: { in: ["PROPOSED", "APPROVED"] } },
          data: { status: "REJECTED", errorCode: "APPROVAL_EXPIRED", errorMessage: "Approval expired" }
        });
      }
    }
    throw new AgentError("CONFLICT", "Approval has expired");
  }
  // M12 — atomic execution claim. Two requests may both observe PENDING or
  // APPROVED; only one conditional update to EXECUTING can win. The artifact is
  // checked again after a lost claim so a completed execution is still a safe
  // idempotent replay rather than a duplicate canonical mutation.
  const claim = await input.db.agentApproval.updateMany({
    where: {
      id: approval.id,
      status: { in: ["PENDING", "APPROVED"] },
      expiresAt: { gt: new Date() }
    },
    data: {
      status: "EXECUTING",
      decidedByUserId: input.userId,
      decidedAt: new Date()
    }
  });
  if (claim.count !== 1) {
    const concurrent = await input.db.agentApproval.findUnique({ where: { id: approval.id } });
    const concurrentArtifact = artifact
      ? await input.db.agentArtifact.findUnique({ where: { id: artifact.id } })
      : null;
    if (concurrentArtifact?.status === "EXECUTED") {
      return {
        approval: concurrent ?? approval,
        artifact: concurrentArtifact,
        replayed: true,
        canonical: {
          type: concurrentArtifact.canonicalType,
          id: concurrentArtifact.canonicalId
        }
      };
    }
    if (concurrent?.status === "EXECUTING") {
      throw new AgentError("CONFLICT", "Approval is already executing");
    }
    throw new AgentError("CONFLICT", "Approval changed concurrently");
  }

  const approved = await input.db.agentApproval.findUniqueOrThrow({ where: { id: approval.id } });
  const run = await input.db.agentRun.findUniqueOrThrow({ where: { id: approval.runId } });
  if (["CANCELLING", "CANCELLED", "PAUSED", "FAILED"].includes(run.status)) {
    await cancelRunApprovals({ db: input.db, runId: run.id }).catch(() => undefined);
    throw new AgentError("CONFLICT", "The Agent run is no longer executable");
  }
  if (artifact?.status === "REJECTED") {
    throw new AgentError("CONFLICT", "This approval artifact was rejected");
  }

  const manifest = getAgentTool(payload.tool);
  const policy = getAgentActionPolicy(payload.tool);
  if (!manifest || !policy || policy.approval !== "REQUIRED" || manifest.sideEffect !== "SENSITIVE") {
    throw new AgentError("CONFLICT", "The proposed action is no longer supported");
  }
  const parsed = manifest.inputSchema.safeParse(payload.args);
  if (!parsed.success) {
    throw new AgentError("CONFLICT", "The stored action payload is invalid");
  }

  const context = await buildTrustedToolContext({ db: input.db, run, config: input.config });
  if (!actionPermissionAllows(policy.permission, context.userRole)) {
    throw new AgentError("FORBIDDEN", "You are not allowed to execute this action");
  }

  if (!artifact) {
    throw new AgentError("CONFLICT", "Approval artifact is missing");
  }

  try {
    const result = (await manifest.execute(context, parsed.data)) as {
      canonicalType?: string;
      canonicalId?: string;
      [key: string]: unknown;
    };
    const updatedArtifact = await input.db.agentArtifact.update({
      where: { id: artifact.id },
      data: {
        status: "EXECUTED",
        canonicalType: result.canonicalType ?? null,
        canonicalId: result.canonicalId ?? null,
        payload: {
          result: result as unknown as Prisma.InputJsonValue,
          approvedBy: input.userId,
          approvalId: approval.id
        } as Prisma.InputJsonValue,
        errorCode: null,
        errorMessage: null
      }
    });
    // The claim is released to its canonical post-execution state. A later
    // replay is recognized by artifact.status = EXECUTED before any claim.
    await input.db.agentApproval.updateMany({
      where: { id: approval.id, status: "EXECUTING" },
      data: { status: "APPROVED" }
    });
    await appendRunEvent({
      db: input.db,
      runId: approval.runId,
      source: "RESEARCHFLOW",
      eventType: "approval.executed",
      payload: {
        approvalId: approval.id,
        artifactId: updatedArtifact.id,
        canonicalType: updatedArtifact.canonicalType,
        canonicalId: updatedArtifact.canonicalId
      }
    });
    await recordAuditSafe({
      workspaceId: input.workspaceId,
      workspaceName: context.workspaceName,
      actor: { id: input.userId, name: null },
      action: "AGENT_ARTIFACT_CREATED",
      targetType: updatedArtifact.canonicalType ?? "AgentArtifact",
      targetId: updatedArtifact.canonicalId ?? updatedArtifact.id,
      metadata: {
        runId: approval.runId,
        approvalId: approval.id,
        artifactId: updatedArtifact.id,
        tool: payload.tool
      }
    });
    await recordAuditSafe({
      workspaceId: input.workspaceId,
      workspaceName: context.workspaceName,
      actor: { id: input.userId, name: null },
      action: "AGENT_APPROVAL_DECIDED",
      targetType: "AgentApproval",
      targetId: approval.id,
      metadata: {
        runId: approval.runId,
        approvalId: approval.id,
        decision: "APPROVE",
        tool: payload.tool
      }
    });
    const finalApproval = await input.db.agentApproval.findUniqueOrThrow({
      where: { id: approval.id }
    });
    return {
      approval: finalApproval,
      artifact: updatedArtifact,
      replayed: false,
      canonical: {
        type: updatedArtifact.canonicalType,
        id: updatedArtifact.canonicalId
      }
    };
  } catch (error) {
    const code = error instanceof AgentError ? error.code : "ACTION_FAILED";
    const message = error instanceof Error ? error.message : "Action failed";
    await input.db.agentArtifact
      .update({
        where: { id: artifact.id },
        data: { status: "FAILED", errorCode: code.slice(0, 80), errorMessage: message.slice(0, 500) }
      })
      .catch(() => undefined);
    // The execution claim is consumed even on failure: canonical mutation may
    // have partially happened, so an automatic retry is unsafe. An operator
    // must repropose the action after inspecting the failure.
    await input.db.agentApproval
      .updateMany({
        where: { id: approval.id, status: "EXECUTING" },
        data: { status: "FAILED" }
      })
      .catch(() => undefined);
    await appendRunEvent({
      db: input.db,
      runId: approval.runId,
      source: "RESEARCHFLOW",
      eventType: "approval.failed",
      payload: { approvalId: approval.id, errorCode: code }
    }).catch(() => undefined);
    await recordAuditSafe({
      workspaceId: input.workspaceId,
      workspaceName: context.workspaceName,
      actor: { id: input.userId, name: null },
      action: "AGENT_APPROVAL_DECIDED",
      targetType: "AgentApproval",
      targetId: approval.id,
      outcome: "FAILURE",
      errorCode: code,
      metadata: { runId: approval.runId, approvalId: approval.id, tool: payload.tool }
    });
    throw error;
  }
}
