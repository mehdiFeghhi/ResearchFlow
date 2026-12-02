import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  researchOutputErrorResponse,
  shareReadingReport
} from "@/lib/research-outputs";

type Params = { params: Promise<{ workspaceId: string; reportId: string }> };

export async function POST(_request: Request, { params }: Params) {
  const { workspaceId, reportId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    const result = await shareReadingReport({
      workspaceId,
      workspaceName: resolved.context.workspace.name,
      reportId,
      actor: { ...resolved.context.user, role: resolved.context.role }
    });
    return Response.json(result);
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}
