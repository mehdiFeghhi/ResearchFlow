import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canFilePaperToProject, canViewProjects } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { forbiddenError, projectErrorResponse, validationError } from "@/lib/project-api";
import { filePaperInProject, getPaperProject } from "@/lib/projects";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; paperId: string }> };

const fileProjectSchema = z
  .object({
    projectId: z.string().trim().min(1).max(200).nullable()
  })
  .strict();

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, paperId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canViewProjects(resolved.context.role)) return forbiddenError();

  try {
    return Response.json(
      await getPaperProject(prisma, {
        workspaceId,
        paperId,
        viewerId: resolved.context.user.id
      })
    );
  } catch (error) {
    return projectErrorResponse(error);
  }
}

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, paperId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canFilePaperToProject(resolved.context.role)) return forbiddenError();

  if (!(await canMutatePaperForUser(resolved.context.user.id, workspaceId, paperId))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = fileProjectSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();

  try {
    const filed = await filePaperInProject(prisma, {
      workspaceId,
      paperId,
      projectId: parsed.data.projectId,
      viewerId: resolved.context.user.id
    });
    return Response.json(filed);
  } catch (error) {
    return projectErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
