import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { isExecutableProvider, isProviderKind } from "@paper-viewer/core/providers";
import { recordAuditSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { loadOwnedConnection, providerErrorResponse } from "@/lib/providers/auth";
import {
  discoverProviderModels,
  logProviderFailure,
  ProviderConnectionError,
  recordConnectionTest,
  resolveConnectionKeyForTest,
  toConnectionView
} from "@/lib/providers/connections";
import { getSessionPayload } from "@/lib/session";
import { getWorkspaceContext } from "@/lib/workspace-context";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

async function POSTHandler(_request: Request, { params }: { params: Promise<{ connectionId: string }> }) {
  const session = await getSessionPayload();
  if (!session?.userId) return Response.json({ error: "Authentication required" }, { status: 401 });
  const { connectionId } = await params;
  try {
    const row = await loadOwnedConnection(connectionId, session.userId);
    if (row.ownerType === "WORKSPACE" && row.workspaceId) {
      const context = await getWorkspaceContext({ routeWorkspaceId: row.workspaceId });
      if (!context.ok || context.role === "member" || !context.writable) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }
    }
    if (!isProviderKind(row.provider) || !isExecutableProvider(row.provider)) {
      throw new ProviderConnectionError(400, "PROVIDER_NOT_EXECUTABLE", "This provider is not executable in this gateway build");
    }
    const apiKey = await resolveConnectionKeyForTest({ row });
    const result = await discoverProviderModels({
      provider: row.provider,
      baseUrl: row.baseUrl,
      apiKey,
      model: row.defaultModel
    });
    const updated = await recordConnectionTest({ row, result });
    const actor = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } });
    await recordAuditSafe({
      workspaceId: row.ownerType === "WORKSPACE" ? row.workspaceId : null,
      workspaceName: row.ownerType === "WORKSPACE" ? "Workspace provider" : "ResearchFlow Platform",
      actor: { id: session.userId, name: actor?.name ?? null },
      action: "PROVIDER_CONNECTION_UPDATED",
      targetType: "ProviderConnection",
      targetId: row.id,
      metadata: { ownerType: row.ownerType, provider: row.provider, testOk: result.ok },
      outcome: result.ok ? "SUCCESS" : "FAILURE",
      subsystem: "AI_PROVIDERS"
    });
    if (result.ok) {
      log.info(LOG_EVENTS.PROVIDER_CONNECTION_TESTED, {
        message: "Provider connection test succeeded",
        userId: session.userId,
        metadata: { connectionId: row.id, provider: row.provider, totalModels: result.total }
      });
    } else {
      logProviderFailure(new Error(result.message), { connectionId: row.id, provider: row.provider, status: result.status });
    }
    return Response.json(
      { result, connection: toConnectionView(updated) },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (error) {
    return providerErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
