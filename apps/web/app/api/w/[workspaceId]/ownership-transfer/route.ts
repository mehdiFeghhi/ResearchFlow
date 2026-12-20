import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { transferOwnership, WorkspaceRuleError } from "@/lib/workspace-management";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const schema = z.object({ targetUserId: z.string().min(1).max(200) });

async function POSTHandler(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }
  try {
    await transferOwnership({
      workspace: context.workspace,
      actor: context.user,
      targetUserId: parsed.data.targetUserId
    });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof WorkspaceRuleError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    throw error;
  }
}

export const POST = withApiCorrelation(POSTHandler);
