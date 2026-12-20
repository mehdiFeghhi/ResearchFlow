import { withApiCorrelation } from "@/lib/logging/http";
import { resendAdminInvitation } from "@/lib/admin/service";
import { rejectCrossOriginRequest } from "@/lib/admin/csrf";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

async function POSTHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;
  const { id } = await params;
  const result = await resendAdminInvitation({ actor: auth.user, invitationId: id });
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.status, headers: { "cache-control": "no-store" } }
    );
  }
  return Response.json(
    { invitation: result.invitation },
    { status: 201, headers: { "cache-control": "no-store" } }
  );
}

export const POST = withApiCorrelation(POSTHandler);
