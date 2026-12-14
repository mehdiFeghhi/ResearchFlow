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
import { formBodyTooLarge } from "@/lib/http/request-body";
import { BCRYPT_COST, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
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
export async function POST(request: Request) {
  if (formBodyTooLarge(request, 16 * 1024)) {
    return Response.json({ error: "Request body too large" }, { status: 413 });
  }
  const formData = await request.formData();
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

  await prisma.user.update({
    where: { id: reset.userId },
    data: { passwordHash: await bcrypt.hash(parsed.data.password, BCRYPT_COST) }
  });
  // A reset is the recovery path for a suspected compromise. Every session
  // issued with the old password must die, not just the browser that reset it.
  await revokeAllSessions(reset.userId, "password-reset");
  clearAuthFailures(attempt);

  redirect("/login?reset=done");
}
