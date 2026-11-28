import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { setSessionDefaultWorkspace } from "@/lib/session";
import { getAuthenticatedUser } from "@/lib/workspace-context";
import { VIEW_MODE_COOKIE } from "@/lib/view-mode";

const switchSchema = z.object({ workspaceId: z.string().min(1).max(200) });

/** P1/D-09: re-validate membership before updating the session default hint. */
export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = switchSchema.safeParse(body);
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
