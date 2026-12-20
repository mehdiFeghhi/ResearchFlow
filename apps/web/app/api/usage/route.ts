import { withApiCorrelation } from "@/lib/logging/http";
import { getSessionPayload } from "@/lib/session";
import { getUsageDashboard, parseUsageRange } from "@/lib/usage/service";

async function GETHandler(request: Request) {
  const session = await getSessionPayload();
  if (!session?.userId) return Response.json({ error: "Authentication required" }, { status: 401 });
  const range = parseUsageRange(new URL(request.url).searchParams.get("range") ?? undefined);
  const dashboard = await getUsageDashboard({ userId: session.userId, range });
  return Response.json(dashboard, { headers: { "cache-control": "no-store" } });
}

export const GET = withApiCorrelation(GETHandler);
