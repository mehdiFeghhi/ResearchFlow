import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  archiveResearchFinding,
  researchOutputErrorResponse
} from "@/lib/research-outputs";

type Params = { params: Promise<{ workspaceId: string; findingId: string }> };

async function POSTHandler(_request: Request, { params }: Params) {
  const { workspaceId, findingId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    const finding = await archiveResearchFinding({
      workspaceId,
      findingId,
      actor: { ...resolved.context.user, role: resolved.context.role }
    });
    return Response.json({ finding });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
