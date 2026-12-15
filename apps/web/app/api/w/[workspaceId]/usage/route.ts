import { resolveApiWorkspace } from "@/lib/api-workspace";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { getUsageDashboard, parseUsageRange } from "@/lib/usage/service";

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const range = parseUsageRange(new URL(request.url).searchParams.get("range") ?? undefined);
  const workspaceWide = canManageWorkspaceSettings(resolved.context.role);
  const dashboard = await getUsageDashboard({
    workspaceId,
    ...(workspaceWide ? { includeUsers: true } : { userId: resolved.context.user.id }),
    range
  });
  return Response.json(
    { scope: workspaceWide ? "workspace" : "personal", ...dashboard },
    { headers: { "cache-control": "no-store" } }
  );
}
