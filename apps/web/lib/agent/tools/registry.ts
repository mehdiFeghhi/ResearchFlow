/**
 * M9-A — ResearchFlow tool registry (integration/probe tools only).
 *
 * M9-B adds the read-only research catalog. M9-A registers the minimum tools
 * that prove the Tool Gateway contract: identity resolution, workspace
 * revalidation and bounded results. Every tool is READ-only.
 */
import { z } from "zod";
import type { AgentConversation, AgentRun } from "@prisma/client";

export type ToolExecutionContext = {
  run: AgentRun;
  conversation: AgentConversation;
  workspaceId: string;
  userId: string;
  remainingToolCalls: number;
};

export type AgentToolManifest = {
  name: string;
  version: string;
  description: string;
  inputSchema: z.ZodType<Record<string, unknown>>;
  sideEffect: "READ";
  timeoutMs: number;
  maxResultBytes: number;
  execute(context: ToolExecutionContext, args: Record<string, unknown>): Promise<unknown>;
};

const emptySchema = z.object({}).strict();

export const AGENT_TOOLS: Readonly<Record<string, AgentToolManifest>> = {
  "research.get_run_context": {
    name: "research.get_run_context",
    version: "1.0.0",
    description:
      "Return the authorized ResearchFlow run/Workspace context for this session. Read-only; identity is server-injected.",
    inputSchema: emptySchema,
    sideEffect: "READ",
    timeoutMs: 10_000,
    maxResultBytes: 16_384,
    async execute(context) {
      return {
        runId: context.run.id,
        conversationId: context.conversation.id,
        agentId: context.run.agentId,
        workspaceId: context.workspaceId,
        status: context.run.status,
        context: {
          projectId: context.conversation.projectId,
          taskId: context.conversation.taskId,
          paperId: context.conversation.paperId,
          topicId: context.conversation.topicId
        },
        toolPolicy: {
          remainingToolCalls: context.remainingToolCalls,
          readOnly: true
        }
      };
    }
  },
  "research.list_allowed_tools": {
    name: "research.list_allowed_tools",
    version: "1.0.0",
    description: "List the ResearchFlow tools available to this run. Read-only.",
    inputSchema: emptySchema,
    sideEffect: "READ",
    timeoutMs: 10_000,
    maxResultBytes: 16_384,
    async execute() {
      return {
        tools: Object.values(AGENT_TOOLS).map((tool) => ({
          name: tool.name,
          version: tool.version,
          description: tool.description,
          sideEffect: tool.sideEffect
        }))
      };
    }
  }
};

export const AGENT_TOOL_NAMES = Object.keys(AGENT_TOOLS);

export function getAgentTool(name: string): AgentToolManifest | null {
  return AGENT_TOOLS[name] ?? null;
}
