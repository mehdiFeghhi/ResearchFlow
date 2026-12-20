import { withApiCorrelation } from "@/lib/logging/http";
import { canReadResearchOutputs } from "@paper-viewer/core/research-outputs";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getNodeReportBundle, withReportPermissions } from "@/lib/node-reports";
import { researchOutputErrorResponse } from "@/lib/research-outputs";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canReadResearchOutputs(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const url = new URL(request.url);
  const entityType = url.searchParams.get("entityType") ?? "";
  const entityId = url.searchParams.get("entityId") ?? "";
  try {
    const bundle = await getNodeReportBundle({
      workspaceId,
      viewerId: resolved.context.user.id,
      role: resolved.context.role,
      entityType,
      entityId,
      workspaceWritable: resolved.context.writable
    });
    return Response.json(
      {
        entityType: bundle.entityType,
        entityId: bundle.entityId,
        canCreate: bundle.canCreate,
        reports: withReportPermissions(
          bundle.reports,
          resolved.context.user.id,
          resolved.context.role
        )
      },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
