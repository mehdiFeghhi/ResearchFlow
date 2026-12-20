import { redirect } from "next/navigation";
import { createLogger } from "@/lib/logging/logger";
import { withRequestLogging } from "@/lib/logging/http";
import { LOG_EVENTS } from "@/lib/logging/types";
import { rejectCrossOriginRequest } from "@/lib/admin/csrf";
import { clearSession, getSessionPayload, revokeCurrentSession } from "@/lib/session";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

async function logoutHandler(request: Request) {
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;
  const payload = await getSessionPayload();
  // Invalidate the canonical row before clearing the browser cookie. A copied
  // cookie is then useless even though its signature is still valid.
  await revokeCurrentSession("logout");
  await clearSession();
  log.info(LOG_EVENTS.AUTH_LOGOUT, {
    message: "Logout completed",
    ...(payload?.userId ? { userId: payload.userId } : {}),
    outcome: "SUCCESS"
  });
  return redirect("/login");
}

export const POST = withRequestLogging(logoutHandler, {
  route: "/api/auth/logout",
  operation: "logout"
});
