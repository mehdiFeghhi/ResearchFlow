import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse, categorySchema, validationError } from "@/lib/activity/api";
import { createCategory, listCategories } from "@/lib/activity/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const url = new URL(request.url);
  try {
    return Response.json(
      await listCategories({
        workspaceId,
        includeArchived:
          url.searchParams.get("includeArchived") === "true" ||
          url.searchParams.get("includeArchived") === "1"
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = categorySchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();
  try {
    return Response.json(
      await createCategory({
        workspaceId,
        actor: resolved.context.user,
        name: parsed.data.name,
        color: parsed.data.color
      }),
      { status: 201 }
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
