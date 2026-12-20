import { withApiCorrelation } from "@/lib/logging/http";
import { cookies } from "next/headers";
import { z } from "zod";
import { isAppLocale, LOCALE_COOKIE_NAME } from "@/i18n/config";
import {
  isThemePreference,
  THEME_COOKIE_MAX_AGE_SECONDS,
  THEME_COOKIE_NAME
} from "@/lib/theme";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { getProfileOverview, updateProfile } from "@/lib/profile";
import { getSessionPayload } from "@/lib/session";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { PROFILE_JSON_MAX_BYTES } from "@/lib/http/body-limits";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

const patchSchema = z
  .object({
    name: z.string().max(80).optional(),
    bio: z.string().max(500).optional(),
    avatarUrl: z.string().max(500).nullable().optional(),
    preferredLocale: z.string().nullable().optional(),
    preferredTheme: z.string().nullable().optional(),
    timezone: z.string().max(64).optional(),
    weekStartsOn: z.union([z.number().int(), z.literal("0"), z.literal("1")]).optional()
  })
  .strict();

async function GETHandler() {
  const session = await getSessionPayload();
  if (!session?.userId) return Response.json({ error: "Authentication required" }, { status: 401 });
  const profile = await getProfileOverview(session.userId);
  if (!profile) return Response.json({ error: "Profile not found" }, { status: 404 });
  return Response.json({ profile }, { headers: { "cache-control": "no-store" } });
}

async function PATCHHandler(request: Request) {
  const session = await getSessionPayload();
  if (!session?.userId) return Response.json({ error: "Authentication required" }, { status: 401 });
  const jsonBody = await readJsonBody(request, { maxBytes: PROFILE_JSON_MAX_BYTES });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = patchSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }
  const result = await updateProfile(session.userId, parsed.data);
  if (!result.ok) {
    return Response.json({ error: result.error, ...(result.code ? { code: result.code } : {}) }, { status: result.status });
  }
  if (isAppLocale(result.profile.user.preferredLocale ?? undefined)) {
    const store = await cookies();
    store.set(LOCALE_COOKIE_NAME, result.profile.user.preferredLocale!, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
      httpOnly: false
    });
  }
  if (parsed.data.preferredTheme !== undefined) {
    const store = await cookies();
    const preferredTheme = result.profile.user.preferredTheme;
    if (isThemePreference(preferredTheme) && preferredTheme !== "system") {
      store.set(THEME_COOKIE_NAME, preferredTheme, {
        path: "/",
        maxAge: THEME_COOKIE_MAX_AGE_SECONDS,
        sameSite: "lax",
        httpOnly: false
      });
    } else {
      store.set(THEME_COOKIE_NAME, "system", {
        path: "/",
        maxAge: THEME_COOKIE_MAX_AGE_SECONDS,
        sameSite: "lax",
        httpOnly: false
      });
    }
  }
  log.info(LOG_EVENTS.ACCOUNT_PROFILE_UPDATED, {
    message: "Account profile updated",
    userId: session.userId,
    outcome: "SUCCESS",
    metadata: { fields: Object.keys(parsed.data) }
  });
  return Response.json({ profile: result.profile }, { headers: { "cache-control": "no-store" } });
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
