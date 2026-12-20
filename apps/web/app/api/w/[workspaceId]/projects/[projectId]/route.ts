import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canManageProjects, canViewProjects } from "@paper-viewer/core/permissions";
import {
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  PROJECT_SORT_ORDER_MAX,
  deleteProject,
  getProjectOverview,
  updateProject
} from "@/lib/projects";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { forbiddenError, projectErrorResponse, validationError } from "@/lib/project-api";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; projectId: string }> };

const updateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(PROJECT_NAME_MAX).optional(),
    description: z.string().trim().max(PROJECT_DESCRIPTION_MAX).nullable().optional(),
    archived: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(PROJECT_SORT_ORDER_MAX).optional(),
    leadMembershipId: z.string().trim().min(1).max(200).nullable().optional()
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one project field is required."
  });

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, projectId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canViewProjects(resolved.context.role)) return forbiddenError();

  try {
    const project = await getProjectOverview(prisma, {
      workspaceId,
      projectId,
      viewerId: resolved.context.user.id,
      role: resolved.context.role,
      writable: resolved.context.writable
    });
    return Response.json({ project });
  } catch (error) {
    return projectErrorResponse(error);
  }
}

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, projectId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canManageProjects(resolved.context.role)) return forbiddenError();

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateProjectSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();

  try {
    const project = await updateProject(prisma, {
      workspaceId,
      projectId,
      actor: { id: resolved.context.user.id, name: resolved.context.user.name },
      role: resolved.context.role,
      viewerId: resolved.context.user.id,
      writable: resolved.context.writable,
      ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
      ...(parsed.data.description === undefined ? {} : { description: parsed.data.description }),
      ...(parsed.data.archived === undefined ? {} : { archived: parsed.data.archived }),
      ...(parsed.data.sortOrder === undefined ? {} : { sortOrder: parsed.data.sortOrder }),
      ...(parsed.data.leadMembershipId === undefined
        ? {}
        : { leadMembershipId: parsed.data.leadMembershipId })
    });
    return Response.json({ project });
  } catch (error) {
    return projectErrorResponse(error);
  }
}

async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, projectId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canManageProjects(resolved.context.role)) return forbiddenError();

  try {
    await deleteProject(prisma, {
      workspaceId,
      projectId,
      actor: { id: resolved.context.user.id, name: resolved.context.user.name }
    });
    return Response.json({ deleted: true });
  } catch (error) {
    return projectErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
