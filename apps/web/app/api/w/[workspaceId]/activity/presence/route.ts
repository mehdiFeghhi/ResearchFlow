import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse, presenceSchema, validationError } from "@/lib/activity/api";
import { recordPresence } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const parsed = presenceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError();
  try {
    return Response.json(
      await recordPresence({
        workspaceId,
        userId: resolved.context.user.id,
        contextType: parsed.data.contextType,
        contextId: parsed.data.contextId,
        route: parsed.data.route ?? null,
        visible: parsed.data.visible
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}
