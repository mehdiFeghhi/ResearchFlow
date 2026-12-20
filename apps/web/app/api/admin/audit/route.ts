import { withApiCorrelation } from "@/lib/logging/http";
import { isAuditAction, isAuditOutcome, listAdminAudit } from "@/lib/admin/service";
import { recordPlatformAudit, requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

async function GETHandler(request: Request) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const action = params.get("action");
  const outcome = params.get("outcome");
  if (action && !isAuditAction(action)) {
    return Response.json(
      { error: "Invalid audit action filter" },
      { status: 400, headers: { "cache-control": "no-store" } }
    );
  }
  if (outcome && !isAuditOutcome(outcome)) {
    return Response.json(
      { error: "Invalid audit outcome filter" },
      { status: 400, headers: { "cache-control": "no-store" } }
    );
  }
  const result = await listAdminAudit({
    ...(action ? { action } : {}),
    ...(outcome ? { outcome } : {}),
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

export const GET = withApiCorrelation(GETHandler);
