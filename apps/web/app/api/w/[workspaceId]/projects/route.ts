import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canManageProjects, canViewProjects } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { forbiddenError, projectErrorResponse, validationError } from "@/lib/project-api";
import {
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  PROJECT_SORT_ORDER_MAX,
  createProject,
  listProjects
} from "@/lib/projects";

type Params = { params: Promise<{ workspaceId: string }> };

const createProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(PROJECT_NAME_MAX),
    description: z.string().trim().max(PROJECT_DESCRIPTION_MAX).nullable().optional(),
    sortOrder: z.number().int().min(0).max(PROJECT_SORT_ORDER_MAX).optional()
  })
  .strict();

export async function GET(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canViewProjects(resolved.context.role)) return forbiddenError();

  const raw = new URL(request.url).searchParams.get("includeArchived");
  const includeArchived = raw === "true" || raw === "1";
  const projects = await listProjects(prisma, {
    workspaceId,
    viewerId: resolved.context.user.id,
    includeArchived
  });
  return Response.json({ projects });
}

export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canManageProjects(resolved.context.role)) return forbiddenError();

  const parsed = createProjectSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError();

  try {
    const project = await createProject(prisma, {
      workspaceId,
      actorId: resolved.context.user.id,
      name: parsed.data.name,
      ...(parsed.data.description === undefined ? {} : { description: parsed.data.description }),
      ...(parsed.data.sortOrder === undefined ? {} : { sortOrder: parsed.data.sortOrder })
    });
    return Response.json({ project }, { status: 201 });
  } catch (error) {
    return projectErrorResponse(error);
  }
}
