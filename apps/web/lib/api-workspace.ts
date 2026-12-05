import {
  requireWorkspaceContext,
  requireWritableWorkspaceContext,
  WorkspaceContextError,
  type WorkspaceContextSuccess
} from "./workspace-context";
import { createLogger } from "./logging/logger";
import { LOG_EVENTS } from "./logging/types";

const log = createLogger({ category: "AUTHORIZATION_SECURITY", subsystem: "AUTHORIZATION" });

/** Shared route-handler helper: resolve the authoritative workspace or an error response. */
export async function resolveApiWorkspace(
  workspaceId: string,
  options: { writable?: boolean } = {}
): Promise<{ context: WorkspaceContextSuccess; error: null } | { context: null; error: Response }> {
  try {
    const context = options.writable
      ? await requireWritableWorkspaceContext({ routeWorkspaceId: workspaceId })
      : await requireWorkspaceContext({ routeWorkspaceId: workspaceId });
    return { context, error: null };
  } catch (error) {
    if (error instanceof WorkspaceContextError) {
      log.warn(LOG_EVENTS.AUTHZ_ACCESS_DENIED, {
        message: "Workspace access denied",
        workspaceId,
        outcome: "DENIED",
        metadata: {
          reason: error.reason,
          status: error.status,
          writableRequired: Boolean(options.writable)
        }
      });
      return { context: null, error: Response.json({ error: error.message }, { status: error.status }) };
    }
    log.error(LOG_EVENTS.AUTHZ_ACCESS_DENIED, {
      message: "Workspace resolution failed unexpectedly",
      workspaceId,
      outcome: "FAILURE",
      error
    });
    throw error;
  }
}
