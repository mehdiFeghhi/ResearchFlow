import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ToastContainer } from "@/components/toast";
import { getWorkspaceContext } from "@/lib/workspace-context";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  // The server resolves tenancy once per layout; protected APIs re-resolve it
  // independently on every request.
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") {
      redirect("/login");
    }
    if (context.reason === "EMAIL_UNVERIFIED") {
      redirect("/verify-email");
    }
    if (context.reason === "NO_WORKSPACE") {
      redirect("/onboarding");
    }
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
