import { getAdminOverview } from "@/lib/admin/service";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requirePlatformAdminApi();
  if (!auth.ok) return auth.response;
  return Response.json(await getAdminOverview(), { headers: { "cache-control": "no-store" } });
}
