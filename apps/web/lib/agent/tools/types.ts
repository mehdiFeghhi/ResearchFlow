/**
 * M9-B — read-only Research Copilot tool contracts.
 *
 * Tool handlers run inside the Tool Gateway process with a server-resolved
 * identity. No handler ever reads a model-supplied identity, Workspace id or
 * permission: the execution context is authoritative and every resource lookup
 * revalidates access against PostgreSQL.
 */
import type { AgentConversation, AgentRun, PrismaClient } from "@prisma/client";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import { z } from "zod";

export type ResearchToolLimits = {
  /** Maximum evidence items retained for one run. */
  maxEvidence: number;
  /** Maximum evidence items one search may return. */
  maxEvidencePerSearch: number;
  /** Maximum surrounding chunks read in one `read_evidence` call. */
  maxContextChunks: number;
  /** Excerpt length stored in the evidence ledger and returned to the model. */
  excerptChars: number;
  /** Maximum retrieval/search operations per run. */
  maxRetrievalOps: number;
};

export type ToolExecutionContext = {
  run: AgentRun;
  conversation: AgentConversation;
  /** Canonical database client (the gateway's injected client). */
  db: PrismaClient;
  workspaceId: string;
  workspaceName: string;
  userId: string;
  userRole: WorkspaceRole;
  membershipId: string;
  remainingToolCalls: number;
  research: ResearchToolLimits;
};

export type AgentToolSideEffect = "READ" | "WRITE" | "SENSITIVE";

export type AgentToolManifest = {
  name: string;
  version: string;
  description: string;
  inputSchema: z.ZodType<Record<string, unknown>>;
  sideEffect: AgentToolSideEffect;
  timeoutMs: number;
  maxResultBytes: number;
  /** Short, UI-safe label for the activity timeline. */
  activityLabel: string;
  execute(context: ToolExecutionContext, args: Record<string, unknown>): Promise<unknown>;
};

const emptySchema = z.object({}).strict();

export { emptySchema };
