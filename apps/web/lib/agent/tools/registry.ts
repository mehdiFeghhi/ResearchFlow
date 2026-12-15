/**
 * M9-B — ResearchFlow read-only tool catalog.
 *
 * Every tool is domain-oriented, READ-only, strict-schema validated and
 * authorized against the server-resolved execution context. The catalog reuses
 * the existing Library/Paper/Topic/Project/Task services and the canonical
 * hybrid retrieval pipeline; it never exposes SQL, Qdrant, storage or internal
 * HTTP to the model.
 */
import { z } from "zod";
import { emptySchema, type AgentToolManifest, type ToolExecutionContext } from "./types";
import { paperTools } from "./paper-tools";
import { evidenceTools } from "./evidence-tools";
import { contextTools } from "./context-tools";
import { actionTools } from "./action-tools";
import { externalTools } from "./external-tools";
import { websiteTools } from "./website-tools";
import { listAgentActionPolicies } from "../actions/policy";

export type { AgentToolManifest, ToolExecutionContext, ResearchToolLimits } from "./types";

const CORE_TOOLS: Record<string, AgentToolManifest> = {
  "research.get_run_context": {
    name: "research.get_run_context",
    version: "1.0.0",
    description:
      "Return the authorized ResearchFlow run/Workspace context for this session. Identity and Workspace are server-injected; read-only.",
    inputSchema: emptySchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 10_000,
    maxResultBytes: 16_384,
    activityLabel: "Checking research context",
    async execute(context: ToolExecutionContext) {
      const settings = await context.db.workspaceAgentSettings.findUnique({
        where: { workspaceId: context.workspaceId },
        select: { externalResearchEnabled: true }
      });
      return {
        runId: context.run.id,
        conversationId: context.conversation.id,
        agentId: context.run.agentId,
        workspaceId: context.workspaceId,
        workspaceName: context.workspaceName,
        status: context.run.status,
        role: context.userRole,
        context: {
          projectId: context.conversation.projectId,
          taskId: context.conversation.taskId,
          paperId: context.conversation.paperId,
          topicId: context.conversation.topicId
        },
        externalResearch: {
          enabled: settings?.externalResearchEnabled === true,
          maxSearchesPerRun: context.externalResearch.maxSearchCalls,
          maxFetchesPerRun: context.externalResearch.maxFetchCalls,
          maxResultsPerSearch: context.externalResearch.maxResultsPerSearch
        },
        toolPolicy: {
          remainingToolCalls: context.remainingToolCalls,
          maxEvidence: context.research.maxEvidence,
          readOnly: false,
          actions: listAgentActionPolicies()
            .filter((policy) => policy.category !== "READ")
            .map((policy) => ({
              tool: policy.tool,
              category: policy.category,
              approval: policy.approval,
              scope: policy.scope
            }))
        }
      };
    }
  },
  "research.list_allowed_tools": {
    name: "research.list_allowed_tools",
    version: "1.0.0",
    description: "List the ResearchFlow tools available to this run, including write and approval-gated capabilities.",
    inputSchema: emptySchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 10_000,
    maxResultBytes: 16_384,
    activityLabel: "Listing research tools",
    async execute() {
      return {
        tools: Object.values(AGENT_TOOLS).map((tool) => ({
          name: tool.name,
          version: tool.version,
          description: tool.description,
          sideEffect: tool.sideEffect,
          activityLabel: tool.activityLabel
        }))
      };
    }
  }
};

export const AGENT_TOOLS: Readonly<Record<string, AgentToolManifest>> = Object.freeze({
  ...CORE_TOOLS,
  ...paperTools,
  ...evidenceTools,
  ...contextTools,
  ...actionTools,
  ...externalTools,
  ...websiteTools
});

export const AGENT_TOOL_NAMES = Object.freeze(Object.keys(AGENT_TOOLS));

export function getAgentTool(name: string): AgentToolManifest | null {
  return AGENT_TOOLS[name] ?? null;
}
