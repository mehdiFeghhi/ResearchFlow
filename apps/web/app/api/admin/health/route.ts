import { withApiCorrelation } from "@/lib/logging/http";
import { getAdminHealth } from "@/lib/admin/service";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

async function GETHandler(request: Request) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  return Response.json(await getAdminHealth(), { headers: { "cache-control": "no-store" } });
}

export const GET = withApiCorrelation(GETHandler);
