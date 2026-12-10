import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse, categorySchema, validationError } from "@/lib/activity/api";
import { createCategory, listCategories } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string }> };

export async function GET(request: Request, { params }: Params) {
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

export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const parsed = categorySchema.safeParse(await request.json().catch(() => null));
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
