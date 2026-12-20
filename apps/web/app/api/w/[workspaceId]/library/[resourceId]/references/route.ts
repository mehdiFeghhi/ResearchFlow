import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  getLibraryReferenceManagementData,
  libraryReferenceErrorResponse
} from "@/lib/library-references";

type Params = { params: Promise<{ workspaceId: string; resourceId: string }> };

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, resourceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;

  try {
    return Response.json(
      await getLibraryReferenceManagementData({
        userId: resolved.context.user.id,
        workspaceId,
        resourceId
      })
    );
  } catch (error) {
    return libraryReferenceErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
