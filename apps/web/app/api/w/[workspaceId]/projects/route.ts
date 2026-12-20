import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canManageProjects, canViewProjects } from "@paper-viewer/core/permissions";
import {
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  PROJECT_SORT_ORDER_MAX,
  createProject,
  listProjectPage
} from "@/lib/projects";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { forbiddenError, projectErrorResponse, validationError } from "@/lib/project-api";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const createProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(PROJECT_NAME_MAX),
    description: z.string().trim().max(PROJECT_DESCRIPTION_MAX).nullable().optional(),
    sortOrder: z.number().int().min(0).max(PROJECT_SORT_ORDER_MAX).optional()
  })
  .strict();

const listQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  includeArchived: z.enum(["true", "false", "1", "0"]).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canViewProjects(resolved.context.role)) return forbiddenError();

  const url = new URL(request.url);
  const parsed = listQuerySchema.safeParse({
    q: url.searchParams.get("q") ?? undefined,
    includeArchived: url.searchParams.get("includeArchived") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined
  });
  if (!parsed.success) return validationError();

  try {
    const page = await listProjectPage(prisma, {
      workspaceId,
      viewerId: resolved.context.user.id,
      role: resolved.context.role,
      includeArchived:
        parsed.data.includeArchived === "true" || parsed.data.includeArchived === "1",
      ...(parsed.data.q === undefined ? {} : { q: parsed.data.q }),
      ...(parsed.data.cursor === undefined ? {} : { cursor: parsed.data.cursor }),
      ...(parsed.data.limit === undefined ? {} : { limit: parsed.data.limit })
    });
    return Response.json(page);
  } catch (error) {
    return projectErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canManageProjects(resolved.context.role)) return forbiddenError();

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createProjectSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();

  try {
    const project = await createProject(prisma, {
      workspaceId,
      actor: { id: resolved.context.user.id, name: resolved.context.user.name },
      role: resolved.context.role,
      viewerId: resolved.context.user.id,
      writable: resolved.context.writable,
      name: parsed.data.name,
      ...(parsed.data.description === undefined ? {} : { description: parsed.data.description }),
      ...(parsed.data.sortOrder === undefined ? {} : { sortOrder: parsed.data.sortOrder })
    });
    return Response.json({ project }, { status: 201 });
  } catch (error) {
    return projectErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
