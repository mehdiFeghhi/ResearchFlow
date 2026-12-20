import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  checkAuthAttempt,
  clearAuthFailures,
  clientIp,
  rateLimitedResponse,
  recordAuthFailure
} from "@/lib/auth/rate-limit";
import { bodyErrorResponse, readFormDataBody } from "@/lib/http/request-body";
import { AUTH_FORM_MAX_BYTES } from "@/lib/http/body-limits";
import { BCRYPT_COST, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { recordAuditSafe } from "@/lib/audit";
import { consumePasswordReset, resolvePasswordReset } from "@/lib/password-reset";
import { revokeAllSessions } from "@/lib/session";

const resetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(MIN_PASSWORD_LENGTH)
});

/**
 * Redeems a reset link and sets the new password.
 *
 * The link is claimed before the password is written, so a double submit (or
 * two tabs) cannot spend the same link twice. The user is not signed in
 * afterwards on purpose: proving the new password works at the login screen is
 * the point of having reset it.
 */
async function POSTHandler(request: Request) {
  const body = await readFormDataBody(request, { maxBytes: AUTH_FORM_MAX_BYTES });
  if (!body.ok) return bodyErrorResponse(body);
  const formData = body.value;
  const token = String(formData.get("token") ?? "");
  const attempt = { ip: clientIp(request), account: token || "missing-token" };
  const limit = checkAuthAttempt(attempt);
  if (!limit.allowed) {
    return rateLimitedResponse(limit.retryAfterSeconds);
  }
  const parsed = resetSchema.safeParse({ token, password: formData.get("password") });

  if (!parsed.success) {
    recordAuthFailure(attempt);
    redirect(`/reset-password/${encodeURIComponent(token)}?error=weak`);
  }

  const reset = await resolvePasswordReset(parsed.data.token);
  if (!reset || !(await consumePasswordReset(reset.id))) {
    recordAuthFailure(attempt);
    redirect(`/reset-password/${encodeURIComponent(token)}?error=invalid`);
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, BCRYPT_COST);
  const user = await prisma.user.update({
    where: { id: reset.userId },
    data: { passwordHash },
    select: { id: true, email: true, name: true, emailVerifiedAt: true }
  });
  if (!user.emailVerifiedAt) {
    // Redeeming a reset link proves control of the mailbox.
    await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    await recordAuditSafe({
      workspaceId: null,
      workspaceName: "ResearchFlow Platform",
      actor: { id: user.id, name: user.name },
      action: "EMAIL_VERIFIED",
      targetType: "User",
      targetId: user.id,
      metadata: { via: "password_reset" },
      subsystem: "AUTHENTICATION"
    });
  }
  // A reset is the recovery path for a suspected compromise. Every session
  // issued with the old password must die, not just the browser that reset it.
  await revokeAllSessions(reset.userId, "password-reset");
  clearAuthFailures(attempt);

  redirect("/login?reset=done");
}

export const POST = withApiCorrelation(POSTHandler);
