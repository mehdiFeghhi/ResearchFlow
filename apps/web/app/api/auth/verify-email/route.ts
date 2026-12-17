import { cookies } from "next/headers";
import { isAppLocale, LOCALE_COOKIE_NAME } from "@/i18n/config";
import {
  isThemePreference,
  THEME_COOKIE_MAX_AGE_SECONDS,
  THEME_COOKIE_NAME
} from "@/lib/theme";
import { verifyEmailToken } from "@/lib/email-verification";

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 8 * 1024) {
    return Response.json({ error: "Request body too large" }, { status: 413 });
  }
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  const result = await verifyEmailToken(token);
  if (result.status === "invalid") {
    return Response.json({ status: "invalid" }, { status: 400, headers: { "cache-control": "no-store" } });
  }
  if (isAppLocale(result.user.preferredLocale ?? undefined)) {
    const store = await cookies();
    store.set(LOCALE_COOKIE_NAME, result.user.preferredLocale!, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
      httpOnly: false
    });
  }
  if (isThemePreference(result.user.preferredTheme) && result.user.preferredTheme !== "system") {
    const store = await cookies();
    store.set(THEME_COOKIE_NAME, result.user.preferredTheme, {
      path: "/",
      maxAge: THEME_COOKIE_MAX_AGE_SECONDS,
      sameSite: "lax",
      httpOnly: false
    });
  }
  return Response.json(
    { status: result.status, email: result.user.email },
    { status: 200, headers: { "cache-control": "no-store" } }
  );
}
