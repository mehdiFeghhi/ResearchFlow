import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { parseProviderSlug } from "@/lib/galaxy/registry";
import { createWorkspaceRegistry } from "@/lib/galaxy/workspace-registry";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as { provider?: unknown } | null;
  const providerId = typeof body?.provider === "string" ? parseProviderSlug(body.provider) : null;
  if (!providerId) {
    return Response.json({ error: "Unknown provider", code: "INVALID_PROVIDER" }, { status: 400 });
  }
  if (providerId === "INTERNAL") {
    return Response.json({
      health: { provider: "INTERNAL", ok: true, checkedAt: new Date().toISOString() }
    });
  }
  const registry = await createWorkspaceRegistry({
    db: prisma,
    workspaceId,
    userId: resolved.context.user.id
  });
  const config = registry.getConfig(providerId);
  if (!config.enabled) {
    return Response.json(
      {
        error: "Provider is not enabled.",
        code: config.reason === "license_not_acknowledged" ? "LICENSE_NOT_ACKNOWLEDGED" : "DISABLED"
      },
      { status: 400 }
    );
  }
  const health = await registry.health(providerId);
  return Response.json({ health }, { headers: { "cache-control": "no-store" } });
}

export const POST = withApiCorrelation(POSTHandler);
