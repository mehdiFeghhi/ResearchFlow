import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import { getAgentMemoryOverview } from "@/lib/agent/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string }> };

/**
 * M9-C — the authenticated user's native Hermes personal memory, pending
 * writes and skill inventory. Personal memory is scoped to the user, not to a
 * Workspace; the route only proves workspace membership for access control.
 */
async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  try {
    const overview = await getAgentMemoryOverview({
      config: getAgentConfig(),
      userId: resolved.context.user.id
    });
    return Response.json(overview);
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
