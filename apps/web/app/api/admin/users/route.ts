import { withApiCorrelation } from "@/lib/logging/http";
import { listAdminUsers } from "@/lib/admin/service";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

async function GETHandler(request: Request) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const result = await listAdminUsers({
    ...(params.get("query") ? { query: params.get("query")! } : {}),
    ...(params.get("status") ? { status: params.get("status")! } : {}),
    ...(params.get("verification") ? { verification: params.get("verification")! } : {}),
    page: Number(params.get("page") ?? "1"),
    pageSize: Number(params.get("pageSize") ?? "25")
  });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}

export const GET = withApiCorrelation(GETHandler);
