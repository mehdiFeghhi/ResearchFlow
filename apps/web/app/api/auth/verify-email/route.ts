import { withApiCorrelation } from "@/lib/logging/http";
import { cookies } from "next/headers";
import { isAppLocale, LOCALE_COOKIE_NAME } from "@/i18n/config";
import {
  isThemePreference,
  THEME_COOKIE_MAX_AGE_SECONDS,
  THEME_COOKIE_NAME
} from "@/lib/theme";
import { verifyEmailToken } from "@/lib/email-verification";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { AUTH_VERIFY_EMAIL_JSON_MAX_BYTES } from "@/lib/http/body-limits";

async function POSTHandler(request: Request) {
  const jsonBody = await readJsonBody(request, { maxBytes: AUTH_VERIFY_EMAIL_JSON_MAX_BYTES });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as { token?: unknown } | null;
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

export const POST = withApiCorrelation(POSTHandler);
