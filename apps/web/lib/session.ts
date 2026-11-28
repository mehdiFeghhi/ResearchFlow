import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "./env";

const cookieName = "paper_viewer_session";

/**
 * The signed session carries the authenticated user plus a *hint* for the
 * default workspace. It is never an authorization source: every request still
 * resolves membership server-side through getWorkspaceContext().
 */
export type SessionPayload = {
  userId: string;
  defaultWorkspaceId?: string;
};

function sign(value: string): string {
  return createHmac("sha256", getEnv().AUTH_SECRET).update(value).digest("base64url");
}

export function createSessionToken(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readSessionToken(token: string | undefined): SessionPayload | null {
  if (!token) {
    return null;
  }

  const [body, signature] = token.split(".");
  if (!body || !signature) {
    return null;
  }

  const expected = sign(body);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) {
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
    return { userId: payload.userId, ...(defaultWorkspaceId ? { defaultWorkspaceId } : {}) };
  } catch {
    return null;
  }
}

export async function setSession(userId: string, defaultWorkspaceId?: string) {
  const cookieStore = await cookies();
  cookieStore.set(cookieName, createSessionToken({ userId, ...(defaultWorkspaceId ? { defaultWorkspaceId } : {}) }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/"
  });
}

/** Update only the default-workspace hint; the user id and signature are re-signed. */
export async function setSessionDefaultWorkspace(workspaceId: string | null): Promise<boolean> {
  const payload = await getSessionPayload();
  if (!payload) {
    return false;
  }
  await setSession(payload.userId, workspaceId ?? undefined);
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
