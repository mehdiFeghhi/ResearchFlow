import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { canProcessPaperForUser } from "@/lib/paper-access";
import { getPaperProcessingStatus } from "@/lib/documents/document-processing-status";

type Params = { params: Promise<{ workspaceId: string; paperId: string }> };

/**
 * T3-6/D-T36-05 — read-only paper-scoped processing status.
 *
 * GET only. No database writes, no task enqueue, no implicit activation. A
 * foreign or inaccessible paper is indistinguishable from a missing one.
 * Extraction and embedding state are returned separately so a delayed embedding
 * synchronization cannot make a successfully extracted document look failed.
 */
async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, paperId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }

  const access = await canProcessPaperForUser(
    resolved.context.user.id,
    workspaceId,
    paperId,
    "read"
  );
  if (!access.ok) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const status = await getPaperProcessingStatus({ workspaceId, paperId });

  return Response.json(
    {
      ...status,
      permissions: {
        canReprocess: access.canReprocess
      }
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        Pragma: "no-cache"
      }
    }
  );
}

export const GET = withApiCorrelation(GETHandler);
