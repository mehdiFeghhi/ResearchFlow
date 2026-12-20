import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { AuditAction, AuditOutcome, type Prisma } from "@prisma/client";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { AuditDeliveryError, recordAudit } from "@/lib/audit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

const log = createLogger({ category: "AUTHORIZATION_SECURITY", subsystem: "AUDIT" });

const MAX_LIMIT = 200;
const MAX_OFFSET = 10_000;

function parseDate(value: string | null): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/**
 * P1/D-08 append-only audit trail, extended with bounded filtering for the
 * future admin dashboard. OWNER-only; never content-bearing. Reading the trail
 * is itself recorded as an audit event.
 */
async function GETHandler(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  const { context } = resolved;
  if (context.role !== "owner") {
    log.warn(LOG_EVENTS.AUTHZ_ACCESS_DENIED, {
      message: "Audit trail access denied: caller is not an owner",
      workspaceId,
      userId: context.user.id,
      outcome: "DENIED",
      metadata: { role: context.role }
    });
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? 50);
  const rawOffset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), MAX_LIMIT) : 50;
  const offset = Number.isFinite(rawOffset)
    ? Math.min(Math.max(Math.trunc(rawOffset), 0), MAX_OFFSET)
    : 0;

  const from = parseDate(url.searchParams.get("from"));
  const to = parseDate(url.searchParams.get("to"));
  const actionValue = url.searchParams.get("action");
  const outcomeValue = url.searchParams.get("outcome");
  const event = url.searchParams.get("event");
  const targetType = url.searchParams.get("targetType");
  const targetId = url.searchParams.get("targetId");
  const requestId = url.searchParams.get("requestId");
  const traceId = url.searchParams.get("traceId");
  const actorId = url.searchParams.get("actorId");

  const where: Prisma.AuditEventWhereInput = {
    workspaceId,
    ...(actionValue && Object.values(AuditAction).includes(actionValue as AuditAction)
      ? { action: actionValue as AuditAction }
      : {}),
    ...(outcomeValue && Object.values(AuditOutcome).includes(outcomeValue as AuditOutcome)
      ? { outcome: outcomeValue as AuditOutcome }
      : {}),
    ...(event ? { event } : {}),
    ...(targetType ? { targetType } : {}),
    ...(targetId ? { targetId } : {}),
    ...(requestId ? { requestId } : {}),
    ...(traceId ? { traceId } : {}),
    ...(actorId ? { actorId } : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lte: to } : {})
          }
        }
      : {})
  };

  const events = await prisma.auditEvent.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    skip: offset
  });
  const hasMore = events.length > limit;
  const page = hasMore ? events.slice(0, limit) : events;

  log.info(LOG_EVENTS.AUDIT_LOG_VIEWED, {
    message: "Audit trail viewed",
    workspaceId,
    userId: context.user.id,
    outcome: "SUCCESS",
    metadata: {
      returned: page.length,
      limit,
      offset,
      filtered: Boolean(actionValue || outcomeValue || event || targetType || targetId || requestId || traceId || actorId || from || to)
    }
  });

  try {
    await recordAudit({
      workspaceId,
      workspaceName: context.workspace.name,
      actor: { id: context.user.id, name: context.user.name },
      action: "AUDIT_VIEWED",
      targetType: "AuditEvent",
      targetId: null,
      outcome: "SUCCESS",
      subsystem: "AUDIT",
      metadata: { returned: page.length, limit, offset }
    });
  } catch (error) {
    if (!(error instanceof AuditDeliveryError) || !error.spooled) {
      log.critical(LOG_EVENTS.AUDIT_EVENT_WRITE_FAILED, {
        message: "Audit-view event could not be persisted or spooled",
        error,
        workspaceId,
        userId: context.user.id
      });
    }
    // The read itself succeeded and its event is spooled; do not hide the data.
  }

  return Response.json({
    events: page,
    pagination: { limit, offset, hasMore }
  });
}

export const GET = withApiCorrelation(GETHandler);
