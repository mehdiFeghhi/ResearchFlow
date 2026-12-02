import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  libraryReferenceErrorResponse,
  removeLibraryProjectReference
} from "@/lib/library-references";

type Params = {
  params: Promise<{ workspaceId: string; resourceId: string; projectId: string }>;
};

export async function DELETE(_request: Request, { params }: Params) {
  const { workspaceId, resourceId, projectId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;

  try {
    return Response.json(
      await removeLibraryProjectReference({
        userId: resolved.context.user.id,
        workspaceId,
        resourceId,
        targetId: projectId
      })
    );
  } catch (error) {
    return libraryReferenceErrorResponse(error);
  }
}
