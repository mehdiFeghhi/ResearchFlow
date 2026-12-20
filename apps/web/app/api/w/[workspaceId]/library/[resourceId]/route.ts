import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  archiveLibraryResource,
  changeLibraryResourceAccessScope,
  getLibraryResourceManagementView,
  libraryManagementErrorResponse,
  removeLibraryResource,
  restoreLibraryResource,
  transferLibraryResourceOwner,
  updateLibraryResourceDescription
} from "@/lib/library-resource-management";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; resourceId: string }> };

const updateSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("updateDescription"),
      description: z.string().max(5000)
    })
    .strict(),
  z
    .object({
      action: z.literal("transferOwner"),
      ownerId: z.string().trim().min(1).max(200)
    })
    .strict(),
  z
    .object({
      action: z.literal("changeAccessScope"),
      accessScope: z.enum(["WORKSPACE", "PRIVATE", "TASK_PARTICIPANTS"]),
      confirm: z.boolean()
    })
    .strict(),
  z.object({ action: z.literal("archive"), confirm: z.boolean() }).strict(),
  z.object({ action: z.literal("remove"), confirm: z.boolean() }).strict(),
  z.object({ action: z.literal("restore"), confirm: z.boolean() }).strict()
]);

/** Authorized read of the resource's management view (owner, scope, permissions). */
async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, resourceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;

  try {
    return Response.json(
      await getLibraryResourceManagementView({
        userId: resolved.context.user.id,
        workspaceId,
        resourceId
      })
    );
  } catch (error) {
    return libraryManagementErrorResponse(error);
  }
}

/**
 * One explicit action per request. The server — not the UI — decides whether
 * the actor may edit, transfer or change scope, and rejects scopes the current
 * release has not enabled even when the request is hand-crafted.
 */
async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, resourceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  const input = { userId: resolved.context.user.id, workspaceId, resourceId };
  try {
    switch (parsed.data.action) {
      case "updateDescription":
        return Response.json(
          await updateLibraryResourceDescription({
            ...input,
            description: parsed.data.description
          })
        );
      case "transferOwner":
        return Response.json(
          await transferLibraryResourceOwner({ ...input, ownerId: parsed.data.ownerId })
        );
      case "changeAccessScope":
        return Response.json(
          await changeLibraryResourceAccessScope({
            ...input,
            accessScope: parsed.data.accessScope,
            confirm: parsed.data.confirm
          })
        );
      case "archive":
        return Response.json(
          await archiveLibraryResource({ ...input, confirm: parsed.data.confirm })
        );
      case "remove":
        // User-facing "Remove from Library" maps to the reversible L1a-07
        // soft retirement. It never deletes the Paper or its private bytes.
        return Response.json(
          await removeLibraryResource({ ...input, confirm: parsed.data.confirm })
        );
      case "restore":
        return Response.json(
          await restoreLibraryResource({ ...input, confirm: parsed.data.confirm })
        );
    }
  } catch (error) {
    return libraryManagementErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
