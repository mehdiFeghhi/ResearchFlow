import { resendAdminInvitation } from "@/lib/admin/service";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePlatformAdminApi();
  if (!auth.ok) return auth.response;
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
