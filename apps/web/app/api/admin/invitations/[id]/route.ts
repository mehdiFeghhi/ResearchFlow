import { withApiCorrelation } from "@/lib/logging/http";
import { revokeAdminInvitation } from "@/lib/admin/service";
import { rejectCrossOriginRequest } from "@/lib/admin/csrf";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

async function DELETEHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;
  const { id } = await params;
  const result = await revokeAdminInvitation({ actor: auth.user, invitationId: id });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id }, { headers: { "cache-control": "no-store" } });
}

export const DELETE = withApiCorrelation(DELETEHandler);
