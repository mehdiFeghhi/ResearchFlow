import { z } from "zod";
import { accountFlowLimiter } from "@/lib/abuse-rate-limit";
import { clientIp } from "@/lib/auth/rate-limit";
import { withApiCorrelation, withRequestLogging } from "@/lib/logging/http";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { getSessionPayload, setSessionDefaultWorkspace } from "@/lib/session";
import { getAuthenticatedUser } from "@/lib/workspace-context";
import {
  countOwnedWorkspacesForUser,
  createWorkspaceForUser,
  listWorkspacesForUser,
  WorkspaceRuleError
} from "@/lib/workspace-management";

/**
 * P1/D-01 exception: creation and listing authenticate the session but do NOT
 * resolve a workspace context — an authenticated visitor may have zero memberships.
 */
const createSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    slug: z
      .string()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9-]+$/, "slug must be lowercase alphanumeric or '-'")
      .optional()
  })
  .strict();

const MAX_OWNED_WORKSPACES = 25;

async function GETHandler() {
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
  if (user.emailVerifiedAt === null) {
    return Response.json(
      { error: "Verify your email before creating a workspace", code: "EMAIL_UNVERIFIED" },
      { status: 403 }
    );
  }
  const limit = accountFlowLimiter.consume("workspace:create:ip", clientIp(request), 20, 60 * 60 * 1000);
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many workspace creations. Try again later.", code: "RATE_LIMITED" },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } }
    );
  }
  const owned = await countOwnedWorkspacesForUser(user.id);
  if (owned >= MAX_OWNED_WORKSPACES) {
    return Response.json(
      { error: "Workspace ownership limit reached", code: "WORKSPACE_LIMIT" },
      { status: 403 }
    );
  }
  const bodyResult = await readJsonBody(request);
  if (!bodyResult.ok) return bodyErrorResponse(bodyResult);
  const parsed = createSchema.safeParse(bodyResult.value);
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

export const GET = withApiCorrelation(GETHandler);
