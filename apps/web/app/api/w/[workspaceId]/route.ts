import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { setSessionDefaultWorkspace } from "@/lib/session";
import {
  renameWorkspace,
  setWorkspaceStatus,
  softDeleteWorkspace,
  WorkspaceRuleError
} from "@/lib/workspace-management";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const patchSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    status: z.enum(["ACTIVE", "ARCHIVED"]).optional()
  })
  .refine((data) => data.name !== undefined || data.status !== undefined, {
    message: "Nothing to update"
  });

const deleteSchema = z.object({ confirmation: z.string().min(1).max(200) });

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  const { context } = resolved;
  return Response.json({
    workspace: context.workspace,
    role: context.role,
    writable: context.writable
  });
}

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  // Resolve read access first: UNARCHIVE must be reachable while the workspace
  // is still ARCHIVED. Every other mutation is checked against writability below.
  const resolved = await resolveApiWorkspace(workspaceId);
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
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }

  // Only an OWNER may unarchive, and unarchive must be the sole change.
  const unarchives =
    context.workspace.status === "ARCHIVED" &&
    parsed.data.status === "ACTIVE" &&
    parsed.data.name === undefined;
  if (!context.writable && !unarchives) {
    return Response.json({ error: "Workspace is archived and read-only" }, { status: 403 });
  }

  try {
    let workspace = context.workspace;
    if (parsed.data.name) {
      workspace = await renameWorkspace({ workspace, actor: context.user, name: parsed.data.name });
    }
    if (parsed.data.status && parsed.data.status !== context.workspace.status) {
      workspace = await setWorkspaceStatus({ workspace, actor: context.user, status: parsed.data.status });
    }
    return Response.json({ workspace });
  } catch (error) {
    if (error instanceof WorkspaceRuleError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    throw error;
  }
}

async function DELETEHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  // Soft delete is allowed from ACTIVE or ARCHIVED; an archived workspace is
  // still an OWNER-controlled object that can be retired without unarchiving.
  const resolved = await resolveApiWorkspace(workspaceId);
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
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }
  try {
    await softDeleteWorkspace({
      workspace: context.workspace,
      actor: context.user,
      confirmation: parsed.data.confirmation
    });
    await setSessionDefaultWorkspace(null);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof WorkspaceRuleError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    throw error;
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
