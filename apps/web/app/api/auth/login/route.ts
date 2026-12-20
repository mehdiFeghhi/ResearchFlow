import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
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
import { bindLogContext } from "@/lib/logging/context";
import { withRequestLogging } from "@/lib/logging/http";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { isAppLocale, LOCALE_COOKIE_NAME } from "@/i18n/config";
import {
  isThemePreference,
  THEME_COOKIE_MAX_AGE_SECONDS,
  THEME_COOKIE_NAME
} from "@/lib/theme";
import { setSession } from "@/lib/session";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

/**
 * A valid cost-12 bcrypt hash of a value nobody knows. Comparing against it
 * for an unknown address keeps the response time of "no such user" close to
 * "wrong password"; without it the missing-user path returns almost
 * immediately and becomes a timing oracle for account existence. The hash is
 * not a credential and is safe to commit.
 */
const UNKNOWN_USER_PASSWORD_HASH =
  "$2a$12$R2AUkfOx7V44njgGVzNCVeNgU/7eGYm/kqtIOrDTNDblsn199IQ7S";

async function loginHandler(request: Request) {
  const body = await readFormDataBody(request, { maxBytes: AUTH_FORM_MAX_BYTES });
  if (!body.ok) return bodyErrorResponse(body);
  const formData = body.value;
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password")
  });

  // A malformed payload gets its own shared bucket so it cannot be used to
  // spray arbitrary account keys. The response is still the generic login
  // failure, never a validation detail.
  const attempt = {
    ip: clientIp(request),
    account: parsed.success ? parsed.data.email.toLowerCase() : "invalid-payload"
  };

  const limit = checkAuthAttempt(attempt);
  if (!limit.allowed) {
    log.warn(LOG_EVENTS.AUTH_LOGIN_FAILED, {
      message: "Login rejected: authentication rate limit exceeded",
      outcome: "DENIED",
      metadata: { reason: "rate-limited", retryAfterSeconds: limit.retryAfterSeconds }
    });
    return rateLimitedResponse(limit.retryAfterSeconds);
  }

  const user = parsed.success
    ? await prisma.user.findUnique({
        where: { email: parsed.data.email.toLowerCase() }
      })
    : null;

  // Always perform one bcrypt comparison, whether or not the account exists.
  const passwordMatches = parsed.success
    ? await bcrypt.compare(
        parsed.data.password,
        user?.passwordHash ?? UNKNOWN_USER_PASSWORD_HASH
      )
    : false;

  if (!parsed.success || !user || user.disabledAt || !passwordMatches) {
    recordAuthFailure(attempt);
    log.warn(LOG_EVENTS.AUTH_LOGIN_FAILED, {
      message: "Login rejected: invalid credentials",
      outcome: "DENIED",
      metadata: { reason: parsed.success ? "invalid-credentials" : "validation" }
    });
    return redirect("/login?error=invalid");
  }

  clearAuthFailures(attempt);
  bindLogContext({ userId: user.id, operation: "login" });
  log.info(LOG_EVENTS.AUTH_LOGIN_SUCCEEDED, {
    message: "Login succeeded",
    userId: user.id,
    outcome: "SUCCESS"
  });
  await setSession(user.id);
  if (isAppLocale(user.preferredLocale ?? undefined)) {
    const store = await cookies();
    store.set(LOCALE_COOKIE_NAME, user.preferredLocale!, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
      httpOnly: false
    });
  }
  if (isThemePreference(user.preferredTheme) && user.preferredTheme !== "system") {
    const store = await cookies();
    store.set(THEME_COOKIE_NAME, user.preferredTheme, {
      path: "/",
      maxAge: THEME_COOKIE_MAX_AGE_SECONDS,
      sameSite: "lax",
      httpOnly: false
    });
  }
  log.info(LOG_EVENTS.AUTH_SESSION_CREATED, {
    message: "Signed session created",
    userId: user.id,
    outcome: "SUCCESS"
  });
  return redirect("/");
}

export const POST = withRequestLogging(loginHandler, {
  route: "/api/auth/login",
  operation: "login"
});
