import { cookies } from "next/headers";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { prisma } from "@paper-viewer/db";
import { getEnv } from "./env";
import { createLogger } from "./logging/logger";
import { LOG_EVENTS } from "./logging/types";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

const cookieName = "paper_viewer_session";
/** 30 days. The database row is authoritative; the token repeats the expiry. */
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const LAST_SEEN_REFRESH_MS = 60_000;

/**
 * M12 — canonical server-side session.
 *
 * The signed cookie is only a bearer for a random `sessionId`; it is never an
 * authorization source and never carries a role or workspace grant. Every
 * request resolves the row and the user, so logout, password change, account
 * disablement and an operator "revoke all" take effect immediately and survive
 * an application restart.
 */
export type SessionPayload = {
  userId: string;
  /** Random canonical row id. Absent only on legacy/untrusted tokens. */
  sessionId?: string;
  defaultWorkspaceId?: string;
  /** Unix seconds. Present on every session created after M11. */
  exp?: number;
};

function sign(value: string): string {
  return createHmac("sha256", getEnv().AUTH_SECRET).update(value).digest("base64url");
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Build a signed envelope. A token without a canonical session id is not
 * accepted by `readSessionToken`; there is no legacy cookie path after M12.
 */
export function createSessionToken(payload: SessionPayload): string {
  if (!payload.sessionId) {
    throw new Error("createSessionToken requires a canonical sessionId");
  }
  const withExpiry: SessionPayload = {
    ...payload,
    exp: payload.exp ?? Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  };
  const body = Buffer.from(JSON.stringify(withExpiry), "utf8").toString("base64url");
  return `${body}.${sign(body)}`;
}

/** Verify the envelope and expiry. Database revocation is checked by the caller. */
export function readSessionToken(token: string | undefined): SessionPayload | null {
  if (!token) {
    return null;
  }

  const [body, signature] = token.split(".");
  if (!body || !signature) {
    log.warn(LOG_EVENTS.AUTH_TOKEN_INVALID, {
      message: "Session token rejected: malformed envelope",
      outcome: "DENIED",
      metadata: { reason: "malformed" }
    });
    return null;
  }

  const expected = sign(body);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) {
    log.warn(LOG_EVENTS.AUTH_TOKEN_INVALID, {
      message: "Session token rejected: signature mismatch",
      outcome: "DENIED",
      metadata: { reason: "signature" }
    });
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    const payload = parsed as Record<string, unknown>;
    if (typeof payload.userId !== "string" || payload.userId.length === 0) {
      return null;
    }
    if (typeof payload.sessionId !== "string" || payload.sessionId.length === 0) {
      log.warn(LOG_EVENTS.AUTH_TOKEN_INVALID, {
        message: "Session token rejected: no canonical session",
        outcome: "DENIED",
        metadata: { reason: "legacy-session" }
      });
      return null;
    }
    // A non-string default is ignored rather than trusted.
    const defaultWorkspaceId =
      typeof payload.defaultWorkspaceId === "string" && payload.defaultWorkspaceId.length > 0
        ? payload.defaultWorkspaceId
        : undefined;
    let exp: number | undefined;
    if (payload.exp !== undefined) {
      if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
        log.warn(LOG_EVENTS.AUTH_TOKEN_INVALID, {
          message: "Session token rejected: invalid expiry",
          outcome: "DENIED",
          metadata: { reason: "expiry" }
        });
        return null;
      }
      if (payload.exp <= Date.now() / 1000) {
        log.warn(LOG_EVENTS.AUTH_TOKEN_INVALID, {
          message: "Session token rejected: expired",
          outcome: "DENIED",
          metadata: { reason: "expired" }
        });
        return null;
      }
      exp = payload.exp;
    } else {
      // Legacy tokens without exp are rejected: the canonical row is the only
      // expiry authority, and such tokens predate that row.
      return null;
    }
    return {
      userId: payload.userId,
      sessionId: payload.sessionId,
      ...(defaultWorkspaceId ? { defaultWorkspaceId } : {}),
      exp
    };
  } catch {
    log.warn(LOG_EVENTS.AUTH_TOKEN_INVALID, {
      message: "Session token rejected: unreadable payload",
      outcome: "DENIED",
      metadata: { reason: "payload" }
    });
    return null;
  }
}

function secureCookie(): boolean {
  return process.env.SESSION_COOKIE_SECURE !== undefined
    ? process.env.SESSION_COOKIE_SECURE === "true"
    : process.env.NODE_ENV === "production";
}

/**
 * Create the canonical row first, then sign the cookie that points at it. The
 * two-step write is intentional: the row id is generated by the database layer
 * and the token hash must match the exact cookie bytes.
 */
export async function setSession(
  userId: string,
  defaultWorkspaceId?: string,
  expiresAtSeconds?: number
): Promise<{ sessionId: string }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { disabledAt: true }
  });
  if (!user || user.disabledAt) {
    throw new Error("Cannot create a session for a missing or disabled account");
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const exp = expiresAtSeconds ?? nowSeconds + SESSION_TTL_SECONDS;
  const created = await prisma.session.create({
    data: {
      userId,
      ...(defaultWorkspaceId ? { defaultWorkspaceId } : {}),
      tokenHash: `pending-${randomUUID()}`,
      expiresAt: new Date(exp * 1000)
    },
    select: { id: true }
  });

  const token = createSessionToken({
    userId,
    sessionId: created.id,
    ...(defaultWorkspaceId ? { defaultWorkspaceId } : {}),
    exp
  });
  await prisma.session.update({
    where: { id: created.id },
    data: { tokenHash: hashToken(token) }
  });

  const cookieStore = await cookies();
  cookieStore.set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    // Secure by default in production. A direct-HTTP local preview can opt
    // out explicitly; a deployment behind a TLS-terminating proxy must keep
    // the default so the browser never sends the session over cleartext.
    secure: secureCookie(),
    path: "/",
    maxAge: Math.max(0, exp - nowSeconds)
  });
  return { sessionId: created.id };
}

/** Update only the default-workspace navigation hint on the canonical row. */
export async function setSessionDefaultWorkspace(workspaceId: string | null): Promise<boolean> {
  const payload = await getSessionPayload();
  if (!payload?.sessionId) {
    return false;
  }
  const updated = await prisma.session.updateMany({
    where: { id: payload.sessionId, userId: payload.userId, revokedAt: null },
    data: { defaultWorkspaceId: workspaceId }
  });
  return updated.count === 1;
}

export async function clearSession() {
  const cookieStore = await cookies();
  cookieStore.delete(cookieName);
}

/** Current cookie value, for revocation. */
async function currentToken(): Promise<string | undefined> {
  const cookieStore = await cookies();
  return cookieStore.get(cookieName)?.value;
}

/** Revoke exactly the session behind this request (explicit logout). */
export async function revokeCurrentSession(reason = "logout"): Promise<string | null> {
  const payload = readSessionToken(await currentToken());
  if (!payload?.sessionId) {
    return null;
  }
  await prisma.session.updateMany({
    where: { id: payload.sessionId, userId: payload.userId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason }
  });
  return payload.sessionId;
}

/** Revoke every other session, keeping the one performing the change. */
export async function revokeOtherSessions(
  userId: string,
  currentSessionId: string | null,
  reason: string
): Promise<number> {
  const result = await prisma.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(currentSessionId ? { id: { not: currentSessionId } } : {})
    },
    data: { revokedAt: new Date(), revokedReason: reason }
  });
  return result.count;
}

/** Revoke every session for a user (password reset, account disablement). */
export async function revokeAllSessions(userId: string, reason: string): Promise<number> {
  const result = await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason }
  });
  return result.count;
}

/**
 * Resolve and validate the canonical session. Returns null for a missing,
 * revoked, expired or disabled session; the caller must not infer identity from
 * the cookie alone.
 */
export async function getSessionPayload(): Promise<SessionPayload | null> {
  const payload = readSessionToken(await currentToken());
  if (!payload?.sessionId) {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { id: payload.sessionId },
    select: {
      id: true,
      userId: true,
      defaultWorkspaceId: true,
      tokenHash: true,
      expiresAt: true,
      revokedAt: true,
      user: { select: { disabledAt: true } }
    }
  });

  const now = new Date();
  if (
    !session ||
    session.userId !== payload.userId ||
    session.revokedAt !== null ||
    session.expiresAt.getTime() <= now.getTime() ||
    session.user.disabledAt !== null
  ) {
    return null;
  }

  // Defense in depth: the row must match the exact cookie that was issued.
  const token = await currentToken();
  if (!token || hashToken(token) !== session.tokenHash) {
    return null;
  }

  // Refreshing this on every request would add a write to every page load;
  // once a minute is enough for an operator-facing "last active" signal.
  if (now.getTime() - session.expiresAt.getTime() < 0) {
    await prisma.session
      .updateMany({
        where: {
          id: session.id,
          lastSeenAt: { lt: new Date(now.getTime() - LAST_SEEN_REFRESH_MS) }
        },
        data: { lastSeenAt: now }
      })
      .catch(() => undefined);
  }

  return {
    userId: session.userId,
    sessionId: session.id,
    ...(session.defaultWorkspaceId ? { defaultWorkspaceId: session.defaultWorkspaceId } : {}),
    exp: Math.floor(session.expiresAt.getTime() / 1000)
  };
}
