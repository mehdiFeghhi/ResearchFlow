import { withApiCorrelation } from "@/lib/logging/http";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { createWorkspaceRegistry } from "@/lib/galaxy/workspace-registry";
import { prisma } from "@paper-viewer/db";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const context = resolved.context;
  const registry = await createWorkspaceRegistry({
    db: prisma,
    workspaceId,
    userId: context.user.id
  });
  return Response.json(
    {
      providers: registry.listPublicStatuses(),
      canManage:
        context.writable && canManageWorkspaceSettings(context.role)
    },
    { headers: { "cache-control": "no-store" } }
  );
}

export const GET = withApiCorrelation(GETHandler);
