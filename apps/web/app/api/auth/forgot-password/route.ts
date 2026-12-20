import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  checkAuthAttempt,
  clientIp,
  recordAuthFailure
} from "@/lib/auth/rate-limit";
import { bodyErrorResponse, readFormDataBody } from "@/lib/http/request-body";
import { AUTH_FORM_MAX_BYTES } from "@/lib/http/body-limits";
import { isEmailConfigured, sendTrackedEmail } from "@/lib/email";
import { renderPasswordResetEmail } from "@/lib/email-templates";
import { getEnv } from "@/lib/env";
import { createPasswordReset } from "@/lib/password-reset";

const requestSchema = z.object({ email: z.string().email() });

/**
 * Requests a password reset link.
 *
 * The response never varies with whether the address has an account: a form
 * that says "no such user" is an account enumeration oracle, and this one is
 * reachable without logging in. Both paths land on the same "check your inbox"
 * page.
 */
async function POSTHandler(request: Request) {
  const env = getEnv();
  const body = await readFormDataBody(request, { maxBytes: AUTH_FORM_MAX_BYTES });
  if (!body.ok) return bodyErrorResponse(body);
  const formData = body.value;
  const parsed = requestSchema.safeParse({ email: formData.get("email") });

  // Count every reset request, not only failures: this endpoint sends mail and
  // can be abused to flood a victim's inbox or burn the provider quota. The
  // response never reveals whether the limit was hit, because that would make
  // the account-enumeration protection pointless.
  const attempt = {
    ip: clientIp(request),
    account: parsed.success ? parsed.data.email.toLowerCase() : "invalid-payload"
  };
  const limit = checkAuthAttempt(attempt);
  if (!limit.allowed) {
    redirect("/forgot-password?state=sent");
  }
  recordAuthFailure(attempt);

  // A self-hosted deployment with no mail provider cannot deliver the link, and
  // showing it on screen instead would let anyone reset anyone's password. Say
  // so plainly rather than pretending an email is on its way.
  if (!isEmailConfigured()) {
    redirect("/forgot-password?state=unavailable");
  }

  if (parsed.success) {
    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email.toLowerCase() },
      select: { id: true, email: true, preferredLocale: true }
    });

    if (user) {
      const token = await createPasswordReset(user.id);
      const resetUrl = `${env.APP_URL.replace(/\/+$/, "")}/reset-password/${token}`;
      const locale = user.preferredLocale ?? "en";
      const template = renderPasswordResetEmail({ locale, actionUrl: resetUrl });
      // Whether this worked is deliberately dropped rather than acted on: the
      // page below must read the same to someone probing addresses as it does
      // to their owner. The delivery row records the honest outcome and no
      // token or body is copied into it.
      await sendTrackedEmail({
        kind: "PASSWORD_RESET",
        to: user.email,
        recipientUserId: user.id,
        locale,
        subject: template.subject,
        html: template.html,
        text: template.text
      });
    }
  }

  redirect("/forgot-password?state=sent");
}

export const POST = withApiCorrelation(POSTHandler);
