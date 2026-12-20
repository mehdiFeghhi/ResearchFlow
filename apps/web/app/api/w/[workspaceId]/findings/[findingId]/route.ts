import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  canReadResearchOutputs,
  RESEARCH_FINDING_DETAIL_MAX,
  RESEARCH_FINDING_STATEMENT_MAX
} from "@paper-viewer/core/research-outputs";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  getResearchFinding,
  researchOutputErrorResponse,
  updateResearchFinding
} from "@/lib/research-outputs";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; findingId: string }> };

const updateSchema = z
  .object({
    statement: z.string().trim().min(1).max(RESEARCH_FINDING_STATEMENT_MAX).optional(),
    detail: z.string().max(RESEARCH_FINDING_DETAIL_MAX).nullable().optional(),
    paperId: z.string().min(1).max(200).nullable().optional(),
    reportId: z.string().min(1).max(200).nullable().optional(),
    confidence: z.number().min(0).max(1).nullable().optional()
  })
  .strict();

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, findingId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canReadResearchOutputs(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const finding = await getResearchFinding({
      workspaceId,
      viewerId: resolved.context.user.id,
      findingId,
      includeArchived: true
    });
    return Response.json({ finding });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, findingId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }
  try {
    const finding = await updateResearchFinding({
      workspaceId,
      findingId,
      actor: { ...resolved.context.user, role: resolved.context.role },
      ...parsed.data
    });
    return Response.json({ finding });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
