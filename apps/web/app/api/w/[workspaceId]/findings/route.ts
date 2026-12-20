import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  canCreateResearchOutput,
  canReadResearchOutputs,
  RESEARCH_FINDING_DETAIL_MAX,
  RESEARCH_FINDING_PROVENANCES,
  RESEARCH_FINDING_STATEMENT_MAX
} from "@paper-viewer/core/research-outputs";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  createResearchFinding,
  listResearchFindings,
  parseResearchFindingQuery,
  researchOutputErrorResponse
} from "@/lib/research-outputs";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const createSchema = z
  .object({
    statement: z.string().trim().min(1).max(RESEARCH_FINDING_STATEMENT_MAX),
    detail: z.string().max(RESEARCH_FINDING_DETAIL_MAX).nullable().optional(),
    paperId: z.string().min(1).max(200).nullable().optional(),
    reportId: z.string().min(1).max(200).nullable().optional(),
    provenance: z.enum(RESEARCH_FINDING_PROVENANCES).optional(),
    confidence: z.number().min(0).max(1).nullable().optional(),
    visibility: z.enum(["PERSONAL", "WORKSPACE"]).optional()
  })
  .strict();

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canReadResearchOutputs(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const filters = parseResearchFindingQuery(new URL(request.url));
    const page = await listResearchFindings({
      workspaceId,
      viewerId: resolved.context.user.id,
      filters
    });
    return Response.json(page);
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateResearchOutput(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }
  try {
    const finding = await createResearchFinding({
      workspaceId,
      actor: { ...resolved.context.user, role: resolved.context.role },
      ...parsed.data
    });
    return Response.json({ finding }, { status: 201 });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
