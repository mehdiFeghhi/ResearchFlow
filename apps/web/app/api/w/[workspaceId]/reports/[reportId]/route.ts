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

type Params = { params: Promise<{ workspaceId: string; reportId: string }> };

const updateSchema = z
  .object({
    title: z.string().trim().min(1).max(READING_REPORT_TITLE_MAX).optional(),
    body: z.string().max(READING_REPORT_BODY_MAX).optional(),
    paperId: z.string().min(1).max(200).nullable().optional()
  })
  .strict();

export async function GET(_request: Request, { params }: Params) {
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

export async function PATCH(request: Request, { params }: Params) {
  const { workspaceId, reportId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }
  try {
    const report = await updateReadingReport({
      workspaceId,
      reportId,
      actor: { ...resolved.context.user, role: resolved.context.role },
      ...parsed.data
    });
    return Response.json({ report });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}
