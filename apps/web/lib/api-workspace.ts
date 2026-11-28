import {
  requireWorkspaceContext,
  requireWritableWorkspaceContext,
  WorkspaceContextError,
  type WorkspaceContextSuccess
} from "./workspace-context";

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
      return { context: null, error: Response.json({ error: error.message }, { status: error.status }) };
    }
    throw error;
  }
}
