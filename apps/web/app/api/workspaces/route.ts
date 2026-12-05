import { z } from "zod";
import { withRequestLogging } from "@/lib/logging/http";
import { getSessionPayload, setSessionDefaultWorkspace } from "@/lib/session";
import { getAuthenticatedUser } from "@/lib/workspace-context";
import { createWorkspaceForUser, listWorkspacesForUser, WorkspaceRuleError } from "@/lib/workspace-management";

/**
 * P1/D-01 exception: creation and listing authenticate the session but do NOT
 * resolve a workspace context — an authenticated visitor may have zero memberships.
 */
const createSchema = z.object({
  name: z.string().min(1).max(200),
  slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/, "slug must be lowercase alphanumeric or '-'").optional()
});

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }
  const workspaces = await listWorkspacesForUser(user.id);
  const payload = await getSessionPayload();
  return Response.json({ workspaces, defaultWorkspaceId: payload?.defaultWorkspaceId ?? null });
}

async function createWorkspaceHandler(request: Request) {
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
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }
  try {
    const { workspace, membership } = await createWorkspaceForUser({ actor: user, ...parsed.data });
    await setSessionDefaultWorkspace(workspace.id);
    return Response.json({ workspace, membership }, { status: 201 });
  } catch (error) {
    if (error instanceof WorkspaceRuleError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    // Unique slug collision.
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return Response.json({ error: "Slug already in use" }, { status: 409 });
    }
    throw error;
  }
}

export const POST = withRequestLogging(createWorkspaceHandler, {
  route: "/api/workspaces",
  operation: "createWorkspace"
});
