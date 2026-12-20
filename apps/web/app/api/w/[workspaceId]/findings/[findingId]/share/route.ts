import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  researchOutputErrorResponse,
  shareResearchFinding
} from "@/lib/research-outputs";

type Params = { params: Promise<{ workspaceId: string; findingId: string }> };

async function POSTHandler(_request: Request, { params }: Params) {
  const { workspaceId, findingId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    const result = await shareResearchFinding({
      workspaceId,
      workspaceName: resolved.context.workspace.name,
      findingId,
      actor: { ...resolved.context.user, role: resolved.context.role }
    });
    return Response.json(result);
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
