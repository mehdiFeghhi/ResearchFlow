import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { z } from "zod";
import { locales, LOCALE_COOKIE_NAME, type AppLocale } from "@/i18n/config";
import { accountFlowLimiter } from "@/lib/abuse-rate-limit";
import { clientIp } from "@/lib/auth/rate-limit";
import { recordAuditSafe } from "@/lib/audit";
import { issueEmailVerification } from "@/lib/email-verification";
import { BCRYPT_COST, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { setSession } from "@/lib/session";
import { isThemePreference, THEME_COOKIE_NAME } from "@/lib/theme";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { AUTH_SIGNUP_JSON_MAX_BYTES } from "@/lib/http/body-limits";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

const signupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(320),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
  locale: z.enum(locales).optional()
});

const GENERIC_ACCEPTED = { status: "accepted", verificationRequired: true } as const;

function readIp(request: Request): string {
  return clientIp(request);
}

/**
 * Open registration. The response is deliberately identical for a new address
 * and an existing one: signup must not become an account-enumeration oracle.
 * New accounts receive a one-time verification email; existing accounts are
 * never modified or signed in here.
 */
async function POSTHandler(request: Request) {
  const ip = readIp(request);
  const limit = accountFlowLimiter.consume("signup:ip", ip, 10, 15 * 60 * 1000);
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many registration attempts. Try again later." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds), "cache-control": "no-store" } }
    );
  }

  const jsonBody = await readJsonBody(request, { maxBytes: AUTH_SIGNUP_JSON_MAX_BYTES });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const raw = jsonBody.value;
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Invalid registration details", details: parsed.error.issues.map((issue) => ({ path: issue.path, message: issue.message })) }, { status: 400 });
  }
  const input = parsed.data;
  const email = input.email.toLowerCase();
  const locale: AppLocale = input.locale ?? "en";
  log.info(LOG_EVENTS.AUTH_SIGNUP_SUBMITTED, {
    message: "Registration submitted",
    outcome: "SUCCESS",
    metadata: { locale }
  });

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    // Do not issue a session or reveal that the address exists. A fresh
    // verification request for that owner can be made from the resend flow.
    return Response.json(GENERIC_ACCEPTED, { status: 202, headers: { "cache-control": "no-store" } });
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
  const localTheme = (await cookies()).get(THEME_COOKIE_NAME)?.value;
  const preferredTheme = isThemePreference(localTheme) && localTheme !== "system" ? localTheme : null;
  let created: { id: string; email: string; name: string | null; preferredLocale: string | null; preferredTheme: string | null };
  try {
    created = await prisma.user.create({
      data: {
        email,
        name: input.name,
        passwordHash,
        emailVerifiedAt: null,
        preferredLocale: locale,
        preferredTheme
      },
      select: { id: true, email: true, name: true, preferredLocale: true, preferredTheme: true }
    });
  } catch (error) {
    // A concurrent signup for the same address lands on the generic response.
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return Response.json(GENERIC_ACCEPTED, { status: 202, headers: { "cache-control": "no-store" } });
    }
    throw error;
  }

  await recordAuditSafe({
    workspaceId: null,
    workspaceName: "ResearchFlow Platform",
    actor: { id: created.id, name: created.name },
    action: "USER_REGISTERED",
    targetType: "User",
    targetId: created.id,
    metadata: { locale },
    subsystem: "AUTHENTICATION"
  });

  const issued = await issueEmailVerification({ user: created, locale, enforceCooldown: false }).catch((error) => {
    log.error(LOG_EVENTS.AUTH_EMAIL_VERIFICATION_FAILED, {
      message: "Verification email could not be issued during signup",
      error,
      userId: created.id
    });
    return null;
  });
  if (issued?.ok) {
    await recordAuditSafe({
      workspaceId: null,
      workspaceName: "ResearchFlow Platform",
      actor: { id: created.id, name: created.name },
      action: "EMAIL_VERIFICATION_REQUESTED",
      targetType: "User",
      targetId: created.id,
      metadata: { locale },
      subsystem: "AUTHENTICATION"
    });
  }

  // The unverified session only reaches the verification screen; workspace
  // context resolves EMAIL_UNVERIFIED until the link is redeemed.
  await setSession(created.id);
  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE_NAME, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: false
  });
  log.info(LOG_EVENTS.AUTH_SIGNUP_COMPLETED, {
    message: "Unverified account created",
    userId: created.id,
    outcome: "SUCCESS",
    metadata: { locale, verificationIssued: Boolean(issued?.ok) }
  });
  return Response.json(GENERIC_ACCEPTED, { status: 202, headers: { "cache-control": "no-store" } });
}

export const POST = withApiCorrelation(POSTHandler);
