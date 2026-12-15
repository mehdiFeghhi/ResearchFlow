import { z } from "zod";
import { getAdminUserDetail, setUserSuspended } from "@/lib/admin/service";
import { recordPlatformAudit, requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  suspended: z.boolean(),
  reason: z.string().max(300).optional()
});

export async function GET(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const auth = await requirePlatformAdminApi();
  if (!auth.ok) return auth.response;
  const { userId } = await params;
  const detail = await getAdminUserDetail(userId);
  if (!detail) return Response.json({ error: "User not found" }, { status: 404 });
  await recordPlatformAudit({
    actor: auth.user,
    action: "AUDIT_VIEWED",
    targetType: "User",
    targetId: userId,
    metadata: { view: "platform-user-detail" }
  });
  return Response.json({ user: detail }, { headers: { "cache-control": "no-store" } });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const auth = await requirePlatformAdminApi();
  if (!auth.ok) return auth.response;
  const { userId } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }
  const result = await setUserSuspended({
    actor: auth.user,
    targetUserId: userId,
    suspended: parsed.data.suspended,
    ...(parsed.data.reason ? { reason: parsed.data.reason } : {})
  });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  const detail = await getAdminUserDetail(userId);
  return Response.json({ ok: true, user: detail }, { headers: { "cache-control": "no-store" } });
}
