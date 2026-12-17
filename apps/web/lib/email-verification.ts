import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@paper-viewer/db";
import type { User } from "@prisma/client";
import { isAppLocale, type AppLocale } from "@/i18n/config";
import { recordAuditSafe } from "@/lib/audit";
import { sendTrackedEmail } from "@/lib/email";
import { renderVerificationEmail } from "@/lib/email-templates";
import { getEnv } from "@/lib/env";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const EMAIL_VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;

export function hashVerificationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type IssuedVerification = {
  token: string;
  expiresAt: Date;
  deliveryStatus: string;
  configured: boolean;
};

function normalizeLocale(value: string | null | undefined): AppLocale {
  return isAppLocale(value ?? undefined) ? (value as AppLocale) : "en";
}

/**
 * Create a one-time verification token and send the localized email. Existing
 * unused tokens stay valid until expiry (single-use is enforced individually),
 * while the newest token timestamp drives resend cooldown.
 */
export async function issueEmailVerification(input: {
  user: { id: string; email: string; name: string | null; preferredLocale: string | null };
  locale?: string;
  enforceCooldown?: boolean;
}): Promise<{ ok: true; issued: IssuedVerification } | { ok: false; reason: "cooldown"; retryAfterSeconds: number }> {
  if (input.enforceCooldown !== false) {
    const latest = await prisma.emailVerificationToken.findFirst({
      where: { userId: input.user.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true }
    });
    if (latest) {
      const elapsed = Date.now() - latest.createdAt.getTime();
      if (elapsed < EMAIL_VERIFICATION_RESEND_COOLDOWN_MS) {
        return {
          ok: false,
          reason: "cooldown",
          retryAfterSeconds: Math.max(1, Math.ceil((EMAIL_VERIFICATION_RESEND_COOLDOWN_MS - elapsed) / 1000))
        };
      }
    }
  }

  const locale = normalizeLocale(input.locale ?? input.user.preferredLocale);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS);
  await prisma.emailVerificationToken.create({
    data: {
      userId: input.user.id,
      tokenHash: hashVerificationToken(token),
      locale,
      expiresAt
    }
  });

  const actionUrl = `${getEnv().APP_URL.replace(/\/+$/, "")}/verify-email?token=${encodeURIComponent(token)}`;
  const template = renderVerificationEmail({ locale, name: input.user.name, actionUrl });
  const delivery = await sendTrackedEmail({
    kind: "VERIFICATION",
    to: input.user.email,
    recipientUserId: input.user.id,
    locale,
    subject: template.subject,
    html: template.html,
    text: template.text
  });

  log.info(LOG_EVENTS.AUTH_EMAIL_VERIFICATION_REQUESTED, {
    message: "Email verification issued",
    userId: input.user.id,
    outcome: delivery.status === "SENT" ? "SUCCESS" : "FAILURE",
    metadata: { locale, deliveryStatus: delivery.status, provider: delivery.provider }
  });

  return {
    ok: true,
    issued: {
      token,
      expiresAt,
      deliveryStatus: delivery.status,
      configured: delivery.status !== "NOT_CONFIGURED"
    }
  };
}

export type VerifyEmailResult =
  | { status: "verified"; user: Pick<User, "id" | "email" | "name" | "preferredLocale" | "preferredTheme">; firstVerification: boolean }
  | { status: "already_verified"; user: Pick<User, "id" | "email" | "name" | "preferredLocale" | "preferredTheme"> }
  | { status: "invalid" };

/**
 * Redeem a one-time token atomically. Clicking an already-used link after the
 * account is verified is idempotent and reports already_verified; an expired,
 * unknown or previously used token for an unverified account is invalid.
 */
export async function verifyEmailToken(rawToken: string): Promise<VerifyEmailResult> {
  if (!rawToken || rawToken.length > 256) return { status: "invalid" };
  const tokenHash = hashVerificationToken(rawToken);
  const token = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash },
    include: { user: { select: { id: true, email: true, name: true, preferredLocale: true, preferredTheme: true, emailVerifiedAt: true } } }
  });
  if (!token) return { status: "invalid" };

  const publicUser = {
    id: token.user.id,
    email: token.user.email,
    name: token.user.name,
    preferredLocale: token.user.preferredLocale,
    preferredTheme: token.user.preferredTheme
  };

  if (token.user.emailVerifiedAt) {
    if (!token.usedAt) {
      await prisma.emailVerificationToken.updateMany({
        where: { id: token.id, usedAt: null },
        data: { usedAt: new Date() }
      });
    }
    return { status: "already_verified", user: publicUser };
  }

  if (token.usedAt || token.expiresAt.getTime() <= Date.now()) {
    return { status: "invalid" };
  }

  const now = new Date();
  const verified = await prisma.$transaction(async (tx) => {
    const claimed = await tx.emailVerificationToken.updateMany({
      where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now }
    });
    if (claimed.count !== 1) return false;
    const updated = await tx.user.updateMany({
      where: { id: token.user.id, emailVerifiedAt: null },
      data: { emailVerifiedAt: now }
    });
    // Treat other outstanding tokens for this user as spent so a forwarded old
    // link cannot be replayed after the first successful verification.
    await tx.emailVerificationToken.updateMany({
      where: { userId: token.user.id, usedAt: null },
      data: { usedAt: now }
    });
    return updated.count === 1;
  });

  if (!verified) {
    const fresh = await prisma.user.findUnique({ where: { id: token.user.id }, select: { emailVerifiedAt: true } });
    return fresh?.emailVerifiedAt ? { status: "already_verified", user: publicUser } : { status: "invalid" };
  }

  await recordAuditSafe({
    workspaceId: null,
    workspaceName: "ResearchFlow Platform",
    actor: { id: token.user.id, name: token.user.name },
    action: "EMAIL_VERIFIED",
    targetType: "User",
    targetId: token.user.id,
    metadata: { locale: token.locale },
    subsystem: "AUTHENTICATION"
  });
  log.info(LOG_EVENTS.AUTH_EMAIL_VERIFIED, {
    message: "Email address verified",
    userId: token.user.id,
    outcome: "SUCCESS"
  });
  return { status: "verified", user: publicUser, firstVerification: true };
}
