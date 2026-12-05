import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { conferenceSourceUrl, parseGithubRepo, syncConferencesFromSource } from "@/lib/conference-sync";
import { requireCurrentUser } from "@/lib/auth";
import { withRequestLogging } from "@/lib/logging/http";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

const log = createLogger({ category: "EXTERNAL_INTEGRATIONS", subsystem: "INTEGRATIONS" });

// Importing a full multi-year catalog can exceed the default function limit.
export const maxDuration = 120;

/** Admin/owner action: pull the conference catalog from the configured repo. */
async function conferenceSyncHandler() {
  let user;
  try {
    user = await requireCurrentUser();
  } catch {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  if (!canManageWorkspaceSettings(user.role)) {
    log.warn(LOG_EVENTS.AUTHZ_ACCESS_DENIED, {
      message: "Conference sync denied: caller is not an owner or admin",
      userId: user.id,
      workspaceId: user.workspaceId,
      outcome: "DENIED",
      metadata: { role: user.role }
    });
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  // The default source is built in, so the only configuration failure left is
  // an override that is not a github.com repo URL.
  if (!parseGithubRepo(conferenceSourceUrl())) {
    return Response.json({ error: "source_not_configured" }, { status: 400 });
  }

  try {
    const result = await syncConferencesFromSource();
    return Response.json({ ok: true, ...result });
  } catch (error) {
    log.error(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
      message: "Conference catalog sync failed",
      userId: user.id,
      workspaceId: user.workspaceId,
      error,
      metadata: { integration: "conference-source" }
    });
    // The route is admin-gated, so surfacing the concrete failure is safe and
    // beats a blind "try again" when e.g. an upstream host is unreachable.
    const detail = error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);
    return Response.json({ error: "sync_failed", detail }, { status: 502 });
  }
}

export const POST = withRequestLogging(conferenceSyncHandler, {
  route: "/api/conferences/sync",
  operation: "conferenceSync"
});
