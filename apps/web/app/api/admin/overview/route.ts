import { withApiCorrelation } from "@/lib/logging/http";
import { getAdminOverview } from "@/lib/admin/service";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

async function GETHandler(request: Request) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  return Response.json(await getAdminOverview(), { headers: { "cache-control": "no-store" } });
}

export const GET = withApiCorrelation(GETHandler);
