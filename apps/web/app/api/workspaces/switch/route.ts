import { withApiCorrelation } from "@/lib/logging/http";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { setSessionDefaultWorkspace } from "@/lib/session";
import { getAuthenticatedUser } from "@/lib/workspace-context";
import { VIEW_MODE_COOKIE } from "@/lib/view-mode";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const switchSchema = z.object({ workspaceId: z.string().min(1).max(200) });

/** P1/D-09: re-validate membership before updating the session default hint. */
async function POSTHandler(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }
  const bodyResult = await readJsonBody(request);
  if (!bodyResult.ok) return bodyErrorResponse(bodyResult);
  const parsed = switchSchema.safeParse(bodyResult.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }

  const membership = await prisma.workspaceMembership.findUnique({
    where: {
      workspaceId_userId: { workspaceId: parsed.data.workspaceId, userId: user.id }
    },
    include: { workspace: true }
  });
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    !membership.workspace ||
    membership.workspace.status !== "ACTIVE" ||
    membership.workspace.deletedAt !== null
  ) {
    // 404, never 403: do not reveal that another workspace exists.
    return Response.json({ error: "Workspace not found" }, { status: 404 });
  }

  await setSessionDefaultWorkspace(membership.workspaceId);
  // Switching workspaces clears per-workspace UI state (view-mode lens).
  const cookieStore = await cookies();
  cookieStore.delete(VIEW_MODE_COOKIE);
  return Response.json({ ok: true, workspaceId: membership.workspaceId });
}

export const POST = withApiCorrelation(POSTHandler);
