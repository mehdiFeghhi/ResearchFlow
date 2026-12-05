import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import { getWorkspaceContext } from "./workspace-context";

/** Historical shape retained so the existing ~44 call sites keep compiling. */
export type CurrentUser = {
  id: string;
  email: string;
  name: string | null;
  workspaceId: string;
  workspaceName?: string;
  role: WorkspaceRole;
};

/**
 * P1/D-09 compatibility wrapper. The real tenancy resolver is
 * getWorkspaceContext(); this function only flattens it into the legacy shape.
 * It intentionally has no direct workspaceMembership.findFirst by userId.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    return null;
  }
  return {
    id: context.user.id,
    email: context.user.email,
    name: context.user.name,
    workspaceId: context.workspaceId,
    workspaceName: context.workspace.name,
    role: context.role
  };
}

export async function requireCurrentUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("Authentication required");
  }
  return user;
}
