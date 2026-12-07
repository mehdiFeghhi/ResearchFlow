import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ToastContainer } from "@/components/toast";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * WF-1 — the first Workspace-authoritative page tree.
 *
 * New Workstation pages resolve the route Workspace on the server and have no
 * session-default fallback. A foreign or missing Workspace therefore cannot
 * render another tenant's Journey.
 */
export default async function WorkspaceLayout({
  children,
  params
}: {
  children: ReactNode;
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const context = await getWorkspaceContext({
    routeWorkspaceId: workspaceId,
    allowSessionDefault: false
  });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    redirect("/no-access");
  }

  return (
    <AppShell
      user={{
        id: context.user.id,
        email: context.user.email,
        name: context.user.name,
        workspaceId: context.workspaceId,
        role: context.role
      }}
      workspace={{ id: context.workspace.id, name: context.workspace.name, status: context.workspace.status }}
    >
      {children}
      <ToastContainer />
    </AppShell>
  );
}
