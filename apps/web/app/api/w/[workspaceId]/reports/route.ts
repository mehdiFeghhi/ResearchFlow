import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { JOURNEY_ENTITY_TYPES } from "@paper-viewer/core/journey";
import {
  canCreateResearchOutput,
  canReadResearchOutputs,
  READING_REPORT_BODY_MAX,
  READING_REPORT_TITLE_MAX
} from "@paper-viewer/core/research-outputs";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  createReadingReport,
  listReadingReports,
  parseReadingReportQuery,
  researchOutputErrorResponse
} from "@/lib/research-outputs";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const createSchema = z
  .object({
    title: z.string().trim().min(1).max(READING_REPORT_TITLE_MAX),
    body: z.string().max(READING_REPORT_BODY_MAX).optional(),
    paperId: z.string().min(1).max(200).nullable().optional(),
    subjectType: z.enum(JOURNEY_ENTITY_TYPES).nullable().optional(),
    subjectId: z.string().min(1).max(200).nullable().optional(),
    subjectSnapshotId: z.string().min(1).max(200).nullable().optional(),
    sections: z.unknown().optional(),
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
    const filters = parseReadingReportQuery(new URL(request.url));
    const page = await listReadingReports({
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
    const report = await createReadingReport({
      workspaceId,
      actor: { ...resolved.context.user, role: resolved.context.role },
      title: parsed.data.title,
      ...(parsed.data.body === undefined ? {} : { body: parsed.data.body }),
      ...(parsed.data.paperId === undefined ? {} : { paperId: parsed.data.paperId }),
      ...(parsed.data.subjectType === undefined ? {} : { subjectType: parsed.data.subjectType }),
      ...(parsed.data.subjectId === undefined ? {} : { subjectId: parsed.data.subjectId }),
      ...(parsed.data.subjectSnapshotId === undefined ? {} : { subjectSnapshotId: parsed.data.subjectSnapshotId }),
      ...(parsed.data.sections === undefined
        ? {}
        : {
            sections:
              parsed.data.sections === null
                ? null
                : (parsed.data.sections as Record<string, unknown>)
          }),
      ...(parsed.data.visibility === undefined ? {} : { visibility: parsed.data.visibility })
    });
    return Response.json({ report }, { status: 201 });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
