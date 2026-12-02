import { z } from "zod";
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

type Params = { params: Promise<{ workspaceId: string }> };

const createSchema = z
  .object({
    title: z.string().trim().min(1).max(READING_REPORT_TITLE_MAX),
    body: z.string().max(READING_REPORT_BODY_MAX).optional(),
    paperId: z.string().min(1).max(200).nullable().optional(),
    visibility: z.enum(["PERSONAL", "WORKSPACE"]).optional()
  })
  .strict();

export async function GET(request: Request, { params }: Params) {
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

export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateResearchOutput(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }
  try {
    const report = await createReadingReport({
      workspaceId,
      actor: { ...resolved.context.user, role: resolved.context.role },
      ...parsed.data
    });
    return Response.json({ report }, { status: 201 });
  } catch (error) {
    return researchOutputErrorResponse(error);
  }
}
