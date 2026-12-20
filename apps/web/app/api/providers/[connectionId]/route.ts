import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { recordAuditSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { loadOwnedConnection, providerErrorResponse } from "@/lib/providers/auth";
import {
  toConnectionView,
  updateProviderConnection
} from "@/lib/providers/connections";
import { getSessionPayload } from "@/lib/session";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

type Params = { params: Promise<{ connectionId: string }> };

async function PATCHHandler(request: Request, { params }: Params) {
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
    const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as Record<string, unknown> | null;
    const updated = await updateProviderConnection({ row, data: body ?? {} });
    const actorName = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } });
    await recordAuditSafe({
      workspaceId: row.ownerType === "WORKSPACE" ? row.workspaceId : null,
      workspaceName: row.ownerType === "WORKSPACE" ? "Workspace provider" : "ResearchFlow Platform",
      actor: { id: session.userId, name: actorName?.name ?? null },
      action: "PROVIDER_CONNECTION_UPDATED",
      targetType: "ProviderConnection",
      targetId: row.id,
      metadata: { ownerType: row.ownerType, provider: row.provider },
      subsystem: "AI_PROVIDERS"
    });
    log.info(LOG_EVENTS.PROVIDER_CONNECTION_UPDATED, {
      message: "Provider connection updated",
      userId: session.userId,
      ...(row.workspaceId ? { workspaceId: row.workspaceId } : {}),
      metadata: { connectionId: row.id, provider: row.provider }
    });
    return Response.json({ connection: toConnectionView(updated) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return providerErrorResponse(error);
  }
}

async function DELETEHandler(_request: Request, { params }: Params) {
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
    await prisma.providerConnection.update({
      where: { id: row.id },
      data: {
        revokedAt: new Date(),
        status: "REVOKED",
        isDefault: false,
        credentialEnvelope: null,
        credentialDestination: null
      }
    });
    // Promote another active connection to default when the revoked one was default.
    if (row.isDefault) {
      const next = await prisma.providerConnection.findFirst({
        where: {
          revokedAt: null,
          ownerType: row.ownerType,
          ...(row.ownerType === "USER" ? { userId: row.userId } : { workspaceId: row.workspaceId })
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }]
      });
      if (next) {
        await prisma.providerConnection.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    }
    const actor = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } });
    await recordAuditSafe({
      workspaceId: row.ownerType === "WORKSPACE" ? row.workspaceId : null,
      workspaceName: row.ownerType === "WORKSPACE" ? "Workspace provider" : "ResearchFlow Platform",
      actor: { id: session.userId, name: actor?.name ?? null },
      action: "PROVIDER_CONNECTION_REVOKED",
      targetType: "ProviderConnection",
      targetId: row.id,
      metadata: { ownerType: row.ownerType, provider: row.provider },
      subsystem: "AI_PROVIDERS"
    });
    log.info(LOG_EVENTS.PROVIDER_CONNECTION_REVOKED, {
      message: "Provider connection revoked",
      userId: session.userId,
      ...(row.workspaceId ? { workspaceId: row.workspaceId } : {}),
      metadata: { connectionId: row.id, provider: row.provider }
    });
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return providerErrorResponse(error);
  }
}

export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
