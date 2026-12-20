import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  libraryReferenceErrorResponse,
  removeLibraryTaskReference
} from "@/lib/library-references";

type Params = {
  params: Promise<{ workspaceId: string; resourceId: string; taskId: string }>;
};

async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, resourceId, taskId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;

  try {
    return Response.json(
      await removeLibraryTaskReference({
        userId: resolved.context.user.id,
        workspaceId,
        resourceId,
        targetId: taskId
      })
    );
  } catch (error) {
    return libraryReferenceErrorResponse(error);
  }
}

export const DELETE = withApiCorrelation(DELETEHandler);
