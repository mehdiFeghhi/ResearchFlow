import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { getAdminUserDetail, setUserSuspended } from "@/lib/admin/service";
import { readJsonBody } from "@/lib/http/request-body";
import { rejectCrossOriginRequest } from "@/lib/admin/csrf";
import { recordPlatformAudit, requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  suspended: z.boolean(),
  reason: z.string().max(300).optional()
});

async function GETHandler(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const auth = await requirePlatformAdminApi(request);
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
  return Response.json(detail, { headers: { "cache-control": "no-store" } });
}

async function PATCHHandler(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;
  const { userId } = await params;
  const body = await readJsonBody(request);
  if (!body.ok) {
    return Response.json(
      { error: body.error },
      { status: body.status, headers: { "cache-control": "no-store" } }
    );
  }
  const parsed = patchSchema.safeParse(body.value);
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
  if (!detail) return Response.json({ error: "User not found" }, { status: 404 });
  return Response.json({ ok: true, ...detail }, { headers: { "cache-control": "no-store" } });
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
