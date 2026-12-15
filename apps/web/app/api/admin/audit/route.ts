import { listAdminAudit } from "@/lib/admin/service";
import { recordPlatformAudit, requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requirePlatformAdminApi();
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const result = await listAdminAudit({
    ...(params.get("action") ? { action: params.get("action")! } : {}),
    ...(params.get("outcome") ? { outcome: params.get("outcome")! } : {}),
    ...(params.get("query") ? { query: params.get("query")! } : {}),
    ...(params.get("from") ? { from: params.get("from")! } : {}),
    ...(params.get("to") ? { to: params.get("to")! } : {}),
    page: Number(params.get("page") ?? "1"),
    pageSize: Number(params.get("pageSize") ?? "25")
  });
  await recordPlatformAudit({
    actor: auth.user,
    action: "AUDIT_VIEWED",
    targetType: "PlatformAudit",
    targetId: "platform-audit",
    metadata: { page: result.page }
  });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}
