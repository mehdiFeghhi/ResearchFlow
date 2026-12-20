import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { accountFlowLimiter } from "@/lib/abuse-rate-limit";
import { clientIp } from "@/lib/auth/rate-limit";
import { recordAuditSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import {
  createProviderConnection,
  ProviderConnectionError,
  toConnectionView
} from "@/lib/providers/connections";
import { providerErrorResponse } from "@/lib/providers/auth";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { getSessionPayload } from "@/lib/session";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

async function GETHandler() {
  const session = await getSessionPayload();
  if (!session?.userId) return Response.json({ error: "Authentication required" }, { status: 401 });
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    return Response.json({ error: "Workspace context required" }, { status: context.reason === "EMAIL_UNVERIFIED" ? 403 : 404 });
  }
  const [user, personal, workspaceConnections] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.userId }, select: { inferencePolicy: true } }),
    prisma.providerConnection.findMany({
      where: { ownerType: "USER", userId: session.userId, revokedAt: null },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }]
    }),
    prisma.providerConnection.findMany({
      where: { ownerType: "WORKSPACE", workspaceId: context.workspaceId, revokedAt: null },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }]
    })
  ]);
  return Response.json(
    {
      inferencePolicy: user?.inferencePolicy ?? "SHARED_ONLY",
      personal: personal.map(toConnectionView),
      workspace: {
        id: context.workspaceId,
        name: context.workspace.name,
        role: context.role,
        writable: context.writable,
        canManage: context.writable && (context.role === "owner" || context.role === "admin"),
        connections: workspaceConnections.map(toConnectionView)
      },
      legacyWorkspaceDefault: {
        available: await prisma.llmConfig.count({ where: { workspaceId: context.workspaceId } }).then((count) => count > 0)
      }
    },
    { headers: { "cache-control": "no-store" } }
  );
}

async function POSTHandler(request: Request) {
  const session = await getSessionPayload();
  if (!session?.userId) return Response.json({ error: "Authentication required" }, { status: 401 });
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, name: true, emailVerifiedAt: true }
  });
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (!user.emailVerifiedAt) {
    return Response.json({ error: "Verify your email first", code: "EMAIL_UNVERIFIED" }, { status: 403 });
  }
  const limit = accountFlowLimiter.consume("provider:create:ip", clientIp(request), 30, 15 * 60 * 1000);
  if (!limit.allowed) {
    return Response.json({ error: "Too many provider operations" }, { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value;
  try {
    const row = await createProviderConnection({
      ownerType: "USER",
      userId: user.id,
      workspaceId: null,
      actor: { id: user.id, name: user.name },
      data: (body ?? {}) as Record<string, unknown>
    });
    await recordAuditSafe({
      workspaceId: null,
      workspaceName: "ResearchFlow Platform",
      actor: { id: user.id, name: user.name },
      action: "PROVIDER_CONNECTION_CREATED",
      targetType: "ProviderConnection",
      targetId: row.id,
      metadata: { ownerType: "USER", provider: row.provider },
      subsystem: "AI_PROVIDERS"
    });
    log.info(LOG_EVENTS.PROVIDER_CONNECTION_CREATED, {
      message: "Personal provider connection created",
      userId: user.id,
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
