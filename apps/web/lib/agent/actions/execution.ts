/**
 * M9-D — server-trusted tool execution context for approval replay.
 *
 * Hermes never supplies this context. It is rebuilt from canonical rows after
 * an approval is decided, and every identifier is revalidated against the run,
 * Workspace and active membership.
 */
import type { AgentRun, PrismaClient } from "@prisma/client";
import type { AgentConfig } from "../config";
import { AgentError } from "../errors";
import type { ToolExecutionContext } from "../tools/types";

type Db = PrismaClient;

export async function buildTrustedToolContext(input: {
  db: Db;
  run: AgentRun;
  config: AgentConfig;
}): Promise<ToolExecutionContext> {
  const [conversation, workspace, membership, used] = await Promise.all([
    input.db.agentConversation.findUnique({ where: { id: input.run.conversationId } }),
    input.db.workspace.findUnique({
      where: { id: input.run.workspaceId },
      select: { id: true, name: true, status: true, deletedAt: true }
    }),
    input.db.workspaceMembership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: input.run.workspaceId,
          userId: input.run.runAsUserId
        }
      }
    }),
    input.db.agentToolCall.count({ where: { runId: input.run.id } })
  ]);
  if (
    !conversation ||
    conversation.agentId !== input.run.agentId ||
    conversation.userId !== input.run.runAsUserId ||
    conversation.workspaceId !== input.run.workspaceId ||
    conversation.status !== "ACTIVE"
  ) {
    throw new AgentError("FORBIDDEN", "Conversation is no longer available");
  }
  if (!workspace || workspace.status !== "ACTIVE" || workspace.deletedAt !== null) {
    throw new AgentError("FORBIDDEN", "Workspace is not available");
  }
  if (!membership || membership.status !== "ACTIVE") {
    throw new AgentError("FORBIDDEN", "Workspace membership is no longer active");
  }
  return {
    run: input.run,
    conversation,
    db: input.db,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    userId: input.run.runAsUserId,
    userRole: membership.role as "owner" | "admin" | "member",
    membershipId: membership.id,
    remainingToolCalls: Math.max(0, input.config.maxToolCalls - used),
    research: {
      maxEvidence: input.config.maxEvidence,
      maxEvidencePerSearch: input.config.maxEvidencePerSearch,
      maxContextChunks: input.config.maxContextChunks,
      excerptChars: input.config.evidenceExcerptChars,
      maxRetrievalOps: input.config.maxRetrievalOps
    },
    externalResearch: {
      maxSearchCalls: input.config.externalSearchMaxPerRun,
      maxFetchCalls: input.config.externalFetchMaxPerRun,
      maxResultsPerSearch: input.config.externalMaxResultsPerSearch,
      maxTotalBytes: input.config.externalMaxTotalBytes,
      pageMaxBytes: input.config.externalPageMaxBytes,
      maxFetchTextChars: input.config.externalMaxFetchTextChars,
      searchTimeoutMs: input.config.externalSearchTimeoutMs,
      fetchTimeoutMs: input.config.externalFetchTimeoutMs,
      totalTimeoutMs: input.config.externalTotalTimeoutMs,
      maxConcurrency: input.config.externalMaxConcurrency
    },
    // Approval replay never invokes external READ tools, but the context type
    // is shared. A fresh non-aborted signal is sufficient and prevents an
    // undefined value from reaching a future caller.
    signal: new AbortController().signal
  };
}
