import { withApiCorrelation } from "@/lib/logging/http";
import { queryAdminLogs } from "@/lib/admin/service";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

async function GETHandler(request: Request) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const result = await queryAdminLogs({
    ...(params.get("search") ? { search: params.get("search")! } : {}),
    ...(params.get("level") ? { level: params.get("level")! } : {}),
    ...(params.get("minLevel") ? { minLevel: params.get("minLevel")! } : {}),
    ...(params.get("category") ? { category: params.get("category")! } : {}),
    ...(params.get("subsystem") ? { subsystem: params.get("subsystem")! } : {}),
    ...(params.get("from") ? { from: params.get("from")! } : {}),
    ...(params.get("to") ? { to: params.get("to")! } : {}),
    limit: Number(params.get("limit") ?? "100"),
    offset: Number(params.get("offset") ?? "0")
  });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}

export const GET = withApiCorrelation(GETHandler);
