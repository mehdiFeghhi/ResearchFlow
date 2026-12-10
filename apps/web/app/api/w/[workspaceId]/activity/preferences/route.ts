import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse, preferenceSchema, validationError } from "@/lib/activity/api";
import { getPreference, updatePreference } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  try {
    return Response.json(await getPreference(resolved.context.user.id));
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const parsed = preferenceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError();
  try {
    return Response.json(
      await updatePreference({
        userId: resolved.context.user.id,
        input: parsed.data
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}
