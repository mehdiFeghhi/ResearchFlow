import { getEnv } from "@/lib/env";

/**
 * Explicit same-origin validation for Admin state-changing requests.
 *
 * Session cookies are SameSite=Lax, which blocks cross-site cookie-bearing
 * POST/PATCH/DELETE requests in modern browsers. This adds explicit Origin /
 * Sec-Fetch-Site verification as defense in depth when browsers provide those
 * headers, while still allowing non-browser API clients (no Origin header) to
 * use SameSite-protected cookie auth.
 */
export function rejectCrossOriginRequest(request: Request): Response | null {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    return Response.json(
      { error: "Cross-origin request rejected" },
      { status: 403, headers: { "cache-control": "no-store" } }
    );
  }
  const origin = request.headers.get("origin");
  if (!origin) return null;

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return Response.json(
      { error: "Cross-origin request rejected" },
      { status: 403, headers: { "cache-control": "no-store" } }
    );
  }
  const allowed = new Set<string>();
  try {
    allowed.add(new URL(request.url).origin);
  } catch {
    // ignore malformed request URL
  }
  try {
    allowed.add(new URL(getEnv().APP_URL).origin);
  } catch {
    // APP_URL validation is handled elsewhere
  }
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) {
    const proto = request.headers.get("x-forwarded-proto") ?? "https";
    allowed.add(`${proto}://${host}`);
    allowed.add(`http://${host}`);
  }
  if (!allowed.has(originUrl.origin)) {
    return Response.json(
      { error: "Cross-origin request rejected" },
      { status: 403, headers: { "cache-control": "no-store" } }
    );
  }
  return null;
}
