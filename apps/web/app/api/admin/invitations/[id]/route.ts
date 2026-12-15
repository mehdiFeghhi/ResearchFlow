import { revokeAdminInvitation } from "@/lib/admin/service";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePlatformAdminApi();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const result = await revokeAdminInvitation({ actor: auth.user, invitationId: id });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, id: result.id }, { headers: { "cache-control": "no-store" } });
}
