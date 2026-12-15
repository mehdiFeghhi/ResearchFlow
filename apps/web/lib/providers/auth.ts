import { prisma } from "@paper-viewer/db";
import type { ProviderConnection } from "@prisma/client";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import type { WorkspaceContextSuccess } from "@/lib/workspace-context";
import { ProviderConnectionError } from "./connections";

export async function loadOwnedConnection(
  connectionId: string,
  userId: string
): Promise<ProviderConnection> {
  const row = await prisma.providerConnection.findUnique({ where: { id: connectionId } });
  if (!row || row.revokedAt) {
    throw new ProviderConnectionError(404, "NOT_FOUND", "Provider connection not found");
  }
  if (row.ownerType === "USER") {
    if (row.userId !== userId) {
      throw new ProviderConnectionError(404, "NOT_FOUND", "Provider connection not found");
    }
    return row;
  }
  const membership = row.workspaceId
    ? await prisma.workspaceMembership.findUnique({
        where: { workspaceId_userId: { workspaceId: row.workspaceId, userId } },
        include: { workspace: true }
      })
    : null;
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.workspace.deletedAt !== null ||
    membership.workspace.status !== "ACTIVE" ||
    !canManageWorkspaceSettings(membership.role)
  ) {
    throw new ProviderConnectionError(404, "NOT_FOUND", "Provider connection not found");
  }
  return row;
}

export function assertWritableWorkspaceProvider(context: WorkspaceContextSuccess): void {
  if (!context.writable) {
    throw new ProviderConnectionError(403, "WORKSPACE_ARCHIVED", "Workspace is archived and read-only");
  }
  if (!canManageWorkspaceSettings(context.role)) {
    throw new ProviderConnectionError(403, "FORBIDDEN", "Only Workspace OWNER or ADMIN may manage shared providers");
  }
}

export function providerErrorResponse(error: unknown): Response {
  if (error instanceof ProviderConnectionError) {
    return Response.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: { "cache-control": "no-store" } }
    );
  }
  throw error;
}
