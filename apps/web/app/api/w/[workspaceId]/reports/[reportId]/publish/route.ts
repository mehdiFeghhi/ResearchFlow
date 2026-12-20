import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  publishReadingReport,
  researchOutputErrorResponse
} from "@/lib/research-outputs";

type Params = { params: Promise<{ workspaceId: string; reportId: string }> };

async function POSTHandler(_request: Request, { params }: Params) {
  const { workspaceId, reportId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    const report = await publishReadingReport({
      workspaceId,
      reportId,
      actor: { ...resolved.context.user, role: resolved.context.role }
    });
    return Response.json({ report });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
