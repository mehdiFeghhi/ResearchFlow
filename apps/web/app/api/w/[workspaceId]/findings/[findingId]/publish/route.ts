import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  publishResearchFinding,
  researchOutputErrorResponse
} from "@/lib/research-outputs";

type Params = { params: Promise<{ workspaceId: string; findingId: string }> };

export async function POST(_request: Request, { params }: Params) {
  const { workspaceId, findingId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    const finding = await publishResearchFinding({
      workspaceId,
      findingId,
      actor: { ...resolved.context.user, role: resolved.context.role }
    });
    return Response.json({ finding });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}
