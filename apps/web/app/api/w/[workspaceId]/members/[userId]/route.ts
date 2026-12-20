import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { changeMemberRole, removeMember, WorkspaceRuleError } from "@/lib/workspace-management";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; userId: string }> };

const roleSchema = z.object({ role: z.enum(["admin", "member"]) });

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, userId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  const { context } = resolved;
  if (context.role !== "owner") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value;
  const parsed = roleSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }
  try {
    const membership = await changeMemberRole({
      workspace: context.workspace,
      actor: context.user,
      targetUserId: userId,
      role: parsed.data.role
    });
    return Response.json({ membership });
  } catch (error) {
    if (error instanceof WorkspaceRuleError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    throw error;
  }
}

async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, userId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  const { context } = resolved;
  if (context.role !== "owner") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    await removeMember({ workspace: context.workspace, actor: context.user, targetUserId: userId });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof WorkspaceRuleError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    throw error;
  }
}

export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
