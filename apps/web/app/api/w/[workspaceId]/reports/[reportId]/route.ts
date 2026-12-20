import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  canReadResearchOutputs,
  READING_REPORT_BODY_MAX,
  READING_REPORT_TITLE_MAX
} from "@paper-viewer/core/research-outputs";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  getReadingReport,
  researchOutputErrorResponse,
  updateReadingReport
} from "@/lib/research-outputs";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; reportId: string }> };

const updateSchema = z
  .object({
    title: z.string().trim().min(1).max(READING_REPORT_TITLE_MAX).optional(),
    body: z.string().max(READING_REPORT_BODY_MAX).optional(),
    paperId: z.string().min(1).max(200).nullable().optional(),
    sections: z.unknown().optional()
  })
  .strict();

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, reportId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canReadResearchOutputs(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const report = await getReadingReport({
      workspaceId,
      viewerId: resolved.context.user.id,
      reportId,
      includeArchived: true
    });
    return Response.json({ report });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, reportId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }
  try {
    const report = await updateReadingReport({
      workspaceId,
      reportId,
      actor: { ...resolved.context.user, role: resolved.context.role },
      ...(parsed.data.title === undefined ? {} : { title: parsed.data.title }),
      ...(parsed.data.body === undefined ? {} : { body: parsed.data.body }),
      ...(parsed.data.paperId === undefined ? {} : { paperId: parsed.data.paperId }),
      ...(parsed.data.sections === undefined
        ? {}
        : {
            sections:
              parsed.data.sections === null
                ? null
                : (parsed.data.sections as Record<string, unknown>)
          })
    });
    return Response.json({ report });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
