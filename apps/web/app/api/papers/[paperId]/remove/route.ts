import { withApiCorrelation } from "@/lib/logging/http";
import { requireCurrentUser } from "@/lib/auth";
import {
  archiveLibraryResourceForPaper,
  libraryManagementErrorResponse
} from "@/lib/library-resource-management";

/**
 * L1a-07 — archive a paper out of the workspace library.
 *
 * The existing route is kept for compatibility with the paper workspace, but
 * the lifecycle policy now lives in the L1a-06 management service: only the
 * resource owner or a Workspace OWNER/ADMIN may archive, the LibraryResource
 * and WorkspacePaper state transition share one transaction, and an audit row
 * is written. Nothing is deleted; restore is an explicit management action.
 */
async function POSTHandler(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  let user;
  try {
    user = await requireCurrentUser();
  } catch {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId } = await params;
  try {
    await archiveLibraryResourceForPaper({
      userId: user.id,
      workspaceId: user.workspaceId,
      paperId,
      confirm: true
    });
    return Response.json({ ok: true });
  } catch (error) {
    return libraryManagementErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
