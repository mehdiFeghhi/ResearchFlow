import { redirect } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import { recordAuditSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { getSessionPayload } from "@/lib/session";

const log = createLogger({ category: "AUTHORIZATION_SECURITY", subsystem: "AUTHORIZATION" });

export type PlatformAdminUser = { id: string; email: string; name: string | null; timezone: string };

/**
 * Resolve the canonical platform administrator from the session. Workspace
 * OWNER/ADMIN roles are never considered here: only User.platformRole grants
 * installation-wide administration.
 */
export async function getPlatformAdminUser(): Promise<PlatformAdminUser | null> {
  const session = await getSessionPayload();
  if (!session?.userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, name: true, timezone: true, platformRole: true, disabledAt: true, emailVerifiedAt: true }
  });
  if (
    !user ||
    user.disabledAt !== null ||
    user.emailVerifiedAt === null ||
    user.platformRole !== "PLATFORM_ADMIN"
  ) {
    return null;
  }
  return { id: user.id, email: user.email, name: user.name, timezone: user.timezone };
}

/**
 * Page-level Admin guard. Every Admin Server Component must call this before
 * fetching or rendering protected data. A layout-only guard is insufficient in
 * the App Router because layouts and pages render in parallel, which can place
 * rendered page data in a redirect response body.
 */
export async function requirePlatformAdminPage(): Promise<PlatformAdminUser> {
  const admin = await getPlatformAdminUser();
  if (!admin) redirect("/no-access");
  return admin;
}

export async function requirePlatformAdminApi(request?: Request): Promise<
  { ok: true; user: PlatformAdminUser } | { ok: false; response: Response }
> {
  const session = await getSessionPayload();
  if (!session?.userId) {
    return { ok: false, response: Response.json({ error: "Authentication required" }, { status: 401 }) };
  }
  const user = await getPlatformAdminUser();
  if (!user) {
    log.warn(LOG_EVENTS.AUTH_PLATFORM_ACCESS_DENIED, {
      message: "Platform administration access denied",
      userId: session.userId,
      outcome: "DENIED"
    });
    let targetId: string | null = null;
    let method: string | null = null;
    if (request) {
      try {
        method = request.method;
        targetId = `${request.method} ${new URL(request.url).pathname}`.slice(0, 200);
      } catch {
        targetId = request.method;
      }
    }
    await recordPlatformAudit({
      actor: { id: session.userId, name: null },
      action: "PLATFORM_ADMIN_ACCESS_DENIED",
      targetType: "AdminApi",
      targetId,
      outcome: "DENIED",
      errorCode: "FORBIDDEN",
      metadata: { ...(method ? { method } : {}), ...(targetId ? { route: targetId } : {}) }
    });
    return {
      ok: false,
      response: Response.json({ error: "Platform administrator access required" }, { status: 403 })
    };
  }
  return { ok: true, user };
}

export async function recordPlatformAudit(input: {
  actor: { id: string; name: string | null };
  action: Parameters<typeof recordAuditSafe>[0]["action"];
  targetType: string;
  targetId?: string | null;
  metadata?: unknown;
  outcome?: "SUCCESS" | "FAILURE" | "DENIED";
  errorCode?: string | null;
}): Promise<void> {
  await recordAuditSafe({
    workspaceId: null,
    workspaceName: "ResearchFlow Platform",
    actor: input.actor,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
    ...(input.outcome ? { outcome: input.outcome } : {}),
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    subsystem: "PLATFORM_ADMINISTRATION"
  });
}
