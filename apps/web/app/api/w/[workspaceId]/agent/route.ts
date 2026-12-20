import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import { getAgentOverview } from "@/lib/agent/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json(
      { enabled: false, error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } },
      { status: 404 }
    );
  }
  try {
    const overview = await getAgentOverview({
      userId: resolved.context.user.id,
      workspaceId: resolved.context.workspaceId
    });
    return Response.json({ enabled: true, ...overview });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
