import { redirect } from "next/navigation";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * Legacy Project path. Project Manager V1 is Workspace-authoritative; this
 * route only redirects to the canonical `/w/[workspaceId]/projects` surface so
 * old bookmarks keep working without creating a second Project silo.
 */
export default async function LegacyProjectsPage() {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    if (context.reason === "NO_WORKSPACE") redirect("/onboarding");
    redirect("/no-access");
  }
  redirect(`/w/${context.workspaceId}/projects`);
}
