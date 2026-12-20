import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { recordAuditSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  createProviderConnection,
  toConnectionView
} from "@/lib/providers/connections";
import { assertWritableWorkspaceProvider, providerErrorResponse } from "@/lib/providers/auth";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

async function GETHandler(_request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const rows = await prisma.providerConnection.findMany({
    where: { ownerType: "WORKSPACE", workspaceId, revokedAt: null },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }]
  });
  return Response.json({ connections: rows.map(toConnectionView) }, { headers: { "cache-control": "no-store" } });
}

async function POSTHandler(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    assertWritableWorkspaceProvider(resolved.context);
    const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as Record<string, unknown> | null;
    const row = await createProviderConnection({
      ownerType: "WORKSPACE",
      userId: null,
      workspaceId,
      actor: resolved.context.user,
      data: body ?? {}
    });
    await recordAuditSafe({
      workspaceId,
      workspaceName: resolved.context.workspace.name,
      actor: resolved.context.user,
      action: "PROVIDER_CONNECTION_CREATED",
      targetType: "ProviderConnection",
      targetId: row.id,
      metadata: { ownerType: "WORKSPACE", provider: row.provider },
      subsystem: "AI_PROVIDERS"
    });
    log.info(LOG_EVENTS.PROVIDER_CONNECTION_CREATED, {
      message: "Workspace provider connection created",
      userId: resolved.context.user.id,
      workspaceId,
      outcome: "SUCCESS",
      metadata: { connectionId: row.id, provider: row.provider }
    });
    return Response.json({ connection: toConnectionView(row) }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return providerErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
