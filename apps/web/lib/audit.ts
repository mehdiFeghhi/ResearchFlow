import { prisma } from "@paper-viewer/db";
import type { AuditAction, AuditOutcome, Prisma } from "@prisma/client";
import { getLogContext } from "./logging/context";
import { createLogger } from "./logging/logger";
import { classifyRetryability, serializeError } from "./logging/errors";
import {
  drainAuditSpool,
  logAuditSpooled,
  spoolAuditEvent,
  type AuditSpoolClient
} from "./logging/audit-spool";
import { LOG_EVENTS } from "./logging/types";
import { sanitizeMetadata } from "./background/sanitize";

/**
 * P1/D-08 — append-only security audit log, extended by Observability v1.
 *
 * AuditEvent has no foreign keys and no update/delete API: actor and workspace
 * are immutable snapshots so history survives user deletion and workspace
 * purge. Only flat, sanitized, content-free metadata is stored.
 *
 * The canonical writer adds an event identifier, outcome, subsystem and
 * request/trace correlation. If PostgreSQL cannot accept the row, the complete
 * payload is fsynced to a local spool and the caller receives an explicit
 * failure; an audit event is never silently dropped.
 */

const log = createLogger({ category: "USER_ACTIVITY_AUDIT", subsystem: "AUDIT" });

const CONTENT_KEY = /body|content|quote|text|path|url|token|secret|password|apikey|api_key|prompt/i;

/** Stable audit event catalog. Values are persisted; never rename them. */
export const AUDIT_EVENTS: Record<AuditAction, string> = {
  WORKSPACE_CREATED: "WORKSPACE_CREATED",
  WORKSPACE_UPDATED: "WORKSPACE_UPDATED",
  WORKSPACE_ARCHIVED: "WORKSPACE_ARCHIVED",
  WORKSPACE_UNARCHIVED: "WORKSPACE_UNARCHIVED",
  WORKSPACE_DELETED: "WORKSPACE_DELETED",
  WORKSPACE_RESTORED: "WORKSPACE_RESTORED",
  WORKSPACE_PURGED: "WORKSPACE_PURGED",
  OWNERSHIP_TRANSFERRED: "OWNERSHIP_TRANSFERRED",
  MEMBER_INVITED: "MEMBER_INVITED",
  INVITATION_ACCEPTED: "INVITATION_ACCEPTED",
  INVITATION_REVOKED: "INVITATION_REVOKED",
  MEMBER_ROLE_CHANGED: "MEMBER_ROLE_CHANGED",
  MEMBER_REMOVED: "MEMBER_REMOVED",
  MEMBER_LEFT: "MEMBER_LEFT",
  CREDENTIAL_CHANGED: "CREDENTIAL_CHANGED",
  CONTENT_SHARED: "CONTENT_SHARED",
  CONTENT_PUBLISHED: "CONTENT_PUBLISHED",
  LIBRARY_METADATA_UPDATED: "LIBRARY_METADATA_UPDATED",
  LIBRARY_SCOPE_CHANGED: "LIBRARY_SCOPE_CHANGED",
  LIBRARY_RESOURCE_ARCHIVED: "LIBRARY_RESOURCE_ARCHIVED",
  LIBRARY_RESOURCE_RESTORED: "LIBRARY_RESOURCE_RESTORED",
  LIBRARY_REFERENCE_CREATED: "LIBRARY_REFERENCE_CREATED",
  LIBRARY_REFERENCE_REMOVED: "LIBRARY_REFERENCE_REMOVED",
  PAPER_INGESTED: "PAPER_INGESTED",
  PAPER_REMOVED: "PAPER_REMOVED",
  TOPIC_CREATED: "TOPIC_CREATED",
  TOPIC_UPDATED: "TOPIC_UPDATED",
  TOPIC_ARCHIVED: "TOPIC_ARCHIVED",
  RESEARCH_TASK_CREATED: "RESEARCH_TASK_CREATED",
  RESEARCH_TASK_ASSIGNED: "RESEARCH_TASK_ASSIGNED",
  RESEARCH_TASK_TRANSITIONED: "RESEARCH_TASK_TRANSITIONED",
  DELIVERABLE_SUBMITTED: "DELIVERABLE_SUBMITTED",
  DELIVERABLE_WITHDRAWN: "DELIVERABLE_WITHDRAWN",
  ACTIVITY_SESSION_UPDATED: "ACTIVITY_SESSION_UPDATED",
  ACTIVITY_SESSION_DELETED: "ACTIVITY_SESSION_DELETED",
  AUDIT_VIEWED: "AUDIT_VIEWED",
  AGENT_CREATED: "AGENT_CREATED",
  AGENT_CONVERSATION_CREATED: "AGENT_CONVERSATION_CREATED",
  AGENT_RUN_STARTED: "AGENT_RUN_STARTED",
  AGENT_RUN_COMPLETED: "AGENT_RUN_COMPLETED",
  AGENT_RUN_FAILED: "AGENT_RUN_FAILED",
  AGENT_RUN_CANCELLED: "AGENT_RUN_CANCELLED",
  AGENT_TOOL_CALLED: "AGENT_TOOL_CALLED",
  AGENT_TOOL_DENIED: "AGENT_TOOL_DENIED",
  AGENT_APPROVAL_REQUESTED: "AGENT_APPROVAL_REQUESTED",
  AGENT_APPROVAL_DECIDED: "AGENT_APPROVAL_DECIDED",
  AGENT_ARTIFACT_CREATED: "AGENT_ARTIFACT_CREATED",
  AGENT_SANDBOX_PROVISIONED: "AGENT_SANDBOX_PROVISIONED",
  AGENT_EXTERNAL_RESEARCH_CONSENT_UPDATED: "AGENT_EXTERNAL_RESEARCH_CONSENT_UPDATED",
  USER_REGISTERED: "USER_REGISTERED",
  EMAIL_VERIFICATION_REQUESTED: "EMAIL_VERIFICATION_REQUESTED",
  EMAIL_VERIFIED: "EMAIL_VERIFIED",
  PLATFORM_ADMIN_ACCESS_DENIED: "PLATFORM_ADMIN_ACCESS_DENIED",
  USER_SUSPENDED: "USER_SUSPENDED",
  USER_REACTIVATED: "USER_REACTIVATED",
  USER_SESSIONS_REVOKED: "USER_SESSIONS_REVOKED",
  PLATFORM_ADMIN_GRANTED: "PLATFORM_ADMIN_GRANTED",
  PLATFORM_ADMIN_REVOKED: "PLATFORM_ADMIN_REVOKED",
  PLATFORM_INVITATION_CREATED: "PLATFORM_INVITATION_CREATED",
  PLATFORM_INVITATION_REVOKED: "PLATFORM_INVITATION_REVOKED",
  PROVIDER_CONNECTION_CREATED: "PROVIDER_CONNECTION_CREATED",
  PROVIDER_CONNECTION_UPDATED: "PROVIDER_CONNECTION_UPDATED",
  PROVIDER_CONNECTION_REVOKED: "PROVIDER_CONNECTION_REVOKED",
  WEBSITE_ADDED: "WEBSITE_ADDED",
  WEBSITE_REFRESHED: "WEBSITE_REFRESHED",
  WEBSITE_SESSION_SAVED: "WEBSITE_SESSION_SAVED",
  WEBSITE_SESSION_REVOKED: "WEBSITE_SESSION_REVOKED"
};

export function sanitizeAuditMetadata(metadata: unknown): Prisma.InputJsonValue | undefined {
  const clean = sanitizeMetadata(metadata);
  if (!clean || typeof clean !== "object" || Array.isArray(clean)) {
    return clean as Prisma.InputJsonValue | undefined;
  }
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(clean as Record<string, unknown>)) {
    if (CONTENT_KEY.test(key)) {
      continue;
    }
    safe[key] = value;
  }
  return Object.keys(safe).length > 0 ? (safe as Prisma.InputJsonValue) : undefined;
}

export type AuditEventParams = {
  workspaceId: string | null;
  workspaceName: string;
  actor: { id: string; name: string | null };
  action: AuditAction;
  targetType: string;
  targetId?: string | null | undefined;
  metadata?: unknown;
  event?: string | undefined;
  outcome?: AuditOutcome | undefined;
  subsystem?: string | undefined;
  requestId?: string | null | undefined;
  traceId?: string | null | undefined;
  errorCode?: string | null | undefined;
};

/**
 * Build the canonical row. Correlation is taken from the active async scope
 * unless the caller supplies it explicitly (useful inside transactions).
 */
export function buildAuditEventData(params: AuditEventParams): Prisma.AuditEventUncheckedCreateInput {
  const context = getLogContext();
  const metadata = sanitizeAuditMetadata(params.metadata);
  return {
    workspaceId: params.workspaceId,
    workspaceName: params.workspaceName.slice(0, 200),
    actorId: params.actor.id,
    actorName: (params.actor.name ?? params.actor.id).slice(0, 200),
    action: params.action,
    targetType: params.targetType.slice(0, 100),
    targetId: params.targetId?.slice(0, 200) ?? null,
    event: (params.event ?? AUDIT_EVENTS[params.action]).slice(0, 120),
    outcome: params.outcome ?? "SUCCESS",
    subsystem: params.subsystem?.slice(0, 80) ?? null,
    requestId: (params.requestId ?? context.requestId)?.slice(0, 128) ?? null,
    traceId: (params.traceId ?? context.traceId)?.slice(0, 64) ?? null,
    errorCode: params.errorCode?.slice(0, 80) ?? null,
    ...(metadata ? { metadata } : {})
  };
}

export class AuditDeliveryError extends Error {
  readonly cause: unknown;
  readonly spooled: boolean;

  constructor(message: string, cause: unknown, spooled: boolean) {
    super(message);
    this.name = "AuditDeliveryError";
    this.cause = cause;
    this.spooled = spooled;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Non-transactional audit write with bounded retry and durable spool fallback.
 * Throws AuditDeliveryError when the event could not be persisted at all.
 */
export async function recordAudit(params: AuditEventParams): Promise<void> {
  const data = buildAuditEventData(params);
  let lastError: unknown;
  let attempts = 0;

  while (attempts < 3) {
    attempts += 1;
    try {
      await prisma.auditEvent.create({ data });
      log.info(LOG_EVENTS.AUDIT_EVENT_WRITTEN, {
        message: "Audit event persisted",
        userId: params.actor.id,
        ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}),
        resourceType: params.targetType,
        ...(params.targetId ? { resourceId: params.targetId } : {}),
        outcome: params.outcome ?? "SUCCESS",
        metadata: { action: params.action, event: data.event }
      });
      return;
    } catch (error) {
      lastError = error;
      if (classifyRetryability(error, "INFRASTRUCTURE") !== "RETRYABLE" || attempts >= 3) break;
      await sleep(25 * attempts);
    }
  }

  try {
    const path = spoolAuditEvent(data);
    logAuditSpooled(path, lastError);
    log.error(LOG_EVENTS.AUDIT_EVENT_WRITE_FAILED, {
      message: "Audit event could not be written to PostgreSQL; persisted to spool",
      error: lastError,
      userId: params.actor.id,
      ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}),
      resourceType: params.targetType,
      ...(params.targetId ? { resourceId: params.targetId } : {}),
      metadata: { action: params.action, event: data.event, spooled: true }
    });
    throw new AuditDeliveryError(
      `Audit event ${data.event ?? params.action} was spooled after database delivery failed`,
      lastError,
      true
    );
  } catch (spoolError) {
    if (spoolError instanceof AuditDeliveryError) throw spoolError;
    const serialized = serializeError(lastError);
    log.critical(LOG_EVENTS.AUDIT_EVENT_WRITE_FAILED, {
      message: "Audit event delivery and local spool both failed",
      error: spoolError,
      metadata: { action: params.action, event: data.event, databaseError: serialized.code }
    });
    throw new AuditDeliveryError(
      `Audit event ${data.event ?? params.action} could not be persisted to the database or the local spool`,
      spoolError,
      false
    );
  }
}

/**
 * Best-effort wrapper for ordinary business actions: an audit failure must not
 * undo or block a completed operation, but the event is still spooled and the
 * failure is logged. Security-critical lifecycle changes use the transactional
 * writer instead, where a failed audit rolls back the mutation.
 */
export async function recordAuditSafe(params: AuditEventParams): Promise<void> {
  try {
    await recordAudit(params);
  } catch (error) {
    if (!(error instanceof AuditDeliveryError) || !error.spooled) {
      log.critical(LOG_EVENTS.AUDIT_EVENT_WRITE_FAILED, {
        message: "Audit event could not be persisted to PostgreSQL or the local spool",
        error,
        userId: params.actor.id,
        ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}),
        resourceType: params.targetType,
        ...(params.targetId ? { resourceId: params.targetId } : {}),
        metadata: { action: params.action }
      });
    }
  }
}

/**
 * Transactional variant: the audit row shares the business transaction. If the
 * insert fails, the business mutation rolls back too, so there is no committed
 * change without its audit record. No spool is used here by design.
 */
export async function recordAuditInTransaction(
  tx: { auditEvent: { create(args: { data: Prisma.AuditEventUncheckedCreateInput }): Promise<unknown> } },
  params: AuditEventParams
): Promise<void> {
  await tx.auditEvent.create({ data: buildAuditEventData(params) });
}

/** Re-exported so a script or a future scheduler can drain the fallback. */
export { drainAuditSpool, type AuditSpoolClient };
