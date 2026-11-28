import { prisma } from "@paper-viewer/db";
import type { AuditAction, Prisma } from "@prisma/client";
import { sanitizeMetadata } from "./background/sanitize";

/**
 * P1/D-08 — append-only security audit log.
 *
 * AuditEvent has no foreign keys and no update/delete API: actor and workspace
 * are immutable snapshots so history survives user deletion and workspace purge.
 * Only flat, sanitized, content-free metadata is stored.
 */

const CONTENT_KEY = /body|content|quote|text|path|url|token|secret|password|apikey|api_key/i;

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

export async function recordAudit(params: {
  workspaceId: string | null;
  workspaceName: string;
  actor: { id: string; name: string | null };
  action: AuditAction;
  targetType: string;
  targetId?: string | null;
  metadata?: unknown;
}): Promise<void> {
  const metadata = sanitizeAuditMetadata(params.metadata);
  await prisma.auditEvent.create({
    data: {
      workspaceId: params.workspaceId,
      workspaceName: params.workspaceName.slice(0, 200),
      actorId: params.actor.id,
      actorName: (params.actor.name ?? params.actor.id).slice(0, 200),
      action: params.action,
      targetType: params.targetType.slice(0, 100),
      targetId: params.targetId?.slice(0, 200) ?? null,
      ...(metadata ? { metadata } : {})
    }
  });
}
