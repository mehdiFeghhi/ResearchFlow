import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "./env";
import { createLogger } from "./logging/logger";
import { LOG_EVENTS } from "./logging/types";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

const cookieName = "paper_viewer_session";
/** 30 days. Cookies without an `exp` claim are legacy sessions and still verify. */
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

/**
 * The signed session carries the authenticated user plus a *hint* for the
 * default workspace. It is never an authorization source: every request still
 * resolves membership server-side through getWorkspaceContext().
 */
export type SessionPayload = {
  userId: string;
  defaultWorkspaceId?: string;
  /** Unix seconds. Present on every session created after M11. */
  exp?: number;
};

function sign(value: string): string {
  return createHmac("sha256", getEnv().AUTH_SECRET).update(value).digest("base64url");
}

export function createSessionToken(payload: SessionPayload): string {
  const withExpiry: SessionPayload = {
    ...payload,
    exp: payload.exp ?? Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  };
  const body = Buffer.from(JSON.stringify(withExpiry), "utf8").toString("base64url");
  return `${body}.${sign(body)}`;
}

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
    }
    return {
      userId: payload.userId,
      ...(defaultWorkspaceId ? { defaultWorkspaceId } : {}),
      ...(exp !== undefined ? { exp } : {})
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

export async function setSession(
  userId: string,
  defaultWorkspaceId?: string,
  expiresAtSeconds?: number
) {
  const cookieStore = await cookies();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const exp = expiresAtSeconds ?? nowSeconds + SESSION_TTL_SECONDS;
  cookieStore.set(
    cookieName,
    createSessionToken({
      userId,
      ...(defaultWorkspaceId ? { defaultWorkspaceId } : {}),
      exp
    }),
    {
      httpOnly: true,
      sameSite: "lax",
      // Secure by default in production. A direct-HTTP local preview can opt
      // out explicitly; a deployment behind a TLS-terminating proxy must keep
      // the default so the browser never sends the session over cleartext.
      secure:
        process.env.SESSION_COOKIE_SECURE !== undefined
          ? process.env.SESSION_COOKIE_SECURE === "true"
          : process.env.NODE_ENV === "production",
      path: "/",
      maxAge: Math.max(0, exp - nowSeconds)
    }
  );
}

/** Update only the default-workspace hint; the user id and signature are re-signed. */
export async function setSessionDefaultWorkspace(workspaceId: string | null): Promise<boolean> {
  const payload = await getSessionPayload();
  if (!payload) {
    return false;
  }
  await setSession(payload.userId, workspaceId ?? undefined, payload.exp);
  return true;
}

export async function clearSession() {
  const cookieStore = await cookies();
  cookieStore.delete(cookieName);
}

export async function getSessionPayload(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  return readSessionToken(cookieStore.get(cookieName)?.value);
}
