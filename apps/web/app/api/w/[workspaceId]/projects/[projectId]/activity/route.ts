import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canViewProjects } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { forbiddenError, validationError } from "@/lib/project-api";
import { listProjectActivity, ProjectError } from "@/lib/projects";

type Params = { params: Promise<{ workspaceId: string; projectId: string }> };

const querySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

/**
 * Project Manager V1 — bounded, Workspace-scoped Project Activity.
 *
 * The Project is re-verified in the authoritative Workspace before any Activity
 * row is read, so a foreign/missing Project is a uniform 404 and the global
 * session-default activity feed is never reused for the new surface.
 */
async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId, projectId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canViewProjects(resolved.context.role)) return forbiddenError();

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined
  });
  if (!parsed.success) return validationError();

  try {
    const page = await listProjectActivity(prisma, {
      workspaceId,
      projectId,
      ...(parsed.data.cursor === undefined ? {} : { cursor: parsed.data.cursor }),
      ...(parsed.data.limit === undefined ? {} : { limit: parsed.data.limit })
    });
    return Response.json(page);
  } catch (error) {
    if (error instanceof ProjectError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    throw error;
  }
}

export const GET = withApiCorrelation(GETHandler);
