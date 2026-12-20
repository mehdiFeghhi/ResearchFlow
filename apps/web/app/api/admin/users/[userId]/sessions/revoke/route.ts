import { withApiCorrelation } from "@/lib/logging/http";
import { revokeUserSessions } from "@/lib/admin/service";
import { rejectCrossOriginRequest } from "@/lib/admin/csrf";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

async function POSTHandler(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;
  const { userId } = await params;
  const result = await revokeUserSessions({ actor: auth.user, targetUserId: userId });
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.status, headers: { "cache-control": "no-store" } }
    );
  }
  return Response.json(
    { ok: true, revokedCount: result.revokedCount },
    { headers: { "cache-control": "no-store" } }
  );
}

export const POST = withApiCorrelation(POSTHandler);
