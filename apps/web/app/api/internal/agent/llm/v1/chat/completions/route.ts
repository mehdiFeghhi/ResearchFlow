import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import { handleChatCompletions } from "@/lib/agent/llm-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function POSTHandler(request: Request) {
  const config = getAgentConfig();
  if (!config.enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  try {
    return await handleChatCompletions({ request, db: prisma, config });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
