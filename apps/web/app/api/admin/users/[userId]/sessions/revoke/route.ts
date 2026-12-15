import { revokeUserSessions } from "@/lib/admin/service";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const auth = await requirePlatformAdminApi();
  if (!auth.ok) return auth.response;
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
