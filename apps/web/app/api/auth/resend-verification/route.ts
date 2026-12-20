import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { accountFlowLimiter } from "@/lib/abuse-rate-limit";
import { clientIp } from "@/lib/auth/rate-limit";
import { recordAuditSafe } from "@/lib/audit";
import { issueEmailVerification } from "@/lib/email-verification";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { getSessionPayload } from "@/lib/session";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

/**
 * Resend the verification link for the signed-in unverified account. Requires
 * a session (the account was just created or signed in), applies a per-IP
 * limiter and a database-backed 60-second cooldown, and returns the same
 * answer regardless of delivery provider outcome.
 */
async function POSTHandler(request: Request) {
  const session = await getSessionPayload();
  if (!session?.userId) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }
  const limit = accountFlowLimiter.consume("verify:resend:ip", clientIp(request), 5, 15 * 60 * 1000);
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many verification requests. Try again later." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds), "cache-control": "no-store" } }
    );
  }
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, name: true, preferredLocale: true, emailVerifiedAt: true }
  });
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }
  if (user.emailVerifiedAt) {
    return Response.json({ status: "already_verified" }, { headers: { "cache-control": "no-store" } });
  }
  const issued = await issueEmailVerification({ user, enforceCooldown: true });
  if (!issued.ok) {
    log.warn(LOG_EVENTS.AUTH_EMAIL_VERIFICATION_RESEND_BLOCKED, {
      message: "Verification resend blocked by cooldown",
      userId: user.id,
      metadata: { retryAfterSeconds: issued.retryAfterSeconds }
    });
    return Response.json(
      { status: "cooldown", retryAfterSeconds: issued.retryAfterSeconds },
      { status: 429, headers: { "retry-after": String(issued.retryAfterSeconds), "cache-control": "no-store" } }
    );
  }
  await recordAuditSafe({
    workspaceId: null,
    workspaceName: "ResearchFlow Platform",
    actor: { id: user.id, name: user.name },
    action: "EMAIL_VERIFICATION_REQUESTED",
    targetType: "User",
    targetId: user.id,
    metadata: { locale: issued.issued.expiresAt ? user.preferredLocale ?? "en" : "en", resend: true },
    subsystem: "AUTHENTICATION"
  });
  return Response.json({ status: "accepted" }, { status: 200, headers: { "cache-control": "no-store" } });
}

export const POST = withApiCorrelation(POSTHandler);
