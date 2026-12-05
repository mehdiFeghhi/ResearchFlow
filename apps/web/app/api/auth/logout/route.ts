import { redirect } from "next/navigation";
import { createLogger } from "@/lib/logging/logger";
import { withRequestLogging } from "@/lib/logging/http";
import { LOG_EVENTS } from "@/lib/logging/types";
import { clearSession, getSessionPayload } from "@/lib/session";

const log = createLogger({ category: "AUTHENTICATION", subsystem: "AUTH" });

async function logoutHandler() {
  const payload = await getSessionPayload();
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
